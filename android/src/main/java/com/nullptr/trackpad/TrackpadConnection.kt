package com.nullptr.trackpad

import android.os.Handler
import android.os.Looper
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Dns
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.IOException
import java.net.InetAddress
import java.net.Proxy
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

class TailnetAddress private constructor(val host: String, val port: Int) {
    val isMagicDNS: Boolean get() = host.any { it !in '0'..'9' && it != '.' }

    override fun toString() = "$host:$port"

    companion object {
        private val ipv4Octet = Regex("0|[1-9][0-9]{0,2}")
        private val dnsLabel = Regex("[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?")
        private val portPattern = Regex("[0-9]{1,5}")

        fun parse(text: String): TailnetAddress? {
            val parts = text.trim().split(':')
            if (parts.size !in 1..2) return null
            val port = if (parts.size == 1) 47822 else {
                if (!portPattern.matches(parts[1])) return null
                parts[1].toInt()
            }
            if (port !in 1..65535) return null
            val host = parts[0].lowercase()
            if (host.all { it in '0'..'9' || it == '.' }) {
                val octets = host.split('.').map {
                    if (!ipv4Octet.matches(it)) return null
                    it.toInt()
                }
                if (octets.size != 4 || octets.any { it > 255 }) return null
                if (octets[0] != 100 || octets[1] !in 64..127) return null
                return TailnetAddress(host, port)
            }
            val name = host.removeSuffix(".")
            val labels = name.split('.')
            if (name.length > 253 || labels.any { !dnsLabel.matches(it) }) return null
            if (labels.size != 1 && (labels.size < 4 || !name.endsWith(".ts.net"))) return null
            return TailnetAddress(name, port)
        }
    }
}

data class PairedComputer(val address: TailnetAddress, val token: String, val name: String? = null) {
    val displayName: String get() = name ?: address.toString()
}

class TrackpadConnection(
    private val onStatus: (Status) -> Unit,
    private val onKeyboardIssue: (KeyboardIssue) -> Unit,
) {
    enum class Status {
        IDLE, CONNECTING, CONNECTED, RETRYING, UNPAIRED
    }

    data class Capabilities(val keyboard: Boolean = false, val media: Boolean = false)

    enum class KeyboardIssue(val wireName: String) {
        UNAVAILABLE("unavailable"),
        MODIFIERS_ACTIVE("modifiersActive"),
        UNSUPPORTED_LAYOUT("unsupportedLayout"),
    }

    private val main = Handler(Looper.getMainLooper())
    private val http = OkHttpClient.Builder()
        .proxy(Proxy.NO_PROXY)
        .dns(object : Dns {
            override fun lookup(hostname: String): List<InetAddress> =
                Dns.SYSTEM.lookup(hostname).filter {
                    val bytes = it.address
                    bytes.size == 4 && bytes[0].toInt() == 100 && bytes[1].toInt() in 64..127
                }.ifEmpty { throw UnknownHostException("No Tailscale IPv4 address for $hostname") }
        })
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(4, TimeUnit.SECONDS)
        .callTimeout(8, TimeUnit.SECONDS)
        .pingInterval(4, TimeUnit.SECONDS)
        .build()
    private var computer: PairedComputer? = null
    private var socket: WebSocket? = null
    private var pairing: Call? = null
    var status = Status.IDLE
        private set
    var capabilities = Capabilities()
        private set
    private var retryDelay = 500L
    private val retry = Runnable { open() }

    fun pair(
        address: TailnetAddress,
        code: String,
        fallback: TailnetAddress? = null,
        onResult: (Result<PairedComputer>) -> Unit,
    ) {
        cancelPair()
        val body = JSONObject().put("code", code).toString()
            .toRequestBody("application/json".toMediaType())
        val request = Request.Builder().url("http://$address/v1/pair").post(body).build()
        val call = http.newCall(request)
        pairing = call
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, error: IOException) {
                if (error is UnknownHostException && fallback != null) {
                    main.post {
                        if (pairing === call) pair(fallback, code, onResult = onResult)
                    }
                    return
                }
                deliver(Result.failure(IOException("Could not reach $address. Check Tailscale on both devices.")))
            }

            override fun onResponse(call: Call, response: Response) {
                deliver(runCatching {
                    response.use {
                        when (it.code) {
                            200 -> {
                                val token = JSONObject(it.peekBody(512).string()).getString("token")
                                if (!token.matches(Regex("[A-Za-z0-9_-]{32,128}"))) {
                                    throw IOException("The computer returned an invalid credential.")
                                }
                                PairedComputer(address, token)
                            }
                            401, 403 -> throw IOException("The pairing code is invalid or expired.")
                            409 -> throw IOException("The computer already has an active trackpad connection.")
                            429 -> throw IOException("Too many attempts. Wait before trying again.")
                            else -> throw IOException("Pairing failed (HTTP ${it.code}).")
                        }
                    }
                })
            }

            private fun deliver(result: Result<PairedComputer>) {
                main.post {
                    if (pairing !== call) return@post
                    pairing = null
                    onResult(result)
                }
            }
        })
    }

    fun cancelPair() {
        pairing?.cancel()
        pairing = null
    }

    fun start(target: PairedComputer) {
        stop()
        computer = target
        retryDelay = 500
        open()
    }

    fun stop() {
        computer = null
        main.removeCallbacks(retry)
        val oldSocket = socket
        socket = null
        oldSocket?.cancel()
        update(Status.IDLE)
    }

    fun send(event: InputEvent) {
        enqueue(event)
    }

    fun sendKeyboard(event: InputEvent.Keyboard): Boolean = enqueue(event)

    private fun enqueue(event: InputEvent): Boolean {
        val active = socket ?: return false
        if (status != Status.CONNECTED) return false
        if (event is InputEvent.Keyboard && !capabilities.keyboard) return false
        if (event is InputEvent.Media && !capabilities.media) return false
        if (active.queueSize() > 4096 || !active.send(event.toJson().toString())) {
            main.post { disconnected(active) }
            return false
        }
        return true
    }

    fun dispose() {
        cancelPair()
        stop()
        http.connectionPool.evictAll()
        http.dispatcher.executorService.shutdown()
    }

    private fun open() {
        val target = computer ?: return
        update(Status.CONNECTING)
        val request = Request.Builder()
            .url("ws://${target.address}/v1/input")
            .header("Authorization", "Bearer ${target.token}")
            .build()
        socket = http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val supported = Capabilities(
                    keyboard = response.header("X-Nullptr-Keyboard") == "1",
                    media = response.header("X-Nullptr-Media") == "1",
                )
                main.post {
                    if (socket !== webSocket) return@post
                    retryDelay = 500
                    update(Status.CONNECTED, supported)
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val notice = runCatching { JSONObject(text) }.getOrNull() ?: return
                if (notice.optString("type") != "keyboardIssue") return
                val issue = KeyboardIssue.entries.find { it.wireName == notice.optString("reason") } ?: return
                main.post {
                    if (socket === webSocket && capabilities.keyboard) onKeyboardIssue(issue)
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
                main.post { disconnected(webSocket) }
            }

            override fun onFailure(webSocket: WebSocket, error: Throwable, response: Response?) {
                val denied = response?.code == 401 || response?.code == 403
                response?.body?.close()
                main.post {
                    if (socket !== webSocket) return@post
                    if (denied) {
                        socket = null
                        computer = null
                        update(Status.UNPAIRED)
                    } else {
                        disconnected(webSocket)
                    }
                }
            }
        })
    }

    private fun disconnected(webSocket: WebSocket) {
        if (socket !== webSocket) return
        socket = null
        webSocket.cancel()
        update(Status.RETRYING)
        main.postDelayed(retry, retryDelay)
        retryDelay = (retryDelay * 2).coerceAtMost(5_000)
    }

    private fun update(next: Status, supported: Capabilities = Capabilities()) {
        status = next
        capabilities = supported
        onStatus(next)
    }
}

package com.nullptr.trackpad

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Process
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.toByteString
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.concurrent.thread

class MicrophoneService : Service() {
    enum class State(val wireName: String) {
        OFF("off"),
        CONNECTING("connecting"),
        ON("on"),
    }

    data class Status(val state: State, val error: String? = null)

    private data class Target(val address: String, val token: String)

    private val main = Handler(Looper.getMainLooper())
    private val http = tailnetHttpClient()
    private var target: Target? = null
    @Volatile
    private var socket: WebSocket? = null
    private var retryDelay = 500L
    private val retry = Runnable { open() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val address = intent?.getStringExtra(EXTRA_ADDRESS)
        val token = intent?.getStringExtra(EXTRA_TOKEN)
        if (address == null || token == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        try {
            ServiceCompat.startForeground(
                this, NOTIFICATION_ID, notification(intent.getStringExtra(EXTRA_NAME) ?: address),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
            )
        } catch (_: RuntimeException) {
            fail("Android did not allow the microphone to start. Try again.")
            return START_NOT_STICKY
        }
        disconnect()
        target = Target(address = address, token = token)
        retryDelay = 500
        open()
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) = stopSelf()

    override fun onDestroy() {
        target = null
        disconnect()
        http.connectionPool.evictAll()
        http.dispatcher.executorService.shutdown()
        if (status.state != State.OFF) update(Status(State.OFF))
        super.onDestroy()
    }

    private fun notification(computer: String): Notification {
        NotificationManagerCompat.from(this).createNotificationChannel(
            NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
                .setName("Microphone")
                .build(),
        )
        val stop = PendingIntent.getService(
            this, 0, Intent(this, MicrophoneService::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Microphone on")
            .setContentText("Sending audio to $computer")
            .setContentIntent(open)
            .setOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, "Turn off", stop)
            .build()
    }

    private fun open() {
        val computer = target ?: return
        update(Status(State.CONNECTING))
        val request = Request.Builder()
            .url("ws://${computer.address}/v1/microphone")
            .header("Authorization", "Bearer ${computer.token}")
            .build()
        socket = http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                main.post {
                    if (socket !== webSocket) return@post
                    retryDelay = 500
                    update(Status(State.ON))
                    thread(name = "nullptr-microphone") { record(webSocket) }
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
                main.post {
                    if (socket !== webSocket) return@post
                    if (code == 1011) fail("The computer could not create the microphone.") else reconnect()
                }
            }

            override fun onFailure(webSocket: WebSocket, error: Throwable, response: Response?) {
                val code = response?.code
                response?.body?.close()
                main.post {
                    if (socket !== webSocket) return@post
                    when (code) {
                        401, 403 -> fail("Pair with this computer again to use the microphone.")
                        404 -> fail("This computer doesn't support the phone microphone.")
                        else -> reconnect()
                    }
                }
            }
        })
    }

    @SuppressLint("MissingPermission")
    private fun record(webSocket: WebSocket) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val frame = ByteArray(FRAME_BYTES)
        val recorder = try {
            val minimum = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNELS, ENCODING)
            AudioRecord(
                MediaRecorder.AudioSource.MIC, SAMPLE_RATE, CHANNELS, ENCODING, maxOf(minimum, 4 * frame.size),
            )
        } catch (_: IllegalArgumentException) {
            null
        }
        var failed = true
        if (recorder?.state == AudioRecord.STATE_INITIALIZED) {
            failed = runCatching { recorder.startRecording() }.isFailure
            while (!failed && socket === webSocket) {
                val read = recorder.read(frame, 0, frame.size)
                failed = read < 0
                if (read > 0 && webSocket.queueSize() < MAX_QUEUED_BYTES) {
                    webSocket.send(frame.toByteString(0, read))
                }
            }
        }
        recorder?.release()
        if (failed) main.post {
            if (socket === webSocket) fail("The phone's microphone is not available.")
        }
    }

    private fun reconnect() {
        disconnect()
        update(Status(State.CONNECTING))
        main.postDelayed(retry, retryDelay)
        retryDelay = (retryDelay * 2).coerceAtMost(5_000)
    }

    private fun disconnect() {
        main.removeCallbacks(retry)
        val previous = socket
        socket = null
        previous?.cancel()
    }

    private fun fail(message: String) {
        target = null
        disconnect()
        update(Status(State.OFF, message))
        stopSelf()
    }

    companion object {
        private const val EXTRA_ADDRESS = "address"
        private const val EXTRA_TOKEN = "token"
        private const val EXTRA_NAME = "name"
        private const val CHANNEL = "microphone"
        private const val NOTIFICATION_ID = 1
        private const val SAMPLE_RATE = 48_000
        private const val CHANNELS = AudioFormat.CHANNEL_IN_MONO
        private const val ENCODING = AudioFormat.ENCODING_PCM_16BIT
        private const val FRAME_BYTES = SAMPLE_RATE / 50 * 2
        private const val MAX_QUEUED_BYTES = 5L * FRAME_BYTES

        val listeners = CopyOnWriteArraySet<(Status) -> Unit>()

        @Volatile
        var status = Status(State.OFF)
            private set

        fun start(context: Context, address: String, token: String, name: String) {
            context.startService(
                Intent(context, MicrophoneService::class.java)
                    .putExtra(EXTRA_ADDRESS, address)
                    .putExtra(EXTRA_TOKEN, token)
                    .putExtra(EXTRA_NAME, name),
            )
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, MicrophoneService::class.java))
            if (status.error != null) update(Status(State.OFF))
        }

        private fun update(next: Status) {
            status = next
            listeners.forEach { it(next) }
        }
    }
}

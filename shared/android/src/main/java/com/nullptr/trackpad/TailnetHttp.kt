package com.nullptr.trackpad

import okhttp3.Dns
import okhttp3.OkHttpClient
import java.net.InetAddress
import java.net.Proxy
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

fun tailnetHttpClient(): OkHttpClient = OkHttpClient.Builder()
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

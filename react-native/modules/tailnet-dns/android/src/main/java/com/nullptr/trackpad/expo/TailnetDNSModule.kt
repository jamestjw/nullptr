package com.nullptr.trackpad.expo

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.Inet4Address
import java.net.InetAddress

class TailnetDNSModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("TailnetDNS")

        AsyncFunction("lookupIPv4") { host: String ->
            InetAddress.getAllByName(host).filterIsInstance<Inet4Address>().map { it.hostAddress }
        }
    }
}

package com.nullptr.trackpad.expo

import android.content.Context
import com.nullptr.trackpad.MicrophoneService
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TrackpadMicrophoneModule : Module() {
    private val context: Context
        get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    private val listener: (MicrophoneService.Status) -> Unit = { sendEvent("onStatus", it.toMap()) }

    override fun definition() = ModuleDefinition {
        Name("TrackpadMicrophone")
        Events("onStatus")

        OnStartObserving { MicrophoneService.listeners.add(listener) }
        OnStopObserving { MicrophoneService.listeners.remove(listener) }
        OnDestroy { MicrophoneService.listeners.remove(listener) }

        Function("getStatus") { MicrophoneService.status.toMap() }
        Function("start") { address: String, token: String, name: String ->
            MicrophoneService.start(context, address, token, name)
        }
        Function("stop") { MicrophoneService.stop(context) }
    }

    private fun MicrophoneService.Status.toMap() = mapOf("state" to state.wireName, "error" to error)
}

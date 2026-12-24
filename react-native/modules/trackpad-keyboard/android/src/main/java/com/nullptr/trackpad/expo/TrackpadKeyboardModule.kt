package com.nullptr.trackpad.expo

import android.content.Context
import android.view.KeyEvent
import android.view.Window
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import com.nullptr.trackpad.InputEvent
import com.nullptr.trackpad.KeyboardInput
import com.nullptr.trackpad.KeyboardKey
import com.nullptr.trackpad.MediaKey
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

class TrackpadKeyboardModule : Module() {
    private var volumeKeysEnabled = false
    private var volumeKeys: VolumeKeys? = null

    override fun definition() = ModuleDefinition {
        Name("TrackpadKeyboard")

        Events("onVolumeKey")

        AsyncFunction("setVolumeKeysEnabled") { enabled: Boolean ->
            volumeKeysEnabled = enabled
            syncVolumeKeys()
        }.runOnQueue(Queues.MAIN)

        OnActivityEntersForeground { syncVolumeKeys() }

        OnActivityDestroys {
            volumeKeys?.restore()
            volumeKeys = null
        }

        View(TrackpadKeyboardView::class) {
            Events("onInput", "onDismiss")

            Prop("active") { view: TrackpadKeyboardView, active: Boolean ->
                view.setKeyboardActive(active)
            }

            AsyncFunction("tap") { view: TrackpadKeyboardView, key: String ->
                view.tap(key)
            }

            AsyncFunction("preparePointerPress") { view: TrackpadKeyboardView, id: Int ->
                view.preparePointerPress(id)
            }
        }
    }

    private fun syncVolumeKeys() {
        val window = appContext.currentActivity?.window?.takeIf { volumeKeysEnabled }
        if (volumeKeys?.window === window) return
        volumeKeys?.restore()
        volumeKeys = window?.let {
            VolumeKeys(it, it.callback) { key -> sendEvent("onVolumeKey", mapOf("key" to key.wireName)) }
        }?.also { it.window.callback = it }
    }
}

private class VolumeKeys(
    val window: Window,
    private val original: Window.Callback,
    private val onKey: (MediaKey) -> Unit,
) : Window.Callback by original {
    private val held = mutableSetOf<Int>()
    private var active = true

    fun restore() {
        active = false
        if (window.callback === this) window.callback = original
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val key = MediaKey.entries.find { it.keyCode == event.keyCode }
        if (key != null) {
            when (event.action) {
                KeyEvent.ACTION_DOWN -> if (active) {
                    held += event.keyCode
                    onKey(key)
                    return true
                }
                KeyEvent.ACTION_UP -> if (held.remove(event.keyCode)) return true
            }
        }
        return original.dispatchKeyEvent(event)
    }
}

class TrackpadKeyboardView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    private val onInput by EventDispatcher<Map<String, Any>>()
    private val onDismiss by EventDispatcher<Unit>()
    private var active = false
    private var imeVisible = false
    private val input = KeyboardInput(context) { event ->
        when (event) {
            is InputEvent.Text -> onInput(mapOf("type" to "text", "value" to event.text))
            is InputEvent.KeyTap -> onInput(mapOf("type" to "keyTap", "value" to event.key.wireName))
        }
        true
    }.apply { isVisible = false }

    init {
        addView(input)
        ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
            val wasVisible = imeVisible
            imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
            if (active && wasVisible && !imeVisible) {
                setKeyboardActive(false)
                onDismiss(Unit)
            }
            insets
        }
    }

    fun setKeyboardActive(value: Boolean) {
        if (active == value) return
        active = value
        if (value) {
            showWhenAttached()
        } else if (input.isVisible) {
            input.dismiss(commit = true)
        }
    }

    private fun showWhenAttached() {
        if (!isAttachedToWindow) return
        post {
            if (active && isAttachedToWindow && !input.isVisible) input.show()
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        showWhenAttached()
    }

    override fun onDetachedFromWindow() {
        if (input.isVisible) input.dismiss(commit = false)
        imeVisible = false
        super.onDetachedFromWindow()
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        input.layout(0, 0, width, height)
    }

    fun tap(wireName: String) {
        KeyboardKey.entries.find { it.wireName == wireName }?.let(input::tap)
    }

    fun preparePointerPress(id: Int) {
        input.finishBeforePointerPress()
        onInput(mapOf("type" to "pointerReady", "value" to id))
    }
}

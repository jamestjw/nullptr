package com.nullptr.trackpad.expo

import android.content.Context
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import com.nullptr.trackpad.InputEvent
import com.nullptr.trackpad.KeyboardInput
import com.nullptr.trackpad.KeyboardKey
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

class TrackpadKeyboardModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("TrackpadKeyboard")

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

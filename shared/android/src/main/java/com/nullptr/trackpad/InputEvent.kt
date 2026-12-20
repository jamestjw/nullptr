package com.nullptr.trackpad

import android.view.KeyEvent
import org.json.JSONObject

enum class MouseButton(val wireName: String) {
    LEFT("left"),
    RIGHT("right")
}

enum class KeyboardKey(val wireName: String, val label: String, val keyCode: Int) {
    BACKSPACE("backspace", "⌫", KeyEvent.KEYCODE_DEL),
    ENTER("enter", "Enter", KeyEvent.KEYCODE_ENTER),
    TAB("tab", "Tab", KeyEvent.KEYCODE_TAB),
    ESCAPE("escape", "Esc", KeyEvent.KEYCODE_ESCAPE),
    LEFT("left", "←", KeyEvent.KEYCODE_DPAD_LEFT),
    RIGHT("right", "→", KeyEvent.KEYCODE_DPAD_RIGHT),
    UP("up", "↑", KeyEvent.KEYCODE_DPAD_UP),
    DOWN("down", "↓", KeyEvent.KEYCODE_DPAD_DOWN),
}

enum class MediaKey(val wireName: String, val keyCode: Int) {
    VOLUME_UP("volumeUp", KeyEvent.KEYCODE_VOLUME_UP),
    VOLUME_DOWN("volumeDown", KeyEvent.KEYCODE_VOLUME_DOWN),
    MUTE("mute", KeyEvent.KEYCODE_VOLUME_MUTE),
}

sealed interface InputEvent {
    fun toJson(): JSONObject

    data class Move(val dx: Int, val dy: Int) : InputEvent {
        override fun toJson() = JSONObject().put("type", "move").put("dx", dx).put("dy", dy)
    }

    data class Scroll(val dx: Int, val dy: Int) : InputEvent {
        override fun toJson() = JSONObject().put("type", "scroll").put("dx", dx).put("dy", dy)
    }

    data class Button(val button: MouseButton, val down: Boolean) : InputEvent {
        override fun toJson() =
            JSONObject().put("type", "button").put("button", button.wireName).put("down", down)
    }

    data class Media(val key: MediaKey) : InputEvent {
        override fun toJson() = JSONObject().put("type", "mediaKey").put("key", key.wireName)
    }

    sealed interface Keyboard : InputEvent

    data class Text(val text: String) : Keyboard {
        override fun toJson() = JSONObject().put("type", "text").put("text", text)
    }

    data class KeyTap(val key: KeyboardKey) : Keyboard {
        override fun toJson() = JSONObject().put("type", "keyTap").put("key", key.wireName)
    }
}

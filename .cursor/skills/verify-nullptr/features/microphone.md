# Use the phone as the computer's microphone

Tap `Use as mic` on the connected Trackpad. A foreground service records 48 kHz mono 16-bit PCM and streams it to `GET /v1/microphone`. The companion feeds it to `pw-cat`, which exposes the PipeWire source `nullptr-microphone`, described as `nullptr phone microphone`.

## Sub-features

- `start` asks for microphone access (and for notifications on Android 13 or later), then creates the source.
- `background` keeps the stream alive with the phone locked or another app open. The notification has a `Turn off` action.
- `stop` removes the source from `Turn mic off`, the notification, swiping the app away, pairing, or switching computers.
- `reconnect` retries after the companion or network drops, and recreates the source.
- `fallback` hides the button when the companion sends `X-Nullptr-Microphone: 0`. A companion without the header gets an update hint in the status line.

## How to get to it (user POV)

- Open the connected Trackpad. `Use as mic` sits beside the `Trackpad` title in the Kotlin app and under the connection status in the React Native app.

## Driving it with ADB and UIAutomator

Preconditions: a connected Trackpad on a companion built from this checkout, and PipeWire running in the host session. The source is created in the host's audio session, not in Xvfb. Record `pactl get-default-source` first and confirm that it is unchanged afterwards.

- **Start.** Run `v tap text 'Use as mic'` and accept the permission dialogs. Confirm `nullptr-microphone` in `pactl list short sources`, and the `Microphone on` notice in the app.
- **Audio.** Run `timeout 5 parec -d nullptr-microphone --format=s16le --rate=48000 --channels=1 > "$proof/mic.raw"`. The launcher starts the emulator with `-no-audio`, so this proves only that samples arrive. Use a dedicated phone and a known sound to prove the audio itself.
- **Background.** Press Home with `v adb shell input keyevent KEYCODE_HOME`, lock the screen, and record again.
- **Reconnect.** Run `v stop-companion`, confirm the source is gone, then `v start-companion`. Confirm that the source returns without touching the phone.
- **Stop.** Use `Turn mic off`, then repeat with the notification action. Confirm that the source and its `pw-cat` process are gone each time.

## Gotchas

- `pw-cat` reads its input only while an app records, so the companion must kill it. A leftover `pw-cat` process is a bug.
- Both apps can be installed together, but the companion accepts one microphone at a time.

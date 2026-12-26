# Control the desktop volume from the phone

Tap `−`, `Mute`, or `+` next to `Keyboard` on the connected Trackpad. The companion taps the desktop's `XF86AudioLowerVolume`, `XF86AudioMute`, or `XF86AudioRaiseVolume` key, and the desktop's own key bindings change the volume.

## Sub-features

- `step` sends one volume key per tap of `−` or `+`.
- `hold` repeats `−` or `+` every 150 ms after the button is held for 400 ms, and stops on release or when the finger slides off.
- `mute` sends the mute key from `Mute`.
- `fallback` disables all three buttons while disconnected and with a companion that lacks `X-Nullptr-Media: 1`. That companion gets an update hint in the status line. The phone's hardware volume buttons always control the phone.

## How to get to it (user POV)

- Open the connected Trackpad. The volume buttons sit in one rounded group to the right of `Keyboard`.

## Driving it with ADB and UIAutomator

Preconditions: a connected Trackpad on a companion built from this checkout.

- **Observe the keys.** The Xvfb desktop has no audio mixer, so observe the key events instead of a volume level. In another terminal run `v desktop stdbuf -oL xev -event keyboard -name nullptr-verify-volume > "$proof/volume-keys.txt"`, then focus it with `v desktop xdotool search --name '^nullptr-verify-volume$' windowfocus`.
- **Step.** Run `v tap content-desc 'Volume up'` and `v tap content-desc 'Volume down'`. Confirm exactly one press and release of `XF86AudioRaiseVolume` and `XF86AudioLowerVolume` each in `volume-keys.txt`.
- **Hold.** Hold `Volume up` with `v adb shell input swipe X Y X Y 1500`, using the center of its current bounds. Confirm several `XF86AudioRaiseVolume` taps, and none after the release.
- **Mute.** Run `v tap content-desc 'Mute computer'` and confirm one `XF86AudioMute` press and release.
- **Hardware buttons.** Run `v adb shell input keyevent KEYCODE_VOLUME_UP`. Confirm that `volume-keys.txt` gains no event and that Android shows its own volume panel.
- **Real volume.** On a desktop with an audio session, compare `wpctl get-volume @DEFAULT_AUDIO_SINK@` before and after each step. Restore the original volume and mute state afterwards.

## Gotchas

- A desktop without volume key bindings receives the keys but leaves the volume alone. Check the bindings before you report a failure.
- `xev` shows the key only while its window has focus. The real volume change does not need focus.

# Control the desktop volume from the phone

Press the phone's volume buttons or tap `Mute` on the connected Trackpad. The companion taps the desktop's `XF86AudioRaiseVolume`, `XF86AudioLowerVolume`, or `XF86AudioMute` key, and the desktop's own key bindings change the volume.

## Sub-features

- `volume-buttons` sends volume up and down while the Trackpad is connected to a companion that advertises `X-Nullptr-Media: 1`. Holding a button sends one tap per Android key repeat.
- `mute` sends the mute key from the `Mute` button next to `Keyboard`.
- `fallback` leaves the phone's volume buttons alone on other screens, while disconnected, and with a companion that lacks media support. That companion gets an update hint in the status line, and `Mute` is disabled.

## How to get to it (user POV)

- Open the connected Trackpad. The gesture hint ends with `Volume buttons control the computer`.
- Press the phone's volume up or down button, or tap `Mute`.

## Driving it with ADB and UIAutomator

Preconditions: a connected Trackpad on a companion built from this checkout.

- **Observe the keys.** The Xvfb desktop has no audio mixer, so observe the key events instead of a volume level. In another terminal run `v desktop stdbuf -oL xev -event keyboard -name nullptr-verify-volume > "$proof/volume-keys.txt"`, then focus it with `v desktop xdotool search --name '^nullptr-verify-volume$' windowfocus`.
- **Volume buttons.** Run `v adb shell input keyevent KEYCODE_VOLUME_UP` and `v adb shell input keyevent KEYCODE_VOLUME_DOWN`. Confirm a press and release of `XF86AudioRaiseVolume` and `XF86AudioLowerVolume` in `volume-keys.txt`. Capture the UI and confirm that no Android volume panel appeared.
- **Mute.** Run `v tap content-desc 'Mute computer'` and confirm an `XF86AudioMute` press and release.
- **Fallback.** Open `Settings`, press `KEYCODE_VOLUME_UP` again, and confirm that `volume-keys.txt` gains no event and that Android shows its own volume panel.
- **Real volume.** On a desktop with an audio session, compare `wpctl get-volume @DEFAULT_AUDIO_SINK@` before and after each press. Restore the original volume and mute state afterwards.

## Gotchas

- A desktop without volume key bindings receives the keys but leaves the volume alone. Check the bindings before you report a failure.
- `xev` shows the key only while its window has focus. The real volume change does not need focus.

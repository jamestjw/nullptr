# Pair a computer

Pair an Android phone with the desktop companion by typing the printed details or scanning its QR code. Use Devices to add another computer or replace a saved pairing.

## Sub-features

- `pair-manual` accepts the companion's printed address and 12-character code.
- `pair-invalid` rejects incomplete input and an incorrect code.
- `pair-qr` scans the QR from the companion and submits its details.
- `pair-replace` opens the prefilled form from a saved computer or an expired Trackpad session and replaces the saved pairing.
- `pair-cancel` returns to the saved computer without changing its credential.

## How to get to it (user POV)

- Open **nullptr trackpad** on a fresh phone. Enter the printed details and tap `Pair computer`, or tap `Scan pairing QR`.
- On Trackpad, open **Devices → Add computer**, or **Devices → Manage → Pair again** for an existing address. Both forms return to Devices when canceled.
- If Trackpad says `Pairing expired or was replaced`, tap `Pair again` to open the prefilled form; `Back to trackpad` cancels.

## Driving it with ADB and UIAutomator

Preconditions: fresh pairing form, a live `v pairing-line`, and a second fresh run or a newly issued code for a second successful submission.

- **Check validation.** Tap `v tap text 'Pair computer'` with empty fields. Capture `Enter a Tailscale IPv4 address and the 12-character pairing code.` To check remote rejection, enter the right address with `111111111111` (choose a different wrong value if it matches the printed code), and assert `The pairing code is invalid or expired.` and no token file. Clear the wrong value before continuing: focus the field, then run `v adb shell input keyevent KEYCODE_MOVE_END` followed by 12 `KEYCODE_DEL` events.
- **Enter the details.** Read `read -r _ _ address _ _ code _ < <(v pairing-line)`. Focus with `v tap text '100.x.x.x:47822'` and enter `v adb shell input text "$address"`. Focus with `v tap text '12 characters'` and enter `v adb shell input text "$code"`. If the focused IME covers the button, dismiss it with `v adb shell input keyevent KEYCODE_BACK`. Use `v tap text 'Pair computer'`, then wait for `Connected · $address`. Record the submit action without the code and capture the connected screen.
- **Check the write.** `stat -c '%a %s' "$RUN/work/config/nullptr/token"` returns `600 65`. Run `v doctor` and the [reconnect journey](reconnect.md) for persistence on Android and the companion.
- **Scan.** With ImageMagick (`magick`) installed, use `CAMERA_BACK=pairing-qr v launch` on a fresh run. This renders the companion's printed bitmap into the emulator's camera feed. Tap `v tap text 'Scan pairing QR'` and grant camera permission if requested. On a dedicated Android device, aim its camera at the real QR printed by the companion. Assert the scanner closes, Trackpad says `Connected · $address`, and the credential file is created. An arbitrary QR should instead return `This isn't a nullptr pairing code.` Do not simulate the scanner with an intent.
- **Cancel and replace.** From connected Trackpad, record the token's modification time. Run `v tap text Devices`, `v tap content-desc "Manage $address"`, `v tap text 'Pair again'`, `v tap text 'Back to devices'`, then `v tap text 'Back to trackpad'`. Assert reconnect and unchanged token modification time. Reopen the same form, run `v stop-companion` and `v start-companion --pair`, and submit the fresh code at the prefilled address. Assert connected, and compare old/new tokens privately to confirm rotation. For the expired Trackpad entry, stop the isolated companion, remove only `$RUN/work/config/nullptr/token`, and run `v start-companion`. Wait for `Pairing expired or was replaced · $address`, open Trackpad's `Pair again` form, and submit the new code. Assert connected and that Devices still lists one entry at that address.

## Gotchas

- The printed code is single-use, expires in ten minutes and is rate-limited after failures. On a prefilled address field, leave the correct address as-is. UIAutomator on some images exposes edit hints differently; resolve the two `android.widget.EditText` nodes from `v ui` and use their current bounds.
- Headless emulator camera support is version-dependent. The camera image represents the code generated at launch, so use a fresh run for a repeat scan or use the dedicated device for a newly printed QR. Report QR verification as blocked if neither camera route is available.
- The default companion port in the hint is `47822`; enter the verification port shown by the isolated instance.

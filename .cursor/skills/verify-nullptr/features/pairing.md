# Pair a computer

Pair an Android phone with the running desktop companion by typing the printed details or scanning its QR code. To replace a saved pairing, use **Devices → Manage → Pair again**. If a pairing expires, Trackpad also offers **Pair again**.

## Sub-features

- `pair-manual` accepts the companion's MagicDNS name or Tailscale IPv4 address and 12-character code.
- `pair-invalid` rejects incomplete input and an incorrect code.
- `pair-qr` scans the QR from the companion and submits its details.
- `pair-replace` opens the form from Trackpad and replaces the saved pairing.
- `pair-cancel` returns to the saved computer without changing its credential.

## How to get to it (user POV)

- Open **nullptr trackpad** on a fresh phone. Enter the printed details and tap `Pair computer`, or tap `Scan pairing QR`.
- From Trackpad, open **Devices → Manage → Pair again** for a saved computer. If Trackpad shows `Pairing expired or was replaced`, tap `Pair again`. Use either pairing method; cancel with `Back to devices` or `Back to trackpad`, respectively.

## Driving it with ADB and UIAutomator

Preconditions: fresh pairing form, a live `v pairing-line`, and a second fresh run or a newly issued code for a second successful submission.

- **Check validation.** Tap `v tap text 'Pair computer'` with empty fields. Capture `Enter a MagicDNS name or Tailscale IPv4 address and the 12-character pairing code.` To check remote rejection, enter the right address with `111111111111` (choose a different wrong value if it matches the printed code), and assert `The pairing code is invalid or expired.` and no token file. Clear the wrong value before continuing: focus the field, then run `v adb shell input keyevent KEYCODE_MOVE_END` followed by 12 `KEYCODE_DEL` events.
- **Enter the details.** Read `read -r _ _ address _ _ code _ < <(v pairing-line)`. Focus with `v tap text 'computer.tailnet.ts.net'` and enter `v adb shell input text "$address"`. Focus with `v tap text '12 characters'` and enter `v adb shell input text "$code"`. Check `v adb shell dumpsys input_method` for `mInputShown=true`; only if the IME is visible, dismiss it with `v adb shell input keyevent KEYCODE_BACK`, then confirm the app and Pair button remain visible before continuing. Use `v tap text 'Pair computer'`, then wait for `Connected · $address`. Repeat on a fresh run with the printed MagicDNS name and port if the phone can resolve it. Record the submit action without the code and capture the connected screen.
- **Check the write.** `stat -c '%a %s' "$RUN/work/config/nullptr/token"` returns `600 65`. Run `v doctor` and the [reconnect journey](reconnect.md) for persistence on Android and the companion.
- **Scan.** With ImageMagick (`magick`) installed, use `CAMERA_BACK=pairing-qr v launch` on a fresh run. This renders the companion's printed bitmap into the emulator's camera feed. Tap `v tap text 'Scan pairing QR'` and grant camera permission if requested. On a dedicated Android device, aim its camera at the real QR printed by the companion. Assert the scanner closes, Trackpad shows `Connected` with the MagicDNS address if it resolved or the Tailscale IPv4 address as a fallback, and the credential file is created. An arbitrary QR should instead return `This isn't a nullptr pairing code.` Do not simulate the scanner with an intent.
- **Cancel and replace.** From connected Trackpad, record the token's modification time. Run `v tap text Devices`, `v tap content-desc "Manage $address"`, and `v tap text 'Pair again'`; cancel with `v tap text 'Back to devices'`. Assert the saved computer remains connected and the token modification time is unchanged. To replace, reopen **Devices → Manage → Pair again**, run `v stop-companion` and `v start-companion --pair`, then submit the fresh code from the prefilled address form (or scan its QR). Assert connected and compare old/new tokens privately to confirm rotation. If Trackpad instead shows `Pairing expired or was replaced`, use its `Pair again` button and `Back to trackpad`.

## Gotchas

- The printed code is single-use, expires in ten minutes and is rate-limited after failures. On a prefilled address field, leave the correct address as-is. UIAutomator on some images exposes edit hints differently; resolve the two `android.widget.EditText` nodes from `v ui` and use their current bounds.
- Headless emulator camera support is version-dependent. The camera image represents the code generated at launch, so use a fresh run for a repeat scan or use the dedicated device for a newly printed QR. Report QR verification as blocked if neither camera route is available.
- The default companion port is `47822`; enter the verification port shown by the isolated instance.

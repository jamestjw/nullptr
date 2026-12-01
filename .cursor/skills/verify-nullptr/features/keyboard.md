# Type into the desktop from the phone

Open the Android IME and type into a focused desktop window. Send edits and navigation using the special-keys strip, and hide the keyboard when finished.

## Sub-features

- `type` sends text committed by the phone IME.
- `compose` sends a pending suggestion when accepted, separated by Space, or committed when hiding the keyboard.
- `special-keys` sends Backspace, Enter, Tab, Escape, and arrow keys to the desktop.

## How to get to it (user POV)

- Focus a desktop window, open the connected Android Trackpad and tap `Keyboard`.
- Use the phone's on-screen keyboard or the row labeled `Special keys. Scroll for more.` Tap `Hide` or dismiss the IME with Android Back.

## Driving it with ADB and UIAutomator

Preconditions: connected Trackpad with enabled `Keyboard`, a working on-screen IME, and an X11 keyboard layout that can type the test characters.

- **Focus a real desktop receiver.** In an additional terminal run `v desktop xterm -T nullptr-verify-keyboard -e sh -c 'stty -echo; cat > "$1"' sh "$proof/received.txt"`. In the original terminal run `v desktop xdotool search --name '^nullptr-verify-keyboard$' windowfocus`. For an event-level key check, run `v desktop stdbuf -oL xev -event keyboard -name nullptr-verify-keys > "$proof/keys.txt"` in a separate terminal, then focus it with `v desktop xdotool search --name '^nullptr-verify-keys$' windowfocus`.
- **Type and commit.** With xterm focused, use `v tap text Keyboard`. Type `test` on the visible Android IME and tap Space. Use `v adb shell screenrecord /sdcard/nullptr-keyboard.mp4` in a separate terminal while recording taps from current IME bounds (use the screenshot for unlabeled IME keys). Check composition with a suggestion-capable IME: type another word and choose the visible suggestion. Confirm the displayed IME's chosen text arrives at the desktop. End with `v tap content-desc Enter`. Stop screenrecord with Ctrl+C, then `v adb pull /sdcard/nullptr-keyboard.mp4 "$proof/keyboard.mp4"`. Inspect the saved bytes with `od -An -tc "$proof/received.txt"`; the line begins `test ` and includes the accepted suggestion.
- **Use special keys.** With `xev` focused, use `v tap content-desc Backspace`, `v tap content-desc Enter`, `v tap content-desc Tab`, and `v tap content-desc Escape`. Swipe horizontally within the current bounds from `v bounds content-desc 'Special keys. Scroll for more.'` to expose `Left`, `Right`, `Up`, and `Down`, then tap each by `content-desc`. Verify their corresponding keysym press/release in `keys.txt`.
- **Close the IME.** Start composing text again with xterm focused, tap `v tap text Hide`, and verify the `Keyboard` button and Trackpad header return. Reopen `Keyboard` before using the strip's `Enter` to flush the xterm line. Repeat with Android Back (`v adb shell input keyevent KEYCODE_BACK`) while the IME is visible. Confirm the composed text arrived for both paths. Stop only your observer terminals with Ctrl+C.

## Gotchas

- `adb shell input text` sends key events and cannot prove an IME suggestion or composition path. If the image's IME does not offer suggestions, report that case blocked or repeat on a dedicated handset with a compatible IME.
- Backspace may edit uncommitted composition locally. For desktop Backspace proof, start with an empty composing buffer.
- The xterm fixture writes canonical lines only after Enter; the `xev` fixture is the separate key-level check. A desktop hardware modifier or unsupported layout can prevent delivery.
- The X11 layout restriction does not apply to the macOS companion, which sends Unicode text. For native verification, grant Accessibility, focus a disposable TextEdit document, type from the phone and save the received text. A receiver that only handles physical key codes may ignore Unicode input.

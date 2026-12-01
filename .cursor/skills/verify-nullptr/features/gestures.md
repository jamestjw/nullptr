# Use the phone as a trackpad

Slide to move the X11 pointer, tap to click, hold and slide to drag, or use two fingers to right-click or scroll.

## Sub-features

- `move` changes the pointer location without pressing a button.
- `click` sends a left-button press and release.
- `drag` keeps the left button down during motion and releases it on lift.
- `right-click` sends a right-button press and release.
- `scroll` sends vertical and horizontal wheel events without moving the pointer.

## How to get to it (user POV)

- Open a paired **nullptr trackpad**, wait for `Connected`, and use the large Trackpad surface.

## Driving it with ADB and UIAutomator

Preconditions: connected Trackpad, isolated display, and `xev` and `xdotool` installed. For precise hold-then-slide and two simultaneous fingers, use a dedicated Android handset when the emulator cannot generate the gesture. First stop the emulator app (`v adb shell am force-stop com.nullptr.trackpad`), then `v stop-companion` and `v start-companion --pair` and pair the dedicated handset with the new code. Use `adb -s "$PHONE_SERIAL" exec-out screencap -p` for handset captures. This replaces the credential for this run only.

- **Start the desktop observer.** Run `v desktop stdbuf -oL xev -geometry 900x700+0+0 -name nullptr-verify > "$proof/pointer-events.txt"` in a separate terminal. Keep that observer under your control and stop it with Ctrl+C. Place the pointer near the middle with `v desktop xdotool mousemove 450 350`; this sets up the desktop and is not proof of phone input.
- **Find the pad.** Use `read -r x1 y1 x2 y2 < <(v bounds content-desc 'Trackpad. Slide to move. Tap to click. Hold to drag. Two fingers to scroll or right-click.')`. Set `x=$(((x1+x2)/2))`, `y=$(((y1+y2)/2))` and `dx=$(((x2-x1)/8))`. Capture `v capture gestures-before` on the emulator.
- **Move and click.** Record `v adb shell input touchscreen swipe "$x" "$y" "$((x+dx))" "$y" 250` and `v adb shell input touchscreen tap "$x" "$y"` separately; check the observer for motion without a button press from the swipe, then a button 1 press and release from the tap.
- **Drag and right-click.** Hold one finger still for over 420 ms, slide without lifting, then release. Assert button 1 press, motion with Button1Mask (`state 0x100` with no other modifiers), and button 1 release in that order. Quickly tap with two fingers together (within 300 ms); assert button 3 press and release. Capture the physical sequence on video if the handset is driven by hand.
- **Scroll.** Slide two fingers together vertically and then horizontally. Assert wheel buttons 4/5 and 6/7, respectively, and that `v desktop xdotool getmouselocation --shell` gives the same `X` and `Y` before and after scrolling. Record both directions. On a dedicated handset, uninstall the debug app after collecting proof.
- **macOS Dock hover.** On an Accessibility-enabled macOS session, enable automatic Dock hiding in System Settings. From the Android pad, move the pointer into the Dock edge and continue sliding toward the edge without clicking. Record both screens and verify the Dock reveals and responds to hover. Use the native companion; X11 motion evidence cannot cover Dock behavior.

## Gotchas

- ADB `input swipe` is single-touch and starts moving immediately. It cannot prove a hold-then-slide or a simultaneous two-finger path.
- Keep the pointer inside the observer window and away from screen edges. Separate fixture-generated motion from phone-generated motion in the transcript.
- If dedicated multitouch hardware is missing, mark the affected journeys blocked.
- If a disposable macOS desktop with Accessibility permission is unavailable, report the native Dock path as unverified.

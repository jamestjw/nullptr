# Change pointer settings

Adjust pointer speed and reverse the direction of two-finger scrolling. Changes apply on returning to Trackpad and persist after reopening the app.

## Sub-features

- `sensitivity` changes the distance moved for the same phone swipe.
- `invert` reverses wheel direction for the same two-finger slide.
- `settings-return` returns to Trackpad through the onscreen button or Android Back.
- `settings-persist` restores the selected values after an app restart.

## How to get to it (user POV)

- From Trackpad, tap `Settings`. Use `Pointer sensitivity` and `Invert scroll`, then choose `Back to trackpad` or Android Back.

## Driving it with ADB and UIAutomator

Preconditions: connected Trackpad, isolated X11 observer as in [Trackpad gestures](gestures.md), and true multitouch for the inverted scroll check. For the dedicated handset method see that feature; perform both the setting change and the corresponding gesture on that handset.

- **Adjust sensitivity.** Run `v tap text Settings` and `v capture settings-before`. Read `v bounds content-desc 'Pointer sensitivity'` and tap near the left then the right end using `v adb shell input tap X Y` with coordinates within the measured slider bounds. Record the percentage after each setting and use `v tap text 'Back to trackpad'`. From the same desktop pointer start, repeat the same pad swipe at both settings. Compare before/after coordinates from `v desktop xdotool getmouselocation --shell`. Higher sensitivity must produce greater travel.
- **Reverse scroll.** Open `Settings`, record `Invert scroll`'s checked state, use `v tap text 'Invert scroll'` on the emulator or the same labeled switch on the dedicated handset, then return by Android Back (`v adb shell input keyevent KEYCODE_BACK` on the emulator). Send the same vertical two-finger slide before and after the change. Assert opposite wheel buttons in `xev` and no cursor movement.
- **Check persistence.** Use `v adb shell am force-stop com.nullptr.trackpad` and `v adb shell am start -W -n com.nullptr.trackpad/.MainActivity`, then `v tap text Settings`. Use `v capture settings-reopened`; verify the percentage and `checked` value match the last selection.

## Gotchas

- A fresh app uses `Pointer sensitivity · 100%` and an unchecked `Invert scroll`.
- Measure pointer travel away from desktop edges; clipping can hide a change in sensitivity.
- Checking the switch and reopening Settings proves persistence, but it cannot prove wheel reversal without the paired two-finger drive.
- Invert scroll reverses both axes; use a horizontal slide as well when checking horizontal wheel behavior. Settings apply across saved computers.

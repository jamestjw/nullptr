# Manage saved computers

Pair multiple desktop companions, choose which one receives input, and rename or forget a saved computer from Android.

## Sub-features

- `add` saves and selects another address.
- `switch` chooses another saved computer and remembers it after relaunch.
- `rename` changes the displayed name; a blank name restores the address.
- `forget` removes a saved computer after confirmation and uses another saved computer if one remains.

## How to get to it (user POV)

- Open **Devices** from connected Trackpad. Choose **Add computer** to add a companion or **Use** on a saved computer to select it.
- Choose **Manage → Rename** or **Manage → Forget** on a saved computer. **Manage → Pair again** is covered by [Pair a computer](pairing.md).

## Driving it with ADB and UIAutomator

Preconditions: launch with `SECOND_COMPANION_PORT=47824` or another free port, manually pair the unnamed primary, and run doctor. Set `second=$(cat "$RUN/work/host"):$(cat "$RUN/work/second-port")`.

- **Add.** Run `v start-second`, then `v doctor`, tap `v tap text Devices` and `v tap text 'Add computer'`. Use the [manual pairing recipe](pairing.md) with the code from `v pairing-line second`, keeping `$address` set to the primary. Require `Connected · $second` and `stat -c '%a %s' "$RUN/work/config-second/nullptr/token"` equal to `600 65`.
- **Switch.** Open Devices, verify the second entry is current and the primary has `Use $address`, then run `v tap content-desc "Use $address"`. Verify `Connected · $address`; use `ss -Htn state established "sport = :${address##*:}"` for the primary and the same command with `${second##*:}` for the second. The primary must have an established connection; allow up to 15 seconds for the second's idle pairing HTTP connection to close before asserting its port is clear. Select the second with `v tap content-desc "Use $second"`, restart the Android app, and verify it still connects to the second.
- **Rename.** On Devices, use `v tap content-desc "Manage $second"` and `v tap text Rename`. Wait for the dialog and tap its field (`v tap text "$second"` uses the address hint). Run `v adb shell input text Desk%sTwo`, verify the field contains `Desk Two`, then choose Save (`v tap resource-id android:id/button1`). Verify `Desk Two` and its address on Devices, then return to Trackpad and assert `Connected · Desk Two`. Run `v doctor` again. Clear the name and save to exercise address fallback.
- **Forget.** Open Devices, tap `v tap content-desc 'Manage Desk Two'` (or `Manage $second` after clearing the name), then `v tap text Forget`. In the confirmation dialog choose Cancel (`v tap resource-id android:id/button2`) and verify the entry remains. Reopen and confirm Forget (`v tap resource-id android:id/button1`). Assert the second entry disappears, the primary becomes current, and Trackpad connects to the primary without another code. Forget the last entry and verify `Pair a computer` returns. Save credential metadata only: forgetting from Android does not remove a companion's token file.

## Gotchas

- A second address requires a second companion listener. Do not run two phone clients against a single companion or pair a user's desktop for the fixture.
- Two ports on the same host still identify different saved computers. Check the active port as well as the rendered label when proving a switch.
- Device names are optional. `Manage` and `Use` accessibility labels use the current name or address; read fresh UI bounds after changing it.

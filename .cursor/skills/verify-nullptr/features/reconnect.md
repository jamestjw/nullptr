# Reconnect to a paired computer

The phone reconnects to its saved desktop after reopening the app or after a temporary companion outage, without asking for a new code.

## Sub-features

- `reopen` reconnects after Android backgrounds or restarts the app.
- `retry` reports an outage and reconnects when the same companion comes back.
- `persist` preserves the desktop credential and restores keyboard and trackpad availability.

## How to get to it (user POV)

- From a connected Trackpad, leave the app and reopen **nullptr trackpad**. Also test an app restart.
- From a connected Trackpad, stop the terminal companion with Ctrl+C and run it again without `--pair`.

## Driving it with ADB and UIAutomator

Preconditions: finish manual pairing, set `address` and `proof` as in the index, and run `v doctor`. Take `v capture reconnect-before` and record `stat -c '%a %s %y' "$RUN/work/config/nullptr/token" > "$proof/token-before.txt"`.

- **Background and reopen.** Record `v adb shell input keyevent KEYCODE_HOME` and `v adb shell am start -W -n com.nullptr.trackpad/.MainActivity`; use that activity launch as the equivalent of tapping the launcher icon. Wait for `Connected · $address`, with the `Keyboard` button enabled. Save `v capture reconnect-foreground`.
- **Restart the app.** Run `v adb shell am force-stop com.nullptr.trackpad`, then `v adb shell am start -W -n com.nullptr.trackpad/.MainActivity`. Capture `v capture reconnect-app` once connected. `Pair a computer` must not be required.
- **Stop the companion.** Run `v stop-companion`, which sends SIGTERM to the owned process just as a graceful terminal stop closes the active session. Wait for `Connection lost · $address` and `Retrying…` on separate lines in decoded UI text (it can alternate with `Connecting to …`). Save `v capture reconnect-offline`; the Trackpad surface and `Keyboard` must be disabled.
- **Restart the companion.** Run `v start-companion` without `--pair`. Wait for `Connected · $address`, verify both controls are enabled, save `v capture reconnect-restored`, and run `v doctor | tee "$proof/doctor-restored.txt"`. Save the same `stat` as `token-after.txt` and compare with `cmp "$proof/token-before.txt" "$proof/token-after.txt"`. Compare the token contents privately or verify they are byte-for-byte unchanged by computing before/after hashes in memory, without archiving either hash.

## Gotchas

- Keep the Trackpad app in the foreground for the outage case; Android intentionally stops trying while it is backgrounded.
- Keep the same `XDG_CONFIG_HOME`, address, and port on restart. A new port is a different saved address; `--pair` tests a different journey.
- App relaunch alone cannot prove recovery from a desktop outage. Capture the disabled and restored states.
- This recipe leaves the entry unnamed so the status shows its address. Use the saved name if renamed. Persisting the selection among multiple entries is covered by [Saved computers](devices.md).

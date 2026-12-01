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

Preconditions: pair the unnamed primary and run doctor. The current launcher supports one companion; start a second real companion in a separate shell without exposing its pairing code in proof:

```bash
host=$(cat "$RUN/work/host")
second_port=47824
second="$host:$second_port"
printf '%s\n' "$second_port" > "$RUN/work/second-port"
mkdir -m 700 -p "$RUN/work/config-second"
env DISPLAY=":$(cat "$RUN/work/display")" XAUTHORITY="$RUN/work/Xauthority" \
    XDG_CONFIG_HOME="$RUN/work/config-second" "$RUN/work/nullptr-companion" \
    --listen "$host" --port "$second_port" > "$RUN/work/companion-second.log" 2>&1 &
second_pid=$!
printf '%s\n' "$second_pid" > "$RUN/work/companion-second.pid"
for _ in $(seq 1 10); do
    grep -Fq "Pair at $second with code " "$RUN/work/companion-second.log" && break
    sleep 1
done
test "$(curl -sS --noproxy '*' --max-time 2 -o /dev/null -w '%{http_code}' \
    "http://$second/v1/input")" = 401
```

Keep `second_pid` in the shell used for the journey. Read the second code into a shell variable without printing it:

```bash
read -r _ _ _ _ _ second_code _ < <(grep -m1 "^Pair at $second with code " "$RUN/work/companion-second.log")
```

- **Add.** Use `v tap text Devices` and `v tap text 'Add computer'`. Follow the [manual pairing route](pairing.md), entering `$second` and `$second_code`. Require `Connected · $second`, a 401 response from the second listener without credentials, and `stat -c '%a %s' "$RUN/work/config-second/nullptr/token"` equal to `600 65`. `v doctor` checks the recorded second listener and the active connection.
- **Switch.** Open Devices, verify the second entry is current and the primary has `Use $address`, then run `v tap content-desc "Use $address"`. Verify `Connected · $address`; use `ss -Htn state established "sport = :${address##*:}"` for the primary and the same command with `${second##*:}` for the second. The primary must have an established connection; allow up to 15 seconds for the second's idle pairing HTTP connection to close before asserting its port is clear. Select the second with `v tap content-desc "Use $second"`, restart the Android app, and verify it still connects to the second. Check the active socket with `ss` and run `v doctor` to confirm the selected owned companion.
- **Rename.** On Devices, use `v tap content-desc "Manage $second"` and `v tap text Rename`. Wait for the dialog and tap its field (`v tap text "$second"` uses the address hint). Run `v adb shell input text Desk%sTwo`, verify the field contains `Desk Two`, then choose Save (`v tap resource-id android:id/button1`). Verify `Desk Two` and its address on Devices, then return to Trackpad and assert `Connected · Desk Two`. Clear the name and save to exercise address fallback.
- **Forget.** Open Devices, tap `v tap content-desc 'Manage Desk Two'` (or `Manage $second` after clearing the name), then `v tap text Forget`. In the confirmation dialog choose Cancel (`v tap resource-id android:id/button2`) and verify the entry remains. Reopen and confirm Forget (`v tap resource-id android:id/button1`). Assert the second entry disappears, the primary becomes current, and Trackpad connects to the primary without another code. Forget the last entry and verify `Pair a computer` returns. Save credential metadata only: forgetting from Android does not remove either companion's token file. Stop the second companion with `kill -TERM "$second_pid"` after the journey; the primary is stopped by `v cleanup`.

## Gotchas

- A second address requires a second companion listener. Do not run two phone clients against a single companion or pair a user's desktop for the fixture.
- Two ports on the same host still identify different saved computers. Check the active port as well as the rendered label when proving a switch.
- Device names are optional. `Manage` and `Use` accessibility labels use the current name or address; read fresh UI bounds after changing it.

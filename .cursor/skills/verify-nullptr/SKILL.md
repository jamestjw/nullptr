---
name: verify-nullptr
description: Verify the real nullptr Android trackpad UI and desktop companion. Use for pairing, saved computers, reconnects, pointer gestures, settings, or remote keyboard input; the scripted harness runs on Linux X11.
---

# Verify nullptr

The Android app is the primary surface. The companion CLI prints onboarding details and delivers phone input to Linux X11 or macOS. Read the [feature map](features/README.md) before choosing a journey.

## Launch

Run from the repository root on Linux. Supply a full JDK 17 or 21 in `JAVA_HOME`, and an Android SDK with platform 35 and build tools 35.0.0 in `ANDROID_HOME`. Install the Android Emulator, `system-images;android-35;default;x86_64`, and put `adb` on `PATH`. If the emulator and image are in a separate SDK, export `ANDROID_EMULATOR_SDK` pointing to that SDK. The x86_64 AVD needs working KVM. On Fedora, use the companion build dependencies in the root README and install `xorg-x11-server-Xvfb`, `xorg-x11-xauth`, `xdpyinfo`, `tmux`, and `python3`. A non-default Xvfb binary can be selected with `XVFB`. Use `xev`, `xdotool`, and `xterm` for desktop observation and fixture setup where the map calls for them.

The host must already be signed in to Tailscale and have a local Tailscale IPv4 (`tailscale ip -4`). The local emulator reaches that address through the emulator's host networking; this does not exercise traffic from a second tailnet node. For a firewall or real tailnet routing change, additionally repeat the user journey on a dedicated phone on the same tailnet. Never borrow a paired phone or point a proof at the user's running companion.

```bash
set -o pipefail
ROOT=${TMPDIR:-/tmp}
if [ -d /tmp/opencode ]; then ROOT=/tmp/opencode; fi
RUN=$(mktemp -d "$ROOT/nullptr-verify.XXXXXXXX")
CTL=.cursor/skills/verify-nullptr/scripts/control-nullptr
v() { "$CTL" "$RUN" "$@"; }
v launch
v doctor | tee "$RUN/proof/doctor-before.txt"
```

Keep the `RUN` path or restore it and the `v` function in subsequent shells. `launch` runs `./gradlew :android:assembleDebug` and the CGO companion build, starts a private Xvfb with XTEST, binds the companion to the actual Tailscale IPv4, then boots a fresh AVD and installs and opens `com.nullptr.trackpad/.MainActivity`. Ready means the companion owns its listener and the app shows `Pair a computer`. No seed data or migrations are needed. Create the first credential through the Android UI.

The default extra companion port is `47823`; the default emulator console/ADB ports are `5558`/`5559`. Export `COMPANION_PORT` and `EMU_PORT` before `launch` if any are occupied. Each launch has its own tmux socket, X display, configuration directory, and AVD. One companion accepts one active phone session. Builds in the same checkout share Gradle outputs; build sequentially or use separate checkouts when verifying different revisions concurrently.

## Doctor

Run `v doctor` when anything looks off. It checks the owned emulator and listeners, the installed APK and companion against launch hashes, and either a fresh pairing form with an unconsumed code or the app's `Connected · <name or address>` state with an established connection on exactly one owned companion port. It probes the listeners with an unauthenticated `GET /v1/input`, which must return 401 and cannot take the active input slot. Before pairing, this proves the auth gate is up; complete the real pairing journey to prove the emulator can reach it. Doctor does not change pairing or preferences.

Just after switching away from a newly paired computer, allow up to 15 seconds for its idle HTTP pairing connection to expire before expecting doctor to see only one connected port.

## Drive

Use the mapped Android UI route. `v ui` returns UIAutomator XML; `v tap text 'Pair computer'` and `v tap content-desc 'Pointer sensitivity'` resolve exact app labels to current bounds before injecting taps. For unlabeled fields or gestures, use `v bounds` with the map's handle and derive coordinates from the current rectangle. Use `v adb shell input …` for single-contact gestures or key events. Use the device methods in the feature map for camera and simultaneous touch; report missing capabilities as blockers. `v desktop …` runs an observer against the isolated X server.

## Evidence

Keep proof under `$RUN/proof`; record the run path, acted-on entry points, steps, exit codes, and pass/fail outcomes in `journey.txt`. Use `v capture LABEL` for a UI snapshot and screenshot before and after the action. For input, record the action and the desktop event stream or a saved file from the receiving desktop app. For pairing, verify a token file exists with the expected metadata and confirm that both apps can restart with that credential. Do not archive raw pairing logs, codes, QR images, token contents, or snapshots that show unredacted credentials.

Drive the same UI or CLI available to a user. Do not set preferences, replay WebSocket input, or seed a token as a substitute for a mapped journey. Xvfb and the AVD replace the display and handset, while the app, companion, pairing protocol, and XTEST driver are real. If using a dry run or test mode for a different check, verify its external effects independently. List each unmet precondition or unexercised entry point separately from passes.

## Cleanup

```bash
v cleanup
test ! -e "$RUN/work"
ls -lh "$RUN/proof"
```

Run cleanup after failed attempts too. It targets the run's emulator and private tmux server and removes its scratch state. It leaves proof and built checkout outputs in place. It does not stop Tailscale, the shared ADB server, or other companion instances.

## Helpers

`scripts/control-nullptr` is executable; invoke it via `v` above or as `.cursor/skills/verify-nullptr/scripts/control-nullptr "$RUN" COMMAND`. Commands: `launch`, `doctor`, `ui`, `bounds ATTRIBUTE VALUE`, `tap ATTRIBUTE VALUE`, `capture LABEL`, `adb …`, `desktop …`, `pairing-line [primary|second]`, `stop-companion`, `start-companion [--pair]`, `start-second`, and `cleanup`. `pairing-line` is for interactive use; its output contains the live code. For the Devices journey, set `SECOND_COMPANION_PORT=47824` (or another free port) at launch and then run `v start-second`. The second companion uses the same build and private X display but a separate listener and credential directory. Keep this option unset for single-computer runs.

# nullptr verification map

Read the matching journey before interacting with the app. Each mapped entry point needs its own evidence; one path passing does not cover another.

## Baseline preconditions

- Launch and run doctor using [SKILL.md](../SKILL.md). Start on `Pair a computer` unless the feature requires an authenticated `Connected · <address>` session.
- For a paired baseline, use manual pairing below on a fresh launch. On a shared tailnet use the isolated ports, display, and token location from the launcher.

## Driving conventions

- Examples assume the `v` shell function, `$RUN`, `address=$(cat "$RUN/work/host"):$(cat "$RUN/work/port")`, and `proof=$RUN/proof`.
- Take fresh Android bounds after transitions. Use semantic UI labels where available; constrain coordinates for gestures to the bounds of the intended view.
- Log actions in `journey.txt` before executing them. Save screenshots/XML and independent desktop or file state as applicable. Report blocked or unverified paths and the unmet precondition; never substitute a fixture or lower the acceptance check to pass.

## Features

- [Pair a computer](pairing.md) — manual form, QR camera, replacement and cancel.
- [Saved computers](devices.md) — add, switch, rename, and forget computers.
- [Reconnect](reconnect.md) — phone app and companion restarts without re-pairing.
- [Trackpad gestures](gestures.md) — move, click, drag, right-click, and scroll.
- [Remote keyboard](keyboard.md) — IME text and special keys in the focused desktop window.
- [Volume control](volume.md) — on-screen −, Mute, and + send the desktop's volume keys.
- [Phone microphone](microphone.md) — phone audio as an input device on the computer.
- [Settings](settings.md) — sensitivity, inverted scroll, and persistence.

# Use your Android phone as a trackpad for Linux or macOS

1. Connect your phone and computer to the same Tailscale network.
2. Install either Android APK from [GitHub Releases](https://github.com/jamestjw/nullptr/releases/latest), or build one locally using the instructions below.
3. Follow the [macOS installation steps](#start-the-companion-at-login-on-macos) or the [Fedora installation steps](#start-the-companion-at-login-on-fedora). For a manual install, extract the companion archive and run `./nullptr-companion` from Terminal on macOS or an X11 session on Linux.
4. When the companion shows a pairing code, open **nullptr trackpad** or **nullptr RN trackpad** and tap **Scan pairing QR**. The QR prefers MagicDNS when available and includes the Tailscale IPv4 address as a fallback. For manual pairing, enter the MagicDNS name or Tailscale IPv4 address and the code shown in the terminal. Add `:port` if the companion uses a nondefault port.

Keep the companion running while you use the trackpad. Tap to click. Hold and slide to drag. Slide two fingers to scroll, or tap with two fingers to right-click. Open **Settings** to adjust pointer sensitivity or reverse scrolling.

Open **Devices** on the trackpad to pair another computer, rename a saved computer, or switch to it. The app remembers your selection and sends input to one computer at a time.

Tap **Keyboard** to type into the focused desktop window. If your phone keyboard shows a word in its suggestion bar, press Space or pick the suggestion to send it. When the phone keyboard opens in either Android app, tap Esc, Tab, Backspace, Enter, or an arrow key in the two rows above it. Tap **Hide** to close the keyboard.

On X11, the companion sends characters available in the active layout with an unmodified key or Shift. On macOS it sends Unicode text to the focused app; apps that only accept physical key codes may not handle that text. If **Keyboard** is disabled while the trackpad is connected, update the companion.

Use the **−**, **Mute**, and **+** buttons next to **Keyboard** to change the computer's volume. Hold **−** or **+** to keep changing it. **Mute** mutes or unmutes the computer. The phone's own volume buttons still control the phone. The companion presses the computer's own volume keys, so it uses your desktop's volume step and on-screen indicator. On Linux, your desktop must handle the volume keys. GNOME, KDE Plasma, Xfce, and the default i3 configuration do. On macOS, HDMI and DisplayPort outputs have no volume control, so these buttons do nothing while one of them is the sound output. If the volume buttons are disabled while the trackpad is connected, update the companion.

To use your phone as the computer's microphone, tap **Use as mic** and allow microphone access. Then choose **nullptr phone microphone** as the input in your call app or sound settings. The input appears on the computer only while the microphone is on. It stays on when you lock the phone or open another app. To stop it, tap **Turn mic off** in the app or **Turn off** in the notification, or swipe the app away. Pairing or switching computers also turns it off.

The microphone needs a Linux computer that runs PipeWire and has a `pw-cat` command with the `--raw` option, such as Fedora 43 with the `pipewire-utils` package. The app hides the button for computers that can't use it, including Macs. If the button is disabled while the trackpad is connected, update the companion.

The companion listens on TCP port `47822` at its Tailscale IPv4 address. Tailscale encrypts the connection. If the phone cannot connect, check that your tailnet policy and desktop firewall allow the phone to reach that port.

To display a pairing QR while the companion is running, open a terminal on the computer and run `~/.local/bin/nullptr-companion --show-qr`. Use `./nullptr-companion --show-qr` for a manual install, and include `--port` if the companion uses a custom port. The code is valid for up to 10 minutes. Displaying it leaves your current phone connected. To pair a replacement, disconnect the current phone first; completing the pairing replaces the saved credential.

## Start the companion at login on macOS

Use macOS 13 or later. Install `jq` with `brew install jq` if you use Homebrew. Start Tailscale.

1. If the companion is running in Terminal, press Ctrl+C to stop that copy.
2. From the project root, run `./install-companion.sh` without `sudo`. The installer checks the release archive and registers a LaunchAgent for your account.
3. In **System Settings**, open **Privacy & Security**, then **Accessibility**. Click **+**, press Cmd+Shift+G, and enter `~/.local/bin/nullptr-companion`. Enable the companion in the list so it can send input when it runs in the background.
4. If you have already paired, skip to step 7. Otherwise, run `~/.local/bin/nullptr-companion --pair` in Terminal. If macOS asks for Accessibility permission for your terminal app, grant it and run the command again.
5. Scan the pairing QR code in **nullptr trackpad**. After the phone connects, press Ctrl+C in Terminal to stop the pairing session.
6. Run `launchctl kickstart "gui/$UID/com.nullptr.companion"` to start the background companion.
7. Run `launchctl print "gui/$UID/com.nullptr.companion"` and look for `state = running`. You can close Terminal once the companion runs in the background.

At your next login, `launchd` starts the companion and retries if Tailscale is still starting.

Use these commands to maintain the companion:

- To see recent startup errors, run `tail ~/Library/Logs/nullptr-companion.log`.
- Run `./install-companion.sh` again to update the companion.
- Run `./uninstall-companion.sh --keep-token` to remove the companion and keep your pairing. To delete the pairing credential too, use `--purge` instead.

If Gatekeeper blocks a companion you downloaded by hand, look for **Open Anyway** under **Privacy & Security** after the first launch attempt. You can also [build the companion from source](#build-both-apps).

## Build the apps

For the Kotlin app, use JDK 17 or 21. Set `ANDROID_HOME` to an Android SDK with platform 35 and build tools 35.0.0.

```sh
./gradlew :android:assembleDebug
adb install -r android/build/outputs/apk/debug/android-debug.apk
```

For the React Native app, see the [Android build instructions](react-native/README.md).

Install Go 1.25 or later. On Fedora, install GCC, pkg-config, `libX11-devel`, `libXtst-devel`, and `libxkbcommon-devel`. On macOS, install the Xcode Command Line Tools (`xcode-select --install`). From the project root, run:

```sh
mkdir -p companion/build
(cd companion && CGO_ENABLED=1 go build -o build/nullptr-companion .)
```

## Start the companion at login on Fedora

On Fedora x86-64, install Tailscale, `curl`, and `jq`. Run the installer from your X11 desktop session without `sudo`:

```sh
./install-companion.sh
```

The installer downloads the latest stable release, checks its checksum, and puts the binary in `~/.local/bin`. It installs a systemd user service and an XDG autostart entry. On Fedora i3, `dex-autostart` starts the service when you log in. If your phone is already paired and the port is free, the installer starts the service right away.

If a companion is already running in a terminal, stop it with Ctrl+C and run `systemctl --user start nullptr-companion.service`. Rerun the installer to update. It preserves your pairing and firewall settings.

To revoke the current pairing, run `./reset-pairing.sh`. It stops the service and deletes the desktop credential. Follow the printed commands to show a new QR code and restart the service after pairing. You can keep the Android app's data.

Check the service with `systemctl --user status nullptr-companion.service`. Read errors with `journalctl --user -u nullptr-companion.service`.

Run `./uninstall-companion.sh` to stop the service and remove the binary, service file, and login entry. The script asks whether to delete the pairing credential. It keeps the credential by default and when run without a terminal. Use `--purge` to delete it or `--keep-token` to keep it without a prompt.

## Publish a release

GitHub Actions builds both Android apps and the Linux and macOS companions on pushes to `main` and on pull requests. Download `android-debug-apk` for the Kotlin app or `android-react-native-debug-apk` for the React Native app from the run's **Artifacts** section. Use release APKs for updates because GitHub Actions can sign debug APKs with a different key on each run.

To publish a release, push a new `vMAJOR.MINOR.PATCH` tag from `main`. For example:

```sh
git tag v0.1.0
git push origin v0.1.0
```

The workflow attaches both signed Android APKs, the Linux x86-64 and both macOS companion archives, and `SHA256SUMS.txt` to the GitHub release. Choose `nullptr-android-v*.apk` for the Kotlin app or `nullptr-android-react-native-v*.apk` for the React Native app. Increase the version tag for each release so Android accepts the APK as an update.

If you installed a debug APK, uninstall it before installing the first release APK, then pair again. Later release APKs install over the previous release and keep your pairing.

GitHub Actions signs the release APK with the keystore in `ANDROID_KEYSTORE_BASE64` and unlocks it with `ANDROID_KEYSTORE_PASSWORD`. Back up the PKCS#12 keystore and password. Use the same signing key, with alias `nullptr`, for future updates.

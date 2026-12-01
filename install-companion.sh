#!/usr/bin/env bash
set -euo pipefail

die() {
    printf 'nullptr installer: %s\n' "$*" >&2
    exit 1
}

if [[ $# -ne 0 ]]; then
    die "usage: $0"
fi
case "$(uname -s):$(uname -m)" in
    Linux:x86_64) platform=linux-x86_64 ;;
    Darwin:arm64) platform=macos-arm64 ;;
    Darwin:x86_64) platform=macos-x86_64 ;;
    *) die 'supported platforms are x86-64 Linux, Apple Silicon macOS, and Intel macOS' ;;
esac
if ((EUID == 0)); then
    die 'run this as your desktop user, without sudo'
fi

bin_dir="$HOME/.local/bin"
commands=(curl jq tar)
if [[ $platform == linux-* ]]; then
    commands+=(sha256sum flock ss systemctl tailscale)
    checksum=(sha256sum --check --status)
    stat_args=(-c %a --)
    mv_args=(-fT)
else
    if [[ $platform == macos-x86_64 && $(sysctl -n sysctl.proc_translated 2>/dev/null) == 1 ]]; then
        platform=macos-arm64
    fi
    commands+=(shasum launchctl)
    checksum=(shasum -a 256 --check --status)
    stat_args=(-f %Lp)
    mv_args=(-fh)
fi
for command in "${commands[@]}"; do
    command -v "$command" >/dev/null || die "required command not found: $command"
done

if [[ $platform == linux-* ]]; then
    config_home=${XDG_CONFIG_HOME:-"$HOME/.config"}
    runtime_dir=${XDG_RUNTIME_DIR:-"/run/user/$EUID"}
    unit_dir="$config_home/systemd/user"
    autostart_dir="$config_home/autostart"
    unit=nullptr-companion.service

    manager_env=$(systemctl --user show-environment) ||
        die 'cannot reach the systemd user manager; run this from your desktop session'
    exec 9>"$runtime_dir/nullptr-install.lock"
    flock -n 9 || die 'another nullptr maintenance command is running'
fi

scratch=$(mktemp -d)
staged=
cleanup() {
    if [[ -n $staged ]]; then
        rm -f -- "$staged"
    fi
    rm -rf -- "$scratch"
}
trap cleanup EXIT

download() {
    curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
        --retry 3 --connect-timeout 10 --max-time 120 --output "$2" "$1"
}

repo=jamestjw/nullptr
download "https://api.github.com/repos/$repo/releases/latest" "$scratch/release.json"
tag=$(jq -er 'select(.draft == false and .prerelease == false) | .tag_name' "$scratch/release.json") ||
    die 'could not determine the latest stable GitHub release'
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "unexpected release tag: $tag"

archive="nullptr-companion-$platform-$tag.tar.gz"
if ! jq -e --arg archive "$archive" 'any(.assets[]; .name == $archive)' "$scratch/release.json" >/dev/null; then
    die "stable release $tag does not include a companion for $platform"
fi
release_url="https://github.com/$repo/releases/download/$tag"
printf 'Downloading nullptr companion %s...\n' "$tag"
download "$release_url/$archive" "$scratch/$archive"
download "$release_url/SHA256SUMS.txt" "$scratch/SHA256SUMS.txt"
awk -v archive="$archive" '
    NF == 2 && $2 == archive && length($1) == 64 && $1 !~ /[^[:xdigit:]]/ {
        print $1 "  " archive
        count++
    }
    END { if (count != 1) exit 1 }
' "$scratch/SHA256SUMS.txt" >"$scratch/companion.sha256" ||
    die 'release does not contain exactly one checksum for the companion'
(cd "$scratch" && "${checksum[@]}" companion.sha256) ||
    die 'companion checksum does not match; installation was not changed'
[[ $(tar -tzf "$scratch/$archive") == nullptr-companion ]] ||
    die 'companion archive has unexpected contents'
tar -xOzf "$scratch/$archive" -- nullptr-companion >"$scratch/nullptr-companion"
chmod 755 "$scratch/nullptr-companion"
if ! "$scratch/nullptr-companion" --help >"$scratch/help.log" 2>&1; then
    cat "$scratch/help.log" >&2
    die 'the release companion cannot run on this system'
fi

service_changed=false
install_file() {
    local source=$1 destination=$2 mode=$3
    if [[ ! -L $destination && -f $destination && $(stat "${stat_args[@]}" "$destination") == "$mode" ]] &&
        cmp -s -- "$source" "$destination"; then
        return
    fi
    [[ -L $destination || ! -d $destination ]] || die "install destination is a directory: $destination"
    staged=$(mktemp "${destination}.XXXXXX")
    install -m "$mode" -- "$source" "$staged"
    mv "${mv_args[@]}" -- "$staged" "$destination"
    staged=
    service_changed=true
}

if [[ $platform == macos-* ]]; then
    domain="gui/$EUID"
    label=com.nullptr.companion
    service="$domain/$label"
    agent_dir="$HOME/Library/LaunchAgents"
    agent="$agent_dir/$label.plist"
    token="$HOME/Library/Application Support/nullptr/token"
    binary="$bin_dir/nullptr-companion"
    launchctl print "$domain" >/dev/null 2>&1 ||
        die 'cannot reach the launchd GUI session; run this from Terminal on your Mac'

    cat >"$scratch/$label.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.nullptr.companion</string>
    <key>LimitLoadToSessionType</key>
    <string>Aqua</string>
    <key>ProgramArguments</key>
    <array>
        <string>/bin/bash</string>
        <string>-c</string>
        <string><![CDATA[
            [[ -s "$HOME/Library/Application Support/nullptr/token" ]] || exit 0
            export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
            umask 077
            exec "$HOME/.local/bin/nullptr-companion" >/dev/null 2>>"$HOME/Library/Logs/nullptr-companion.log"
        ]]></string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <dict>
        <key>SuccessfulExit</key>
        <false/>
    </dict>
    <key>ThrottleInterval</key>
    <integer>30</integer>
</dict>
</plist>
EOF

    mkdir -p -- "$bin_dir" "$agent_dir" "$HOME/Library/Logs"
    install_file "$scratch/nullptr-companion" "$binary" 755
    install_file "$scratch/$label.plist" "$agent" 644
    launchctl enable "$service"
    if launchctl print "$service" >/dev/null 2>&1; then
        if [[ $service_changed == true ]]; then
            launchctl bootout "$service"
            launchctl bootstrap "$domain" "$agent"
        elif [[ -s $token ]]; then
            launchctl kickstart "$service"
        fi
    else
        launchctl bootstrap "$domain" "$agent"
    fi

    printf 'Installed nullptr companion %s. It starts at macOS login after pairing.\n' "$tag"
    if [[ ! -s $token ]]; then
        printf 'Start Tailscale and run %q --pair in Terminal. After pairing, press Ctrl+C and run:\n' "$binary"
        printf '  launchctl kickstart %s\n' "$service"
    fi
    printf '%s\n' 'In System Settings > Privacy & Security > Accessibility, allow the installed binary itself for background input.'
    exit 0
fi

cat >"$scratch/$unit" <<'EOF'
[Unit]
Description=nullptr trackpad companion
ConditionEnvironment=DISPLAY
StartLimitIntervalSec=0

[Service]
Type=exec
ExecCondition=/usr/bin/test -s %E/nullptr/token
ExecStart=%h/.local/bin/nullptr-companion
Restart=on-failure
RestartSec=5s
StandardOutput=null
StandardError=journal
NoNewPrivileges=yes
EOF

cat >"$scratch/nullptr-companion.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=nullptr trackpad companion
Exec=systemctl --user start nullptr-companion.service
Terminal=false
NoDisplay=true
EOF

mkdir -p -- "$bin_dir" "$unit_dir" "$autostart_dir"
install_file "$scratch/nullptr-companion.desktop" "$autostart_dir/nullptr-companion.desktop" 644
service_changed=false
install_file "$scratch/nullptr-companion" "$bin_dir/nullptr-companion" 755
install_file "$scratch/$unit" "$unit_dir/$unit" 644
systemctl --user daemon-reload
printf 'Installed nullptr companion %s. It starts at X11 desktop login.\n' "$tag"

if [[ ! -s $config_home/nullptr/token ]]; then
    printf 'To pair, run %q --pair in your X11 terminal. After pairing, press Ctrl+C and run:\n' \
        "$bin_dir/nullptr-companion"
    printf '  systemctl --user start %s\n' "$unit"
elif ! grep -q '^DISPLAY=.' <<<"$manager_env"; then
    printf 'No X11 display is available to systemd yet. The service will start at desktop login.\n'
elif systemctl --user is-active --quiet "$unit"; then
    if [[ $service_changed == true ]]; then
        systemctl --user restart "$unit"
    fi
elif [[ -n $(ss -Hltn 'sport = :47822') ]]; then
    printf 'TCP port 47822 is already in use. Stop the existing companion, then run:\n'
    printf '  systemctl --user start %s\n' "$unit"
else
    systemctl --user start "$unit"
fi

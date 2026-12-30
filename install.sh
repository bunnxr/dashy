#!/bin/sh
# Installs Dashy on a Proxmox host or any other Debian-like Linux with systemd. Where it is already installed, it is updated
# and keeps its settings and history:
#   curl -fsSL https://raw.githubusercontent.com/bunnxr/dashy/main/install.sh | sh
# Takes it away again, but keeps the settings and the history:
#   curl -fsSL https://raw.githubusercontent.com/bunnxr/dashy/main/install.sh | sh -s uninstall
#
# Everything is in the home folder of whoever runs this, in ~/dashy: settings.env, dashy.db (the history), app/, claude/ (Claude Code
# with its login), and node/ if the system has no recent Node. Outside it there is only /etc/systemd/system/dashy.service, curl if it was
# missing, and on Proxmox a user that can only look and /etc/claude-code, which keeps Claude from doing anything on that machine.
# Nothing is upgraded.
#
# In a terminal it first asks which features to install (features.txt) and remembers that as FEATURES in settings.env.
# Every step looks at what is there and adds only what is missing, so an update also brings what is new in this script. Keep it so.
set -eu

say() { printf '%s\n' "$*"; }
die() { say "$*" >&2; exit 1; }
as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
as_user() { if [ "$(id -un)" = "$user" ]; then "$@"; else runuser -u "$user" -- env HOME="$home" "$@"; fi; }
recent() { as_user "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)' 2>/dev/null; }

setting() { sed -n "s/^$1=//p" "$dir/settings.env" | tail -n 1; }
# Switches a setting on, unless it already has a value.
set_setting() {
  [ -z "$(setting "$1")" ] || return 0
  if grep -q "^# *$1=" "$dir/settings.env"; then as_user sed -i "s|^# *$1=.*|$1=$2|" "$dir/settings.env"
  else printf '%s=%s\n' "$1" "$2" | as_user tee -a "$dir/settings.env" >/dev/null; fi
}

answers() {
  port=$(setting PORT); port=${port:-8790}
  host=$(setting HOST); case $host in ''|0.0.0.0) host=localhost ;; esac
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    sleep 1
    if curl -fs -o /dev/null "http://$host:$port/"; then return 0; fi
  done
  return 1
}

get_packages() {
  missing=
  command -v curl >/dev/null || missing="$missing curl"
  [ -e /etc/ssl/certs/ca-certificates.crt ] || missing="$missing ca-certificates"
  [ -n "$missing" ] || return 0
  command -v apt-get >/dev/null || die "Install these first:$missing"
  say "Installing$missing..."
  # Proxmox without a subscription cannot read one of its own lists. The rest is still updated, so that is no reason to stop.
  as_root apt-get update -q </dev/null || say "Not every package list could be updated. Going on."
  as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends --no-upgrade --no-remove $missing </dev/null || die "Could not install$missing."
}

get_node() {
  system=$(command -v node || true)
  if recent "$dir/node/bin/node"; then node=$dir/node/bin/node; return; fi
  if [ -n "$system" ] && recent "$system"; then node=$system; return; fi
  say "Getting Node..."
  case $(uname -m) in x86_64) kind=x64 ;; aarch64) kind=arm64 ;; *) die "No Node for $(uname -m)." ;; esac
  from=https://nodejs.org/dist/latest-v24.x
  line=$(curl -fsSL "$from/SHASUMS256.txt" | grep "linux-$kind\.tar\.gz\$") || die "Could not reach nodejs.org."
  name=${line##* }
  as_user curl -fsSL "$from/$name" -o "$temp/$name"
  (cd "$temp" && printf '%s\n' "$line" | sha256sum -c - >/dev/null) || die "The Node download is damaged. Try again."
  as_user rm -rf "$dir/node"; as_user mkdir -p "$dir/node"
  as_user tar -xzf "$temp/$name" -C "$dir/node" --strip-components=1 --no-same-owner
  node=$dir/node/bin/node
  recent "$node" || die "Node does not run here."
}

# Claude Code is only for Dashy, so all of it is in ~/dashy/claude, its login too: that folder is its home. A claude somewhere else
# on this machine is neither used nor changed.
as_claude() { as_user env HOME="$dir/claude" "$@"; }

# One that is there but does not run, after a download that broke off, counts as missing.
find_claude() {
  claude=$dir/claude/.local/bin/claude
  as_claude "$claude" --version </dev/null >/dev/null 2>&1 || claude=
}
get_claude() {
  as_user mkdir -p "$dir/claude"
  find_claude
  if [ -n "$claude" ]; then
    # It does not update itself, as nobody opens it.
    if [ -n "$(find -L "$claude" -mtime +30)" ]; then say "Updating Claude Code..."; as_claude "$claude" update </dev/null >/dev/null 2>&1 || true; find_claude; fi
    [ -z "$claude" ] || return 0
  fi
  say "Installing Claude Code in $dir/claude..."
  as_claude bash -c 'set -o pipefail; cd; curl -fsSL https://claude.ai/install.sh | CLAUDE_INSTALL_ALLOW_SUDO=1 bash' </dev/null >"$temp/claude.log" 2>&1 || true
  find_claude
  [ -z "$claude" ] || return 0
  cat "$temp/claude.log"
  say "That did not work. Trying it without its own installer..."
  copy_claude || say "Claude Code could not be downloaded."
  find_claude
}

# Earlier versions had it in the home folder. Its login comes along, but only on a Proxmox host: elsewhere somebody may be using that
# one, and two programs with the same login can log each other out.
old_claude() { [ -d /etc/pve ] && [ -e "$home/.local/bin/claude" ]; }
move_login() {
  old_claude && [ -f "$home/.claude/.credentials.json" ] && [ ! -e "$dir/claude/.claude/.credentials.json" ] || return 0
  as_user mkdir -p "$dir/claude/.claude"
  as_user cp -p "$home/.claude/.credentials.json" "$dir/claude/.claude/"
  if [ -f "$home/.claude.json" ]; then as_user cp -p "$home/.claude.json" "$dir/claude/"; fi
}

# The same program from the same place, only put there by hand: its own installer needs a lot of free memory.
copy_claude() {
  case $(uname -m) in x86_64) kind=x64 ;; aarch64) kind=arm64 ;; *) return 1 ;; esac
  from=https://downloads.claude.ai/claude-code-releases
  version=$(curl -fsSL "$from/latest") || return 1
  case $version in *[!0-9a-zA-Z.-]*|'') return 1 ;; esac
  sum=$(curl -fsSL "$from/$version/manifest.json" | tr -d ' \n\r\t' | grep -oE "\"linux-$kind\":\{[^{}]*\}" | grep -oE '"checksum":"[a-f0-9]{64}"' | grep -oE '[a-f0-9]{64}') || return 1
  # Not in /tmp: that may be in memory.
  as_user curl -fsSL "$from/$version/linux-$kind/claude" -o "$dir/claude.new" &&
    printf '%s  %s\n' "$sum" "$dir/claude.new" | as_user sha256sum -c - >/dev/null &&
    as_user chmod 755 "$dir/claude.new" && as_user mkdir -p "$dir/claude/.local/bin" && as_user mv -f "$dir/claude.new" "$dir/claude/.local/bin/claude" && return 0
  as_user rm -f "$dir/claude.new"
  return 1
}

# Asks what Dashy asks. That is Claude Code's own command and uses nothing of the plan.
shows_limits() { (cd /tmp && as_claude "$claude" -p /usage --output-format json --no-session-persistence --model haiku </dev/null 2>/dev/null) | grep -q '% used'; }

# Dashy already runs by now, so stopping here with Ctrl+C breaks nothing. This script itself comes in through the pipe, so the
# keyboard has to be asked for by name.
login_claude() {
  if [ -z "$claude" ]; then
    say ""
    say "Claude Code is NOT installed, so there are no Claude limits. What went wrong is above, after \"Installing Claude Code\"."
    say "Everything else works. Run this again to try again."
    return 0
  fi
  if ! as_claude "$claude" auth status </dev/null >/dev/null 2>&1; then
    say ""
    if ! (: </dev/tty) 2>/dev/null; then say "One thing left, for the Claude limits: run this again in a terminal, to log in to Claude."; return 0; fi
    say "One thing left, for the Claude limits: log in to Claude. Open the link on any device. Ctrl+C skips it."
    as_claude "$claude" auth login </dev/tty >/dev/tty 2>&1 || true
    if ! as_claude "$claude" auth status </dev/null >/dev/null 2>&1; then say "Not logged in. Everything else works. To try again, run this again."; return 0; fi
  fi
  if ! shows_limits; then say "Claude:    logged in, but it shows no limits yet. To see why:  HOME=$dir/claude $claude -p /usage"; return 0; fi
  say "Claude:    logged in, and the limits work. All of it is in $dir/claude"
  if old_claude; then
    say "           The old one in $home is not used any more. To remove it, with its login, settings and chats:"
    say "           rm -rf $home/.local/bin/claude $home/.local/share/claude $home/.claude $home/.claude.json"
  fi
}

# On a Proxmox host Claude Code is only there for its /usage, so all its tools are switched off, for every user. Only root can
# change that. Other machines are left alone: somebody may work with Claude Code there.
lock_claude() {
  [ -d /etc/pve ] || return 0
  rules=/etc/claude-code
  as_root mkdir -p "$rules/managed-settings.d"
  # Other files there are added up with this one. Without the main file it is not certain that the folder is read.
  [ -e "$rules/managed-settings.json" ] || printf '{}\n' | as_root tee "$rules/managed-settings.json" >/dev/null
  printf '{ "permissions": { "deny": ["*"], "disableBypassPermissionsMode": "disable" } }\n' | as_root tee "$rules/managed-settings.d/50-dashy.json" >/dev/null
  as_root chmod 755 "$rules" "$rules/managed-settings.d"
  as_root chmod 644 "$rules/managed-settings.json" "$rules/managed-settings.d/50-dashy.json"
}

# --- Choosing the features ---
# The list is features.txt, from the version that was just downloaded. $features gets the chosen words, such as "server docker".
feature() { awk -F'|' -v id="$1" -v n="$2" '{ sub(/\r$/, "") } $1 == id { print $n }' "$dir/app.new/features.txt"; }
is_on() { case " $features " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
turn_on() { is_on "$1" || features="$features $1"; if [ "$1" = proxmox ]; then turn_on server; fi; } # it is shown in the Server box
turn_off() {
  left=
  for id in $features; do [ "$id" = "$1" ] || left="$left $id"; done
  features=$left
  if [ "$1" = server ]; then turn_off proxmox; fi
}

# The first time the list opens, what this machine has or what already has its settings is chosen.
in_use() {
  case $1 in
    server) return 0 ;;
    proxmox) if [ -d /etc/pve ]; then return 0; fi ;;
    tailscale) command -v tailscale >/dev/null; return ;;
  esac
  names=$(feature "$1" 6 | tr ',' '|')
  [ -n "$names" ] && [ -f "$dir/settings.env" ] && grep -qiE "^($names)=." "$dir/settings.env"
}

choose_features() {
  every=$(sed -n 's/^\([a-z][a-z]*\)|.*/\1/p' "$dir/app.new/features.txt" | tr '\n' ' ')
  before=; features=; asked=
  if [ -f "$dir/settings.env" ]; then before=$(setting FEATURES | sed 's/#.*//' | tr 'A-Z' 'a-z' | tr -cs 'a-z' ' '); fi
  for id in $every; do
    if [ -n "$before" ]; then case " $before " in *" $id "*) turn_on "$id" ;; esac
    elif in_use "$id"; then turn_on "$id"; fi
  done
  if (: </dev/tty) 2>/dev/null; then show_list; asked=1
  elif [ -z "$before" ]; then features=$every; fi # nobody to ask, and nothing was chosen before
}

# A full screen with the list, like a text file in which "#" switches a line off. It has the terminal to itself and gives it back.
show_list() {
  exec 3<>/dev/tty
  terminal=$(stty -g <&3)
  trap 'close_list; rm -rf "$temp"' EXIT
  trap 'exit 130' HUP INT TERM
  stty -icanon -echo -isig -ixon -icrnl min 1 time 0 <&3
  printf '\033[?1049h\033[?25l' >&3
  total=$(printf '%s\n' "$every" | wc -w)
  at=1; answer=
  while [ -z "$answer" ]; do
    draw_list
    keys=$(read_keys)
    case $keys in *1b|*1b5b|*1b4f) stty min 0 time 1 <&3; keys=$keys$(read_keys); stty min 1 time 0 <&3 ;; esac # a slow line can cut an arrow key in two
    [ -n "$keys" ] || answer=cancel # the terminal is gone
    while [ -n "$keys" ] && [ -z "$answer" ]; do
      here=$(printf '%s\n' "$every" | awk -v at="$at" '{ print $at }')
      size=2
      case $keys in
        1b5b41*|1b4f41*) size=6; if [ "$at" -gt 1 ]; then at=$((at - 1)); fi ;;
        1b5b42*|1b4f42*) size=6; if [ "$at" -lt "$total" ]; then at=$((at + 1)); fi ;;
        1b5b48*|1b4f48*) size=6; at=1 ;;
        1b5b46*|1b4f46*) size=6; at=$total ;;
        1b5b317e*) size=8; at=1 ;;
        1b5b347e*) size=8; at=$total ;;
        1b5b*|1b4f*) size=all ;; # some other key
        1b*|03*|11*|18*) answer=cancel ;;
        0d*|0a*|13*) answer=save ;;
        20*) if is_on "$here"; then turn_off "$here"; else turn_on "$here"; fi ;;
        23*) turn_off "$here" ;;
        61*|41*) if [ "$(printf '%s\n' "$features" | wc -w)" -eq "$total" ]; then features=; else for id in $every; do turn_on "$id"; done; fi ;;
      esac
      case $size in all) keys= ;; *) keys=$(printf '%s' "$keys" | cut -c$((size + 1))-) ;; esac
    done
  done
  close_list
  trap - HUP INT TERM
  if [ "$answer" = cancel ]; then
    as_user rm -rf "$dir/app.new"
    rmdir "$dir" 2>/dev/null || true # only when it is empty: nothing was installed here before
    say "Cancelled. Nothing was changed."
    exit 0
  fi
}
read_keys() { dd bs=1024 count=1 <&3 2>/dev/null | od -An -v -tx1 | tr -d ' \n'; }
close_list() {
  [ -n "${terminal:-}" ] || return 0
  printf '\033[0m\033[?25h\033[?1049l' >&3
  stty "$terminal" <&3
  terminal=
}

# The colours are red;green;blue.
draw_list() {
  window=$(stty size <&3 2>/dev/null) || window=
  awk -F'|' -v on=" $features " -v at="$at" -v window="$window" '
    function out(text, colour) { if (length(text) > wide) text = substr(text, 1, wide); wide -= length(text); return "\033[38;2;" colour "m" text }
    BEGIN {
      plain = "205;214;244"; quiet = "127;132;156"; heading = "117;111;168"; info = "137;180;250"; chosen = "166;227;161"
      split(window, size, " "); high = size[1] > 0 ? size[1] : 24; width = (size[2] > 0 ? size[2] : 80) - 1
      line[++n] = "Please choose what Dashy shows. Lines starting"
      line[++n] = "with \"#\" will be ignored. The Feed page is always there."
    }
    { sub(/\r$/, "") }
    /^=/ { line[++n] = ""; line[++n] = substr($0, 2) }
    /^[a-z]/ { line[++n] = $3; name[n] = $2; if (index(on, " " $1 " ")) { ticked[n] = 1; count++ } if (++f == at) row = n }
    END {
      room = high - 2; if (room < 1) room = 1
      top = row - int(room / 2); if (top > n - room + 1) top = n - room + 1; if (top < 1) top = 1
      page = "\033[H"
      for (i = top; i < top + room; i++) {
        wide = width
        if (i == row) page = page "\033[48;2;49;50;68m"
        if (i in name) page = page out(sprintf("%-26s", (i in ticked ? "" : "# ") name[i]), i in ticked ? chosen : plain) out("# " line[i], quiet)
        else if (i <= n) page = page out("# " line[i], line[i] ~ /:$/ ? heading : quiet)
        page = page "\033[K\033[0m\r\n"
      }
      wide = width
      printf "%s\033[K\r\n%s\033[0m\033[K", page, out(count + 0 " chosen   Space: uncomment   A: all   Enter: save   Esc: cancel", info)
    }
  ' "$dir/app.new/features.txt" >&3
}

# Only the line FEATURES changes: settings and keys of what is off stay.
save_features() {
  [ -n "$asked" ] || return 0
  words=
  for id in $every; do if is_on "$id"; then words=${words:+$words,}$id; fi; done
  words=${words:-none}
  if grep -q '^FEATURES=' "$dir/settings.env"; then as_user sed -i "s|^FEATURES=.*|FEATURES=$words|" "$dir/settings.env"
  else set_setting FEATURES "$words"; fi
}

# The files of what was not chosen are not installed.
leave_out() {
  for id in $every; do
    if is_on "$id"; then continue; fi
    for type in $(feature "$id" 4); do as_user rm -f "$dir/app.new/server/widgets/$type.js" "$dir/app.new/web/widgets/$type.js"; done
    for file in $(feature "$id" 5); do as_user rm -f "$dir/app.new/$file"; done
  done
}

# Settings that this version knows and the owner's file does not mention yet are added at its end, switched off.
new_settings() {
  awk '
    { sub(/\r$/, "") }
    NR == FNR { line = $0; sub(/^# */, "", line); if (line ~ /^[A-Z][A-Z0-9_]*=/) { sub(/=.*/, "", line); known[line] = 1 } next }
    /^$/ { held = ""; next }
    { line = $0; sub(/^# */, "", line) }
    line !~ /^[A-Z][A-Z0-9_]*=/ { held = held $0 "\n"; next }
    { name = line; sub(/=.*/, "", name); if (!(name in known)) printf "\n%s# %s\n", held, line; held = "" }
  ' "$dir/settings.env" "$dir/app.new/settings.example.env" > "$temp/new.env"
  [ -s "$temp/new.env" ] || return 0
  as_user tee -a "$dir/settings.env" < "$temp/new.env" >/dev/null
  say "New settings were added at the end of settings.env, switched off."
}

# How to share Docker over Tailscale is put above DOCKER_HOSTS in a file from before that was explained, or instead of the long
# way that was there first. Only comments change.
docker_help() {
  ! grep -q '^#.*tailscale serve.*unix:/var/run/docker.sock' "$dir/settings.env" || return 0
  grep -q '^#* *DOCKER_HOSTS=' "$dir/settings.env" || return 0
  awk '
    { sub(/\r$/, "") }
    NR == FNR { if (/^# Docker, over Tailscale/) on = 1; else if (/^# *DOCKER_HOSTS=/) on = 0; else if (on) help = help $0 "\n"; next }
    /^# On each machine with Docker, once\. Its containers stop/ { old = 1 }
    /^#* *DOCKER_HOSTS=/ || !/^#/ { old = 0 }
    old { next }
    /^#* *DOCKER_HOSTS=/ && !done { printf "%s", help; done = 1 }
    { print }
  ' "$dir/app.new/settings.example.env" "$dir/settings.env" > "$temp/help.env"
  grep -q 'tailscale serve' "$temp/help.env" || return 0
  as_user tee "$dir/settings.env" < "$temp/help.env" >/dev/null
}

# A user for Dashy that can look at everything and change nothing. Its token goes straight into the settings.
connect_proxmox() {
  [ -d /etc/pve ] && command -v pveum >/dev/null || return 0
  [ -z "$(setting PROXMOX_TOKEN)" ] || return 0
  say "Connecting to Proxmox..."
  as_root pveum user token delete dashy@pve dashy >/dev/null 2>&1 || true # from an earlier time: its secret cannot be read again
  as_root pveum user add dashy@pve --comment "Dashy, can only look" >/dev/null 2>&1 || true # it may be there already
  secret=$(as_root pveum acl modify / --users dashy@pve --roles PVEAuditor >/dev/null &&
    as_root pveum user token add dashy@pve dashy --privsep 0 --output-format json | grep -oE '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}' | head -n 1) || secret=
  if [ -z "$secret" ]; then say "Proxmox gave no token. Dashy shows this machine's own numbers without its guests until you run this again."; return 0; fi
  set_setting PROXMOX_TOKEN "dashy@pve!dashy=$secret"
  set_setting PROXMOX_URL https://127.0.0.1:8006
  set_setting PROXMOX_SELF_SIGNED 1
}

make_service() {
  # Some containers do not allow these. On a real machine they keep Dashy away from the system's own files.
  limits=
  if ! systemd-detect-virt -cq; then
    limits='ProtectSystem=full
PrivateTmp=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes'
  fi
  as_root tee /etc/systemd/system/dashy.service >/dev/null <<UNIT
[Unit]
Description=Dashy
After=network-online.target
Wants=network-online.target

[Service]
User=$user
WorkingDirectory=$dir
Environment=DASHY_DATA=$dir
Environment=HOME=$home
Environment=PATH=/usr/local/bin:/usr/bin:/bin
Environment=CLAUDE_BIN=$dir/claude/.local/bin/claude
Environment=CLAUDE_HOME=$dir/claude
ExecStart=$node --disable-warning=ExperimentalWarning $dir/app/server/main.js
Restart=always
RestartSec=3
# Guests go first: Dashy gives way when the machine is busy or out of memory.
Nice=5
# Port 80, for http://dashy.local, also when this is not root.
AmbientCapabilities=CAP_NET_BIND_SERVICE
OOMScoreAdjust=500
NoNewPrivileges=yes
$limits

[Install]
WantedBy=multi-user.target
UNIT
  as_root systemctl daemon-reload
  as_root systemctl enable dashy >/dev/null 2>&1
}

prepare() {
  PATH=$PATH:/usr/local/sbin:/usr/sbin:/sbin
  user=$(id -un)
  if [ "$user" = root ]; then user=${SUDO_USER:-root}; else command -v sudo >/dev/null || die "Run this as root, or install sudo."; fi
  # Already installed: that one is meant, whoever runs this now. Otherwise there would be a second one.
  owner=$(sed -n 's/^User=//p' /etc/systemd/system/dashy.service 2>/dev/null || true)
  if [ -n "$owner" ] && [ "$owner" != "$user" ]; then
    [ "$(id -u)" = 0 ] || die "Dashy is already installed here by $owner. Run this as root."
    user=$owner
  fi
  home=$(getent passwd "$user" | cut -d: -f6)
  [ -d "$home" ] || die "$user has no home folder."
  # These can point somewhere else: after "su", or for a second name of root (user id 0) with a home of its own.
  export HOME="$home"
  unset CLAUDE_CONFIG_DIR XDG_CONFIG_HOME XDG_DATA_HOME XDG_STATE_HOME XDG_CACHE_HOME
  dir=$home/dashy
  command -v systemctl >/dev/null || die "This needs a Linux with systemd."
  cd /
}

install() {
  prepare
  if [ -d "$dir" ] && [ ! -d "$dir/app" ] && [ ! -f "$dir/settings.env" ] && [ -n "$(ls -A "$dir")" ]; then die "$dir already exists and is not from Dashy."; fi
  if [ -d "$dir/app" ]; then updating=1; say "Dashy is already installed in $dir. Updating it..."; else updating=; fi
  as_user mkdir -p "$dir"; as_user chmod 700 "$dir"
  temp=$(as_user mktemp -d); trap 'rm -rf "$temp"' EXIT
  get_packages

  [ -n "$updating" ] || say "Getting Dashy..."
  as_user rm -rf "$dir/app.new"; as_user mkdir "$dir/app.new"
  as_user curl -fsSL "${DASHY_URL:-https://codeload.github.com/bunnxr/dashy/tar.gz/refs/heads/main}" -o "$temp/app.tar.gz" || die "Could not download Dashy."
  as_user tar -xzf "$temp/app.tar.gz" -C "$dir/app.new" --strip-components=1 --no-same-owner
  [ -f "$dir/app.new/server/main.js" ] || die "That download is not Dashy."
  choose_features
  get_node

  [ -f "$dir/settings.env" ] || as_user cp "$dir/app.new/settings.example.env" "$dir/settings.env"
  as_user chmod 600 "$dir/settings.env"
  new_settings
  docker_help
  save_features
  leave_out
  if is_on proxmox; then connect_proxmox; fi
  if is_on claude; then
    lock_claude
    get_claude
    move_login
    if [ -n "$claude" ]; then set_setting CLAUDE_USAGE 1; fi
  fi
  make_service

  as_user rm -rf "$dir/app.old"
  if [ -d "$dir/app" ]; then as_user mv "$dir/app" "$dir/app.old"; fi
  as_user mv "$dir/app.new" "$dir/app"
  as_root systemctl restart dashy
  if ! answers; then
    as_root journalctl -u dashy -n 20 --no-pager || true
    [ -d "$dir/app.old" ] || die "Dashy did not start. The log is above."
    as_user rm -rf "$dir/app"; as_user mv "$dir/app.old" "$dir/app"
    as_root systemctl restart dashy
    die "The new version did not start, so the old one is back. The log is above."
  fi

  address=$(hostname -I 2>/dev/null | awk '{print $1}')
  say ""
  if [ -n "$updating" ]; then say "Dashy is up to date. Your settings and history are kept."; fi
  say "Dashy is on http://${address:-localhost}:$port and starts with the machine."
  local_name=$(setting LOCAL_NAME); local_name=${local_name:-dashy}; local_name=${local_name%.local}.local
  if [ "$local_name" != off.local ] && [ "$host" != 127.0.0.1 ] && [ "$(setting HOST)" != localhost ]; then
    # Another program may have port 80. Then the number is needed.
    if curl -fs -m 5 -H "Host: $local_name" "http://$host/" 2>/dev/null | grep -q 'id="layout"'; then say "At home:   http://$local_name"
    else say "At home:   http://$local_name:$port   (something else here uses port 80)"; fi
  fi
  say "Settings:  nano $dir/settings.env   (used as soon as you save it)"
  if [ -n "$(setting PLEX_WEBHOOK)" ]; then say "Plex:      webhook https://<your tunnel address>/plex/$(setting PLEX_WEBHOOK)"; fi
  say "Log:       journalctl -u dashy -f"
  if is_on claude; then login_claude
  elif [ -e "$dir/claude/.local" ]; then
    as_user rm -rf "$dir/claude/.local"
    say "Claude:    Claude Code was removed, as you did not choose it. Its login stays, for when you do."
  fi
}

uninstall() {
  prepare
  as_root systemctl disable --now dashy >/dev/null 2>&1 || true
  as_root rm -f /etc/systemd/system/dashy.service
  as_root systemctl daemon-reload
  as_user rm -rf "$dir/app" "$dir/app.old" "$dir/app.new" "$dir/node" "$dir/claude" "$dir/claude.new"
  if [ -d /etc/pve ] && command -v pveum >/dev/null; then
    as_root pveum user delete dashy@pve >/dev/null 2>&1 || true
    # that token is gone now; a new install makes a new one
    if [ -f "$dir/settings.env" ]; then as_user sed -i 's/^PROXMOX_TOKEN=dashy@pve!.*/# PROXMOX_TOKEN=/' "$dir/settings.env"; fi
  fi
  say "Dashy is gone. Your settings and history are still in $dir."
  if [ -f /etc/claude-code/managed-settings.d/50-dashy.json ]; then say "Claude Code may still do nothing here. To allow it again: rm /etc/claude-code/managed-settings.d/50-dashy.json"; fi
}

# Called on the last lines, so a download that stops halfway does nothing.
case ${1:-install} in
  install) install ;;
  uninstall) uninstall ;;
  *) die "Use: install.sh [uninstall]" ;;
esac

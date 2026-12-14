#!/bin/bash
# Mac-and-chOS.app — the openable application for Brian's real Mac Dock.
# Double-clicking (or clicking its Dock icon) starts the Mac-and-chOS
# desktop server in the background if needed, then opens the desktop
# in the browser. Clicking again just reopens/focuses the desktop.
# The desktop itself never shows this app in its own internal Dock.
#
# Why the server is started through launchd instead of directly:
# on Brian's Mac the old launcher spawned Bun as a child of this
# script app and Bun died at listen() with "Failed to start server.
# Is port 5181 in use?" even though nothing was listening and the
# same command worked in Terminal. A child of a short-lived script
# app inherits that app's process coalition and privacy identity
# (and dies with it), and a double launch could race two servers
# onto the port. Starting the server as a per-user launch agent
# gives it a stable identity tied to this bundle
# (AssociatedBundleIdentifiers + NSLocalNetworkUsageDescription),
# exactly one instance, and a life independent of this launcher.
# A lock below also makes double-clicks wait instead of racing.
set -u

URL="http://127.0.0.1:5181/"
LABEL="com.brianleviinalaska.mac-and-chos.server"
BUNDLE_ID="com.brianleviinalaska.mac-and-chos"
LOG_DIR="$HOME/Library/Logs"
LOG_FILE="$LOG_DIR/Mac-and-chOS.log"
SUPPORT_DIR="$HOME/Library/Application Support/Mac-and-chOS"
APP_HOME="$SUPPORT_DIR/app"
AGENT_PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOCK_DIR="$HOME/Library/Caches/Mac-and-chOS/launch.lock"
mkdir -p "$LOG_DIR" "$SUPPORT_DIR" "$HOME/Library/LaunchAgents" \
  "$HOME/Library/Caches/Mac-and-chOS" 2>/dev/null || true

# Command paths (overridable for off-Mac launcher tests).
CURL="${MAC_AND_CHOS_CURL:-/usr/bin/curl}"
OPEN="${MAC_AND_CHOS_OPEN:-/usr/bin/open}"
OSASCRIPT="${MAC_AND_CHOS_OSASCRIPT:-/usr/bin/osascript}"
LAUNCHCTL="${MAC_AND_CHOS_LAUNCHCTL:-/bin/launchctl}"
LSOF="${MAC_AND_CHOS_LSOF:-/usr/sbin/lsof}"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >>"$LOG_FILE" 2>/dev/null || true; }

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CONTENTS_DIR="$(dirname "$SCRIPT_DIR")"
APP_BUNDLE="$(dirname "$CONTENTS_DIR")"
PAYLOAD="$CONTENTS_DIR/Resources/Mac-and-chOS"
# Fallback: an .app sitting next to the standalone folder's files.
if [ ! -f "$PAYLOAD/server.mjs" ] && [ -f "$(dirname "$APP_BUNDLE")/server.mjs" ]; then
  PAYLOAD="$(dirname "$APP_BUNDLE")"
fi

export PATH="$HOME/.bun/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

is_running() {
  "$CURL" -fsS --max-time 2 "${URL}api/host-info" 2>/dev/null | grep -q '"standalone"'
}

dialog() {
  "$OSASCRIPT" -e "display dialog \"$1\" with title \"Mac-and-chOS\" buttons {\"OK\"} default button \"OK\" with icon note" >/dev/null 2>&1 || true
}

open_desktop() { "$OPEN" "$URL" >/dev/null 2>&1 || true; }

# Who holds port 5181, if anyone? Prints "pid<TAB>command".
port_holder() {
  local pid
  pid="$("$LSOF" -ti tcp:5181 -sTCP:LISTEN 2>/dev/null | head -n 1)"
  [ -n "$pid" ] || return 1
  printf '%s\t%s\n' "$pid" "$(ps -p "$pid" -o command= 2>/dev/null)"
}

holder_is_ours() {
  case "$1" in *server.mjs*) return 0 ;; *) return 1 ;; esac
}

# --- Single-instance lock: a second click waits for the first launch
# to finish instead of racing another server onto the port. ---
acquire_lock() {
  local tries=0 holder_pid
  while ! mkdir "$LOCK_DIR" 2>/dev/null; do
    holder_pid="$(cat "$LOCK_DIR/pid" 2>/dev/null || echo "")"
    if [ -z "$holder_pid" ] || ! kill -0 "$holder_pid" 2>/dev/null; then
      rm -rf "$LOCK_DIR" 2>/dev/null || true
      continue
    fi
    if is_running; then return 2; fi
    tries=$((tries + 1))
    [ "$tries" -ge 80 ] && return 1
    sleep 0.25
  done
  echo $$ >"$LOCK_DIR/pid" 2>/dev/null || true
  return 0
}
release_lock() { rm -rf "$LOCK_DIR" 2>/dev/null || true; }

# Already running (from this app or START.command): just open it.
if is_running; then
  open_desktop
  exit 0
fi

acquire_lock
lock_status=$?
if [ "$lock_status" -eq 2 ]; then
  # Another launch finished starting the server while we waited.
  open_desktop
  exit 0
fi
if [ "$lock_status" -ne 0 ]; then
  log "launch lock held by a live process for over 20s; giving up"
  dialog "Mac-and-chOS is already starting. Wait a few seconds, then click its icon again."
  exit 1
fi
trap release_lock EXIT

# Re-check under the lock: the previous launch may have just finished.
if is_running; then
  open_desktop
  exit 0
fi

find_tool() {
  local name="$1"; shift
  if command -v "$name" >/dev/null 2>&1; then command -v "$name"; return 0; fi
  local p
  for p in "$@"; do
    if [ -x "$p" ]; then echo "$p"; return 0; fi
  done
  return 1
}

RUNTIME="$(find_tool node /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME/.local/bin/node")"
if [ -z "$RUNTIME" ]; then
  RUNTIME="$(find_tool bun "$HOME/.bun/bin/bun" /opt/homebrew/bin/bun /usr/local/bin/bun "$HOME/.local/bin/bun")"
fi

if [ -z "$RUNTIME" ]; then
  choice="$("$OSASCRIPT" -e 'display dialog "Mac-and-chOS needs Bun (free) to run, and it is not installed for this Mac user account yet. Install Bun now, then Mac-and-chOS will open automatically?" with title "Mac-and-chOS" buttons {"Cancel", "Install Bun"} default button "Install Bun" with icon note' -e 'button returned of result' 2>/dev/null || echo Cancel)"
  if [ "$choice" != "Install Bun" ]; then
    exit 0
  fi
  log "Installing Bun..."
  bun_url="https://bun.""sh/install"
  if ! "$CURL" -fsSL "$bun_url" | /bin/bash >>"$LOG_FILE" 2>&1; then
    dialog "Bun install failed. Check your internet connection, then open Mac-and-chOS again. Details are in ~/Library/Logs/Mac-and-chOS.log."
    exit 1
  fi
  RUNTIME="$(find_tool bun "$HOME/.bun/bin/bun" /opt/homebrew/bin/bun /usr/local/bin/bun "$HOME/.local/bin/bun")"
  if [ -z "$RUNTIME" ]; then
    dialog "Bun installed but could not be found. Open Mac-and-chOS again, or run START.command from the Mac-and-chOS folder."
    exit 1
  fi
fi

if [ ! -f "$PAYLOAD/server.mjs" ] || [ ! -f "$PAYLOAD/dist/index.html" ]; then
  dialog "Mac-and-chOS could not find its desktop files inside the app. Re-download the Mac-and-chOS ZIP and drag the fresh Mac-and-chOS.app to your Dock."
  exit 1
fi

# A stale Mac-and-chOS server can hold the port without answering
# (wedged, or left over from an older copy). Stop only that process;
# a foreign holder is reported, never killed.
clear_stale_holder() {
  local holder pid cmd
  holder="$(port_holder)" || return 0
  pid="$(printf '%s' "$holder" | cut -f1)"
  cmd="$(printf '%s' "$holder" | cut -f2-)"
  if holder_is_ours "$cmd"; then
    log "stopping stale Mac-and-chOS server pid $pid ($cmd) that holds port 5181 without answering"
    kill "$pid" 2>/dev/null || true
    local i
    for i in 1 2 3 4 5 6 7 8 9 10; do
      port_holder >/dev/null 2>&1 || return 0
      sleep 0.3
    done
    kill -9 "$pid" 2>/dev/null || true
    sleep 0.3
  fi
  return 0
}
clear_stale_holder

# Run from Application Support, not from inside the bundle: a
# quarantined app launched from Downloads runs translocated from a
# read-only randomized path, which breaks file access and privacy
# identity. Refresh the copy whenever the bundle payload changes.
sync_payload() {
  if [ -f "$APP_HOME/server.mjs" ] \
    && cmp -s "$PAYLOAD/server.mjs" "$APP_HOME/server.mjs" \
    && cmp -s "$PAYLOAD/dist/index.html" "$APP_HOME/dist/index.html"; then
    return 0
  fi
  local tmp="$SUPPORT_DIR/app.tmp.$$"
  rm -rf "$tmp" 2>/dev/null || true
  mkdir -p "$tmp" || return 1
  cp "$PAYLOAD/server.mjs" "$tmp/server.mjs" || return 1
  cp -R "$PAYLOAD/dist" "$tmp/dist" || return 1
  if [ -d "$PAYLOAD/personal" ]; then
    cp -R "$PAYLOAD/personal" "$tmp/personal" || return 1
  fi
  rm -rf "$APP_HOME" 2>/dev/null || true
  mv "$tmp" "$APP_HOME" || return 1
  log "synced desktop files to $APP_HOME"
  return 0
}
if ! sync_payload; then
  log "could not sync payload to $APP_HOME; running from bundle payload $PAYLOAD"
  APP_HOME="$PAYLOAD"
fi

xml_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

write_agent_plist() {
  cat >"$AGENT_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>$(xml_escape "$RUNTIME")</string>
		<string>$(xml_escape "$APP_HOME/server.mjs")</string>
	</array>
	<key>WorkingDirectory</key>
	<string>$(xml_escape "$APP_HOME")</string>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>$(xml_escape "$PATH")</string>
		<key>HOME</key>
		<string>$(xml_escape "$HOME")</string>
	</dict>
	<key>StandardOutPath</key>
	<string>$(xml_escape "$LOG_FILE")</string>
	<key>StandardErrorPath</key>
	<string>$(xml_escape "$LOG_FILE")</string>
	<key>RunAtLoad</key>
	<false/>
	<key>KeepAlive</key>
	<false/>
	<key>ProcessType</key>
	<string>Interactive</string>
	<key>AssociatedBundleIdentifiers</key>
	<array>
		<string>$BUNDLE_ID</string>
	</array>
</dict>
</plist>
PLIST
}

# Wait for the server to answer. Also succeed if our server holds the
# port but this launcher's own curl cannot reach it (privacy rules
# can block the launcher's outgoing loopback check while the browser
# connects fine) — opening the browser is the real test then.
wait_for_server() {
  local i holder cmd
  for i in $(seq 1 40); do
    if is_running; then return 0; fi
    if [ "$i" -ge 8 ]; then
      holder="$(port_holder)" && {
        cmd="$(printf '%s' "$holder" | cut -f2-)"
        # A foreign holder means our server already died on bind;
        # waiting longer will not free the port.
        if ! holder_is_ours "$cmd"; then return 1; fi
        if [ "$i" -ge 12 ]; then
          log "server holds port 5181 but launcher curl check failed; opening browser anyway"
          return 0
        fi
      }
    fi
    sleep 0.25
  done
  return 1
}

start_via_launchd() {
  write_agent_plist || return 1
  "$LAUNCHCTL" bootout "gui/$UID/$LABEL" >/dev/null 2>&1 || true
  if ! "$LAUNCHCTL" bootstrap "gui/$UID" "$AGENT_PLIST" >>"$LOG_FILE" 2>&1; then
    log "launchctl bootstrap failed; trying kickstart on the loaded agent"
  fi
  "$LAUNCHCTL" kickstart "gui/$UID/$LABEL" >>"$LOG_FILE" 2>&1
}

start_direct() {
  ( cd "$APP_HOME" && nohup "$RUNTIME" server.mjs >>"$LOG_FILE" 2>&1 & )
}

log "launch pid $$ runtime=$RUNTIME app_home=$APP_HOME payload=$PAYLOAD"

if start_via_launchd && wait_for_server; then
  open_desktop
  exit 0
fi

log "launchd start did not answer; clearing any stale holder and retrying directly"
clear_stale_holder
if ! port_holder >/dev/null 2>&1; then
  start_direct
  if wait_for_server; then
    open_desktop
    exit 0
  fi
fi

holder="$(port_holder || true)"
if [ -n "$holder" ]; then
  holder_cmd="$(printf '%s' "$holder" | cut -f2-)"
  log "giving up: port 5181 held by $holder"
  if holder_is_ours "$holder_cmd"; then
    dialog "Mac-and-chOS started but is not answering yet. Wait a few seconds and click its icon again. Details are in ~/Library/Logs/Mac-and-chOS.log."
  else
    dialog "Mac-and-chOS could not start because another program is using port 5181: $holder_cmd. Close it and try again. Details are in ~/Library/Logs/Mac-and-chOS.log."
  fi
else
  log "giving up: server did not start and port 5181 is free; see errors above"
  dialog "Mac-and-chOS could not start. Details are in ~/Library/Logs/Mac-and-chOS.log. You can also run START.command from the Mac-and-chOS folder."
fi
exit 1

#!/bin/bash
# Stop the Mac-and-chOS desktop server started by Mac-and-chOS.app.
# The app runs the server as a per-user launch agent, so unload that
# first; then stop any listener that really is Mac-and-chOS (e.g. one
# started by START.command). A foreign program on the port is left
# alone.
/bin/launchctl bootout "gui/$UID/com.brianleviinalaska.mac-and-chos.server" >/dev/null 2>&1 || true
sleep 0.3
if /usr/bin/curl -fsS --max-time 2 "http://127.0.0.1:5181/api/host-info" 2>/dev/null | /usr/bin/grep -q '"standalone"'; then
  pids="$(/usr/sbin/lsof -ti tcp:5181 -sTCP:LISTEN 2>/dev/null)"
  if [ -n "$pids" ]; then
    # shellcheck disable=SC2086
    kill $pids
    echo "Mac-and-chOS stopped. Click its Dock icon to open it again."
  else
    echo "Mac-and-chOS is running but its process could not be found."
  fi
else
  # Not answering: still clear a wedged Mac-and-chOS listener so the
  # next app click starts clean.
  pid="$(/usr/sbin/lsof -ti tcp:5181 -sTCP:LISTEN 2>/dev/null | head -n 1)"
  cmd=""
  [ -n "$pid" ] && cmd="$(ps -p "$pid" -o command= 2>/dev/null)"
  case "$cmd" in
    *server.mjs*)
      kill "$pid" 2>/dev/null || true
      echo "Stopped a wedged Mac-and-chOS server. Click its Dock icon to open it again."
      ;;
    *)
      echo "Mac-and-chOS is not running."
      ;;
  esac
fi
read -r -p "Press Return to close."

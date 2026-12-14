#!/bin/bash
# Stop the Mac-and-chOS desktop server started by Mac-and-chOS.app.
# Only stops it when the thing on port 5181 really is Mac-and-chOS.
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
  echo "Mac-and-chOS is not running."
fi
read -r -p "Press Return to close."

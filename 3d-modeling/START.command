#!/bin/bash
# Double-click this file on a Mac to start 3D Modeling.
cd "$(dirname "$0")" || exit 1
echo "3D Modeling"
echo
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
open_app() {
  ( sleep 2; open "http://127.0.0.1:5174/" >/dev/null 2>&1 ) &
}
if command -v bun >/dev/null 2>&1; then
  echo "Starting 3D Modeling. Your browser will open to http://127.0.0.1:5174/"
  echo "Press Control + C in this window to stop."
  open_app
  exec bun server.mjs
elif command -v node >/dev/null 2>&1; then
  echo "Starting 3D Modeling. Your browser will open to http://127.0.0.1:5174/"
  echo "Press Control + C in this window to stop."
  open_app
  exec node server.mjs
else
  echo "3D Modeling needs Bun (free) to run, and it is not installed yet."
  echo
  echo "1. Go to https://bun.sh"
  echo "2. Run the one install command shown there in Terminal."
  echo "3. Close Terminal, then double-click START.command again."
  echo
  read -r -p "Press Enter to close this window."
  exit 1
fi

#!/bin/bash
# Double-click this file on a Mac to open Mac-and-chOS.
# Installs dependencies (first run), builds if needed, then starts the
# local server. That server auto-reflects this Mac's real Applications
# in the apps screen and bridges Messages/Mail sending to the real apps
# (macOS may ask for Automation permission the first time you send).
cd "$(dirname "$0")" || exit 1
echo "Mac-and-chOS"
echo
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
open_desktop() {
  ( sleep 3; open "http://127.0.0.1:5181/" >/dev/null 2>&1 ) &
}
if command -v bun >/dev/null 2>&1; then
  echo "Installing desktop files (first time only, this can take a minute)..."
  bun install || exit 1
  if [ ! -f dist/index.html ]; then
    echo "Building the desktop (first time only)..."
    bun run build || exit 1
  fi
  echo
  echo "Starting the desktop. Your browser will open to http://127.0.0.1:5181/"
  echo "Press Control + C in this window to stop."
  open_desktop
  exec bun server.mjs
elif command -v npm >/dev/null 2>&1; then
  echo "Installing desktop files (first time only, this can take a minute)..."
  npm install || exit 1
  if [ ! -f dist/index.html ]; then
    echo "Building the desktop (first time only)..."
    npm run build || exit 1
  fi
  echo
  echo "Starting the desktop. Your browser will open to http://127.0.0.1:5181/"
  echo "Press Control + C in this window to stop."
  open_desktop
  exec npm start
else
  echo "This desktop needs Bun (free) to run, and it is not installed yet."
  echo
  echo "Install Bun from bun.sh (run the one install command shown there),"
  echo "close Terminal, then double-click START.command again."
  echo
  read -r -p "Press Enter to close this window."
  exit 1
fi

#!/bin/bash
# Double-click this file on a Mac to open Mac-and-chOS.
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
  echo
  echo "Starting the desktop. Your browser will open to http://127.0.0.1:5181/"
  echo "Press Control + C in this window to stop."
  open_desktop
  exec bun run start
elif command -v npm >/dev/null 2>&1; then
  echo "Installing desktop files (first time only, this can take a minute)..."
  npm install || exit 1
  echo
  echo "Starting the desktop. Your browser will open to http://127.0.0.1:5181/"
  echo "Press Control + C in this window to stop."
  open_desktop
  exec npm start
else
  echo "This desktop needs Bun (free) to run, and it is not installed yet."
  echo
  echo "1. Open Terminal"
  echo "2. Paste this one command and press Enter:"
  echo
  echo "   curl -fsSL https://bun.sh/install | bash"
  echo
  echo "3. Close Terminal, then double-click START.command again."
  echo
  read -r -p "Press Enter to close this window."
  exit 1
fi

#!/bin/bash
# Double-click this file on a Mac to start Lightroom Classic.
cd "$(dirname "$0")" || exit 1
echo "Lightroom Classic (standalone)"
echo
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
open_app() {
  ( sleep 3; open "http://127.0.0.1:5178/" >/dev/null 2>&1 ) &
}
if command -v bun >/dev/null 2>&1; then
  echo "Installing app files (first time only, this can take a minute)..."
  bun install || exit 1
  echo
  echo "Starting Lightroom Classic. Your browser will open to http://127.0.0.1:5178/"
  echo "Press Control + C in this window to stop."
  open_app
  exec bun run start
elif command -v npm >/dev/null 2>&1; then
  echo "Installing app files (first time only, this can take a minute)..."
  npm install || exit 1
  echo
  echo "Starting Lightroom Classic. Your browser will open to http://127.0.0.1:5178/"
  echo "Press Control + C in this window to stop."
  open_app
  exec npm start
else
  echo "Lightroom Classic needs Bun (free) to run, and it is not installed yet."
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

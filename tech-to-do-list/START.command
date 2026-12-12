#!/bin/bash
# Double-click this file on a Mac to run Tech To-Do List.
cd "$(dirname "$0")" || exit 1
echo "Tech To-Do List"
echo
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
open_app() {
  ( sleep 3; open "http://127.0.0.1:5177/" >/dev/null 2>&1 ) &
}
if command -v bun >/dev/null 2>&1; then
  if [ ! -d node_modules ]; then
    echo "Installing what the app needs (first time only, this can take a minute)..."
    bun install || exit 1
    echo
  fi
  echo "Starting Tech To-Do List. Your browser will open to http://127.0.0.1:5177/"
  echo "Press Control + C in this window to stop."
  open_app
  exec bun run start
elif command -v npm >/dev/null 2>&1; then
  if [ ! -d node_modules ]; then
    echo "Installing what the app needs (first time only, this can take a minute)..."
    npm install || exit 1
    echo
  fi
  echo "Starting Tech To-Do List. Your browser will open to http://127.0.0.1:5177/"
  echo "Press Control + C in this window to stop."
  open_app
  exec npm start
else
  echo "This app needs Bun (free) to run, and it is not installed yet."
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

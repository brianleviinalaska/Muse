#!/bin/bash
# Double-click this file on a Mac to open Mac-and-chOS.
# Finds Bun/Node even when Terminal starts without your shell PATH
# (double-clicked .command files don't read ~/.zshrc).
cd "$(dirname "$0")" || exit 1
echo "Mac-and-chOS"
echo
export PATH="$HOME/.bun/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
# Also check the usual install spots directly, in case PATH/HOME differ.
find_tool() {
  local name="$1"; shift
  if command -v "$name" >/dev/null 2>&1; then command -v "$name"; return 0; fi
  local p
  for p in "$@"; do
    if [ -x "$p" ]; then echo "$p"; return 0; fi
  done
  return 1
}
BUN="$(find_tool bun "$HOME/.bun/bin/bun" /opt/homebrew/bin/bun /usr/local/bin/bun "$HOME/.local/bin/bun")"
NODE="$(find_tool node /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME/.local/bin/node")"
NPM="$(find_tool npm /opt/homebrew/bin/npm /usr/local/bin/npm)"
open_desktop() {
  ( sleep 3; open "http://127.0.0.1:5181/" >/dev/null 2>&1 ) &
}
start_server() {
  echo
  echo "Starting the desktop. Your browser will open to http://127.0.0.1:5181/"
  echo "Press Control + C in this window to stop."
  open_desktop
  if [ -n "$NODE" ]; then exec "$NODE" server.mjs; else exec "$BUN" server.mjs; fi
}
# The ZIP ships a prebuilt desktop (dist/), so with Node present we can
# start immediately — no install or build needed.
if [ -f dist/index.html ] && { [ -n "$NODE" ] || [ -n "$BUN" ]; }; then
  start_server
fi
if [ -n "$BUN" ]; then
  echo "Installing desktop files (first time only, this can take a minute)..."
  "$BUN" install || exit 1
  if [ ! -f dist/index.html ]; then
    echo "Building the desktop (first time only)..."
    "$BUN" run build || exit 1
  fi
  start_server
elif [ -n "$NPM" ]; then
  echo "Installing desktop files (first time only, this can take a minute)..."
  "$NPM" install || exit 1
  if [ ! -f dist/index.html ]; then
    echo "Building the desktop (first time only)..."
    "$NPM" run build || exit 1
  fi
  start_server
else
  echo "This desktop needs Bun (free) to run, and it is not installed yet."
  echo "(Looked in ~/.bun/bin, /opt/homebrew/bin, /usr/local/bin and PATH.)"
  echo
  echo "Install Bun from bun.sh (run the one install command shown there),"
  echo "close Terminal, then double-click START.command again."
  echo
  read -r -p "Press Enter to close this window."
  exit 1
fi

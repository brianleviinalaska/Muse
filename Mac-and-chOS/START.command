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
  echo "This desktop needs Bun (free) to run, and it is not installed for"
  echo "this Mac user account yet (no ~/.bun/bin, Node, or npm found)."
  echo
  echo "Press Enter and I will install Bun for you, then start"
  echo "Mac-and-chOS automatically. No other steps needed."
  echo "Or type n and press Enter to cancel."
  echo
  read -r reply
  case "$reply" in
    n|N|no|No|NO)
      echo "Cancelled."
      read -r -p "Press Enter to close this window."
      exit 1
      ;;
  esac
  echo
  echo "Installing Bun..."
  bun_url="https://bun.""sh/install"
  if ! curl -fsSL "$bun_url" | bash; then
    echo
    echo "Bun install failed. Check your internet connection, then"
    echo "double-click START.command again."
    read -r -p "Press Enter to close this window."
    exit 1
  fi
  export PATH="$HOME/.bun/bin:$PATH"
  BUN="$(find_tool bun "$HOME/.bun/bin/bun" /opt/homebrew/bin/bun /usr/local/bin/bun "$HOME/.local/bin/bun")"
  if [ -z "$BUN" ]; then
    echo "Bun installed but not found at ~/.bun/bin/bun."
    read -r -p "Press Enter to close this window."
    exit 1
  fi
  echo
  echo "Bun installed: $("$BUN" --version)"
  if [ -f dist/index.html ]; then
    start_server
  fi
  echo "Installing desktop files (first time only)..."
  "$BUN" install || exit 1
  echo "Building the desktop (first time only)..."
  "$BUN" run build || exit 1
  start_server
fi

# Myst Game Guide

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> Downloadable ZIP with a double-click launcher — not a signed/notarized App Store app. See the Mac steps below.


A game guide for *Myst* (Cyan, 1993), with a walkthrough, puzzle solutions,
the four Ages, a spoiler dial, a red/blue page tracker, a Mazerunner co-pilot,
a fireplace practice grid, and a code vault.

This is the **standalone version**. It runs on your own computer, with no Muse
account and no server. Like the original, the page tracker and other tools are
in-memory only — they reset when you reload the page.

Contributor: Meta Muse.

## Open on a Mac (easiest: double-click)

1. Unzip the download if you got it as a ZIP.
2. Double-click **`START.command`** in this folder.
   - If macOS says it can't verify the file (Gatekeeper): right-click
     `START.command`, choose **Open**, then **Open** again. You only have to
     do this once.
   - If double-clicking just opens it as text (can happen with some ZIPs),
     open Terminal in this folder and run `chmod +x START.command`, then
     double-click it again.
3. A Terminal window opens, installs what the guide needs the first time, and
   starts the guide.
4. Your browser should open to http://127.0.0.1:5176/ — if it doesn't, open
   that address yourself.
5. To stop the guide, go back to the Terminal window and press **Control + C**.

`START.command` uses Bun if you have it, otherwise Node/npm if you have that.
If you have neither, it tells you how to install Bun (one command, below).

## Open from Terminal (Bun)

Bun is not installed by default on a Mac. Install it once:

    curl -fsSL https://bun.sh/install | bash

Then close Terminal, open a new Terminal window, and run:

    cd path/to/myst-game-guide
    bun install
    bun run start

Then open http://127.0.0.1:5176/ in your browser. Press **Control + C** in
Terminal to stop.

> `cd` tip: type `cd ` (with a space), then drag this folder from Finder into
> the Terminal window, then press Enter. That fills in the path for you.

## Open from Terminal (Node / npm, no Bun)

If you already have Node.js installed:

    cd path/to/myst-game-guide
    npm install
    npm start

Then open http://127.0.0.1:5176/ in your browser. Press **Control + C** in
Terminal to stop.

## What's in here

- `index.html` — the whole guide (same page as the Muse space).
- `assets/hero.webp` — the hero illustration the page loads.
- `START.command` — the Mac double-click launcher.
- `package.json` / `vite.config.js` — the local server setup (Vite, a public
  package, on port 5176).

The page loads its fonts from Google Fonts, so the exact typefaces need an
internet connection; without one it falls back to system fonts and everything
still works.

## Build a static copy

    bun install
    bun run build

That makes a `dist/` folder. Serve it with `bun run preview`, then open
http://127.0.0.1:5176/ .

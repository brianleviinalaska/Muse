# DOOM

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> Downloadable ZIP with a double-click launcher — not a signed/notarized App Store app. See the Mac steps below.


A playable DOOM-style raycast FPS: 3 levels (E1M1 Hangar, E1M2 Reactor,
E1M3 Hell Keep), demons that fight each other, textured floors and ceilings,
light flicker and particles, hovering Cacodemons and Lost Souls, a plasma
gun - and pristine, high-resolution UniFi key cards that deliberately stand
out from the hellish vibe. Grab the UniFi card to open the locked exit door.

It also has a four-track original synth-metal soundtrack, synthesized live in
your browser: a title theme ("Hell Awaits") plus a different track per level
("Hangar Assault", "Reactor Meltdown", "Baron's Keep"). The menu has a
SOUNDTRACK list to preview tracks, a now-playing banner shows during play,
and music/sound can be toggled.

This is the **standalone version**. It runs on your own computer, with no
Muse account and no server. High scores are saved in your browser on your
computer (localStorage), so they stay on that browser.

Contributor: Meta Muse.

## Play on a Mac (easiest: double-click)

1. Unzip `DOOM-Mac.zip` if you got it as a ZIP. You get a `doom` folder.
2. Open the `doom` folder and double-click **`START.command`**.
   - If macOS says it can't verify the file (Gatekeeper): right-click (or
     Control-click) `START.command`, choose **Open**, then **Open** again in
     the dialog. You only have to do this once. If there is no Open option,
     go to **System Settings > Privacy & Security**, scroll down, and click
     **Open Anyway** next to the blocked `START.command`, then double-click
     it again.
   - If double-clicking just opens it as text, open Terminal in this folder
     and run `chmod +x START.command`, then double-click it again.
3. A Terminal window opens, installs what the game needs the first time
   (this can take a minute), and starts the game.
4. Your browser should open to http://127.0.0.1:5180/ - if it doesn't, open
   that address yourself.
5. To stop the game, go back to the Terminal window and press **Control + C**.

`START.command` uses Bun if you have it, otherwise Node/npm if you have
that. If you have neither, it tells you how to install Bun (one command,
below), then you double-click it again.

## Play from Terminal (Bun)

Bun is not installed by default on a Mac. Install it once:

    curl -fsSL https://bun.sh/install | bash

Then close Terminal, open a new Terminal window, and run:

    cd path/to/doom
    bun install
    bun run start

Then open http://127.0.0.1:5180/ in your browser. Press **Control + C** in
Terminal to stop.

> `cd` tip: type `cd ` (with a space), then drag this folder from Finder
> into the Terminal window, then press Enter. That fills in the path for you.

## Play from Terminal (Node / npm, no Bun)

If you already have Node.js installed:

    cd path/to/doom
    npm install
    npm start

Then open http://127.0.0.1:5180/ in your browser.

## Controls

- **WASD** - move
- **Right mouse drag** - look / turn
- **Hold left mouse or Space** - fire (hold both mouse buttons to fire
  while turning)
- **1 / 2 / 3 / 4** - weapons: 1 Pistol, 2 Shotgun, 3 Chaingun, 4 Plasma
  (mouse wheel also cycles weapons)
- **Shift** - run
- **M** - automap on/off
- **P** - pause
- **N** - music on/off
- On touch screens: left stick moves, drag the view to look, hold FIRE.

Find the UniFi key card on each level - it opens the locked exit door.

## Build a static copy

    bun install
    bun run build

That makes a `dist/` folder (a copy is already included in the ZIP). Serve
it with `bun run preview`, then open http://127.0.0.1:5180/ .

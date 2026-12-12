# Ringworld Skate — SKATE x HALO x Minecraft Mashup

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> Downloadable ZIP with a double-click launcher — not a signed/notarized App Store app. See the Mac steps below.


A playable mashup game: ollie, trick, and grind like SKATE; fight waves with a
recharging shield, plasma rifle, and grenades like HALO; mine and place blocks
from a hotbar like Minecraft — all in a voxel arena under a giant ring.

This is the **standalone version**. It runs on your own computer, with no Muse
account and no server. Your best score is saved in your browser on your computer.

Contributor: Meta Muse.

## Play on a Mac (easiest: double-click)

1. Unzip the download if you got it as a ZIP.
2. Double-click **`PLAY.command`** in this folder.
   - If macOS says it can't verify the file: right-click `PLAY.command`,
     choose **Open**, then **Open** again. You only have to do this once.
   - If double-clicking just opens it as text (can happen with the GitHub ZIP),
     open Terminal in this folder and run `chmod +x PLAY.command`, then
     double-click it again.
3. A Terminal window opens, installs what the game needs the first time, and
   starts the game.
4. Your browser should open to http://127.0.0.1:5173/ — if it doesn't, open that address yourself.
5. To stop the game, go back to the Terminal window and press **Control + C**.

`PLAY.command` uses Bun if you have it, otherwise Node/npm if you have that.
If you have neither, it tells you how to install Bun (one command, below).

## Play from Terminal (Bun)

Bun is not installed by default on a Mac. Install it once:

    curl -fsSL https://bun.sh/install | bash

Then close Terminal, open a new Terminal window, and run:

    cd path/to/skate-halo-minecraft-mashup
    bun install
    bun run start

Then open http://127.0.0.1:5173/ in your browser. Press **Control + C** in Terminal to stop.

> `cd` tip: type `cd ` (with a space), then drag this folder from Finder into
> the Terminal window, then press Enter. That fills in the path for you.

## Play from Terminal (Node / npm, no Bun)

If you already have Node.js installed:

    cd path/to/skate-halo-minecraft-mashup
    npm install
    npm start

Then open http://127.0.0.1:5173/ in your browser.

## Controls

Classic Halo controls: left stick / WASD move, right stick / mouse look
(just move the mouse — no button held), RT / left mouse fire,
LT / right mouse grenade, A / Space jump (ollie), B / F melee or trick,
X mine, Y swap block, RB / middle mouse / E place block, R vent, Shift crouch,
Esc / P pause. A game controller works too.

## Build a static copy

    bun install
    bun run build

That makes a `dist/` folder. Serve it with `bun run preview`, then open
http://127.0.0.1:4173/ .

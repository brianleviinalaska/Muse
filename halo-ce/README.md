# Halo CE

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> Downloadable ZIP with a double-click launcher — not a signed/notarized App Store app. See the Mac steps below.


A playable Halo: Combat Evolved-style first-person shooter: you crashed in a
valley on the ring and four waves of Covenant are coming over the ridge.
Classic Halo controls, a recharging shield (your health doesn't recharge),
the MA5 assault rifle and M6 pistol, frag grenades, melee, motion tracker,
and four difficulties (Easy, Normal, Heroic, Legendary).

This is the **standalone version**. It runs on your own computer, with no Muse
account and no server. Your best score, best kills, victories, and run count
are saved in your browser on your computer.

Contributor: Meta Muse.

## Play on a Mac (easiest: double-click)

1. Unzip `Halo-CE-Mac.zip` if you got it as a ZIP, then open the `halo-ce`
   folder.
2. Double-click **`START.command`** in this folder.
   - If macOS says it can't verify the file or won't open it (Gatekeeper):
     right-click `START.command`, choose **Open**, then **Open** again in the
     dialog. You only have to do this once. If you don't see **Open** there,
     go to **System Settings → Privacy & Security**, scroll down, and click
     **Open Anyway** next to the message about `START.command`, then
     double-click it again.
   - If double-clicking just opens it as text (can happen with a ZIP from
     GitHub), open Terminal in this folder and run `chmod +x START.command`,
     then double-click it again.
3. A Terminal window opens, installs what the game needs the first time, and
   starts the game.
4. Your browser should open to http://127.0.0.1:5179/ — if it doesn't, open
   that address yourself.
5. To stop the game, go back to the Terminal window and press **Control + C**.

`START.command` uses Bun if you have it, otherwise Node/npm if you have that.
If you have neither, it tells you how to install Bun (one command, below).

## Play from Terminal (Bun)

Bun is not installed by default on a Mac. Install it once:

    curl -fsSL https://bun.sh/install | bash

Then close Terminal, open a new Terminal window, and run:

    cd path/to/halo-ce
    bun install
    bun run start

Then open http://127.0.0.1:5179/ in your browser. Press **Control + C** in
Terminal to stop.

> `cd` tip: type `cd ` (with a space), then drag this folder from Finder into
> the Terminal window, then press Enter. That fills in the path for you.

## Play from Terminal (Node / npm, no Bun)

If you already have Node.js installed:

    cd path/to/halo-ce
    npm install
    npm start

Then open http://127.0.0.1:5179/ in your browser.

## Controls

Classic Halo controls:

- **Controller:** left stick move, right stick look, LT grenade, RT fire,
  A jump, B melee, X reload, Y swap weapon, LS-click crouch, RS-click zoom.
- **Keys/mouse:** WASD + mouse look, left-click fire, middle-click or G
  grenade, Space jump, F melee, R reload, Q or mouse wheel swap weapon,
  Ctrl crouch, right-click zoom (pistol scope).
- **Touch:** left stick move, drag to look, LT/RT triggers and the ABXY
  diamond (A jump, B melee, X reload, Y swap).

Pick a difficulty on the title screen, then hit **DEPLOY**. Survive all four
waves to secure the valley.

## Build a static copy

    bun install
    bun run build

That makes a `dist/` folder. Serve it with `bun run preview`, then open
http://127.0.0.1:5179/ .

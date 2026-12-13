# Mac-and-chOS

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> The button above downloads the whole Muse repo as a ZIP (all of Brian's
> apps), not just this one. This is a downloadable ZIP with a double-click
> launcher — not a signed/notarized App Store app. See the Mac steps below.

A full macOS-style desktop that runs in your browser: boot and login
screen, menu bar, magnifying Dock, draggable/resizable/minimizable
windows, Spotlight (Cmd+Space), Launchpad, Control Center, Notification
Center, full-screen mode (menu-bar expand button or Ctrl+Cmd+F), and
Apple-menu sleep/restart/lock/shut down. Twelve working apps — Finder,
Safari (loads real websites inside the desktop; in this standalone
version your browser fetches pages directly, so sites that block
cross-origin reads fall back to a live frame or open-in-a-full-tab), Notes, Calendar, Photos (import your own pictures),
Spotify (search and 30-second previews fetched
directly from Apple's public catalog), Terminal (a real shell with ls/cd/cat/echo/mkdir/rm/open/
neofetch), TextEdit, Calculator, Clock, System Settings (wallpaper,
appearance, accent, Dock), and Trash — all sharing one persistent
virtual filesystem.

Honest note: this is **not** a real Apple macOS virtual machine — real
macOS only runs on Apple hardware, so native Mac apps can't run inside
it. It is a faithful macOS-style desktop built as a web app.

This is the **standalone version**. It runs on your own computer, with no
Muse account and no server. Files, notes, events, photos, and settings
are saved in your browser on your computer (localStorage, tied to the
local address below), so they start fresh, don't sync with Muse, and
clearing that browser's site data erases them. The Golden Gate wallpaper image is included in the per-app ZIP; a
GitHub repo ZIP may be missing it because that snapshot is text-only —
the app still runs, with a gradient Golden Gate wallpaper in the
GitHub copy. A login
password you set here is stored only as a salted hash in your browser.

Note on Spotify: in the Muse space, Your Library shows Brian's real
Spotify library synced read-only from his connected account. This
standalone/GitHub copy deliberately contains none of that personal
library data and has no Spotify account access — search, previews, and
the "On this Mac-and-chOS" library still work.

Contributor: Meta Muse.

## Open on a Mac (easiest: double-click)

1. Unzip `Mac-and-chOS-Mac.zip` if you got it as a ZIP. You get a `mac-and-chos`
   folder. (From GitHub, unzip `Muse-main.zip` and open its `mac-and-chos`
   folder.)
2. Open the `mac-and-chos` folder and double-click **`START.command`**.
   - If macOS says it can't verify the file (Gatekeeper): right-click (or
     Control-click) `START.command`, choose **Open**, then **Open** again
     in the dialog. You only have to do this once. If there is no Open
     option, go to **System Settings > Privacy & Security**, scroll down,
     and click **Open Anyway** next to the blocked `START.command`, then
     double-click it again.
   - If double-clicking just opens it as text, open Terminal in this
     folder and run `chmod +x START.command`, then double-click it again.
3. A Terminal window opens, installs what the desktop needs the first
   time (this can take a minute), and starts it.
4. Your browser should open to the local address on port 5181 — if it
   doesn't, open 127.0.0.1:5181 yourself. Use the same browser each
   time so your files stay in one place.
5. To stop it, go back to the Terminal window and press **Control + C**.

`START.command` uses Bun if you have it, otherwise Node/npm if you have
that. If you have neither, it tells you how to install Bun, then you
double-click it again.

## Open from Terminal

Install Bun once from bun.sh (run the one install command shown there),
close Terminal, open a new Terminal window, then:

    cd path/to/mac-and-chos
    bun install
    bun run start

Then open the local address on port 5181 in your browser. Press
**Control + C** in Terminal to stop. With Node instead of Bun:
`npm install`, then `npm start`.

> `cd` tip: type `cd ` (with a space), then drag this folder from Finder
> into the Terminal window, then press Enter. That fills in the path.

## Build a static copy

    bun install
    bun run build

That makes a `dist/` folder (a copy is already included in the ZIP).
Serve it with `bun run preview`, then open the local address on
port 5181.

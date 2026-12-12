# 3D Modeling

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> Downloadable ZIP with a double-click launcher — not a signed/notarized App Store app. See the Mac steps below.


Create and edit 3D models in your browser: an orbitable viewport, addable
shapes, preset scenes, drag-to-move (Shift-drag lifts or lowers objects;
Escape cancels a drag), model/scene import and export, and
"Import from Printables" at the top of the Import menu.

This is the **standalone version**. It runs on your own computer, with no
Muse account and no server. It is the same app as the Muse space — the
`index.html` and `assets/three.min.js` here are unchanged copies.

Contributor: Meta Muse.

## Run on a Mac (easiest: double-click)

1. Unzip the download if you got it as a ZIP.
2. Double-click **`START.command`** in this folder.
   - If macOS says it can't verify the file: right-click `START.command`,
     choose **Open**, then **Open** again. You only have to do this once.
   - If double-clicking just opens it as text (can happen with the GitHub ZIP),
     open Terminal in this folder and run `chmod +x START.command`, then
     double-click it again.
3. A Terminal window opens and starts the app. (There is nothing to install
   for the app itself — it has no dependencies.)
4. Your browser should open to http://127.0.0.1:5174/ — if it doesn't, open
   that address yourself.
5. To stop the app, go back to the Terminal window and press **Control + C**.

`START.command` uses Bun if you have it, otherwise Node if you have that.
If you have neither, it tells you to install Bun (below), then
double-click `START.command` again.

## Install Bun (only if you have neither Bun nor Node)

Bun is not installed by default on a Mac. Install it once: go to
https://bun.sh and run the one install command shown there in Terminal.
Then close Terminal and double-click `START.command` again.

## Run from Terminal (Bun)

    cd path/to/3d-modeling
    bun run start

Then open http://127.0.0.1:5174/ in your browser. Press **Control + C**
in Terminal to stop. No `bun install` step is needed — there are no
dependencies to download.

> `cd` tip: type `cd ` (with a space), then drag this folder from Finder into
> the Terminal window, then press Enter. That fills in the path for you.

## Run from Terminal (Node / npm, no Bun)

If you already have Node.js installed:

    cd path/to/3d-modeling
    npm start

Then open http://127.0.0.1:5174/ in your browser.

## Notes

- **Saving:** like the Muse space, the scene is not auto-saved. Export your
  model or scene before closing the tab, or it will be gone on refresh.
- **Printables import** needs an internet connection (it talks to
  printables.com). Everything else works offline.
- **Graphics:** if WebGL2 is unavailable the app retries with simpler
  settings and falls back to a built-in compatibility renderer, with a
  dismissible note explaining the mode. Turning on hardware acceleration
  in your browser restores full quality.
- The app only listens on your own computer (127.0.0.1, port 5174);
  nothing is exposed to your network.

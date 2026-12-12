# Muse

Brian's Muse apps — one folder per app, now **downloadable for macOS**.
Each app runs on your own Mac outside Muse, with no Muse account or server
needed. Data/scores/catalogs are saved in your browser on your computer
(localStorage/IndexedDB), so they start fresh and don't sync with Muse.

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> These are downloadable ZIPs with a double-click launcher — **not**
> signed/notarized App Store apps. macOS may ask you to right-click the
> launcher and choose **Open** the first time.

## Download app for macOS

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

Click a badge above or below to download this repo as a ZIP
(`Muse-main.zip`), unzip it, open the app folder you want, and double-click
**`START.command`**. If macOS says it can't verify the file, right-click it,
choose **Open**, then **Open** again. If double-clicking just opens it as
text, run `chmod +x START.command` in Terminal in that folder, then
double-click again. The first run installs what the app needs (Bun if
present, else npm; if neither is installed the launcher prints the Bun
install steps from bun.sh), starts it, and opens your browser. Press
**Control + C** in Terminal to stop.

### 3D Modeling

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>
Folder: [`3d-modeling/`](3d-modeling/) · Runs at http://127.0.0.1:5174/ · Launcher: `3d-modeling/START.command`

### Coding

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>
Folder: [`coding/`](coding/) · Runs at http://127.0.0.1:5175/ · Launcher: `coding/START.command`

### Myst Game Guide

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>
Folder: [`myst-game-guide/`](myst-game-guide/) · Runs at http://127.0.0.1:5176/ · Launcher: `myst-game-guide/START.command`

### Tech To-Do List

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>
Folder: [`tech-to-do-list/`](tech-to-do-list/) · Runs at http://127.0.0.1:5177/ · Launcher: `tech-to-do-list/START.command`

### Lightroom Classic

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>
Folder: [`lightroom-classic/`](lightroom-classic/) · Runs at http://127.0.0.1:5178/ · Launcher: `lightroom-classic/START.command`

### Halo CE

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>
Folder: [`halo-ce/`](halo-ce/) · Runs at http://127.0.0.1:5179/ · Launcher: `halo-ce/START.command`

### DOOM

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>
Folder: [`doom/`](doom/) · Runs at http://127.0.0.1:5180/ · Launcher: `doom/START.command`

### Ringworld Skate (SKATE, HALO, Minecraft Mashup)

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>
Folder: [`skate-halo-minecraft-mashup/`](skate-halo-minecraft-mashup/) · Runs at http://127.0.0.1:5173/ · Launcher: `skate-halo-minecraft-mashup/START.command` (also `PLAY.command`)


## Download

### Download everything as a ZIP (easiest, no Git needed)

1. Open https://github.com/brianleviinalaska/Muse and sign in to GitHub if asked.
2. Click the green **Code** button near the top of the repo page, or a
   **Download app for macOS** badge above.
3. Click **Download ZIP** if you used the Code button.
4. Unzip the downloaded file (usually `Muse-main.zip`). Inside is one folder
   per app, plus this README. Open an app folder and double-click
   `START.command`.

### Download with Git (clone)

```bash
git clone https://github.com/brianleviinalaska/Muse.git
cd Muse
```

To get updates later, run `git pull` inside the `Muse` folder.
With GitHub Desktop: open the repo page, click **Code**, then
**Open with GitHub Desktop**, and choose where to save it.

### Run from Terminal instead

Install Bun once from https://bun.sh (run the one install command shown
there), open a new Terminal window, then for any app:

```bash
cd <app-folder>
bun install
bun run start
```

Then open the app's local address from the list above. With Node instead of
Bun: `npm install`, then `npm start`. See each app folder's `README.md` for
its exact steps and controls. (3D Modeling needs no install — it has no
dependencies.)

## Spaces

- `3d-modeling/` — 3D Modeling: orbitable viewport, addable shapes, preset scenes, drag-to-move.
- `coding/` — Coding: live HTML/CSS/JS playground with file tabs, preview, and console.
- `tech-to-do-list/` — Tech To-Do List: terminal-style task queue with categories, weekly check resets.
- `lightroom-classic/` — Lightroom Classic: faithful replica with Library, Develop, Map, Book, Slideshow, Print, and Web modules.
- `halo-ce/` — Halo CE: playable Halo: Combat Evolved-style first-person shooter.
- `myst-game-guide/` — Myst Game Guide: walkthroughs for Myst Island and all four Ages.
- `doom/` — DOOM: playable DOOM-style raycast shooter with UniFi key cards.
- `skate-halo-minecraft-mashup/` — SKATE, HALO, Minecraft Mashup: Ringworld Skate, a voxel arena mashup with classic Halo controls.

## Contributors

Meta Muse (Raven) is a contributor to all of these apps:

- `3d-modeling/` — 3D Modeling — contributor: Meta Muse
- `coding/` — Coding — contributor: Meta Muse
- `tech-to-do-list/` — Tech To-Do List — contributor: Meta Muse
- `lightroom-classic/` — Lightroom Classic — contributor: Meta Muse
- `halo-ce/` — Halo CE — contributor: Meta Muse
- `myst-game-guide/` — Myst Game Guide — contributor: Meta Muse
- `doom/` — DOOM — contributor: Meta Muse
- `skate-halo-minecraft-mashup/` — SKATE, HALO, Minecraft Mashup — contributor: Meta Muse

See [CONTRIBUTORS.md](CONTRIBUTORS.md) for the full list.

## Notes

- All eight apps are standalone macOS downloads now: public npm dependencies
  only, no Muse runtime, no `node_modules` in the download (the launcher
  installs on first run).
- Binary assets (icons, hero images) are in the per-app ZIPs Muse made for
  Brian; a GitHub ZIP may be missing a few images (for example the Myst hero
  image and app icons) because this repo snapshot is text-only. The apps
  still run.
- These are not signed/notarized App Store apps — see the Gatekeeper note at
  the top.

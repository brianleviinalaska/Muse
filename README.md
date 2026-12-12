# Muse

Brian's Muse spaces — one folder per space. Source-only snapshot: each
folder holds the space's source code (no `node_modules`, build output,
databases, or user data).

## Download

### Download everything as a ZIP (easiest, no Git needed)

1. Open https://github.com/brianleviinalaska/Muse and sign in to GitHub if asked.
2. Click the green **Code** button near the top of the repo page.
3. Click **Download ZIP**.
4. Unzip the downloaded file (usually `Muse-main.zip`). Inside is one folder per space, plus this README.

### Download with Git (clone)

If you have Git installed, run:

```bash
git clone https://github.com/brianleviinalaska/Muse.git
cd Muse
```

That downloads the whole repo. To get updates later, run `git pull` inside the `Muse` folder.

With GitHub Desktop: open the repo page, click **Code**, then **Open with GitHub Desktop**, and choose where to save it.

### Download a single space or file

- One space: download the ZIP above and keep just that space's folder, or clone the repo and use that folder.
- One file: open the file on GitHub, then click the download icon (or **Raw**, then save the page).

## Run Ringworld Skate on your own Mac

The `skate-halo-minecraft-mashup/` folder is now a **standalone version** that
runs outside Muse — no Muse account or server needed, and your best score is
saved in your browser on your computer.

Easiest way:

1. Download and unzip this repo (see Download above), or clone it.
2. Open the `skate-halo-minecraft-mashup` folder.
3. Double-click **`PLAY.command`**. If macOS says it can't verify the file,
   right-click it, choose **Open**, then **Open** again. If double-clicking
   just opens it as text, run `chmod +x PLAY.command` in Terminal in that
   folder, then double-click again.
4. A Terminal window installs what the game needs the first time and starts
   it; your browser opens to http://127.0.0.1:5173/ .
5. Press **Control + C** in Terminal to stop.

From Terminal instead: install Bun once with
`curl -fsSL https://bun.sh/install | bash`, open a new Terminal window, then:

```bash
cd skate-halo-minecraft-mashup
bun install
bun run start
```

Then open http://127.0.0.1:5173/ . With Node instead of Bun:
`npm install`, then `npm start`. See
[`skate-halo-minecraft-mashup/README.md`](skate-halo-minecraft-mashup/README.md)
for full steps and controls.

The other folders are source-code snapshots of Muse spaces and need Muse's
runtime to run as spaces; they are not double-click apps.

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

- `skate-halo-minecraft-mashup/` is standalone and runs on your own computer (see above). The other fullstack spaces are TypeScript/Bun Muse apps (`client/`, `server/`, `drizzle/` migrations) and need Muse's runtime.
- Static spaces (`3d-modeling`, `coding`, `myst-game-guide`) are single `index.html` apps.
- Binary assets (icons, hero images), build output, `node_modules`, databases (`app.db`), and user data are intentionally not included.

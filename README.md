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

- Fullstack spaces are TypeScript/Bun apps (`client/`, `server/`, `drizzle/` migrations). Run `bun install` then the space's build/dev flow to run one.
- Static spaces (`3d-modeling`, `coding`, `myst-game-guide`) are single `index.html` apps.
- Binary assets (icons, hero images), build output, `node_modules`, databases (`app.db`), and user data are intentionally not included.

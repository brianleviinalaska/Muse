# Muse

Brian's Muse spaces — one folder per space. Source-only snapshot: each
folder holds the space's source code (no `node_modules`, build output,
databases, or user data).

## Spaces

- `3d-modeling/` — 3D Modeling: orbitable viewport, addable shapes, preset scenes, drag-to-move.
- `coding/` — Coding: live HTML/CSS/JS playground with file tabs, preview, and console.
- `tech-to-do-list/` — Tech To-Do List: terminal-style task queue with categories, weekly check resets.
- `lightroom-classic/` — Lightroom Classic: faithful replica with Library, Develop, Map, Book, Slideshow, Print, and Web modules.
- `avatar-customization/` — Avatar Customization: full 3D avatar editor (phoenix, owl, fox, cat, robot, bear) with a "Use this avatar for Muse" button.
- `halo-ce/` — Halo CE: playable Halo: Combat Evolved-style first-person shooter.
- `myst-game-guide/` — Myst Game Guide: walkthroughs for Myst Island and all four Ages.
- `doom/` — DOOM: playable DOOM-style raycast shooter with UniFi key cards.
- `skate-halo-minecraft-mashup/` — SKATE, HALO, Minecraft Mashup: Ringworld Skate, a voxel arena mashup with classic Halo controls.

## Notes

- Fullstack spaces are TypeScript/Bun apps (`client/`, `server/`, `drizzle/` migrations). Run `bun install` then the space's build/dev flow to run one.
- Static spaces (`3d-modeling`, `coding`, `myst-game-guide`) are single `index.html` apps.
- Binary assets (icons, hero images), build output, `node_modules`, databases (`app.db`), and user data are intentionally not included.

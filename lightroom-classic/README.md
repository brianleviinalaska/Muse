# Lightroom Classic (standalone)

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> Downloadable ZIP with a double-click launcher — not a signed/notarized App Store app. See the Mac steps below.


A Lightroom Classic replica with all seven modules — **Library, Develop,
Map, Book, Slideshow, Print, and Web**. Import photos, rate / flag /
color-label them, add keywords and metadata, organize them into
collections, edit in Develop (Basic, Tone Curve, HSL, Color Grading,
Detail, Lens Corrections, Transform, Effects, Calibration, crop,
presets, snapshots, history, before/after), and export JPEG or PNG.

This is the **standalone version**. It runs on your own computer, with no
Muse account and no server. Your catalog and photos are stored in your
browser on your computer (see "Where your photos live" below).

Contributor: Meta Muse.

## Start on a Mac (easiest: double-click)

1. Unzip `Lightroom-Classic-Mac.zip` if you got it as a ZIP. You will get
   a `lightroom-classic` folder.
2. Double-click **`START.command`** in that folder.
   - If macOS says it can't verify the file / "Apple could not verify
     START.command is free of malware" (Gatekeeper): **right-click**
     (or Control-click) `START.command`, choose **Open**, then click
     **Open** again in the dialog. You only have to do this once.
     If there is no Open option, go to **System Settings > Privacy &
     Security**, scroll down, and click **Open Anyway** next to the
     message about START.command, then double-click it again.
   - If double-clicking just opens it as text (can happen with some ZIP
     downloads), open Terminal in this folder and run
     `chmod +x START.command`, then double-click it again.
3. A Terminal window opens, installs what the app needs the first time
   (this can take a minute), and starts the app.
4. Your browser should open to http://127.0.0.1:5178/ — if it doesn't, open that
   address yourself.
5. To stop the app, go back to the Terminal window and press
   **Control + C**. Start it again any time by double-clicking
   `START.command`; your catalog will still be there.

`START.command` uses Bun if you have it, otherwise Node/npm if you have
that. If you have neither, it tells you how to install Bun (one command,
below).

## Start from Terminal (Bun)

Bun is not installed by default on a Mac. Install it once:

    curl -fsSL https://bun.sh/install | bash

Then close Terminal, open a new Terminal window, and run:

    cd path/to/lightroom-classic
    bun install
    bun run start

Then open http://127.0.0.1:5178/ in your browser. Press **Control + C** in Terminal
to stop.

> `cd` tip: type `cd ` (with a space), then drag the `lightroom-classic`
> folder from Finder into the Terminal window, then press Enter. That
> fills in the path for you.

## Start from Terminal (Node / npm, no Bun)

If you already have Node.js installed:

    cd path/to/lightroom-classic
    npm install
    npm start

Then open http://127.0.0.1:5178/ in your browser.

## Using it

- **Import**: click **Import** (bottom-left in Library) or drag image
  files onto the window, check the ones you want, and import. Very large
  photos (over ~7 MB or 3600 px on the long edge) are downscaled to
  3200 px JPEG on import so the catalog stays responsive — same as the
  Muse version. Each imported file must be under about 18 MB after that.
- **Library**: grid/loupe views, star ratings, pick/reject flags, color
  labels, keywording, metadata (title, caption, copyright, location),
  collections, search, filters, and sorting.
- **Develop**: the full slider set, presets, snapshots, history,
  before/after, crop, and copy/paste settings. Edits save automatically.
- **Map, Book, Slideshow, Print, Web**: the same module layouts as the
  Muse version, driven by your imported catalog.
- **Export**: export the selected photo as JPEG or PNG at the quality
  and long-edge size you choose; the file downloads to your Downloads
  folder.

## Where your photos live (differences from the Muse version)

- There is no server and no Muse catalog. Photos, ratings, flags,
  keywords, collections, Develop edits, and snapshots are stored in your
  browser's **IndexedDB** for http://127.0.0.1:5178/ on this Mac. Photo files are
  stored as blobs there (not as data URLs in localStorage, which caps
  out around 5 MB total).
- IndexedDB typically allows hundreds of MB to several GB per site,
  limited by free disk space and browser policy. A very large catalog
  can still hit the browser's storage quota — if an import fails with a
  storage message, remove some photos or free up disk space.
- The catalog is tied to the browser and address you use. Opening the
  app in a different browser, in a private/incognito window, or clearing
  site data for the local address gives you an empty catalog (and
  clearing site data deletes the stored photos). Keep your original
  photo files as your backup; export anything you can't afford to lose.
- The catalog starts empty: photos you imported into the Muse space do
  not carry over. Re-import them here.
- Everything else — modules, editing, presets, export — works the same
  as in Muse.

## Build a static copy

    bun install
    bun run build

That makes a `dist/` folder (already included in the ZIP). Serve it with
`bun run preview`, then open http://127.0.0.1:5178/ . Note: the catalog is stored per
browser address, so serving from a different port or address starts with
an empty catalog.

# Tech To-Do List

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> Downloadable ZIP with a double-click launcher — not a signed/notarized App Store app. See the Mac steps below.


A terminal-style weekly task queue: tasks with notes, priority, and
checklist steps; your own categories with colors and default due days and
times; per-task due day/time overrides; drag to reorder (within a
category stack); due today / due tomorrow / overdue labels; theme colors;
and checks that reset every **Sunday at 5:00 PM**, with a weekly check log
of what was checked and whether it was done overdue.

This is the **standalone version**. It runs on your own computer, with no
Muse account and no server. Your tasks, categories, theme, and check log
are saved in your browser on your computer (see "Where your data lives"
below).

Contributor: Meta Muse.

## Run on a Mac (easiest: double-click)

1. Unzip the download if you got it as a ZIP.
2. Double-click **`START.command`** in this folder.
   - If macOS says it can't verify the file (Gatekeeper): right-click
     `START.command`, choose **Open**, then **Open** again. You only have
     to do this once. (If that option isn't offered, open **System
     Settings -> Privacy & Security**, scroll down, and click **Open
     Anyway** next to the blocked `START.command`, then double-click it
     again.)
   - If double-clicking just opens it as text (can happen with a GitHub
     ZIP), open Terminal in this folder and run `chmod +x START.command`,
     then double-click it again.
3. A Terminal window opens, installs what the app needs the first time
   (this can take a minute), and starts the app.
4. Your browser should open to http://127.0.0.1:5177/ -- if it doesn't,
   open that address yourself.
5. To stop the app, go back to the Terminal window and press
   **Control + C**. Your data stays saved in the browser either way.

`START.command` uses Bun if you have it, otherwise Node/npm if you have
that. If you have neither, it tells you how to install Bun (one command,
below).

## Run from Terminal (Bun)

Bun is not installed by default on a Mac. Install it once:

    curl -fsSL https://bun.sh/install | bash

Then close Terminal, open a new Terminal window, and run:

    cd path/to/tech-to-do-list
    bun install
    bun run start

Then open http://127.0.0.1:5177/ in your browser. Press **Control + C**
in Terminal to stop. (`bun run dev` does the same thing.)

> `cd` tip: type `cd ` (with a space), then drag this folder from Finder
> into the Terminal window, then press Enter. That fills in the path for
> you.

## Run from Terminal (Node / npm, no Bun)

If you already have Node.js installed:

    cd path/to/tech-to-do-list
    npm install
    npm start

Then open http://127.0.0.1:5177/ in your browser.

## Build a static copy

    bun install
    bun run build

That makes a `dist/` folder (one is already included in the ZIP).
Serve it with `bun run preview`, then open http://127.0.0.1:4177/ .
Note the preview address uses a different port, so it has its own
separate saved data -- for everyday use, stick with `START.command` /
`bun run start` on port 5177 so your list is always in one place.

## Where your data lives

Everything -- tasks, checklist steps and checks, categories and colors,
due days/times, theme, and the weekly check log -- is stored in the
**localStorage of the browser you open the app in**, under the address
http://127.0.0.1:5177/. That means:

- It **starts empty**. Tasks from the Muse space do not transfer over;
  this copy is a fresh list.
- Use the **same browser** each time. A different browser, a different
  browser profile, or a private/incognito window will show a different
  (empty) list.
- Clearing that browser's site data / history for 127.0.0.1 erases the
  list. There is no account, sync, or backup copy.
- Nothing leaves your computer: the app only talks to itself on
  127.0.0.1.

## The Sunday 5 PM reset

Checks reset every Sunday at 5:00 PM in your computer's local timezone:
done tasks and checked steps are unchecked (tasks themselves stay), and
what was checked -- with its due day/time and whether it was done
overdue -- is added to the weekly check log.

The reset is applied when the app loads its tasks: when you open it, and
within about 30 seconds of 5 PM if the page is already open. If the app
is closed over a Sunday 5 PM, the reset runs the next time you open it,
and the log entry is dated that Sunday 5 PM. The manual **Reset checks**
button unchecks everything immediately and, as in the Muse version, is
not logged.

## Differences from the Muse version

The screen, controls, and behavior are the same app. The differences are
only about where it runs:

- Data is in your browser's localStorage (above) instead of Muse's
  database -- no sync, no transfer of existing Muse tasks, and it starts
  with no categories, just like a fresh Muse list.
- The weekly reset is checked on open (and while open), as described
  above, rather than by a server. In practice the Muse version also
  applied it when the list was opened.
- It runs only while the Terminal window from `START.command` (or
  `bun run start` / `npm start`) is open, at http://127.0.0.1:5177/.

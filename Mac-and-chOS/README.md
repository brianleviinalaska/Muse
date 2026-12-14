# Mac-and-chOS

<p align="center">
  <a href="https://github.com/brianleviinalaska/Muse/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download_app_for-macOS-black?style=for-the-badge&logo=apple&logoColor=white" alt="Download app for macOS" height="48"></a>
</p>

> The button above downloads the whole Muse repo as a ZIP (all of Brian's
> apps), not just this one. The package includes **Mac-and-chOS.app** —
> a real openable application with its own logo for your Mac's Dock —
> but it is not a signed/notarized App Store app, so macOS asks once
> before first opening it. See the Dock steps below.

A full macOS-style desktop that runs in your browser. It starts signed
out — nobody is on Brianleviinalaska's account by default. Brian signs
in as Brianleviinalaska, and anyone else can create and sign in to
their own account with their own email and password, with their own
home folder, files, settings, and calendar. New people set up like a
new Mac: "Set up a new account" on the login screen runs a Setup
Assistant (Hello, email, Create a Computer Account with full name,
account name, and password, then appearance, accent, and wallpaper)
onto their own desktop; email, name, and password stay editable later
in System Settings > Users & Groups, and an email change carries
their data over. Accounts are local to this desktop — not Apple ID or
Google sign-in, and no email is sent. There is no automatic
sign-in: every open starts signed out at the login screen, on this
Mac and on a device that has never opened Mac-and-chOS, and
Brianleviinalaska's password is required before its desktop opens.
The last account may be preselected at login — password still asked. Boot and login screen, menu bar, magnifying Dock,
draggable/resizable/minimizable windows, Spotlight (Cmd+Space),
Launchpad with an X to exit, a macOS-style Control Center that
actually works (Wi-Fi network switching with a macOS-style network
list and password prompt, Bluetooth showing your already-paired
devices like the real menu — read from your Mac in this standalone
copy, real Web Bluetooth pairing where the browser supports it —
AirDrop, Focus, Screen Mirroring,
brightness, volume, real battery — all mirrored in System Settings
with shared per-account state), Notification Center,
Mission Control, Siri (Call and Link Raven tabs — Link Raven is the
connectors tab showing Gmail/Spotify link status, real in the Muse
space and honestly not-linked in this standalone copy; Call is a
real no-video voice call with Raven, Brian's
Muse assistant — it listens continuously, talks back, tap Raven to
interrupt, keyboard only if you tap Type; her speaking voice is
changeable in the Muse app, from device voices and styles like Deep,
Bright, and Calm), the Muse app
(chat with Raven; she interacts with the desktop's apps for real —
"Play Taylor Swift" in Spotify, send mail/messages in Mail/Messages,
set Clock timers and alarms, open apps, reminders, Dark Mode, lock —
and live replies work in the Muse space; this standalone copy has no
Muse connection for chat, so it says so plainly, while those desktop
commands still run), full-screen mode, Force Quit Applications, and
Apple-menu sleep/restart/lock/shut down. The full default Mac app set
is here — Finder, Safari (real websites inside the desktop; standalone
your browser fetches pages directly, so sites that block cross-origin
reads fall back to a live frame or a full tab), Mail, Messages,
Contacts, Reminders, Notes, Calendar, Photos, Maps, Weather, FaceTime,
App Store, Podcasts, TV, Books, News, Stocks, Find My, Photo Booth,
Preview, QuickTime Player, Voice Memos, Freeform, Chess, Activity
Monitor, Disk Utility, Time Machine, Terminal, TextEdit, Calculator,
Clock, System Settings, Muse, and Trash — with Spotify instead of Music,
all sharing one persistent virtual filesystem. Weather, stocks, news,
and catalogs show real data fetched by your browser.

**Your real Mac apps, automatically:** because this standalone version
runs on your own Mac, its local server scans your Applications folders
(`/Applications`, `~/Applications`, `/System/Applications`) and the
apps screen, Finder Applications, and Spotlight auto-reflect the apps
actually on your computer after you sign in — no typing, no import.
Clicking a local app in Launchpad, Finder Applications, Spotlight, or
the App Store opens it **in a window on the Mac-and-chOS desktop** —
not just externally. The window launches the real app (in the
background on a Mac, so this desktop stays in front) and streams a
**live view** of its actual window inside, with Bring to front,
Relaunch, Show in Finder/Explorer, and Quit controls. Web-capable
apps also have a **Web version** tab that loads their official web
app right in the window (Discord, Slack, Notion, Canva, VS Code,
Roblox, WhatsApp, Figma, Dropbox, Microsoft/Google/Apple web apps,
and more; unknown apps can find and remember one from inside their
window). If live capture isn't available — macOS may ask for Screen
Recording permission for the app running Mac-and-chOS, and the Mac
live view behind the desktop uses Apple's command line tools when
present — the window says so plainly and still shows the app, its
running state, and its controls. Local apps are never pinned in the
Dock inside Mac-and-chOS. (The Muse space cannot scan your physical
Mac; there, importing the sync-script file is the fallback, and local
apps open in-window with their web version.) Bluetooth lists this Mac's already-paired devices and Connect /
Disconnect / Pair / radio power really control them on the Mac
through a small built-in helper Mac-and-chOS compiles once with
Apple's command-line tools — no Homebrew or blueutil needed (if the
tools are missing, the panel says to run `xcode-select --install`
once; macOS may ask for Bluetooth permission for Mac-and-chOS).
Wi-Fi lists and joins this Mac's real networks (passwords are used
once and never stored) — there is no placeholder network list: if
the scan fails, or newer macOS withholds network names until
Location Services is allowed for Mac-and-chOS (System Settings >
Privacy & Security > Location Services), the panel says so with a
Retry button instead of inventing networks.
Messages and Mail can also send through
the real Messages/Mail apps on your Mac (each send needs your click;
macOS may ask for Automation permission the first time). The server
listens on 127.0.0.1 only.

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
GitHub copy. Account passwords are stored only as salted hashes in your browser,
and session tokens only as hashes with an expiry.

Note on Mail and Messages: in the Muse space, Mail on Brian's
account is wired to his real Gmail (inbox/sent/drafts/trash sync,
including received mail and mail sent from outside Mac-and-chOS;
other accounts never see it). Brian's personal ZIP also bundles a
synced copy of that Gmail (`personal/gmail-mail.json`, owner account
only, never GitHub) so standalone Mail opens on his received inbox
too, merged with live Mail history (received and sent, every Mail
account) read from the Mail app on your Mac; sending goes through
that Mail app. Both apps show their sync status and the exact reason
when history can't be read (permissions, wrong account) instead of
an empty list. Messages never hides conversations behind its
iMessage identity form (Apple Account email and phone number, never
a password; set/change it in the app or System Settings > Messages) — in
the space messages stay local, and standalone reads your real
Messages history (chat.db; macOS may require Full Disk Access for
Terminal/Bun) and sends through the real Messages app, which is
already signed in there.

Note on Spotify: in the Muse space, Your Library shows Brian's real
Spotify library synced read-only from his connected account. Brian's
personal ZIP also bundles a synced copy of that library
(`personal/spotify-library.json`, served only to his signed-in
Brianleviinalaska account) so standalone Spotify opens on his
playlists and Liked Songs out of the box — no Client ID setup. That
personal file is never in the GitHub copy, and other accounts get
none of it; without it, search, previews, full-song playback from
0:00, and the "On this Mac-and-chOS" library still work.

Contributor: Meta Muse.

## Put Mac-and-chOS on your Dock (Mac app)

Mac-and-chOS is an openable application with its own logo:
**`Mac-and-chOS.app`** is in this folder, self-contained (the desktop
lives inside the app), so it keeps working wherever you put it.

1. Drag **`Mac-and-chOS.app`** to your **Applications** folder, then
   drag it from Applications onto your **Dock** — or drag it straight
   from this folder onto the Dock and leave the folder where it is.
2. Click the Mac-and-chOS logo in your Dock. The desktop starts in
   the background and opens in **its own Mac-and-chOS app window** —
   not Chrome, not a browser tab — signed out at the login screen
   as always. The window has the Mac-and-chOS title and logo, its
   own Dock running dot, and can be resized or made full screen
   (green button, or View > Enter Full Screen). Clicking the Dock
   icon again focuses the same window. Links that leave the
   desktop (like Spotify sign-in) open in your default browser.
   - First launch only, the app builds its window on your Mac
     (a few seconds) using Apple's free Command Line Tools. If
     those aren't installed, Mac-and-chOS offers to install them
     and opens in your browser for that one launch; click the Dock
     icon again after the install finishes and you get the app
     window from then on. Your desktop login/files in the app
     window are stored by the app itself, separate from Chrome.
   - First time only, macOS may say it can't verify the app
     (Gatekeeper, because it isn't notarized): right-click (or
     Control-click) `Mac-and-chOS.app`, choose **Open**, then **Open**
     again. If there is no Open option, go to **System Settings >
     Privacy & Security** and click **Open Anyway** next to
     Mac-and-chOS, then click the Dock icon again.
   - If neither Bun nor Node is installed for your Mac account, the
     app asks once and installs Bun for you, then opens.
3. Closing the window (or Cmd-Q) keeps the desktop server running
   in the background so reopening is instant. To stop everything,
   use **Mac-and-chOS > Quit and Stop Server** in the app window,
   or double-click **`Stop Mac-and-chOS.command`** in this folder.
   - The app starts its server as a per-user launch agent
     (`com.brianleviinalaska.mac-and-chos.server`, files in
     `~/Library/Application Support/Mac-and-chOS/`), so it survives
     the app click and never races a second copy onto port 5181.
     If it ever says it could not start, the dialog names the
     program holding the port, and `~/Library/Logs/Mac-and-chOS.log`
     has the real error. macOS may also ask once to allow
     Mac-and-chOS to find devices on your local network — that is
     just its check of the local 127.0.0.1 server; allow it.

Mac-and-chOS itself never appears in the Dock **inside** Mac-and-chOS
(or its Launchpad/Applications/Spotlight): the app and logo are for
your physical computer's Dock only.

## Put Mac-and-chOS on your taskbar (Windows)

1. Double-click **`Install Mac-and-chOS (Windows).bat`**. It creates a
   **Mac-and-chOS** shortcut with its logo in your Start Menu and on
   your Desktop.
2. Right-click the Mac-and-chOS shortcut and choose **Pin to
   taskbar**. Clicking it starts the desktop in the background and
   opens it in **its own app window** (Edge app mode — no address
   bar, not a browser tab; if Edge isn't found it falls back to
   your default browser). Clicking again reopens/focuses it. The
   app window keeps its own storage, separate from your browser.
3. To stop the background desktop, double-click
   **`Stop Mac-and-chOS (Windows).bat`**.

## Open on a Mac (easiest: double-click)

1. Unzip `Mac-and-chOS-Mac.zip` if you got it as a ZIP. You get a `Mac-and-chOS`
   folder. (From GitHub, unzip `Muse-main.zip` and open its `Mac-and-chOS`
   folder.)
2. Open the `Mac-and-chOS` folder and double-click **`START.command`**.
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

## Open on Windows (double-click)

The same Mac-and-chOS desktop also runs on Windows — same app, same
login screen, same everything.

1. Unzip the ZIP. You get a `Mac-and-chOS` folder.
2. Open the folder and double-click **`START.bat`**.
   - If Windows SmartScreen says it protected your PC, choose **More
     info**, then **Run anyway**. You only have to do this once.
3. A window opens, installs what the desktop needs the first time
   (this can take a minute), and starts it. `START.bat` uses Bun if
   you have it, otherwise Node/npm; if you have neither, it offers to
   install Bun for you and then starts automatically.
4. Your browser should open to the local address on port 5181 — if it
   doesn't, open 127.0.0.1:5181 yourself. Use the same browser each
   time so your files stay in one place.
5. To stop it, go back to the START.bat window and press
   **Control + C**.

On Windows the local bridges adapt: Launchpad mirrors your real apps
from the Start Menu (with their real icons) and clicking one launches
it, Wi-Fi lists and joins your PC's real networks, Bluetooth lists
your already-paired devices, and Spotify can control the real Spotify
app. Messages and Mail history/sending need the Messages/Mail apps on
a Mac, so on Windows those stay local to Mac-and-chOS and say so —
nothing is sent anywhere. Brian's bundled Spotify library still opens
only on his signed-in Brianleviinalaska account, same as on a Mac.

## Open from Terminal

Install Bun once from bun.sh (run the one install command shown there),
close Terminal, open a new Terminal window, then:

    cd path/to/Mac-and-chOS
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
Serve it with `bun server.mjs` (or `npm start`), then open the local
address on port 5181. Serving `dist/` any other way still shows the
desktop, but without the real-Applications scan and Messages/Mail
bridges, which need `server.mjs`.

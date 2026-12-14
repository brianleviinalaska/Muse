// Shared OS layer: types, app registry, wallpapers, helpers, and app icons.

import { useEffect, useRef, useState, type ReactNode } from "react";
import goldenGateArt from "./assets/golden-gate.jpg";
import { CalendarDays, Clock3, NotebookPen } from "lucide-react";

export const HOME = "/Users/brian";
export const TRASH = `${HOME}/.Trash`;

export interface VFile {
  path: string;
  name: string;
  kind: "dir" | "file" | "image";
  content: string;
  size: number;
  imageUrl: string | null;
  updatedAt: string;
}

export interface CalEvent {
  id: number;
  title: string;
  date: string;
  time: string;
}

export type AppId =
  | "finder"
  | "launchpad"
  | "safari"
  | "muse"
  | "messages"
  | "mail"
  | "maps"
  | "photos"
  | "facetime"
  | "calendar"
  | "contacts"
  | "reminders"
  | "notes"
  | "spotify"
  | "podcasts"
  | "tv"
  | "news"
  | "appstore"
  | "weather"
  | "stocks"
  | "books"
  | "findmy"
  | "photobooth"
  | "preview"
  | "quicktime"
  | "voicememos"
  | "freeform"
  | "chess"
  | "activitymonitor"
  | "diskutility"
  | "timemachine"
  | "terminal"
  | "textedit"
  | "calculator"
  | "clock"
  | "settings"
  | "mirrored"
  | "trash";

export interface AppMeta {
  id: AppId;
  name: string;
  w: number;
  h: number;
}

export const APPS: AppMeta[] = [
  { id: "finder", name: "Finder", w: 860, h: 540 },
  { id: "launchpad", name: "Launchpad", w: 860, h: 540 },
  { id: "safari", name: "Safari", w: 920, h: 600 },
  { id: "muse", name: "Muse", w: 760, h: 600 },
  { id: "messages", name: "Messages", w: 840, h: 560 },
  { id: "mail", name: "Mail", w: 900, h: 580 },
  { id: "maps", name: "Maps", w: 920, h: 600 },
  { id: "photos", name: "Photos", w: 860, h: 560 },
  { id: "facetime", name: "FaceTime", w: 780, h: 540 },
  { id: "calendar", name: "Calendar", w: 860, h: 560 },
  { id: "contacts", name: "Contacts", w: 800, h: 540 },
  { id: "reminders", name: "Reminders", w: 820, h: 540 },
  { id: "notes", name: "Notes", w: 780, h: 520 },
  { id: "spotify", name: "Spotify", w: 880, h: 580 },
  { id: "podcasts", name: "Podcasts", w: 880, h: 580 },
  { id: "tv", name: "TV", w: 900, h: 580 },
  { id: "news", name: "News", w: 900, h: 580 },
  { id: "appstore", name: "App Store", w: 900, h: 600 },
  { id: "weather", name: "Weather", w: 860, h: 560 },
  { id: "stocks", name: "Stocks", w: 880, h: 560 },
  { id: "books", name: "Books", w: 880, h: 580 },
  { id: "findmy", name: "Find My", w: 880, h: 560 },
  { id: "photobooth", name: "Photo Booth", w: 820, h: 560 },
  { id: "preview", name: "Preview", w: 820, h: 580 },
  { id: "quicktime", name: "QuickTime Player", w: 840, h: 560 },
  { id: "voicememos", name: "Voice Memos", w: 760, h: 520 },
  { id: "freeform", name: "Freeform", w: 900, h: 600 },
  { id: "chess", name: "Chess", w: 720, h: 560 },
  { id: "activitymonitor", name: "Activity Monitor", w: 860, h: 540 },
  { id: "diskutility", name: "Disk Utility", w: 820, h: 520 },
  { id: "timemachine", name: "Time Machine", w: 820, h: 540 },
  { id: "terminal", name: "Terminal", w: 720, h: 460 },
  { id: "textedit", name: "TextEdit", w: 680, h: 520 },
  { id: "calculator", name: "Calculator", w: 300, h: 460 },
  { id: "clock", name: "Clock", w: 640, h: 480 },
  { id: "settings", name: "System Settings", w: 820, h: 560 },
  { id: "mirrored", name: "Local App", w: 920, h: 640 },
  { id: "trash", name: "Trash", w: 760, h: 500 },
];

export const appMeta = (id: AppId): AppMeta =>
  APPS.find((a) => a.id === id) ?? APPS[0]!;

// The installed-apps registry for this device: every real app on the
// desktop, generated from APPS so Launchpad, Finder Applications,
// Spotlight, and the App Store can never drift from what is actually
// installed. Launchpad itself and the Trash are not applications.
export const INSTALLED_APPS: AppMeta[] = APPS.filter(
  (a) => a.id !== "launchpad" && a.id !== "trash" && a.id !== "mirrored",
);

// ---------- Mirrored apps from Brian's real Mac ----------
// A browser space cannot read his Mac's /Applications folder, so his
// real apps are mirrored in three ways: automatically when the
// standalone version runs on his Mac (its local server serves the app
// list), in one step via the downloadable sync script + import file,
// or added by name manually. Mirrored apps appear in Launchpad, Finder
// Applications, Spotlight, and App Store "On This Mac" — never in the
// Dock, which is built-in apps plus Trash only (Brian's rule);
// opening one explains it is mirrored (native Mac apps cannot run in
// a browser), and standalone mode can launch the real app.
//
// Mac-and-chOS itself is a real openable application on Brian's
// physical computer (Mac-and-chOS.app, with its own logo, for his
// real Dock / taskbar) — but it must never mirror itself back inside
// Mac-and-chOS: not in the internal Dock, Launchpad, Applications, or
// Spotlight. Every scan/import/manual/persisted path filters it out
// through isMacAndChOSApp below, so putting the .app in /Applications
// cannot make it reappear inside itself.

/** True for Mac-and-chOS itself, by app name or by bundle/shortcut path. */
export function isMacAndChOSApp(
  name?: string | null,
  path?: string | null,
): boolean {
  const normalize = (value: string) =>
    value
      .replace(/\.(app|lnk|exe)$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  if (name && normalize(name.trim()) === "macandchos") return true;
  if (path) {
    const segments = path.split(/[\\/]+/).filter(Boolean);
    const base = segments[segments.length - 1] ?? "";
    if (normalize(base) === "macandchos") return true;
    // A path inside the bundle (…/Mac-and-chOS.app/Contents/…) is self too.
    if (segments.some((s) => normalize(s) === "macandchos")) return true;
  }
  return false;
}

export interface MirroredApp {
  id: string;
  name: string;
  color: string;
  symbol: string;
  source: "manual" | "import" | "local";
  path?: string;
  /** Real app icon URL served by the standalone server (its extracted
   *  .icns as PNG), when the scan provided one. */
  icon?: string;
}

export const MIRRORED_COLORS = [
  "#4a5d23", "#5b4a3f", "#33526b", "#3f4a4a", "#6b4a2f",
  "#2e4a3e", "#54486b", "#6e3b3b", "#2f3e5c", "#595959",
];
export const MIRRORED_SYMBOLS = ["", "♪", "▶", "</>", "♞", "●", "◎", "≡", "✎", "⚙"];

const mirroredId = (name: string) =>
  `mirrored-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app"}`;

export function makeMirroredApp(
  name: string,
  source: MirroredApp["source"],
  opts?: { color?: string; symbol?: string; path?: string; icon?: string },
): MirroredApp {
  const clean = name.replace(/\.app$/i, "").trim().slice(0, 80);
  let hash = 0;
  for (const ch of clean) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  return {
    id: mirroredId(clean),
    name: clean,
    color: opts?.color ?? MIRRORED_COLORS[hash % MIRRORED_COLORS.length]!,
    symbol: opts?.symbol ?? "",
    source,
    path: opts?.path,
    icon: opts?.icon,
  };
}

export function parseMirroredApps(raw: string | undefined): MirroredApp[] {
  if (!raw) return [];
  try {
    const rows = JSON.parse(raw) as MirroredApp[];
    if (!Array.isArray(rows)) return [];
    return rows.filter(
      (r) =>
        r &&
        typeof r.name === "string" &&
        r.name.trim() &&
        !isMacAndChOSApp(r.name, typeof r.path === "string" ? r.path : undefined),
    );
  } catch {
    return [];
  }
}

/** Parse a sync-script import file (JSON) or a plain list of app names. */
export function parseAppsImport(text: string): Array<{ name: string; path?: string; icon?: string }> {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const data = JSON.parse(trimmed) as unknown;
    const rows = Array.isArray(data)
      ? data
      : ((data as { apps?: unknown[] }).apps ?? []);
    const out: Array<{ name: string; path?: string; icon?: string }> = [];
    for (const row of rows) {
      if (typeof row === "string" && row.trim() && !isMacAndChOSApp(row))
        out.push({ name: row.trim() });
      else if (row && typeof row === "object") {
        const r = row as { name?: unknown; path?: unknown; icon?: unknown; iconUrl?: unknown };
        if (
          typeof r.name === "string" &&
          r.name.trim() &&
          !isMacAndChOSApp(r.name, typeof r.path === "string" ? r.path : undefined)
        )
          out.push({
            name: r.name.trim(),
            path: typeof r.path === "string" ? r.path : undefined,
            icon:
              typeof r.icon === "string" && r.icon
                ? r.icon
                : typeof r.iconUrl === "string" && r.iconUrl
                  ? r.iconUrl
                  : undefined,
          });
      }
    }
    // A real JSON app list returns as-is, even when filtering out
    // Mac-and-chOS itself leaves it empty — never re-parse JSON as text.
    if (Array.isArray(data) || Array.isArray((data as { apps?: unknown }).apps))
      return out;
    if (out.length > 0) return out;
  } catch {
    /* fall through to line list */
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-*•]\s*/, ""))
    .filter((line) => line && !line.startsWith("#") && !isMacAndChOSApp(line))
    .map((name) => ({ name }));
}

export const SYNC_SCRIPT = `#!/bin/bash
# Sync My Mac Apps — for Mac-and-chOS
# Scans this Mac's Applications folders and writes
# ~/Desktop/Mac-and-chOS-Apps.json, then copies it to the clipboard.
# In Mac-and-chOS, open Launchpad and choose "Import apps file".
python3 - <<'PYEOF'
import json, os
apps = []
seen = set()
for folder in ["/Applications", os.path.expanduser("~/Applications"), "/System/Applications"]:
    try:
        names = sorted(os.listdir(folder))
    except OSError:
        continue
    for name in names:
        if name.endswith(".app"):
            clean = name[:-4]
            # Mac-and-chOS never mirrors itself back inside itself.
            if clean.lower().replace("-", "").replace(" ", "") == "macandchos":
                continue
            if clean.lower() not in seen:
                seen.add(clean.lower())
                apps.append({"name": clean, "path": os.path.join(folder, name)})
payload = {"source": "mac-and-chos-sync", "apps": apps}
out = os.path.expanduser("~/Desktop/Mac-and-chOS-Apps.json")
with open(out, "w") as f:
    json.dump(payload, f, indent=2)
print(f"Found {len(apps)} apps. Wrote {out}")
PYEOF
pbcopy < ~/Desktop/Mac-and-chOS-Apps.json
echo "Done — now open Mac-and-chOS, open Launchpad, and choose Import apps file."
echo "Pick Mac-and-chOS-Apps.json from your Desktop."
read -p "Press Return to close."
`;

export function downloadSyncScript() {
  const url = URL.createObjectURL(
    new Blob([SYNC_SCRIPT], { type: "text/plain" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "Sync My Mac Apps.command";
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function MirroredIcon({
  app,
  size = 48,
}: {
  app: MirroredApp;
  size?: number;
}) {
  // Remember which URL failed, not just that one did: when a rescan
  // supplies a real icon/path for an app that previously fell back to
  // the letter tile, the new URL must get its own chance to load.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // Real logo first: the icon URL from the standalone scan, or derived
  // from the app path via the standalone server's icon endpoint
  // (./api/app-icon?path=… — it extracts the .app's real .icns to PNG
  // and only serves apps on its validated scanned list). Derived only
  // on a localhost top-level page, never in the hosted space.
  const derived =
    !app.icon &&
    app.path &&
    typeof window !== "undefined" &&
    window.self === window.top &&
    ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
      ? `./api/app-icon?path=${encodeURIComponent(app.path)}`
      : undefined;
  const iconSrc = app.icon ?? derived;
  if (iconSrc && failedSrc !== iconSrc) {
    return (
      <img
        aria-hidden
        alt=""
        src={iconSrc}
        width={size}
        height={size}
        draggable={false}
        onError={() => setFailedSrc(iconSrc)}
        className="shrink-0 object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.35)]"
        style={{ width: size, height: size }}
      />
    );
  }
  const label = app.symbol || (app.name.trim()[0] ?? "?").toUpperCase();
  return (
    <span
      aria-hidden
      className="relative flex shrink-0 items-center justify-center overflow-hidden text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_14px_rgba(0,0,0,0.35)]"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.225,
        background: `linear-gradient(160deg, ${app.color} 0%, ${app.color}cc 55%, #1c1c1e 140%)`,
        fontSize: size * (label.length > 1 ? 0.3 : 0.44),
        fontWeight: 700,
      }}
    >
      {label}
    </span>
  );
}

export const mirroredHostLabel = (platform: string) =>
  platform === "win32"
    ? "your PC"
    : platform === "darwin"
      ? "your Mac"
      : "your computer";

export const mirroredRevealLabel = (platform: string) =>
  platform === "win32" ? "Show in Explorer" : "Show in Finder";

// ---------- Local apps open ON Mac-and-chOS ----------
// Clicking a local/physical app opens a window on this desktop (Brian:
// "I want the local apps to open ON Mac and chOS"). Inside that window:
// web-capable apps load their official web version in-window; native
// apps launch the real app through the standalone bridge and show a
// live view + controls (bring to front / quit / reveal) when the
// bridge permits, otherwise a faithful mirrored window. This registry
// is the known official web version per app name; unknown apps can
// find/remember one from inside their window (web search + paste URL).
const LOCAL_APP_WEB_VERSIONS: Record<string, string> = {
  spotify: "https://open.spotify.com/",
  discord: "https://discord.com/app",
  slack: "https://slack.com/signin",
  notion: "https://app.notion.com/",
  canva: "https://www.canva.com/",
  visualstudiocode: "https://vscode.dev",
  vscode: "https://vscode.dev",
  code: "https://vscode.dev",
  cursor: "https://vscode.dev",
  github: "https://github.com",
  githubdesktop: "https://github.com",
  youtube: "https://www.youtube.com",
  whatsapp: "https://web.whatsapp.com",
  telegram: "https://web.telegram.org/",
  figma: "https://www.figma.com/login",
  dropbox: "https://www.dropbox.com/login",
  roblox: "https://www.roblox.com/",
  robloxplayer: "https://www.roblox.com/",
  minecraft: "https://www.minecraft.net/",
  steam: "https://store.steampowered.com/",
  twitch: "https://www.twitch.tv/",
  netflix: "https://www.netflix.com/",
  zoom: "https://zoom.us/join",
  chatgpt: "https://chatgpt.com/",
  claude: "https://claude.ai/",
  trello: "https://trello.com/",
  airtable: "https://airtable.com/",
  miro: "https://miro.com/",
  linear: "https://linear.app/",
  planningcenter: "https://www.planningcenter.com/",
  // Microsoft 365 web apps
  microsoftword: "https://www.office.com/",
  word: "https://www.office.com/",
  microsoftexcel: "https://www.office.com/",
  excel: "https://www.office.com/",
  microsoftpowerpoint: "https://www.office.com/",
  powerpoint: "https://www.office.com/",
  microsoftonenote: "https://www.office.com/",
  onenote: "https://www.office.com/",
  microsoftoutlook: "https://outlook.live.com/",
  outlook: "https://outlook.live.com/",
  microsoftteams: "https://teams.microsoft.com/",
  teams: "https://teams.microsoft.com/",
  onedrive: "https://onedrive.live.com/",
  microsoft365: "https://www.office.com/",
  // Google web apps
  googlechrome: "https://www.google.com/",
  chrome: "https://www.google.com/",
  googledrive: "https://drive.google.com/",
  googledocs: "https://docs.google.com/",
  googlesheets: "https://sheets.google.com/",
  googleslides: "https://slides.google.com/",
  gmail: "https://mail.google.com/",
  googlecalendar: "https://calendar.google.com/",
  googlephotos: "https://photos.google.com/",
  googlemeet: "https://meet.google.com/",
  // Apple web apps
  music: "https://music.apple.com/",
  applemusic: "https://music.apple.com/",
  appletv: "https://tv.apple.com/",
  facetime: "https://facetime.apple.com/",
  icloud: "https://www.icloud.com/",
  // Adobe web apps
  lightroom: "https://lightroom.adobe.com/",
  adobelightroom: "https://lightroom.adobe.com/",
  photoshop: "https://photoshop.adobe.com/",
  adobephotoshop: "https://photoshop.adobe.com/",
  // Browsers open a start page in-window
  safari: "https://www.google.com/",
  firefox: "https://www.google.com/",
  microsoftedge: "https://www.google.com/",
  arc: "https://www.google.com/",
  bravebrowser: "https://www.google.com/",
};

/** Official web version for a local app, when one is known. */
export function localAppWebVersion(app: MirroredApp): string | null {
  const key = app.name
    .replace(/\.(app|lnk|exe)$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  return LOCAL_APP_WEB_VERSIONS[key] ?? null;
}

/** Right-click menu for a local (mirrored) app: Open, reveal in the
 *  real Finder/Explorer when the standalone bridge is present, and
 *  Remove from Launchpad. Used by Launchpad, Finder Applications, and
 *  App Store so every local-app surface behaves the same. */
export function MirroredContextMenu({
  app,
  x,
  y,
  canLaunch,
  hostPlatform,
  onOpen,
  onReveal,
  onRemove,
  onClose,
}: {
  app: MirroredApp;
  x: number;
  y: number;
  canLaunch: boolean;
  hostPlatform: string;
  onOpen: () => void;
  onReveal: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const dismiss = () => onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  const item =
    "block w-full px-3.5 py-[5px] text-left text-[13px] hover:bg-[var(--accent,#0a84ff)] hover:text-white";
  return (
    <div
      role="menu"
      aria-label={`${app.name} options`}
      className="mac-menu fixed z-[400] min-w-[210px] py-1.5"
      style={{
        left: Math.min(x, Math.max(8, window.innerWidth - 230)),
        top: Math.min(y, Math.max(8, window.innerHeight - 170)),
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        role="menuitem"
        className={item}
        onClick={() => {
          onClose();
          onOpen();
        }}
      >
        {`Open ${app.name} in Mac-and-chOS`}
      </button>
      {canLaunch && (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={() => {
            onClose();
            onReveal();
          }}
        >
          {mirroredRevealLabel(hostPlatform)}
        </button>
      )}
      <div aria-hidden className="mx-3 my-1 h-px bg-current opacity-15" />
      <button
        type="button"
        role="menuitem"
        className={`${item} text-[#ff453a]`}
        onClick={() => {
          onClose();
          onRemove();
        }}
      >
        Remove from Launchpad
      </button>
    </div>
  );
}

// The default macOS Dock lineup (Spotify stands in for Music). Apps that
// are running but not pinned appear beside the separator, like a real Mac.
export const DOCK_APPS: AppId[] = [
  "finder",
  "launchpad",
  "safari",
  "muse",
  "messages",
  "mail",
  "maps",
  "photos",
  "facetime",
  "calendar",
  "contacts",
  "reminders",
  "notes",
  "spotify",
  "podcasts",
  "tv",
  "news",
  "appstore",
  "settings",
];

export interface WinState {
  id: number;
  app: AppId;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
  maximized: boolean;
  payloadPath?: string;
  payloadPane?: string;
}

// The desktop owner's account. Nobody is ever signed in to it by
// default — every open, on any device including one that has never
// opened Mac-and-chOS, starts signed out at the login screen and the
// account's password is required. Each person can create and sign in
// to their own account with their own email (a local Mac-and-chOS
// account — not an Apple ID or Google sign-in).
export const OWNER_NAME = "Brianleviinalaska";
export const OWNER_EMAIL = "brianleviinalaska@gmail.com";

export interface AccountInfo {
  id: string;
  email: string;
  name: string;
  home: string;
  hasPassword: boolean;
  isOwner: boolean;
}

export interface OS {
  files: VFile[];
  settings: Record<string, string>;
  events: CalEvent[];
  dark: boolean;
  accent: string;
  userName: string;
  // The signed-in account: its email, home folder, and whether it is
  // the owner's account. Other accounts never see the owner's files,
  // settings, or Spotify library.
  accountEmail: string;
  sessionToken: string;
  home: string;
  isOwner: boolean;
  accounts: AccountInfo[];
  hasPassword: boolean;
  lockScreen: () => void;
  signOut: () => void;
  // Opens the Siri no-video call with Raven.
  openCall: () => void;
  openApp: (app: AppId, opts?: { path?: string; pane?: string; title?: string }) => void;
  mirroredApps: MirroredApp[];
  addMirroredApps: (
    list: Array<{ name: string; path?: string; color?: string; symbol?: string }>,
    source: MirroredApp["source"],
  ) => number;
  removeMirroredApp: (id: string) => void;
  openMirroredApp: (app: MirroredApp) => void;
  localMacApps: boolean;
  // Standalone bridge present (local server on Brian's own computer):
  // local apps actually launch there. False in the Muse space.
  canLaunchLocalApps: boolean;
  hostPlatform: string;
  launchingMirroredIds: Set<string>;
  runningMirroredIds: Set<string>;
  launchMirroredApp: (
    app: MirroredApp,
  ) => Promise<{ ok: boolean; error?: string }>;
  revealMirroredApp: (app: MirroredApp) => Promise<void>;
  // Standalone bridge: bring the real app to front / quit it, from
  // inside its Mac-and-chOS window.
  controlMirroredApp: (
    app: MirroredApp,
    action: "focus" | "quit",
  ) => Promise<{ ok: boolean; error?: string }>;
  // Standalone mode only: the local server on Brian's Mac can hand a
  // message to the real Messages app (AppleScript). False in the Muse
  // space, where Messages is local-only and nothing is sent to anyone.
  messagesBridge: boolean;
  sendIMessage: (
    to: string,
    text: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  // Standalone mode on Brian's Mac (local server detected). Enables the
  // Mail bridge and real FaceTime launching; false in the Muse space.
  standalone: boolean;
  mailBridge: boolean;
  // Standalone only: local server can control the real Spotify app
  // on this Mac (AppleScript). False in the Muse space.
  spotifyBridge: boolean;
  sendMail: (
    to: string,
    subject: string,
    body: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  openFile: (path: string) => void;
  writeFile: (path: string, content: string) => void;
  createDir: (path: string) => void;
  deletePath: (path: string) => void;
  movePath: (from: string, to: string) => void;
  trashPath: (path: string) => void;
  setSetting: (key: string, value: string) => void;
  addEvent: (title: string, date: string, time: string) => void;
  deleteEvent: (id: number) => void;
  uploadImage: (file: File) => void;
  // Re-reads the desktop state (files/settings/events) from the server.
  // Apps that save through an action directly (Voice Memos, Photo Booth,
  // QuickTime, Preview uploads) must call this or the new file never
  // appears in os.files and the save looks lost.
  refreshFiles: () => Promise<void>;
  notify: (title: string, body: string) => void;
  processes?: Array<{ app: AppId; name: string; windows: number }>;
  quitApp?: (app: AppId) => void;
}

export interface AppProps {
  os: OS;
  win: WinState;
  close: () => void;
}

// ---------- app command bus ----------
// Raven (Muse chat + Siri call) drives other apps for real — play a
// song in Spotify, fill a Mail compose, open a Messages thread, jump
// Clock to a tab — by writing one command into settings; the target
// app consumes it. Commands are only honored while fresh, so a stored
// command never replays on a later visit.
export interface AppCommand {
  id: string;
  ts: number;
  app: "spotify" | "mail" | "messages" | "clock" | "muse";
  action: string;
  query?: string;
  shuffle?: boolean;
  to?: string;
  subject?: string;
  body?: string;
  name?: string;
  draft?: string;
  tab?: string;
  messageId?: string;
}

export const COMMAND_KEY = "app.command.v1";

export function dispatchAppCommand(
  os: OS,
  cmd: Omit<AppCommand, "id" | "ts">,
): void {
  const full: AppCommand = {
    ...cmd,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
  };
  os.setSetting(COMMAND_KEY, JSON.stringify(full));
}

/** Runs `handler` once for each fresh command addressed to `app`. */
export function useAppCommand(
  os: OS,
  app: AppCommand["app"],
  handler: (cmd: AppCommand) => void,
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const consumedRef = useRef<string>("");
  const raw = os.settings[COMMAND_KEY];
  useEffect(() => {
    if (!raw) return;
    let cmd: AppCommand;
    try {
      cmd = JSON.parse(raw) as AppCommand;
    } catch {
      return;
    }
    if (cmd.app !== app || !cmd.id || consumedRef.current === cmd.id) return;
    if (Date.now() - cmd.ts > 20000) return; // stale: never replay
    consumedRef.current = cmd.id;
    handlerRef.current(cmd);
    // Clear so remounting the window doesn't run it again.
    os.setSetting(COMMAND_KEY, "");
    // os identity changes with every settings patch; raw is the trigger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, app]);
}

// ---------- Clock store ----------
// Alarms, timer, and stopwatch live in settings (not window state) so
// Raven can set them, they survive closing the Clock window, and the
// desktop watcher in App.tsx can ring them even with Clock closed.
export interface ClockAlarm {
  id: string;
  time: string; // "HH:MM" 24-hour
  label: string;
  enabled: boolean;
}

export interface ClockStore {
  alarms: ClockAlarm[];
  timer: { endsAt: number; totalSec: number; label: string } | null;
  stopwatch: { startedAt: number | null; elapsedMs: number; laps: number[] };
}

export const CLOCK_KEY = "app.clock.v1";

export const emptyClockStore = (): ClockStore => ({
  alarms: [],
  timer: null,
  stopwatch: { startedAt: null, elapsedMs: 0, laps: [] },
});

export function parseClockStore(raw: string | undefined): ClockStore {
  const base = emptyClockStore();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<ClockStore>;
    return {
      alarms: Array.isArray(parsed.alarms) ? parsed.alarms : [],
      timer:
        parsed.timer && typeof parsed.timer.endsAt === "number"
          ? parsed.timer
          : null,
      stopwatch: {
        startedAt:
          typeof parsed.stopwatch?.startedAt === "number"
            ? parsed.stopwatch.startedAt
            : null,
        elapsedMs:
          typeof parsed.stopwatch?.elapsedMs === "number"
            ? parsed.stopwatch.elapsedMs
            : 0,
        laps: Array.isArray(parsed.stopwatch?.laps)
          ? parsed.stopwatch.laps
          : [],
      },
    };
  } catch {
    return base;
  }
}

export function writeClockStore(os: OS, store: ClockStore): void {
  os.setSetting(CLOCK_KEY, JSON.stringify(store));
}

/** Timer/alarm chime. Browsers may refuse audio before a user gesture. */
export function playChime(): void {
  try {
    const ctx = new AudioContext();
    [0, 0.35, 0.7, 1.05].forEach((delay) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.16, ctx.currentTime + delay);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + delay);
      o.stop(ctx.currentTime + delay + 0.32);
    });
  } catch {
    /* audio unavailable */
  }
}

// ---------- path helpers ----------
export const parentOf = (p: string) => {
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
};
export const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1) || "/";
export const joinPath = (dir: string, name: string) =>
  dir === "/" ? `/${name}` : `${dir}/${name}`;
export const childrenOf = (files: VFile[], dir: string) =>
  files
    .filter((f) => f.path !== dir && parentOf(f.path) === dir)
    .sort((a, b) =>
      a.kind === b.kind
        ? a.name.localeCompare(b.name)
        : a.kind === "dir"
          ? -1
          : 1,
    );
export const fileAt = (files: VFile[], path: string) =>
  files.find((f) => f.path === path);

export function uniquePath(files: VFile[], dir: string, base: string): string {
  let candidate = joinPath(dir, base);
  if (!fileAt(files, candidate)) return candidate;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : "";
  for (let i = 2; i < 200; i++) {
    candidate = joinPath(dir, `${stem} ${i}${ext}`);
    if (!fileAt(files, candidate)) return candidate;
  }
  return joinPath(dir, `${stem} ${Date.now()}${ext}`);
}

export const fmtSize = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1024 * 1024
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 / 1024).toFixed(1)} MB`;

export const prettyPath = (p: string, home: string = HOME) =>
  p === home ? "~" : p.startsWith(home + "/") ? "~" + p.slice(home.length) : p;

// ---------- wallpapers ----------
export interface Wallpaper {
  id: string;
  name: string;
  css: string;
}

export const WALLPAPERS: Wallpaper[] = [
  {
    id: "golden-gate",
    name: "Golden Gate",
    css: `url(${goldenGateArt}) center/cover no-repeat`,
  },
  {
    id: "forest",
    name: "Forest Night",
    css: "radial-gradient(120% 90% at 15% 0%, #2e6b57 0%, transparent 55%), radial-gradient(110% 100% at 90% 110%, #1d4e6b 0%, transparent 60%), radial-gradient(70% 60% at 75% 15%, #3f7d5a55 0%, transparent 60%), linear-gradient(160deg, #0d2f2a 0%, #0b2436 55%, #081826 100%)",
  },
  {
    id: "sequoia",
    name: "Sequoia",
    css: "radial-gradient(90% 80% at 80% 0%, #7a4a2b 0%, transparent 55%), radial-gradient(100% 90% at 10% 100%, #274b3a 0%, transparent 60%), linear-gradient(155deg, #3a2c22 0%, #1e3329 60%, #12241c 100%)",
  },
  {
    id: "sonoma",
    name: "Sonoma",
    css: "radial-gradient(100% 90% at 20% 10%, #31598c 0%, transparent 55%), radial-gradient(90% 80% at 85% 90%, #5b3a6e 0%, transparent 55%), linear-gradient(160deg, #16283f 0%, #1d2f4a 50%, #101a2c 100%)",
  },
  {
    id: "dune",
    name: "Dune",
    css: "radial-gradient(110% 80% at 85% 0%, #a67c52 0%, transparent 55%), radial-gradient(90% 90% at 5% 100%, #6b4f35 0%, transparent 60%), linear-gradient(165deg, #4a3826 0%, #33271b 60%, #211910 100%)",
  },
  {
    id: "slate",
    name: "Slate",
    css: "radial-gradient(90% 70% at 50% 0%, #4a5568 0%, transparent 60%), linear-gradient(170deg, #2b3138 0%, #1a1e24 55%, #101216 100%)",
  },
  {
    id: "aurora",
    name: "Aurora",
    css: "radial-gradient(80% 55% at 25% 0%, #2f8f6e88 0%, transparent 60%), radial-gradient(70% 50% at 70% 5%, #3a6ea588 0%, transparent 60%), radial-gradient(60% 45% at 50% 20%, #6e5a9e66 0%, transparent 65%), linear-gradient(180deg, #0a1622 0%, #0d1f2d 55%, #08121c 100%)",
  },
  {
    id: "meadow",
    name: "Meadow",
    css: "radial-gradient(100% 80% at 15% 0%, #8fb573 0%, transparent 55%), radial-gradient(90% 90% at 90% 100%, #4a7d5a 0%, transparent 60%), linear-gradient(160deg, #5a7d4f 0%, #3c5c40 55%, #27402e 100%)",
  },
  {
    id: "graphite",
    name: "Graphite",
    css: "radial-gradient(80% 60% at 50% 110%, #3a3f47 0%, transparent 65%), linear-gradient(180deg, #26282c 0%, #17181b 100%)",
  },
];

export const wallpaperCss = (id: string) =>
  (WALLPAPERS.find((w) => w.id === id) ?? WALLPAPERS[0]!).css;

export const ACCENTS = [
  "#b5654a",
  "#0a84ff",
  "#30b0c7",
  "#34c759",
  "#a2845e",
  "#5a7d6a",
  "#ff9f0a",
  "#ff453a",
  "#bf5af2",
  "#8e8e93",
];

// ---------- app icons ----------
// Hand-drawn approximations of the macOS icon set: squircle tile, soft
// top gloss, hairline edge, and a detailed glyph per app.

function Squircle({
  bg,
  children,
  size,
}: {
  bg: string;
  children: ReactNode;
  size: number;
}) {
  return (
    <div
      className="relative shrink-0 overflow-hidden"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.225,
        background: bg,
        boxShadow:
          "0 3px 10px rgba(0,0,0,0.32), inset 0 1px 0 rgba(255,255,255,0.4), inset 0 -1px 2px rgba(0,0,0,0.14), inset 0 0 0 0.5px rgba(0,0,0,0.12)",
      }}
    >
      {children}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.03) 42%, rgba(255,255,255,0) 60%)",
        }}
      />
    </div>
  );
}

const svgFill = "absolute inset-0 h-full w-full";

// The Siri orb: a glowing swirling sphere with real depth — dark
// violet core, saturated color currents sweeping around the rim,
// a bright heart, top gloss, and a soft colored halo. One component
// everywhere Siri/Muse appears (Dock, Launchpad, menu bar, call
// screen) so it stays crisp and identical at every size. The swirl
// slowly rotates at larger sizes; tiny menu-bar size stays still.
export function SiriOrb({
  size = 44,
  pulse = false,
}: {
  size?: number;
  pulse?: boolean;
}) {
  const big = size >= 40;
  return (
    <span
      aria-hidden
      className={`relative block shrink-0 rounded-full ${pulse ? "mac-siri-breathe" : ""}`}
      style={{
        width: size,
        height: size,
        background:
          "radial-gradient(circle at 34% 26%, #4a3a8f 0%, #241457 52%, #0d0626 100%)",
        boxShadow: [
          `0 ${Math.max(2, size * 0.14)}px ${Math.max(6, size * 0.42)}px rgba(10,4,40,0.55)`,
          `0 0 ${Math.max(4, size * 0.38)}px rgba(124,92,255,0.5)`,
          `0 0 ${Math.max(2, size * 0.16)}px rgba(255,100,170,0.35)`,
          "inset 0 1px 2px rgba(255,255,255,0.65)",
          "inset 0 -3px 8px rgba(0,0,24,0.55)",
          "inset 0 0 0 0.5px rgba(255,255,255,0.4)",
        ].join(", "),
      }}
    >
      <span className="absolute inset-0 overflow-hidden rounded-full">
        {/* Color currents sweeping around the sphere */}
        <span
          className={`absolute -inset-[18%] rounded-full ${big ? "mac-siri-swirl" : ""}`}
          style={{
            background:
              "conic-gradient(from 205deg, #ff5e8a 0deg, #ff6482 38deg, #bf5af2 92deg, #5e5ce6 142deg, #0a84ff 188deg, #64d2ff 232deg, #30d158 278deg, #ffd60a 322deg, #ff9f0a 348deg, #ff5e8a 360deg)",
            filter: `blur(${Math.max(1.5, size * 0.09)}px) saturate(1.25)`,
            opacity: 0.96,
            WebkitMaskImage:
              "radial-gradient(circle at 50% 50%, transparent 26%, rgba(0,0,0,0.55) 52%, black 78%)",
            maskImage:
              "radial-gradient(circle at 50% 50%, transparent 26%, rgba(0,0,0,0.55) 52%, black 78%)",
          }}
        />
        {/* Bright heart */}
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 46% 42%, rgba(255,255,255,0.98) 0%, rgba(190,220,255,0.75) 20%, rgba(140,120,255,0.28) 42%, transparent 64%)",
            mixBlendMode: "screen",
          }}
        />
        {/* Warm/cool counter-lights for depth */}
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 78% 82%, rgba(48,209,88,0.5) 0%, transparent 46%), radial-gradient(circle at 16% 78%, rgba(255,94,138,0.55) 0%, transparent 48%), radial-gradient(circle at 84% 18%, rgba(100,210,255,0.55) 0%, transparent 44%)",
            mixBlendMode: "screen",
          }}
        />
        {/* Spherical shading: darkens the rim, keeps the core lit */}
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 38% 30%, transparent 42%, rgba(4,0,28,0.34) 82%, rgba(2,0,18,0.62) 100%)",
          }}
        />
        {/* Top gloss */}
        <span
          className="absolute rounded-full"
          style={{
            left: "16%",
            top: "6%",
            width: "52%",
            height: "30%",
            background:
              "radial-gradient(ellipse at 50% 50%, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0) 70%)",
            transform: "rotate(-18deg)",
          }}
        />
      </span>
    </span>
  );
}

export function AppIcon({ app, size = 48 }: { app: AppId; size?: number }) {
  switch (app) {
    case "finder":
      return (
        <Squircle
          size={size}
          bg="linear-gradient(90deg,#63c7f7 0%,#35a7ef 49.5%,#1a63d8 50.5%,#1453c4 100%)"
        >
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path d="M50 4 V96" stroke="#0a2f6e" strokeWidth="2.4" opacity="0.45" />
            <path
              d="M50 4 C40 22 40 38 50 50 C60 38 60 22 50 4"
              fill="#ffffff"
              opacity="0.1"
            />
            <ellipse cx="33" cy="36" rx="4.2" ry="9.5" fill="#0a2a52" />
            <ellipse cx="67" cy="36" rx="4.2" ry="9.5" fill="#0a2a52" />
            <path
              d="M50 42 L44.5 59 Q50 62.5 55.5 59"
              stroke="#0a2a52"
              strokeWidth="3.6"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M26 68 Q50 88 74 68"
              stroke="#0a2a52"
              strokeWidth="4.6"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
        </Squircle>
      );
    case "launchpad":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#5a5a60,#2c2c30 70%)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            {[
              ["#ff5f57", "#ff9f0a", "#ffd60a"],
              ["#30d158", "#64d2ff", "#0a84ff"],
              ["#bf5af2", "#ff6482", "#ac8e68"],
            ].map((row, r) =>
              row.map((c, col) => (
                <rect
                  key={c}
                  x={17 + col * 25}
                  y={17 + r * 25}
                  width="17"
                  height="17"
                  rx="4.5"
                  fill={c}
                />
              )),
            )}
          </svg>
        </Squircle>
      );
    case "safari":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#e3e3e9)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <defs>
              <radialGradient id="saf-blue" cx="38%" cy="32%" r="80%">
                <stop offset="0%" stopColor="#4db2ff" />
                <stop offset="55%" stopColor="#147ce5" />
                <stop offset="100%" stopColor="#0a4fc0" />
              </radialGradient>
            </defs>
            <circle cx="50" cy="50" r="39" fill="url(#saf-blue)" />
            <circle cx="50" cy="50" r="39" fill="none" stroke="rgba(0,0,0,0.14)" strokeWidth="1" />
            {Array.from({ length: 12 }).map((_, i) => {
              const a = (i * Math.PI) / 6;
              const long = i % 3 === 0;
              return (
                <line
                  key={i}
                  x1={50 + (long ? 30 : 32.5) * Math.cos(a)}
                  y1={50 + (long ? 30 : 32.5) * Math.sin(a)}
                  x2={50 + 35.5 * Math.cos(a)}
                  y2={50 + 35.5 * Math.sin(a)}
                  stroke="#fff"
                  strokeWidth={long ? 2.4 : 1.7}
                  strokeLinecap="round"
                  opacity="0.92"
                />
              );
            })}
            <polygon points="50,50 68,32 57,57" fill="#ff453a" />
            <polygon points="50,50 32,68 43,43" fill="#f5f5f7" />
            <circle cx="50" cy="50" r="2.6" fill="#d8d8de" stroke="rgba(0,0,0,0.18)" strokeWidth="0.7" />
          </svg>
        </Squircle>
      );
    case "notes":
      return (
        <Squircle size={size} bg="linear-gradient(180deg,#f9d976 0%,#f5c542 30%,#fdfdf9 30.5%,#f4f4ee 100%)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <rect x="0" y="29" width="100" height="1.6" fill="rgba(0,0,0,0.1)" />
            {[48, 62, 76].map((y, i) => (
              <rect
                key={y}
                x="20"
                y={y}
                width={i === 2 ? 38 : 60}
                height="4.6"
                rx="2.3"
                fill="#c9c9cf"
              />
            ))}
          </svg>
        </Squircle>
      );
    case "calendar": {
      const now = new Date();
      const wd = now
        .toLocaleDateString("en-US", { weekday: "short" })
        .toUpperCase();
      return (
        <Squircle size={size} bg="linear-gradient(180deg,#ffffff,#ececf1)">
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              className="font-semibold uppercase leading-none tracking-wide text-[#ff3b30]"
              style={{ fontSize: size * 0.19 }}
            >
              {wd}
            </span>
            <span
              className="font-light leading-none text-[#1c1c1e]"
              style={{ fontSize: size * 0.5, letterSpacing: "-0.03em" }}
            >
              {now.getDate()}
            </span>
          </div>
        </Squircle>
      );
    }
    case "photos":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#efeff3)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            {[
              "#ff9500", "#ffcc00", "#34c759", "#00c7be",
              "#007aff", "#af52de", "#ff2d55", "#ff6482",
            ].map((c, i) => (
              <ellipse
                key={c}
                cx="50"
                cy="29"
                rx="8.6"
                ry="20"
                fill={c}
                opacity="0.72"
                transform={`rotate(${i * 45} 50 50)`}
              />
            ))}
          </svg>
        </Squircle>
      );
    case "spotify":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#232323,#000000)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <circle cx="50" cy="50" r="35" fill="#1ed760" />
            <path d="M32 39.5 Q50 31.5 68 39.5" stroke="#000" strokeWidth="6.4" fill="none" strokeLinecap="round" />
            <path d="M35.5 52 Q50 45 64.5 52" stroke="#000" strokeWidth="5.8" fill="none" strokeLinecap="round" />
            <path d="M38.5 63.5 Q50 57.5 61.5 63.5" stroke="#000" strokeWidth="5.2" fill="none" strokeLinecap="round" />
          </svg>
        </Squircle>
      );
    case "terminal":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#3a3a3e,#131315 72%)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <rect x="13" y="15" width="74" height="70" rx="7" fill="#000" opacity="0.55" />
            <rect x="13" y="15" width="74" height="70" rx="7" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.4" />
            <path
              d="M26 36 L40 47 L26 58"
              stroke="#f5f5f7"
              strokeWidth="6"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect x="47" y="55" width="24" height="6.4" rx="1.6" fill="#f5f5f7" />
          </svg>
        </Squircle>
      );
    case "textedit":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#e6e6ec)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path
              d="M30 14 h28 l14 14 v58 a4 4 0 0 1 -4 4 H30 a4 4 0 0 1 -4 -4 V18 a4 4 0 0 1 4 -4 Z"
              fill="#fff"
              stroke="rgba(0,0,0,0.14)"
              strokeWidth="1.4"
            />
            <path d="M58 14 v14 h14" fill="#e9e9ee" stroke="rgba(0,0,0,0.1)" strokeWidth="1.2" />
            {[40, 50, 60, 70].map((y, i) => (
              <rect key={y} x="34" y={y} width={i === 3 ? 20 : 32} height="3.6" rx="1.8" fill="#b9b9c2" />
            ))}
            <path
              d="M62 84 L84 62 l6 6 L68 90 l-8.5 2.5 Z"
              fill="#f5c542"
              stroke="rgba(0,0,0,0.18)"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <path d="M84 62 l6 6 -3.4 3.4 -6 -6 Z" fill="#48484a" />
          </svg>
        </Squircle>
      );
    case "calculator":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#434347,#1c1c1e 75%)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <rect x="17" y="14" width="66" height="17" rx="4" fill="#d8d8de" opacity="0.92" />
            {[0, 1, 2].map((r) =>
              [0, 1, 2, 3].map((c) => (
                <rect
                  key={`${r}-${c}`}
                  x={17 + c * 17.5}
                  y={38 + r * 16}
                  width="14"
                  height="12.5"
                  rx="3.2"
                  fill={c === 3 ? "#ff9f0a" : "#636368"}
                />
              )),
            )}
          </svg>
        </Squircle>
      );
    case "clock": {
      const now = new Date();
      const min = now.getMinutes() + now.getSeconds() / 60;
      const hour = (now.getHours() % 12) + min / 60;
      const hand = (angle: number, len: number) => {
        const a = ((angle - 90) * Math.PI) / 180;
        return { x: 50 + len * Math.cos(a), y: 50 + len * Math.sin(a) };
      };
      const hEnd = hand(hour * 30, 19);
      const mEnd = hand(min * 6, 28);
      const sEnd = hand(now.getSeconds() * 6, 31);
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#3a3a3e,#131315 72%)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <circle cx="50" cy="50" r="38" fill="#f5f5f7" />
            {Array.from({ length: 12 }).map((_, i) => {
              const a = (i * Math.PI) / 6;
              return (
                <line
                  key={i}
                  x1={50 + 31.5 * Math.cos(a)}
                  y1={50 + 31.5 * Math.sin(a)}
                  x2={50 + 35 * Math.cos(a)}
                  y2={50 + 35 * Math.sin(a)}
                  stroke="#1c1c1e"
                  strokeWidth={i % 3 === 0 ? 2.6 : 1.6}
                  strokeLinecap="round"
                />
              );
            })}
            <line x1="50" y1="50" x2={hEnd.x} y2={hEnd.y} stroke="#1c1c1e" strokeWidth="5.4" strokeLinecap="round" />
            <line x1="50" y1="50" x2={mEnd.x} y2={mEnd.y} stroke="#1c1c1e" strokeWidth="4" strokeLinecap="round" />
            <line x1="50" y1="57" x2={sEnd.x} y2={sEnd.y} stroke="#ff9500" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="50" cy="50" r="3.6" fill="#1c1c1e" />
            <circle cx="50" cy="50" r="1.5" fill="#ff9500" />
          </svg>
        </Squircle>
      );
    }
    case "settings":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#a7a7ae,#636369 78%)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <defs>
              <linearGradient id="gear-metal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f2f2f5" />
                <stop offset="55%" stopColor="#c9c9d1" />
                <stop offset="100%" stopColor="#8e8e97" />
              </linearGradient>
            </defs>
            {/* big gear */}
            <g fill="url(#gear-metal)" stroke="rgba(0,0,0,0.28)" strokeWidth="1">
              {Array.from({ length: 8 }).map((_, i) => (
                <rect
                  key={i}
                  x="43.5"
                  y="13"
                  width="13"
                  height="17"
                  rx="3.5"
                  transform={`rotate(${i * 45} 50 50)`}
                />
              ))}
              <circle cx="50" cy="50" r="27" />
            </g>
            <circle cx="50" cy="50" r="13.5" fill="#55555c" stroke="rgba(0,0,0,0.35)" strokeWidth="1" />
            <circle cx="50" cy="50" r="13.5" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.6" strokeDasharray="42 43" strokeDashoffset="-8" />
          </svg>
        </Squircle>
      );
    case "trash":
      return (
        <div
          className="relative shrink-0"
          style={{ width: size, height: size }}
          aria-hidden
        >
          <svg viewBox="0 0 100 100" className={svgFill}>
            <defs>
              <linearGradient id="trash-body" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="rgba(235,238,242,0.92)" />
                <stop offset="28%" stopColor="rgba(196,202,210,0.78)" />
                <stop offset="62%" stopColor="rgba(168,175,186,0.72)" />
                <stop offset="100%" stopColor="rgba(222,227,233,0.88)" />
              </linearGradient>
            </defs>
            {/* crumpled paper peeking out */}
            <path
              d="M36 26 l6 -9 8 5 7 -7 6 9 -4 6 H40 Z"
              fill="#f4f4f6"
              stroke="rgba(0,0,0,0.16)"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* rim */}
            <ellipse cx="50" cy="30" rx="27" ry="5.5" fill="#cfd5dc" stroke="rgba(0,0,0,0.2)" strokeWidth="1.2" />
            <ellipse cx="50" cy="30" rx="21" ry="3.6" fill="#8f979f" />
            {/* tapered translucent body */}
            <path
              d="M23.5 31 L29 86 a5 5 0 0 0 5 4.6 h32 a5 5 0 0 0 5 -4.6 L76.5 31 Q50 38 23.5 31 Z"
              fill="url(#trash-body)"
              stroke="rgba(0,0,0,0.22)"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            {[38, 46, 54, 62].map((x) => (
              <line
                key={x}
                x1={x}
                y1="40"
                x2={x + (x - 50) * -0.12}
                y2="84"
                stroke="rgba(90,98,108,0.5)"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            ))}
            <path d="M28 38 L32.5 84" stroke="rgba(255,255,255,0.75)" strokeWidth="3.4" strokeLinecap="round" />
          </svg>
        </div>
      );
    case "muse":
      // Siri-style orb: Muse wears the colorful swirling sphere,
      // labeled Muse everywhere it appears.
      return (
        <Squircle
          size={size}
          bg="linear-gradient(165deg,#2c2c30 0%,#101012 70%,#000000 130%)"
        >
          <span className="flex h-full w-full items-center justify-center">
            <SiriOrb size={Math.round(size * 0.74)} />
          </span>
        </Squircle>
      );
    case "messages":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#67e06b,#12b76a 55%,#0a9d58)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path
              d="M50 16c18 0 32 12.5 32 28S68 72 50 72c-3.6 0-7-.5-10.2-1.5L24 80l4.6-12.4C21.9 62.4 18 53.8 18 44c0-15.5 14-28 32-28Z"
              fill="#fff"
            />
          </svg>
        </Squircle>
      );
    case "mail":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#e8e8ee)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <defs>
              <linearGradient id="mail-env" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#5ac8fa" />
                <stop offset="100%" stopColor="#147ce5" />
              </linearGradient>
            </defs>
            <rect x="12" y="26" width="76" height="48" rx="6" fill="url(#mail-env)" />
            <path d="M14 30 L50 56 L86 30 L86 74 L14 74 Z" fill="#ffffff" opacity="0.92" />
            <path d="M12 28 L50 55 L88 28" fill="none" stroke="#0a5fc0" strokeWidth="3" strokeLinejoin="round" />
          </svg>
        </Squircle>
      );
    case "maps":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#b8e6c3,#7ed491)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path d="M0 62 C26 52 34 74 56 64 C74 56 84 66 100 58 L100 100 L0 100 Z" fill="#a8d8f0" />
            <path d="M-4 30 C22 40 40 18 66 30 C82 37 92 30 104 34" fill="none" stroke="#ffffff" strokeWidth="9" />
            <path d="M-4 30 C22 40 40 18 66 30 C82 37 92 30 104 34" fill="none" stroke="#ffd60a" strokeWidth="2.4" strokeDasharray="7 6" />
            <path d="M30 -4 C36 26 26 48 38 78" fill="none" stroke="#ffffff" strokeWidth="7" />
            <path d="M68 12 a13 13 0 1 1 -13 13 A13 13 0 0 1 68 12Z" fill="#ff453a" transform="translate(-5 6)" />
            <path d="M63 38 L55 56 L71 38 Z" fill="#ff453a" />
            <circle cx="63" cy="25" r="5.5" fill="#fff" />
          </svg>
        </Squircle>
      );
    case "facetime":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#67e06b,#0a9d58)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <rect x="14" y="30" width="46" height="40" rx="9" fill="#fff" />
            <path d="M62 44 L86 30 v40 L62 56 Z" fill="#fff" />
          </svg>
        </Squircle>
      );
    case "contacts":
      return (
        <Squircle size={size} bg="linear-gradient(90deg,#8a6d4f 0 16%,#f2ede4 16% 100%)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            {[26, 46, 66].map((y, i) => (
              <rect key={y} x="84" y={y} width="13" height="13" rx="3" fill={["#ff9f0a", "#34c759", "#0a84ff"][i]} />
            ))}
            <circle cx="54" cy="38" r="13" fill="#a89a86" />
            <path d="M30 82c3-14 12-20 24-20s21 6 24 20Z" fill="#a89a86" />
          </svg>
        </Squircle>
      );
    case "reminders":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#ececf1)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            {[
              ["#ff9f0a", 26],
              ["#0a84ff", 50],
              ["#34c759", 74],
            ].map(([c, y]) => (
              <g key={y as number}>
                <circle cx="26" cy={y as number} r="8" fill={c as string} />
                <rect x="42" y={(y as number) - 4} width="38" height="8" rx="4" fill="#c9c9cf" />
              </g>
            ))}
          </svg>
        </Squircle>
      );
    case "podcasts":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#d56dfb,#7d2ae8)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <circle cx="50" cy="34" r="9" fill="#fff" />
            <path d="M50 48c-4 10-6 20-6 34h12c0-14-2-24-6-34Z" fill="#fff" />
            <path d="M30 24a28 28 0 0 0 0 30M70 24a28 28 0 0 1 0 30" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity="0.85" />
            <path d="M20 14a42 42 0 0 0 0 50M80 14a42 42 0 0 1 0 50" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity="0.55" />
          </svg>
        </Squircle>
      );
    case "tv":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#2c2c2e,#000)">
          <div className="absolute inset-0 flex items-center justify-center text-white">
            <AppleLogo size={size * 0.52} />
          </div>
        </Squircle>
      );
    case "news":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ff6482,#e0234e)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path d="M28 20h40a4 4 0 0 1 4 4v48a8 8 0 0 1-8 8H32a8 8 0 0 1-8-8V24a4 4 0 0 1 4-4Z" fill="#fff" transform="translate(2 0)" />
            <rect x="34" y="30" width="28" height="6" rx="3" fill="#e0234e" />
            {[44, 54, 64].map((y) => (
              <rect key={y} x="34" y={y} width="28" height="4.4" rx="2.2" fill="#c9c9cf" />
            ))}
          </svg>
        </Squircle>
      );
    case "appstore":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#19c2fb,#147ce5 60%,#0a4fc0)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <g stroke="#fff" strokeWidth="7" strokeLinecap="round">
              <line x1="32" y1="72" x2="50" y2="30" />
              <line x1="68" y1="72" x2="50" y2="30" />
              <line x1="28" y1="58" x2="72" y2="58" />
            </g>
          </svg>
        </Squircle>
      );
    case "weather":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#3a7bd5,#1c4e9e)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <circle cx="36" cy="34" r="15" fill="#ffd60a" />
            <path
              d="M34 76a14 14 0 0 1 2-27.8A19 19 0 0 1 72 42a15 15 0 0 1 4 29.6c-2 2.8-5.4 4.4-9 4.4Z"
              fill="#fff"
            />
          </svg>
        </Squircle>
      );
    case "stocks":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#2c2c2e,#000)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <polyline
              points="14,68 34,50 46,60 66,34 84,40"
              fill="none"
              stroke="#64d2ff"
              strokeWidth="6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="84" cy="40" r="5" fill="#64d2ff" />
          </svg>
        </Squircle>
      );
    case "books":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffb340,#f56300)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path
              d="M50 30c-7-6-16-8-28-8v52c12 0 21 2 28 8 7-6 16-8 28-8V22c-12 0-21 2-28 8Z"
              fill="#fff"
            />
            <path d="M50 30v52" stroke="#f56300" strokeWidth="3" />
          </svg>
        </Squircle>
      );
    case "findmy":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#e6f4ea)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <circle cx="50" cy="50" r="36" fill="none" stroke="#b9e4c6" strokeWidth="7" />
            <circle cx="50" cy="50" r="23" fill="none" stroke="#7ed491" strokeWidth="7" />
            <path d="M50 50 L76 24 A36 36 0 0 1 86 50 Z" fill="#34c759" opacity="0.5" />
            <circle cx="50" cy="50" r="9" fill="#34c759" stroke="#fff" strokeWidth="3" />
          </svg>
        </Squircle>
      );
    case "photobooth":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#8e2434,#5c1220)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            {[18, 34, 50, 66, 82].map((x) => (
              <path key={x} d={`M${x} 0 q6 50 0 100`} stroke="rgba(0,0,0,0.3)" strokeWidth="7" fill="none" />
            ))}
            <rect x="30" y="34" width="40" height="34" rx="7" fill="#f2f2f5" />
            <circle cx="50" cy="51" r="10" fill="#2c2c2e" />
            <circle cx="50" cy="51" r="5" fill="#64d2ff" />
            <rect x="42" y="26" width="16" height="9" rx="3" fill="#f2f2f5" />
          </svg>
        </Squircle>
      );
    case "preview":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#e9e9ee)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <rect x="16" y="18" width="56" height="44" rx="5" fill="#a8d8f0" />
            <circle cx="30" cy="30" r="6" fill="#ffd60a" />
            <path d="M16 58 L36 38 L48 50 L58 42 L72 58 Z" fill="#34c759" />
            <circle cx="62" cy="62" r="19" fill="rgba(255,255,255,0.28)" stroke="#48484a" strokeWidth="6" />
            <line x1="76" y1="76" x2="88" y2="88" stroke="#48484a" strokeWidth="8" strokeLinecap="round" />
          </svg>
        </Squircle>
      );
    case "quicktime":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#dfe9f5)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <defs>
              <linearGradient id="qt-q" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#5ac8fa" />
                <stop offset="100%" stopColor="#147ce5" />
              </linearGradient>
            </defs>
            <circle cx="48" cy="48" r="30" fill="none" stroke="url(#qt-q)" strokeWidth="11" />
            <line x1="62" y1="64" x2="82" y2="84" stroke="url(#qt-q)" strokeWidth="11" strokeLinecap="round" />
          </svg>
        </Squircle>
      );
    case "voicememos":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#ececf1)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            {[22, 34, 46, 58, 70, 82].map((x, i) => {
              const h = [22, 44, 64, 38, 56, 26][i] ?? 30;
              return (
                <rect key={x} x={x - 3.4} y={50 - h / 2} width="6.8" height={h} rx="3.4" fill="#ff3b30" />
              );
            })}
          </svg>
        </Squircle>
      );
    case "freeform":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#ffffff,#f0eef8)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path d="M22 68 C34 34 52 78 66 40" fill="none" stroke="#bf5af2" strokeWidth="7" strokeLinecap="round" />
            <circle cx="70" cy="66" r="13" fill="none" stroke="#ff9f0a" strokeWidth="6" />
            <path d="M26 28 l10 10 M36 28 L26 38" stroke="#0a84ff" strokeWidth="6" strokeLinecap="round" />
          </svg>
        </Squircle>
      );
    case "chess":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#f5f0e6,#ddd3bd)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path
              d="M34 84v-8c0-14 4-22 10-30-6 1-11-1-13-6l14-16c2-3 7-3 9 0l3 6c8 3 12 10 12 19v27h6v8Z"
              fill="#2c2c2e"
            />
            <circle cx="47" cy="32" r="3" fill="#f5f0e6" />
            <path d="M30 84h44" stroke="#2c2c2e" strokeWidth="5" strokeLinecap="round" />
          </svg>
        </Squircle>
      );
    case "activitymonitor":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#2c2c2e,#101012)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <rect x="14" y="16" width="72" height="68" rx="9" fill="none" stroke="#48484a" strokeWidth="3" />
            <polyline
              points="18,58 34,58 42,34 52,72 60,50 82,50"
              fill="none"
              stroke="#30d158"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Squircle>
      );
    case "diskutility":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#a7a7ae,#636369)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <rect x="14" y="30" width="72" height="42" rx="9" fill="#e8e8ec" />
            <rect x="14" y="30" width="72" height="17" rx="9" fill="#f7f7fa" />
            <circle cx="50" cy="51" r="13" fill="#b9b9c2" />
            <circle cx="50" cy="51" r="4.5" fill="#636369" />
            <circle cx="78" cy="64" r="3" fill="#30d158" />
          </svg>
        </Squircle>
      );
    case "timemachine":
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#0e5a4a,#083f34)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <path
              d="M78 38a30 30 0 1 0 4 18"
              fill="none"
              stroke="#e8f6f0"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path d="M84 22v18H66Z" fill="#e8f6f0" />
            <path d="M50 34v17l12 8" fill="none" stroke="#e8f6f0" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Squircle>
      );
    default:
      return (
        <Squircle size={size} bg="linear-gradient(165deg,#636368,#2c2c2e)">
          <svg viewBox="0 0 100 100" className={svgFill} aria-hidden>
            <circle cx="50" cy="50" r="24" fill="none" stroke="#f5f5f7" strokeWidth="6" />
          </svg>
        </Squircle>
      );
  }
}

export function FileGlyph({ file, size = 44 }: { file: VFile; size?: number }) {
  if (file.kind === "image" && file.imageUrl) {
    return (
      <img
        src={file.imageUrl}
        alt={file.name}
        className="rounded-[5px] object-cover shadow-[0_2px_8px_rgba(0,0,0,0.3)] ring-1 ring-black/15"
        style={{ width: size, height: size }}
      />
    );
  }
  if (file.kind === "dir") {
    return (
      <svg
        viewBox="0 0 100 82"
        style={{ width: size, height: size * 0.82 }}
        className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.28)]"
        aria-hidden
      >
        <defs>
          <linearGradient id="folder-back" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6db9f2" />
            <stop offset="100%" stopColor="#3f97e0" />
          </linearGradient>
          <linearGradient id="folder-front" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8fcdf7" />
            <stop offset="100%" stopColor="#55a9ec" />
          </linearGradient>
        </defs>
        <path
          d="M4 16 a7 7 0 0 1 7 -7 h24 l9 11 h45 a7 7 0 0 1 7 7 v9 H4 Z"
          fill="url(#folder-back)"
        />
        <path
          d="M4 30 a4 4 0 0 1 4 -4 h84 a4 4 0 0 1 4 4 v39 a7 7 0 0 1 -7 7 H11 a7 7 0 0 1 -7 -7 Z"
          fill="url(#folder-front)"
        />
        <path d="M4 30 a4 4 0 0 1 4 -4 h84 a4 4 0 0 1 4 4 v3 H4 Z" fill="rgba(255,255,255,0.35)" />
      </svg>
    );
  }
  const ext = file.name.includes(".")
    ? file.name.slice(file.name.lastIndexOf(".") + 1).toUpperCase()
    : "";
  return (
    <div
      className="relative flex flex-col items-center justify-center overflow-hidden rounded-[4px] bg-white shadow-[0_2px_7px_rgba(0,0,0,0.26)] ring-1 ring-black/10"
      style={{ width: size * 0.78, height: size }}
      aria-hidden
    >
      <span
        className="absolute right-0 top-0 bg-[#e4e4e9]"
        style={{
          width: size * 0.2,
          height: size * 0.2,
          clipPath: "polygon(0 0, 100% 100%, 0 100%)",
        }}
      />
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="mb-[3px] block h-[2.5px] rounded bg-[#c9c9cf]"
          style={{ width: size * (i === 2 ? 0.34 : 0.52) }}
        />
      ))}
      {ext && size >= 36 && (
        <span
          className="mt-1 font-semibold uppercase tracking-wide text-[#8e8e93]"
          style={{ fontSize: Math.max(7, size * 0.17) }}
        >
          {ext.slice(0, 4)}
        </span>
      )}
    </div>
  );
}

export { CalendarDays, Clock3, NotebookPen };

export function AppleLogo({
  size = 18,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 384 512"
      fill="currentColor"
      className={className}
      aria-hidden
    >
      <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
    </svg>
  );
}

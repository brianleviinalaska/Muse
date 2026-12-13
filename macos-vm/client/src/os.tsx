// Shared OS layer: types, app registry, wallpapers, helpers, and app icons.

import type { ReactNode } from "react";
import {
Apple,
Calculator,
CalendarDays,
Clock3,
FileText,
NotebookPen,
Rocket,
Settings,
SquareTerminal,
Trash2,
} from "lucide-react";

// Golden Gate wallpaper: the per-app ZIP includes the real photo. This
// GitHub copy is text-only, so it uses a muted gradient stand-in.
const goldenGateArt =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7d8b84"/><stop offset="0.55" stop-color="#c9b18c"/><stop offset="1" stop-color="#44584c"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#s)"/><rect y="640" width="1600" height="360" fill="#3f545c"/><path d="M0 620 Q400 520 800 600 T1600 580" fill="none" stroke="#b5654a" stroke-width="26"/><rect x="380" y="360" width="34" height="330" fill="#b5654a"/><rect x="1180" y="360" width="34" height="330" fill="#b5654a"/><rect x="340" y="430" width="114" height="20" fill="#b5654a"/><rect x="1140" y="430" width="114" height="20" fill="#b5654a"/></svg>`,
  );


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
  | "notes"
  | "calendar"
  | "photos"
  | "spotify"
  | "terminal"
  | "textedit"
  | "calculator"
  | "clock"
  | "settings"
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
  { id: "notes", name: "Notes", w: 780, h: 520 },
  { id: "calendar", name: "Calendar", w: 860, h: 560 },
  { id: "photos", name: "Photos", w: 860, h: 560 },
  { id: "spotify", name: "Spotify", w: 880, h: 580 },
  { id: "terminal", name: "Terminal", w: 720, h: 460 },
  { id: "textedit", name: "TextEdit", w: 680, h: 520 },
  { id: "calculator", name: "Calculator", w: 300, h: 460 },
  { id: "clock", name: "Clock", w: 640, h: 480 },
  { id: "settings", name: "System Settings", w: 820, h: 560 },
  { id: "trash", name: "Trash", w: 760, h: 500 },
];

export const appMeta = (id: AppId): AppMeta =>
  APPS.find((a) => a.id === id) ?? APPS[0]!;

export const DOCK_APPS: AppId[] = [
  "finder",
  "launchpad",
  "safari",
  "notes",
  "calendar",
  "photos",
  "spotify",
  "terminal",
  "textedit",
  "calculator",
  "clock",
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

export interface OS {
  files: VFile[];
  settings: Record<string, string>;
  events: CalEvent[];
  dark: boolean;
  accent: string;
  userName: string;
  hasPassword: boolean;
  lockScreen: () => void;
  openApp: (app: AppId, opts?: { path?: string; pane?: string }) => void;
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
  notify: (title: string, body: string) => void;
}

export interface AppProps {
  os: OS;
  win: WinState;
  close: () => void;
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

export const prettyPath = (p: string) =>
  p === HOME ? "~" : p.startsWith(HOME + "/") ? "~" + p.slice(HOME.length) : p;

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
      className="relative shrink-0 overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.35)]"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.225,
        background: bg,
      }}
    >
      {children}
    </div>
  );
}

export function AppIcon({ app, size = 48 }: { app: AppId; size?: number }) {
  const glyph = Math.round(size * 0.58);
  const center =
    "absolute inset-0 flex items-center justify-center text-white";
  switch (app) {
    case "finder":
      return (
        <Squircle
          size={size}
          bg="linear-gradient(90deg,#5ac8fa 0 50%,#1c6dd9 50% 100%)"
        >
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
            <path d="M50 8 V92" stroke="#0b3d91" strokeWidth="3" opacity="0.35" />
            <ellipse cx="34" cy="38" rx="4.5" ry="9" fill="#0b2a4a" />
            <ellipse cx="66" cy="38" rx="4.5" ry="9" fill="#0b2a4a" />
            <path
              d="M28 62 Q50 84 72 62"
              stroke="#0b2a4a"
              strokeWidth="4.5"
              fill="none"
              strokeLinecap="round"
            />
            <path d="M50 44 L46 58" stroke="#0b2a4a" strokeWidth="3.5" strokeLinecap="round" />
          </svg>
        </Squircle>
      );
    case "launchpad":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#4a4a4f,#232326)">
          <div className="absolute inset-0 grid grid-cols-3 place-items-center p-[18%]">
            {["#ff5f57", "#febc2e", "#28c840", "#0a84ff", "#bf5af2", "#ff9f0a", "#64d2ff", "#30d158", "#ff6482"].map(
              (c) => (
                <span
                  key={c}
                  className="block rounded-[28%]"
                  style={{ width: size * 0.14, height: size * 0.14, background: c }}
                />
              ),
            )}
          </div>
        </Squircle>
      );
    case "safari":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#fdfdfd,#e8e8ec)">
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
            <circle cx="50" cy="50" r="38" fill="#1c6dd9" />
            <circle cx="50" cy="50" r="38" fill="url(#safg)" opacity="0.0" />
            {Array.from({ length: 12 }).map((_, i) => {
              const a = (i * Math.PI) / 6;
              return (
                <line
                  key={i}
                  x1={50 + 31 * Math.cos(a)}
                  y1={50 + 31 * Math.sin(a)}
                  x2={50 + 35 * Math.cos(a)}
                  y2={50 + 35 * Math.sin(a)}
                  stroke="#fff"
                  strokeWidth="2"
                  opacity="0.8"
                />
              );
            })}
            <polygon points="50,50 66,34 56,56" fill="#ff453a" />
            <polygon points="50,50 34,66 44,44" fill="#f2f2f7" />
          </svg>
        </Squircle>
      );
    case "notes":
      return (
        <Squircle size={size} bg="linear-gradient(180deg,#f7d154 0 30%,#fdfdf8 30% 100%)">
          <div className="absolute inset-x-[18%] bottom-[16%] top-[42%] flex flex-col justify-between">
            {[0, 1, 2].map((i) => (
              <span key={i} className="block h-[2px] rounded bg-[#c7c7cc]" />
            ))}
          </div>
        </Squircle>
      );
    case "calendar": {
      const now = new Date();
      const wd = now.toLocaleDateString("en-US", { weekday: "short" }).toUpperCase();
      return (
        <Squircle size={size} bg="linear-gradient(180deg,#ffffff,#ececf0)">
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              className="font-semibold uppercase leading-none text-[#ff3b30]"
              style={{ fontSize: size * 0.2 }}
            >
              {wd}
            </span>
            <span
              className="font-light leading-none text-[#1c1c1e]"
              style={{ fontSize: size * 0.48 }}
            >
              {now.getDate()}
            </span>
          </div>
        </Squircle>
      );
    }
    case "photos":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#ffffff,#f0f0f4)">
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
            {["#ff9500", "#ffcc00", "#34c759", "#00c7be", "#007aff", "#af52de", "#ff2d55", "#ff6482"].map(
              (c, i) => (
                <ellipse
                  key={c}
                  cx="50"
                  cy="30"
                  rx="9"
                  ry="20"
                  fill={c}
                  opacity="0.75"
                  transform={`rotate(${i * 45} 50 50)`}
                />
              ),
            )}
          </svg>
        </Squircle>
      );
    case "spotify":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#1a1a1a,#000000)">
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" aria-hidden>
            <circle cx="50" cy="50" r="34" fill="#1ed760" />
            <path d="M33 40 Q50 32 67 40" stroke="#000" strokeWidth="6" fill="none" strokeLinecap="round" />
            <path d="M36 52 Q50 45 64 52" stroke="#000" strokeWidth="5.5" fill="none" strokeLinecap="round" />
            <path d="M38 63 Q50 57 62 63" stroke="#000" strokeWidth="5" fill="none" strokeLinecap="round" />
          </svg>
        </Squircle>
      );
    case "terminal":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#2c2c2e,#101012)">
          <div className={`${center} text-[#f2f2f7]`}>
            <SquareTerminal size={glyph} strokeWidth={2} />
          </div>
        </Squircle>
      );
    case "textedit":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#ffffff,#e9e9ee)">
          <div className={`${center} text-[#48484a]`}>
            <FileText size={glyph} strokeWidth={1.8} />
          </div>
        </Squircle>
      );
    case "calculator":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#3a3a3c,#1c1c1e)">
          <div className={center}>
            <Calculator size={glyph} strokeWidth={2} />
          </div>
        </Squircle>
      );
    case "clock":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#2c2c2e,#101012)">
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
            <circle cx="50" cy="50" r="37" fill="#f5f5f7" />
            <line x1="50" y1="50" x2="50" y2="27" stroke="#1c1c1e" strokeWidth="5" strokeLinecap="round" />
            <line x1="50" y1="50" x2="66" y2="60" stroke="#1c1c1e" strokeWidth="5" strokeLinecap="round" />
            <line x1="50" y1="58" x2="50" y2="24" stroke="#ff9500" strokeWidth="2.5" strokeLinecap="round" transform="rotate(210 50 50)" />
            <circle cx="50" cy="50" r="3.5" fill="#1c1c1e" />
          </svg>
        </Squircle>
      );
    case "settings":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#8e8e96,#5a5a60)">
          <div className={center}>
            <Settings size={glyph} strokeWidth={1.9} />
          </div>
        </Squircle>
      );
    case "trash":
      return (
        <Squircle size={size} bg="linear-gradient(160deg,#d8d8de,#a8a8b2)">
          <div className={`${center} text-[#48484a]`}>
            <Trash2 size={glyph} strokeWidth={1.8} />
          </div>
        </Squircle>
      );
    default:
      return (
        <Squircle size={size} bg="#48484a">
          <div className={center}>
            <Rocket size={glyph} />
          </div>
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
        className="rounded-md object-cover shadow"
        style={{ width: size, height: size }}
      />
    );
  }
  if (file.kind === "dir") {
    return (
      <svg viewBox="0 0 100 80" style={{ width: size, height: size * 0.8 }} aria-hidden>
        <path
          d="M4 14 a6 6 0 0 1 6-6 h26 l8 10 h46 a6 6 0 0 1 6 6 v44 a6 6 0 0 1-6 6 H10 a6 6 0 0 1-6-6 Z"
          fill="#5aa9e6"
        />
        <path d="M4 26 h92 v42 a6 6 0 0 1-6 6 H10 a6 6 0 0 1-6-6 Z" fill="#7cc0f2" />
      </svg>
    );
  }
  return (
    <div
      className="flex items-center justify-center rounded-[4px] bg-white shadow"
      style={{ width: size * 0.78, height: size }}
    >
      <FileText size={size * 0.45} className="text-[#8e8e93]" strokeWidth={1.6} />
    </div>
  );
}

export { CalendarDays, Clock3, NotebookPen };

export function AppleLogo({ size = 18, className }: { size?: number; className?: string }) {
  return <Apple size={size} fill="currentColor" strokeWidth={0.5} className={className} aria-hidden />;
}

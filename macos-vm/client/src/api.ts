// Standalone data layer — no server, no Muse runtime.
//
// Faithful port of the Muse space's server actions to the browser: same
// action names, arguments, and return shapes, but the virtual filesystem,
// settings, calendar events, and imported photos live in this browser's
// localStorage on your own computer (tied to http://127.0.0.1:5181/).
// It starts with a fresh home folder; data from the Muse space does not
// transfer, and clearing this browser's site data erases it. Imported
// photos are stored as data URLs, so very large photo libraries can hit
// the browser's localStorage quota sooner than the Muse version would.

export interface VFileOut {
  path: string;
  name: string;
  kind: "dir" | "file" | "image";
  content: string;
  size: number;
  imageUrl: string | null;
  updatedAt: string;
}
export interface EventOut {
  id: number;
  title: string;
  date: string;
  time: string;
}
export interface DesktopState {
  files: VFileOut[];
  settings: Record<string, string>;
  events: EventOut[];
}

// Minimal stand-in for the SDK's ApiResponse helper type.
export type ApiResponse<T, K extends keyof T> = T[K] extends (
  args: never,
) => Promise<infer R>
  ? R
  : never;
export type ApiRequest<T, K extends keyof T> = T[K] extends (
  args: infer A,
) => Promise<unknown>
  ? A
  : never;

const KEY = "macos-vm-standalone-v1";
const HOME = "/Users/brian";

interface Stored extends DesktopState {
  nextEventId: number;
}

function parentOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i <= 0 ? "/" : path.slice(0, i);
}
function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1) || "/";
}
function nowIso(): string {
  return new Date().toISOString();
}
function dir(path: string): VFileOut {
  return {
    path,
    name: nameOf(path),
    kind: "dir",
    content: "",
    size: 0,
    imageUrl: null,
    updatedAt: nowIso(),
  };
}
function textFile(path: string, content: string): VFileOut {
  return {
    path,
    name: nameOf(path),
    kind: "file",
    content,
    size: content.length,
    imageUrl: null,
    updatedAt: nowIso(),
  };
}

function seed(): Stored {
  const dirs = [
    "/",
    "/Users",
    HOME,
    `${HOME}/Desktop`,
    `${HOME}/Documents`,
    `${HOME}/Downloads`,
    `${HOME}/Pictures`,
    `${HOME}/Music`,
    `${HOME}/Notes`,
    `${HOME}/.Trash`,
    "/Applications",
  ];
  const files: VFileOut[] = dirs.map(dir);
  files.push(
    textFile(
      `${HOME}/Desktop/Welcome.txt`,
      "Welcome to your Mac, Brian.\n\n" +
        "This desktop lives in your browser, and everything you make here is saved — files, notes, calendar events, photos, wallpaper, all of it.\n\n" +
        "Things to try:\n" +
        "• Drag windows around, resize them from the corner, minimize with the yellow button.\n" +
        "• Press Cmd+Space for Spotlight, then type an app or file name.\n" +
        "• Open Terminal and type `help` — it works on this same filesystem.\n" +
        "• Right-click the desktop or a file for more options.\n" +
        "• Go full screen with the expand button in the menu bar (or Ctrl+Cmd+F) — same button exits.\n" +
        "• Change the wallpaper and appearance in System Settings.\n" +
        "• The Apple menu can sleep, restart, lock, or shut down the machine.\n",
    ),
    textFile(
      `${HOME}/Documents/Keyboard Shortcuts.txt`,
      "Keyboard shortcuts\n\n" +
        "Cmd+Space    Spotlight search\n" +
        "Cmd+Q        Close the front window\n" +
        "Cmd+W        Close the front window\n" +
        "Cmd+M        Minimize the front window\n" +
        "Ctrl+Cmd+F   Enter or exit full screen\n" +
        "Esc          Close Spotlight, Launchpad, and menus\n\n" +
        "In Terminal: Up/Down for history, Tab to complete names.\n",
    ),
    textFile(
      `${HOME}/Notes/Welcome to Notes.txt`,
      "Welcome to Notes\n\nWrite anything here — it saves as you type, and the note is a real file in your home folder (~/Notes), so you can also open it in Finder or cat it in Terminal.\n",
    ),
  );
  return { files, settings: {}, events: [], nextEventId: 1 };
}

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Stored;
      if (Array.isArray(parsed.files) && parsed.files.length > 0) return parsed;
    }
  } catch {
    // Corrupt/unavailable storage: start fresh below.
  }
  const fresh = seed();
  save(fresh);
  return fresh;
}
function save(state: Stored): void {
  localStorage.setItem(KEY, JSON.stringify(state));
}
function ensureParents(state: Stored, path: string): void {
  const parts = parentOf(path).split("/").filter(Boolean);
  let cur = "";
  for (const part of parts) {
    cur += "/" + part;
    if (!state.files.some((f) => f.path === cur)) state.files.push(dir(cur));
  }
}
const ok = { ok: true as const };

export const api = {
  async getState(_args: Record<string, never>): Promise<DesktopState> {
    const s = load();
    return {
      files: [...s.files].sort((a, b) => a.path.localeCompare(b.path)),
      settings: { ...s.settings },
      events: [...s.events].sort(
        (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
      ),
    };
  },
  async writeFile(args: { path: string; content: string }) {
    const s = load();
    ensureParents(s, args.path);
    const existing = s.files.find((f) => f.path === args.path);
    if (existing) {
      existing.content = args.content;
      existing.size = args.content.length;
      existing.updatedAt = nowIso();
    } else {
      s.files.push(textFile(args.path, args.content));
    }
    save(s);
    return ok;
  },
  async createDir(args: { path: string }) {
    const s = load();
    ensureParents(s, args.path);
    if (!s.files.some((f) => f.path === args.path)) s.files.push(dir(args.path));
    save(s);
    return ok;
  },
  async deletePath(args: { path: string }) {
    const s = load();
    s.files = s.files.filter(
      (f) => f.path !== args.path && !f.path.startsWith(args.path + "/"),
    );
    save(s);
    return ok;
  },
  async movePath(args: { from: string; to: string }) {
    const s = load();
    ensureParents(s, args.to);
    for (const f of s.files) {
      if (f.path === args.from || f.path.startsWith(args.from + "/")) {
        f.path = args.to + f.path.slice(args.from.length);
        f.name = nameOf(f.path);
        f.updatedAt = nowIso();
      }
    }
    save(s);
    return ok;
  },
  async setSetting(args: { key: string; value: string }) {
    const s = load();
    s.settings[args.key] = args.value;
    save(s);
    return ok;
  },
  async addEvent(args: { title: string; date: string; time: string }) {
    const s = load();
    const id = s.nextEventId++;
    s.events.push({ id, title: args.title, date: args.date, time: args.time });
    save(s);
    return { id };
  },
  async deleteEvent(args: { id: number }) {
    const s = load();
    s.events = s.events.filter((e) => e.id !== args.id);
    save(s);
    return ok;
  },
  async uploadImage(args: {
    name: string;
    dataBase64: string;
    mimeType: string;
  }) {
    const s = load();
    ensureParents(s, `${HOME}/Pictures/x`);
    const safeName = args.name.replace(/[^\w.\- ]/g, "_");
    let path = `${HOME}/Pictures/${safeName}`;
    if (s.files.some((f) => f.path === path)) {
      const dot = safeName.lastIndexOf(".");
      const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
      const ext = dot > 0 ? safeName.slice(dot) : "";
      path = `${HOME}/Pictures/${stem} ${Date.now()}${ext}`;
    }
    s.files.push({
      path,
      name: nameOf(path),
      kind: "image",
      content: "",
      size: Math.floor((args.dataBase64.length * 3) / 4),
      imageUrl: `data:${args.mimeType};base64,${args.dataBase64}`,
      updatedAt: nowIso(),
    });
    save(s);
    return { path };
  },
};

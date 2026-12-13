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
  hasPassword: boolean;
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

interface Stored {
  files: VFileOut[];
  settings: Record<string, string>;
  events: EventOut[];
  nextEventId: number;
  // Salted PBKDF2 hash ("saltHex:hashHex"); never returned by getState.
  passwordHash: string | null;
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
        "• Browse real websites in Safari and play music in Spotify — both work right inside the desktop.\n" +
        "• Press Cmd+Option+Esc for Force Quit, just like a real Mac.\n" +
        "• System Settings has the Golden Gate wallpaper, Dock options, and you can set a real login password in Users & Groups.\n" +
        "• The Apple menu can sleep, restart, lock, or shut down the machine.\n",
    ),
    textFile(
      `${HOME}/Documents/Keyboard Shortcuts.txt`,
      "Keyboard shortcuts\n\n" +
        "Cmd+Space    Spotlight search\n" +
        "Cmd+Q        Close the front window\n" +
        "Cmd+W        Close the front window\n" +
        "Cmd+M        Minimize the front window\n" +
        "Cmd+Opt+Esc  Force Quit Applications\n" +
        "Ctrl+Cmd+F   Enter or exit full screen\n" +
        "Esc          Close Spotlight, Launchpad, and menus\n\n" +
        "In Terminal: Up/Down for history, Tab to complete names.\n",
    ),
    textFile(
      `${HOME}/Notes/Welcome to Notes.txt`,
      "Welcome to Notes\n\nWrite anything here — it saves as you type, and the note is a real file in your home folder (~/Notes), so you can also open it in Finder or cat it in Terminal.\n",
    ),
  );
  return { files, settings: {}, events: [], nextEventId: 1, passwordHash: null };
}

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Stored;
      if (Array.isArray(parsed.files) && parsed.files.length > 0) return { ...parsed, passwordHash: parsed.passwordHash ?? null };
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


// ---- Account password (salted PBKDF2 hash, same scheme as the space) ----

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
async function hashPassword(password: string, saltHex: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: hexToBytes(saltHex).buffer as ArrayBuffer,
      iterations: 100000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}
async function passwordMatches(stored: string | null, password: string): Promise<boolean> {
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = await hashPassword(password, salt);
  let diff = candidate.length ^ hash.length;
  for (let i = 0; i < Math.min(candidate.length, hash.length); i++)
    diff |= candidate.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}

// ---- Safari helpers (standalone: direct browser fetch) ----
// In the Muse space these run server-side, which is what lets sites that
// refuse embedding still load. Standalone has no server, so the browser
// fetches directly: pages that allow cross-origin reads load proxied the
// same way; pages that don't fall back to Safari's live-frame /
// open-in-a-full-tab path. Search likewise tries a direct fetch and
// reports an error state if the browser blocks it.

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal"))
    return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
  }
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd"))
    return true;
  return false;
}

const NAV_INTERCEPTOR = `<script>
(function(){
  function abs(href){ try { return new URL(href, document.baseURI).href; } catch(e){ return null; } }
  document.addEventListener('click', function(e){
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if(!a) return;
    var href = a.getAttribute('href') || '';
    if(!href || href.charAt(0) === '#' || /^(javascript|mailto|tel):/i.test(href)) return;
    var url = abs(href);
    if(!url || !/^https?:/i.test(url)) return;
    e.preventDefault(); e.stopPropagation();
    parent.postMessage({ type: 'safari-nav', url: url }, '*');
  }, true);
  document.addEventListener('submit', function(e){
    var f = e.target;
    if(!f || !f.action) return;
    var method = (f.method || 'get').toLowerCase();
    if(method !== 'get') return;
    e.preventDefault(); e.stopPropagation();
    try {
      var url = new URL(f.action, document.baseURI);
      var data = new FormData(f);
      data.forEach(function(v, k){ if(typeof v === 'string') url.searchParams.set(k, v); });
      parent.postMessage({ type: 'safari-nav', url: url.href }, '*');
    } catch(err){}
  }, true);
})();
</script>`;

function prepareHtml(html: string, finalUrl: string): { html: string; title: string } {
  let out = html;
  out = out.replace(
    /<meta[^>]+http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi,
    "",
  );
  out = out.replace(/<base[^>]*>/gi, "");
  const titleMatch = out.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = (titleMatch?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const inject = `<base href="${finalUrl.replace(/"/g, "%22")}">`;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => m + inject);
  } else {
    out = inject + out;
  }
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, NAV_INTERCEPTOR + "</body>");
  } else {
    out = out + NAV_INTERCEPTOR;
  }
  return { html: out, title };
}

export const api = {
  async getState(_args: Record<string, never>): Promise<DesktopState> {
    const s = load();
    return {
      files: [...s.files].sort((a, b) => a.path.localeCompare(b.path)),
      settings: { ...s.settings },
      events: [...s.events].sort(
        (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
      ),
      hasPassword: !!s.passwordHash,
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
  async webSearch(args: { query: string }) {
    // Standalone: no server search tool. Try DuckDuckGo's HTML results
    // directly; if the browser blocks the cross-origin read, Safari shows
    // its search-error state instead of native results.
    const res = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(args.query)}`,
      { headers: { Accept: "text/html" } },
    );
    if (!res.ok) throw new Error("search");
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const results = Array.from(doc.querySelectorAll(".result"))
      .slice(0, 15)
      .map((el) => {
        const a = el.querySelector<HTMLAnchorElement>(".result__a");
        const snippet =
          el.querySelector(".result__snippet")?.textContent?.trim() ?? "";
        let url = a?.href ?? "";
        try {
          const u = new URL(url);
          const target = u.searchParams.get("uddg");
          if (target) url = target;
        } catch {
          // keep raw href
        }
        let source = "";
        try {
          source = new URL(url).hostname;
        } catch {
          source = "";
        }
        return { title: a?.textContent?.trim() ?? url, url, source, snippet: snippet.slice(0, 400) };
      })
      .filter((r) => r.url.startsWith("http"));
    if (results.length === 0) throw new Error("search");
    return { results };
  },
  async fetchPage(args: { url: string }) {
    let target: URL;
    try {
      target = new URL(args.url);
    } catch {
      return { ok: false, finalUrl: args.url, title: "", html: "", status: 0, error: "That address doesn't look valid." };
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      return { ok: false, finalUrl: args.url, title: "", html: "", status: 0, error: "Only http and https pages can load here." };
    }
    if (isPrivateHost(target.hostname)) {
      return { ok: false, finalUrl: args.url, title: "", html: "", status: 0, error: "Local network addresses can't load here." };
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      let res: Response;
      try {
        res = await fetch(target.href, { redirect: "follow", signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
      const finalUrl = res.url || target.href;
      let finalHost = "";
      try {
        finalHost = new URL(finalUrl).hostname;
      } catch {
        finalHost = "";
      }
      if (isPrivateHost(finalHost)) {
        return { ok: false, finalUrl, title: "", html: "", status: res.status, error: "That page redirected to a local address." };
      }
      const contentType = res.headers.get("content-type") ?? "";
      if (!/text\/html|application\/xhtml/i.test(contentType)) {
        return {
          ok: false,
          finalUrl,
          title: "",
          html: "",
          status: res.status,
          error: contentType
            ? `This is a ${contentType.split(";")[0]} file, not a web page.`
            : "This address didn't return a web page.",
        };
      }
      let text = await res.text();
      if (text.length > 3000000) text = text.slice(0, 3000000);
      if (text.trim().length < 100) {
        return { ok: false, finalUrl, title: "", html: "", status: res.status, error: "The site returned an empty page — it likely blocks other browsers from showing it." };
      }
      if (!res.ok && text.length < 200) {
        return { ok: false, finalUrl, title: "", html: "", status: res.status, error: `The site answered with an error (${res.status}).` };
      }
      const prepared = prepareHtml(text, finalUrl);
      return { ok: true, finalUrl, title: prepared.title, html: prepared.html, status: res.status, error: "" };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        ok: false,
        finalUrl: target.href,
        title: "",
        html: "",
        status: 0,
        error: /abort/i.test(msg)
          ? "The page took too long to load."
          : "Safari couldn't reach that site directly from your browser.",
      };
    }
  },
  async setPassword(args: { currentPassword: string; newPassword: string }) {
    const s = load();
    if (s.passwordHash && !(await passwordMatches(s.passwordHash, args.currentPassword))) {
      return { ok: false, error: "Current password is incorrect." };
    }
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    s.passwordHash = `${salt}:${await hashPassword(args.newPassword, salt)}`;
    save(s);
    return { ok: true, error: "" };
  },
  async verifyPassword(args: { password: string }) {
    const s = load();
    if (!s.passwordHash) return { ok: true, hasPassword: false };
    return { ok: await passwordMatches(s.passwordHash, args.password), hasPassword: true };
  },
  async removePassword(args: { currentPassword: string }) {
    const s = load();
    if (!s.passwordHash) return { ok: true, error: "" };
    if (!(await passwordMatches(s.passwordHash, args.currentPassword))) {
      return { ok: false, error: "Current password is incorrect." };
    }
    s.passwordHash = null;
    save(s);
    return { ok: true, error: "" };
  },
  async musicCatalog(args: { path: string }) {
    // Standalone: Apple's iTunes catalog API is fetched directly.
    try {
      const res = await fetch(`https://itunes.apple.com/${args.path}`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return { ok: false, body: "" };
      const body = await res.text();
      return { ok: body.length < 2000000, body: body.slice(0, 2000000) };
    } catch {
      return { ok: false, body: "" };
    }
  },
  async musicPreview(args: { url: string }) {
    let target: URL;
    try {
      target = new URL(args.url);
    } catch {
      return { ok: false, dataBase64: "", contentType: "" };
    }
    const host = target.hostname.toLowerCase();
    const allowed =
      target.protocol === "https:" &&
      (host.endsWith(".itunes.apple.com") ||
        host === "itunes.apple.com" ||
        host.endsWith(".mzstatic.com"));
    if (!allowed) return { ok: false, dataBase64: "", contentType: "" };
    try {
      const res = await fetch(target.href);
      if (!res.ok) return { ok: false, dataBase64: "", contentType: "" };
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > 4000000) return { ok: false, dataBase64: "", contentType: "" };
      let binary = "";
      const chunk = 32768;
      for (let i = 0; i < buf.length; i += chunk) {
        binary += String.fromCharCode(...buf.subarray(i, i + chunk));
      }
      return {
        ok: true,
        dataBase64: btoa(binary),
        contentType: res.headers.get("content-type") ?? "audio/mp4",
      };
    } catch {
      return { ok: false, dataBase64: "", contentType: "" };
    }
  },
  async applyGoldenGateTheme(_args: Record<string, never>) {
    const s = load();
    s.settings["wallpaper"] = "golden-gate";
    s.settings["accent"] = "#b5654a";
    save(s);
    return ok;
  },

  async getSpotifyLibrary(_args: Record<string, never>) {
    // Standalone has no access to Brian's connected Spotify account, and
    // his library data is deliberately not bundled. Search/previews and
    // the "On this Mac-and-chOS" library still work; the real synced library only
    // appears in the Muse space.
    return {
      items: [] as Array<{
        category: "playlist" | "album" | "artist" | "show" | "audiobook" | "liked";
        uri: string;
        title: string;
        subtitle: string;
        explicit: boolean;
        pinned: boolean;
        durationMs: number;
        artUrl: string;
      }>,
      status: {
        running: false,
        asOf: "",
        error:
          "Real Spotify library sync only works in the Muse space — this standalone copy has no Spotify account access.",
      },
    };
  },
  async refreshSpotifyLibrary(_args: Record<string, never>) {
    return {
      status: {
        running: false,
        asOf: "",
        error:
          "Real Spotify library sync only works in the Muse space — this standalone copy has no Spotify account access.",
      },
    };
  },

  async findFullTrack(args: { title: string; artist: string; durationMs: number }) {
    // Standalone: same official-audio match as the Muse space, fetched
    // directly by your browser. If YouTube blocks the cross-origin read,
    // this returns no match and the player falls back to the preview clip.
    const none = { ok: false, videoId: "", videoTitle: "", durationSec: 0 };
    try {
      const cleanTitle = args.title.replace(/\s*[\[(](feat\.?|featuring|with)\s[^\])]*[\])]/gi, "").trim();
      const cleanArtist = args.artist.split(",")[0]?.trim() ?? "";
      const query = `${cleanArtist} ${cleanTitle} official audio`.trim();
      const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`);
      if (!res.ok) return none;
      const html = await res.text();
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      const wantTitle = norm(cleanTitle); const wantArtist = norm(cleanArtist);
      const wantSec = args.durationMs > 0 ? args.durationMs / 1000 : 0;
      const decode = (raw: string): string => { try { return JSON.parse(`"${raw}"`) as string; } catch { return raw; } };
      const candidates: Array<{ videoId: string; title: string; durationSec: number; score: number }> = [];
      const seen = new Set<string>();
      const re = /"videoRenderer":\{"videoId":"([\w-]{11})"/g; let m: RegExpExecArray | null;
      while ((m = re.exec(html)) !== null && candidates.length < 12) {
        const videoId = m[1] ?? ""; if (!videoId || seen.has(videoId)) continue; seen.add(videoId);
        const seg = html.slice(m.index, m.index + 6000);
        const tm = seg.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/); if (!tm?.[1]) continue;
        const title = decode(tm[1]);
        const om = seg.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
        const owner = om?.[1] ? decode(om[1]) : "";
        const lm = seg.match(/"simpleText":"(\d+(?::\d{2}){1,2})"/);
        const durationSec = lm?.[1] ? lm[1].split(":").reduce((a, x) => a * 60 + Number(x), 0) : 0;
        const nT = norm(title); const nO = norm(owner); let score = 0;
        if (wantTitle && nT.includes(wantTitle)) score += 40;
        if (wantArtist && (nT.includes(wantArtist) || nO.includes(wantArtist))) score += 25;
        if (nO.endsWith("topic")) score += 15;
        if (nT.includes("official audio")) score += 12;
        if (durationSec > 0 && wantSec > 0) { const d = Math.abs(durationSec - wantSec); if (d <= 3) score += 30; else if (d <= 8) score += 20; else if (d > 60) score -= 80; }
        if (durationSec > 0 && durationSec < 60) score -= 60;
        candidates.push({ videoId, title, durationSec, score });
      }
      candidates.sort((a, b) => b.score - a.score);
      const best = candidates[0];
      if (!best || best.score < 45) return none;
      return { ok: true, videoId: best.videoId, videoTitle: best.title, durationSec: best.durationSec };
    } catch { return none; }
  },
  async getCollectionTracks(args: { type: "playlist" | "album"; id: string }) {
    // Standalone: read the public Spotify embed page directly; if the
    // browser blocks it, the collection opens with no track list.
    try {
      const res = await fetch(`https://open.spotify.com/embed/${args.type}/${args.id}`);
      if (!res.ok) return { tracks: [] };
      const html = await res.text();
      const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
      if (!match?.[1]) return { tracks: [] };
      const data = JSON.parse(match[1]) as unknown;
      const find = (node: unknown, depth: number): unknown[] | null => {
        if (depth > 10 || node === null || typeof node !== "object") return null;
        if (Array.isArray(node)) { for (const i of node) { const f = find(i, depth + 1); if (f) return f; } return null; }
        const r = node as Record<string, unknown>;
        if (Array.isArray(r.trackList)) return r.trackList;
        for (const v of Object.values(r)) { const f = find(v, depth + 1); if (f) return f; }
        return null;
      };
      const tracks = (find(data, 0) ?? []).map((raw) => {
        const tr = raw as Record<string, unknown>;
        const uri = typeof tr.uri === "string" ? tr.uri : "";
        return { spotifyId: uri.split(":")[2] ?? "", title: typeof tr.title === "string" ? tr.title : "", artist: typeof tr.subtitle === "string" ? tr.subtitle.replace(/ /g, " ") : "", durationMs: typeof tr.duration === "number" ? tr.duration : 0, explicit: tr.isExplicit === true };
      }).filter((x) => x.title && x.spotifyId).slice(0, 100);
      return { tracks };
    } catch { return { tracks: [] }; }
  },
};

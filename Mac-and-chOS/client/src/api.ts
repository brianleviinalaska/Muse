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
export interface AccountOut {
  id: string;
  email: string;
  name: string;
  home: string;
  hasPassword: boolean;
  isOwner: boolean;
}
export interface DesktopState {
  files: VFileOut[];
  settings: Record<string, string>;
  events: EventOut[];
  hasPassword: boolean;
  account: AccountOut | null;
  accounts: AccountOut[];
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

interface StoredAccount {
  email: string;
  name: string;
  home: string;
  // Salted PBKDF2 hash ("saltHex:hashHex"); never returned to the client.
  passwordHash: string | null;
  isOwner: boolean;
  createdAt: number;
}
interface StoredSession {
  // SHA-256 hash of the session token; the token itself is never stored.
  tokenHash: string;
  email: string;
  expiresAt: number;
}
interface Stored {
  files: VFileOut[];
  settings: Record<string, string>;
  events: Array<EventOut & { accountEmail?: string }>;
  nextEventId: number;
  // Legacy single-account hash; migrated into the owner account on load.
  passwordHash: string | null;
  accounts?: StoredAccount[];
  sessions?: StoredSession[];
  // Set once automatic sign-in was removed: legacy stored sessions are
  // revoked on first load after the update, and never recreated as a
  // resume path. Every open starts signed out at the login screen.
  autoSignInDisabled?: boolean;
}

// The desktop's owner account. Nobody is ever signed in to it by
// default: every open starts signed out at the login screen, on any
// device, and its password is required. Anyone can create and sign in
// to their own account with their own email. Each account gets its own
// home folder, settings, calendar events, and password — all in this
// browser's localStorage on your own computer.
const OWNER_EMAIL = "brianleviinalaska@gmail.com";
const OWNER_NAME = "Brianleviinalaska";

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
  return {
    files,
    settings: {},
    events: [],
    nextEventId: 1,
    passwordHash: null,
    accounts: [
      {
        email: OWNER_EMAIL,
        name: OWNER_NAME,
        home: HOME,
        passwordHash: null,
        isOwner: true,
        createdAt: Date.now(),
      },
    ],
    sessions: [],
    autoSignInDisabled: true,
  };
}

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Stored;
      if (Array.isArray(parsed.files) && parsed.files.length > 0) {
        const state: Stored = {
          ...parsed,
          passwordHash: parsed.passwordHash ?? null,
          accounts: parsed.accounts ?? [],
          sessions: parsed.sessions ?? [],
        };
        ensureOwner(state);
        if (!state.autoSignInDisabled) {
          // Automatic sign-in was removed: revoke every legacy stored
          // session and purge any client-kept token, so reopening can
          // never resume an account. Identity preselection remains.
          state.sessions = [];
          state.autoSignInDisabled = true;
          try {
            localStorage.removeItem("mac-and-chos.session.v1");
          } catch {
            /* storage unavailable */
          }
          save(state);
        }
        return state;
      }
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


// ---- User accounts & sessions (standalone port) ----

const normalizeEmail = (email: string) => email.trim().toLowerCase();

function ensureOwner(s: Stored): StoredAccount {
  s.accounts = s.accounts ?? [];
  s.sessions = s.sessions ?? [];
  // Find by owner flag first: the owner may have changed their email in
  // Users & Groups, and must not be resurrected under the old address.
  let owner =
    s.accounts.find((a) => a.isOwner) ??
    s.accounts.find((a) => a.email === OWNER_EMAIL);
  if (owner && !owner.isOwner) owner.isOwner = true; // Brian's email = owner
  if (!owner) {
    const legacyName = s.settings["userName"];
    owner = {
      email: OWNER_EMAIL,
      name: legacyName && legacyName !== "Brian" ? legacyName : OWNER_NAME,
      home: HOME,
      passwordHash: s.passwordHash ?? null,
      isOwner: true,
      createdAt: Date.now(),
    };
    s.accounts.unshift(owner);
  }
  return owner;
}
function allAccounts(s: Stored): StoredAccount[] {
  ensureOwner(s);
  return [...(s.accounts ?? [])].sort(
    (a, b) => Number(b.isOwner) - Number(a.isOwner) || a.createdAt - b.createdAt,
  );
}
function accountOut(a: StoredAccount): AccountOut {
  return {
    id: nameOf(a.home),
    email: a.email,
    name: a.name,
    home: a.home,
    hasPassword: Boolean(a.passwordHash),
    isOwner: a.isOwner,
  };
}
// Signed-out viewers (the login picker) get names and avatars only —
// never other people's email addresses.
function pickerOut(a: StoredAccount): AccountOut {
  return { ...accountOut(a), email: "", home: "" };
}
function accountByEmail(s: Stored, email: string): StoredAccount | null {
  ensureOwner(s);
  const norm = normalizeEmail(email);
  return (
    (s.accounts ?? []).find((a) => a.email === norm) ??
    (s.accounts ?? []).find((a) => a.home === `/Users/${norm}`) ??
    null
  );
}
async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return bytesToHex(new Uint8Array(digest));
}
// A session token lives only in the open page's memory and is never
// stored by the client or re-issued from a remembered identity, so
// reopening always starts signed out at the login screen.
const SESSION_DAYS = 90;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;
async function issueSession(s: Stored, email: string): Promise<string> {
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  s.sessions = s.sessions ?? [];
  s.sessions.push({
    tokenHash: await sha256Hex(token),
    email,
    expiresAt: Date.now() + SESSION_MS,
  });
  save(s);
  // Tell the local standalone server who signed in (hash stored there)
  // so owner-only data (Brian's bundled Spotify library) is gated.
  try {
    await fetch("./api/register-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, email }),
    });
  } catch { /* server bridges unavailable; desktop still works */ }
  return token;
}
async function sessionAccount(
  s: Stored,
  token: string,
): Promise<StoredAccount | null> {
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const session = (s.sessions ?? []).find((x) => x.tokenHash === tokenHash);
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt < now) {
    s.sessions = (s.sessions ?? []).filter((x) => x.tokenHash !== tokenHash);
    save(s);
    return null;
  }
  // Renew the open page's session while the account stays active.
  if (session.expiresAt < now + SESSION_MS - 24 * 60 * 60 * 1000) {
    session.expiresAt = now + SESSION_MS;
    save(s);
  }
  return accountByEmail(s, session.email);
}
async function requireAccount(
  s: Stored,
  token: string,
): Promise<StoredAccount> {
  const account = await sessionAccount(s, token);
  if (!account) throw new Error("Sign in to your account first.");
  return account;
}
function requireOwnPath(account: StoredAccount, path: string) {
  if (path !== account.home && !path.startsWith(account.home + "/")) {
    throw new Error("That file belongs to another account.");
  }
}
function seedHomeFolder(s: Stored, home: string, name: string) {
  for (const path of [
    home,
    `${home}/Desktop`,
    `${home}/Documents`,
    `${home}/Downloads`,
    `${home}/Pictures`,
    `${home}/Music`,
    `${home}/Notes`,
    `${home}/.Trash`,
  ]) {
    if (!s.files.some((f) => f.path === path)) s.files.push(dir(path));
  }
  const welcome = `${home}/Desktop/Welcome.txt`;
  if (!s.files.some((f) => f.path === welcome)) {
    s.files.push(
      textFile(
        welcome,
        `Welcome to your Mac-and-chOS account, ${name}.\n\n` +
          "This desktop lives in your browser, and your account here is your own: " +
          "your files, settings, notes, and calendar are separate from everyone else's.\n\n" +
          "Things to try:\n" +
          "• Drag windows around, resize them from the corner, minimize with the yellow button.\n" +
          "• Press Cmd+Space for Spotlight, then type an app or file name.\n" +
          "• Open Terminal and type `help` — it works on this same filesystem.\n" +
          "• Browse real websites in Safari and play music in Spotify — both work right inside the desktop.\n" +
          "• Log out from the Apple menu when you're done, so the next person starts signed out too.\n",
      ),
    );
  }
}
const scopedKey = (email: string, key: string) =>
  `u:${normalizeEmail(email)}:${key}`;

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

// ---- Standalone Spotify (OAuth tokens kept only on this Mac) ----
// Brian connects Spotify once in the app (see spotify.tsx); tokens
// live in localStorage keyed to his account and are only ever used
// for the owner account. Nothing personal is bundled in this copy.
interface SpotifyTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  clientId: string;
}
const spotifyTokensKey = (email: string) =>
  `mac-and-chos.spotify.tokens:${email.toLowerCase()}`;
function loadSpotifyTokens(email: string): SpotifyTokens | null {
  try {
    const raw = window.localStorage.getItem(spotifyTokensKey(email));
    return raw ? (JSON.parse(raw) as SpotifyTokens) : null;
  } catch {
    return null;
  }
}
async function spotifyAccessToken(email: string): Promise<string | null> {
  const tokens = loadSpotifyTokens(email);
  if (!tokens) return null;
  if (tokens.expiresAt > Date.now() + 60_000) return tokens.accessToken;
  if (!tokens.refreshToken || !tokens.clientId) return null;
  try {
    const res = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refreshToken,
        client_id: tokens.clientId,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };
    const next: SpotifyTokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? tokens.refreshToken,
      expiresAt: Date.now() + data.expires_in * 1000,
      clientId: tokens.clientId,
    };
    window.localStorage.setItem(spotifyTokensKey(email), JSON.stringify(next));
    return next.accessToken;
  } catch {
    return null;
  }
}
type SpotifyLibraryItem = {
  category: "playlist" | "album" | "artist" | "show" | "audiobook" | "liked";
  uri: string;
  title: string;
  subtitle: string;
  explicit: boolean;
  pinned: boolean;
  durationMs: number;
  artUrl: string;
};
async function fetchSpotifyLibrary(email: string): Promise<{
  items: SpotifyLibraryItem[];
  status: { running: boolean; asOf: string; error: string };
}> {
  const empty = (error: string) => ({
    items: [] as SpotifyLibraryItem[],
    status: { running: false, asOf: "", error },
  });
  const token = await spotifyAccessToken(email);
  if (!token) {
    return empty(
      "Connect Spotify above to load your real library on this Mac.",
    );
  }
  const get = async (path: string): Promise<Record<string, unknown> | null> => {
    try {
      const res = await fetch(`https://api.spotify.com/v1${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  const pageAll = async (
    firstPath: string,
    cap: number,
  ): Promise<Array<Record<string, unknown>>> => {
    const rows: Array<Record<string, unknown>> = [];
    let next: string | null = firstPath;
    while (next && rows.length < cap) {
      const data: Record<string, unknown> | null = next.startsWith("http")
        ? await (async () => {
            try {
              const res = await fetch(next!, {
                headers: { Authorization: `Bearer ${token}` },
              });
              return res.ok
                ? ((await res.json()) as Record<string, unknown>)
                : null;
            } catch {
              return null;
            }
          })()
        : await get(next);
      if (!data) break;
      const items = Array.isArray(data.items) ? data.items : [];
      for (const item of items) {
        if (item && typeof item === "object")
          rows.push(item as Record<string, unknown>);
      }
      next = typeof data.next === "string" ? data.next : null;
    }
    return rows.slice(0, cap);
  };
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const art = (v: unknown) => {
    const images = Array.isArray(v) ? v : [];
    const first = images[0] as Record<string, unknown> | undefined;
    return str(first?.url);
  };
  const artistNames = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .map((a) => str((a as Record<string, unknown>)?.name))
      .filter(Boolean)
      .join(", ");
  try {
    const [playlists, albums, artistsData, shows, audiobooks, liked] =
      await Promise.all([
        pageAll("/me/playlists?limit=50", 200),
        pageAll("/me/albums?limit=50", 200),
        get("/me/following?type=artist&limit=50"),
        pageAll("/me/shows?limit=50", 100),
        pageAll("/me/audiobooks?limit=50", 100),
        pageAll("/me/tracks?limit=50", 500),
      ]);
    const items: SpotifyLibraryItem[] = [];
    for (const pl of playlists) {
      if (!str(pl.uri) || !str(pl.name)) continue;
      const owner = pl.owner as Record<string, unknown> | undefined;
      items.push({
        category: "playlist",
        uri: str(pl.uri),
        title: str(pl.name),
        subtitle: str(owner?.display_name),
        explicit: false,
        pinned: false,
        durationMs: 0,
        artUrl: art(pl.images),
      });
    }
    for (const row of albums) {
      const album = row.album as Record<string, unknown> | undefined;
      if (!album || !str(album.uri)) continue;
      items.push({
        category: "album",
        uri: str(album.uri),
        title: str(album.name),
        subtitle: artistNames(album.artists),
        explicit: false,
        pinned: false,
        durationMs: 0,
        artUrl: art(album.images),
      });
    }
    const artistRows = (
      (artistsData?.artists as Record<string, unknown> | undefined)?.items as
        | unknown[]
        | undefined
    ) ?? [];
    for (const row of artistRows) {
      const artist = row as Record<string, unknown>;
      if (!str(artist.uri)) continue;
      items.push({
        category: "artist",
        uri: str(artist.uri),
        title: str(artist.name),
        subtitle: "",
        explicit: false,
        pinned: false,
        durationMs: 0,
        artUrl: art(artist.images),
      });
    }
    for (const row of shows) {
      const show = row.show as Record<string, unknown> | undefined;
      if (!show || !str(show.uri)) continue;
      items.push({
        category: "show",
        uri: str(show.uri),
        title: str(show.name),
        subtitle: str(show.publisher),
        explicit: Boolean(show.explicit),
        pinned: false,
        durationMs: 0,
        artUrl: art(show.images),
      });
    }
    for (const book of audiobooks) {
      if (!str(book.uri)) continue;
      items.push({
        category: "audiobook",
        uri: str(book.uri),
        title: str(book.name),
        subtitle: artistNames(book.authors),
        explicit: Boolean(book.explicit),
        pinned: false,
        durationMs: 0,
        artUrl: art(book.images),
      });
    }
    for (const row of liked) {
      const track = row.track as Record<string, unknown> | undefined;
      if (!track || !str(track.uri)) continue;
      const album = track.album as Record<string, unknown> | undefined;
      items.push({
        category: "liked",
        uri: str(track.uri),
        title: str(track.name),
        subtitle: artistNames(track.artists),
        explicit: Boolean(track.explicit),
        pinned: false,
        durationMs: Number(track.duration_ms ?? 0) || 0,
        artUrl: art(album?.images),
      });
    }
    if (items.length === 0) {
      return empty(
        "Spotify connected, but no library came back. Tap Refresh to try again.",
      );
    }
    return {
      items,
      status: { running: false, asOf: new Date().toISOString(), error: "" },
    };
  } catch {
    return empty("Couldn't load your Spotify library just now. Tap Refresh.");
  }
}

export const api = {
  async getState(args: { token: string }): Promise<DesktopState> {
    const s = load();
    const accounts = allAccounts(s);
    const account = await sessionAccount(s, args.token ?? "");
    if (!account) {
      // Nobody is signed in by default.
      return {
        files: [],
        settings: {},
        events: [],
        hasPassword: false,
        account: null,
        accounts: accounts.map(pickerOut),
      };
    }
    const settings: Record<string, string> = {};
    const prefix = `u:${account.email}:`;
    for (const [key, value] of Object.entries(s.settings)) {
      if (key.startsWith(prefix)) settings[key.slice(prefix.length)] = value;
      else if (account.isOwner && !key.startsWith("u:") && !(key in settings))
        settings[key] = value;
    }
    if (account.isOwner) {
      for (const [key, value] of Object.entries(s.settings)) {
        if (key.startsWith(prefix)) settings[key.slice(prefix.length)] = value;
      }
    }
    return {
      files: s.files
        .filter(
          (f) =>
            f.path === "/" ||
            f.path === "/Users" ||
            f.path === "/Applications" ||
            f.path.startsWith("/Applications/") ||
            f.path === account.home ||
            f.path.startsWith(account.home + "/"),
        )
        .sort((a, b) => a.path.localeCompare(b.path)),
      settings,
      events: s.events
        .filter((e) => (e.accountEmail ?? OWNER_EMAIL) === account.email)
        .map(({ id, title, date, time }) => ({ id, title, date, time }))
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
      hasPassword: Boolean(account.passwordHash),
      account: accountOut(account),
      accounts: accounts.map(accountOut),
    };
  },
  async writeFile(args: { path: string; content: string; token: string }) {
    const s = load();
    requireOwnPath(await requireAccount(s, args.token), args.path);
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
  async createDir(args: { path: string; token: string }) {
    const s = load();
    requireOwnPath(await requireAccount(s, args.token), args.path);
    ensureParents(s, args.path);
    if (!s.files.some((f) => f.path === args.path)) s.files.push(dir(args.path));
    save(s);
    return ok;
  },
  async deletePath(args: { path: string; token: string }) {
    const s = load();
    const account = await requireAccount(s, args.token);
    requireOwnPath(account, args.path);
    if (args.path === account.home) throw new Error("You can't delete your home folder.");
    s.files = s.files.filter(
      (f) => f.path !== args.path && !f.path.startsWith(args.path + "/"),
    );
    save(s);
    return ok;
  },
  async movePath(args: { from: string; to: string; token: string }) {
    const s = load();
    const account = await requireAccount(s, args.token);
    requireOwnPath(account, args.from);
    requireOwnPath(account, args.to);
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
  async setSetting(args: { key: string; value: string; token: string }) {
    const account = await requireAccount(load(), args.token);
    // Reload after the async auth check: concurrent setting saves
    // must not clobber each other in whole-state localStorage.
    const s = load();
    s.settings[scopedKey(account.email, args.key)] = args.value;
    save(s);
    return ok;
  },
  async addEvent(args: { title: string; date: string; time: string; token: string }) {
    const s = load();
    const account = await requireAccount(s, args.token);
    const id = s.nextEventId++;
    s.events.push({ id, title: args.title, date: args.date, time: args.time, accountEmail: account.email });
    save(s);
    return { id };
  },
  async deleteEvent(args: { id: number; token: string }) {
    const s = load();
    const account = await requireAccount(s, args.token);
    s.events = s.events.filter(
      (e) => e.id !== args.id || (e.accountEmail ?? OWNER_EMAIL) !== account.email,
    );
    save(s);
    return ok;
  },
  async uploadImage(args: {
    name: string;
    dataBase64: string;
    mimeType: string;
    token: string;
  }) {
    const s = load();
    const account = await requireAccount(s, args.token);
    ensureParents(s, `${account.home}/Pictures/x`);
    const safeName = args.name.replace(/[^\w.\- ]/g, "_");
    let path = `${account.home}/Pictures/${safeName}`;
    if (s.files.some((f) => f.path === path)) {
      const dot = safeName.lastIndexOf(".");
      const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
      const ext = dot > 0 ? safeName.slice(dot) : "";
      path = `${account.home}/Pictures/${stem} ${Date.now()}${ext}`;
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
    // Standalone: the local server runs the search (browser fetches to
    // search engines are CORS/bot-blocked). Fall back to a direct
    // DuckDuckGo read only if the local endpoint is unavailable.
    try {
      const local = await fetch(
        `./api/web-search?q=${encodeURIComponent(args.query)}`,
        { headers: { Accept: "application/json" } },
      );
      if (local.ok) {
        const data = (await local.json()) as {
          results?: Array<{ title: string; url: string; source: string; snippet: string }>;
        };
        if (data.results && data.results.length > 0) return { results: data.results };
      }
    } catch {
      /* fall through to direct fetch */
    }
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
  async fetchPage(args: { url: string; method?: string; body?: string }) {
    // Standalone: fetch through the local server proxy. A direct
    // browser fetch is CORS-blocked by nearly every site — that was
    // why Safari didn't work in the ZIP.
    try {
      const local = await fetch("./api/fetch-page", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          url: args.url,
          method: args.method ?? "GET",
          body: args.body ?? "",
        }),
      });
      if (local.ok) {
        const data = await local.json();
        if (data && typeof data.ok === "boolean") return data;
      }
    } catch {
      /* fall through to direct fetch */
    }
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
  async setPassword(args: { token: string; currentPassword: string; newPassword: string }) {
    const s = load();
    const account = await sessionAccount(s, args.token);
    if (!account) return { ok: false, error: "Sign in first." };
    if (account.passwordHash && !(await passwordMatches(account.passwordHash, args.currentPassword))) {
      return { ok: false, error: "Current password is incorrect." };
    }
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    account.passwordHash = `${salt}:${await hashPassword(args.newPassword, salt)}`;
    save(s);
    return { ok: true, error: "" };
  },
  async verifyPassword(args: { token: string; password: string }) {
    const s = load();
    const account = await sessionAccount(s, args.token);
    if (!account?.passwordHash) return { ok: true, hasPassword: false };
    return { ok: await passwordMatches(account.passwordHash, args.password), hasPassword: true };
  },
  async removePassword(args: { token: string; currentPassword: string }) {
    const s = load();
    const account = await sessionAccount(s, args.token);
    if (!account?.passwordHash) return { ok: true, error: "" };
    if (!(await passwordMatches(account.passwordHash, args.currentPassword))) {
      return { ok: false, error: "Current password is incorrect." };
    }
    account.passwordHash = null;
    save(s);
    return { ok: true, error: "" };
  },
  async listAccounts(_args: Record<string, never>) {
    return { accounts: allAccounts(load()).map(pickerOut) };
  },
  // Setup Assistant account creation (standalone port): the person's own
  // email, full name, account name/home folder, and password, plus their
  // appearance, wallpaper, and accent choices. Local account only — not
  // an Apple ID or Google sign-in, and no email is sent.
  async createAccount(args: {
    name: string;
    email: string;
    password: string;
    accountName?: string;
    appearance?: "light" | "dark" | "auto";
    wallpaper?: string;
    accent?: string;
    remember?: boolean;
  }) {
    const s = load();
    const email = normalizeEmail(args.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !args.name.trim() || !args.password) {
      return { ok: false, error: "Enter your name, a valid email, and a password.", account: null, token: "" };
    }
    if (
      args.accountName !== undefined &&
      !/^[a-z0-9][a-z0-9._-]{0,31}$/.test(args.accountName.trim().toLowerCase())
    ) {
      return {
        ok: false,
        error:
          "Account name can use lowercase letters, numbers, dots, dashes, and underscores.",
        account: null,
        token: "",
      };
    }
    if (accountByEmail(s, email)) {
      return {
        ok: false,
        error: "An account with that email already exists on this Mac. Sign in instead.",
        account: null,
        token: "",
      };
    }
    const slugBase =
      args.accountName?.trim().toLowerCase() ||
      email.split("@")[0]?.replace(/[^a-z0-9._-]/gi, "").toLowerCase() ||
      "user";
    const taken = new Set(allAccounts(s).map((a) => a.home));
    let slug = slugBase;
    for (let i = 2; taken.has(`/Users/${slug}`); i++) slug = `${slugBase}${i}`;
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const account: StoredAccount = {
      email,
      name: args.name.trim(),
      home: `/Users/${slug}`,
      passwordHash: `${salt}:${await hashPassword(args.password, salt)}`,
      isOwner: false,
      createdAt: Date.now(),
    };
    s.accounts = s.accounts ?? [];
    s.accounts.push(account);
    seedHomeFolder(s, account.home, account.name);
    // The choices made in the Setup Assistant become this account's own
    // desktop settings, so it opens the way they set it up.
    const wallpapers = [
      "golden-gate", "forest", "sequoia", "sonoma", "dune",
      "slate", "aurora", "meadow", "graphite",
    ];
    const accents = [
      "#b5654a", "#0a84ff", "#30b0c7", "#34c759", "#a2845e",
      "#5a7d6a", "#ff9f0a", "#ff453a", "#bf5af2", "#8e8e93",
    ];
    s.settings[scopedKey(email, "appearance")] =
      args.appearance === "light" || args.appearance === "auto"
        ? args.appearance
        : "dark";
    s.settings[scopedKey(email, "wallpaper")] =
      args.wallpaper && wallpapers.includes(args.wallpaper)
        ? args.wallpaper
        : "golden-gate";
    s.settings[scopedKey(email, "accent")] =
      args.accent && accents.includes(args.accent) ? args.accent : "#b5654a";
    save(s);
    const token = await issueSession(s, email);
    return { ok: true, error: "", account: accountOut(account), token };
  },
  async signIn(args: { email: string; password: string; remember?: boolean }) {
    const s = load();
    const account = accountByEmail(s, args.email);
    if (!account) {
      return {
        ok: false,
        error: "No account with that email on this Mac yet. Create one below.",
        account: null,
        token: "",
      };
    }
    if (
      account.passwordHash &&
      !(await passwordMatches(account.passwordHash, args.password))
    ) {
      return { ok: false, error: "Incorrect password. Try again.", account: null, token: "" };
    }
    // The owner account is never passwordless: if no password is set
    // yet, the password typed at login becomes it, and an empty
    // password gets no session at all.
    if (account.isOwner && !account.passwordHash) {
      if (!args.password) {
        return {
          ok: false,
          error:
            "Set a password for Brianleviinalaska to continue — this account is never entered without one.",
          account: null,
          token: "",
        };
      }
      const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
      account.passwordHash = `${salt}:${await hashPassword(args.password, salt)}`;
      save(s);
    }
    const token = await issueSession(s, account.email);
    return { ok: true, error: "", account: accountOut(account), token };
  },
  // Remembered identity only — never a sign-in. Automatic sign-in was
  // removed: this returns which account to preselect in the login
  // picker and no session token, so every open (fresh device included)
  // starts signed out and the password is required.
  async resumeSession(_args: Record<string, never>) {
    load();
    let remembered: { id: string; email: string; name: string } | null = null;
    try {
      localStorage.removeItem("mac-and-chos.session.v1");
      const raw = localStorage.getItem("mac-and-chos.remembered-account.v1");
      if (raw) {
        const parsed = JSON.parse(raw) as { id?: unknown; email?: unknown; name?: unknown };
        if (typeof parsed.id === "string" && parsed.id) {
          remembered = {
            id: parsed.id,
            email: typeof parsed.email === "string" ? parsed.email : "",
            name: typeof parsed.name === "string" ? parsed.name : "",
          };
        }
      }
    } catch {
      /* storage unavailable */
    }
    return { account: null, token: "", remembered };
  },
  // Legacy action kept for older clients: automatic sign-in does not
  // exist, so the flag is ignored and any client-kept token is purged.
  async setRememberedSignIn(_args: { token: string; remember: boolean }) {
    try { localStorage.removeItem("mac-and-chos.session.v1"); } catch { /* ignore */ }
    return ok;
  },
  async signOut(args: { token: string }) {
    try {
      await fetch("./api/register-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: args.token, action: "unregister" }),
      });
    } catch { /* ignore */ }
    const s = load();
    if (args.token) {
      const tokenHash = await sha256Hex(args.token);
      s.sessions = (s.sessions ?? []).filter((x) => x.tokenHash !== tokenHash);
      save(s);
    }
    return ok;
  },
  async renameAccount(args: { token: string; name: string }) {
    const s = load();
    const account = await requireAccount(s, args.token);
    if (args.name.trim()) account.name = args.name.trim();
    save(s);
    return ok;
  },
  // Changes the email an account signs in with, moving its settings,
  // calendar events, and sessions to the new email (data carries over).
  // Requires the current password when one is set. Local account only —
  // no email is sent or verified.
  async changeEmail(args: {
    token: string;
    newEmail: string;
    currentPassword: string;
  }) {
    const s = load();
    const account = await sessionAccount(s, args.token);
    if (!account) return { ok: false, error: "Sign in first.", account: null };
    const newEmail = normalizeEmail(args.newEmail);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      return { ok: false, error: "Enter a valid email address.", account: null };
    }
    if (newEmail === account.email) {
      return {
        ok: false,
        error: "That's already the email on this account.",
        account: null,
      };
    }
    if (
      account.passwordHash &&
      !(await passwordMatches(account.passwordHash, args.currentPassword ?? ""))
    ) {
      return { ok: false, error: "Current password is incorrect.", account: null };
    }
    const existing = accountByEmail(s, newEmail);
    if (existing && existing.email !== account.email) {
      return {
        ok: false,
        error: "Another account on this Mac already uses that email.",
        account: null,
      };
    }
    const oldEmail = account.email;
    // Settings are scoped `u:<email>:<key>` — move every key over so the
    // desktop, app data, and preferences follow the new email.
    const oldPrefix = `u:${oldEmail}:`;
    for (const key of Object.keys(s.settings)) {
      if (key.startsWith(oldPrefix)) {
        s.settings[`u:${newEmail}:${key.slice(oldPrefix.length)}`] =
          s.settings[key] as string;
        delete s.settings[key];
      }
    }
    for (const event of s.events) {
      if (event.accountEmail === oldEmail) event.accountEmail = newEmail;
    }
    for (const session of s.sessions ?? []) {
      if (session.email === oldEmail) session.email = newEmail;
    }
    account.email = newEmail;
    save(s);
    return { ok: true, error: "", account: accountOut(account) };
  },
  async chatWithRaven(args: {
    token: string;
    mode: "chat" | "call";
    messages: Array<{ role: "user" | "raven"; content: string }>;
  }) {
    // Standalone has no model access: Raven's live chat runs in the Muse
    // space / main Muse chat. Desktop commands (open an app, reminders,
    // Dark Mode, lock) are handled by the app itself before this point.
    const s = load();
    await requireAccount(s, args.token);
    return {
      reply:
        "I can't chat live from this standalone copy — there's no Muse connection on this Mac yet. " +
        "Ask me in the main Muse chat, or open Mac-and-chOS in Muse, and I'll answer there. " +
        "Desktop commands still work here: try \"Open Chess\", \"Dark Mode\", or \"Lock the screen\".",
    };
  },
  async musicCatalog(args: { path: string }) {
    // Standalone: through the local server (Apple sends no CORS
    // headers, so a direct browser fetch from localhost is blocked).
    try {
      const res = await fetch(
        `./api/music-catalog?path=${encodeURIComponent(args.path)}`,
        { headers: { Accept: "application/json" } },
      );
      if (res.ok) {
        const data = (await res.json()) as { ok: boolean; body: string };
        if (data.ok) return data;
      }
    } catch {
      /* fall through to direct fetch */
    }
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
    try {
      const res = await fetch(
        `./api/music-preview?url=${encodeURIComponent(args.url)}`,
        { headers: { Accept: "application/json" } },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          ok: boolean;
          dataBase64: string;
          contentType: string;
        };
        if (data.ok) return data;
      }
    } catch {
      /* fall through to direct fetch */
    }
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
  async musicArtBatch(args: { urls: string[] }) {
    // Standalone: fetch cover art in parallel (capped), data URIs back;
    // direct URL fallback so art still shows if a CDN blocks the read.
    const urls = args.urls.slice(0, 48);
    const art: Array<{ url: string; src: string }> = new Array(urls.length);
    let next = 0;
    const worker = async () => {
      while (next < urls.length) {
        const i = next++;
        const url = urls[i] ?? "";
        let src = url;
        try {
          const res = await fetch(url);
          if (res.ok) {
            const buf = new Uint8Array(await res.arrayBuffer());
            if (buf.length > 0 && buf.length < 2000000) {
              let binary = "";
              for (let j = 0; j < buf.length; j += 32768)
                binary += String.fromCharCode(...buf.subarray(j, j + 32768));
              src = `data:${res.headers.get("content-type") ?? "image/jpeg"};base64,${btoa(binary)}`;
            }
          }
        } catch { /* direct URL fallback */ }
        art[i] = { url, src };
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, urls.length) }, worker));
    return { art };
  },
  async findFullTracks(args: { tracks: Array<{ title: string; artist: string; durationMs: number }> }) {
    const tracks = args.tracks.slice(0, 16);
    const results: Array<{ ok: boolean; videoId: string; videoTitle: string; durationSec: number }> = new Array(tracks.length);
    let next = 0;
    const worker = async () => {
      while (next < tracks.length) {
        const i = next++;
        results[i] = await api.findFullTrack(tracks[i]!);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, tracks.length) }, worker));
    return { results };
  },
  async uploadMedia(args: {
    name: string;
    folder: string;
    dataBase64: string;
    mimeType: string;
    token: string;
  }) {
    const s = load();
    const account = await requireAccount(s, args.token);
    const folder =
      args.folder === account.home ||
      args.folder.startsWith(account.home + "/")
        ? args.folder
        : `${account.home}/Downloads`;
    ensureParents(s, `${folder}/x`);
    const safeName = args.name.replace(/[^\w.\- ]/g, "_");
    let path = `${folder}/${safeName}`;
    if (s.files.some((f) => f.path === path)) {
      const dot = safeName.lastIndexOf(".");
      const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
      const ext = dot > 0 ? safeName.slice(dot) : "";
      path = `${folder}/${stem} ${Date.now()}${ext}`;
    }
    s.files.push({
      path,
      name: nameOf(path),
      kind: args.mimeType.startsWith("image/") ? "image" : "file",
      content: "",
      size: Math.floor((args.dataBase64.length * 3) / 4),
      imageUrl: `data:${args.mimeType};base64,${args.dataBase64}`,
      updatedAt: nowIso(),
    });
    save(s);
    return { path };
  },
  async searchPlaces(args: { query: string; nearLat?: number | null; nearLng?: number | null }) {
    const nearLat = args.nearLat ?? 64.84527;
    const nearLng = args.nearLng ?? -147.72213;
    const fetchPlaces = async (q: string, bounded: boolean) => {
      const params = new URLSearchParams({
        format: "jsonv2", limit: "10", addressdetails: "1", q,
        viewbox: `${nearLng - 0.9},${nearLat + 0.45},${nearLng + 0.9},${nearLat - 0.45}`,
        bounded: bounded ? "1" : "0",
      });
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
          headers: { Accept: "application/json", "Accept-Language": "en-US,en;q=0.9" },
        });
        if (!res.ok) return null;
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        return Array.isArray(rows) ? rows : null;
      } catch { return null; }
    };
    let rows = await fetchPlaces(args.query, true);
    if (!rows?.length) rows = await fetchPlaces(`${args.query} Fairbanks Alaska`, true);
    if (!rows?.length) rows = await fetchPlaces(args.query, false);
    if (!rows) return { ok: false, error: "Place search couldn't reach OpenStreetMap.", places: [] };
    const places = rows.map((r) => {
      const addr = (r.address ?? {}) as Record<string, unknown>;
      const name = String(r.name ?? String(r.display_name ?? "").split(",")[0] ?? "Place");
      const road = [addr.house_number, addr.road].filter(Boolean).join(" ");
      const city = String(addr.city ?? addr.town ?? addr.village ?? "");
      return {
        id: String(r.place_id ?? `${r.lat},${r.lon}`),
        name,
        address: [road, city].filter(Boolean).join(", ") || String(r.display_name ?? ""),
        category: String(r.type ?? r.class ?? ""),
        lat: Number(r.lat) || nearLat,
        lng: Number(r.lon) || nearLng,
      };
    }).filter((pl) => pl.name);
    return { ok: true, error: "", places };
  },
  async getWeather(args: { query: string }): Promise<{
    ok: boolean; location: string; summary: string; temperature: number | null;
    unit: string; description: string; feelsLike: number | null;
    high: number | null; low: number | null; humidity: number | null;
    precipChance: number | null; wind: string; uvIndex: number | null;
    sunrise: string; sunset: string;
    hourly: Array<{ time: string; temperature: number | null; description: string; precipChance: number | null }>;
    daily: Array<{ date: string; summary: string; high: number | null; low: number | null; precipChance: number | null }>;
    alerts: string[];
  }> {
    // Standalone: Open-Meteo geocoding + forecast, fetched directly by
    // the browser (both allow cross-origin reads).
    const empty = {
      ok: false, location: args.query, summary: "", temperature: null as number | null,
      unit: "°F", description: "", feelsLike: null as number | null,
      high: null as number | null, low: null as number | null,
      humidity: null as number | null, precipChance: null as number | null,
      wind: "", uvIndex: null as number | null, sunrise: "", sunset: "",
      hourly: [] as Array<{ time: string; temperature: number | null; description: string; precipChance: number | null }>,
      daily: [] as Array<{ date: string; summary: string; high: number | null; low: number | null; precipChance: number | null }>,
      alerts: [] as string[],
    };
    const describe = (code: number): string =>
      ({ 0: "Clear", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Fog", 51: "Light drizzle", 53: "Drizzle", 55: "Drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Light showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers", 95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Thunderstorm with hail" } as Record<number, string>)[code] ?? "";
    const clock = (iso: string): string => {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    };
    try {
      const place = args.query.replace(/\bweather\b/gi, "").replace(/^\s*in\s+/i, "").trim() || "Fairbanks, Alaska";
      const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place.split(",")[0] ?? place)}&count=1&language=en&format=json`);
      const geo = (await geoRes.json()) as { results?: Array<{ name: string; admin1?: string; latitude: number; longitude: number }> };
      const hit = geo.results?.[0];
      if (!hit) return empty;
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=10`;
      const res = await fetch(url);
      if (!res.ok) return empty;
      const w = (await res.json()) as any;
      const nowIdx = Math.max(0, (w.hourly?.time ?? []).findIndex((t: string) => new Date(t).getTime() >= Date.now() - 3600_000));
      return {
        ok: true,
        location: hit.admin1 ? `${hit.name}, ${hit.admin1}` : hit.name,
        summary: describe(w.current?.weather_code ?? -1),
        temperature: w.current?.temperature_2m ?? null,
        unit: "°F",
        description: describe(w.current?.weather_code ?? -1),
        feelsLike: w.current?.apparent_temperature ?? null,
        high: w.daily?.temperature_2m_max?.[0] ?? null,
        low: w.daily?.temperature_2m_min?.[0] ?? null,
        humidity: w.current?.relative_humidity_2m ?? null,
        precipChance: w.daily?.precipitation_probability_max?.[0] ?? null,
        wind: w.current?.wind_speed_10m != null ? `${Math.round(w.current.wind_speed_10m)} mph` : "",
        uvIndex: w.daily?.uv_index_max?.[0] ?? null,
        sunrise: clock(w.daily?.sunrise?.[0] ?? ""),
        sunset: clock(w.daily?.sunset?.[0] ?? ""),
        hourly: (w.hourly?.time ?? []).slice(nowIdx, nowIdx + 24).map((t: string, i: number) => ({
          time: clock(t),
          temperature: w.hourly.temperature_2m?.[nowIdx + i] ?? null,
          description: describe(w.hourly.weather_code?.[nowIdx + i] ?? -1),
          precipChance: w.hourly.precipitation_probability?.[nowIdx + i] ?? null,
        })),
        daily: (w.daily?.time ?? []).map((d: string, i: number) => ({
          date: d,
          summary: describe(w.daily.weather_code?.[i] ?? -1),
          high: w.daily.temperature_2m_max?.[i] ?? null,
          low: w.daily.temperature_2m_min?.[i] ?? null,
          precipChance: w.daily.precipitation_probability_max?.[i] ?? null,
        })),
        alerts: [],
      };
    } catch {
      return empty;
    }
  },
  async getQuotes(args: { symbols: string[] }) {
    // Standalone: Stooq daily quotes fetched directly by the browser.
    // If the cross-origin read is blocked, quotes come back empty and the
    // Stocks app shows its no-data state rather than invented prices.
    const quotes = await Promise.all(
      args.symbols.slice(0, 16).map(async (symbol) => {
        const sym = symbol.toUpperCase();
        const base = {
          symbol: sym, name: sym, price: null as number | null,
          change: null as number | null, changePercent: null as number | null,
          currency: "USD", marketStatus: "", asOf: "",
          high: null as number | null, low: null as number | null,
          week52High: null as number | null, week52Low: null as number | null,
          marketCap: null as number | null, summary: "",
          history: [] as Array<{ date: string; close: number | null }>,
        };
        try {
          const res = await fetch(`https://stooq.com/q/d/l/?s=${encodeURIComponent(sym.toLowerCase())}.us&i=d`);
          if (!res.ok) return base;
          const rows = (await res.text()).trim().split("\n").slice(1)
            .map((line) => line.split(","))
            .filter((c) => c.length >= 5 && c[4] !== "N/D");
          if (rows.length === 0) return base;
          const last = rows[rows.length - 1]!;
          const prev = rows[rows.length - 2];
          const close = Number(last[4]);
          const prevClose = prev ? Number(prev[4]) : NaN;
          const closes = rows.map((r) => Number(r[4])).filter((n) => Number.isFinite(n));
          return {
            ...base,
            price: Number.isFinite(close) ? close : null,
            change: Number.isFinite(prevClose) ? close - prevClose : null,
            changePercent: Number.isFinite(prevClose) && prevClose !== 0 ? ((close - prevClose) / prevClose) * 100 : null,
            asOf: last[0] ?? "",
            high: Number(last[2]) || null,
            low: Number(last[3]) || null,
            week52High: closes.length ? Math.max(...closes.slice(-252)) : null,
            week52Low: closes.length ? Math.min(...closes.slice(-252)) : null,
            history: rows.slice(-90).map((r) => ({ date: r[0] ?? "", close: Number(r[4]) || null })),
          };
        } catch {
          return base;
        }
      }),
    );
    return { quotes };
  },
  async applyGoldenGateTheme(_args: Record<string, never>) {
    const s = load();
    s.settings["wallpaper"] = "golden-gate";
    s.settings["accent"] = "#b5654a";
    save(s);
    return ok;
  },

  async getSpotifyLibrary(args: { token: string }) {
    // Owner-only: Brian's Spotify tokens (kept on this Mac after he
    // connects once) load his real library. Other accounts get
    // nothing of his.
    const s = load();
    const account = await sessionAccount(s, args.token ?? "");
    if (!account?.isOwner) {
      return {
        items: [] as SpotifyLibraryItem[],
        status: { running: false, asOf: "", error: "" },
      };
    }
    return fetchSpotifyLibrary(account.email);
  },
  async refreshSpotifyLibrary(args: { token: string }) {
    const s = load();
    const account = await sessionAccount(s, args.token ?? "");
    if (!account?.isOwner) {
      return { status: { running: false, asOf: "", error: "" } };
    }
    const result = await fetchSpotifyLibrary(account.email);
    return { status: result.status };
  },

  // Real Gmail sync/send only works in the Muse space (connected
  // Gmail); standalone Mail sends through the real Mail app bridge on
  // Brian's Mac instead. These stubs keep the shapes honest.

  // Link Raven tab (Siri app): connector link status. Real Gmail/Spotify
  // links live in Muse, so standalone honestly reports not linked;
  // detail stays owner-only like the Muse space.
  async getConnectorStatus(args: { token: string }) {
    const s = load();
    const account = await sessionAccount(s, args.token ?? "");
    const isOwner = Boolean(account?.isOwner);
    return {
      isOwner,
      gmail: { connected: false, email: "", syncedAt: "" },
      spotify: { linked: Boolean(account && loadSpotifyTokens(account.email)), playlists: 0, liked: 0 },
    };
  },
  async getGmailMail(args: { token: string }) {
    // Standalone: Brian's Gmail copy bundled in his personal ZIP
    // (personal/gmail-mail.json, owner-gated by the local server),
    // merged in Mail with live Mail-on-this-Mac history.
    const s = load();
    const account = await sessionAccount(s, args.token ?? "");
    const empty = {
      connected: false, email: "", error: "",
      messages: [] as Array<{
        id: string; threadId: string; labels: string[]; from: string;
        to: string; cc: string; subject: string; snippet: string;
        body: string; date: string; unread: boolean; starred: boolean;
        attachments: string[];
      }>,
      counts: { inbox: 0, sent: 0, drafts: 0, trash: 0, total: 0 },
      isOwner: Boolean(account?.isOwner),
      syncedAt: "",
      status: { running: false, asOf: "", error: "" },
      sendStatus: { running: false, asOf: "", error: "" },
      sendState: { state: "idle" as const, to: "", subject: "", at: "", error: "" },
    };
    if (!account?.isOwner) return empty;
    try {
      const res = await fetch("./api/gmail-mail", {
        headers: { Accept: "application/json", "x-mac-and-chos-token": args.token },
      });
      if (!res.ok) return { ...empty, error: `Gmail copy couldn't be read (server ${res.status}).` };
      const data = (await res.json()) as {
        connected?: boolean; email?: string; syncedAt?: string; error?: string;
        messages?: typeof empty.messages;
      };
      const messages = Array.isArray(data.messages) ? data.messages : [];
      const has = (m: (typeof messages)[number], l: string) =>
        m.labels?.some((x) => x.toUpperCase() === l);
      return {
        ...empty,
        connected: Boolean(data.connected && messages.length),
        email: data.email ?? "",
        error: data.error ?? "",
        messages,
        counts: {
          inbox: messages.filter((m) => has(m, "INBOX")).length,
          sent: messages.filter((m) => has(m, "SENT")).length,
          drafts: messages.filter((m) => has(m, "DRAFT")).length,
          trash: messages.filter((m) => has(m, "TRASH")).length,
          total: messages.length,
        },
        syncedAt: data.syncedAt ?? "",
      };
    } catch (e) {
      return { ...empty, error: `Gmail copy couldn't be read (${e instanceof Error ? e.message : "network error"}).` };
    }
  },
  async refreshGmailMail(_args: { token: string }) {
    return { status: { running: false, asOf: "", error: "" } };
  },
  async sendGmailMail(_args: {
    token: string; to: string; subject: string; body: string; replyToId: string;
  }) {
    return { ok: false, error: "Gmail sending only works in the Muse space — standalone sends through the Mail app on this Mac." };
  },
  async findFullTrack(args: { title: string; artist: string; durationMs: number; prefetch?: boolean; retry?: boolean }) {
    // Standalone: same official-audio match as the Muse space. The
    // local server does the search (no browser cross-origin block),
    // so songs play in full from 0:00 instead of dropping to a
    // mid-song preview clip. Direct browser fetch is the fallback.
    const none = { ok: false, videoId: "", videoTitle: "", durationSec: 0 };
    try {
      const params = new URLSearchParams({
        title: args.title,
        artist: args.artist,
        durationMs: String(args.durationMs || 0),
      });
      const res = await fetch(`./api/full-track?${params.toString()}`, {
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        const data = (await res.json()) as typeof none;
        if (data.ok && data.videoId) return data;
        if (!args.retry) return none;
      }
    } catch {
      /* fall through to the direct fetch below */
    }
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

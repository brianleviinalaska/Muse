// Spotify: a full in-app music player. Your Library and Liked Songs are
// Brian's real Spotify library, synced read-only from his connected
// Spotify account (see server actions: refreshSpotifyLibrary /
// saveSpotifyLibrary). Individual songs play in full from 0:00 (official
// audio matched by the findFullTrack action, driven directly by the
// player bar) because Spotify/Apple preview clips start mid-song;
// collections (playlists, albums, artists, shows) and pasted links play
// through Spotify's official embed, driven by direct postMessage
// commands. Playlists/likes made inside this app are kept separately,
// labeled "On this Mac-and-chOS".

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
Check,
ChevronLeft,
Clock3,
Heart,
Home,
Library,
ListMusic,
ListPlus,
LoaderCircle,
Pause,
Play,
ExternalLink,
Pin,
Plus,
RefreshCw,
Repeat,
Repeat1,
RotateCcw,
Search,
Shuffle,
SkipBack,
SkipForward,
Trash2,
Volume2,
VolumeX,
X,
} from "lucide-react";
import { useAppCommand, type AppProps } from "./os";
import { api } from "./api";

interface Track {
  id: number;
  title: string;
  artist: string;
  artistId?: number;
  album: string;
  collectionId?: number;
  art: string;
  preview: string;
  durMs: number;
  spotifyId?: string;
}
interface Album {
  id: number;
  title: string;
  artist: string;
  artistId?: number;
  art: string;
  year: string;
  trackCount: number;
}
interface Artist {
  id: number;
  name: string;
  genre: string;
}
interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
}
interface EmbedItem {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  durationMs?: number;
  nonce?: number;
}

const BROWSE = [
  "Taylor Swift",
  "EPIC The Musical",
  "girl in red",
  "Hamilton",
  "Marino",
  "Lin-Manuel Miranda",
  "Musical theatre",
  "Indie pop",
  "Lo-fi beats",
  "Classical piano",
];

// ---- catalog API ----
interface RawTrack {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  artistId?: number;
  collectionName?: string;
  collectionId?: number;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
}
interface RawAlbum {
  collectionId?: number;
  collectionName?: string;
  artistName?: string;
  artistId?: number;
  artworkUrl100?: string;
  releaseDate?: string;
  trackCount?: number;
}
interface RawArtist {
  artistId?: number;
  artistName?: string;
  primaryGenreName?: string;
}

const bigArt = (url?: string) => (url ?? "").replace("100x100", "400x400");

function toTrack(r: RawTrack): Track | null {
  if (!r.trackId || !r.trackName || !r.previewUrl) return null;
  return {
    id: r.trackId,
    title: r.trackName,
    artist: r.artistName ?? "",
    artistId: r.artistId,
    album: r.collectionName ?? "",
    collectionId: r.collectionId,
    art: bigArt(r.artworkUrl100),
    preview: r.previewUrl,
    durMs: r.trackTimeMillis ?? 0,
  };
}
function toAlbum(r: RawAlbum): Album | null {
  if (!r.collectionId || !r.collectionName) return null;
  return {
    id: r.collectionId,
    title: r.collectionName,
    artist: r.artistName ?? "",
    artistId: r.artistId,
    art: bigArt(r.artworkUrl100),
    year: r.releaseDate?.slice(0, 4) ?? "",
    trackCount: r.trackCount ?? 0,
  };
}

async function catalog<T>(path: string): Promise<T[]> {
  // Through the server: direct cross-origin fetches can be blocked by the
  // shell the space runs in, which is how search broke before.
  const res = await api.musicCatalog({ path });
  if (!res.ok) throw new Error("catalog");
  const data = JSON.parse(res.body) as { results: T[] };
  return data.results ?? [];
}

// Preview audio + cover art also come through the server as blobs, so the
// player is a real HTMLAudioElement we fully control (play/pause/seek/
// volume/next/prev all act on it directly) and nothing depends on
// cross-origin media loading inside the shell.
const blobCache = new Map<string, string>();
const blobInflight = new Map<string, Promise<string>>();
function mediaBlobUrl(url: string): Promise<string> {
  const cached = blobCache.get(url);
  if (cached) return Promise.resolve(cached);
  const inflight = blobInflight.get(url);
  if (inflight) return inflight;
  const promise = api
    .musicPreview({ url })
    .then((res) => {
      if (!res.ok) throw new Error("media");
      const binary = atob(res.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const objectUrl = URL.createObjectURL(
        new Blob([bytes], { type: res.contentType || "audio/mp4" }),
      );
      blobCache.set(url, objectUrl);
      return objectUrl;
    })
    .finally(() => blobInflight.delete(url));
  blobInflight.set(url, promise);
  return promise;
}

// Cover art loads in batches: every visible cover registers here and
// one musicArtBatch request fetches them all (the server caches the
// bytes permanently, so later opens are same-origin and instant).
// One request per cover — 35+ on Home, ~200 in Your Library, each a
// base64 round-trip competing with playback — was the main reason
// Spotify felt extremely slow. Thumbnails also ask for the small
// variant where the CDN has one (64px, ~2KB, instead of 300px ~17KB).
const artCache = new Map<string, string>();
const artWaiters = new Map<string, ((src: string) => void)[]>();
let artFlushTimer: number | null = null;

function sizedArt(url: string, px: number): string {
  if (px > 96) return url;
  return url
    .replace("ab67616d00001e02", "ab67616d00004851")
    .replace("mosaic.scdn.co/300/", "mosaic.scdn.co/64/")
    .replace(/\/\d+x\d+(bb)?\.(jpg|png)/, "/100x100$1.$2");
}

function flushArtQueue() {
  artFlushTimer = null;
  const urls = [...artWaiters.keys()].slice(0, 48);
  if (urls.length === 0) return;
  const waiters = urls.map((u) => artWaiters.get(u) ?? []);
  for (const u of urls) artWaiters.delete(u);
  if (artWaiters.size > 0) scheduleArtFlush();
  api
    .musicArtBatch({ urls })
    .then((res) => {
      const byUrl = new Map(res.art.map((a) => [a.url, a.src]));
      urls.forEach((u, i) => {
        const src = byUrl.get(u) ?? "";
        if (src) artCache.set(u, src);
        for (const resolve of waiters[i] ?? []) resolve(src);
      });
    })
    .catch(() => {
      for (const list of waiters) for (const resolve of list) resolve("");
    });
}
function scheduleArtFlush() {
  if (artFlushTimer !== null) return;
  artFlushTimer = window.setTimeout(flushArtQueue, 40);
}
function loadArt(url: string): Promise<string> {
  const cached = artCache.get(url);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve) => {
    const list = artWaiters.get(url) ?? [];
    list.push(resolve);
    artWaiters.set(url, list);
    if (artWaiters.size >= 48) flushArtQueue();
    else scheduleArtFlush();
  });
}

const ArtImg = memo(function ArtImg({
  src,
  alt,
  className,
  px = 64,
}: {
  src: string;
  alt: string;
  className: string;
  px?: number;
}) {
  const sized = sizedArt(src, px);
  const [url, setUrl] = useState<string | null>(() => artCache.get(sized) ?? null);
  const ref = useRef<HTMLSpanElement | null>(null);
  const [near, setNear] = useState(() => artCache.has(sized));
  // Lazy: covers below the fold wait until they scroll near.
  useEffect(() => {
    if (near || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: "240px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near]);
  useEffect(() => {
    let live = true;
    if (!sized || !near || url) return;
    loadArt(sized).then((u) => {
      if (live && u) setUrl(u);
    });
    return () => {
      live = false;
    };
  }, [sized, near, url]);
  if (!url)
    return (
      <span ref={ref} className={`block bg-[#2a2a2a] ${className}`} aria-hidden />
    );
  return <img src={url} alt={alt} className={className} loading="lazy" decoding="async" />;
});
const searchSongs = async (q: string, limit = 25): Promise<Track[]> =>
  (await catalog<RawTrack>(
    `search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${limit}`,
  ))
    .map(toTrack)
    .filter((t): t is Track => t !== null);
const searchAlbums = async (q: string, limit = 12): Promise<Album[]> =>
  (await catalog<RawAlbum>(
    `search?term=${encodeURIComponent(q)}&media=music&entity=album&limit=${limit}`,
  ))
    .map(toAlbum)
    .filter((a): a is Album => a !== null);
const searchArtists = async (q: string): Promise<Artist[]> =>
  (await catalog<RawArtist>(
    `search?term=${encodeURIComponent(q)}&media=music&entity=musicArtist&limit=6`,
  ))
    .filter((a) => a.artistId && a.artistName)
    .map((a) => ({ id: a.artistId!, name: a.artistName!, genre: a.primaryGenreName ?? "" }));
const albumTracks = async (collectionId: number): Promise<Track[]> =>
  (await catalog<RawTrack>(`lookup?id=${collectionId}&entity=song&limit=200`))
    .map(toTrack)
    .filter((t): t is Track => t !== null);
const artistAlbums = async (artistId: number): Promise<Album[]> =>
  (await catalog<RawAlbum>(`lookup?id=${artistId}&entity=album&limit=50`))
    .map(toAlbum)
    .filter((a): a is Album => a !== null && a.artistId === artistId);

function parseJson<T>(raw: string | undefined, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function SpotifyLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="48" fill="#1ed760" />
      <path d="M28 38 Q50 28 72 38" stroke="#121212" strokeWidth="8" fill="none" strokeLinecap="round" />
      <path d="M31 53 Q50 44 69 53" stroke="#121212" strokeWidth="7" fill="none" strokeLinecap="round" />
      <path d="M34 67 Q50 59 66 67" stroke="#121212" strokeWidth="6" fill="none" strokeLinecap="round" />
    </svg>
  );
}

interface RealItem {
  category: "playlist" | "album" | "artist" | "show" | "audiobook" | "liked";
  uri: string;
  title: string;
  subtitle: string;
  explicit: boolean;
  pinned: boolean;
  durationMs: number;
  artUrl: string;
}
const realId = (item: RealItem) => item.uri.split(":")[2] ?? "";
const realType = (item: RealItem) => item.uri.split(":")[1] ?? "";
const CATEGORY_LABEL: Record<RealItem["category"], string> = {
  playlist: "Playlist",
  album: "Album",
  artist: "Artist",
  show: "Podcast",
  audiobook: "Audiobook",
  liked: "Song",
};

type View =
  | { kind: "home" }
  | { kind: "search" }
  | { kind: "library" }
  | { kind: "liked" }
  | { kind: "album"; album: Album }
  | { kind: "artist"; artist: Artist }
  | { kind: "playlist"; id: string }
  | { kind: "realItem"; item: RealItem };


const fmtTime = (sec: number) =>
  `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.floor(Math.max(0, sec) % 60)).padStart(2, "0")}`;

// Where-you-are-in-the-song slider. While dragging, the thumb follows the
// pointer (not the playing position); the seek commits on release, so
// scrubbing doesn't stutter or fight timeupdate.
function SeekSlider({
  value,
  max,
  disabled,
  onSeek,
  label,
}: {
  value: number;
  max: number;
  disabled?: boolean;
  onSeek: (seconds: number) => void;
  label: string;
}) {
  const [scrub, setScrub] = useState<number | null>(null);
  const scrubbingRef = useRef(false);
  const shown = scrub ?? Math.min(Math.max(0, value), max || 0);
  const pct = max > 0 ? Math.min(100, (shown / max) * 100) : 0;
  // Commit from the input's own value, gated by a ref (set synchronously
  // in onChange) rather than the scrub state: a quick click-and-release
  // can fire pointerup before the state update has rendered, which used
  // to swallow the seek entirely.
  const commit = (e: React.SyntheticEvent<HTMLInputElement>) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    const target = Number(e.currentTarget.value);
    setScrub(null);
    if (Number.isFinite(target)) onSeek(target);
  };
  return (
    <div className="flex items-center gap-2 text-[12px] tabular-nums text-[#b3b3b3]">
      <span className="w-9 shrink-0 text-right" aria-hidden>
        {fmtTime(shown)}
      </span>
      <input
        aria-label={label}
        aria-valuetext={`${fmtTime(shown)} of ${max > 0 ? fmtTime(max) : "unknown"}`}
        type="range"
        min={0}
        max={max || 0}
        step={0.1}
        value={shown}
        disabled={disabled || max <= 0}
        onChange={(e) => {
          scrubbingRef.current = true;
          setScrub(Number(e.target.value));
        }}
        onPointerUp={commit}
        onPointerCancel={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="spotify-seek min-w-0 flex-1"
        style={{ "--seek-fill": `${pct}%` } as React.CSSProperties}
      />
      <span className="w-9 shrink-0" aria-hidden>
        {max > 0 ? fmtTime(max) : "--:--"}
      </span>
    </div>
  );
}

// The seek row owns the playback position state. Position updates
// arrive ~1x/sec while playing; keeping them here means only this
// row re-renders, not the whole app (library rows included) — that
// full re-render every second was a big part of the sluggish feel.
function PlayerSeek({
  sinkRef,
  label,
  initialProgress,
  initialDuration,
  onSeek,
  onRestart,
}: {
  sinkRef: React.MutableRefObject<((progress: number, duration: number) => void) | null>;
  label: string;
  initialProgress: number;
  initialDuration: number;
  onSeek: (seconds: number) => void;
  onRestart: () => void;
}) {
  const [pos, setPos] = useState({ progress: initialProgress, duration: initialDuration });
  useEffect(() => {
    sinkRef.current = (progress, duration) =>
      setPos((prev) =>
        prev.progress === progress && prev.duration === duration
          ? prev
          : { progress, duration },
      );
    return () => {
      sinkRef.current = null;
    };
  }, [sinkRef]);
  return (
    <div className="mt-1 flex items-center gap-1.5">
      <button
        type="button"
        aria-label="Restart song from beginning"
        title="Restart from beginning"
        onClick={onRestart}
        className="shrink-0 rounded-full p-1.5 text-[#b3b3b3] hover:text-white"
      >
        <RotateCcw size={15} />
      </button>
      <div className="min-w-0 flex-1">
        <SeekSlider
          label={label}
          value={pos.progress}
          max={pos.duration || 30}
          onSeek={(v) => onSeek(Math.min(v, Math.max(0, (pos.duration || 30) - 0.05)))}
        />
      </div>
    </div>
  );
}

// Spotify's official embed for collections (playlists, albums, artists,
// shows) and pasted links, driven by direct postMessage commands to the
// embed iframe — the same protocol Spotify's IFrame API script uses, but
// without loading that external script, which the shell can block (that
// left the seek slider dead). Position/duration arrive as
// playback_update messages; dragging the slider sends a seek command.
// Individual songs don't play through here anymore: without a signed-in
// Premium session the embed is a 30-second preview clip that starts
// mid-song, so songs play as full tracks in the player bar instead.
interface EmbedPlayback {
  position: number;
  duration: number;
  isPaused: boolean;
  isBuffering: boolean;
}

function SpotifyEmbed({
  type,
  id,
  title,
  height,
  knownDurationMs,
}: {
  type: string;
  id: string;
  title: string;
  height: number;
  knownDurationMs?: number;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const freshRef = useRef(true);
  const freshStartedAtRef = useRef(0);
  const freshCorrectionsRef = useRef(0);
  const [loaded, setLoaded] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  const sendCommand = useCallback((command: string, timestamp?: number) => {
    iframeRef.current?.contentWindow?.postMessage(
      timestamp === undefined ? { command } : { command, timestamp },
      "*",
    );
  }, []);

  useEffect(() => {
    freshRef.current = true;
    freshStartedAtRef.current = 0;
    freshCorrectionsRef.current = 0;
    setLoaded(false);
    setPosition(0);
    setDuration(0);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const data = e.data as
        | { type?: string; payload?: EmbedPlayback }
        | undefined;
      if (!data?.type) return;
      if (data.type === "ready") {
        setLoaded(true);
        sendCommand("load_complete_ack");
        // Reset any Spotify resume position while still paused, so
        // pressing play starts at 0:00 instead of jumping in mid-song
        // and being corrected after the fact.
        if (freshRef.current) sendCommand("seek", 0);
        return;
      }
      if (
        (data.type === "playback_update" || data.type === "playback_started") &&
        data.payload
      ) {
        const pos = data.payload.position / 1000;
        const dur = data.payload.duration / 1000;
        if (dur > 0) setDuration(dur);
        // Fresh selection: never jump in mid-song. The resume
        // position was reset on ready (above, while paused); this
        // guard stays armed through the first seconds of playback —
        // a stale first update near 0 doesn't consume it — and any
        // position ahead of the time actually played goes back to
        // 0:00. The slider shows 0 until the start is confirmed.
        if (freshRef.current && dur > 0) {
          if (data.payload.isPaused) {
            setPosition(0);
            return;
          }
          const now = performance.now();
          if (!freshStartedAtRef.current) freshStartedAtRef.current = now;
          const elapsed = (now - freshStartedAtRef.current) / 1000;
          if (pos > elapsed + 2.5 && freshCorrectionsRef.current < 3) {
            freshCorrectionsRef.current += 1;
            freshStartedAtRef.current = now;
            sendCommand("seek", 0);
            setPosition(0);
            return;
          }
          if (pos <= elapsed + 2.5) freshRef.current = false;
          else setPosition(0);
          if (freshRef.current) return;
        }
        setPosition(pos);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [type, id, sendCommand]);

  const seekTo = (seconds: number) => {
    freshRef.current = false;
    sendCommand("seek", seconds);
    setPosition(seconds);
  };
  const sliderMax = duration > 0 ? duration : (knownDurationMs ?? 0) / 1000;
  const isPreviewClip =
    duration > 20 &&
    duration <= 31 &&
    ((knownDurationMs ?? 0) > 45000 ||
      (type !== "track" && type !== "episode"));

  return (
    <div>
      <iframe
        ref={iframeRef}
        src={`https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0&t=0`}
        title={`Spotify player: ${title}`}
        className="w-full rounded-xl border-0"
        style={{ height }}
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        loading="lazy"
        onLoad={() => setLoaded(true)}
      />
      <div className="mt-1 flex items-center gap-1.5">
        <button
          type="button"
          aria-label="Restart from beginning"
          title="Restart from beginning"
          disabled={!loaded}
          onClick={() => seekTo(0)}
          className="shrink-0 rounded-full p-1.5 text-[#b3b3b3] hover:text-white disabled:opacity-40"
        >
          <RotateCcw size={15} />
        </button>
        <div className="min-w-0 flex-1">
          <SeekSlider
            label={`Seek in ${title}`}
            value={position}
            max={sliderMax}
            disabled={!loaded}
            onSeek={seekTo}
          />
        </div>
      </div>
      {isPreviewClip && (
        <p className="mt-0.5 text-[11.5px] leading-snug text-[#8a8a8a]">
          Spotify is playing a 30-second preview here, and preview clips
          start mid-song. Songs from Liked Songs and Search play in full
          from the beginning.
        </p>
      )}
    </div>
  );
}

// ---- Standalone Spotify sign-in (OAuth PKCE) ----
// The standalone copy has no Muse connector, so Brian signs in to
// Spotify once from inside the app. Tokens are kept only in this
// browser on this Mac, keyed to Brian's Mac-and-chOS account, and
// are never bundled or shared with other accounts. In the Muse
// space this never runs (the library syncs through Muse instead).
const SPOTIFY_CLIENT_ID_KEY = "mac-and-chos.spotify.client-id";
const SPOTIFY_PENDING_KEY = "mac-and-chos.spotify.oauth-pending";
const spotifyTokensKey = (email: string) =>
  `mac-and-chos.spotify.tokens:${email.toLowerCase()}`;

function spotifyRedirectUri(): string {
  return `${window.location.origin}/`;
}

function base64Url(bytes: Uint8Array): string {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function hasSpotifyTokens(email: string): boolean {
  try {
    return Boolean(window.localStorage.getItem(spotifyTokensKey(email)));
  } catch {
    return false;
  }
}

export async function startSpotifyConnect(
  clientId: string,
  email: string,
): Promise<void> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const challenge = base64Url(new Uint8Array(digest));
  const state = base64Url(crypto.getRandomValues(new Uint8Array(16)));
  const redirectUri = spotifyRedirectUri();
  window.localStorage.setItem(SPOTIFY_CLIENT_ID_KEY, clientId.trim());
  window.localStorage.setItem(
    SPOTIFY_PENDING_KEY,
    JSON.stringify({ verifier, state, email, clientId: clientId.trim(), redirectUri }),
  );
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId.trim(),
    scope:
      "playlist-read-private playlist-read-collaborative user-library-read user-follow-read user-read-private",
    redirect_uri: redirectUri,
    state,
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`;
}

export async function handleSpotifyOAuthCallback(): Promise<void> {
  try {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state) return;
    const raw = window.localStorage.getItem(SPOTIFY_PENDING_KEY);
    if (!raw) return;
    const pending = JSON.parse(raw) as {
      verifier: string;
      state: string;
      email: string;
      clientId: string;
      redirectUri: string;
    };
    if (pending.state !== state) return;
    window.localStorage.removeItem(SPOTIFY_PENDING_KEY);
    const res = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: pending.redirectUri,
        client_id: pending.clientId,
        code_verifier: pending.verifier,
      }),
    });
    url.searchParams.delete("code");
    url.searchParams.delete("state");
    window.history.replaceState(null, "", url.toString());
    if (!res.ok) return;
    const data = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };
    window.localStorage.setItem(
      spotifyTokensKey(pending.email),
      JSON.stringify({
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? "",
        expiresAt: Date.now() + data.expires_in * 1000,
        clientId: pending.clientId,
      }),
    );
    window.localStorage.setItem("mac-and-chos.spotify.just-connected", "1");
  } catch {
    /* sign-in can be retried from the Connect panel */
  }
}

export function SpotifyApp({ os }: AppProps) {
  const [view, setView] = useState<View>({ kind: "home" });
  const [query, setQuery] = useState("");
  const [searchState, setSearchState] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "error" }
    | { kind: "done"; tracks: Track[]; albums: Album[]; artists: Artist[] }
  >({ kind: "idle" });
  const [albumDetail, setAlbumDetail] = useState<{ album: Album; tracks: Track[] | null } | null>(null);
  const [artistDetail, setArtistDetail] = useState<{
    artist: Artist;
    tracks: Track[] | null;
    albums: Album[];
  } | null>(null);
  const [embed, setEmbed] = useState<EmbedItem | null>(null);
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState("");
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [showQueue, setShowQueue] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<"all" | RealItem["category"]>("all");
  const [libraryQuery, setLibraryQuery] = useState("");
  const [likedQuery, setLikedQuery] = useState("");
  const [collectionTracks, setCollectionTracks] = useState<{
    uri: string;
    tracks: Track[] | null;
  } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [spotifyClientId, setSpotifyClientId] = useState(() => {
    try {
      return window.localStorage.getItem(SPOTIFY_CLIENT_ID_KEY) ?? "";
    } catch {
      return "";
    }
  });

  // Player state
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<"off" | "all" | "one">("off");
  const [muted, setMuted] = useState(false);
  // Full-song playback: individual songs play as full tracks from 0:00
  // (official audio matched server-side), controlled by postMessage.
  // The 30-second preview audio element is only a fallback.
  const [videoId, setVideoId] = useState<string | null>(null);
  const [fullTrack, setFullTrack] = useState(false);
  // The full-song player iframe stays mounted across tracks: loading a
  // new song into the already-running player (loadVideoById) starts far
  // faster than tearing the iframe down and rebuilding it per track.
  // ytMount is only the iframe's initial src / a forced remount.
  const [ytMount, setYtMount] = useState<{ videoId: string; nonce: number; warm?: boolean } | null>(null);
  const ytRef = useRef<HTMLIFrameElement | null>(null);
  const ytFreshRef = useRef(false);
  const ytFreshStartedAtRef = useRef(0);
  const ytFreshCorrectionsRef = useRef(0);
  const ytFreshMutedRef = useRef(false);
  const ytExpectedDurationRef = useRef(0);
  const [previewPending, setPreviewPending] = useState(false);
  const ytEndedRef = useRef(false);
  const ytReadyRef = useRef(false);
  const ytHeardRef = useRef(false);
  const ytInfoSeenRef = useRef(false);
  const pendingVideoRef = useRef<string | null>(null);
  const ytMountRef = useRef(ytMount);
  ytMountRef.current = ytMount;
  const progressRef = useRef(0);
  const progressAtRef = useRef(0);
  const durationRef = useRef(30);
  // Position updates go straight to the seek row (PlayerSeek) via
  // this sink; the app itself never re-renders for playback position.
  const seekSinkRef = useRef<((progress: number, duration: number) => void) | null>(null);
  const emitSeek = useCallback(() => {
    seekSinkRef.current?.(progressRef.current, durationRef.current);
  }, []);
  const pushProgress = useCallback(
    (t: number) => {
      const now = performance.now();
      if (Math.abs(t - progressRef.current) >= 0.9 || now - progressAtRef.current > 900) {
        progressRef.current = t;
        progressAtRef.current = now;
        emitSeek();
      }
    },
    [emitSeek],
  );
  const forceProgress = useCallback(
    (t: number) => {
      progressRef.current = t;
      progressAtRef.current = performance.now();
      emitSeek();
    },
    [emitSeek],
  );
  const pushDuration = useCallback(
    (d: number) => {
      if (Math.abs(d - durationRef.current) > 0.5) {
        durationRef.current = d;
        emitSeek();
      }
    },
    [emitSeek],
  );
  const forceDuration = useCallback(
    (d: number) => {
      durationRef.current = d;
      emitSeek();
    },
    [emitSeek],
  );
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stateRef = useRef({ queue, queueIndex, shuffle, repeat });
  stateRef.current = { queue, queueIndex, shuffle, repeat };

  const current: Track | null = queue[queueIndex] ?? null;
  const volume = Number(os.settings["volume"] ?? 70);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // Persisted library
  const liked = useMemo(
    () => parseJson<Track[]>(os.settings["spotifyLiked"], []),
    [os.settings],
  );
  const savedAlbums = useMemo(
    () => parseJson<Album[]>(os.settings["spotifyAlbums"], []),
    [os.settings],
  );
  const playlists = useMemo(
    () => parseJson<Playlist[]>(os.settings["spotifyPlaylists"], []),
    [os.settings],
  );
  const recent = useMemo(
    () => parseJson<Track[]>(os.settings["spotifyRecent"], []),
    [os.settings],
  );
  const recentSearches = useMemo(
    () => parseJson<string[]>(os.settings["spotifySearches"], []),
    [os.settings],
  );
  const legacyLinks = useMemo(
    () => parseJson<EmbedItem[]>(os.settings["spotifyLibrary"], []),
    [os.settings],
  );

  // Brian's real Spotify library, synced from his connected account.
  // It only shows on Brian's own account — anyone signed in with their
  // own email gets search/playback plus their own likes and playlists
  // (saved to their account), never Brian's library.
  const isOwner = os.isOwner;
  const libraryQueryResult = useQuery({
    queryKey: ["spotify-library", os.accountEmail],
    queryFn: () => api.getSpotifyLibrary({ token: os.sessionToken }),
    enabled: isOwner,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchInterval: (q) => (q.state.data?.status.running ? 5000 : false),
  });
  // Standalone out-of-the-box library: Brian's personal ZIP carries a
  // synced copy of his real library (personal/spotify-library.json,
  // included only in the ZIP sent to him, never in GitHub). The local
  // server serves it at ./api/spotify-library only to Brian's signed-in
  // account, so Spotify opens on his playlists/Liked Songs with no
  // developer app or Client ID step. Playback uses the same
  // full-song-from-0:00 player (and the real Spotify app bridge).
  const bundledQuery = useQuery({
    queryKey: ["spotify-bundled-library", os.accountEmail],
    queryFn: async (): Promise<{
      available: boolean;
      asOf?: string;
      items: RealItem[];
    }> => {
      try {
        const res = await fetch("./api/spotify-library", {
          headers: {
            Accept: "application/json",
            "x-mac-and-chos-token": os.sessionToken,
          },
        });
        if (!res.ok) return { available: false, items: [] };
        const data = (await res.json()) as {
          available?: boolean;
          asOf?: string;
          items?: RealItem[];
        };
        return {
          available: data.available === true && Array.isArray(data.items),
          asOf: data.asOf,
          items: Array.isArray(data.items) ? data.items : [],
        };
      } catch {
        return { available: false, items: [] };
      }
    },
    enabled: os.standalone && isOwner,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const bundledItems = bundledQuery.data?.items ?? [];
  const usingBundled =
    os.standalone &&
    (libraryQueryResult.data?.items.length ?? 0) === 0 &&
    bundledItems.length > 0;
  const realItems: RealItem[] = useMemo(
    () =>
      (libraryQueryResult.data?.items.length ?? 0) > 0
        ? libraryQueryResult.data!.items
        : bundledItems,
    [libraryQueryResult.data, bundledItems],
  );
  const syncStatus = libraryQueryResult.data?.status;
  const usingBundledRef = useRef(usingBundled);
  usingBundledRef.current = usingBundled;
  const realPlaylists = useMemo(() => realItems.filter((i) => i.category === "playlist"), [realItems]);
  const realAlbums = useMemo(() => realItems.filter((i) => i.category === "album"), [realItems]);
  const realArtists = useMemo(() => realItems.filter((i) => i.category === "artist"), [realItems]);
  const realShows = useMemo(() => realItems.filter((i) => i.category === "show"), [realItems]);
  const realAudiobooks = useMemo(() => realItems.filter((i) => i.category === "audiobook"), [realItems]);
  const realLiked = useMemo(() => realItems.filter((i) => i.category === "liked"), [realItems]);
  const libraryLoaded = libraryQueryResult.data !== undefined;
  const syncRunning = Boolean(syncStatus?.running) || syncing;

  const refreshLibrary = useCallback(async () => {
    if (os.standalone && usingBundledRef.current) {
      await bundledQuery.refetch();
      return;
    }
    setSyncing(true);
    try {
      await api.refreshSpotifyLibrary({ token: os.sessionToken });
      await libraryQueryResult.refetch();
    } catch {
      os.notify("Spotify", "Couldn't start the library sync just now.");
    } finally {
      setSyncing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // First open (or a day-old copy) syncs itself; the Refresh button in
  // Your Library does the same on demand.
  const autoSyncRef = useRef(false);
  useEffect(() => {
    if (!isOwner || !libraryLoaded || autoSyncRef.current || syncStatus?.running) return;
    if (os.standalone && (usingBundled || bundledQuery.isLoading)) return;
    const asOf = syncStatus?.asOf ? Date.parse(syncStatus.asOf) : 0;
    if (realItems.length === 0 || Date.now() - asOf > 24 * 60 * 60 * 1000) {
      autoSyncRef.current = true;
      void refreshLibrary();
    }
  }, [isOwner, libraryLoaded, realItems.length, syncStatus, refreshLibrary, os.standalone, usingBundled, bundledQuery.isLoading]);

  const collectionCacheRef = useRef(new Map<string, Track[]>());
  useEffect(() => {
    if (view.kind !== "realItem") return;
    const item = view.item;
    if (
      item.category !== "playlist" &&
      item.category !== "album" &&
      item.category !== "artist"
    )
      return;
    const cachedTracks = collectionCacheRef.current.get(item.uri);
    if (cachedTracks) {
      setCollectionTracks({ uri: item.uri, tracks: cachedTracks });
      return;
    }
    let live = true;
    setCollectionTracks({ uri: item.uri, tracks: null });
    if (item.category === "artist") {
      // Top songs for the artist, so the page leads with full songs
      // instead of Spotify's preview-only embed player.
      searchSongs(item.title, 30)
        .then((songs) => {
          if (!live) return;
          const mine = songs.filter(
            (t) => t.artist.toLowerCase() === item.title.toLowerCase(),
          );
          const tracks = (mine.length ? mine : songs).slice(0, 20);
          collectionCacheRef.current.set(item.uri, tracks);
          setCollectionTracks({ uri: item.uri, tracks });
        })
        .catch(() => {
          if (live) setCollectionTracks({ uri: item.uri, tracks: [] });
        });
      return () => {
        live = false;
      };
    }
    api
      .getCollectionTracks({
        type: item.category,
        id: realId(item),
      })
      .then((res) => {
        if (!live) return;
        const tracks = res.tracks.map((t) => ({
            id: -[...t.spotifyId].reduce(
              (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 100000000,
              11,
            ),
            title: t.title,
            artist: t.artist,
            album: item.category === "album" ? item.title : "",
            art: item.artUrl,
            preview: "",
            durMs: t.durationMs,
            spotifyId: t.spotifyId,
          }));
        if (tracks.length) collectionCacheRef.current.set(item.uri, tracks);
        setCollectionTracks({ uri: item.uri, tracks });
      })
      .catch(() => {
        if (live) setCollectionTracks({ uri: item.uri, tracks: [] });
      });
    return () => {
      live = false;
    };
  }, [view]);

  const openRealItem = (item: RealItem) => {
    audioRef.current?.pause();
    // The full-song player stays mounted across tracks now, so hiding
    // it is not enough — pause it explicitly.
    pendingVideoRef.current = null;
    ytRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func: "pauseVideo", args: [] }),
      "*",
    );
    setVideoId(null);
    setPlaying(false);
    setEmbed(null);
    setView({ kind: "realItem", item });
  };
  const playCollectionInFull = async (item: RealItem) => {
    try {
      let tracks: Track[] = [];
      if (
        collectionTracks?.uri === item.uri &&
        collectionTracks.tracks?.length
      ) {
        tracks = collectionTracks.tracks;
      } else if (item.category === "playlist" || item.category === "album") {
        const res = await api.getCollectionTracks({
          type: item.category,
          id: realId(item),
        });
        tracks = res.tracks.map((t) => ({
          id: -[...t.spotifyId].reduce(
            (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 100000000,
            11,
          ),
          title: t.title,
          artist: t.artist,
          album: item.category === "album" ? item.title : "",
          art: item.artUrl,
          preview: "",
          durMs: t.durationMs,
          spotifyId: t.spotifyId,
        }));
        if (tracks.length === 0 && item.category === "album") {
          const albums = await searchAlbums(`${item.subtitle} ${item.title}`, 6);
          const match =
            albums.find(
              (a) => a.artist.toLowerCase() === item.subtitle.toLowerCase(),
            ) ?? albums[0];
          if (match) tracks = await albumTracks(match.id);
        }
      } else if (item.category === "artist") {
        const songs = await searchSongs(item.title, 30);
        const mine = songs.filter(
          (t) => t.artist.toLowerCase() === item.title.toLowerCase(),
        );
        tracks = (mine.length ? mine : songs).slice(0, 20);
      }
      if (tracks.length === 0) throw new Error("none");
      playQueue(tracks);
    } catch {
      os.notify("Spotify", `Couldn't load the songs for “${item.title}” just now.`);
    }
  };

  const likedToTrack = (item: RealItem): Track => ({
    // Negative hash id so it can never collide with catalog track ids.
    id: -[...item.uri].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 100000000, 7),
    title: item.title,
    artist: item.subtitle,
    album: "",
    art: item.artUrl,
    preview: "",
    durMs: item.durationMs,
    spotifyId: realId(item),
  });

  const save = useCallback(
    (key: string, value: unknown) => os.setSetting(key, JSON.stringify(value)),
    [os],
  );

  const isLiked = (t: Track) => liked.some((x) => x.id === t.id);
  const toggleLike = (t: Track) => {
    if (isLiked(t)) save("spotifyLiked", liked.filter((x) => x.id !== t.id));
    else {
      save("spotifyLiked", [t, ...liked].slice(0, 300));
      os.notify("Spotify", `Added “${t.title}” to Liked Songs.`);
    }
  };
  const isAlbumSaved = (a: Album) => savedAlbums.some((x) => x.id === a.id);
  const toggleAlbumSaved = (a: Album) => {
    if (isAlbumSaved(a)) save("spotifyAlbums", savedAlbums.filter((x) => x.id !== a.id));
    else {
      save("spotifyAlbums", [a, ...savedAlbums].slice(0, 100));
      os.notify("Spotify", `Saved “${a.title}” to Your Library.`);
    }
  };

  const createPlaylist = (name: string, firstTrack?: Track): Playlist => {
    const pl: Playlist = {
      id: `pl-${Date.now()}`,
      name: name.trim() || "My Playlist",
      tracks: firstTrack ? [firstTrack] : [],
    };
    save("spotifyPlaylists", [pl, ...playlists]);
    os.notify("Spotify", `Created playlist “${pl.name}”.`);
    return pl;
  };
  const addToPlaylist = (playlistId: string, track: Track) => {
    save(
      "spotifyPlaylists",
      playlists.map((p) =>
        p.id === playlistId && !p.tracks.some((t) => t.id === track.id)
          ? { ...p, tracks: [...p.tracks, track] }
          : p,
      ),
    );
    const pl = playlists.find((p) => p.id === playlistId);
    os.notify("Spotify", `Added “${track.title}” to ${pl?.name ?? "playlist"}.`);
    setMenuFor(null);
  };

  // ---- playback engine ----
  // Individual songs play in full from 0:00: the server matches the
  // song to its official audio and the player bar drives that player
  // directly (play/pause/seek/volume via postMessage, position from
  // its own state messages, so the slider always shows the truth).
  // The 30-second preview clip (which starts mid-song) is only a
  // fallback when no full version can be found.
  const [buffering, setBuffering] = useState(false);
  const playSeqRef = useRef(0);
  // Full-song matches are remembered across sessions (localStorage) and
  // on the server, so a song that has played before starts with no
  // search at all. Upcoming queue songs and songs under the pointer are
  // resolved ahead of time (prefetch), so Next/skip/tap rarely waits.
  const fullTrackCacheRef = useRef<Map<string, string | null> | null>(null);
  const negativeAtRef = useRef(new Map<string, number>());
  // Same normalization the server uses, so the same song reached from
  // Liked Songs, a playlist, or search (durations a second apart,
  // "feat." suffixes, extra artists) hits one cache entry.
  const trackCacheKey = useCallback((t: Track) => {
    const norm = (v: string) =>
      v.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    const title = t.title
      .replace(/\s*[\[(](feat\.?|featuring|with)\s[^)\]]*[)\]]/gi, "")
      .replace(/\s*-\s*(single|ep|remaster(ed)?(\s+\d{4})?|[^\-]*version)$/i, "");
    const artist = t.artist.split(",")[0] ?? "";
    const bucket = t.durMs > 0 ? Math.round(t.durMs / 10000) : 0;
    return `${norm(artist)}|${norm(title)}|${bucket}`;
  }, []);
  if (fullTrackCacheRef.current === null) {
    const map = new Map<string, string | null>();
    try {
      const raw2 = window.localStorage.getItem("macos-vm:full-track-cache:v2");
      if (raw2) {
        const rows = JSON.parse(raw2) as [string, string | null, number][];
        for (const [k, v, at] of rows) {
          if (!k) continue;
          if (v) map.set(k, v);
          else if (Date.now() - at < 30 * 60 * 1000) {
            map.set(k, null);
            negativeAtRef.current.set(k, at);
          }
        }
      } else {
        const raw = window.localStorage.getItem("macos-vm:full-track-cache:v1");
        const pairs = raw ? (JSON.parse(raw) as [string, string][]) : [];
        for (const [k, v] of pairs) {
          if (!k || !v) continue;
          const cut = k.lastIndexOf("|");
          const dur = Number(k.slice(cut + 1));
          const [artist = "", title = ""] = k.slice(0, cut).split("|");
          map.set(
            trackCacheKey({ artist, title, durMs: Number.isFinite(dur) ? dur : 0 } as Track),
            v,
          );
        }
      }
    } catch {
      /* storage unavailable; session cache still works */
    }
    fullTrackCacheRef.current = map;
  }
  const fullTrackInflightRef = useRef(new Map<string, { promise: Promise<string | null>; urgent: boolean }>());
  const persistFullTrackCache = useCallback(() => {
    try {
      const rows = [...fullTrackCacheRef.current!.entries()].map(
        ([k, v]) => [k, v, v ? Date.now() : (negativeAtRef.current.get(k) ?? Date.now())] as const,
      );
      window.localStorage.setItem(
        "macos-vm:full-track-cache:v2",
        JSON.stringify(rows.slice(-600)),
      );
    } catch {
      /* ignore */
    }
  }, []);
  // Warm player: mount the full-song iframe (paused, hidden) as soon
  // as any match is known, so the first tap loads into a running
  // player instead of building the YouTube player from scratch after
  // the tap (that build alone measured ~1s+ before any audio). The
  // mount is delayed a beat so the library and cover art paint first;
  // a tap before it fires mounts the player directly.
  const warmTimerRef = useRef<number | null>(null);
  const warmPlayer = useCallback((videoId: string) => {
    if (ytMountRef.current || warmTimerRef.current !== null) return;
    warmTimerRef.current = window.setTimeout(() => {
      warmTimerRef.current = null;
      setYtMount((prev) => prev ?? { videoId, nonce: 1, warm: true });
    }, 600);
  }, []);
  useEffect(() => {
    for (const v of fullTrackCacheRef.current!.values()) {
      if (v) {
        warmPlayer(v);
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rememberMatch = useCallback(
    (key: string, matched: string | null, urgent: boolean) => {
      // A prefetch miss is not remembered: the tap that follows still
      // gets the full multi-query search instead of a cached "no".
      if (matched) {
        fullTrackCacheRef.current!.set(key, matched);
        warmPlayer(matched);
      } else if (urgent) {
        fullTrackCacheRef.current!.set(key, null);
        negativeAtRef.current.set(key, Date.now());
      } else {
        return;
      }
      persistFullTrackCache();
    },
    [persistFullTrackCache, warmPlayer],
  );
  // urgent=true is a tap on Play: full search, right now, ahead of any
  // prefetch work. Prefetches go through the batch queue below.
  const resolveFullTrack = useCallback(
    async (track: Track, urgent = false, force = false): Promise<string | null> => {
      const cache = fullTrackCacheRef.current!;
      const key = trackCacheKey(track);
      const cached = cache.get(key);
      if (cached) return cached;
      if (cached === null && force) {
        cache.delete(key);
        negativeAtRef.current.delete(key);
      } else if (cached === null) {
        const at = negativeAtRef.current.get(key) ?? 0;
        if (Date.now() - at < 30 * 60 * 1000) return null;
        cache.delete(key);
        negativeAtRef.current.delete(key);
      }
      const inflight = fullTrackInflightRef.current.get(key);
      if (inflight) {
        const joined = await inflight.promise;
        if (joined || !urgent || inflight.urgent) return joined;
        // Joined a prefetch that missed: fall through to the full
        // search rather than giving up on the tap.
      }
      if (!urgent) {
        prefetchTrackRef.current(track);
        return fullTrackInflightRef.current.get(key)?.promise ?? null;
      }
      const promise = api
        .findFullTrack({
          title: track.title,
          artist: track.artist,
          durationMs: track.durMs,
          prefetch: false,
          retry: force,
        })
        .then((res) => {
          const matched = res.ok ? res.videoId : null;
          rememberMatch(key, matched, true);
          return matched;
        })
        .catch(() => null)
        .finally(() => fullTrackInflightRef.current.delete(key));
      fullTrackInflightRef.current.set(key, { promise, urgent: true });
      return promise;
    },
    [trackCacheKey, rememberMatch],
  );
  // Prefetch queue: visible-list songs collect for a beat, then ONE
  // batch request resolves them server-side (one search per song,
  // capped parallelism) instead of a dozen individual requests
  // competing with the tap, the art, and the library.
  const prefetchPendingRef = useRef(new Map<string, Track>());
  const prefetchTimerRef = useRef<number | null>(null);
  const prefetchBatchesRef = useRef(0);
  const flushPrefetchRef = useRef<() => void>(() => {});
  flushPrefetchRef.current = () => {
    prefetchTimerRef.current = null;
    if (prefetchBatchesRef.current >= 2 || prefetchPendingRef.current.size === 0)
      return;
    const batch = [...prefetchPendingRef.current.entries()].slice(0, 16);
    for (const [key] of batch) prefetchPendingRef.current.delete(key);
    const resolvers = new Map<string, (v: string | null) => void>();
    for (const [key] of batch) {
      const promise = new Promise<string | null>((resolve) => {
        resolvers.set(key, resolve);
      });
      fullTrackInflightRef.current.set(key, { promise, urgent: false });
    }
    prefetchBatchesRef.current += 1;
    api
      .findFullTracks({
        tracks: batch.map(([, t]) => ({
          title: t.title,
          artist: t.artist,
          durationMs: t.durMs,
        })),
      })
      .then((res) => {
        batch.forEach(([key], i) => {
          const matched = res.results[i]?.ok ? res.results[i]!.videoId : null;
          rememberMatch(key, matched, false);
          resolvers.get(key)?.(matched);
        });
      })
      .catch(() => {
        for (const [key] of batch) resolvers.get(key)?.(null);
      })
      .finally(() => {
        prefetchBatchesRef.current -= 1;
        for (const [key] of batch) {
          if (!fullTrackInflightRef.current.get(key)?.urgent)
            fullTrackInflightRef.current.delete(key);
        }
        if (prefetchPendingRef.current.size > 0) flushPrefetchRef.current();
      });
  };
  const prefetchTrack = useCallback(
    (track: Track | undefined) => {
      if (!track) return;
      const key = trackCacheKey(track);
      if (
        fullTrackCacheRef.current!.has(key) ||
        fullTrackInflightRef.current.has(key) ||
        prefetchPendingRef.current.has(key)
      )
        return;
      prefetchPendingRef.current.set(key, track);
      if (prefetchPendingRef.current.size >= 16) flushPrefetchRef.current();
      else if (prefetchTimerRef.current === null)
        prefetchTimerRef.current = window.setTimeout(
          () => flushPrefetchRef.current(),
          200,
        );
    },
    [trackCacheKey],
  );
  const prefetchTrackRef = useRef(prefetchTrack);
  prefetchTrackRef.current = prefetchTrack;
  const prefetchList = useCallback(
    (tracks: Track[], count = 12) => {
      for (const t of tracks.slice(0, count)) prefetchTrack(t);
    },
    [prefetchTrack],
  );
  const prefetchUpcoming = useCallback(
    (tracks: Track[], index: number) => {
      prefetchTrack(tracks[index + 1]);
      prefetchTrack(tracks[index + 2]);
      prefetchTrack(tracks[index + 3]);
    },
    [prefetchTrack],
  );

  // Hover prefetch with intent: sweeping the pointer down a list
  // while scrolling must not queue a search per row. Resting on a
  // row for a beat (or pressing it) resolves that song.
  const hoverTimerRef = useRef<number | null>(null);
  const hoverPrefetch = useCallback(
    (track: Track) => {
      if (hoverTimerRef.current !== null)
        window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        prefetchTrack(track);
      }, 150);
    },
    [prefetchTrack],
  );

  const ytCommand = useCallback((func: string, args: unknown[] = []) => {
    ytRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "*",
    );
  }, []);

  const advanceQueue = useCallback(() => {
    const st = stateRef.current;
    if (st.repeat === "one") {
      void playTrackAtRef.current(st.queue, st.queueIndex);
      return;
    }
    let next = st.queueIndex + 1;
    if (st.shuffle && st.queue.length > 1) {
      do {
        next = Math.floor(Math.random() * st.queue.length);
      } while (next === st.queueIndex);
    }
    if (next >= st.queue.length) {
      if (st.repeat === "all" && st.queue.length > 0) next = 0;
      else {
        setPlaying(false);
        forceProgress(0);
        return;
      }
    }
    void playTrackAtRef.current(st.queue, next);
  }, []);
  const advanceRef = useRef(advanceQueue);
  advanceRef.current = advanceQueue;

  // Position/state messages from the full-song player.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!ytRef.current || e.source !== ytRef.current.contentWindow) return;
      let data: { event?: string; info?: Record<string, unknown> } | null = null;
      try {
        data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (!data) return;
      if (data.event === "onReady") {
        ytReadyRef.current = true;
        const pending = pendingVideoRef.current;
        if (pending && (ytMountRef.current?.warm || ytMountRef.current?.videoId !== pending)) {
          if (ytFreshMutedRef.current) ytCommand("setVolume", [0]);
          ytCommand("loadVideoById", [{ videoId: pending, startSeconds: 0, suggestedQuality: "small" }]);
          ytCommand("seekTo", [0, true]);
        }
        return;
      }
      if (data.event !== "infoDelivery" || !data.info) return;
      ytReadyRef.current = true;
      ytInfoSeenRef.current = true;
      const info = data.info;
      const currentTime = Number(info.currentTime ?? NaN);
      const dur = Number(info.duration ?? NaN);
      const playerState = Number(info.playerState ?? NaN);
      // While a fresh song is starting, updates from the previous
      // song (different duration, mid-song position) are stale: they
      // must not move the slider or consume the start-at-0 guard.
      const expected = ytExpectedDurationRef.current;
      const staleFresh =
        ytFreshRef.current &&
        expected > 0 &&
        Number.isFinite(dur) &&
        dur > 0 &&
        Math.abs(dur - expected) > 20;
      if (!staleFresh && Number.isFinite(dur) && dur > 0) pushDuration(dur);
      if (playerState === 1 || playerState === 3) ytHeardRef.current = true;
      if (playerState === 1) {
        setPlaying(true);
        setBuffering(false);
        if (ytFreshRef.current && Number.isFinite(currentTime)) {
          // Never jump in in the middle: the player stays muted
          // until its position confirms the song really started at
          // 0:00. Any position ahead of the time actually played
          // (a resume position) seeks back to 0 while still muted,
          // so the mid-song part is never heard.
          const now = performance.now();
          if (!ytFreshStartedAtRef.current) ytFreshStartedAtRef.current = now;
          const elapsed = (now - ytFreshStartedAtRef.current) / 1000;
          if (!staleFresh && currentTime > elapsed + 2.5 && ytFreshCorrectionsRef.current < 3) {
            ytFreshCorrectionsRef.current += 1;
            ytFreshStartedAtRef.current = now;
            ytCommand("seekTo", [0, true]);
            forceProgress(0);
            return;
          }
          if (!staleFresh && currentTime <= elapsed + 2.5) {
            ytFreshRef.current = false;
            if (ytFreshMutedRef.current) {
              ytFreshMutedRef.current = false;
              ytCommand("setVolume", [mutedRef.current ? 0 : volumeRef.current]);
            }
            pushProgress(currentTime);
          } else {
            forceProgress(0);
          }
          return;
        }
        if (Number.isFinite(currentTime)) pushProgress(currentTime);
      } else if (playerState === 2) {
        setPlaying(false);
        setBuffering(false);
      } else if (playerState === 3) {
        setBuffering(true);
      } else if (playerState === 0 && !ytEndedRef.current) {
        ytEndedRef.current = true;
        setPlaying(false);
        advanceRef.current();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [ytCommand, pushProgress, pushDuration]);

  // Handshake so the player starts sending position updates, plus one
  // autoplay attempt (the click that chose the song may be a moment
  // old by the time the match comes back; if the browser still blocks
  // it, the big play button starts it).
  useEffect(() => {
    if (!videoId) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      ytRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
        "*",
      );
      const pending = pendingVideoRef.current;
      if (pending && !ytInfoSeenRef.current && ytReadyRef.current && (tries === 2 || tries === 6)) {
        // The load command raced the player's startup; send it again,
        // still muted and pinned to 0:00 until the start confirms.
        if (ytFreshMutedRef.current) ytCommand("setVolume", [0]);
        ytCommand("loadVideoById", [{ videoId: pending, startSeconds: 0, suggestedQuality: "small" }]);
        ytCommand("seekTo", [0, true]);
      } else if ((tries === 2 || tries === 5) && !ytHeardRef.current && pending) {
        // Nudge autoplay quickly, but only until the player answers —
        // never fight a pause the user just pressed.
        ytCommand("playVideo");
      }
      if (tries >= 20 || ytHeardRef.current) window.clearInterval(timer);
    }, 100);
    return () => window.clearInterval(timer);
  }, [videoId, ytCommand]);

  const getAudio = useCallback(() => {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = "auto";
      audio.addEventListener("play", () => setPlaying(true));
      audio.addEventListener("pause", () => setPlaying(false));
      audio.addEventListener("playing", () => {
        setPlaying(true);
        setBuffering(false);
      });
      audio.addEventListener("waiting", () => setBuffering(true));
      audio.addEventListener("canplay", () => setBuffering(false));
      audio.addEventListener("timeupdate", () =>
        pushProgress(audio.currentTime),
      );
      audio.addEventListener("loadedmetadata", () =>
        pushDuration(audio.duration || 30),
      );
      audio.addEventListener("ended", () => advanceRef.current());
      audioRef.current = audio;
    }
    return audioRef.current;
  }, [pushProgress, pushDuration]);

  // Bookkeeping saves (recent list) are deferred: setSetting
  // re-renders the desktop and posts to the server, and neither
  // should compete with starting the audio the user just tapped.
  const recentTimerRef = useRef<number | null>(null);
  const saveRecentSoon = useCallback(
    (track: Track) => {
      if (recentTimerRef.current !== null)
        window.clearTimeout(recentTimerRef.current);
      recentTimerRef.current = window.setTimeout(() => {
        recentTimerRef.current = null;
        const nextRecent = [track, ...recent.filter((r) => r.id !== track.id)].slice(0, 20);
        save("spotifyRecent", nextRecent);
      }, 1500);
    },
    [recent, save],
  );

  const playTrackAt = useCallback(
    async (tracks: Track[], index: number) => {
      const track = tracks[index];
      if (!track) return;
      const seq = ++playSeqRef.current;
      const audio = getAudio();
      audio.pause();
      ytCommand("pauseVideo"); // the player stays mounted; stop the old song
      setQueue(tracks);
      setQueueIndex(index);
      progressRef.current = 0;
      forceProgress(0);
      durationRef.current = track.durMs > 0 ? track.durMs / 1000 : 30;
      forceDuration(durationRef.current);
      setEmbed(null);
      setVideoId(null);
      setFullTrack(false);
      setPreviewPending(false);
      setPlaying(false);
      setBuffering(true);
      ytFreshRef.current = true;
      ytFreshStartedAtRef.current = 0;
      ytFreshCorrectionsRef.current = 0;
      ytFreshMutedRef.current = true;
      ytExpectedDurationRef.current = track.durMs > 0 ? track.durMs / 1000 : 0;
      ytEndedRef.current = false;
      ytHeardRef.current = false;
      ytInfoSeenRef.current = false;
      pendingVideoRef.current = null;

      // Full song first — usually already resolved by the cache or by
      // prefetching while the previous song played / the pointer hovered.
      let matched = await resolveFullTrack(track, true);
      if (playSeqRef.current !== seq) return; // superseded by a newer tap
      if (!matched) {
        // One forced retry before giving up on the full song: a
        // transient search failure or a remembered miss must not
        // drop straight to a mid-song preview clip.
        await new Promise((r) => window.setTimeout(r, 600));
        if (playSeqRef.current !== seq) return;
        matched = await resolveFullTrack(track, true, true);
        if (playSeqRef.current !== seq) return;
      }
      if (matched) {
        setFullTrack(true);
        setVideoId(matched);
        pendingVideoRef.current = matched;
        if (ytMountRef.current && ytRef.current) {
          // Fast path: load into the already-running (warmed) player
          // instead of rebuilding the iframe from scratch. If it is
          // still starting up, onReady/handshake sends the load.
          // Muted until the position confirms a 0:00 start, so a
          // resume position is never heard mid-song.
          ytCommand("setVolume", [0]);
          if (ytReadyRef.current) {
            ytCommand("loadVideoById", [{ videoId: matched, startSeconds: 0, suggestedQuality: "small" }]);
            ytCommand("seekTo", [0, true]);
            ytCommand("playVideo");
          }
          // Watchdog: if the running player never answers, rebuild it.
          window.setTimeout(() => {
            if (playSeqRef.current === seq && !ytHeardRef.current && !ytInfoSeenRef.current) {
              ytReadyRef.current = false;
              setYtMount({ videoId: matched, nonce: Date.now() });
            }
          }, 2800);
        } else {
          setYtMount({ videoId: matched, nonce: Date.now() });
        }
        prefetchUpcoming(tracks, index);
        saveRecentSoon(track);
        return;
      }

      // No full version found. A 30-second preview clip starts
      // mid-song, so it never autoplays as if it were the song:
      // the player bar says so plainly and waits for an explicit
      // tap on "Play 30-second preview".
      ytFreshMutedRef.current = false;
      ytCommand("setVolume", [muted ? 0 : volume]);
      if (track.preview) {
        setBuffering(false);
        setPlaying(false);
        setPreviewPending(true);
        forceProgress(0);
        forceDuration(30);
        os.notify(
          "Spotify",
          `Couldn't find the full version of “${track.title}”. Only a 30-second preview exists, and it starts mid-song — it won't play unless you tap Play preview.`,
        );
        prefetchUpcoming(tracks, index);
        saveRecentSoon(track);
        return;
      }
      if (playSeqRef.current !== seq) return;
      setBuffering(false);
      setPlaying(false);
      if (track.spotifyId) {
        setEmbed({
          type: "track",
          id: track.spotifyId,
          title: track.title,
          subtitle: track.artist,
          durationMs: track.durMs,
          nonce: Date.now(),
        });
        os.notify("Spotify", `Couldn't find the full version of “${track.title}”, so here's Spotify's player.`);
      } else {
        os.notify("Spotify", `Couldn't play “${track.title}” just now.`);
      }
    },
    // recent/save/volume/muted/os read at call time; queue state via ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getAudio, recent, volume, muted, ytCommand, resolveFullTrack, prefetchUpcoming],
  );
  const playTrackAtRef = useRef(playTrackAt);
  playTrackAtRef.current = playTrackAt;

  const playQueue = (tracks: Track[], start = 0, shuffleFirst = false) => {
    if (tracks.length === 0) return;
    if (shuffleFirst) {
      setShuffle(true);
      playTrackAt(tracks, Math.floor(Math.random() * tracks.length));
    } else {
      playTrackAt(tracks, start);
    }
  };

  // Warm the likely first tap: the first song of a playlist/album/artist
  // page as soon as its list loads, and the top Liked Song once the
  // library arrives. One lookup each, cached after that.
  useEffect(() => {
    if (collectionTracks?.tracks?.length) prefetchList(collectionTracks.tracks);
  }, [collectionTracks, prefetchList]);
  useEffect(() => {
    if (albumDetail?.tracks?.length) prefetchList(albumDetail.tracks);
  }, [albumDetail, prefetchList]);
  useEffect(() => {
    if (artistDetail?.tracks?.length) prefetchList(artistDetail.tracks);
  }, [artistDetail, prefetchList]);
  useEffect(() => {
    if (searchState.kind === "done") prefetchList(searchState.tracks, 8);
  }, [searchState, prefetchList]);
  const warmedLikedRef = useRef(false);
  useEffect(() => {
    if (warmedLikedRef.current || realLiked.length === 0) return;
    warmedLikedRef.current = true;
    // First screen of Liked Songs + recent, resolved in the
    // background as one batch so tapping any of them starts with no
    // search. Delayed a beat so the library and cover art load
    // first instead of competing with a dozen searches.
    window.setTimeout(() => {
      prefetchList(realLiked.slice(0, 12).map(likedToTrack));
      prefetchList(recent, 6);
    }, 1500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realLiked.length, prefetchList]);

  const startPreview = useCallback(async () => {
    const track = stateRef.current.queue[stateRef.current.queueIndex];
    if (!track?.preview) return;
    const audio = getAudio();
    setPreviewPending(false);
    setBuffering(true);
    try {
      const url = await mediaBlobUrl(track.preview);
      if (audio.src !== url) audio.src = url;
      else audio.load();
      audio.volume = mutedRef.current ? 0 : volumeRef.current / 100;
      forceDuration(30);
      try {
        audio.currentTime = 0;
      } catch {
        /* reset again after play() */
      }
      forceProgress(0);
      await audio.play();
      if (audio.currentTime > 0.25) {
        audio.currentTime = 0;
        forceProgress(0);
      }
    } catch {
      setBuffering(false);
      os.notify("Spotify", `Couldn't play the preview of “${track.title}” just now.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAudio]);

  const seekTo = (seconds: number) => {
    const target = Math.max(0, seconds);
    if (videoId) {
      ytFreshRef.current = false;
      if (ytFreshMutedRef.current) {
        ytFreshMutedRef.current = false;
        ytCommand("setVolume", [muted ? 0 : volume]);
      }
      ytCommand("seekTo", [target, true]);
    } else if (audioRef.current) {
      audioRef.current.currentTime = target;
    }
    progressRef.current = target;
    forceProgress(target);
  };
  const togglePlay = () => {
    if (!current) return;
    if (previewPending) {
      void startPreview();
      return;
    }
    if (videoId) {
      if (playing) {
        pendingVideoRef.current = null;
        ytCommand("pauseVideo");
        setPlaying(false);
      } else {
        ytCommand("playVideo");
        setPlaying(true);
      }
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause(); // 'pause' event flips the icon
    } else {
      void audio.play().catch(() => {
        // Source may have been dropped; reload the current track.
        void playTrackAt(queue, queueIndex);
      });
    }
  };
  const nextTrack = () => {
    if (queue.length === 0) return;
    let next = queueIndex + 1;
    if (shuffle && queue.length > 1) {
      do {
        next = Math.floor(Math.random() * queue.length);
      } while (next === queueIndex);
    }
    if (next >= queue.length) next = 0;
    playTrackAt(queue, next);
  };
  const prevTrack = () => {
    if (progressRef.current > 3) {
      seekTo(0);
      return;
    }
    if (queue.length === 0) return;
    playTrackAt(queue, (queueIndex - 1 + queue.length) % queue.length);
  };

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = muted ? 0 : volume / 100;
    // A fresh song stays muted until its 0:00 start is confirmed.
    if (!ytFreshMutedRef.current) ytCommand("setVolume", [muted ? 0 : volume]);
  }, [volume, muted, videoId, ytCommand]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
    },
    [],
  );

  // ---- navigation / data ----
  const openAlbum = async (album: Album) => {
    setView({ kind: "album", album });
    setAlbumDetail({ album, tracks: null });
    try {
      const tracks = await albumTracks(album.id);
      setAlbumDetail({ album, tracks });
    } catch {
      setAlbumDetail({ album, tracks: [] });
    }
  };

  const openArtist = async (artist: Artist) => {
    setView({ kind: "artist", artist });
    setArtistDetail({ artist, tracks: null, albums: [] });
    try {
      const [songs, albums] = await Promise.all([
        searchSongs(artist.name, 30),
        artistAlbums(artist.id).catch(() => [] as Album[]),
      ]);
      const top = songs
        .filter((t) => t.artistId === artist.id || t.artist === artist.name)
        .slice(0, 10);
      setArtistDetail({ artist, tracks: top.length ? top : songs.slice(0, 10), albums });
    } catch {
      setArtistDetail({ artist, tracks: [], albums: [] });
    }
  };

  const runSearch = async (raw: string) => {
    const q = raw.trim();
    if (!q) return;
    setQuery(q);
    setView({ kind: "search" });
    setSearchState({ kind: "loading" });
    save(
      "spotifySearches",
      [q, ...recentSearches.filter((s) => s !== q)].slice(0, 8),
    );
    try {
      const [tracks, albums, artists] = await Promise.all([
        searchSongs(q, 25),
        searchAlbums(q, 12),
        searchArtists(q).catch(() => [] as Artist[]),
      ]);
      setSearchState({ kind: "done", tracks, albums, artists });
    } catch {
      setSearchState({ kind: "error" });
    }
  };

  const playPaste = async () => {
    const s = paste.trim();
    const m =
      s.match(/open\.spotify\.com\/(?:intl-[\w-]+\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]+)/) ??
      s.match(/^spotify:(track|album|playlist|artist|episode|show):([A-Za-z0-9]+)$/);
    if (!m) {
      setPasteError("That doesn't look like a Spotify link. Copy one from Spotify's Share menu.");
      return;
    }
    setPasteError("");
    setPaste("");
    audioRef.current?.pause();
    setVideoId(null);
    setPlaying(false);
    const item: EmbedItem = { type: m[1]!, id: m[2]!, title: "Spotify link", subtitle: m[1]!, nonce: Date.now() };
    setEmbed(item);
    try {
      const res = await fetch(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/${item.type}/${item.id}`)}`,
      );
      const data = (await res.json()) as { title?: string };
      if (data.title) setEmbed({ ...item, title: data.title });
    } catch {
      /* keep generic title */
    }
  };

  // ---- Raven commands ----
  // "Play Taylor Swift", "pause", "next song", "shuffle my Liked
  // Songs" from the Muse chat / Siri call land here and really play.
  const playQuery = async (query: string, shuffleFirst: boolean) => {
    setQuery(query);
    setView({ kind: "search" });
    setSearchState({ kind: "loading" });
    try {
      const [tracks, albums, artists] = await Promise.all([
        searchSongs(query, 25),
        searchAlbums(query, 12).catch(() => [] as Album[]),
        searchArtists(query).catch(() => [] as Artist[]),
      ]);
      setSearchState({ kind: "done", tracks, albums, artists });
      if (tracks.length === 0) {
        os.notify("Spotify", `Couldn't find anything for “${query}”.`);
        return;
      }
      // Best match first: exact title, then exact artist, then the
      // catalog's own order.
      const q = query.toLowerCase();
      const score = (t: Track) =>
        (t.title.toLowerCase() === q ? 4 : 0) +
        (t.artist.toLowerCase() === q ? 3 : 0) +
        (t.title.toLowerCase().includes(q) ? 2 : 0) +
        (t.artist.toLowerCase().includes(q) ? 1 : 0);
      const ordered = [...tracks].sort((a, b) => score(b) - score(a));
      playQueue(ordered, 0, shuffleFirst);
      const first = ordered[0];
      if (first)
        os.notify("Spotify", `Playing “${first.title}” by ${first.artist}.`);
    } catch {
      setSearchState({ kind: "error" });
      os.notify("Spotify", `Couldn't search for “${query}” just now.`);
    }
  };

  useAppCommand(os, "spotify", (cmd) => {
    switch (cmd.action) {
      case "play":
        if (cmd.query) void playQuery(cmd.query, Boolean(cmd.shuffle));
        break;
      case "search":
        if (cmd.query) void runSearch(cmd.query);
        break;
      case "playLiked": {
        const tracks = realLiked.length
          ? realLiked.map(likedToTrack)
          : liked;
        if (tracks.length === 0) {
          os.notify("Spotify", "No Liked Songs here yet to play.");
          break;
        }
        setView({ kind: "liked" });
        playQueue(tracks, 0, cmd.shuffle !== false);
        os.notify("Spotify", "Playing your Liked Songs.");
        break;
      }
      case "playPlaylist": {
        const name = (cmd.query ?? "").toLowerCase();
        const real = realPlaylists.find(
          (p) =>
            p.title.toLowerCase() === name ||
            p.title.toLowerCase().includes(name),
        );
        if (real) {
          setView({ kind: "realItem", item: real });
          void playCollectionInFull(real);
          os.notify("Spotify", `Playing playlist “${real.title}”.`);
          break;
        }
        const local = playlists.find(
          (p) =>
            p.name.toLowerCase() === name ||
            p.name.toLowerCase().includes(name),
        );
        if (local && local.tracks.length) {
          playQueue(local.tracks, 0, Boolean(cmd.shuffle));
          os.notify("Spotify", `Playing playlist “${local.name}”.`);
          break;
        }
        if (cmd.query) void playQuery(cmd.query, Boolean(cmd.shuffle));
        break;
      }
      case "playSomething": {
        if (realLiked.length) {
          playQueue(realLiked.map(likedToTrack), 0, true);
          os.notify("Spotify", "Shuffling your Liked Songs.");
        } else if (recent.length) {
          playQueue(recent, 0, true);
          os.notify("Spotify", "Playing your recent songs.");
        } else {
          void playQuery("top hits", true);
        }
        break;
      }
      case "pause":
        if (playing) togglePlay();
        break;
      case "resume":
        if (current && !playing) togglePlay();
        else if (!current) void playQuery("top hits", true);
        break;
      case "next":
        nextTrack();
        break;
      case "previous":
        prevTrack();
        break;
      case "shuffle":
        setShuffle((s) => !s);
        os.notify("Spotify", shuffle ? "Shuffle off." : "Shuffle on.");
        break;
      default:
        break;
    }
  });

  // Let Raven answer "what's playing?" without opening Spotify.
  const nowPlayingKey = current ? `${current.id}:${playing}` : "";
  useEffect(() => {
    const timer = window.setTimeout(() => {
      os.setSetting(
        "app.spotify.nowPlaying",
        current
          ? JSON.stringify({
              title: current.title,
              artist: current.artist,
              playing,
            })
          : "",
      );
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowPlayingKey]);

  const fmt = (sec: number) =>
    `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
  const fmtMs = (ms: number) => (ms ? fmt(ms / 1000) : "");

  const addMenu = (track: Track) =>
    menuFor === track.id ? (
      <div className="absolute right-0 top-full z-30 mt-1 w-52 rounded-lg bg-[#282828] p-1 shadow-2xl ring-1 ring-white/10">
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[13px] text-white hover:bg-white/10"
          onClick={() => {
            setQueue((q) => (q.length ? [...q.slice(0, queueIndex + 1), track, ...q.slice(queueIndex + 1)] : [track]));
            os.notify("Spotify", `“${track.title}” will play next.`);
            setMenuFor(null);
          }}
        >
          <ListPlus size={15} /> Play next
        </button>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[13px] text-white hover:bg-white/10"
          onClick={() => toggleLike(track)}
        >
          <Heart size={15} fill={isLiked(track) ? "#1ed760" : "none"} color={isLiked(track) ? "#1ed760" : "currentColor"} />
          {isLiked(track) ? "Remove from Liked Songs" : "Add to Liked Songs"}
        </button>
        <div className="mx-2 my-1 h-px bg-white/10" />
        <p className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-[#8a8a8a]">
          Add to playlist
        </p>
        {playlists.map((p) => (
          <button
            key={p.id}
            type="button"
            className="w-full truncate rounded px-2.5 py-1.5 text-left text-[13px] text-white hover:bg-white/10"
            onClick={() => addToPlaylist(p.id, track)}
          >
            {p.name}
          </button>
        ))}
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[13px] text-white hover:bg-white/10"
          onClick={() => {
            createPlaylist(`My Playlist #${playlists.length + 1}`, track);
            setMenuFor(null);
          }}
        >
          <Plus size={15} /> New playlist
        </button>
      </div>
    ) : null;

  const trackRow = (t: Track, context: Track[], index: number, opts?: { number?: boolean; onRemove?: () => void }) => {
    const isCurrent = current?.id === t.id;
    return (
      <div
        key={`${t.id}-${index}`}
        onPointerEnter={() => hoverPrefetch(t)}
        onPointerDown={() => prefetchTrack(t)}
        className={`group relative flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-white/10 ${isCurrent ? "bg-white/10" : ""}`}
      >
        {opts?.number && (
          <span className="w-5 shrink-0 text-center text-[12px] text-[#8a8a8a]">{index + 1}</span>
        )}
        <button
          type="button"
          aria-label={`${isCurrent && playing ? "Pause" : "Play"} ${t.title}`}
          onClick={() => (isCurrent ? togglePlay() : playQueue(context, index))}
          className="relative shrink-0"
        >
          {t.art ? (
            <ArtImg src={t.art} alt="" className="h-11 w-11 rounded object-cover" />
          ) : (
            <span className="flex h-11 w-11 items-center justify-center rounded bg-[#2a2a2a]">♪</span>
          )}
          <span className={`absolute inset-0 flex items-center justify-center rounded bg-black/55 text-white transition group-hover:opacity-100 ${isCurrent ? "opacity-100" : "opacity-0"}`}>
            {isCurrent && buffering ? (
              <LoaderCircle size={17} className="animate-spin" />
            ) : isCurrent && playing ? (
              <Pause size={17} />
            ) : (
              <Play size={17} className="ml-0.5" />
            )}
          </span>
        </button>
        <span className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => (isCurrent ? togglePlay() : playQueue(context, index))}
            className={`block max-w-full truncate text-left font-medium ${isCurrent ? "text-[#1ed760]" : "text-white"}`}
          >
            {t.title}
          </button>
          <span className="block truncate text-[12px] text-[#b3b3b3]">
            {t.artistId ? (
              <button
                type="button"
                className="hover:underline"
                onClick={() => void openArtist({ id: t.artistId!, name: t.artist, genre: "" })}
              >
                {t.artist}
              </button>
            ) : (
              t.artist
            )}
            {t.album ? ` · ${t.album}` : ""}
          </span>
        </span>
        <span className="hidden text-[12px] text-[#b3b3b3] sm:block">{fmtMs(t.durMs)}</span>
        <button
          type="button"
          aria-label={`${isLiked(t) ? "Remove" : "Add"} ${t.title} ${isLiked(t) ? "from" : "to"} Liked Songs`}
          onClick={() => toggleLike(t)}
          className={`shrink-0 rounded-full p-1.5 ${isLiked(t) ? "text-[#1ed760]" : "text-[#b3b3b3] opacity-0 hover:text-white group-hover:opacity-100"}`}
        >
          <Heart size={16} fill={isLiked(t) ? "#1ed760" : "none"} />
        </button>
        <div className="relative shrink-0">
          <button
            type="button"
            aria-label={`More options for ${t.title}`}
            onClick={() => setMenuFor(menuFor === t.id ? null : t.id)}
            className="rounded-full p-1.5 text-[#b3b3b3] hover:text-white"
          >
            <Plus size={17} />
          </button>
          {addMenu(t)}
        </div>
        {opts?.onRemove && (
          <button
            type="button"
            aria-label={`Remove ${t.title} from playlist`}
            onClick={opts.onRemove}
            className="shrink-0 rounded-full p-1.5 text-[#b3b3b3] opacity-0 hover:text-white group-hover:opacity-100"
          >
            <X size={15} />
          </button>
        )}
      </div>
    );
  };

  const albumCard = (a: Album) => (
    <div key={a.id} className="group relative rounded-lg bg-[#1f1f1f] p-3.5 transition hover:bg-[#2a2a2a]">
      <button
        type="button"
        onClick={() => void openAlbum(a)}
        aria-label={`Open album ${a.title} by ${a.artist}`}
        className="block w-full text-left"
      >
        {a.art ? (
          <ArtImg src={a.art} alt={`${a.title} cover art`} px={300} className="mb-3 aspect-square w-full rounded-md object-cover shadow-lg" />
        ) : (
          <span className="mb-3 flex aspect-square w-full items-center justify-center rounded-md bg-[#2a2a2a] text-3xl">♪</span>
        )}
        <span className="block truncate font-semibold text-white">{a.title}</span>
        <span className="mt-0.5 block truncate text-[12px] text-[#b3b3b3]">
          {a.year ? `${a.year} · ` : ""}
          {a.artist}
        </span>
      </button>
      <button
        type="button"
        aria-label={`Play album ${a.title}`}
        onClick={() => void albumTracks(a.id).then((ts) => playQueue(ts)).catch(() => {})}
        className="absolute right-5 top-[46%] flex h-11 w-11 items-center justify-center rounded-full bg-[#1ed760] text-black opacity-0 shadow-lg transition hover:scale-105 group-hover:opacity-100"
      >
        <Play size={19} className="ml-0.5" fill="currentColor" />
      </button>
    </div>
  );

  const realArt = (item: RealItem, className: string, px = 64) =>
    item.artUrl ? (
      <ArtImg src={item.artUrl} alt="" className={className} px={px} />
    ) : (
      <span className={`flex items-center justify-center bg-[#2a2a2a] text-[#8a8a8a] ${className}`}>
        <ListMusic size={20} />
      </span>
    );

  const realRow = (item: RealItem) => (
    <button
      key={`${item.category}-${item.uri}`}
      type="button"
      onClick={() => openRealItem(item)}
      aria-label={`Open ${CATEGORY_LABEL[item.category].toLowerCase()} ${item.title}`}
      className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-white/10"
    >
      {realArt(item, `h-12 w-12 shrink-0 object-cover ${item.category === "artist" ? "rounded-full" : "rounded"}`)}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate font-semibold text-white">
          <span className="truncate">{item.title}</span>
          {item.explicit && (
            <span className="shrink-0 rounded-sm bg-[#b3b3b3] px-1 text-[9px] font-bold leading-3.5 text-black">E</span>
          )}
          {item.pinned && <Pin size={12} className="shrink-0 text-[#1ed760]" aria-label="Pinned" />}
        </span>
        <span className="block truncate text-[12px]">
          {CATEGORY_LABEL[item.category]}
          {item.subtitle ? ` · ${item.subtitle}` : ""}
        </span>
      </span>
    </button>
  );

  // Only when the personal library file is truly absent does the
  // optional Connect path appear — collapsed, never the first-open
  // experience when Brian's library is bundled.
  const standaloneConnectPanel =
    os.standalone &&
    isOwner &&
    realItems.length === 0 &&
    !bundledQuery.isLoading ? (
      <div className="mb-6 max-w-xl rounded-xl border border-white/12 bg-[#1f1f1f] p-4">
        <h3 className="mb-1 text-[16px] font-bold text-white">
          Your Spotify library file is missing
        </h3>
        <p className="mb-3 leading-relaxed">
          This copy doesn't include your synced library
          (personal/spotify-library.json), so your playlists and Liked
          Songs can't show yet. Search below still plays songs in full
          from the beginning. Optionally, connect Spotify directly to
          load your library on this Mac instead:
        </p>
        <details>
          <summary className="mb-3 cursor-pointer font-semibold text-white">
            Optional: connect Spotify directly
          </summary>
        <ol className="mb-3 list-decimal space-y-1 pl-5 leading-relaxed">
          <li>
            Open{" "}
            <a
              href="https://developer.spotify.com/dashboard"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#1ed760] underline"
            >
              developer.spotify.com/dashboard
            </a>{" "}
            and create an app (any name).
          </li>
          <li>
            In that app's settings, add this exact Redirect URI:{" "}
            <code className="rounded bg-black/50 px-1.5 py-0.5 text-white">
              {typeof window !== "undefined" ? spotifyRedirectUri() : ""}
            </code>
          </li>
          <li>Copy the app's Client ID, paste it below, and tap Connect Spotify.</li>
          <li>Approve on Spotify's page. You'll come back here signed out — sign in as yourself and open Spotify.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Spotify Client ID"
            value={spotifyClientId}
            onChange={(e) => setSpotifyClientId(e.target.value)}
            placeholder="Paste your Spotify Client ID"
            className="min-w-0 flex-1 rounded-full bg-[#2a2a2a] px-4 py-2 text-white placeholder:text-[#8a8a8a]"
          />
          <button
            type="button"
            disabled={!spotifyClientId.trim()}
            onClick={() =>
              void startSpotifyConnect(spotifyClientId, os.accountEmail).catch(() =>
                os.notify("Spotify", "Couldn't start Spotify sign-in just now."),
              )
            }
            className="rounded-full bg-[#1ed760] px-4 py-2 font-bold text-black hover:bg-[#1ed760]/85 disabled:opacity-40"
          >
            Connect Spotify
          </button>
        </div>
        {os.spotifyBridge && (
          <p className="mt-3 leading-relaxed">
            The real Spotify app on this Mac is reachable too: songs with
            a Spotify link get a “Play in Spotify app” button in the
            player bar, starting at 0:00.
          </p>
        )}
        <p className="mt-2 leading-relaxed">
          Search above already works and plays songs in full from the
          beginning, connected or not.
        </p>
        </details>
      </div>
    ) : null;

  const syncLine = !isOwner ? (
    <p className="max-w-lg text-[12.5px] leading-relaxed">
      You're signed in as {os.userName} ({os.accountEmail}). Brian's
      Spotify library only shows on his account — search and play songs
      here, and your own likes and playlists save to your account.
    </p>
  ) : (
    <div className="flex flex-wrap items-center gap-2 text-[12px]">
      <span>
        {syncRunning
          ? "Syncing from your Spotify account…"
          : usingBundled
            ? `Your Spotify library${bundledQuery.data?.asOf ? ` · synced ${new Date(bundledQuery.data.asOf).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""} · ${realPlaylists.length} playlists · ${realAlbums.length} albums · ${realArtists.length} artists · ${realShows.length} shows · ${realLiked.length} liked songs`
            : syncStatus?.asOf
              ? `Synced from your Spotify · ${new Date(syncStatus.asOf).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${realPlaylists.length} playlists · ${realAlbums.length} albums · ${realArtists.length} artists · ${realShows.length} shows · ${realLiked.length} liked songs`
              : "Your real Spotify library will appear here once it syncs."}
      </span>
      {syncStatus?.error && !syncRunning && (
        <span className="text-[#f3727f]">{syncStatus.error}</span>
      )}
      <button
        type="button"
        onClick={() => void refreshLibrary()}
        disabled={syncRunning}
        className="flex items-center gap-1.5 rounded-full bg-[#2a2a2a] px-3 py-1 font-semibold text-white hover:bg-[#3a3a3a] disabled:opacity-50"
      >
        <RefreshCw size={13} className={syncRunning ? "animate-spin" : ""} />
        {syncRunning ? "Syncing…" : "Refresh"}
      </button>
    </div>
  );

  const navBtn = (v: View["kind"], label: string, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setView({ kind: v } as View)}
      aria-pressed={view.kind === v}
      className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${
        view.kind === v ? "bg-white text-black" : "bg-[#2a2a2a] text-white hover:bg-[#3a3a3a]"
      }`}
    >
      {icon}
      {label}
    </button>
  );

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const activePlaylist = view.kind === "playlist" ? playlists.find((p) => p.id === view.id) : undefined;
  const [likedVisible, setLikedVisible] = useState(80);
  useEffect(() => setLikedVisible(80), [likedQuery, view.kind]);
  const likedFiltered = useMemo(
    () =>
      realLiked.filter(
        (t) =>
          !likedQuery.trim() ||
          `${t.title} ${t.subtitle}`.toLowerCase().includes(likedQuery.trim().toLowerCase()),
      ),
    [realLiked, likedQuery],
  );
  // Your Library renders a screenful at a time, not all ~200 rows
  // (each with cover art) at once.
  const [libraryVisible, setLibraryVisible] = useState(60);
  useEffect(() => setLibraryVisible(60), [libraryFilter, libraryQuery, view.kind]);
  const libraryFiltered = useMemo(
    () =>
      realItems
        .filter((i) => i.category !== "liked")
        .filter((i) => libraryFilter === "all" || i.category === libraryFilter)
        .filter(
          (i) =>
            !libraryQuery.trim() ||
            `${i.title} ${i.subtitle}`.toLowerCase().includes(libraryQuery.trim().toLowerCase()),
        ),
    [realItems, libraryFilter, libraryQuery],
  );

  return (
    <div
      className="flex h-full flex-col bg-[#121212] text-[13px] text-[#b3b3b3]"
      onClick={() => menuFor !== null && setMenuFor(null)}
    >
      {/* Warm the connection to the full-song player before first play */}
      <link rel="preconnect" href="https://www.youtube-nocookie.com" />
      <link rel="preconnect" href="https://i.ytimg.com" />
      <link rel="preconnect" href="https://www.gstatic.com" />
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2 px-4 pb-2 pt-3">
        <span className="mr-1 flex items-center gap-2 text-[17px] font-bold text-white">
          <SpotifyLogo size={28} /> Spotify
        </span>
        {navBtn("home", "Home", <Home size={14} />)}
        {navBtn("search", "Search", <Search size={14} />)}
        {navBtn("library", "Your Library", <Library size={14} />)}
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {view.kind === "home" && (
          <>
            <h2 className="mb-1 mt-2 text-[22px] font-bold text-white">{greeting}, {os.userName.split(" ")[0] || os.userName}</h2>
            <div className="mb-4">{syncLine}</div>
            {standaloneConnectPanel}
            {realItems.length === 0 ? (
              <p className="mb-6 max-w-md leading-relaxed">
                {!isOwner
                  ? "Use Search to find songs, albums, and artists — everything plays in full, right here."
                  : syncRunning
                    ? "Pulling your playlists, albums, artists, shows, and Liked Songs from your Spotify account…"
                    : os.standalone ? "Your library file is missing from this copy — see above. Search still plays everything in full." : "Nothing synced yet. Tap Refresh and your real library will show up here."}
              </p>
            ) : (
              <>
                <div className="mb-6 grid grid-cols-2 gap-2 lg:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => setView({ kind: "liked" })}
                    className="flex items-center gap-3 rounded-md bg-white/10 p-2 text-left transition hover:bg-white/15"
                  >
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-gradient-to-br from-[#4a3aff] to-[#8ec5fc]">
                      <Heart size={20} fill="white" color="white" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-white">Liked Songs</span>
                      <span className="block text-[12px]">{realLiked.length} songs</span>
                    </span>
                  </button>
                  {realPlaylists
                    .filter((pl) => pl.title !== "Liked Songs" && pl.title !== "Your Episodes")
                    .slice(0, 5)
                    .map((pl) => (
                      <button
                        key={pl.uri}
                        type="button"
                        onClick={() => openRealItem(pl)}
                        className="flex items-center gap-3 rounded-md bg-white/10 p-2 text-left transition hover:bg-white/15"
                      >
                        {realArt(pl, "h-12 w-12 shrink-0 rounded object-cover")}
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-white">{pl.title}</span>
                          <span className="block truncate text-[12px]">Playlist{pl.subtitle ? ` · ${pl.subtitle}` : ""}</span>
                        </span>
                      </button>
                    ))}
                </div>

                <h3 className="mb-3 text-[19px] font-bold text-white">Your albums</h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                  {realAlbums.slice(0, 10).map((album) => (
                    <button
                      key={album.uri}
                      type="button"
                      onClick={() => openRealItem(album)}
                      aria-label={`Open album ${album.title} by ${album.subtitle}`}
                      className="rounded-lg bg-[#1f1f1f] p-3.5 text-left transition hover:bg-[#2a2a2a]"
                    >
                      {realArt(album, "mb-3 aspect-square w-full rounded-md object-cover shadow-lg", 300)}
                      <span className="block truncate font-semibold text-white">{album.title}</span>
                      <span className="mt-0.5 block truncate text-[12px] text-[#b3b3b3]">{album.subtitle}</span>
                    </button>
                  ))}
                </div>

                <h3 className="mb-3 mt-7 text-[19px] font-bold text-white">Artists you follow</h3>
                <div className="flex flex-wrap gap-2">
                  {realArtists.map((artist) => (
                    <button
                      key={artist.uri}
                      type="button"
                      onClick={() => openRealItem(artist)}
                      className="flex items-center gap-2 rounded-full bg-[#2a2a2a] py-1 pl-1 pr-3.5 font-medium text-white hover:bg-[#3a3a3a]"
                    >
                      {realArt(artist, "h-7 w-7 shrink-0 rounded-full object-cover")}
                      {artist.title}
                    </button>
                  ))}
                </div>
              </>
            )}

            {recent.length > 0 && (
              <>
                <h3 className="mb-2 mt-7 flex items-center gap-2 text-[19px] font-bold text-white">
                  <Clock3 size={18} /> Recently played
                </h3>
                {recent.slice(0, 8).map((t, i) => trackRow(t, recent, i))}
              </>
            )}

            <h3 className="mb-2 mt-7 text-[17px] font-bold text-white">Play a Spotify link</h3>
            <p className="mb-2 max-w-lg text-[12.5px] leading-relaxed">
              Paste any Spotify track, album, or playlist link and it plays here
              in the app.
            </p>
            <form
              className="flex max-w-lg gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void playPaste();
              }}
            >
              <input
                aria-label="Paste a Spotify link"
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder="Paste a Spotify link…"
                className="h-10 min-w-0 flex-1 rounded-full bg-[#2a2a2a] px-4 text-white outline-none placeholder:text-[#8a8a8a] focus:ring-2 focus:ring-white"
              />
              <button type="submit" className="shrink-0 rounded-full bg-[#1ed760] px-4 font-bold text-black hover:scale-[1.03]">
                Play
              </button>
            </form>
            {pasteError && <p className="mt-2 text-[#f3727f]">{pasteError}</p>}
          </>
        )}

        {view.kind === "search" && (
          <>
            <form
              className="sticky top-0 z-10 -mx-4 bg-[#121212] px-4 pb-3 pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(query);
              }}
            >
              <div className="relative max-w-xl">
                <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#b3b3b3]" />
                <input
                  aria-label="Search music"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="What do you want to listen to?"
                  autoComplete="off"
                  className="h-11 w-full rounded-full bg-[#2a2a2a] pl-10 pr-4 text-[14px] text-white outline-none placeholder:text-[#8a8a8a] focus:ring-2 focus:ring-white"
                />
              </div>
            </form>
            {searchState.kind === "idle" && (
              <>
                {recentSearches.length > 0 && (
                  <>
                    <h3 className="mb-2 mt-1 text-[17px] font-bold text-white">Recent searches</h3>
                    <div className="mb-5 flex flex-wrap gap-2">
                      {recentSearches.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => void runSearch(s)}
                          className="rounded-full bg-[#2a2a2a] px-3.5 py-1.5 font-medium text-white hover:bg-[#3a3a3a]"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <h3 className="mb-2 text-[17px] font-bold text-white">Browse</h3>
                <div className="flex flex-wrap gap-2">
                  {BROWSE.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void runSearch(s)}
                      className="rounded-full bg-[#2a2a2a] px-3.5 py-1.5 font-medium text-white hover:bg-[#3a3a3a]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="mt-5 max-w-md leading-relaxed">
                  Search any song, album, or artist. Tap a song to play it, the
                  heart to like it, or + to add it to a playlist.
                </p>
              </>
            )}
            {searchState.kind === "loading" && (
              <p className="flex items-center gap-2">
                <LoaderCircle size={16} className="animate-spin" /> Searching…
              </p>
            )}
            {searchState.kind === "error" && (
              <div>
                <p className="mb-3 max-w-md leading-relaxed">
                  Search couldn't reach the music catalog. Check your connection
                  and try again.
                </p>
                <button
                  type="button"
                  onClick={() => void runSearch(query)}
                  className="rounded-full bg-[#1ed760] px-4 py-1.5 font-bold text-black"
                >
                  Try again
                </button>
              </div>
            )}
            {searchState.kind === "done" && (
              <>
                {searchState.tracks.length === 0 && searchState.albums.length === 0 && (
                  <p>No results for “{query}”.</p>
                )}
                {searchState.artists.length > 0 && (
                  <>
                    <h3 className="mb-2 mt-1 text-[19px] font-bold text-white">Artists</h3>
                    <div className="mb-5 flex flex-wrap gap-2">
                      {searchState.artists.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => void openArtist(a)}
                          className="rounded-full bg-[#2a2a2a] px-3.5 py-1.5 font-medium text-white hover:bg-[#3a3a3a]"
                        >
                          {a.name}
                          {a.genre ? <span className="text-[#8a8a8a]"> · {a.genre}</span> : null}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {searchState.tracks.length > 0 && (
                  <>
                    <h3 className="mb-2 mt-1 text-[19px] font-bold text-white">Songs</h3>
                    {searchState.tracks.slice(0, 15).map((t, i) =>
                      trackRow(t, searchState.tracks, i),
                    )}
                  </>
                )}
                {searchState.albums.length > 0 && (
                  <>
                    <h3 className="mb-3 mt-6 text-[19px] font-bold text-white">Albums</h3>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                      {searchState.albums.map(albumCard)}
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}

        {view.kind === "album" && albumDetail && (
          <>
            <button
              type="button"
              onClick={() => setView({ kind: "search" })}
              className="mb-3 flex items-center gap-1 font-semibold text-white hover:underline"
            >
              <ChevronLeft size={16} /> Back
            </button>
            <div className="mb-4 flex items-end gap-4">
              {albumDetail.album.art && (
                <ArtImg src={albumDetail.album.art} alt="" px={300} className="h-32 w-32 rounded-md object-cover shadow-2xl" />
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide">Album</p>
                <h2 className="text-[24px] font-bold leading-tight text-white">{albumDetail.album.title}</h2>
                <p>
                  {albumDetail.album.artistId ? (
                    <button
                      type="button"
                      className="font-semibold text-white hover:underline"
                      onClick={() =>
                        void openArtist({
                          id: albumDetail.album.artistId!,
                          name: albumDetail.album.artist,
                          genre: "",
                        })
                      }
                    >
                      {albumDetail.album.artist}
                    </button>
                  ) : (
                    albumDetail.album.artist
                  )}
                  {albumDetail.album.year ? ` · ${albumDetail.album.year}` : ""}
                  {albumDetail.tracks ? ` · ${albumDetail.tracks.length} songs` : ""}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Play album ${albumDetail.album.title}`}
                    disabled={!albumDetail.tracks?.length}
                    onClick={() => albumDetail.tracks && playQueue(albumDetail.tracks)}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1ed760] text-black transition hover:scale-105 disabled:opacity-40"
                  >
                    <Play size={20} className="ml-0.5" fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    disabled={!albumDetail.tracks?.length}
                    onClick={() => albumDetail.tracks && playQueue(albumDetail.tracks, 0, true)}
                    className="flex items-center gap-1.5 rounded-full border border-white/30 px-3.5 py-1.5 font-semibold text-white hover:border-white disabled:opacity-40"
                  >
                    <Shuffle size={14} /> Shuffle
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAlbumSaved(albumDetail.album)}
                    className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-semibold ${
                      isAlbumSaved(albumDetail.album)
                        ? "border-[#1ed760] text-[#1ed760]"
                        : "border-white/30 text-white hover:border-white"
                    }`}
                  >
                    {isAlbumSaved(albumDetail.album) ? <Check size={14} /> : <Plus size={14} />}
                    {isAlbumSaved(albumDetail.album) ? "Saved" : "Save album"}
                  </button>
                </div>
              </div>
            </div>
            {albumDetail.tracks === null ? (
              <p className="flex items-center gap-2">
                <LoaderCircle size={16} className="animate-spin" /> Loading tracks…
              </p>
            ) : albumDetail.tracks.length === 0 ? (
              <p>Couldn't load this album's tracks.</p>
            ) : (
              albumDetail.tracks.map((t, i) =>
                trackRow(t, albumDetail.tracks!, i, { number: true }),
              )
            )}
          </>
        )}

        {view.kind === "artist" && artistDetail && (
          <>
            <button
              type="button"
              onClick={() => setView({ kind: "search" })}
              className="mb-3 flex items-center gap-1 font-semibold text-white hover:underline"
            >
              <ChevronLeft size={16} /> Back
            </button>
            <div className="mb-4 flex items-end gap-4">
              <span className="flex h-28 w-28 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2a2a2a] to-[#121212] text-4xl font-bold text-white shadow-2xl">
                {artistDetail.artist.name[0] ?? "♪"}
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide">Artist</p>
                <h2 className="text-[28px] font-bold leading-tight text-white">{artistDetail.artist.name}</h2>
                {artistDetail.artist.genre && <p>{artistDetail.artist.genre}</p>}
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Play top songs by ${artistDetail.artist.name}`}
                    disabled={!artistDetail.tracks?.length}
                    onClick={() => artistDetail.tracks && playQueue(artistDetail.tracks)}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1ed760] text-black transition hover:scale-105 disabled:opacity-40"
                  >
                    <Play size={20} className="ml-0.5" fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    disabled={!artistDetail.tracks?.length}
                    onClick={() => artistDetail.tracks && playQueue(artistDetail.tracks, 0, true)}
                    className="flex items-center gap-1.5 rounded-full border border-white/30 px-3.5 py-1.5 font-semibold text-white hover:border-white disabled:opacity-40"
                  >
                    <Shuffle size={14} /> Shuffle
                  </button>
                </div>
              </div>
            </div>
            <h3 className="mb-2 text-[19px] font-bold text-white">Popular</h3>
            {artistDetail.tracks === null ? (
              <p className="flex items-center gap-2">
                <LoaderCircle size={16} className="animate-spin" /> Loading songs…
              </p>
            ) : artistDetail.tracks.length === 0 ? (
              <p>No songs found for this artist.</p>
            ) : (
              artistDetail.tracks.map((t, i) =>
                trackRow(t, artistDetail.tracks!, i, { number: true }),
              )
            )}
            {artistDetail.albums.length > 0 && (
              <>
                <h3 className="mb-3 mt-6 text-[19px] font-bold text-white">Albums</h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                  {artistDetail.albums.slice(0, 12).map(albumCard)}
                </div>
              </>
            )}
          </>
        )}

        {view.kind === "liked" && (
          <>
            <div className="mb-4 mt-2 flex items-end gap-4">
              <span className="flex h-28 w-28 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#4a3aff] to-[#8ec5fc] shadow-2xl">
                <Heart size={44} fill="white" color="white" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide">Playlist</p>
                <h2 className="text-[28px] font-bold leading-tight text-white">Liked Songs</h2>
                <p>{realLiked.length} songs · from your Spotify account</p>
              </div>
            </div>
            <div className="mb-3">{syncLine}</div>
            {standaloneConnectPanel}
            {realLiked.length > 0 && (
              <div className="relative mb-3 max-w-md">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#b3b3b3]" />
                <input
                  aria-label="Search Liked Songs"
                  value={likedQuery}
                  onChange={(e) => setLikedQuery(e.target.value)}
                  placeholder="Search Liked Songs"
                  className="h-9 w-full rounded-full bg-[#2a2a2a] pl-9 pr-4 text-white outline-none placeholder:text-[#8a8a8a] focus:ring-2 focus:ring-white"
                />
              </div>
            )}
            {realLiked.length === 0 ? (
              <p className="max-w-md leading-relaxed">
                {syncRunning
                  ? "Syncing your Liked Songs from Spotify…"
                  : "No Liked Songs synced yet. Tap Refresh above."}
              </p>
            ) : (
              likedFiltered.slice(0, likedVisible).map((t, i) => (
                  <div
                    key={t.uri}
                    onPointerEnter={() => hoverPrefetch(likedToTrack(t))}
                    onPointerDown={() => prefetchTrack(likedToTrack(t))}
                    className="group flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-white/10"
                  >
                    <span className="w-6 shrink-0 text-center text-[12px] text-[#8a8a8a]">{i + 1}</span>
                    <button
                      type="button"
                      aria-label={`Play ${t.title} by ${t.subtitle}`}
                      onClick={() => playQueue(likedFiltered.map(likedToTrack), i)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1ed760] text-black transition hover:scale-105"
                    >
                      <Play size={15} className="ml-0.5" fill="currentColor" />
                    </button>
                    <button type="button" onClick={() => playQueue(likedFiltered.map(likedToTrack), i)} className="min-w-0 flex-1 text-left">
                      <span className="flex items-center gap-1.5 truncate font-medium text-white">
                        <span className="truncate">{t.title}</span>
                        {t.explicit && (
                          <span className="shrink-0 rounded-sm bg-[#b3b3b3] px-1 text-[9px] font-bold leading-3.5 text-black">E</span>
                        )}
                      </span>
                      <span className="block truncate text-[12px] text-[#b3b3b3]">{t.subtitle}</span>
                    </button>
                    <span className="shrink-0 text-[12px] text-[#b3b3b3]">{fmtMs(t.durationMs)}</span>
                  </div>
                ))
            )}
            {likedFiltered.length > likedVisible && (
              <button
                type="button"
                className="mt-3 rounded-full border border-white/30 px-4 py-1.5 font-semibold text-white hover:border-white"
                onClick={() => setLikedVisible((v) => v + 120)}
              >
                Show more songs ({likedFiltered.length - likedVisible} more)
              </button>
            )}
            {liked.length > 0 && (
              <>
                <h3 className="mb-2 mt-7 text-[17px] font-bold text-white">Liked on this Mac-and-chOS</h3>
                <p className="mb-2 max-w-md text-[12.5px]">
                  Songs you hearted inside this app. These are separate from your Spotify Liked Songs above.
                </p>
                {liked.map((t, i) => trackRow(t, liked, i, { number: true }))}
              </>
            )}
          </>
        )}

        {view.kind === "playlist" && activePlaylist && (
          <>
            <button
              type="button"
              onClick={() => setView({ kind: "library" })}
              className="mb-3 flex items-center gap-1 font-semibold text-white hover:underline"
            >
              <ChevronLeft size={16} /> Your Library
            </button>
            <div className="mb-4 flex items-end gap-4">
              {activePlaylist.tracks[0]?.art ? (
                <ArtImg src={activePlaylist.tracks[0].art} alt="" px={300} className="h-28 w-28 rounded-md object-cover shadow-2xl" />
              ) : (
                <span className="flex h-28 w-28 shrink-0 items-center justify-center rounded-md bg-[#2a2a2a] shadow-2xl">
                  <ListMusic size={44} />
                </span>
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide">Playlist</p>
                <h2 className="truncate text-[28px] font-bold leading-tight text-white">{activePlaylist.name}</h2>
                <p>{activePlaylist.tracks.length} songs</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Play playlist ${activePlaylist.name}`}
                    disabled={activePlaylist.tracks.length === 0}
                    onClick={() => playQueue(activePlaylist.tracks)}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1ed760] text-black transition hover:scale-105 disabled:opacity-40"
                  >
                    <Play size={20} className="ml-0.5" fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    disabled={activePlaylist.tracks.length === 0}
                    onClick={() => playQueue(activePlaylist.tracks, 0, true)}
                    className="flex items-center gap-1.5 rounded-full border border-white/30 px-3.5 py-1.5 font-semibold text-white hover:border-white disabled:opacity-40"
                  >
                    <Shuffle size={14} /> Shuffle
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      save("spotifyPlaylists", playlists.filter((p) => p.id !== activePlaylist.id));
                      setView({ kind: "library" });
                      os.notify("Spotify", `Deleted playlist “${activePlaylist.name}”.`);
                    }}
                    className="flex items-center gap-1.5 rounded-full border border-white/30 px-3.5 py-1.5 font-semibold text-white hover:border-white"
                  >
                    <Trash2 size={14} /> Delete playlist
                  </button>
                </div>
              </div>
            </div>
            {activePlaylist.tracks.length === 0 ? (
              <p className="max-w-md leading-relaxed">
                No songs yet. Search for a song, tap +, and add it to this playlist.
              </p>
            ) : (
              activePlaylist.tracks.map((t, i) =>
                trackRow(t, activePlaylist.tracks, i, {
                  number: true,
                  onRemove: () =>
                    save(
                      "spotifyPlaylists",
                      playlists.map((p) =>
                        p.id === activePlaylist.id
                          ? { ...p, tracks: p.tracks.filter((x) => x.id !== t.id) }
                          : p,
                      ),
                    ),
                }),
              )
            )}
          </>
        )}

        {view.kind === "realItem" && (
          <>
            <button
              type="button"
              onClick={() => setView({ kind: "library" })}
              className="mb-3 flex items-center gap-1 font-semibold text-white hover:underline"
            >
              <ChevronLeft size={16} /> Your Library
            </button>
            <div className="mb-4 flex items-end gap-4">
              {realArt(
                view.item,
                `h-32 w-32 shrink-0 object-cover shadow-2xl ${view.item.category === "artist" ? "rounded-full" : "rounded-md"}`,
                300,
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide">
                  {CATEGORY_LABEL[view.item.category]}
                  {view.item.pinned ? " · Pinned" : ""}
                </p>
                <h2 className="text-[24px] font-bold leading-tight text-white">{view.item.title}</h2>
                {view.item.subtitle && <p className="mt-1">{view.item.subtitle}</p>}
                <span className="mt-3 flex flex-wrap items-center gap-2">
                  {(view.item.category === "album" ||
                    view.item.category === "artist" ||
                    view.item.category === "playlist" ||
                    view.item.category === "liked") && (
                    <>
                      <button
                        type="button"
                        aria-label={`Play ${view.item.title} in full from the beginning`}
                        onClick={() =>
                          view.item.category === "liked"
                            ? playQueue(
                                realLiked.map(likedToTrack),
                                Math.max(
                                  0,
                                  realLiked.findIndex(
                                    (x) => x.uri === view.item.uri,
                                  ),
                                ),
                              )
                            : void playCollectionInFull(view.item)
                        }
                        className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] px-5 py-2.5 text-[14px] font-bold text-black hover:scale-[1.03]"
                      >
                        <Play size={16} fill="currentColor" /> Play in full
                      </button>
                      <button
                        type="button"
                        aria-label={`Shuffle play ${view.item.title} in full`}
                        onClick={() => {
                          if (view.item.category === "liked") {
                            playQueue(realLiked.map(likedToTrack), 0, true);
                            return;
                          }
                          const ts =
                            collectionTracks?.uri === view.item.uri
                              ? collectionTracks.tracks
                              : null;
                          if (ts?.length) playQueue(ts, 0, true);
                          else void playCollectionInFull(view.item);
                        }}
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-white/30 text-white hover:border-white"
                      >
                        <Shuffle size={16} />
                      </button>
                    </>
                  )}
                  <a
                    href={`https://open.spotify.com/${realType(view.item)}/${realId(view.item)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-3.5 py-1.5 font-semibold text-white hover:border-white"
                  >
                    Open in Spotify <ExternalLink size={13} />
                  </a>
                </span>
              </div>
            </div>
            {(view.item.category === "playlist" ||
              view.item.category === "album" ||
              view.item.category === "artist") &&
              collectionTracks?.uri === view.item.uri && (
                <div className="mt-2">
                  <h3 className="mb-2 text-[16px] font-bold text-white">
                    {view.item.category === "artist" ? "Popular songs" : "Songs"}
                  </h3>
                  {collectionTracks.tracks === null ? (
                    <p className="flex items-center gap-2">
                      <LoaderCircle size={15} className="animate-spin" />{" "}
                      Loading songs…
                    </p>
                  ) : collectionTracks.tracks.length === 0 ? (
                    <p>
                      Couldn't load the song list — the Spotify player below
                      still works, but it only plays 30-second previews that
                      start mid-song.
                    </p>
                  ) : (
                    collectionTracks.tracks.map((t, i) => (
                      <div
                        key={`${t.spotifyId}-${i}`}
                        onPointerEnter={() => hoverPrefetch(t)}
                        onPointerDown={() => prefetchTrack(t)}
                        className="group flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-white/10"
                      >
                        <span className="w-6 shrink-0 text-center text-[12px] text-[#8a8a8a]">
                          {i + 1}
                        </span>
                        <button
                          type="button"
                          aria-label={`Play ${t.title} by ${t.artist} in full`}
                          onClick={() =>
                            playQueue(collectionTracks.tracks!, i)
                          }
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1ed760] text-black transition hover:scale-105"
                        >
                          <Play size={15} className="ml-0.5" fill="currentColor" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            playQueue(collectionTracks.tracks!, i)
                          }
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="block truncate font-medium text-white">
                            {t.title}
                          </span>
                          <span className="block truncate text-[12px] text-[#b3b3b3]">
                            {t.artist}
                          </span>
                        </button>
                        <span className="shrink-0 text-[12px] text-[#b3b3b3]">
                          {fmtMs(t.durMs)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            {(view.item.category === "show" ||
              view.item.category === "audiobook" ||
              (collectionTracks?.uri === view.item.uri &&
                collectionTracks.tracks !== null &&
                collectionTracks.tracks.length === 0)) && (
              <div className="mt-4">
                {(view.item.category === "playlist" ||
                  view.item.category === "album" ||
                  view.item.category === "artist") && (
                  <h3 className="mb-2 text-[16px] font-bold text-white">
                    Spotify player{" "}
                    <span className="text-[12px] font-normal text-[#8a8a8a]">
                      (30-second previews — these start mid-song)
                    </span>
                  </h3>
                )}
                <SpotifyEmbed
                  key={view.item.uri}
                  type={realType(view.item)}
                  id={realId(view.item)}
                  title={view.item.title}
                  height={352}
                  knownDurationMs={view.item.durationMs || undefined}
                />
              </div>
            )}
            {(view.item.category === "album" ||
              view.item.category === "artist" ||
              view.item.category === "playlist") && (
              <p className="mt-3 text-[12px]">
                Tap any song — or Play in full — and it plays from the
                beginning in the player bar at the bottom.
              </p>
            )}
          </>
        )}

        {view.kind === "library" && (
          <>
            <div className="mb-4 mt-2 flex flex-wrap items-center gap-3">
              <h2 className="text-[22px] font-bold text-white">Your Library</h2>
              <span className="flex-1" />
              {creatingPlaylist ? (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const pl = createPlaylist(newPlaylistName || `My Playlist #${playlists.length + 1}`);
                    setNewPlaylistName("");
                    setCreatingPlaylist(false);
                    setView({ kind: "playlist", id: pl.id });
                  }}
                >
                  <input
                    aria-label="New playlist name"
                    autoFocus
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="Playlist name"
                    className="h-9 w-44 rounded-full bg-[#2a2a2a] px-3.5 text-white outline-none placeholder:text-[#8a8a8a] focus:ring-2 focus:ring-white"
                  />
                  <button type="submit" className="rounded-full bg-[#1ed760] px-3.5 font-bold text-black">
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreatingPlaylist(false)}
                    className="rounded-full bg-[#2a2a2a] px-3.5 font-semibold text-white"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setCreatingPlaylist(true)}
                  className="flex items-center gap-1.5 rounded-full bg-[#2a2a2a] px-3.5 py-1.5 font-semibold text-white hover:bg-[#3a3a3a]"
                >
                  <Plus size={15} /> New playlist
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setView({ kind: "liked" })}
              className="mb-5 flex w-full items-center gap-3 rounded-lg bg-[#1f1f1f] p-3 text-left transition hover:bg-[#2a2a2a]"
            >
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded bg-gradient-to-br from-[#4a3aff] to-[#8ec5fc]">
                <Heart size={24} fill="white" color="white" />
              </span>
              <span>
                <span className="block font-semibold text-white">Liked Songs</span>
                <span className="block text-[12px]">Playlist · {realLiked.length} songs</span>
              </span>
            </button>

            <div className="mb-3">{syncLine}</div>
            <div className="relative mb-3 max-w-md">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#b3b3b3]" />
              <input
                aria-label="Search your library"
                value={libraryQuery}
                onChange={(e) => setLibraryQuery(e.target.value)}
                placeholder="Search in Your Library"
                className="h-9 w-full rounded-full bg-[#2a2a2a] pl-9 pr-4 text-white outline-none placeholder:text-[#8a8a8a] focus:ring-2 focus:ring-white"
              />
            </div>
            <div className="mb-3 flex flex-wrap gap-2">
              {(
                [
                  ["all", "All"],
                  ["playlist", "Playlists"],
                  ["album", "Albums"],
                  ["artist", "Artists"],
                  ["show", "Podcasts & Shows"],
                  ["audiobook", "Audiobooks"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={libraryFilter === value}
                  onClick={() => setLibraryFilter(value)}
                  className={`rounded-full px-3.5 py-1.5 font-semibold transition ${
                    libraryFilter === value
                      ? "bg-white text-black"
                      : "bg-[#2a2a2a] text-white hover:bg-[#3a3a3a]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {realItems.length === 0 ? (
              <p className="mb-5 max-w-md leading-relaxed">
                {syncRunning
                  ? "Syncing your library from Spotify — playlists, albums, artists, shows, and Liked Songs…"
                  : "Nothing synced yet. Tap Refresh and your real Spotify library will appear here."}
              </p>
            ) : (
              <div className="mb-6">
                {libraryFiltered.slice(0, libraryVisible).map(realRow)}
                {libraryFiltered.length > libraryVisible && (
                  <button
                    type="button"
                    className="mt-3 rounded-full border border-white/30 px-4 py-1.5 font-semibold text-white hover:border-white"
                    onClick={() => setLibraryVisible((v) => v + 120)}
                  >
                    Show more ({libraryFiltered.length - libraryVisible} more)
                  </button>
                )}
                {libraryFilter === "audiobook" && realAudiobooks.length === 0 && (
                  <p>No audiobooks in your Spotify library.</p>
                )}
              </div>
            )}

            {(playlists.length > 0 || savedAlbums.length > 0 || legacyLinks.length > 0) && (
              <h3 className="mb-1 text-[17px] font-bold text-white">On this Mac-and-chOS</h3>
            )}
            {playlists.length > 0 && (
              <>
                <h3 className="mb-2 text-[15px] font-bold text-white">Playlists made here</h3>
                <div className="mb-5">
                  {playlists.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setView({ kind: "playlist", id: p.id })}
                      className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-white/10"
                    >
                      {p.tracks[0]?.art ? (
                        <ArtImg src={p.tracks[0].art} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />
                      ) : (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-[#2a2a2a]">
                          <ListMusic size={20} />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-white">{p.name}</span>
                        <span className="block text-[12px]">Playlist · {p.tracks.length} songs</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {savedAlbums.length > 0 && (
              <>
                <h3 className="mb-3 text-[15px] font-bold text-white">Albums saved here</h3>
                <div className="mb-5 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                  {savedAlbums.map(albumCard)}
                </div>
              </>
            )}

            {legacyLinks.length > 0 && (
              <>
                <h3 className="mb-2 text-[15px] font-bold text-white">Saved Spotify links</h3>
                <div className="mb-5">
                  {legacyLinks.map((item) => (
                    <div key={`${item.type}:${item.id}`} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-white/10">
                      <SpotifyLogo size={28} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-white">{item.title}</span>
                        <span className="block text-[12px] capitalize">{item.subtitle}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          audioRef.current?.pause();
                          setPlaying(false);
                          setEmbed({ ...item, nonce: Date.now() });
                        }}
                        className="rounded-full bg-[#1ed760] px-3.5 py-1 font-bold text-black"
                      >
                        Play
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${item.title}`}
                        onClick={() =>
                          save(
                            "spotifyLibrary",
                            legacyLinks.filter((x) => !(x.id === item.id && x.type === item.type)),
                          )
                        }
                        className="rounded-full p-1.5 text-[#b3b3b3] hover:text-white"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}


          </>
        )}
      </div>

      {/* Queue panel */}
      {showQueue && queue.length > 0 && (
        <div className="max-h-56 shrink-0 overflow-y-auto border-t border-white/10 bg-[#181818] px-4 py-2">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="font-bold text-white">Queue</h3>
            <button
              type="button"
              aria-label="Close queue"
              onClick={() => setShowQueue(false)}
              className="rounded-full p-1 text-[#b3b3b3] hover:text-white"
            >
              <X size={15} />
            </button>
          </div>
          {queue.map((t, i) => (
            <button
              key={`${t.id}-${i}`}
              type="button"
              onClick={() => (i === queueIndex ? togglePlay() : playTrackAt(queue, i))}
              className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-white/10 ${i === queueIndex ? "bg-white/10" : ""}`}
            >
              {t.art && <ArtImg src={t.art} alt="" className="h-9 w-9 rounded object-cover" />}
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-medium ${i === queueIndex ? "text-[#1ed760]" : "text-white"}`}>
                  {t.title}
                </span>
                <span className="block truncate text-[12px]">{t.artist}</span>
              </span>
              {i === queueIndex && playing && <span className="text-[11px] font-semibold text-[#1ed760]">Playing</span>}
            </button>
          ))}
        </div>
      )}

      {/* Spotify embed (pasted links / saved links) */}
      {embed && (
        <div className="shrink-0 border-t border-white/10 bg-black px-3 pb-3 pt-2">
          <div className="mb-2 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[12.5px]">
              <span className="font-semibold text-white">{embed.title}</span>
              <span> · playing in Spotify player</span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (!legacyLinks.some((x) => x.id === embed.id && x.type === embed.type)) {
                  save("spotifyLibrary", [embed, ...legacyLinks].slice(0, 40));
                  os.notify("Spotify", `Saved “${embed.title}” to Your Library.`);
                }
              }}
              className="shrink-0 rounded-full border border-white/30 px-3 py-1 text-[12px] font-semibold text-white hover:border-white"
            >
              Save to Library
            </button>
            <button
              type="button"
              aria-label="Close player"
              onClick={() => setEmbed(null)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15"
            >
              <X size={15} />
            </button>
          </div>
          {(embed.type === "track" ||
            embed.type === "album" ||
            embed.type === "playlist") && (
            <p className="mb-2 rounded-md border border-amber-400/50 bg-amber-400/15 px-2.5 py-1.5 text-[12px] font-semibold text-amber-200">
              Spotify's player here only plays 30-second previews that start
              mid-song. Songs from Liked Songs, Search, and playlist song
              lists play in full from the beginning.
            </p>
          )}
          <SpotifyEmbed
            key={`${embed.type}:${embed.id}:${embed.nonce ?? 0}`}
            type={embed.type}
            id={embed.id}
            title={embed.title}
            height={152}
            knownDurationMs={embed.durationMs}
          />
        </div>
      )}

      {/* Player bar (the iframe stays mounted, hidden and paused,
          before the first play so it is already warm) */}
      {(current || ytMount) && (
        <div
          className={
            current
              ? "shrink-0 border-t border-white/10 bg-[#181818] px-4 pb-3 pt-2"
              : "h-0 shrink-0 overflow-hidden"
          }
          aria-hidden={!current}
        >
          {ytMount && (
            <div
              className={
                videoId
                  ? "relative mx-auto mb-2 aspect-video w-full max-w-[340px] overflow-hidden rounded-lg bg-black"
                  : "h-0 overflow-hidden"
              }
            >
              <iframe
                ref={ytRef}
                key={ytMount.nonce}
                src={`https://www.youtube-nocookie.com/embed/${ytMount.videoId}?enablejsapi=1&autoplay=${ytMount.warm ? 0 : 1}&controls=0&rel=0&playsinline=1&start=0`}
                title={current ? `Now playing: ${current.title} by ${current.artist}` : "Full-song player"}
                className="h-full w-full border-0"
                allow="autoplay; encrypted-media; picture-in-picture"
              />
              {current && videoId && !playing && !buffering && (
                <button
                  type="button"
                  aria-label={`Play ${current.title} from the beginning`}
                  onClick={togglePlay}
                  className="absolute inset-0 flex items-center justify-center bg-black/45 text-white"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1ed760] text-black shadow-xl">
                    <Play size={24} className="ml-1" fill="currentColor" />
                  </span>
                </button>
              )}
            </div>
          )}
          {current && (
            <>
          <div className="flex items-center gap-3">
            {current.art && <ArtImg src={current.art} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />}
            <span className="min-w-0 flex-1 sm:flex-none sm:basis-44">
              <span className="block truncate font-medium text-white">{current.title}</span>
              <span className="block truncate text-[12px]">
                {current.artist}
                {buffering
                  ? " · loading…"
                  : fullTrack
                    ? " · full song"
                    : previewPending
                      ? " · preview only"
                      : " · preview"}
              </span>
            </span>
            <button
              type="button"
              aria-label={`${isLiked(current) ? "Remove" : "Add"} ${current.title} ${isLiked(current) ? "from" : "to"} Liked Songs`}
              onClick={() => toggleLike(current)}
              className={`shrink-0 rounded-full p-1.5 ${isLiked(current) ? "text-[#1ed760]" : "text-[#b3b3b3] hover:text-white"}`}
            >
              <Heart size={17} fill={isLiked(current) ? "#1ed760" : "none"} />
            </button>
            <div className="flex flex-1 items-center justify-center gap-1.5 sm:gap-3">
              <button
                type="button"
                aria-label="Shuffle"
                aria-pressed={shuffle}
                onClick={() => setShuffle((s) => !s)}
                className={`hidden rounded-full p-1.5 sm:block ${shuffle ? "text-[#1ed760]" : "text-[#b3b3b3] hover:text-white"}`}
              >
                <Shuffle size={16} />
              </button>
              <button
                type="button"
                aria-label="Previous track"
                onClick={prevTrack}
                className="rounded-full p-1.5 text-[#b3b3b3] hover:text-white"
              >
                <SkipBack size={19} fill="currentColor" />
              </button>
              <button
                type="button"
                aria-label={playing ? "Pause" : "Play"}
                onClick={togglePlay}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-black transition hover:scale-105"
              >
                {buffering ? (
                  <LoaderCircle size={18} className="animate-spin" />
                ) : playing ? (
                  <Pause size={18} fill="currentColor" />
                ) : (
                  <Play size={18} className="ml-0.5" fill="currentColor" />
                )}
              </button>
              <button
                type="button"
                aria-label="Next track"
                onClick={nextTrack}
                className="rounded-full p-1.5 text-[#b3b3b3] hover:text-white"
              >
                <SkipForward size={19} fill="currentColor" />
              </button>
              <button
                type="button"
                aria-label={`Repeat ${repeat}`}
                aria-pressed={repeat !== "off"}
                onClick={() => setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))}
                className={`hidden rounded-full p-1.5 sm:block ${repeat !== "off" ? "text-[#1ed760]" : "text-[#b3b3b3] hover:text-white"}`}
              >
                {repeat === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
              </button>
            </div>
            {os.spotifyBridge && current.spotifyId && (
              <button
                type="button"
                aria-label={`Play ${current.title} in the Spotify app on this Mac`}
                onClick={() => {
                  void fetch("./api/spotify-control", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "play",
                      uri: `spotify:track:${current.spotifyId}`,
                    }),
                  })
                    .then(async (res) => {
                      const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
                      os.notify(
                        "Spotify",
                        data.ok
                          ? `Playing “${current.title}” in the Spotify app from the beginning.`
                          : "Couldn't reach the Spotify app on this Mac. Open Spotify once, then try again.",
                      );
                    })
                    .catch(() =>
                      os.notify("Spotify", "Couldn't reach the Spotify app on this Mac."),
                    );
                }}
                className="shrink-0 rounded-full bg-[#2a2a2a] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#3a3a3a]"
              >
                Play in Spotify app
              </button>
            )}
            <button
              type="button"
              aria-label="Show queue"
              aria-pressed={showQueue}
              onClick={() => setShowQueue((s) => !s)}
              className={`shrink-0 rounded-full p-1.5 ${showQueue ? "text-[#1ed760]" : "text-[#b3b3b3] hover:text-white"}`}
            >
              <ListMusic size={17} />
            </button>
            <div className="hidden shrink-0 items-center gap-1.5 md:flex">
              <button
                type="button"
                aria-label={muted ? "Unmute" : "Mute"}
                onClick={() => setMuted((m) => !m)}
                className="rounded-full p-1 text-[#b3b3b3] hover:text-white"
              >
                {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              <input
                aria-label="Volume"
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  setMuted(false);
                  os.setSetting("volume", e.target.value);
                }}
                className="w-20 accent-white"
              />
            </div>
          </div>
          <PlayerSeek
            sinkRef={seekSinkRef}
            label={`Seek in ${current.title}`}
            initialProgress={progressRef.current}
            initialDuration={durationRef.current}
            onSeek={seekTo}
            onRestart={() => seekTo(0)}
          />
          {fullTrack ? (
            <p className="mt-0.5 text-center text-[11px] text-[#8a8a8a]">
              Full song, from the beginning. Drag the slider to move around
              in it.
            </p>
          ) : buffering ? (
            <p className="mt-0.5 text-center text-[11px] text-[#8a8a8a]">
              Loading “{current.title}”…
            </p>
          ) : previewPending ? (
            <div className="mt-1.5 rounded-md border border-amber-400/50 bg-amber-400/15 px-2.5 py-2 text-center text-[12px] font-semibold text-amber-200">
              <p>
                Only a 30-second preview of “{current.title}” could be
                found, and preview clips start mid-song — so it isn't
                playing. The full version couldn't be found.
              </p>
              <button
                type="button"
                onClick={() => void startPreview()}
                className="mt-1.5 rounded-full bg-white px-3.5 py-1 text-[12px] font-bold text-black hover:bg-white/85"
              >
                Play 30-second preview (starts mid-song)
              </button>
            </div>
          ) : (
            <p className="mt-1.5 rounded-md border border-amber-400/50 bg-amber-400/15 px-2.5 py-1.5 text-center text-[12px] font-semibold text-amber-200">
              30-second preview — this clip starts mid-song. The full
              version of “{current.title}” couldn't be found.
            </p>
          )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Spotify: a full in-app music player. Search, albums, artists, Liked
// Songs, playlists, queue, shuffle/repeat, and playback all happen inside
// this window — nothing sends Brian out to a web player. Playback uses
// 30-second catalog previews (Apple's public iTunes catalog API, CORS
// enabled, no key) because a web space can't sign into his Spotify
// account; pasted Spotify links still play through Spotify's official
// embed player, in-app, which plays full tracks when he's logged into
// Spotify in the browser. Library, likes, and playlists persist in
// settings on this Mac.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Plus,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { AppProps } from "./os";
import { api } from "./api";

// Cover art: the per-app ZIP includes the real cover JPGs. This GitHub
// copy is text-only (snapshot pushes can't carry binaries), so it uses
// muted inline placeholder covers instead — everything else is the same.
const coverArt = (label: string, color: string) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="${color}"/><circle cx="150" cy="128" r="52" fill="none" stroke="#e8e3d8" stroke-width="10"/><circle cx="150" cy="128" r="14" fill="#e8e3d8"/><text x="150" y="238" text-anchor="middle" font-family="Arial, sans-serif" font-size="30" font-weight="700" fill="#e8e3d8">${label}</text></svg>`,
  );
const artTtpd = coverArt("TTPD", "#5b5348");
const artEpic = coverArt("EPIC", "#44584c");
const artGirlInRed = coverArt("girl in red", "#6b4a44");
const artHamilton = coverArt("Hamilton", "#4c4a5a");
const artTopHits = coverArt("Top Hits", "#3f545c");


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
}

const PICKS = [
  { title: "THE TORTURED POETS DEPARTMENT: THE ANTHOLOGY", artist: "Taylor Swift", art: artTtpd, term: "Taylor Swift Tortured Poets Department Anthology" },
  { title: "EPIC: The Musical", artist: "Jorge Rivera-Herrans", art: artEpic, term: "EPIC The Musical Jorge Rivera-Herrans" },
  { title: "if i could make it go quiet", artist: "girl in red", art: artGirlInRed, term: "girl in red if i could make it go quiet" },
  { title: "Hamilton (Original Broadway Cast Recording)", artist: "Lin-Manuel Miranda", art: artHamilton, term: "Hamilton Original Broadway Cast Recording" },
  { title: "Today's Top Hits", artist: "Top songs right now", art: artTopHits, term: "Taylor Swift" },
];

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

function ArtImg({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const [url, setUrl] = useState<string | null>(() => blobCache.get(src) ?? null);
  useEffect(() => {
    let live = true;
    if (!src) return;
    mediaBlobUrl(src)
      .then((u) => {
        if (live) setUrl(u);
      })
      .catch(() => {
        if (live) setUrl(src);
      });
    return () => {
      live = false;
    };
  }, [src]);
  if (!url)
    return <span className={`block bg-[#2a2a2a] ${className}`} aria-hidden />;
  return <img src={url} alt={alt} className={className} />;
}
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

type View =
  | { kind: "home" }
  | { kind: "search" }
  | { kind: "library" }
  | { kind: "liked" }
  | { kind: "album"; album: Album }
  | { kind: "artist"; artist: Artist }
  | { kind: "playlist"; id: string };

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
  const [pickLoading, setPickLoading] = useState<string | null>(null);
  const [embed, setEmbed] = useState<EmbedItem | null>(null);
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState("");
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [showQueue, setShowQueue] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);

  // Player state
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(30);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<"off" | "all" | "one">("off");
  const [muted, setMuted] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stateRef = useRef({ queue, queueIndex, shuffle, repeat });
  stateRef.current = { queue, queueIndex, shuffle, repeat };

  const current: Track | null = queue[queueIndex] ?? null;
  const volume = Number(os.settings["volume"] ?? 70);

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
  // One persistent HTMLAudioElement; its own play/pause/timeupdate events
  // drive the UI state, so the icon and progress always match reality.
  const [buffering, setBuffering] = useState(false);
  const playSeqRef = useRef(0);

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
        setProgress(audio.currentTime),
      );
      audio.addEventListener("loadedmetadata", () =>
        setDuration(audio.duration || 30),
      );
      audio.addEventListener("ended", () => {
        const st = stateRef.current;
        if (st.repeat === "one") {
          audio.currentTime = 0;
          void audio.play().catch(() => {});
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
            setProgress(0);
            return;
          }
        }
        void playTrackAtRef.current(st.queue, next);
      });
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  const playTrackAt = useCallback(
    async (tracks: Track[], index: number) => {
      const track = tracks[index];
      if (!track) return;
      const seq = ++playSeqRef.current;
      const audio = getAudio();
      audio.pause();
      setQueue(tracks);
      setQueueIndex(index);
      setProgress(0);
      setDuration(30);
      setEmbed(null);
      setBuffering(true);
      try {
        const url = await mediaBlobUrl(track.preview);
        if (playSeqRef.current !== seq) return; // superseded by a newer tap
        audio.src = url;
        audio.volume = muted ? 0 : volume / 100;
        await audio.play();
      } catch {
        if (playSeqRef.current === seq) {
          setBuffering(false);
          setPlaying(false);
          os.notify("Spotify", `Couldn't play “${track.title}” just now.`);
        }
        return;
      }
      const nextRecent = [track, ...recent.filter((r) => r.id !== track.id)].slice(0, 20);
      save("spotifyRecent", nextRecent);
    },
    // recent/save/volume/muted/os read at call time; queue state via ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getAudio, recent, volume, muted],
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

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !current) return;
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
    if (progress > 3 && audioRef.current) {
      audioRef.current.currentTime = 0;
      setProgress(0);
      return;
    }
    if (queue.length === 0) return;
    playTrackAt(queue, (queueIndex - 1 + queue.length) % queue.length);
  };

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = muted ? 0 : volume / 100;
  }, [volume, muted]);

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

  const openPick = async (pick: (typeof PICKS)[number], play = false) => {
    setPickLoading(pick.title);
    try {
      if (pick.title === "Today's Top Hits") {
        const tracks = await searchSongs("Taylor Swift", 20);
        if (play) playQueue(tracks);
        else {
          setView({ kind: "search" });
          setQuery("Taylor Swift");
          setSearchState({ kind: "done", tracks, albums: [], artists: [] });
        }
        return;
      }
      const albums = await searchAlbums(pick.term, 8);
      const album =
        albums.find((a) => a.artist.toLowerCase().includes(pick.artist.split(" ")[0]!.toLowerCase())) ??
        albums[0];
      if (!album) throw new Error("not found");
      if (play) {
        const tracks = await albumTracks(album.id);
        playQueue(tracks);
      } else {
        await openAlbum(album);
      }
    } catch {
      os.notify("Spotify", `Couldn't load “${pick.title}” just now.`);
    } finally {
      setPickLoading(null);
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
    setPlaying(false);
    const item: EmbedItem = { type: m[1]!, id: m[2]!, title: "Spotify link", subtitle: m[1]! };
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
          <span className="absolute inset-0 flex items-center justify-center rounded bg-black/55 text-white opacity-0 transition group-hover:opacity-100">
            {isCurrent && playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
          </span>
        </button>
        <span className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => playQueue(context, index)}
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
          <ArtImg src={a.art} alt={`${a.title} cover art`} className="mb-3 aspect-square w-full rounded-md object-cover shadow-lg" />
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

  return (
    <div
      className="flex h-full flex-col bg-[#121212] text-[13px] text-[#b3b3b3]"
      onClick={() => menuFor !== null && setMenuFor(null)}
    >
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
            <h2 className="mb-1 mt-2 text-[22px] font-bold text-white">{greeting}, Brian</h2>
            <p className="mb-4 max-w-lg leading-relaxed">
              Search, play, like songs, and build playlists — everything happens
              right here in the app.
            </p>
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
                  <span className="block text-[12px]">{liked.length} songs</span>
                </span>
              </button>
              {playlists.slice(0, 5).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setView({ kind: "playlist", id: p.id })}
                  className="flex items-center gap-3 rounded-md bg-white/10 p-2 text-left transition hover:bg-white/15"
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
                    <span className="block text-[12px]">{p.tracks.length} songs</span>
                  </span>
                </button>
              ))}
            </div>

            <h3 className="mb-3 text-[19px] font-bold text-white">Made for Brian</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
              {PICKS.map((pick) => (
                <div key={pick.title} className="group relative rounded-lg bg-[#1f1f1f] p-3.5 transition hover:bg-[#2a2a2a]">
                  <button
                    type="button"
                    onClick={() => void openPick(pick)}
                    aria-label={`Open ${pick.title}`}
                    className="block w-full text-left"
                  >
                    <img src={pick.art} alt={`${pick.title} cover art`} className="mb-3 aspect-square w-full rounded-md object-cover shadow-lg" />
                    <span className="block truncate font-semibold text-white">{pick.title}</span>
                    <span className="mt-0.5 block truncate text-[12px] text-[#b3b3b3]">{pick.artist}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Play ${pick.title}`}
                    onClick={() => void openPick(pick, true)}
                    className="absolute right-5 top-[52%] flex h-11 w-11 items-center justify-center rounded-full bg-[#1ed760] text-black shadow-lg transition hover:scale-105"
                  >
                    {pickLoading === pick.title ? (
                      <LoaderCircle size={19} className="animate-spin" />
                    ) : (
                      <Play size={19} className="ml-0.5" fill="currentColor" />
                    )}
                  </button>
                </div>
              ))}
            </div>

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
                <ArtImg src={albumDetail.album.art} alt="" className="h-32 w-32 rounded-md object-cover shadow-2xl" />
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
                <p>{liked.length} songs</p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Play Liked Songs"
                    disabled={liked.length === 0}
                    onClick={() => playQueue(liked)}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1ed760] text-black transition hover:scale-105 disabled:opacity-40"
                  >
                    <Play size={20} className="ml-0.5" fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    disabled={liked.length === 0}
                    onClick={() => playQueue(liked, 0, true)}
                    className="flex items-center gap-1.5 rounded-full border border-white/30 px-3.5 py-1.5 font-semibold text-white hover:border-white disabled:opacity-40"
                  >
                    <Shuffle size={14} /> Shuffle
                  </button>
                </div>
              </div>
            </div>
            {liked.length === 0 ? (
              <p className="max-w-md leading-relaxed">
                Songs you like will live here. Tap the heart on any song to add it.
              </p>
            ) : (
              liked.map((t, i) => trackRow(t, liked, i, { number: true }))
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
                <ArtImg src={activePlaylist.tracks[0].art} alt="" className="h-28 w-28 rounded-md object-cover shadow-2xl" />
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
                <span className="block text-[12px]">Playlist · {liked.length} songs</span>
              </span>
            </button>

            {playlists.length > 0 && (
              <>
                <h3 className="mb-2 text-[17px] font-bold text-white">Playlists</h3>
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
                <h3 className="mb-3 text-[17px] font-bold text-white">Saved albums</h3>
                <div className="mb-5 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                  {savedAlbums.map(albumCard)}
                </div>
              </>
            )}

            {legacyLinks.length > 0 && (
              <>
                <h3 className="mb-2 text-[17px] font-bold text-white">Saved Spotify links</h3>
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
                          setEmbed(item);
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

            {liked.length === 0 && playlists.length === 0 && savedAlbums.length === 0 && legacyLinks.length === 0 && (
              <p className="max-w-md leading-relaxed">
                Nothing here yet. Like a song, save an album, or create a playlist
                and it will live here on this Mac.
              </p>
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
              onClick={() => playTrackAt(queue, i)}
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
          <iframe
            key={`${embed.type}:${embed.id}`}
            src={`https://open.spotify.com/embed/${embed.type}/${embed.id}?utm_source=generator&theme=0`}
            title={`Spotify player: ${embed.title}`}
            className="h-[152px] w-full rounded-xl border-0"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
          />
        </div>
      )}

      {/* Player bar */}
      {current && (
        <div className="shrink-0 border-t border-white/10 bg-[#181818] px-4 pb-3 pt-2">
          <div className="flex items-center gap-3">
            {current.art && <ArtImg src={current.art} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />}
            <span className="min-w-0 flex-1 sm:flex-none sm:basis-44">
              <span className="block truncate font-medium text-white">{current.title}</span>
              <span className="block truncate text-[12px]">
                {current.artist} · preview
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
          <div className="mt-1.5 flex items-center gap-2 text-[11px] tabular-nums text-[#8a8a8a]">
            <span className="w-8 text-right">{fmt(progress)}</span>
            <input
              aria-label="Seek"
              type="range"
              min={0}
              max={duration || 30}
              step={0.1}
              value={Math.min(progress, duration || 30)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = v;
                setProgress(v);
              }}
              className="h-1 flex-1 cursor-pointer accent-white"
            />
            <span className="w-8">{fmt(duration || 30)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// Safari: a working browser inside the desktop.
//
// Why it works now: pages are fetched by the server (fetchPage action) and
// rendered in a sandboxed frame, so sites that refuse iframe embedding
// (X-Frame-Options / frame-ancestors — Google, GitHub, YouTube, most news
// sites) still load here instead of coming up blank. Link clicks inside a
// page are reported back to Safari, so the address bar, Back/Forward, tabs,
// bookmarks, and history always match what's on screen. Address-bar searches
// render native results (webSearch action) instead of framing a search
// engine. YouTube watch links become embedded players. A "Live page" toggle
// loads the page directly in a frame for interactive sites that allow it,
// and opening in a real browser tab remains for pages that need a login.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
ChevronLeft,
ChevronRight,
ExternalLink,
Globe,
Home,
LoaderCircle,
Lock,
Plus,
RotateCcw,
Search,
Star,
WifiOff,
X,
} from "lucide-react";
import { api } from "./api";
import type { AppProps } from "./os";
import { ToolbarBtn } from "./apps1";

type Entry =
  | { kind: "start" }
  | { kind: "search"; query: string }
  | { kind: "page"; url: string }
  | { kind: "video"; url: string; videoId: string };

interface Tab {
  id: number;
  history: Entry[];
  index: number;
  reloadKey: number;
  mode: "proxy" | "live";
}

interface FetchedPage {
  ok: boolean;
  finalUrl: string;
  title: string;
  html: string;
  error: string;
  status?: number;
}

// Hosts verified to allow iframe embedding; if the server fetch is
// bot-blocked for one of these, Safari falls back to the live page.
const FRAMEABLE_HOSTS = [
  "wikipedia.org",
  "wikimedia.org",
  "archive.org",
  "weather.gov",
  "gutenberg.org",
  "openlibrary.org",
  "example.com",
  "bing.com",
];
const isFrameable = (url: string) => {
  const host = hostOf(url);
  return FRAMEABLE_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
};

interface SearchResult {
  title: string;
  url: string;
  source: string;
  snippet: string;
}

const SUGGESTED_SITES = [
  { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Main_Page" },
  { name: "YouTube", url: "https://www.youtube.com" },
  { name: "GitHub", url: "https://github.com" },
  { name: "BBC News", url: "https://www.bbc.com/news" },
  { name: "Weather.gov", url: "https://www.weather.gov" },
  { name: "Internet Archive", url: "https://archive.org" },
  { name: "ESPN", url: "https://www.espn.com" },
  { name: "Project Gutenberg", url: "https://www.gutenberg.org" },
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").split("/")[0] ?? url;
  }
}

function entryUrl(e: Entry): string | null {
  return e.kind === "page" || e.kind === "video" ? e.url : null;
}

function entryLabel(e: Entry, titles: Record<string, string>): string {
  if (e.kind === "start") return "Start Page";
  if (e.kind === "search") return e.query;
  return titles[e.url] || hostOf(e.url);
}

/** Turn a typed address into a history entry, or null for empty input. */
function addressToEntry(raw: string): Entry | null {
  const q = raw.trim();
  if (!q) return null;
  if (/^https?:\/\//i.test(q)) return urlToEntry(q);
  if (!/\s/.test(q) && /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]\S*)?$/.test(q))
    return urlToEntry(`https://${q}`);
  if (!/\s/.test(q) && /^localhost(:\d+)?([/?#]\S*)?$/.test(q))
    return { kind: "page", url: `http://${q}` };
  return { kind: "search", query: q };
}

/** Normalize a real URL: search-engine URLs become native searches, YouTube
 * watch links become embedded players, Spotify opens the Spotify app. */
function urlToEntry(rawUrl: string): Entry {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return { kind: "search", query: rawUrl };
  }
  const host = u.hostname.replace(/^www\./, "");
  // Search engines -> native results (they all refuse framing anyway).
  if (
    (host.startsWith("google.") && u.pathname.startsWith("/search")) ||
    (host === "bing.com" && u.pathname.startsWith("/search")) ||
    (host === "duckduckgo.com" && (u.searchParams.get("q") || u.pathname.startsWith("/html"))) ||
    (host === "search.brave.com" && u.pathname.startsWith("/search")) ||
    (host === "ecosia.org" && u.pathname.startsWith("/search")) ||
    (host === "mojeek.com" && u.pathname.startsWith("/search"))
  ) {
    const query = u.searchParams.get("q") ?? u.searchParams.get("query") ?? "";
    if (query) return { kind: "search", query };
  }
  if (host.startsWith("google.") && u.pathname === "/") return { kind: "start" };
  // YouTube watch / shorts / live / youtu.be -> embedded player.
  const ytId =
    host === "youtu.be"
      ? u.pathname.slice(1).split("/")[0]
      : host.endsWith("youtube.com")
        ? u.pathname === "/watch"
          ? (u.searchParams.get("v") ?? undefined)
          : u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{6,})/)?.[2]
        : undefined;
  if (ytId && /^[\w-]{6,}$/.test(ytId)) {
    return { kind: "video", url: rawUrl, videoId: ytId };
  }
  return { kind: "page", url: rawUrl };
}

function parseStringList(raw: string | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((b): b is string => typeof b === "string")
      : [];
  } catch {
    return [];
  }
}

function cleanSnippet(s: string): string {
  return s
    .replace(/^#+\s*/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}

export function SafariApp({ os }: AppProps) {
  const [tabs, setTabs] = useState<Tab[]>([
    { id: 1, history: [{ kind: "start" }], index: 0, reloadKey: 0, mode: "proxy" },
  ]);
  const [activeId, setActiveId] = useState(1);
  const [address, setAddress] = useState("");
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [pages, setPages] = useState<Record<string, FetchedPage | "loading">>({});
  const [searches, setSearches] = useState<
    Record<string, SearchResult[] | "loading" | "error">
  >({});
  const nextId = useRef(2);
  const frameRefs = useRef(new Map<number, HTMLIFrameElement>());
  const fetchingRef = useRef(new Set<string>());

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0]!;
  const activeEntry = active.history[active.index] ?? { kind: "start" as const };
  const activeUrl = entryUrl(activeEntry);

  const bookmarks = useMemo(() => parseStringList(os.settings["bookmarks"]), [os.settings]);
  const recent = useMemo(
    () => parseStringList(os.settings["safariHistory"]),
    [os.settings],
  );

  // Keep the address bar showing the active tab's current entry.
  useEffect(() => {
    setAddress(
      activeEntry.kind === "search"
        ? activeEntry.query
        : (activeUrl ?? ""),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, active.index, activeEntry.kind, activeUrl]);

  const patchTab = useCallback((id: number, patch: Partial<Tab>) => {
    setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);

  const navigate = useCallback(
    (tabId: number, entry: Entry) => {
      // Spotify links open the Spotify app on this Mac, not a web page.
      const url = entryUrl(entry);
      if (url && /(^|\.)spotify\.com$/i.test(hostOf(url))) {
        os.openApp("spotify");
        os.notify("Spotify", "Opened in the Spotify app.");
        return;
      }
      setTabs((ts) =>
        ts.map((t) => {
          if (t.id !== tabId) return t;
          const history = [...t.history.slice(0, t.index + 1), entry];
          return { ...t, history, index: history.length - 1, mode: "proxy" as const };
        }),
      );
      if (url) {
        const next = [url, ...recent.filter((r) => r !== url)].slice(0, 15);
        os.setSetting("safariHistory", JSON.stringify(next));
      }
    },
    [os, recent],
  );

  const go = (raw: string) => {
    const entry = addressToEntry(raw);
    if (!entry) return;
    const url = entryUrl(entry);
    if (url && url === activeUrl) {
      reload();
      return;
    }
    navigate(activeId, entry);
  };

  const reload = () => {
    if (activeEntry.kind === "page" && active.mode === "proxy") {
      setPages((p) => {
        const next = { ...p };
        delete next[activeEntry.url];
        return next;
      });
      fetchingRef.current.delete(activeEntry.url);
    }
    if (activeEntry.kind === "search") {
      setSearches((s) => {
        const next = { ...s };
        delete next[activeEntry.query];
        return next;
      });
      fetchingRef.current.delete(`search:${activeEntry.query}`);
    }
    patchTab(activeId, { reloadKey: active.reloadKey + 1 });
  };

  const step = (delta: number) => {
    const index = active.index + delta;
    if (index < 0 || index >= active.history.length) return;
    patchTab(activeId, { index, mode: "proxy" });
  };

  const newTab = (entry: Entry = { kind: "start" }) => {
    const id = nextId.current++;
    setTabs((ts) => [
      ...ts,
      { id, history: [entry], index: 0, reloadKey: 0, mode: "proxy" },
    ]);
    setActiveId(id);
  };

  const closeTab = (id: number) => {
    setTabs((ts) => {
      const next = ts.filter((t) => t.id !== id);
      if (next.length === 0) {
        const freshId = nextId.current++;
        setActiveId(freshId);
        return [
          { id: freshId, history: [{ kind: "start" as const }], index: 0, reloadKey: 0, mode: "proxy" as const },
        ];
      }
      if (id === activeId) setActiveId(next[next.length - 1]!.id);
      return next;
    });
  };

  const toggleBookmark = () => {
    if (!activeUrl) return;
    const next = bookmarks.includes(activeUrl)
      ? bookmarks.filter((b) => b !== activeUrl)
      : [...bookmarks, activeUrl];
    os.setSetting("bookmarks", JSON.stringify(next));
  };

  // Fetch proxied pages for every tab's current entry (cached by URL).
  useEffect(() => {
    for (const t of tabs) {
      const entry = t.history[t.index];
      if (!entry || entry.kind !== "page" || t.mode !== "proxy") continue;
      const url = entry.url;
      if (pages[url] || fetchingRef.current.has(url)) continue;
      fetchingRef.current.add(url);
      setPages((p) => ({ ...p, [url]: "loading" }));
      const ownerTabId = t.id;
      api
        .fetchPage({ url })
        .then((res) => {
          setPages((p) => ({ ...p, [url]: res }));
          if (!res.ok && isFrameable(url)) {
            patchTab(ownerTabId, { mode: "live" });
          }
          if (res.title) setTitles((tt) => ({ ...tt, [url]: res.title }));
          // Follow redirects in the address bar.
          if (res.ok && res.finalUrl && res.finalUrl !== url) {
            setTabs((ts) =>
              ts.map((tab) => {
                const cur = tab.history[tab.index];
                if (!cur || cur.kind !== "page" || cur.url !== url) return tab;
                const history = [...tab.history];
                history[tab.index] = { kind: "page", url: res.finalUrl };
                return { ...tab, history };
              }),
            );
            setPages((p) => ({ ...p, [res.finalUrl]: res }));
            if (res.title)
              setTitles((tt) => ({ ...tt, [res.finalUrl]: res.title }));
          }
        })
        .catch(() => {
          setPages((p) => ({
            ...p,
            [url]: {
              ok: false,
              finalUrl: url,
              title: "",
              html: "",
              error: "Safari couldn't load that page.",
            },
          }));
        })
        .finally(() => fetchingRef.current.delete(url));
    }
  }, [tabs, pages]);

  // Run native searches for search entries (cached by query).
  useEffect(() => {
    for (const t of tabs) {
      const entry = t.history[t.index];
      if (!entry || entry.kind !== "search") continue;
      const q = entry.query;
      if (searches[q] || fetchingRef.current.has(`search:${q}`)) continue;
      fetchingRef.current.add(`search:${q}`);
      setSearches((s) => ({ ...s, [q]: "loading" }));
      api
        .webSearch({ query: q })
        .then((res) => setSearches((s) => ({ ...s, [q]: res.results })))
        .catch(() => setSearches((s) => ({ ...s, [q]: "error" })))
        .finally(() => fetchingRef.current.delete(`search:${q}`));
    }
  }, [tabs, searches]);

  // Link clicks inside proxied pages navigate the tab that owns the frame.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; url?: string } | null;
      if (!data || data.type !== "safari-nav" || typeof data.url !== "string")
        return;
      let ownerId: number | null = null;
      for (const [tabId, frame] of frameRefs.current) {
        if (frame.contentWindow && frame.contentWindow === e.source) {
          ownerId = tabId;
          break;
        }
      }
      if (ownerId === null) return;
      navigate(ownerId, urlToEntry(data.url));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [navigate, activeId]);

  const activePage =
    activeEntry.kind === "page" ? pages[activeEntry.url] : undefined;
  const isLoading =
    (activeEntry.kind === "page" && active.mode === "proxy" && activePage === "loading") ||
    (activeEntry.kind === "search" && searches[activeEntry.query] === "loading");

  const siteTile = (name: string, url: string) => (
    <button
      key={url}
      type="button"
      onClick={() => navigate(activeId, urlToEntry(url))}
      className="flex flex-col items-center gap-2 rounded-xl bg-black/5 p-4 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--accent)] text-lg font-bold text-white">
        {(name[0] ?? "?").toUpperCase()}
      </span>
      <span className="w-full truncate text-center font-medium">{name}</span>
      <span className="w-full truncate text-center text-[11px] text-[var(--win-dim)]">
        {hostOf(url)}
      </span>
    </button>
  );

  const renderEntry = (tab: Tab) => {
    const entry = tab.history[tab.index] ?? { kind: "start" as const };
    const isActive = tab.id === activeId;
    const wrap = (node: React.ReactNode) => (
      <div
        key={tab.id}
        className={`absolute inset-0 ${isActive ? "" : "invisible"}`}
        aria-hidden={!isActive}
      >
        {node}
      </div>
    );

    if (entry.kind === "start") {
      if (!isActive) return wrap(null);
      return wrap(
        <div className="h-full overflow-y-auto bg-[var(--win-bg)] p-6">
          <form
            className="mx-auto mb-8 mt-2 max-w-xl"
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.querySelector("input");
              if (input) go(input.value);
            }}
          >
            <div className="relative">
              <Search
                size={17}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--win-dim)]"
              />
              <input
                aria-label="Search or enter website name"
                placeholder="Search or enter website name"
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                className="h-12 w-full rounded-2xl bg-black/10 pl-11 pr-4 text-[15px] outline-none focus:ring-2 focus:ring-[var(--accent)] dark:bg-white/10"
              />
            </div>
          </form>
          <h2 className="mb-3 text-xl font-bold">Favorites</h2>
          {bookmarks.length === 0 ? (
            <p className="mb-6 max-w-md text-[var(--win-dim)]">
              No favorites yet. Visit a page, then tap the star to keep it here.
            </p>
          ) : (
            <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
              {bookmarks.map((b) => siteTile(titles[b] || hostOf(b), b))}
            </div>
          )}
          {recent.length > 0 && (
            <>
              <div className="mb-3 flex items-center gap-3">
                <h2 className="text-xl font-bold">Recently Visited</h2>
                <button
                  type="button"
                  onClick={() => os.setSetting("safariHistory", "[]")}
                  className="text-[12px] text-[var(--accent)] hover:underline"
                >
                  Clear
                </button>
              </div>
              <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
                {recent.slice(0, 8).map((r) => siteTile(titles[r] || hostOf(r), r))}
              </div>
            </>
          )}
          <h2 className="mb-3 text-xl font-bold">Suggested Sites</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
            {SUGGESTED_SITES.map((s) => siteTile(s.name, s.url))}
          </div>
        </div>,
      );
    }

    if ((os.settings["wifi"] ?? "on") !== "on") {
      if (!isActive) return wrap(null);
      return wrap(
        <div className="flex h-full items-center justify-center overflow-y-auto bg-[var(--win-bg)] p-6">
          <div className="w-full max-w-sm text-center">
            <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-black/10 dark:bg-white/10">
              <WifiOff size={28} />
            </span>
            <h2 className="mb-2 text-lg font-bold">You are not connected to the Internet</h2>
            <p className="mb-5 text-[13px] leading-relaxed text-[var(--win-dim)]">
              Wi-Fi is turned off. Turn it on in System Settings to browse.
            </p>
            <button
              type="button"
              onClick={() => os.openApp("settings", { pane: "wifi" })}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-white hover:brightness-110"
            >
              Open Wi-Fi Settings
            </button>
          </div>
        </div>,
      );
    }

    if (entry.kind === "search") {
      if (!isActive) return wrap(null);
      const state = searches[entry.query];
      return wrap(
        <div className="h-full overflow-y-auto bg-[var(--win-bg)] px-5 py-4">
          <div className="mx-auto max-w-2xl">
            <p className="mb-4 text-[12px] font-medium uppercase tracking-wide text-[var(--win-dim)]">
              Search results
            </p>
            {state === "loading" || state === undefined ? (
              <p className="flex items-center gap-2 text-[var(--win-dim)]">
                <LoaderCircle size={16} className="animate-spin" /> Searching for
                “{entry.query}”…
              </p>
            ) : state === "error" ? (
              <div>
                <p className="mb-3">Search couldn't run just now.</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={reload}
                    className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 font-semibold text-white"
                  >
                    Try again
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(tab.id, {
                        kind: "page",
                        url: `https://www.bing.com/search?q=${encodeURIComponent(entry.query)}`,
                      })
                    }
                    className="rounded-lg bg-black/10 px-3.5 py-1.5 font-semibold dark:bg-white/10"
                  >
                    Open Bing results
                  </button>
                </div>
              </div>
            ) : state.length === 0 ? (
              <p>No results for “{entry.query}”. Try different words.</p>
            ) : (
              <ul className="flex flex-col gap-5">
                {state.map((r) => (
                  <li key={r.url}>
                    <button
                      type="button"
                      onClick={() => navigate(tab.id, urlToEntry(r.url))}
                      className="block w-full text-left"
                    >
                      <span className="mb-0.5 flex items-center gap-2 text-[12px] text-[var(--win-dim)]">
                        <span className="flex h-5 w-5 items-center justify-center rounded bg-black/10 text-[10px] font-bold dark:bg-white/15">
                          {(hostOf(r.url)[0] ?? "?").toUpperCase()}
                        </span>
                        {hostOf(r.url)}
                      </span>
                      <span className="block text-[17px] font-medium leading-snug text-[var(--accent)] hover:underline">
                        {r.title || r.url}
                      </span>
                      {r.snippet && (
                        <span className="mt-0.5 block text-[13px] leading-relaxed text-[var(--win-dim)]">
                          {cleanSnippet(r.snippet)}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>,
      );
    }

    if (entry.kind === "video") {
      return wrap(
        <div className="flex h-full flex-col bg-black">
          <iframe
            key={`${tab.id}:${entry.videoId}:${tab.reloadKey}`}
            src={`https://www.youtube-nocookie.com/embed/${entry.videoId}?rel=0`}
            title="YouTube video player"
            className="min-h-0 w-full flex-1 border-0"
            allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            allowFullScreen
          />
          <div className="flex items-center gap-3 bg-[#1c1c1e] px-4 py-2.5 text-[12.5px] text-white/80">
            <span className="min-w-0 flex-1 truncate">
              Playing in Safari · {hostOf(entry.url)}
            </span>
            <button
              type="button"
              onClick={() => navigate(tab.id, { kind: "search", query: "YouTube" })}
              className="shrink-0 rounded-full bg-white/15 px-3 py-1 font-medium text-white hover:bg-white/25"
            >
              Search videos
            </button>
            <a
              href={entry.url}
              target="_blank"
              rel="noreferrer"
              className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-3 py-1 font-medium text-white hover:bg-white/25"
            >
              <ExternalLink size={12} /> YouTube
            </a>
          </div>
        </div>,
      );
    }

    // Regular page.
    if (tab.mode === "live") {
      return wrap(
        <iframe
          key={`${tab.id}:live:${entry.url}:${tab.reloadKey}`}
          ref={(el) => {
            if (el) frameRefs.current.set(tab.id, el);
          }}
          src={entry.url}
          title={`Web page: ${hostOf(entry.url)}`}
          className="h-full w-full border-0 bg-white"
          sandbox="allow-scripts allow-forms allow-popups allow-presentation"
          allow="fullscreen; autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
        />,
      );
    }

    const page = pages[entry.url];
    if (page === "loading" || page === undefined) {
      return wrap(
        <div className="flex h-full flex-col items-center justify-center gap-3 bg-[var(--win-bg)] text-[var(--win-dim)]">
          <LoaderCircle size={26} className="animate-spin" />
          <p>Loading {hostOf(entry.url)}…</p>
        </div>,
      );
    }
    if (!page.ok) {
      if (!isActive) return wrap(null);
      return wrap(
        <div className="flex h-full items-center justify-center overflow-y-auto bg-[var(--win-bg)] p-6">
          <div className="w-full max-w-sm text-center">
            <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-black/10 dark:bg-white/10">
              <WifiOff size={28} />
            </span>
            <h2 className="mb-2 text-lg font-bold">
              Safari can't load {hostOf(entry.url)}
            </h2>
            <p className="mb-5 text-[13px] leading-relaxed text-[var(--win-dim)]">
              {page.error} Pages that need you signed in, or that block other
              browsers from showing them, work in a full browser tab.
            </p>
            <div className="flex flex-col items-center gap-2">
              <a
                href={entry.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-white hover:brightness-110"
              >
                <ExternalLink size={15} /> Open in a new tab
              </a>
              <button
                type="button"
                onClick={() => patchTab(tab.id, { mode: "live" })}
                className="rounded-lg bg-black/10 px-4 py-2 font-semibold dark:bg-white/10"
              >
                Try the live page here
              </button>
              <button
                type="button"
                onClick={reload}
                className="px-3 py-1.5 text-[12.5px] text-[var(--win-dim)] hover:underline"
              >
                Reload
              </button>
            </div>
          </div>
        </div>,
      );
    }
    return wrap(
      <iframe
        key={`${tab.id}:proxy:${entry.url}:${tab.reloadKey}`}
        ref={(el) => {
          if (el) frameRefs.current.set(tab.id, el);
        }}
        srcDoc={page.html}
        title={page.title || `Web page: ${hostOf(entry.url)}`}
        className="h-full w-full border-0 bg-white"
        // Sandboxed WITHOUT allow-same-origin: fetched third-party HTML
        // runs in an opaque origin, so a visited site can never reach
        // this desktop's storage, settings, or action endpoints. Link
        // clicks still reach Safari via the injected postMessage hook.
        sandbox="allow-scripts allow-forms allow-presentation"
        allow="fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-write"
      />,
    );
  };

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      {/* Tab bar */}
      <div className="mac-toolbar flex items-center gap-1.5 overflow-x-auto px-2.5 py-[6px]">
        {tabs.map((t) => {
          const entry = t.history[t.index] ?? { kind: "start" as const };
          const label = entryLabel(entry, titles);
          return (
            <div
              key={t.id}
              className={`group flex h-[30px] w-44 shrink-0 items-center gap-1 rounded-[8px] px-2.5 transition ${
                t.id === activeId
                  ? "bg-[var(--win-bg)] shadow-[0_1px_5px_rgba(0,0,0,0.22),inset_0_0_0_0.5px_rgba(0,0,0,0.06)]"
                  : "bg-black/5 hover:bg-black/9 dark:bg-white/6 dark:hover:bg-white/10"
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveId(t.id)}
                aria-label={`Tab: ${label}`}
                className="min-w-0 flex-1 truncate text-left"
              >
                {label}
              </button>
              <button
                type="button"
                aria-label={`Close tab ${label}`}
                onClick={() => closeTab(t.id)}
                className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/15"
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          aria-label="New tab"
          onClick={() => newTab()}
          className="flex h-[28px] w-[30px] shrink-0 items-center justify-center rounded-[6px] text-[var(--win-dim)] transition hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
        >
          <Plus size={15} />
        </button>
      </div>

      {/* Toolbar */}
      <div className="mac-toolbar relative flex items-center gap-0.5 px-2 py-[6px]">
        <ToolbarBtn label="Back" onClick={() => step(-1)} disabled={active.index <= 0}>
          <ChevronLeft size={18} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Forward"
          onClick={() => step(1)}
          disabled={active.index >= active.history.length - 1}
        >
          <ChevronRight size={18} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Reload page"
          onClick={reload}
          disabled={activeEntry.kind === "start"}
        >
          <RotateCcw size={15} className={isLoading ? "animate-spin" : ""} />
        </ToolbarBtn>
        <ToolbarBtn
          label="Start page"
          onClick={() => navigate(activeId, { kind: "start" })}
        >
          <Home size={16} />
        </ToolbarBtn>
        <form
          className="mx-auto min-w-0 w-full max-w-[560px] flex-1 px-2"
          onSubmit={(e) => {
            e.preventDefault();
            go(address);
            (e.target as HTMLFormElement).querySelector("input")?.blur();
          }}
        >
          <div className="relative">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--win-dim)]">
              {activeUrl?.startsWith("https://") ? (
                <Lock size={12} />
              ) : (
                <Search size={13} />
              )}
            </span>
            <input
              aria-label="Address and search"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setAddress(activeEntry.kind === "search" ? activeEntry.query : (activeUrl ?? ""));
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search or enter website name"
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              className="mac-searchfield h-[30px] w-full !rounded-[9px] pl-8 pr-3 text-center text-[13.5px] placeholder:text-[var(--win-dim)] focus:text-left"
            />
          </div>
        </form>
        {activeEntry.kind === "page" && (
          <button
            type="button"
            aria-label={
              active.mode === "live"
                ? "Back to in-browser page"
                : "Load live page directly"
            }
            aria-pressed={active.mode === "live"}
            title={
              active.mode === "live"
                ? "Live page — click for the in-browser version (links stay in Safari)"
                : "Load the live page directly (for interactive sites)"
            }
            onClick={() =>
              patchTab(activeId, { mode: active.mode === "live" ? "proxy" : "live" })
            }
            className={`flex h-[28px] shrink-0 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium ${
              active.mode === "live"
                ? "bg-[var(--accent)] text-white"
                : "text-[var(--win-dim)] hover:bg-black/10 hover:text-[var(--win-text)] dark:hover:bg-white/10"
            }`}
          >
            <Globe size={14} />
            <span className="hidden sm:inline">Live</span>
          </button>
        )}
        <ToolbarBtn
          label={
            activeUrl && bookmarks.includes(activeUrl)
              ? "Remove bookmark"
              : "Bookmark this page"
          }
          onClick={toggleBookmark}
          disabled={!activeUrl}
        >
          <Star
            size={16}
            fill={activeUrl && bookmarks.includes(activeUrl) ? "currentColor" : "none"}
          />
        </ToolbarBtn>
        {activeUrl ? (
          <a
            href={activeUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Open in new tab"
            title="Open in new tab"
            className="flex h-[28px] w-[30px] shrink-0 items-center justify-center rounded-[6px] text-[var(--win-dim)] transition hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
          >
            <ExternalLink size={16} />
          </a>
        ) : (
          <span className="flex h-[28px] w-[30px] shrink-0 items-center justify-center text-[var(--win-dim)] opacity-30">
            <ExternalLink size={16} />
          </span>
        )}
        {isLoading && (
          <div className="absolute inset-x-0 bottom-0 h-[2.5px] overflow-hidden">
            <div className="safari-loadbar h-full w-1/3 rounded bg-[var(--accent)]" />
          </div>
        )}
      </div>

      {/* Page area */}
      <div className="relative min-h-0 flex-1 bg-white dark:bg-[#1c1c1e]">
        {tabs.map(renderEntry)}
      </div>
    </div>
  );
}

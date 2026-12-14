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
ChevronDown,
ChevronLeft,
ChevronRight,
ChevronUp,
Download,
ExternalLink,
EyeOff,
Globe,
Home,
LoaderCircle,
Lock,
Minus,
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
  | { kind: "page"; url: string; body?: string }
  | { kind: "video"; url: string; videoId: string };

interface Tab {
  id: number;
  history: Entry[];
  index: number;
  reloadKey: number;
  mode: "proxy" | "live";
  private?: boolean;
  zoom: number;
}

interface FetchedPage {
  ok: boolean;
  finalUrl: string;
  title: string;
  html: string;
  error: string;
  status?: number;
  favicon?: string;
  contentType?: string;
}

interface SavedSite {
  url: string;
  title: string;
  at: number;
  count: number;
}

interface DownloadItem {
  url: string;
  name: string;
  contentType: string;
  at: number;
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

function parseSavedSites(raw: string | undefined): SavedSite[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    const out: SavedSite[] = [];
    for (const row of parsed) {
      if (typeof row === "string" && row) {
        // Legacy format: bare URL list.
        out.push({ url: row, title: "", at: 0, count: 1 });
      } else if (row && typeof row === "object") {
        const r = row as Partial<SavedSite>;
        if (typeof r.url === "string" && r.url)
          out.push({
            url: r.url,
            title: typeof r.title === "string" ? r.title : "",
            at: typeof r.at === "number" ? r.at : 0,
            count: typeof r.count === "number" ? r.count : 1,
          });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function parseDownloads(raw: string | undefined): DownloadItem[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is DownloadItem =>
        !!r && typeof r === "object" && typeof (r as DownloadItem).url === "string",
    );
  } catch {
    return [];
  }
}

const pageKey = (e: Entry): string =>
  e.kind === "page" ? (e.body ? `${e.url}\nPOST\n${e.body}` : e.url) : "";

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
    { id: 1, history: [{ kind: "start" }], index: 0, reloadKey: 0, mode: "proxy", zoom: 1 },
  ]);
  const [activeId, setActiveId] = useState(1);
  const [address, setAddress] = useState("");
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [pages, setPages] = useState<Record<string, FetchedPage | "loading">>({});
  const [searches, setSearches] = useState<
    Record<string, SearchResult[] | "loading" | "error">
  >({});
  const [favicons, setFavicons] = useState<Record<string, string>>({});
  const [addressFocused, setAddressFocused] = useState(false);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const [findFound, setFindFound] = useState<boolean | null>(null);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [emptyTabs, setEmptyTabs] = useState<Set<number>>(new Set());
  const [dragTabId, setDragTabId] = useState<number | null>(null);
  const nextId = useRef(2);
  const frameRefs = useRef(new Map<number, HTMLIFrameElement>());
  const fetchingRef = useRef(new Set<string>());
  const cancelledRef = useRef(new Set<string>());
  const recordedDownloadsRef = useRef(new Set<string>());

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0]!;
  const activeEntry = active.history[active.index] ?? { kind: "start" as const };
  const activeUrl = entryUrl(activeEntry);

  const bookmarkSites = useMemo(
    () => parseSavedSites(os.settings["bookmarks"]),
    [os.settings],
  );
  const bookmarks = useMemo(() => bookmarkSites.map((b) => b.url), [bookmarkSites]);
  const historySites = useMemo(
    () => parseSavedSites(os.settings["safariHistory"]),
    [os.settings],
  );
  const recent = useMemo(
    () => [...historySites].sort((a, b) => b.at - a.at),
    [historySites],
  );
  const frequent = useMemo(
    () =>
      [...historySites]
        .filter((h) => h.count > 1)
        .sort((a, b) => b.count - a.count || b.at - a.at)
        .slice(0, 8),
    [historySites],
  );
  const downloads = useMemo(
    () => parseDownloads(os.settings["safariDownloads"]),
    [os.settings],
  );
  const historyRef = useRef(historySites);
  historyRef.current = historySites;
  const bookmarksRef = useRef(bookmarkSites);
  bookmarksRef.current = bookmarkSites;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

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
      setEmptyTabs((prev) => {
        if (!prev.has(tabId)) return prev;
        const next = new Set(prev);
        next.delete(tabId);
        return next;
      });
      const tab = tabsRef.current.find((t) => t.id === tabId);
      if (url && !tab?.private) {
        const existing = historyRef.current.find((h) => h.url === url);
        const next: SavedSite[] = [
          {
            url,
            title: existing?.title ?? "",
            at: Date.now(),
            count: (existing?.count ?? 0) + 1,
          },
          ...historyRef.current.filter((h) => h.url !== url),
        ].slice(0, 60);
        os.setSetting("safariHistory", JSON.stringify(next));
      }
    },
    [os],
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
      const key = pageKey(activeEntry);
      cancelledRef.current.delete(key);
      setPages((p) => {
        const next = { ...p };
        delete next[key];
        return next;
      });
      fetchingRef.current.delete(key);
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

  const newTab = (entry: Entry = { kind: "start" }, isPrivate = false) => {
    const id = nextId.current++;
    setTabs((ts) => [
      ...ts,
      { id, history: [entry], index: 0, reloadKey: 0, mode: "proxy", zoom: 1, private: isPrivate },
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
          { id: freshId, history: [{ kind: "start" as const }], index: 0, reloadKey: 0, mode: "proxy" as const, zoom: 1 },
        ];
      }
      if (id === activeId) setActiveId(next[next.length - 1]!.id);
      return next;
    });
  };

  const toggleBookmark = () => {
    if (!activeUrl) return;
    const next = bookmarks.includes(activeUrl)
      ? bookmarkSites.filter((b) => b.url !== activeUrl)
      : [
          ...bookmarkSites,
          {
            url: activeUrl,
            title: titles[activeUrl] ?? "",
            at: Date.now(),
            count: 1,
          },
        ];
    os.setSetting("bookmarks", JSON.stringify(next));
  };

  const stopLoading = () => {
    if (activeEntry.kind === "page") {
      const key = pageKey(activeEntry);
      cancelledRef.current.add(key);
      fetchingRef.current.delete(key);
      setPages((p) => ({
        ...p,
        [key]: {
          ok: false,
          finalUrl: activeEntry.url,
          title: "",
          html: "",
          error: "Loading stopped.",
          status: 0,
        },
      }));
    }
    if (activeEntry.kind === "search") {
      cancelledRef.current.add(`search:${activeEntry.query}`);
      fetchingRef.current.delete(`search:${activeEntry.query}`);
      setSearches((prev) => ({ ...prev, [activeEntry.query]: "error" }));
    }
  };

  // Fetch proxied pages for every tab's current entry (cached by URL).
  useEffect(() => {
    for (const t of tabs) {
      const entry = t.history[t.index];
      if (!entry || entry.kind !== "page" || t.mode !== "proxy") continue;
      const url = entry.url;
      const key = pageKey(entry);
      if (pages[key] || fetchingRef.current.has(key)) continue;
      if (cancelledRef.current.has(key)) continue;
      fetchingRef.current.add(key);
      setPages((p) => ({ ...p, [key]: "loading" }));
      const ownerTabId = t.id;
      const ownerPrivate = !!t.private;
      api
        .fetchPage({
          url,
          method: entry.body ? "POST" : "GET",
          body: entry.body ?? "",
        })
        .then((res) => {
          if (cancelledRef.current.has(key)) return;
          setPages((p) => ({ ...p, [key]: res }));
          if (!res.ok && isFrameable(url) && !res.contentType) {
            patchTab(ownerTabId, { mode: "live" });
          }
          if (res.favicon)
            setFavicons((f) => ({ ...f, [url]: res.favicon!, [res.finalUrl]: res.favicon! }));
          if (res.title) {
            setTitles((tt) => ({ ...tt, [url]: res.title, [res.finalUrl]: res.title }));
            // Persist the real title into history/bookmarks.
            if (!ownerPrivate) {
              const hist = historyRef.current;
              if (hist.some((h) => h.url === url && h.title !== res.title)) {
                os.setSetting(
                  "safariHistory",
                  JSON.stringify(
                    hist.map((h) => (h.url === url ? { ...h, title: res.title } : h)),
                  ),
                );
              }
            }
            const marks = bookmarksRef.current;
            if (marks.some((b) => b.url === url && b.title !== res.title)) {
              os.setSetting(
                "bookmarks",
                JSON.stringify(
                  marks.map((b) => (b.url === url ? { ...b, title: res.title } : b)),
                ),
              );
            }
          }
          // Non-HTML: record a download (once per address per session).
          if (
            !res.ok &&
            res.contentType &&
            !/text\/html/i.test(res.contentType) &&
            !recordedDownloadsRef.current.has(res.finalUrl)
          ) {
            recordedDownloadsRef.current.add(res.finalUrl);
            const name =
              decodeURIComponent(
                new URL(res.finalUrl).pathname.split("/").filter(Boolean).pop() ??
                  hostOf(res.finalUrl),
              ) || hostOf(res.finalUrl);
            const item: DownloadItem = {
              url: res.finalUrl,
              name,
              contentType: res.contentType,
              at: Date.now(),
            };
            os.setSetting(
              "safariDownloads",
              JSON.stringify(
                [item, ...downloads.filter((d) => d.url !== item.url)].slice(0, 30),
              ),
            );
            os.notify("Downloads", `${name} is ready in Safari downloads.`);
          }
          // Follow redirects in the address bar.
          if (res.ok && res.finalUrl && res.finalUrl !== url && !entry.body) {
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
          }
        })
        .catch(() => {
          if (cancelledRef.current.has(key)) return;
          setPages((p) => ({
            ...p,
            [key]: {
              ok: false,
              finalUrl: url,
              title: "",
              html: "",
              error: "Safari couldn't load that page.",
            },
          }));
        })
        .finally(() => fetchingRef.current.delete(key));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs, pages]);

  // Run native searches for search entries (cached by query).
  useEffect(() => {
    for (const t of tabs) {
      const entry = t.history[t.index];
      if (!entry || entry.kind !== "search") continue;
      const q = entry.query;
      if (searches[q] || fetchingRef.current.has(`search:${q}`)) continue;
      if (cancelledRef.current.has(`search:${q}`)) continue;
      fetchingRef.current.add(`search:${q}`);
      setSearches((s) => ({ ...s, [q]: "loading" }));
      api
        .webSearch({ query: q })
        .then((res) => {
          if (!cancelledRef.current.has(`search:${q}`))
            setSearches((s) => ({ ...s, [q]: res.results }));
        })
        .catch(() => {
          if (!cancelledRef.current.has(`search:${q}`))
            setSearches((s) => ({ ...s, [q]: "error" }));
        })
        .finally(() => fetchingRef.current.delete(`search:${q}`));
    }
  }, [tabs, searches]);

  // Link clicks and form submits inside proxied pages navigate the tab
  // that owns the frame (or a new tab for _blank / Cmd-click).
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as {
        type?: string;
        url?: string;
        newTab?: boolean;
        body?: string;
        reason?: string;
        found?: boolean;
      } | null;
      if (!data || typeof data.type !== "string") return;
      let ownerId: number | null = null;
      for (const [tabId, frame] of frameRefs.current) {
        if (frame.contentWindow && frame.contentWindow === e.source) {
          ownerId = tabId;
          break;
        }
      }
      if (ownerId === null) return;
      if (data.type === "safari-nav" && typeof data.url === "string") {
        const entry = urlToEntry(data.url);
        if (data.newTab) newTab(entry);
        else navigate(ownerId, entry);
      } else if (data.type === "safari-form" && typeof data.url === "string") {
        navigate(ownerId, {
          kind: "page",
          url: data.url,
          body: typeof data.body === "string" ? data.body : "",
        });
      } else if (data.type === "safari-blocked") {
        os.notify(
          "Safari",
          "Sign-in forms don't run in the in-browser page. Use Live page or open it in a new tab to sign in.",
        );
      } else if (data.type === "safari-empty") {
        setEmptyTabs((prev) => new Set(prev).add(ownerId!));
      } else if (data.type === "safari-find-result") {
        setFindFound(!!data.found);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, activeId]);

  const activePage =
    activeEntry.kind === "page" ? pages[pageKey(activeEntry)] : undefined;
  const isLoading =
    (activeEntry.kind === "page" && active.mode === "proxy" && activePage === "loading") ||
    (activeEntry.kind === "search" && searches[activeEntry.query] === "loading");

  // Zoom applies inside the proxied frame; re-send after each load.
  useEffect(() => {
    if (activeEntry.kind !== "page" || active.mode !== "proxy") return;
    if (!activePage || activePage === "loading" || !activePage.ok) return;
    frameRefs.current
      .get(activeId)
      ?.contentWindow?.postMessage(
        { type: "safari-zoom", level: active.zoom },
        "*",
      );
  }, [activeId, active.zoom, active.mode, activeEntry, activePage]);

  const setZoom = (level: number) => {
    const zoom = Math.min(2.5, Math.max(0.5, Math.round(level * 100) / 100));
    patchTab(activeId, { zoom });
  };

  const runFind = (backwards = false) => {
    if (!findText.trim()) return;
    setFindFound(null);
    frameRefs.current
      .get(activeId)
      ?.contentWindow?.postMessage(
        { type: "safari-find", text: findText, backwards },
        "*",
      );
  };

  // Address-bar suggestions from bookmarks, history, and suggested sites.
  const suggestions = useMemo(() => {
    const q = address.trim().toLowerCase();
    if (!addressFocused || q.length < 2) return [];
    if (activeUrl && q === activeUrl.toLowerCase()) return [];
    const seen = new Set<string>();
    const pool: Array<{ url: string; title: string; kind: string }> = [
      ...bookmarkSites.map((b) => ({ url: b.url, title: b.title, kind: "Bookmark" })),
      ...recent.map((h) => ({ url: h.url, title: h.title, kind: "History" })),
      ...SUGGESTED_SITES.map((x) => ({ url: x.url, title: x.name, kind: "Site" })),
    ];
    const out: typeof pool = [];
    for (const item of pool) {
      if (seen.has(item.url)) continue;
      const hay = `${item.title} ${item.url} ${hostOf(item.url)}`.toLowerCase();
      if (!hay.includes(q)) continue;
      seen.add(item.url);
      out.push(item);
      if (out.length >= 7) break;
    }
    return out;
  }, [address, addressFocused, activeUrl, bookmarkSites, recent]);

  const faviconFor = (url: string): string =>
    favicons[url] ?? `https://${hostOf(url)}/favicon.ico`;

  const siteTile = (name: string, url: string) => (
    <button
      key={url}
      type="button"
      onClick={() => navigate(activeId, urlToEntry(url))}
      className="flex flex-col items-center gap-2 rounded-xl bg-black/5 p-4 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
    >
      <span className="relative flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg bg-[var(--accent)] text-lg font-bold text-white">
        {(name[0] ?? "?").toUpperCase()}
        <img
          src={faviconFor(url)}
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full bg-white object-contain p-1.5"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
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
          {tab.private && (
            <p className="mb-6 flex items-center gap-2 rounded-xl bg-black/8 px-4 py-3 font-medium dark:bg-white/10">
              <EyeOff size={16} /> Private tab — pages you visit here aren't
              saved to history.
            </p>
          )}
          <h2 className="mb-3 text-xl font-bold">Favorites</h2>
          {bookmarkSites.length === 0 ? (
            <p className="mb-6 max-w-md text-[var(--win-dim)]">
              No favorites yet. Visit a page, then tap the star to keep it here.
            </p>
          ) : (
            <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
              {bookmarkSites.map((b) =>
                siteTile(b.title || titles[b.url] || hostOf(b.url), b.url),
              )}
            </div>
          )}
          {frequent.length > 0 && !tab.private && (
            <>
              <h2 className="mb-3 text-xl font-bold">Frequently Visited</h2>
              <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
                {frequent.map((r) =>
                  siteTile(r.title || titles[r.url] || hostOf(r.url), r.url),
                )}
              </div>
            </>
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
                {recent
                  .slice(0, 8)
                  .map((r) =>
                    siteTile(r.title || titles[r.url] || hostOf(r.url), r.url),
                  )}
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

    const page = pages[pageKey(entry)];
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
      const isDownload =
        !!page.contentType && !/text\/html/i.test(page.contentType);
      if (isDownload) {
        const fileName =
          decodeURIComponent(
            new URL(page.finalUrl || entry.url).pathname
              .split("/")
              .filter(Boolean)
              .pop() ?? hostOf(entry.url),
          ) || hostOf(entry.url);
        return wrap(
          <div className="flex h-full items-center justify-center overflow-y-auto bg-[var(--win-bg)] p-6">
            <div className="w-full max-w-sm text-center">
              <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-black/10 dark:bg-white/10">
                <Download size={28} />
              </span>
              <h2 className="mb-2 break-all text-lg font-bold">{fileName}</h2>
              <p className="mb-5 text-[13px] leading-relaxed text-[var(--win-dim)]">
                {page.contentType} from {hostOf(entry.url)}. It's saved in
                your Safari downloads list.
              </p>
              <div className="flex flex-col items-center gap-2">
                <a
                  href={page.finalUrl || entry.url}
                  target="_blank"
                  rel="noreferrer"
                  download
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-white hover:brightness-110"
                >
                  <Download size={15} /> Download file
                </a>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  className="rounded-lg bg-black/10 px-4 py-2 font-semibold dark:bg-white/10"
                >
                  Back
                </button>
              </div>
            </div>
          </div>,
        );
      }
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
      <div className="relative h-full w-full">
        {isActive && emptyTabs.has(tab.id) && (
          <div className="absolute inset-x-0 top-0 z-10 flex flex-wrap items-center gap-2 bg-[#1c1c1e]/92 px-4 py-2 text-[12.5px] text-white backdrop-blur">
            <span className="min-w-0 flex-1">
              This page came up mostly empty — it may need its live version.
            </span>
            <button
              type="button"
              onClick={() => patchTab(tab.id, { mode: "live" })}
              className="shrink-0 rounded-full bg-white/18 px-3 py-1 font-semibold hover:bg-white/28"
            >
              Try live page
            </button>
            <a
              href={entry.url}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 rounded-full bg-white/18 px-3 py-1 font-semibold hover:bg-white/28"
            >
              Open in new tab
            </a>
            <button
              type="button"
              aria-label="Dismiss empty page notice"
              onClick={() =>
                setEmptyTabs((prev) => {
                  const next = new Set(prev);
                  next.delete(tab.id);
                  return next;
                })
              }
              className="shrink-0 rounded-full p-1 hover:bg-white/18"
            >
              <X size={13} />
            </button>
          </div>
        )}
      <iframe
        key={`${tab.id}:proxy:${pageKey(entry)}:${tab.reloadKey}`}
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
      />
      </div>,
    );
  };

  return (
    <div
      className="flex h-full flex-col text-[13px] text-[var(--win-text)]"
      onKeyDown={(e) => {
        if (!(e.metaKey || e.ctrlKey)) return;
        const k = e.key.toLowerCase();
        if (k === "f") {
          e.preventDefault();
          setFindOpen(true);
        } else if (k === "t") {
          e.preventDefault();
          newTab();
        } else if (k === "w") {
          e.preventDefault();
          closeTab(activeId);
        } else if (k === "=" || k === "+") {
          e.preventDefault();
          setZoom(active.zoom + 0.1);
        } else if (k === "-") {
          e.preventDefault();
          setZoom(active.zoom - 0.1);
        } else if (k === "0") {
          e.preventDefault();
          setZoom(1);
        }
      }}
    >
      {/* Tab bar */}
      <div className="mac-toolbar flex items-center gap-1.5 overflow-x-auto px-2.5 py-[6px]">
        {tabs.map((t) => {
          const entry = t.history[t.index] ?? { kind: "start" as const };
          const label = entryLabel(entry, titles);
          const url = entryUrl(entry);
          const loading =
            entry.kind === "page" &&
            t.mode === "proxy" &&
            pages[pageKey(entry)] === "loading";
          return (
            <div
              key={t.id}
              draggable
              onDragStart={() => setDragTabId(t.id)}
              onDragEnd={() => setDragTabId(null)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragTabId === null || dragTabId === t.id) return;
                setTabs((ts) => {
                  const from = ts.findIndex((x) => x.id === dragTabId);
                  const to = ts.findIndex((x) => x.id === t.id);
                  if (from < 0 || to < 0) return ts;
                  const next = [...ts];
                  const [moved] = next.splice(from, 1);
                  next.splice(to, 0, moved!);
                  return next;
                });
              }}
              className={`group flex h-[30px] w-44 shrink-0 items-center gap-1.5 rounded-[8px] px-2.5 transition ${
                t.private
                  ? t.id === activeId
                    ? "bg-[#2c2c2e] text-white shadow-[0_1px_5px_rgba(0,0,0,0.35)]"
                    : "bg-black/35 text-white/85 hover:bg-black/45"
                  : t.id === activeId
                    ? "bg-[var(--win-bg)] shadow-[0_1px_5px_rgba(0,0,0,0.22),inset_0_0_0_0.5px_rgba(0,0,0,0.06)]"
                    : "bg-black/5 hover:bg-black/9 dark:bg-white/6 dark:hover:bg-white/10"
              }`}
            >
              {loading ? (
                <LoaderCircle size={13} className="shrink-0 animate-spin" />
              ) : t.private ? (
                <EyeOff size={13} className="shrink-0" />
              ) : url ? (
                <img
                  src={faviconFor(url)}
                  alt=""
                  aria-hidden
                  className="h-[15px] w-[15px] shrink-0 rounded-[3px] bg-white object-contain"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              ) : (
                <Globe size={13} className="shrink-0 opacity-60" />
              )}
              <button
                type="button"
                onClick={() => setActiveId(t.id)}
                aria-label={`Tab: ${label}${t.private ? " (private)" : ""}`}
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
          title="New tab"
          onClick={() => newTab()}
          className="flex h-[28px] w-[30px] shrink-0 items-center justify-center rounded-[6px] text-[var(--win-dim)] transition hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
        >
          <Plus size={15} />
        </button>
        <button
          type="button"
          aria-label="New private tab"
          title="New private tab — visits aren't saved to history"
          onClick={() => newTab({ kind: "start" }, true)}
          className="flex h-[28px] w-[30px] shrink-0 items-center justify-center rounded-[6px] text-[var(--win-dim)] transition hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
        >
          <EyeOff size={15} />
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
        {isLoading ? (
          <ToolbarBtn label="Stop loading" onClick={stopLoading}>
            <X size={16} />
          </ToolbarBtn>
        ) : (
          <ToolbarBtn
            label="Reload page"
            onClick={reload}
            disabled={activeEntry.kind === "start"}
          >
            <RotateCcw size={15} />
          </ToolbarBtn>
        )}
        <ToolbarBtn
          label="Start page"
          onClick={() => navigate(activeId, { kind: "start" })}
        >
          <Home size={16} />
        </ToolbarBtn>
        <form
          className="relative mx-auto min-w-0 w-full max-w-[560px] flex-1 px-2"
          onSubmit={(e) => {
            e.preventDefault();
            const picked =
              suggestionIndex >= 0 ? suggestions[suggestionIndex] : undefined;
            if (picked) navigate(activeId, urlToEntry(picked.url));
            else go(address);
            setAddressFocused(false);
            (e.target as HTMLFormElement).querySelector("input")?.blur();
          }}
        >
          <div className="relative">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--win-dim)]">
              {active.private ? (
                <EyeOff size={13} />
              ) : activeUrl?.startsWith("https://") ? (
                <Lock size={12} />
              ) : (
                <Search size={13} />
              )}
            </span>
            <input
              aria-label="Address and search"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setSuggestionIndex(-1);
              }}
              onFocus={(e) => {
                setAddressFocused(true);
                e.target.select();
              }}
              onBlur={() => {
                window.setTimeout(() => setAddressFocused(false), 150);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setAddress(activeEntry.kind === "search" ? activeEntry.query : (activeUrl ?? ""));
                  setAddressFocused(false);
                  e.currentTarget.blur();
                } else if (e.key === "ArrowDown" && suggestions.length > 0) {
                  e.preventDefault();
                  setSuggestionIndex((i) => Math.min(suggestions.length - 1, i + 1));
                } else if (e.key === "ArrowUp" && suggestions.length > 0) {
                  e.preventDefault();
                  setSuggestionIndex((i) => Math.max(-1, i - 1));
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
          {suggestions.length > 0 && (
            <div className="mac-menu absolute inset-x-2 top-[36px] z-50 overflow-hidden py-1">
              {suggestions.map((item, i) => (
                <button
                  key={item.url}
                  type="button"
                  aria-label={`Go to ${item.title || hostOf(item.url)}`}
                  onMouseEnter={() => setSuggestionIndex(i)}
                  onClick={() => {
                    navigate(activeId, urlToEntry(item.url));
                    setAddressFocused(false);
                  }}
                  className={`flex w-full items-center gap-2.5 px-3 py-[6px] text-left ${
                    i === suggestionIndex
                      ? "bg-[var(--accent)] text-white"
                      : ""
                  }`}
                >
                  <img
                    src={faviconFor(item.url)}
                    alt=""
                    aria-hidden
                    className="h-4 w-4 shrink-0 rounded-[3px] bg-white object-contain"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {item.title || hostOf(item.url)}
                  </span>
                  <span className="max-w-[45%] truncate text-[11.5px] opacity-65">
                    {hostOf(item.url)}
                  </span>
                  <span className="shrink-0 text-[11px] opacity-55">{item.kind}</span>
                </button>
              ))}
            </div>
          )}
        </form>
        {activeEntry.kind === "page" && (
          <>
            <div className="hidden shrink-0 items-center md:flex" role="group" aria-label="Page zoom">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom(active.zoom - 0.1)}
                className="flex h-[28px] w-[24px] items-center justify-center rounded-[6px] text-[var(--win-dim)] hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
              >
                <Minus size={13} />
              </button>
              <button
                type="button"
                aria-label="Reset zoom"
                title="Reset zoom"
                onClick={() => setZoom(1)}
                className="h-[28px] min-w-[42px] rounded-[6px] px-1 text-[11.5px] font-medium text-[var(--win-dim)] hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
              >
                {Math.round(active.zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom(active.zoom + 0.1)}
                className="flex h-[28px] w-[24px] items-center justify-center rounded-[6px] text-[var(--win-dim)] hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
              >
                <Plus size={13} />
              </button>
            </div>
            <ToolbarBtn
              label="Find in page"
              onClick={() => setFindOpen((v) => !v)}
            >
              <Search size={15} />
            </ToolbarBtn>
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
          </>
        )}
        <div className="relative shrink-0">
          <ToolbarBtn
            label="Downloads"
            onClick={() => setDownloadsOpen((v) => !v)}
          >
            <Download size={15} />
          </ToolbarBtn>
          {downloadsOpen && (
            <div className="mac-menu absolute right-0 top-[34px] z-50 w-[300px] max-w-[86vw] p-2">
              <p className="px-2 pb-1.5 pt-1 text-[12px] font-semibold uppercase tracking-wide opacity-60">
                Downloads
              </p>
              {downloads.length === 0 ? (
                <p className="px-2 pb-2 text-[12.5px] opacity-70">
                  Nothing downloaded yet. Files you open in Safari land here.
                </p>
              ) : (
                <ul className="max-h-[300px] overflow-y-auto">
                  {downloads.map((d) => (
                    <li key={`${d.url}-${d.at}`}>
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noreferrer"
                        download
                        className="flex items-center gap-2.5 rounded-lg px-2 py-[7px] hover:bg-black/8 dark:hover:bg-white/10"
                      >
                        <Download size={15} className="shrink-0 opacity-60" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{d.name}</span>
                          <span className="block truncate text-[11.5px] opacity-60">
                            {d.contentType} · {new Date(d.at).toLocaleDateString()}
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              {downloads.length > 0 && (
                <button
                  type="button"
                  onClick={() => os.setSetting("safariDownloads", "[]")}
                  className="mt-1 w-full rounded-lg px-2 py-[6px] text-left text-[12.5px] text-[#ff453a] hover:bg-black/8 dark:hover:bg-white/10"
                >
                  Clear downloads
                </button>
              )}
            </div>
          )}
        </div>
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

      {/* Find bar */}
      {findOpen && (
        <div className="mac-toolbar flex items-center gap-1.5 px-3 py-[6px]">
          <Search size={14} className="shrink-0 text-[var(--win-dim)]" />
          <input
            aria-label="Find in page"
            autoFocus
            value={findText}
            onChange={(e) => {
              setFindText(e.target.value);
              setFindFound(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") runFind(e.shiftKey);
              if (e.key === "Escape") setFindOpen(false);
            }}
            placeholder="Find in page"
            className="mac-searchfield h-[28px] w-56 px-2.5 text-[13px]"
          />
          <button
            type="button"
            aria-label="Find previous"
            onClick={() => runFind(true)}
            className="flex h-[28px] w-[28px] items-center justify-center rounded-[6px] text-[var(--win-dim)] hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            aria-label="Find next"
            onClick={() => runFind(false)}
            className="flex h-[28px] w-[28px] items-center justify-center rounded-[6px] text-[var(--win-dim)] hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
          >
            <ChevronDown size={15} />
          </button>
          {findFound !== null && (
            <span role="status" className="text-[12px] text-[var(--win-dim)]">
              {findFound ? "Found" : "Not found"}
            </span>
          )}
          <button
            type="button"
            aria-label="Close find bar"
            onClick={() => setFindOpen(false)}
            className="ml-auto flex h-[28px] w-[28px] items-center justify-center rounded-[6px] text-[var(--win-dim)] hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Page area */}
      <div className="relative min-h-0 flex-1 bg-white dark:bg-[#1c1c1e]">
        {tabs.map(renderEntry)}
      </div>
    </div>
  );
}

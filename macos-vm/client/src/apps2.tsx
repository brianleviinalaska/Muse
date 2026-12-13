// Safari, Calculator, Calendar, Clock, System Settings, Photos, and Spotify.

import { useEffect, useMemo, useRef, useState } from "react";
import {
ChevronLeft,
ChevronRight,
ExternalLink,
Home,
Lock,
Pause,
Play,
Plus,
RotateCcw,
Search,
Star,
Trash2,
Upload,
X,
} from "lucide-react";
import {
ACCENTS,
AppleLogo,
HOME,
WALLPAPERS,
childrenOf,
fileAt,
fmtSize,
type AppProps,
} from "./os";
import { ToolbarBtn } from "./apps1";

// Spotify cover art: the per-app ZIP includes the real cover JPGs. This
// GitHub copy is text-only (snapshot pushes can't carry binaries), so it
// uses muted inline placeholder covers instead — everything else is the
// same app.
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



// ---------------- Safari ----------------
//
// A real embedded browser: pages load in an iframe. Sites that send
// X-Frame-Options / frame-ancestors refuse to be embedded by any web page,
// so for known blockers we show an honest panel with an "open in a full
// tab" path instead of a blank page. Search uses Bing because DuckDuckGo
// blocks embedding (frame-ancestors 'self'); Bing search does not.

interface Tab {
  id: number;
  /** Navigation stack; null = Start Page. */
  history: (string | null)[];
  index: number;
  reloadKey: number;
  loading: boolean;
  /** URL the user chose to try despite it being a known embed-blocker. */
  tryAnyway: string | null;
}

const SEARCH_URL = (q: string) =>
  `https://www.bing.com/search?q=${encodeURIComponent(q)}`;

// Verified 2026-12-13 by response headers (X-Frame-Options / CSP
// frame-ancestors): these refuse to load inside another page.
const KNOWN_BLOCKED = [
  "google.com",
  "youtube.com",
  "facebook.com",
  "instagram.com",
  "x.com",
  "twitter.com",
  "github.com",
  "reddit.com",
  "linkedin.com",
  "apple.com",
  "twitch.tv",
  "spotify.com",
  "duckduckgo.com",
  "openstreetmap.org",
  "news.ycombinator.com",
  "search.brave.com",
  "ecosia.org",
  "mojeek.com",
  "netflix.com",
  "amazon.com",
];

// Verified 2026-12-13 to allow embedding.
const SUGGESTED_SITES = [
  { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Main_Page" },
  { name: "Bing Search", url: "https://www.bing.com" },
  { name: "Internet Archive", url: "https://archive.org" },
  { name: "Weather.gov", url: "https://www.weather.gov" },
  { name: "Project Gutenberg", url: "https://www.gutenberg.org" },
  { name: "Open Library", url: "https://openlibrary.org" },
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").split("/")[0] ?? url;
  }
}

function isKnownBlocked(url: string): boolean {
  try {
    const u = new URL(url);
    // YouTube's /embed/ player is meant to be framed.
    if (u.hostname.endsWith("youtube.com") && u.pathname.startsWith("/embed/"))
      return false;
    const host = u.hostname.replace(/^www\./, "");
    return KNOWN_BLOCKED.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function normalizeAddress(raw: string): string | null {
  const q = raw.trim();
  if (!q) return null;
  if (/^https?:\/\//i.test(q)) return q;
  // Domain-like input (example.com, en.wikipedia.org/wiki/Alaska, localhost:3000)
  if (!/\s/.test(q) && /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]\S*)?$/.test(q))
    return `https://${q}`;
  if (!/\s/.test(q) && /^localhost(:\d+)?([/?#]\S*)?$/.test(q))
    return `http://${q}`;
  return SEARCH_URL(q);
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

export function SafariApp({ os }: AppProps) {
  const [tabs, setTabs] = useState<Tab[]>([
    { id: 1, history: [null], index: 0, reloadKey: 0, loading: false, tryAnyway: null },
  ]);
  const [activeId, setActiveId] = useState(1);
  const [address, setAddress] = useState("");
  const [hintDismissedFor, setHintDismissedFor] = useState<string | null>(null);
  const nextId = useRef(2);
  const active = tabs.find((t) => t.id === activeId) ?? tabs[0]!;
  const activeUrl = active.history[active.index] ?? null;

  const bookmarks = useMemo(
    () => parseStringList(os.settings["bookmarks"]),
    [os.settings],
  );
  const recent = useMemo(
    () => parseStringList(os.settings["safariHistory"]),
    [os.settings],
  );

  // Keep the address bar showing the active tab's current page.
  useEffect(() => {
    setAddress(activeUrl ?? "");
  }, [activeId, activeUrl]);

  // The "blank page?" hint auto-hides a few seconds after a page loads.
  useEffect(() => {
    if (!activeUrl || active.loading) return;
    const key = `${active.id}:${activeUrl}:${active.reloadKey}`;
    const t = setTimeout(() => setHintDismissedFor(key), 7000);
    return () => clearTimeout(t);
  }, [active.id, activeUrl, active.loading, active.reloadKey]);

  const patchTab = (id: number, patch: Partial<Tab>) =>
    setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  const navigate = (tabId: number, url: string | null) => {
    setTabs((ts) =>
      ts.map((t) => {
        if (t.id !== tabId) return t;
        const history = [...t.history.slice(0, t.index + 1), url];
        return {
          ...t,
          history,
          index: history.length - 1,
          loading: url !== null,
          tryAnyway: null,
        };
      }),
    );
    if (url) {
      const next = [url, ...recent.filter((r) => r !== url)].slice(0, 15);
      os.setSetting("safariHistory", JSON.stringify(next));
    }
  };

  const go = (raw: string) => {
    const url = normalizeAddress(raw);
    if (!url) return;
    if (url === activeUrl) {
      patchTab(activeId, { reloadKey: active.reloadKey + 1, loading: true });
      return;
    }
    navigate(activeId, url);
  };

  const step = (delta: number) => {
    const index = active.index + delta;
    if (index < 0 || index >= active.history.length) return;
    patchTab(activeId, {
      index,
      loading: active.history[index] !== null,
      tryAnyway: null,
    });
  };

  const newTab = (url: string | null = null) => {
    const id = nextId.current++;
    setTabs((ts) => [
      ...ts,
      {
        id,
        history: [url],
        index: 0,
        reloadKey: 0,
        loading: url !== null,
        tryAnyway: null,
      },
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
          { id: freshId, history: [null], index: 0, reloadKey: 0, loading: false, tryAnyway: null },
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

  const tabUrl = (t: Tab) => t.history[t.index] ?? null;
  const activeBlocked =
    activeUrl !== null && isKnownBlocked(activeUrl) && active.tryAnyway !== activeUrl;
  const hintKey = `${active.id}:${activeUrl}:${active.reloadKey}`;
  const showHint =
    activeUrl !== null && !activeBlocked && !active.loading && hintDismissedFor !== hintKey;

  const siteTile = (name: string, url: string) => (
    <button
      key={url}
      type="button"
      onClick={() => navigate(activeId, url)}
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

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      {/* Tab bar */}
      <div className="flex items-end gap-1 overflow-x-auto bg-[var(--sidebar-bg)] px-2 pt-1.5">
        {tabs.map((t) => {
          const url = tabUrl(t);
          return (
            <div
              key={t.id}
              className={`group flex max-w-44 shrink-0 items-center gap-1 rounded-t-lg px-2.5 py-1.5 ${
                t.id === activeId ? "bg-[var(--win-bg)]" : "bg-black/5 dark:bg-white/5"
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveId(t.id)}
                className="min-w-0 flex-1 truncate text-left"
              >
                {url ? hostOf(url) : "Start Page"}
              </button>
              <button
                type="button"
                aria-label={`Close tab ${url ? hostOf(url) : "Start Page"}`}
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
          className="mb-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-black/10 dark:hover:bg-white/10"
        >
          <Plus size={15} />
        </button>
      </div>

      {/* Toolbar */}
      <div className="relative flex items-center gap-0.5 border-b border-[var(--win-border)] px-1.5 py-1.5">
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
          onClick={() =>
            patchTab(activeId, { reloadKey: active.reloadKey + 1, loading: true })
          }
          disabled={!activeUrl}
        >
          <RotateCcw size={15} className={active.loading ? "animate-spin" : ""} />
        </ToolbarBtn>
        <ToolbarBtn label="Start page" onClick={() => navigate(activeId, null)}>
          <Home size={16} />
        </ToolbarBtn>
        <form
          className="mx-1 min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            go(address);
            (e.target as HTMLFormElement).querySelector("input")?.blur();
          }}
        >
          <div className="relative">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--win-dim)]">
              {activeUrl?.startsWith("https://") ? <Lock size={12} /> : <Search size={13} />}
            </span>
            <input
              aria-label="Address and search"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setAddress(activeUrl ?? "");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search or enter website name"
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              className="h-8 w-full rounded-lg bg-black/10 pl-8 pr-3 text-center outline-none focus:text-left focus:ring-2 focus:ring-[var(--accent)] dark:bg-white/10"
            />
          </div>
        </form>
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
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--win-dim)] hover:bg-black/10 hover:text-[var(--win-text)] dark:hover:bg-white/10"
          >
            <ExternalLink size={16} />
          </a>
        ) : (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center text-[var(--win-dim)] opacity-30">
            <ExternalLink size={16} />
          </span>
        )}
        {active.loading && (
          <div className="absolute inset-x-0 bottom-0 h-[2.5px] overflow-hidden">
            <div className="safari-loadbar h-full w-1/3 rounded bg-[var(--accent)]" />
          </div>
        )}
      </div>

      {/* Page area: every tab keeps its own live page, hidden when inactive */}
      <div className="relative min-h-0 flex-1 bg-white dark:bg-[#1c1c1e]">
        {tabs.map((t) => {
          const url = tabUrl(t);
          if (!url) return null;
          if (isKnownBlocked(url) && t.tryAnyway !== url) return null;
          return (
            <iframe
              key={`${t.id}:${url}:${t.reloadKey}`}
              src={url}
              title={`Web page: ${hostOf(url)}`}
              className={`absolute inset-0 h-full w-full border-0 bg-white ${
                t.id === activeId ? "" : "invisible"
              }`}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
              allow="fullscreen; autoplay; encrypted-media; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => patchTab(t.id, { loading: false })}
            />
          );
        })}

        {activeUrl === null && (
          <div className="absolute inset-0 overflow-y-auto bg-[var(--win-bg)] p-6">
            <h2 className="mb-3 text-xl font-bold">Favorites</h2>
            {bookmarks.length === 0 ? (
              <p className="mb-6 max-w-md text-[var(--win-dim)]">
                No favorites yet. Type a website or a search above, then tap the
                star to keep it here.
              </p>
            ) : (
              <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
                {bookmarks.map((b) => siteTile(hostOf(b), b))}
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
                  {recent.slice(0, 8).map((r) => siteTile(hostOf(r), r))}
                </div>
              </>
            )}

            <h2 className="mb-3 text-xl font-bold">Suggested Sites</h2>
            <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
              {SUGGESTED_SITES.map((s) => siteTile(s.name, s.url))}
            </div>
            <p className="max-w-md text-[12.5px] leading-relaxed text-[var(--win-dim)]">
              Pages load right here in Safari. A few big sites (Google, YouTube,
              Facebook…) refuse to be shown inside another page — for those,
              Safari offers to open them in a full browser tab instead.
            </p>
          </div>
        )}

        {activeBlocked && activeUrl && (
          <div className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-[var(--win-bg)] p-6">
            <div className="w-full max-w-sm text-center">
              <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent)] text-2xl font-bold text-white">
                {(hostOf(activeUrl)[0] ?? "?").toUpperCase()}
              </span>
              <h2 className="mb-2 text-lg font-bold">{hostOf(activeUrl)} can't load in here</h2>
              <p className="mb-5 text-[13px] leading-relaxed text-[var(--win-dim)]">
                This site tells browsers not to show it inside another page, so
                it would come up blank in Safari. Open it in a full tab and it
                will work normally.
              </p>
              <div className="flex flex-col items-center gap-2">
                <a
                  href={activeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-white hover:brightness-110"
                >
                  <ExternalLink size={15} /> Open {hostOf(activeUrl)} in a new tab
                </a>
                <button
                  type="button"
                  onClick={() => patchTab(activeId, { tryAnyway: activeUrl, loading: true })}
                  className="px-3 py-1.5 text-[12.5px] text-[var(--win-dim)] hover:underline"
                >
                  Try loading it here anyway
                </button>
              </div>
            </div>
          </div>
        )}

        {showHint && activeUrl && (
          <div className="absolute bottom-3 left-1/2 z-10 flex w-max max-w-[94%] -translate-x-1/2 flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl bg-black/70 py-1.5 pl-3.5 pr-1.5 text-center text-[12px] text-white shadow-lg backdrop-blur sm:rounded-full">
            <span>Blank page? This site may block embedding.</span>
            <a
              href={activeUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-full bg-white/20 px-2.5 py-0.5 font-medium hover:bg-white/35"
            >
              Open in new tab ↗
            </a>
            <button
              type="button"
              aria-label="Dismiss hint"
              onClick={() => setHintDismissedFor(hintKey)}
              className="rounded-full p-1 hover:bg-white/20"
            >
              <X size={12} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Calculator ----------------

export function CalculatorApp() {
  const [display, setDisplay] = useState("0");
  const [acc, setAcc] = useState<number | null>(null);
  const [op, setOp] = useState<string | null>(null);
  const [fresh, setFresh] = useState(true);

  const calc = (a: number, b: number, o: string): number => {
    switch (o) {
      case "+": return a + b;
      case "−": return a - b;
      case "×": return a * b;
      case "÷": return b === 0 ? NaN : a / b;
      default: return b;
    }
  };
  const fmt = (n: number) => {
    if (!isFinite(n)) return "Error";
    const r = Math.round(n * 1e10) / 1e10;
    return String(r).length > 12 ? r.toExponential(6) : String(r);
  };

  const digit = (d: string) => {
    if (fresh || display === "0" || display === "Error") {
      setDisplay(d === "." ? "0." : d);
      setFresh(false);
    } else if (display.replace("-", "").length < 12) {
      if (d === "." && display.includes(".")) return;
      setDisplay(display + d);
    }
  };
  const doOp = (o: string) => {
    const cur = parseFloat(display);
    if (acc !== null && op && !fresh) {
      const r = calc(acc, cur, op);
      setAcc(r);
      setDisplay(fmt(r));
    } else {
      setAcc(cur);
    }
    setOp(o);
    setFresh(true);
  };
  const equals = () => {
    if (acc === null || !op) return;
    const r = calc(acc, parseFloat(display), op);
    setDisplay(fmt(r));
    setAcc(null);
    setOp(null);
    setFresh(true);
  };
  const clear = () => {
    setDisplay("0");
    setAcc(null);
    setOp(null);
    setFresh(true);
  };

  const keys: Array<{ label: string; fn: () => void; kind: "fn" | "op" | "num" }> = [
    { label: display === "0" && acc === null ? "AC" : "C", fn: clear, kind: "fn" },
    { label: "+/−", fn: () => setDisplay(fmt(-parseFloat(display) || 0)), kind: "fn" },
    { label: "%", fn: () => setDisplay(fmt((parseFloat(display) || 0) / 100)), kind: "fn" },
    { label: "÷", fn: () => doOp("÷"), kind: "op" },
    ...["7", "8", "9"].map((d) => ({ label: d, fn: () => digit(d), kind: "num" as const })),
    { label: "×", fn: () => doOp("×"), kind: "op" },
    ...["4", "5", "6"].map((d) => ({ label: d, fn: () => digit(d), kind: "num" as const })),
    { label: "−", fn: () => doOp("−"), kind: "op" },
    ...["1", "2", "3"].map((d) => ({ label: d, fn: () => digit(d), kind: "num" as const })),
    { label: "+", fn: () => doOp("+"), kind: "op" },
    { label: "0", fn: () => digit("0"), kind: "num" },
    { label: ".", fn: () => digit("."), kind: "num" },
    { label: "=", fn: equals, kind: "op" },
  ];

  return (
    <div className="flex h-full flex-col bg-[#1c1c1e] p-3 text-white">
      <div className="flex flex-1 items-end justify-end px-2 pb-2">
        <span className="text-5xl font-light tabular-nums" aria-live="polite">{display}</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {keys.map((k, i) => (
          <button
            key={i}
            type="button"
            aria-label={
              (
                {
                  "÷": "Divide",
                  "×": "Multiply",
                  "−": "Subtract",
                  "+": "Add",
                  "=": "Equals",
                  "%": "Percent",
                  "+/−": "Toggle sign",
                  ".": "Decimal point",
                  AC: "All clear",
                  C: "Clear",
                } as Record<string, string>
              )[k.label] ?? k.label
            }
            onClick={k.fn}
            className={`flex h-14 items-center justify-center rounded-full text-xl font-medium transition active:brightness-125 ${
              k.label === "0" ? "col-span-2 justify-start pl-6" : ""
            } ${
              k.kind === "op"
                ? op === k.label && fresh
                  ? "bg-white text-[#ff9f0a]"
                  : "bg-[#ff9f0a] text-white"
                : k.kind === "fn"
                  ? "bg-[#a5a5a5] text-black"
                  : "bg-[#333336] text-white"
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------- Calendar ----------------

export function CalendarApp({ os }: AppProps) {
  const today = new Date();
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`,
  );
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("");
  const [titleError, setTitleError] = useState("");

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const dateStr = (d: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const dayEvents = os.events.filter((e) => e.date === selected);
  const monthEvents = (d: number) => os.events.filter((e) => e.date === dateStr(d));

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)] max-sm:flex-col">
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="text-xl font-bold">
            {cursor.toLocaleDateString("en-US", { month: "long" })}{" "}
            <span className="font-light text-[var(--win-dim)]">{year}</span>
          </h2>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => {
              setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
              setSelected(todayStr);
            }}
            className="rounded-md bg-black/10 px-2.5 py-1 dark:bg-white/10"
          >
            Today
          </button>
          <ToolbarBtn label="Previous month" onClick={() => setCursor(new Date(year, month - 1, 1))}>
            <ChevronLeft size={17} />
          </ToolbarBtn>
          <ToolbarBtn label="Next month" onClick={() => setCursor(new Date(year, month + 1, 1))}>
            <ChevronRight size={17} />
          </ToolbarBtn>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] font-medium text-[var(--win-dim)]">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="py-1">{d}</div>
          ))}
        </div>
        <div className="grid flex-1 grid-cols-7 grid-rows-6">
          {cells.map((d, i) => (
            <button
              key={i}
              type="button"
              disabled={d === null}
              aria-label={d ? `${cursor.toLocaleDateString("en-US", { month: "long" })} ${d}` : "Empty"}
              onClick={() => d && setSelected(dateStr(d))}
              className={`relative flex flex-col items-center border-t border-[var(--win-border)] pt-1 ${
                d && dateStr(d) === selected ? "bg-[var(--accent)]/15" : ""
              }`}
            >
              {d && (
                <>
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full ${
                      dateStr(d) === todayStr ? "bg-[#ff3b30] font-bold text-white" : ""
                    }`}
                  >
                    {d}
                  </span>
                  <span className="mt-0.5 hidden w-full space-y-0.5 px-1 md:block">
                    {monthEvents(d).slice(0, 2).map((e) => (
                      <span key={e.id} className="block truncate rounded bg-[var(--accent)]/25 px-1 text-left text-[10px]">
                        {e.title}
                      </span>
                    ))}
                  </span>
                  {monthEvents(d).length > 0 && (
                    <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)] md:hidden" />
                  )}
                </>
              )}
            </button>
          ))}
        </div>
      </div>
      <aside className="w-60 shrink-0 overflow-y-auto border-l border-[var(--win-border)] bg-[var(--sidebar-bg)] p-3 max-sm:w-full max-sm:border-l-0 max-sm:border-t">
        <h3 className="mb-2 font-semibold">
          {new Date(`${selected}T00:00:00`).toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}
        </h3>
        {dayEvents.length === 0 ? (
          <p className="mb-3 text-[var(--win-dim)]">No events</p>
        ) : (
          <ul className="mb-3 space-y-1.5">
            {dayEvents.map((e) => (
              <li key={e.id} className="flex items-center gap-2 rounded-lg bg-black/5 px-2.5 py-2 dark:bg-white/5">
                <span className="h-8 w-1 rounded bg-[var(--accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.title}</span>
                  {e.time && <span className="text-[11px] text-[var(--win-dim)]">{e.time}</span>}
                </span>
                <button type="button" aria-label={`Delete ${e.title}`} onClick={() => os.deleteEvent(e.id)} className="rounded p-1 text-[var(--win-dim)] hover:text-[#ff453a]">
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) {
              setTitleError("Give the event a title first.");
              return;
            }
            setTitleError("");
            os.addEvent(title.trim(), selected, time);
            setTitle("");
            setTime("");
          }}
        >
          <input
            name="title" maxLength={200}
            aria-label="Event title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New event"
            className="h-9 w-full rounded-md bg-black/10 px-2.5 outline-none dark:bg-white/10"
          />
          {titleError && <p className="text-[12px] text-[#ff453a]">{titleError}</p>}
          <input
            name="time"
            aria-label="Event time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="h-9 w-full rounded-md bg-black/10 px-2.5 outline-none dark:bg-white/10"
          />
          <button type="submit" disabled={!title.trim()} className="w-full rounded-md bg-[var(--accent)] py-1.5 font-medium text-white disabled:opacity-40">
            Add Event
          </button>
        </form>
      </aside>
    </div>
  );
}

// ---------------- Clock ----------------

export function ClockApp() {
  const [tab, setTab] = useState<"world" | "stopwatch" | "timer">("world");
  const [now, setNow] = useState(new Date());
  const [swStart, setSwStart] = useState<number | null>(null);
  const [swElapsed, setSwElapsed] = useState(0);
  const [laps, setLaps] = useState<number[]>([]);
  const [timerMins, setTimerMins] = useState(5);
  const [timerLeft, setTimerLeft] = useState<number | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (timerLeft === null) return;
    if (timerLeft <= 0) {
      try {
        const ctx = new AudioContext();
        [0, 0.35, 0.7].forEach((delay) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = 880;
          g.gain.setValueAtTime(0.15, ctx.currentTime + delay);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.3);
          o.connect(g).connect(ctx.destination);
          o.start(ctx.currentTime + delay);
          o.stop(ctx.currentTime + delay + 0.32);
        });
      } catch {
        /* audio unavailable */
      }
      setTimerLeft(null);
      return;
    }
    const t = setTimeout(() => setTimerLeft((v) => (v === null ? null : v - 1)), 1000);
    return () => clearTimeout(t);
  }, [timerLeft]);

  const swNow = swElapsed + (swStart ? now.getTime() - swStart : 0);
  const fmtSw = (ms: number) => {
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const cs = Math.floor((ms % 1000) / 10);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  };

  const cities: Array<{ name: string; tz: string }> = [
    { name: "Fairbanks", tz: "America/Anchorage" },
    { name: "New York", tz: "America/New_York" },
    { name: "Chicago", tz: "America/Chicago" },
    { name: "Denver", tz: "America/Denver" },
    { name: "Los Angeles", tz: "America/Los_Angeles" },
    { name: "London", tz: "Europe/London" },
    { name: "Tokyo", tz: "Asia/Tokyo" },
    { name: "Sydney", tz: "Australia/Sydney" },
  ];

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      <div className="flex justify-center gap-1 border-b border-[var(--win-border)] p-2">
        {(["world", "stopwatch", "timer"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-md px-3 py-1 capitalize ${tab === t ? "bg-black/15 font-medium dark:bg-white/20" : "hover:bg-black/5 dark:hover:bg-white/5"}`}
          >
            {t === "world" ? "World Clock" : t}
          </button>
        ))}
      </div>
      {tab === "world" && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {cities.map((c) => (
            <div key={c.tz} className="flex items-center justify-between border-b border-[var(--win-border)] px-4 py-2.5">
              <div>
                <p className="text-[15px] font-medium">{c.name}</p>
                <p className="text-[11px] text-[var(--win-dim)]">
                  {now.toLocaleDateString("en-US", { timeZone: c.tz, weekday: "long", month: "short", day: "numeric" })}
                </p>
              </div>
              <span className="text-2xl font-light tabular-nums">
                {now.toLocaleTimeString("en-US", { timeZone: c.tz, hour: "numeric", minute: "2-digit" })}
              </span>
            </div>
          ))}
        </div>
      )}
      {tab === "stopwatch" && (
        <div className="flex min-h-0 flex-1 flex-col items-center p-4">
          <p className="py-6 text-6xl font-extralight tabular-nums">{fmtSw(swNow)}</p>
          <div className="flex gap-8">
            <button
              type="button"
              onClick={() => {
                if (swStart) setLaps((l) => [swNow, ...l]);
                else {
                  setSwElapsed(0);
                  setLaps([]);
                }
              }}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-black/10 font-medium dark:bg-white/10"
            >
              {swStart ? "Lap" : "Reset"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (swStart) {
                  setSwElapsed(swNow);
                  setSwStart(null);
                } else setSwStart(Date.now());
              }}
              className={`flex h-16 w-16 items-center justify-center rounded-full font-medium ${
                swStart ? "bg-[#ff453a]/20 text-[#ff453a]" : "bg-[#30d158]/20 text-[#1d9e47] dark:text-[#30d158]"
              }`}
            >
              {swStart ? "Stop" : "Start"}
            </button>
          </div>
          <div className="mt-4 w-full max-w-xs overflow-y-auto">
            {laps.map((l, i) => (
              <div key={i} className="flex justify-between border-b border-[var(--win-border)] py-1.5 tabular-nums">
                <span className="text-[var(--win-dim)]">Lap {laps.length - i}</span>
                <span>{fmtSw(l)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {tab === "timer" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 p-4">
          {timerLeft === null ? (
            <>
              <div className="flex items-center gap-3">
                <button type="button" aria-label="Fewer minutes" onClick={() => setTimerMins((m) => Math.max(1, m - 1))} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/10 text-xl dark:bg-white/10">−</button>
                <span className="w-36 text-center text-5xl font-extralight tabular-nums">{timerMins}:00</span>
                <button type="button" aria-label="More minutes" onClick={() => setTimerMins((m) => Math.min(120, m + 1))} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/10 text-xl dark:bg-white/10">+</button>
              </div>
              <div className="flex gap-2">
                {[1, 5, 10, 20, 30].map((m) => (
                  <button key={m} type="button" onClick={() => setTimerMins(m)} className="rounded-full bg-black/10 px-3 py-1 dark:bg-white/10">
                    {m} min
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setTimerLeft(timerMins * 60)} className="rounded-full bg-[#30d158]/20 px-6 py-2 font-medium text-[#1d9e47] dark:text-[#30d158]">
                Start
              </button>
            </>
          ) : (
            <>
              <p className="text-6xl font-extralight tabular-nums">
                {Math.floor(timerLeft / 60)}:{String(timerLeft % 60).padStart(2, "0")}
              </p>
              <button type="button" onClick={() => setTimerLeft(null)} className="rounded-full bg-[#ff453a]/20 px-6 py-2 font-medium text-[#ff453a]">
                Cancel
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- System Settings ----------------

export function SettingsApp({ os, win }: AppProps) {
  const [pane, setPane] = useState(win.payloadPane ?? "general");
  useEffect(() => {
    if (win.payloadPane) setPane(win.payloadPane);
  }, [win.payloadPane]);
  const [nameDraft, setNameDraft] = useState(os.userName);
  const [nameError, setNameError] = useState("");

  const panes = [
    { id: "general", label: "General" },
    { id: "appearance", label: "Appearance" },
    { id: "wallpaper", label: "Wallpaper" },
    { id: "dock", label: "Desktop & Dock" },
    { id: "user", label: "Users & Groups" },
  ];
  const used = os.files.reduce((s, f) => s + f.size, 0);
  const dockSize = Number(os.settings["dockSize"] ?? 52);

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="w-52 shrink-0 overflow-y-auto border-r border-[var(--win-border)] bg-[var(--sidebar-bg)] p-2 max-sm:w-36">
        <div className="mb-3 flex items-center gap-2.5 px-2 py-1">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#5a7d6a] to-[#2e4a3e] text-lg font-semibold text-white">
            {os.userName[0]?.toUpperCase() ?? "B"}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold">{os.userName}</span>
            <span className="block text-[11px] text-[var(--win-dim)]">Apple Account</span>
          </span>
        </div>
        {panes.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPane(p.id)}
            className={`mb-0.5 w-full rounded-md px-2.5 py-1.5 text-left ${
              pane === p.id ? "bg-[var(--accent)] text-white" : "hover:bg-black/5 dark:hover:bg-white/5"
            }`}
          >
            {p.label}
          </button>
        ))}
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto p-5">
        {pane === "general" && (
          <div className="mx-auto max-w-md">
            <div className="mb-5 flex flex-col items-center text-center">
              <div className="mb-3 flex h-24 w-36 items-center justify-center rounded-lg bg-gradient-to-b from-[#3a3a3c] to-[#1c1c1e] text-white shadow-lg">
                <AppleLogo size={44} />
              </div>
              <h2 className="text-lg font-bold">MacBook Pro</h2>
              <p className="text-[var(--win-dim)]">14-inch, Browser Edition</p>
            </div>
            <dl className="overflow-hidden rounded-xl bg-black/5 dark:bg-white/5">
              {[
                ["Chip", "Apple silicon (virtual)"],
                ["Memory", "16 GB"],
                ["macOS", "Sequoia-style desktop, in your browser"],
                ["Serial number", "C02BROWSERVM"],
                ["Startup disk", "Macintosh HD"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-b border-[var(--win-border)] px-4 py-2.5 last:border-0">
                  <dt className="text-[var(--win-dim)]">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <h3 className="mb-2 mt-6 font-semibold">Storage</h3>
            <div className="h-4 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-[var(--accent)]"
                style={{ width: `${Math.max(2, Math.min(100, (used / (512 * 1024 * 1024)) * 100))}%` }}
              />
            </div>
            <p className="mt-1.5 text-[var(--win-dim)]">
              {fmtSize(used)} of 512 GB used by your files here — everything is saved and waiting next visit.
            </p>
          </div>
        )}
        {pane === "appearance" && (
          <div className="mx-auto max-w-md space-y-6">
            <div>
              <h3 className="mb-2 font-semibold">Appearance</h3>
              <div className="flex gap-3">
                {(["light", "dark"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => os.setSetting("appearance", mode)}
                    className={`flex-1 rounded-xl border-2 p-2 capitalize ${
                      (os.settings["appearance"] ?? "dark") === mode ? "border-[var(--accent)]" : "border-transparent"
                    }`}
                  >
                    <span className={`mb-2 block h-16 rounded-lg ${mode === "dark" ? "bg-[#232326]" : "bg-[#f2f2f7]"} shadow-inner`}>
                      <span className={`block h-3 rounded-t-lg ${mode === "dark" ? "bg-[#3a3a3c]" : "bg-white"}`} />
                    </span>
                    {mode}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-2 font-semibold">Accent color</h3>
              <div className="flex gap-2.5">
                {ACCENTS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Accent ${c}`}
                    onClick={() => os.setSetting("accent", c)}
                    className={`h-8 w-8 rounded-full ${os.accent === c ? "ring-2 ring-offset-2 ring-[var(--win-dim)]" : ""}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
        {pane === "wallpaper" && (
          <div>
            <h3 className="mb-3 font-semibold">Wallpaper</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {WALLPAPERS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    os.setSetting("wallpaper", w.id);
                    os.setSetting("wallpaperCustom", "");
                  }}
                  className={`overflow-hidden rounded-xl border-2 text-left ${
                    (os.settings["wallpaper"] ?? "forest") === w.id && !os.settings["wallpaperCustom"]
                      ? "border-[var(--accent)]"
                      : "border-transparent"
                  }`}
                >
                  <span className="block h-20" style={{ background: w.css }} />
                  <span className="block px-2 py-1.5">{w.name}</span>
                </button>
              ))}
            </div>
            <p className="mt-3 text-[var(--win-dim)]">Tip: open Photos and set any of your own pictures as the wallpaper.</p>
          </div>
        )}
        {pane === "dock" && (
          <div className="mx-auto max-w-md space-y-5">
            <div>
              <h3 className="mb-2 font-semibold">Dock size</h3>
              <input
                aria-label="Dock size"
                type="range"
                min={40}
                max={72}
                value={dockSize}
                onChange={(e) => os.setSetting("dockSize", e.target.value)}
                className="w-full accent-[var(--accent)]"
              />
              <div className="flex justify-between text-[11px] text-[var(--win-dim)]">
                <span>Small</span>
                <span>Large</span>
              </div>
            </div>
            <label className="flex items-center justify-between">
              <span className="font-medium">Magnification</span>
              <input
                aria-label="Dock magnification"
                type="checkbox"
                checked={(os.settings["magnify"] ?? "on") === "on"}
                onChange={(e) => os.setSetting("magnify", e.target.checked ? "on" : "off")}
                className="h-5 w-5 accent-[var(--accent)]"
              />
            </label>
          </div>
        )}
        {pane === "user" && (
          <div className="mx-auto max-w-md space-y-4">
            <div className="flex items-center gap-3">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#5a7d6a] to-[#2e4a3e] text-2xl font-semibold text-white">
                {os.userName[0]?.toUpperCase() ?? "B"}
              </span>
              <div>
                <p className="text-base font-semibold">{os.userName}</p>
                <p className="text-[var(--win-dim)]">Admin · /Users/brian</p>
              </div>
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!nameDraft.trim()) {
                  setNameError("Name can't be empty.");
                  return;
                }
                setNameError("");
                os.setSetting("userName", nameDraft.trim());
              }}
            >
              <input
                name="value"
                aria-label="Full name"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="h-9 flex-1 rounded-md bg-black/10 px-3 outline-none dark:bg-white/10"
              />
              <button type="submit" className="rounded-md bg-[var(--accent)] px-3 font-medium text-white">
                Save
              </button>
            </form>
            {nameError && <p className="text-[12px] text-[#ff453a]">{nameError}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Photos ----------------

export function PhotosApp({ os, win }: AppProps) {
  const photos = childrenOf(os.files, `${HOME}/Pictures`).filter((f) => f.kind === "image");
  const [viewing, setViewing] = useState<string | null>(win.payloadPath ?? null);
  const fileRef = useRef<HTMLInputElement>(null);
  const current = viewing ? fileAt(os.files, viewing) : undefined;

  useEffect(() => {
    if (win.payloadPath) setViewing(win.payloadPath);
  }, [win.payloadPath]);

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      <div className="flex items-center gap-2 border-b border-[var(--win-border)] px-3 py-1.5">
        <span className="font-semibold">Library</span>
        <span className="text-[var(--win-dim)]">{photos.length} photos</span>
        <span className="flex-1" />
        {current && (
          <>
            <button
              type="button"
              onClick={() => {
                if (current.imageUrl) {
                  os.setSetting("wallpaperCustom", current.imageUrl);
                  os.notify("Photos", "Wallpaper updated");
                }
              }}
              className="rounded-md bg-black/10 px-2.5 py-1 dark:bg-white/10"
            >
              Set as Wallpaper
            </button>
            <button
              type="button"
              aria-label="Move photo to Trash"
              onClick={() => {
                os.trashPath(current.path);
                setViewing(null);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-black/10 dark:hover:bg-white/10"
            >
              <Trash2 size={16} />
            </button>
            <button type="button" onClick={() => setViewing(null)} className="rounded-md bg-black/10 px-2.5 py-1 dark:bg-white/10">
              All Photos
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1 font-medium text-white"
        >
          <Upload size={14} /> Import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          aria-label="Import photos"
          className="hidden"
          onChange={(e) => {
            Array.from(e.target.files ?? []).forEach((f) => os.uploadImage(f));
            e.target.value = "";
          }}
        />
      </div>
      {current?.imageUrl ? (
        <div className="flex min-h-0 flex-1 flex-col bg-black">
          <img src={current.imageUrl} alt={current.name} className="min-h-0 flex-1 object-contain" />
          <p className="py-2 text-center text-[12px] text-white/70">{current.name}</p>
        </div>
      ) : photos.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-[var(--win-dim)]">
          <p className="text-base font-medium text-[var(--win-text)]">No photos yet</p>
          <p>Import pictures from this device — they will live in ~/Pictures and still be here next visit.</p>
          <button type="button" onClick={() => fileRef.current?.click()} className="rounded-md bg-[var(--accent)] px-4 py-1.5 font-medium text-white">
            Import Photos
          </button>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(130px,1fr))] content-start gap-1 overflow-y-auto p-1">
          {photos.map((p) => (
            <button key={p.path} type="button" onClick={() => setViewing(p.path)} aria-label={p.name} className="aspect-square overflow-hidden">
              {p.imageUrl && <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover transition hover:scale-105" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Spotify ----------------
//
// Real Spotify playback via Spotify's official embed player: previews play
// for anyone, and full tracks play when Brian is logged into Spotify in
// this browser. This space has no access to his Spotify account itself
// (library, playlists, Liked Songs) — that lives in the web player, linked
// from here. Search uses Apple's public catalog API for in-app results with
// 30-second previews, each with a jump to the same music on Spotify,
// because Spotify's own search can't be embedded and its API needs account
// credentials this space doesn't hold.

interface SpotifyItem {
  type: "track" | "album" | "playlist" | "artist" | "episode" | "show";
  id: string;
  title: string;
  subtitle: string;
  art?: string;
}

// Verified via Spotify oEmbed on 2026-12-13.
const SPOTIFY_PICKS: SpotifyItem[] = [
  {
    type: "album",
    id: "5H7ixXZfsNMGbIE5OBSpcb",
    title: "THE TORTURED POETS DEPARTMENT: THE ANTHOLOGY",
    subtitle: "Taylor Swift",
    art: artTtpd,
  },
  {
    type: "playlist",
    id: "2ROwvH9mbYBrzNcCKD30Rc",
    title: "EPIC: The Musical",
    subtitle: "Jorge Rivera-Herrans · playlist",
    art: artEpic,
  },
  {
    type: "album",
    id: "10nQ1u8Y1zlOb61zwZavDk",
    title: "if i could make it go quiet",
    subtitle: "girl in red",
    art: artGirlInRed,
  },
  {
    type: "album",
    id: "1kCHru7uhxBUdzkm4gzRQc",
    title: "Hamilton (Original Broadway Cast Recording)",
    subtitle: "Lin-Manuel Miranda",
    art: artHamilton,
  },
  {
    type: "playlist",
    id: "37i9dQZF1DXcBWIGoYBM5M",
    title: "Today's Top Hits",
    subtitle: "Spotify · playlist",
    art: artTopHits,
  },
];

interface CatalogTrack {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName?: string;
  collectionId?: number;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
}
interface CatalogAlbum {
  collectionId: number;
  collectionName: string;
  artistName: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackCount?: number;
}

const spotifySearchUrl = (q: string) =>
  `https://open.spotify.com/search/${encodeURIComponent(q)}`;

function parseSpotifyLink(raw: string): SpotifyItem | null {
  const s = raw.trim();
  const urlMatch = s.match(
    /open\.spotify\.com\/(?:intl-[\w-]+\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]+)/,
  );
  const uriMatch = s.match(/^spotify:(track|album|playlist|artist|episode|show):([A-Za-z0-9]+)$/);
  const m = urlMatch ?? uriMatch;
  if (!m) return null;
  return {
    type: m[1] as SpotifyItem["type"],
    id: m[2]!,
    title: "Spotify link",
    subtitle: m[1]!,
  };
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

export function SpotifyApp({ os }: AppProps) {
  const [view, setView] = useState<"home" | "search" | "library">("home");
  const [embed, setEmbed] = useState<SpotifyItem | null>(null);
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState("");
  const [query, setQuery] = useState("");
  const [searchState, setSearchState] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "error" }
    | { kind: "done"; tracks: CatalogTrack[]; albums: CatalogAlbum[] }
  >({ kind: "idle" });
  const [albumView, setAlbumView] = useState<{
    album: CatalogAlbum;
    tracks: CatalogTrack[] | null;
  } | null>(null);
  const [preview, setPreview] = useState<CatalogTrack | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const library: SpotifyItem[] = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(os.settings["spotifyLibrary"] ?? "[]");
      return Array.isArray(parsed)
        ? parsed.filter(
            (i): i is SpotifyItem =>
              typeof i === "object" && i !== null && "id" in i && "type" in i,
          )
        : [];
    } catch {
      return [];
    }
  }, [os.settings]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
    },
    [],
  );

  const playEmbed = (item: SpotifyItem) => {
    setEmbed(item);
    audioRef.current?.pause();
    setPreviewPlaying(false);
  };

  const togglePreview = (track: CatalogTrack) => {
    if (!track.previewUrl) return;
    if (preview?.trackId === track.trackId && audioRef.current) {
      if (previewPlaying) {
        audioRef.current.pause();
        setPreviewPlaying(false);
      } else {
        void audioRef.current.play().catch(() => {});
        setPreviewPlaying(true);
      }
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(track.previewUrl);
    audio.volume = Number(os.settings["volume"] ?? 70) / 100;
    audio.ontimeupdate = () =>
      setPreviewProgress(audio.duration ? audio.currentTime / audio.duration : 0);
    audio.onended = () => {
      setPreviewPlaying(false);
      setPreviewProgress(0);
    };
    audioRef.current = audio;
    setPreview(track);
    setPreviewProgress(0);
    void audio
      .play()
      .then(() => setPreviewPlaying(true))
      .catch(() => setPreviewPlaying(false));
  };

  const runSearch = async (raw: string) => {
    const q = raw.trim();
    if (!q) return;
    setAlbumView(null);
    setSearchState({ kind: "loading" });
    try {
      const [songsRes, albumsRes] = await Promise.all([
        fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=25`,
        ),
        fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=album&limit=12`,
        ),
      ]);
      if (!songsRes.ok || !albumsRes.ok) throw new Error("search failed");
      const songs = (await songsRes.json()) as { results: CatalogTrack[] };
      const albums = (await albumsRes.json()) as { results: CatalogAlbum[] };
      setSearchState({
        kind: "done",
        tracks: songs.results.filter((t) => t.trackName),
        albums: albums.results.filter((a) => a.collectionName),
      });
    } catch {
      setSearchState({ kind: "error" });
    }
  };

  const openAlbum = async (album: CatalogAlbum) => {
    setAlbumView({ album, tracks: null });
    try {
      const res = await fetch(
        `https://itunes.apple.com/lookup?id=${album.collectionId}&entity=song`,
      );
      const data = (await res.json()) as { results: CatalogTrack[] };
      setAlbumView({
        album,
        tracks: data.results.filter((t) => t.trackName),
      });
    } catch {
      setAlbumView({ album, tracks: [] });
    }
  };

  const saveToLibrary = (item: SpotifyItem) => {
    if (library.some((i) => i.id === item.id && i.type === item.type)) return;
    const { art: _art, ...saved } = item;
    os.setSetting("spotifyLibrary", JSON.stringify([saved, ...library].slice(0, 40)));
    os.notify("Spotify", `Saved “${item.title}” to Your Library here.`);
  };
  const removeFromLibrary = (item: SpotifyItem) =>
    os.setSetting(
      "spotifyLibrary",
      JSON.stringify(library.filter((i) => !(i.id === item.id && i.type === item.type))),
    );

  const fmtDur = (ms?: number) =>
    ms ? `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}` : "";

  const trackRow = (t: CatalogTrack) => {
    const isCurrent = preview?.trackId === t.trackId;
    return (
      <div
        key={t.trackId}
        className={`group flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-white/10 ${
          isCurrent ? "bg-white/10" : ""
        }`}
      >
        <button
          type="button"
          aria-label={`${isCurrent && previewPlaying ? "Pause" : "Play"} preview of ${t.trackName}`}
          onClick={() => togglePreview(t)}
          disabled={!t.previewUrl}
          className="relative shrink-0 disabled:opacity-40"
        >
          {t.artworkUrl100 ? (
            <img src={t.artworkUrl100} alt="" className="h-11 w-11 rounded" />
          ) : (
            <span className="flex h-11 w-11 items-center justify-center rounded bg-[#2a2a2a]">♪</span>
          )}
          <span className="absolute inset-0 flex items-center justify-center rounded bg-black/55 text-white opacity-0 transition group-hover:opacity-100">
            {isCurrent && previewPlaying ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
          </span>
        </button>
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-medium ${isCurrent ? "text-[#1ed760]" : "text-white"}`}>
            {t.trackName}
          </span>
          <span className="block truncate text-[12px] text-[#b3b3b3]">
            {t.artistName}
            {t.collectionName ? ` · ${t.collectionName}` : ""}
          </span>
        </span>
        <span className="hidden text-[12px] text-[#b3b3b3] sm:block">{fmtDur(t.trackTimeMillis)}</span>
        <a
          href={spotifySearchUrl(`${t.artistName} ${t.trackName}`)}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open ${t.trackName} on Spotify`}
          title="Open on Spotify"
          className="flex shrink-0 items-center gap-1 rounded-full border border-white/25 px-2.5 py-1 text-[11.5px] font-semibold text-white hover:border-white"
        >
          <SpotifyLogo size={13} /> Spotify
        </a>
      </div>
    );
  };

  const pickCard = (item: SpotifyItem) => (
    <div
      key={`${item.type}:${item.id}`}
      className="group relative rounded-lg bg-[#1f1f1f] p-3.5 transition hover:bg-[#2a2a2a]"
    >
      <button
        type="button"
        onClick={() => playEmbed(item)}
        aria-label={`Play ${item.title} on Spotify`}
        className="block w-full text-left"
      >
        {item.art ? (
          <img
            src={item.art}
            alt={`${item.title} cover art`}
            className="mb-3 aspect-square w-full rounded-md object-cover shadow-lg"
          />
        ) : (
          <span className="mb-3 flex aspect-square w-full items-center justify-center rounded-md bg-gradient-to-br from-[#2a2a2a] to-[#121212]">
            <SpotifyLogo size={54} />
          </span>
        )}
        <span className="block truncate font-semibold text-white">{item.title}</span>
        <span className="mt-0.5 block truncate text-[12px] text-[#b3b3b3]">{item.subtitle}</span>
      </button>
      <button
        type="button"
        aria-label={`Play ${item.title}`}
        onClick={() => playEmbed(item)}
        className="absolute right-5 top-[52%] flex h-11 w-11 items-center justify-center rounded-full bg-[#1ed760] text-black shadow-lg transition hover:scale-105"
      >
        <Play size={19} className="ml-0.5" fill="currentColor" />
      </button>
    </div>
  );

  const navBtn = (v: typeof view, label: string) => (
    <button
      type="button"
      onClick={() => setView(v)}
      aria-pressed={view === v}
      className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${
        view === v ? "bg-white text-black" : "bg-[#2a2a2a] text-white hover:bg-[#3a3a3a]"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-full flex-col bg-[#121212] text-[13px] text-[#b3b3b3]">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2 px-4 pb-2 pt-3">
        <span className="mr-1 flex items-center gap-2 text-[17px] font-bold text-white">
          <SpotifyLogo size={28} /> Spotify
        </span>
        {navBtn("home", "Home")}
        {navBtn("search", "Search")}
        {navBtn("library", "Your Library")}
        <span className="flex-1" />
        <a
          href="https://open.spotify.com"
          target="_blank"
          rel="noreferrer"
          className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-bold text-black hover:scale-[1.03]"
        >
          Open Web Player
        </a>
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {view === "home" && (
          <>
            <h2 className="mb-1 mt-2 text-[22px] font-bold text-white">Made for Brian</h2>
            <p className="mb-4 max-w-lg leading-relaxed">
              Real Spotify albums and playlists, playing right here. Previews
              play for anyone; log into Spotify in this browser and the player
              below plays full tracks.
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
              {SPOTIFY_PICKS.map(pickCard)}
            </div>

            <h3 className="mb-2 mt-7 text-[17px] font-bold text-white">Play any Spotify link</h3>
            <form
              className="flex max-w-lg gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const item = parseSpotifyLink(paste);
                if (!item) {
                  setPasteError("That doesn't look like a Spotify link. Copy one from Spotify's Share menu.");
                  return;
                }
                setPasteError("");
                setPaste("");
                playEmbed(item);
              }}
            >
              <input
                aria-label="Paste a Spotify link"
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder="Paste a Spotify track, album, or playlist link…"
                className="h-10 min-w-0 flex-1 rounded-full bg-[#2a2a2a] px-4 text-white outline-none placeholder:text-[#8a8a8a] focus:ring-2 focus:ring-white"
              />
              <button
                type="submit"
                className="shrink-0 rounded-full bg-[#1ed760] px-4 font-bold text-black hover:scale-[1.03]"
              >
                Play
              </button>
            </form>
            {pasteError && <p className="mt-2 text-[#f3727f]">{pasteError}</p>}
            <p className="mt-6 max-w-lg text-[12px] leading-relaxed text-[#8a8a8a]">
              Your own library, Liked Songs, and playlists live in your Spotify
              account — this space can't sign into it. Use Open Web Player for
              those, or paste any of their links above to play them here.
            </p>
          </>
        )}

        {view === "search" && (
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
              {query.trim() && (
                <a
                  href={spotifySearchUrl(query.trim())}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#1ed760] hover:underline"
                >
                  <SpotifyLogo size={14} /> Search “{query.trim()}” on Spotify instead ↗
                </a>
              )}
            </form>

            {albumView ? (
              <>
                <button
                  type="button"
                  onClick={() => setAlbumView(null)}
                  className="mb-3 font-semibold text-white hover:underline"
                >
                  ← Back to results
                </button>
                <div className="mb-4 flex items-end gap-4">
                  {albumView.album.artworkUrl100 && (
                    <img
                      src={albumView.album.artworkUrl100.replace("100x100", "300x300")}
                      alt=""
                      className="h-32 w-32 rounded-md shadow-2xl"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide">Album</p>
                    <h2 className="truncate text-[24px] font-bold text-white">
                      {albumView.album.collectionName}
                    </h2>
                    <p>
                      {albumView.album.artistName}
                      {albumView.album.releaseDate
                        ? ` · ${albumView.album.releaseDate.slice(0, 4)}`
                        : ""}
                      {albumView.album.trackCount ? ` · ${albumView.album.trackCount} songs` : ""}
                    </p>
                    <a
                      href={spotifySearchUrl(
                        `${albumView.album.artistName} ${albumView.album.collectionName}`,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#1ed760] px-3.5 py-1.5 font-bold text-black hover:scale-[1.03]"
                    >
                      <SpotifyLogo size={15} /> Play album on Spotify
                    </a>
                  </div>
                </div>
                {albumView.tracks === null ? (
                  <p>Loading tracks…</p>
                ) : albumView.tracks.length === 0 ? (
                  <p>Couldn't load this album's tracks.</p>
                ) : (
                  albumView.tracks.map(trackRow)
                )}
              </>
            ) : searchState.kind === "idle" ? (
              <p className="max-w-md leading-relaxed">
                Search songs and albums, play 30-second previews here, and jump
                to the full track on Spotify. Try “Taylor Swift”, “EPIC The
                Musical”, or “girl in red”.
              </p>
            ) : searchState.kind === "loading" ? (
              <p>Searching…</p>
            ) : searchState.kind === "error" ? (
              <p className="max-w-md leading-relaxed">
                Search couldn't reach the music catalog. Check your connection,
                or{" "}
                <a
                  href={spotifySearchUrl(query.trim())}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#1ed760] hover:underline"
                >
                  search on Spotify ↗
                </a>
                .
              </p>
            ) : (
              <>
                {searchState.tracks.length === 0 && searchState.albums.length === 0 && (
                  <p>No results for “{query.trim()}”.</p>
                )}
                {searchState.tracks.length > 0 && (
                  <>
                    <h3 className="mb-2 mt-1 text-[19px] font-bold text-white">Songs</h3>
                    {searchState.tracks.slice(0, 12).map(trackRow)}
                  </>
                )}
                {searchState.albums.length > 0 && (
                  <>
                    <h3 className="mb-3 mt-6 text-[19px] font-bold text-white">Albums</h3>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                      {searchState.albums.map((a) => (
                        <button
                          key={a.collectionId}
                          type="button"
                          onClick={() => void openAlbum(a)}
                          aria-label={`Open album ${a.collectionName} by ${a.artistName}`}
                          className="rounded-lg bg-[#1f1f1f] p-3.5 text-left transition hover:bg-[#2a2a2a]"
                        >
                          {a.artworkUrl100 ? (
                            <img
                              src={a.artworkUrl100.replace("100x100", "300x300")}
                              alt=""
                              className="mb-3 aspect-square w-full rounded-md object-cover"
                            />
                          ) : (
                            <span className="mb-3 flex aspect-square w-full items-center justify-center rounded-md bg-[#2a2a2a] text-3xl">
                              ♪
                            </span>
                          )}
                          <span className="block truncate font-semibold text-white">
                            {a.collectionName}
                          </span>
                          <span className="mt-0.5 block truncate text-[12px]">
                            {a.releaseDate ? `${a.releaseDate.slice(0, 4)} · ` : ""}
                            {a.artistName}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <p className="mt-6 text-[12px] text-[#8a8a8a]">
                  Search results and previews come from Apple's public music
                  catalog; the Spotify buttons open the same music on Spotify.
                </p>
              </>
            )}
          </>
        )}

        {view === "library" && (
          <>
            <h2 className="mb-1 mt-2 text-[22px] font-bold text-white">Your Library</h2>
            <p className="mb-4 max-w-lg leading-relaxed">
              Spotify albums and playlists you save here on this Mac. Your
              account's own library is in the{" "}
              <a
                href="https://open.spotify.com/collection/tracks"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#1ed760] hover:underline"
              >
                Spotify web player ↗
              </a>
              .
            </p>
            {library.length === 0 ? (
              <p className="max-w-md leading-relaxed">
                Nothing saved yet. Play something from Home, then tap “Save to
                Library” under the player.
              </p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                {library.map((item) => (
                  <div key={`${item.type}:${item.id}`} className="relative">
                    {pickCard(item)}
                    <button
                      type="button"
                      aria-label={`Remove ${item.title} from library`}
                      onClick={() => removeFromLibrary(item)}
                      className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Preview bar */}
      {preview && (
        <div className="border-t border-white/10 bg-[#181818] px-4 py-2">
          <div className="flex items-center gap-3">
            {preview.artworkUrl100 && (
              <img src={preview.artworkUrl100} alt="" className="h-10 w-10 rounded" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-white">{preview.trackName}</span>
              <span className="block truncate text-[12px]">
                {preview.artistName} · 30-second preview
              </span>
            </span>
            <button
              type="button"
              aria-label={previewPlaying ? "Pause preview" : "Play preview"}
              onClick={() => togglePreview(preview)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-black hover:scale-105"
            >
              {previewPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
            </button>
            <a
              href={spotifySearchUrl(`${preview.artistName} ${preview.trackName}`)}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 rounded-full bg-[#1ed760] px-3 py-1.5 text-[12px] font-bold text-black hover:scale-[1.03]"
            >
              Full song on Spotify
            </a>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/15" aria-hidden>
            <div
              className="h-full rounded-full bg-white transition-[width] duration-200"
              style={{ width: `${Math.round(previewProgress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Spotify embed player */}
      {embed && (
        <div className="border-t border-white/10 bg-black px-3 pb-3 pt-2">
          <div className="mb-2 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[12.5px]">
              <span className="font-semibold text-white">{embed.title}</span>
              {embed.subtitle ? <span> · {embed.subtitle}</span> : null}
            </span>
            <button
              type="button"
              onClick={() => saveToLibrary(embed)}
              className="shrink-0 rounded-full border border-white/30 px-3 py-1 text-[12px] font-semibold text-white hover:border-white"
            >
              Save to Library
            </button>
            <a
              href={`https://open.spotify.com/${embed.type}/${embed.id}`}
              target="_blank"
              rel="noreferrer"
              aria-label="Open in Spotify web player"
              title="Open in Spotify web player"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15"
            >
              <ExternalLink size={14} />
            </a>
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
    </div>
  );
}

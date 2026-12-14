// Local apps open ON Mac-and-chOS: clicking a physical app opens this
// window on the Mac-and-chOS desktop (traffic lights, title, resize and
// minimize come from the window frame). Inside the window, as fully as
// possible:
//  - Live view (standalone bridge): the real app is launched on the
//    computer and its actual window is streamed in here as updating
//    screenshots, with Bring to front / Quit / Reveal controls.
//  - Web version: web-capable apps load their official web version
//    in-window (live frame, with an in-browser proxy fallback).
//  - Mirrored: when neither is available (Muse space, or the bridge
//    can't capture), a faithful app window with icon, running state,
//    controls, and a way to find/remember a web version.
// Local apps are never pinned in the Dock; this window is how they open.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ExternalLink,
  Globe,
  LoaderCircle,
  MonitorUp,
  Power,
  RotateCcw,
  Search,
} from "lucide-react";
import { api } from "./api";
import {
  MirroredIcon,
  localAppWebVersion,
  mirroredHostLabel,
  mirroredRevealLabel,
  type AppProps,
} from "./os";

type Mode = "live" | "web" | "mirror";

interface WebResult {
  title: string;
  url: string;
  source: string;
  snippet: string;
}

const WEB_URLS_KEY = "localAppWebUrls.v1";

function rememberedWebUrl(settings: Record<string, string>, id: string): string {
  try {
    const map = JSON.parse(settings[WEB_URLS_KEY] ?? "{}") as Record<string, string>;
    return typeof map[id] === "string" ? map[id] : "";
  } catch {
    return "";
  }
}

export function LocalAppWindow({ os, win, close }: AppProps) {
  const app = os.mirroredApps.find((a) => a.id === win.payloadPath);
  const host = mirroredHostLabel(os.hostPlatform);
  const canLaunch = os.canLaunchLocalApps;
  const knownWeb = app ? localAppWebVersion(app) : null;
  const remembered = app ? rememberedWebUrl(os.settings, app.id) : "";
  const [webUrl, setWebUrl] = useState(remembered || knownWeb || "");
  const [mode, setMode] = useState<Mode>(() =>
    canLaunch ? "live" : remembered || knownWeb ? "web" : "mirror",
  );
  const [launchState, setLaunchState] = useState<
    "idle" | "working" | "done" | "failed"
  >("idle");
  const [launchError, setLaunchError] = useState("");
  const [controlNote, setControlNote] = useState("");
  const [liveSrc, setLiveSrc] = useState("");
  const [liveAt, setLiveAt] = useState(0);
  const [liveError, setLiveError] = useState("");
  const [webLive, setWebLive] = useState(true);
  const [proxyHtml, setProxyHtml] = useState("");
  const [proxyState, setProxyState] = useState<"idle" | "loading" | "done" | "failed">("idle");
  const [webReload, setWebReload] = useState(0);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "done" | "failed">("idle");
  const [results, setResults] = useState<WebResult[]>([]);
  const [manualUrl, setManualUrl] = useState("");
  const launchedForRef = useRef("");
  const liveSrcRef = useRef("");

  const running = app ? os.runningMirroredIds.has(app.id) : false;
  const launching = app ? os.launchingMirroredIds.has(app.id) : false;

  const launch = useCallback(async () => {
    if (!app || !canLaunch) return;
    setLaunchState("working");
    setLaunchError("");
    const result = await os.launchMirroredApp(app);
    setLaunchState(result.ok ? "done" : "failed");
    if (!result.ok) setLaunchError(result.error ?? "");
  }, [app, canLaunch, os]);

  // Opening the window launches the real app on the computer (in the
  // background where the bridge supports it, so this desktop stays in
  // front) — the app opens here, on Mac-and-chOS, not just externally.
  useEffect(() => {
    if (!app || !canLaunch) return;
    const key = `${win.id}:${app.id}`;
    if (launchedForRef.current === key) return;
    launchedForRef.current = key;
    void launch();
  }, [app, canLaunch, launch, win.id]);

  // Live view: poll the bridge for a screenshot of the real app window.
  useEffect(() => {
    if (!app || !canLaunch || mode !== "live") return;
    let cancelled = false;
    const grab = async () => {
      try {
        const res = await fetch(
          `./api/app-screenshot?name=${encodeURIComponent(app.name)}&path=${encodeURIComponent(app.path ?? "")}&t=${Date.now()}`,
          { headers: { Accept: "image/png, application/json" } },
        );
        const type = res.headers.get("content-type") ?? "";
        if (res.ok && type.includes("image/png")) {
          const blob = await res.blob();
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          if (liveSrcRef.current) URL.revokeObjectURL(liveSrcRef.current);
          liveSrcRef.current = url;
          setLiveSrc(url);
          setLiveAt(Date.now());
          setLiveError("");
          return;
        }
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!cancelled)
          setLiveError(
            data.error ??
              `Live view of ${app.name} isn't available from the local server yet.`,
          );
      } catch {
        if (!cancelled)
          setLiveError("Couldn't reach the local Mac-and-chOS server for a live view.");
      }
    };
    void grab();
    const t = window.setInterval(grab, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [app, canLaunch, mode]);

  useEffect(
    () => () => {
      if (liveSrcRef.current) URL.revokeObjectURL(liveSrcRef.current);
    },
    [],
  );

  // In-browser (proxy) web version, on demand when the live frame is
  // blocked by the site.
  useEffect(() => {
    if (mode !== "web" || webLive || !webUrl) return;
    let cancelled = false;
    setProxyState("loading");
    api
      .fetchPage({ url: webUrl, method: "GET", body: "" })
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.html) {
          setProxyHtml(res.html);
          setProxyState("done");
        } else {
          setProxyState("failed");
        }
      })
      .catch(() => {
        if (!cancelled) setProxyState("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [mode, webLive, webUrl, webReload]);

  const rememberWebUrl = useCallback(
    (url: string) => {
      if (!app) return;
      let map: Record<string, string> = {};
      try {
        map = JSON.parse(os.settings[WEB_URLS_KEY] ?? "{}") as Record<string, string>;
      } catch {
        map = {};
      }
      map[app.id] = url;
      os.setSetting(WEB_URLS_KEY, JSON.stringify(map));
      setWebUrl(url);
      setWebLive(true);
      setMode("web");
    },
    [app, os],
  );

  const findWebVersion = useCallback(async () => {
    if (!app) return;
    setSearchState("loading");
    try {
      const res = await api.webSearch({ query: `${app.name} official web app` });
      setResults(res.results.slice(0, 6));
      setSearchState("done");
    } catch {
      setSearchState("failed");
    }
  }, [app]);

  const control = useCallback(
    async (action: "focus" | "quit") => {
      if (!app) return;
      setControlNote("");
      const result = await os.controlMirroredApp(app, action);
      setControlNote(
        result.ok
          ? action === "focus"
            ? `${app.name} brought to front on ${host}.`
            : `${app.name} quit on ${host}.`
          : (result.error ?? `Couldn't ${action} ${app.name} on ${host}.`),
      );
      if (result.ok && action === "quit") {
        setLaunchState("idle");
        setLiveError("");
      }
    },
    [app, host, os],
  );

  const status = useMemo(() => {
    if (!app) return "";
    if (mode === "web") return "Web version · in this window";
    if (launching || launchState === "working") return `Opening ${app.name}…`;
    if (launchState === "failed") return "Couldn't launch the real app";
    if (mode === "live" && liveSrc) return `Live view · running on ${host}`;
    if (running || launchState === "done") return `Running on ${host}`;
    return canLaunch ? `On ${host}` : "Mirrored from your computer";
  }, [app, mode, launching, launchState, liveSrc, running, canLaunch, host]);

  if (!app) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-[13px] text-[var(--win-text)]">
        <p className="text-[16px] font-semibold">This local app was removed</p>
        <p className="text-[var(--win-dim)]">
          Add it again from Launchpad or Finder Applications.
        </p>
      </div>
    );
  }

  const tabBtn = (active: boolean) =>
    `rounded-full px-3 py-[5px] text-[12.5px] font-medium transition-colors ${
      active
        ? "bg-[var(--accent,#0a84ff)] text-white"
        : "bg-black/6 hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/16"
    }`;
  const btn = "mac-btn px-3 py-[5px] text-[12.5px] font-medium disabled:opacity-50";

  return (
    <div
      data-local-app-window={app.id}
      className="flex h-full flex-col text-[13px] text-[var(--win-text)]"
    >
      {/* App toolbar: icon, name, honest live/web/mirrored status */}
      <div className="mac-toolbar flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
        <MirroredIcon app={app} size={34} />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold leading-tight">{app.name}</p>
          <p role="status" className="truncate text-[11.5px] text-[var(--win-dim)]">
            {status}
            {mode === "live" && liveAt
              ? ` · updated ${new Date(liveAt).toLocaleTimeString()}`
              : ""}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5" role="tablist" aria-label={`${app.name} view`}>
          {canLaunch && (
            <button
              type="button"
              role="tab"
              aria-selected={mode === "live"}
              aria-label={`Live view of ${app.name}`}
              className={tabBtn(mode === "live")}
              onClick={() => setMode("live")}
            >
              Live view
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={mode === "web"}
            aria-label={`Web version of ${app.name}`}
            className={tabBtn(mode === "web")}
            onClick={() => {
              setMode("web");
              if (!webUrl && searchState === "idle") void findWebVersion();
            }}
          >
            Web version
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "mirror"}
            aria-label={`About ${app.name} on this computer`}
            className={tabBtn(mode === "mirror")}
            onClick={() => setMode("mirror")}
          >
            App
          </button>
        </div>
      </div>

      {/* Controls for the real app */}
      {canLaunch && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--win-border)] px-4 py-2">
          <button
            type="button"
            className={btn}
            aria-label={`Bring ${app.name} to front on ${host}`}
            onClick={() => void control("focus")}
          >
            <span className="inline-flex items-center gap-1.5">
              <MonitorUp size={13} /> Bring to front
            </span>
          </button>
          <button
            type="button"
            className={btn}
            aria-label={`Relaunch ${app.name}`}
            disabled={launchState === "working"}
            onClick={() => void launch()}
          >
            <span className="inline-flex items-center gap-1.5">
              <RotateCcw size={13} /> Relaunch
            </span>
          </button>
          <button
            type="button"
            className={btn}
            aria-label={mirroredRevealLabel(os.hostPlatform)}
            onClick={() => void os.revealMirroredApp(app)}
          >
            {mirroredRevealLabel(os.hostPlatform)}
          </button>
          <button
            type="button"
            className={`${btn} text-[#ff453a]`}
            aria-label={`Quit ${app.name} on ${host}`}
            onClick={() => void control("quit")}
          >
            <span className="inline-flex items-center gap-1.5">
              <Power size={13} /> Quit app
            </span>
          </button>
          {controlNote && (
            <span role="status" className="text-[12px] text-[var(--win-dim)]">
              {controlNote}
            </span>
          )}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {mode === "live" && canLaunch && (
          <div className="flex h-full flex-col bg-[#14161a]">
            {liveSrc ? (
              <button
                type="button"
                className="relative min-h-0 flex-1 cursor-pointer"
                aria-label={`${app.name} live window — click to bring the real app to front`}
                title="Click to bring the real app to front"
                onClick={() => void control("focus")}
              >
                <img
                  src={liveSrc}
                  alt={`Live view of ${app.name} running on ${host}`}
                  className="absolute inset-0 h-full w-full object-contain"
                  draggable={false}
                />
              </button>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-8 text-center text-white">
                <MirroredIcon app={app} size={88} />
                <p className="text-[18px] font-bold">{app.name}</p>
                {launchState === "working" || launching ? (
                  <p className="inline-flex items-center gap-2 text-white/75">
                    <LoaderCircle size={16} className="animate-spin" />
                    Opening {app.name} on {host} and connecting its window here…
                  </p>
                ) : launchState === "failed" ? (
                  <p role="status" className="max-w-md leading-relaxed text-[#ff9f9a]">
                    {launchError || `The local server couldn't open ${app.name}.`}{" "}
                    Try Relaunch above, or use the Web version tab.
                  </p>
                ) : (
                  <p role="status" className="max-w-md leading-relaxed text-white/75">
                    {liveError ||
                      `${app.name} is ${running || launchState === "done" ? "running" : "ready"} on ${host}. Waiting for its live window…`}
                  </p>
                )}
                {liveError && (running || launchState === "done") && (
                  <p className="max-w-md text-[12px] leading-relaxed text-white/55">
                    The real app is running — Bring to front shows it on {host},
                    and the Web version tab opens {app.name} right in this window
                    when it has one.
                  </p>
                )}
              </div>
            )}
            <p className="shrink-0 px-4 py-2 text-center text-[11.5px] text-white/60">
              Live view of the real {app.name} window on {host} · click it to
              bring the app to front · local apps never go in the Dock
            </p>
          </div>
        )}

        {mode === "web" && (
          <div className="flex h-full flex-col">
            {webUrl ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--win-border)] px-4 py-2">
                  <Globe size={13} className="shrink-0 text-[var(--win-dim)]" />
                  <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--win-dim)]">
                    {webUrl}
                  </span>
                  <button
                    type="button"
                    className={btn}
                    aria-label={webLive ? "Try the in-browser version" : "Try the live web version"}
                    onClick={() => setWebLive((v) => !v)}
                  >
                    {webLive ? "In-browser version" : "Live web version"}
                  </button>
                  <button
                    type="button"
                    className={btn}
                    aria-label={`Reload ${app.name} web version`}
                    onClick={() => setWebReload((n) => n + 1)}
                  >
                    Reload
                  </button>
                  <a
                    className={`${btn} inline-flex items-center gap-1`}
                    href={webUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${app.name} web version in a new browser tab`}
                  >
                    <ExternalLink size={12} /> New tab
                  </a>
                </div>
                {webLive ? (
                  <iframe
                    key={`${webUrl}:${webReload}`}
                    src={webUrl}
                    title={`${app.name} web version`}
                    className="min-h-0 w-full flex-1 border-0 bg-white"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation"
                    allow="fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-write; microphone; camera"
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                ) : proxyState === "loading" ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[var(--win-dim)]">
                    <LoaderCircle size={26} className="animate-spin" />
                    <p>Loading {app.name} in this window…</p>
                  </div>
                ) : proxyState === "done" ? (
                  <iframe
                    key={`proxy:${webUrl}:${webReload}`}
                    srcDoc={proxyHtml}
                    title={`${app.name} web version (in-browser)`}
                    className="min-h-0 w-full flex-1 border-0 bg-white"
                    sandbox="allow-scripts allow-forms allow-presentation"
                    allow="fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-write"
                  />
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                    <p className="max-w-md leading-relaxed text-[var(--win-dim)]">
                      The in-browser version of {app.name} couldn't load. Try the
                      live web version, or open it in a new tab.
                    </p>
                    <button type="button" className={btn} onClick={() => setWebLive(true)}>
                      Live web version
                    </button>
                  </div>
                )}
                <p className="shrink-0 px-4 py-1.5 text-center text-[11.5px] text-[var(--win-dim)]">
                  {app.name} web version, inside Mac-and-chOS · if it stays
                  blank, the site blocks embedding — try the other version
                  above or New tab
                </p>
              </>
            ) : (
              <div className="flex-1 overflow-y-auto p-6">
                <div className="mx-auto max-w-lg">
                  <p className="text-[16px] font-bold">Find {app.name} on the web</p>
                  <p className="mt-1 leading-relaxed text-[var(--win-dim)]">
                    No known web version for {app.name} yet. Search for its
                    official web app, or paste its web address — Mac-and-chOS
                    remembers it for this app.
                  </p>
                  <button
                    type="button"
                    className="mac-btn mac-btn-primary mt-4 px-4 py-[6px] font-semibold disabled:opacity-50"
                    disabled={searchState === "loading"}
                    aria-label={`Search for the ${app.name} web version`}
                    onClick={() => void findWebVersion()}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {searchState === "loading" ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <Search size={14} />
                      )}
                      Search for {app.name} web version
                    </span>
                  </button>
                  {searchState === "failed" && (
                    <p role="status" className="mt-3 text-[#ff453a]">
                      Search didn't answer. Paste the web address below instead.
                    </p>
                  )}
                  {results.length > 0 && (
                    <ul className="mt-4 space-y-2">
                      {results.map((r) => (
                        <li key={r.url}>
                          <button
                            type="button"
                            className="w-full rounded-[10px] bg-black/5 px-3.5 py-2.5 text-left hover:bg-black/9 dark:bg-white/8 dark:hover:bg-white/12"
                            aria-label={`Use ${r.title || r.url} as the ${app.name} web version`}
                            onClick={() => rememberWebUrl(r.url)}
                          >
                            <span className="block font-semibold">{r.title || r.url}</span>
                            <span className="block truncate text-[12px] text-[var(--win-dim)]">
                              {r.url}
                            </span>
                            {r.snippet && (
                              <span className="mt-0.5 block text-[12px] leading-relaxed text-[var(--win-dim)]">
                                {r.snippet}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form
                    className="mt-5 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const raw = manualUrl.trim();
                      if (!raw) return;
                      rememberWebUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
                    }}
                  >
                    <input
                      aria-label={`${app.name} web address`}
                      value={manualUrl}
                      onChange={(e) => setManualUrl(e.target.value)}
                      placeholder="Paste web address, e.g. example.com/app"
                      className="mac-searchfield h-[34px] min-w-0 flex-1 px-3"
                    />
                    <button type="submit" className="mac-btn px-3.5 py-[6px] font-medium">
                      Use this
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {mode === "mirror" && (
          <div className="flex h-full flex-col items-center justify-center gap-3 overflow-y-auto p-8 text-center">
            <MirroredIcon app={app} size={96} />
            <h2 className="text-[22px] font-bold leading-tight">{app.name}</h2>
            <p className="max-w-md leading-relaxed text-[var(--win-dim)]">
              {app.name} is a local app from {host}
              {app.path ? ` (${app.path})` : ""}. It opens here, on
              Mac-and-chOS, in this window
              {canLaunch
                ? ` — Live view streams the real app window, and Bring to front / Quit control it on ${host}.`
                : " — its web version loads in this window when it has one. The live real-app view needs the standalone Mac-and-chOS app on your computer."}{" "}
              Local apps live in Launchpad, Applications, and Spotlight —
              never in the Dock.
              {running ? ` It is running on ${host} now.` : ""}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canLaunch && (
                <button
                  type="button"
                  className="mac-btn mac-btn-primary px-4 py-[6px] font-semibold"
                  aria-label={`Show live view of ${app.name}`}
                  onClick={() => setMode("live")}
                >
                  Live view
                </button>
              )}
              <button
                type="button"
                className="mac-btn px-3.5 py-[6px] font-medium"
                aria-label={`Show web version of ${app.name}`}
                onClick={() => {
                  setMode("web");
                  if (!webUrl && searchState === "idle") void findWebVersion();
                }}
              >
                Web version
              </button>
              <button
                type="button"
                className="mac-btn px-3.5 py-[6px] font-medium text-[#ff453a]"
                aria-label={`Remove ${app.name} from Launchpad`}
                onClick={() => {
                  os.removeMirroredApp(app.id);
                  os.notify("Applications", `Removed ${app.name} from Launchpad.`);
                  close();
                }}
              >
                Remove from Launchpad
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

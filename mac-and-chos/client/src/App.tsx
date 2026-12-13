// macOS desktop shell: boot, login, menu bar, Dock, window manager,
// Spotlight, Launchpad, Control Center, and Notification Center.

import {
useCallback,
useEffect,
useMemo,
useRef,
useState,
type CSSProperties,
type PointerEvent as ReactPointerEvent,
type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
BatteryCharging,
BatteryFull,
Bluetooth,
Maximize,
Minimize,
Minus,
Moon,
Plus,
Power,
Search,
SlidersHorizontal,
Wifi,
WifiOff,
X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";

// Standalone replacement for the Muse SDK helper: read a File as base64.
function fileToBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve({ dataBase64: url.split(",")[1] ?? "", mimeType: file.type || "application/octet-stream" });
    };
    reader.readAsDataURL(file);
  });
}
import {
APPS,
AppIcon,
AppleLogo,
DOCK_APPS,
FileGlyph,
HOME,
TRASH,
appMeta,
childrenOf,
fileAt,
nameOf,
uniquePath,
wallpaperCss,
type AppId,
type OS,
type VFile,
type WinState,
} from "./os";
import { FinderApp, MenuItem, NotesApp, TerminalApp, TextEditApp } from "./apps1";
import { CalculatorApp, CalendarApp, ClockApp, PhotosApp } from "./apps2";
import { SafariApp } from "./safari";
import { SpotifyApp } from "./spotify";
import { SettingsApp } from "./settings";

type State = ApiResponse<typeof api, "getState">;
type Phase = "boot" | "login" | "desktop" | "sleep" | "off";

interface Toast {
  id: number;
  title: string;
  body: string;
  at: Date;
}

const MENU_NAMES = ["File", "Edit", "View", "Window", "Help"] as const;

export function App() {
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
  });
  const state: State = stateQuery.data ?? {
    files: [],
    settings: {},
    events: [],
    hasPassword: false,
  };
  const settings = state.settings;
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const appearance = settings["appearance"] ?? "dark";
  const dark = appearance === "auto" ? systemDark : appearance !== "light";
  const accent = settings["accent"] ?? "#b5654a";
  const userName = settings["userName"] ?? "Brian";
  const wallpaper =
    settings["wallpaper"] === "custom" && settings["wallpaperCustom"]
      ? `url(${settings["wallpaperCustom"]}) center/cover no-repeat`
      : wallpaperCss(settings["wallpaper"] ?? "golden-gate");
  const brightness = Number(settings["brightness"] ?? 100);
  const [viewportW, setViewportW] = useState(() =>
    typeof window === "undefined" ? 1200 : window.innerWidth,
  );
  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const dockSize = Math.min(
    Number(settings["dockSize"] ?? 52),
    viewportW < 720 ? 44 : 72,
  );
  const magnify = (settings["magnify"] ?? "on") === "on";

  const [phase, setPhase] = useState<Phase>("boot");
  const [windows, setWindows] = useState<WinState[]>([]);
  const [activeWinId, setActiveWinId] = useState<number | null>(null);
  const [overlay, setOverlay] = useState<
    "spotlight" | "launchpad" | "control" | "notifications" | null
  >(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [desktopMenu, setDesktopMenu] = useState<{ x: number; y: number } | null>(null);
  const [selectedDesktop, setSelectedDesktop] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [notifLog, setNotifLog] = useState<Toast[]>([]);
  const [now, setNow] = useState(new Date());
  const [battery, setBattery] = useState<{ level: number; charging: boolean } | null>(null);
  const [dockHover, setDockHover] = useState<number | null>(null);
  const [realFullscreen, setRealFullscreen] = useState(false);
  const [fsFallback, setFsFallback] = useState(false);
  const isFullscreen = realFullscreen || fsFallback;
  const [forceQuitOpen, setForceQuitOpen] = useState(false);
  const [loginReason, setLoginReason] = useState<"boot" | "lock" | "logout" | "sleep">("boot");
  const [screenSaverOn, setScreenSaverOn] = useState(false);
  const zRef = useRef(10);
  const winIdRef = useRef(1);
  const toastIdRef = useRef(1);
  const prevRectRef = useRef(new Map<number, { x: number; y: number; w: number; h: number }>());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (phase !== "boot") return;
    const t = setTimeout(() => setPhase("login"), 700);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; charging: boolean; addEventListener: (e: string, fn: () => void) => void }>;
    };
    nav.getBattery?.().then((b) => {
      const update = () => setBattery({ level: Math.round(b.level * 100), charging: b.charging });
      update();
      b.addEventListener("levelchange", update);
      b.addEventListener("chargingchange", update);
    }).catch(() => {});
  }, []);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const notify = useCallback((title: string, body: string) => {
    const toast: Toast = { id: toastIdRef.current++, title, body, at: new Date() };
    setNotifLog((t) => [toast, ...t].slice(0, 20));
    const s = settingsRef.current;
    const silenced =
      (s["notifications"] ?? "on") !== "on" || (s["focus"] ?? "off") === "on";
    if (silenced) return;
    setToasts((t) => [...t.slice(-2), toast]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== toast.id)), 5200);
  }, []);

  // ---- full-screen mode ----
  // The desktop normally sits in a black frame (12px bezel, rounded
  // corners) inside the space. Full screen removes the frame so the
  // desktop fills the entire viewport edge-to-edge. That maximized
  // layout engages immediately and synchronously on toggle — inside the
  // Muse shell's iframe the real Fullscreen API is usually blocked by
  // permissions policy, and the old code changed nothing visible when
  // that happened (the desktop was already fixed inset-0, so the toggle
  // only flipped an icon and showed a toast). We still ask for real
  // browser full screen on the desktop element; where the browser
  // allows it, it takes over seamlessly with the same edge-to-edge
  // layout, and where it doesn't, the maximized layout is already on.
  const FS_BEZEL = 12;
  const desktopRef = useRef<HTMLDivElement | null>(null);
  const fsFallbackRef = useRef(false);
  const fsWantedRef = useRef(false);
  const refitMaximized = useCallback((fullscreen: boolean) => {
    const inset = fullscreen ? 0 : FS_BEZEL;
    requestAnimationFrame(() => {
      setWindows((ws) =>
        ws.map((w) =>
          w.maximized
            ? {
                ...w,
                x: 6,
                y: 36,
                w: window.innerWidth - inset * 2 - 12,
                h: window.innerHeight - inset * 2 - 36 - 92,
              }
            : w,
        ),
      );
    });
  }, []);
  useEffect(() => {
    const onChange = () => {
      const real = Boolean(document.fullscreenElement);
      setRealFullscreen(real);
      if (real) {
        if (!fsWantedRef.current) {
          // Toggled off while the request was still pending.
          void document.exitFullscreen().catch(() => {});
          return;
        }
        fsFallbackRef.current = false;
        setFsFallback(false);
        refitMaximized(true);
      } else if (!fsFallbackRef.current) {
        fsWantedRef.current = false;
        refitMaximized(false);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, [refitMaximized]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      fsWantedRef.current = false;
      fsFallbackRef.current = false;
      setFsFallback(false);
      void document.exitFullscreen().catch(() => {});
      return;
    }
    if (fsFallbackRef.current) {
      fsWantedRef.current = false;
      fsFallbackRef.current = false;
      setFsFallback(false);
      refitMaximized(false);
      return;
    }
    // Maximized layout first, synchronously, so the change is visible
    // even when the shell blocks the Fullscreen API below.
    fsWantedRef.current = true;
    fsFallbackRef.current = true;
    setFsFallback(true);
    refitMaximized(true);
    const el = (desktopRef.current ?? document.documentElement) as HTMLElement & {
      webkitRequestFullscreen?: () => void;
    };
    try {
      if (el.requestFullscreen) {
        // Real full screen where allowed; rejection just leaves the
        // maximized layout above in place.
        void el.requestFullscreen().catch(() => {});
      } else {
        el.webkitRequestFullscreen?.();
      }
    } catch {
      /* maximized layout already engaged */
    }
  }, [refitMaximized]);

  // Esc exits full screen (maximized layout or real). Browsers usually
  // consume Esc for real full screen themselves; handling it here too
  // covers shells/webviews that pass the key through instead. An open
  // overlay/menu gets the Esc first, like a real Mac.
  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (overlay || openMenu || desktopMenu || forceQuitOpen) return;
      fsWantedRef.current = false;
      fsFallbackRef.current = false;
      setFsFallback(false);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      refitMaximized(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen, overlay, openMenu, desktopMenu, forceQuitOpen, refitMaximized]);

  const lockScreen = useCallback(() => {
    setOpenMenu(null);
    setOverlay(null);
    setForceQuitOpen(false);
    setLoginReason("lock");
    setPhase("login");
  }, []);

  // ---- optimistic state updates + server persistence ----
  const patchState = useCallback(
    (updater: (s: State) => State) => {
      queryClient.setQueryData<State>(["state"], (old) =>
        old ? updater(old) : old,
      );
    },
    [queryClient],
  );
  const persist = useCallback(
    (p: Promise<unknown>) => {
      p.catch(() => {
        notify("Something went wrong", "That change could not be saved.");
        void queryClient.invalidateQueries({ queryKey: ["state"] });
      });
    },
    [notify, queryClient],
  );

  const movePathFn = useCallback(
    (from: string, to: string) => {
      patchState((s) => ({
        ...s,
        files: s.files.map((f) =>
          f.path === from || f.path.startsWith(from + "/")
            ? {
                ...f,
                path: to + f.path.slice(from.length),
                name: nameOf(to + f.path.slice(from.length)),
              }
            : f,
        ),
      }));
      persist(api.movePath({ from, to }));
    },
    [patchState, persist],
  );

  const os: OS = useMemo(
    () => ({
      files: state.files,
      settings,
      events: state.events,
      dark,
      accent,
      userName,
      hasPassword: state.hasPassword,
      lockScreen,
      openApp: (app, opts) => openApp(app, opts),
      openFile: (path) => openFile(path),
      writeFile: (path, content) => {
        patchState((s) => {
          const exists = s.files.some((f) => f.path === path);
          const nowIso = new Date().toISOString();
          return {
            ...s,
            files: exists
              ? s.files.map((f) =>
                  f.path === path
                    ? { ...f, content, size: content.length, updatedAt: nowIso }
                    : f,
                )
              : [
                  ...s.files,
                  {
                    path,
                    name: nameOf(path),
                    kind: "file" as const,
                    content,
                    size: content.length,
                    imageUrl: null,
                    updatedAt: nowIso,
                  },
                ],
          };
        });
        persist(api.writeFile({ path, content }));
      },
      createDir: (path) => {
        patchState((s) =>
          s.files.some((f) => f.path === path)
            ? s
            : {
                ...s,
                files: [
                  ...s.files,
                  {
                    path,
                    name: nameOf(path),
                    kind: "dir" as const,
                    content: "",
                    size: 0,
                    imageUrl: null,
                    updatedAt: new Date().toISOString(),
                  },
                ],
              },
        );
        persist(api.createDir({ path }));
      },
      deletePath: (path) => {
        patchState((s) => ({
          ...s,
          files: s.files.filter((f) => f.path !== path && !f.path.startsWith(path + "/")),
        }));
        persist(api.deletePath({ path }));
      },
      movePath: movePathFn,
      trashPath: (path) => {
        const to = uniquePath(state.files, TRASH, nameOf(path));
        movePathFn(path, to);
        notify("Finder", `Moved “${nameOf(path)}” to Trash`);
      },
      setSetting: (key, value) => {
        patchState((s) => ({ ...s, settings: { ...s.settings, [key]: value } }));
        persist(api.setSetting({ key, value }));
      },
      addEvent: (title, date, time) => {
        const tempId = -Date.now();
        patchState((s) => ({ ...s, events: [...s.events, { id: tempId, title, date, time }] }));
        api
          .addEvent({ title, date, time })
          .then(({ id }) =>
            patchState((s) => ({
              ...s,
              events: s.events.map((e) => (e.id === tempId ? { ...e, id } : e)),
            })),
          )
          .catch(() => void queryClient.invalidateQueries({ queryKey: ["state"] }));
      },
      deleteEvent: (id) => {
        patchState((s) => ({ ...s, events: s.events.filter((e) => e.id !== id) }));
        if (id > 0) persist(api.deleteEvent({ id }));
      },
      uploadImage: (file) => {
        if (file.size > 9 * 1024 * 1024) {
          notify("Photos", `“${file.name}” is too large to import here (9 MB max).`);
          return;
        }
        fileToBase64(file)
          .then(({ dataBase64, mimeType }) =>
            api.uploadImage({ name: file.name, dataBase64, mimeType }),
          )
          .then(() => {
            notify("Photos", `Imported ${file.name}`);
            return queryClient.invalidateQueries({ queryKey: ["state"] });
          })
          .catch(() => notify("Photos", `Could not import ${file.name}.`));
      },
      notify,
    }),
    // openApp/openFile are stable via refs below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, settings, dark, accent, userName, lockScreen, patchState, persist, notify, queryClient],
  );

  // ---- window management ----
  const focusWin = useCallback((id: number) => {
    setActiveWinId(id);
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, z: ++zRef.current, minimized: false } : w)));
  }, []);

  const openApp = useCallback(
    (app: AppId, opts?: { path?: string; pane?: string; forceNew?: boolean }) => {
      if (app === "launchpad") {
        setOverlay("launchpad");
        return;
      }
      setOverlay(null);
      setWindows((ws) => {
        const existing = opts?.forceNew
          ? undefined
          : ws.find(
              (w) =>
                w.app === app &&
                (app === "settings" || (w.payloadPath ?? "") === (opts?.path ?? "")),
            );
        if (existing) {
          setActiveWinId(existing.id);
          return ws.map((w) =>
            w.id === existing.id
              ? {
                  ...w,
                  z: ++zRef.current,
                  minimized: false,
                  payloadPath: opts?.path ?? w.payloadPath,
                  payloadPane: opts?.pane ?? w.payloadPane,
                  title: windowTitle(app, opts?.path),
                }
              : w,
          );
        }
        const meta = appMeta(app);
        const inset = fsWantedRef.current ? 0 : 12;
        const vw = window.innerWidth - inset * 2;
        const vh = window.innerHeight - inset * 2;
        const small = vw < 720;
        const cascade = (ws.length % 6) * 28;
        const w = small ? vw - 12 : Math.min(meta.w, vw - 24);
        const h = small ? vh - 128 : Math.min(meta.h, vh - 110);
        const win: WinState = {
          id: winIdRef.current++,
          app,
          title: windowTitle(app, opts?.path),
          x: small ? 6 : Math.max(8, (vw - w) / 2 - 60 + cascade),
          y: small ? 40 : Math.max(38, (vh - h) / 2 - 36 + cascade),
          w,
          h,
          z: ++zRef.current,
          minimized: false,
          maximized: false,
          payloadPath: opts?.path,
          payloadPane: opts?.pane,
        };
        setActiveWinId(win.id);
        return [...ws, win];
      });
    },
    [],
  );

  const openFile = useCallback(
    (path: string) => {
      const f = fileAt(state.files, path);
      if (!f) return;
      if (f.kind === "dir") openApp("finder", { path });
      else if (f.kind === "image") openApp("photos", { path });
      else openApp("textedit", { path });
    },
    [state.files, openApp],
  );

  // Keep os.openApp/openFile pointing at the latest callbacks.
  const osRef = useRef(os);
  osRef.current = { ...os, openApp, openFile };
  const liveOs = osRef.current;

  const closeWin = useCallback((id: number) => {
    setWindows((ws) => {
      const next = ws.filter((w) => w.id !== id);
      setActiveWinId((cur) => {
        if (cur !== id) return cur;
        const top = [...next].filter((w) => !w.minimized).sort((a, b) => b.z - a.z)[0];
        return top?.id ?? null;
      });
      return next;
    });
  }, []);

  const minimizeWin = useCallback((id: number) => {
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, minimized: true } : w)));
    setActiveWinId((cur) => (cur === id ? null : cur));
  }, []);

  const zoomWin = useCallback((id: number) => {
    setWindows((ws) =>
      ws.map((w) => {
        if (w.id !== id) return w;
        if (w.maximized) {
          const prev = prevRectRef.current.get(id);
          return { ...w, maximized: false, ...(prev ?? {}) };
        }
        prevRectRef.current.set(id, { x: w.x, y: w.y, w: w.w, h: w.h });
        const inset = fsWantedRef.current ? 0 : 12;
        return {
          ...w,
          maximized: true,
          x: 6,
          y: 36,
          w: window.innerWidth - inset * 2 - 12,
          h: window.innerHeight - inset * 2 - 36 - 92,
        };
      }),
    );
  }, []);

  const activeWin = windows.find((w) => w.id === activeWinId && !w.minimized);
  const activeApp: AppId = activeWin?.app ?? "finder";
  const runningApps = new Set(windows.map((w) => w.app));
  // Force Quit list: Finder always runs; then every app with open windows,
  // in the order they were launched.
  const forceQuitApps: AppId[] = [
    "finder",
    ...Array.from(new Set(windows.map((w) => w.app))).filter((a) => a !== "finder"),
  ];

  const forceQuitApp = useCallback(
    (app: AppId) => {
      if (app === "finder") {
        // Finder relaunches, like a real Mac.
        setWindows((ws) => ws.filter((w) => w.app !== "finder" && w.app !== "trash"));
        setTimeout(() => openApp("finder", { path: HOME }), 250);
        notify("Finder", "Finder has relaunched.");
        return;
      }
      setWindows((ws) => {
        const next = ws.filter((w) => w.app !== app);
        setActiveWinId((cur) => {
          if (cur !== null && next.some((w) => w.id === cur)) return cur;
          const top = [...next].filter((w) => !w.minimized).sort((a, b) => b.z - a.z)[0];
          return top?.id ?? null;
        });
        return next;
      });
    },
    [openApp, notify],
  );

  // ---- keyboard shortcuts ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+Cmd+F toggles full screen, like a real Mac.
      if (e.ctrlKey && (e.metaKey || e.altKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleFullscreen]);

  useEffect(() => {
    if (phase !== "desktop") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.key === "Escape") {
        // Cmd+Option+Esc: Force Quit Applications, like a real Mac.
        e.preventDefault();
        setOpenMenu(null);
        setForceQuitOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.code === "Space") {
        e.preventDefault();
        setOverlay((o) => (o === "spotlight" ? null : "spotlight"));
      } else if (e.key === "Escape") {
        setOverlay(null);
        setOpenMenu(null);
        setDesktopMenu(null);
        setForceQuitOpen(false);
      } else if ((e.metaKey || e.ctrlKey) && activeWinId !== null && !forceQuitOpen) {
        const k = e.key.toLowerCase();
        if (k === "q" || k === "w") {
          e.preventDefault();
          closeWin(activeWinId);
        } else if (k === "m") {
          e.preventDefault();
          minimizeWin(activeWinId);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, activeWinId, closeWin, minimizeWin, forceQuitOpen]);

  const powerAction = (action: "sleep" | "restart" | "shutdown" | "lock" | "logout") => {
    setOpenMenu(null);
    setOverlay(null);
    setForceQuitOpen(false);
    if (action === "sleep") {
      setLoginReason("sleep");
      setPhase("sleep");
    } else if (action === "restart") {
      setWindows([]);
      setLoginReason("boot");
      setPhase("boot");
    } else if (action === "shutdown") {
      setWindows([]);
      setLoginReason("boot");
      setPhase("off");
    } else if (action === "lock") {
      setLoginReason("lock");
      setPhase("login");
    } else {
      setWindows([]);
      setLoginReason("logout");
      setPhase("login");
    }
  };

  // Screen saver: idle timer + Settings preview.
  const screenSaverAfter = settings["screenSaverAfter"] ?? "never";
  useEffect(() => {
    if (phase !== "desktop" || screenSaverAfter === "never" || screenSaverOn)
      return;
    const minutes = Number(screenSaverAfter);
    if (!minutes) return;
    let timer = setTimeout(() => setScreenSaverOn(true), minutes * 60000);
    let lastReset = Date.now();
    const reset = () => {
      if (Date.now() - lastReset < 5000) return;
      lastReset = Date.now();
      clearTimeout(timer);
      timer = setTimeout(() => setScreenSaverOn(true), minutes * 60000);
    };
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    window.addEventListener("pointermove", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
      window.removeEventListener("pointermove", reset);
    };
  }, [phase, screenSaverAfter, screenSaverOn]);
  const saverPreviewRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const v = settings["screenSaverPreview"];
    if (v && saverPreviewRef.current !== undefined && v !== saverPreviewRef.current) {
      setScreenSaverOn(true);
    }
    saverPreviewRef.current = v;
  }, [settings]);

  const login = () => {
    setPhase("desktop");
    if (windows.length === 0) {
      setTimeout(() => notify("Welcome back", `Good to see you, ${userName}.`), 600);
    }
  };

  const themeVars = {
    "--accent": accent,
    "--win-bg": dark ? "#232326" : "#f6f6f8",
    "--win-text": dark ? "#f2f2f7" : "#1c1c1e",
    "--win-dim": dark ? "#9a9aa2" : "#6e6e73",
    "--win-border": dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)",
    "--sidebar-bg": dark ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.035)",
  } as CSSProperties;

  if (stateQuery.isPending && phase === "boot") {
    // Boot screen covers loading anyway.
  }

  return (
    <div
      className="fixed inset-0 bg-black"
      style={{
        width: "100dvw",
        height: "100dvh",
        padding: isFullscreen ? 0 : 12,
        transition: "padding 0.25s ease",
      }}
    >
    <div
      ref={desktopRef}
      data-testid="mac-desktop"
      data-fullscreen={isFullscreen ? "true" : "false"}
      className={`relative h-full w-full overflow-hidden ${dark ? "dark" : ""} ${
        settings["reduceMotion"] === "on" ? "reduce-motion" : ""
      } ${settings["reduceTransparency"] === "on" ? "reduce-transparency" : ""}`}
      style={{
        ...themeVars,
        background: wallpaper,
        backgroundSize: "cover",
        borderRadius: isFullscreen ? 0 : 18,
        boxShadow: isFullscreen
          ? "none"
          : "0 0 0 1px rgba(255,255,255,0.14), 0 18px 50px rgba(0,0,0,0.55)",
        transition: "border-radius 0.25s ease",
      }}
    >
      {phase === "boot" && <BootScreen />}
      {phase === "off" && (
        <button
          type="button"
          aria-label="Power on"
          onClick={() => setPhase("boot")}
          className="flex h-full w-full flex-col items-center justify-center gap-3 bg-black text-white/40 transition hover:text-white/80"
        >
          <Power size={44} />
          <span className="text-sm">Click to start up</span>
        </button>
      )}
      {phase === "sleep" && (
        <button
          type="button"
          aria-label="Wake up"
          onClick={() => setPhase("login")}
          className="h-full w-full bg-black"
        />
      )}
      {phase === "login" && (
        <LoginScreen
          userName={userName}
          now={now}
          onLogin={login}
          onPower={powerAction}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          hasPassword={state.hasPassword}
          requirePassword={
            state.hasPassword &&
            (loginReason === "boot" ||
              loginReason === "logout" ||
              (settings["requirePasswordOnWake"] ?? "on") === "on")
          }
          showName={(settings["lockShowName"] ?? "on") === "on"}
          clock24={(settings["clock24"] ?? "off") === "on"}
        />
      )}

      {phase === "desktop" && (
        <>
          {/* Desktop icons */}
          <div
            className="absolute inset-0"
            onClick={() => {
              setOpenMenu(null);
              setDesktopMenu(null);
              setSelectedDesktop(null);
              if (overlay === "control" || overlay === "notifications") setOverlay(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setDesktopMenu({ x: e.clientX, y: e.clientY });
            }}
          >
            <div className="absolute right-3 top-12 flex w-24 flex-col items-center gap-1">
              <DesktopIcon
                label="Mac-and-chOS HD"
                selected={selectedDesktop === "hd"}
                onSelect={() => setSelectedDesktop("hd")}
                onOpen={() => openApp("finder", { path: HOME })}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-gradient-to-b from-[#e8e8ec] to-[#b9b9c2] text-2xl shadow">
                  💽
                </span>
              </DesktopIcon>
              {childrenOf(state.files, `${HOME}/Desktop`).map((f) => (
                <DesktopIcon
                  key={f.path}
                  label={f.name}
                  selected={selectedDesktop === f.path}
                  onSelect={() => setSelectedDesktop(f.path)}
                  onOpen={() => openFile(f.path)}
                >
                  <FileGlyph file={f} size={48} />
                </DesktopIcon>
              ))}
            </div>
          </div>

          {/* Windows */}
          {windows.map((w) => (
            <MacWindow
              key={w.id}
              win={w}
              active={w.id === activeWinId}
              onFocus={() => focusWin(w.id)}
              onClose={() => closeWin(w.id)}
              onMinimize={() => minimizeWin(w.id)}
              onZoom={() => zoomWin(w.id)}
              onMove={(x, y) =>
                setWindows((ws) => ws.map((v) => (v.id === w.id ? { ...v, x, y } : v)))
              }
              onResize={(nw, nh) =>
                setWindows((ws) => ws.map((v) => (v.id === w.id ? { ...v, w: nw, h: nh } : v)))
              }
            >
              <AppContent os={liveOs} win={w} close={() => closeWin(w.id)} />
            </MacWindow>
          ))}

          {/* Menu bar */}
          <MenuBar
            dark={dark}
            activeApp={activeApp}
            now={now}
            battery={battery}
            wifiOn={(settings["wifi"] ?? "on") === "on"}
            clock24={(settings["clock24"] ?? "off") === "on"}
            showWifi={(settings["ccShowWifi"] ?? "on") === "on"}
            showBattery={(settings["ccShowBattery"] ?? "on") === "on"}
            showSpotlight={(settings["ccShowSpotlight"] ?? "on") === "on"}
            openMenu={openMenu}
            setOpenMenu={setOpenMenu}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
            onSpotlight={() => setOverlay(overlay === "spotlight" ? null : "spotlight")}
            onControl={() => setOverlay(overlay === "control" ? null : "control")}
            onNotifications={() => setOverlay(overlay === "notifications" ? null : "notifications")}
            menuItems={(name) =>
              buildMenuItems(name, {
                os: liveOs,
                activeApp,
                activeWinId,
                closeWin,
                minimizeWin,
                zoomWin,
                openApp,
                powerAction,
                setOverlay,
                notify,
                isFullscreen,
                toggleFullscreen,
                openForceQuit: () => setForceQuitOpen(true),
              })
            }
          />

          {/* Dock */}
          {(() => {
            const pos = settings["dockPosition"] ?? "bottom";
            const vertical = pos === "left" || pos === "right";
            const autohide = settings["dockAutohide"] === "on";
            const wrapCls =
              pos === "left"
                ? "absolute inset-y-0 left-0 z-[120] flex items-center"
                : pos === "right"
                  ? "absolute inset-y-0 right-0 z-[120] flex items-center"
                  : "pointer-events-none absolute inset-x-0 bottom-0 z-[120] flex justify-center pb-safe";
            const hideCls = !autohide
              ? ""
              : pos === "left"
                ? "-translate-x-[calc(100%-12px)] hover:translate-x-0"
                : pos === "right"
                  ? "translate-x-[calc(100%-12px)] hover:translate-x-0"
                  : "translate-y-[calc(100%-14px)] hover:translate-y-0";
            return (
              <div className={wrapCls}>
                <div
                  className={`pointer-events-auto flex gap-1 rounded-[22px] transition-transform duration-300 ${
                    vertical
                      ? "mx-2 max-h-[92vh] flex-col items-center overflow-y-auto px-1.5 py-2"
                      : "mb-2 max-w-[96vw] items-end overflow-x-auto px-2 py-1.5"
                  } ${hideCls} ${dark ? "mac-glass" : "mac-glass-light"}`}
                  onMouseLeave={() => setDockHover(null)}
                >
                  {DOCK_APPS.map((app, i) => (
                    <DockIcon
                      key={app}
                      app={app}
                      baseSize={dockSize}
                      vertical={vertical}
                      scale={
                        magnify && dockHover !== null
                          ? 1 + 0.55 * Math.exp(-((dockHover - i) ** 2) / 2.2)
                          : 1
                      }
                      running={runningApps.has(app)}
                      onHover={() => setDockHover(i)}
                      onClick={() => openApp(app)}
                    />
                  ))}
                  <div
                    className={`self-stretch ${vertical ? "my-1 h-px" : "mx-1 w-px"} ${
                      dark ? "bg-white/25" : "bg-black/20"
                    }`}
                  />
                  <DockIcon
                    app="trash"
                    baseSize={dockSize}
                    vertical={vertical}
                    scale={
                      magnify && dockHover !== null
                        ? 1 + 0.55 * Math.exp(-((dockHover - DOCK_APPS.length) ** 2) / 2.2)
                        : 1
                    }
                    running={runningApps.has("trash")}
                    full={childrenOf(state.files, TRASH).length > 0}
                    onHover={() => setDockHover(DOCK_APPS.length)}
                    onClick={() => openApp("trash")}
                  />
                </div>
              </div>
            );
          })()}

          {/* Overlays */}
          {overlay === "spotlight" && (
            <Spotlight
              os={liveOs}
              onClose={() => setOverlay(null)}
              openApp={openApp}
              openFile={openFile}
            />
          )}
          {overlay === "launchpad" && (
            <Launchpad onClose={() => setOverlay(null)} openApp={openApp} />
          )}
          {overlay === "control" && (
            <ControlCenter
              os={liveOs}
              dark={dark}
              onClose={() => setOverlay(null)}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
            />
          )}
          {overlay === "notifications" && (
            <NotificationCenter
              now={now}
              log={notifLog}
              events={state.events}
              onClear={() => setNotifLog([])}
              onClose={() => setOverlay(null)}
            />
          )}
          {forceQuitOpen && (
            <ForceQuitDialog
              apps={forceQuitApps}
              activeApp={activeApp}
              onForceQuit={forceQuitApp}
              onClose={() => setForceQuitOpen(false)}
            />
          )}
          {screenSaverOn && (
            <ScreenSaver
              style={settings["screenSaverStyle"] ?? "golden-gate"}
              now={now}
              clock24={(settings["clock24"] ?? "off") === "on"}
              onDismiss={() => setScreenSaverOn(false)}
            />
          )}

          {desktopMenu && (
            <div
              className="mac-menu fixed z-[200] w-56 py-1 text-[13px]"
              style={{
                left: Math.min(desktopMenu.x, window.innerWidth - 240),
                top: Math.min(desktopMenu.y, window.innerHeight - 220),
              }}
            >
              <MenuItem
                label="New Folder"
                onClick={() => {
                  liveOs.createDir(uniquePath(state.files, `${HOME}/Desktop`, "untitled folder"));
                  setDesktopMenu(null);
                }}
              />
              <MenuItem
                label="New Text File"
                onClick={() => {
                  liveOs.writeFile(uniquePath(state.files, `${HOME}/Desktop`, "untitled.txt"), "");
                  setDesktopMenu(null);
                }}
              />
              <div className="my-1 h-px bg-black/10 dark:bg-white/15" />
              <MenuItem
                label={isFullscreen ? "Exit Full Screen" : "Enter Full Screen"}
                shortcut="⌃⌘F"
                onClick={() => {
                  toggleFullscreen();
                  setDesktopMenu(null);
                }}
              />
              <MenuItem
                label="Change Wallpaper…"
                onClick={() => {
                  openApp("settings", { pane: "wallpaper" });
                  setDesktopMenu(null);
                }}
              />
              <MenuItem
                label="About Mac-and-chOS"
                onClick={() => {
                  openApp("settings", { pane: "general" });
                  setDesktopMenu(null);
                }}
              />
            </div>
          )}

          {/* Toasts */}
          <div className="pointer-events-none absolute right-3 top-10 z-[210] flex w-80 max-w-[86vw] flex-col gap-2">
            {toasts.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}
                className="mac-toast mac-menu pointer-events-auto px-3.5 py-2.5 text-left"
              >
                <span className="block text-[13px] font-semibold">{t.title}</span>
                <span className="block text-[12.5px] opacity-80">{t.body}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {/* Night Shift warm tint */}
      {phase === "desktop" && settings["nightShift"] === "on" && (
        <div className="pointer-events-none absolute inset-0 z-[390] bg-[#ff9a3c] opacity-[0.13] mix-blend-multiply" />
      )}
      {/* Brightness dimmer */}
      {phase === "desktop" && brightness < 100 && (
        <div
          className="pointer-events-none absolute inset-0 z-[400] bg-black"
          style={{ opacity: ((100 - brightness) / 100) * 0.75 }}
        />
      )}
    </div>
    </div>
  );
}

function windowTitle(app: AppId, path?: string): string {
  if (app === "finder") return path ? (path === "/" ? "Mac-and-chOS HD" : nameOf(path)) : "Finder";
  if (app === "trash") return "Trash";
  if (app === "textedit") return path ? nameOf(path) : "Untitled";
  if (app === "terminal") return "brian — zsh";
  return appMeta(app).name;
}

// ---------------- Boot & login ----------------

function BootScreen() {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-black text-white">
      <AppleLogo size={92} />
      <div className="mt-14 h-[5px] w-52 overflow-hidden rounded-full bg-white/25">
        <div
          className="h-full rounded-full bg-white"
          style={{ animation: "mac-boot-bar 0.65s ease-out forwards" }}
        />
      </div>
      <p className="mt-6 text-sm font-medium text-white/70">Mac-and-chOS</p>
    </div>
  );
}

function LoginScreen({
  userName,
  now,
  onLogin,
  onPower,
  isFullscreen,
  onToggleFullscreen,
  hasPassword,
  requirePassword,
  showName,
  clock24,
}: {
  userName: string;
  now: Date;
  onLogin: () => void;
  onPower: (a: "sleep" | "restart" | "shutdown") => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  hasPassword: boolean;
  requirePassword: boolean;
  showName: boolean;
  clock24: boolean;
}) {
  const [password, setPassword] = useState("");
  const [shake, setShake] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const fail = (message: string) => {
    setError(message);
    setPassword("");
    setShake(true);
    setTimeout(() => setShake(false), 450);
    inputRef.current?.focus();
  };

  const submit = async () => {
    if (checking) return;
    if (!requirePassword) {
      // No password set (or not required after lock): click-to-enter.
      if (!hasPassword && !password && !shake) {
        setShake(true);
        setTimeout(() => setShake(false), 450);
        return;
      }
      onLogin();
      return;
    }
    if (!password) {
      fail("Enter your password.");
      return;
    }
    setChecking(true);
    try {
      const res = await api.verifyPassword({ password });
      if (res.ok) {
        setError("");
        onLogin();
      } else {
        fail("Incorrect password. Try again.");
      }
    } catch {
      fail("Couldn't check the password. Try again.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="absolute inset-0 flex flex-col items-center text-white">
      <div className="absolute inset-0 bg-black/25 backdrop-blur-[2px]" />
      <button
        type="button"
        aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
        title={isFullscreen ? "Exit Full Screen (⌃⌘F)" : "Enter Full Screen (⌃⌘F)"}
        onClick={onToggleFullscreen}
        className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/20 backdrop-blur-md transition hover:bg-white/35"
      >
        {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
      </button>
      <div className="relative mt-[9vh] text-center drop-shadow-lg">
        <p className="text-lg font-medium">
          {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        </p>
        <p className="text-7xl font-bold tracking-tight">
          {now
            .toLocaleTimeString("en-US", {
              hour: "numeric",
              minute: "2-digit",
              hour12: !clock24,
            })
            .replace(/\s?[AP]M/i, "")}
        </p>
      </div>
      <div className="relative mt-auto flex flex-col items-center pb-[10vh]">
        <button
          type="button"
          aria-label={`Log in as ${userName}`}
          onClick={() => {
            if (requirePassword) inputRef.current?.focus();
            else onLogin();
          }}
          className="flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-[#5a7d6a] to-[#22392f] text-4xl font-semibold shadow-2xl ring-2 ring-white/40 transition hover:scale-105"
        >
          {userName[0]?.toUpperCase() ?? "B"}
        </button>
        {showName && (
          <p className="mb-3 mt-3 text-xl font-semibold drop-shadow">{userName}</p>
        )}
        <form
          className={`flex items-center gap-2 ${shake ? "mac-shake" : ""} ${showName ? "" : "mt-3"}`}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <input
            name="password"
            ref={inputRef}
            aria-label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError("");
            }}
            placeholder="Enter Password"
            autoFocus
            className="h-9 w-52 rounded-full bg-white/25 px-4 text-center text-white placeholder-white/70 outline-none backdrop-blur-md focus:bg-white/35"
          />
          <button
            type="submit"
            aria-label="Log in"
            disabled={checking}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/25 text-lg backdrop-blur-md transition hover:bg-white/40 disabled:opacity-50"
          >
            {checking ? "…" : "→"}
          </button>
        </form>
        {error ? (
          <p role="alert" className="mt-2.5 px-8 text-center text-[12.5px] font-medium text-white drop-shadow">
            {error}
          </p>
        ) : (
          <p className="mt-2.5 px-8 text-center text-[12px] text-white/75 drop-shadow">
            {requirePassword
              ? "Enter your password to log in."
              : hasPassword
                ? "Click your picture to unlock."
                : "No password set — click your picture, or type anything and press Enter."}
          </p>
        )}
        <p className="mt-1.5 max-w-md px-8 text-center text-[11.5px] leading-snug text-white/55 drop-shadow">
          Mac-and-chOS — a macOS-style desktop that runs in your
          browser, not a real Mac, so native Mac apps can't run here.
          Everything you make is saved.
        </p>
        <div className="mt-10 flex gap-10 text-[12px]">
          {(
            [
              ["sleep", "Sleep"],
              ["restart", "Restart"],
              ["shutdown", "Shut Down"],
            ] as const
          ).map(([action, label]) => (
            <button
              key={action}
              type="button"
              onClick={() => onPower(action)}
              className="flex flex-col items-center gap-1.5 text-white/85 transition hover:text-white"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 backdrop-blur-md">
                {action === "sleep" ? <Moon size={16} /> : <Power size={16} />}
              </span>
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- Desktop icon ----------------

function DesktopIcon({
  label,
  selected,
  onSelect,
  onOpen,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={onOpen}
      className="flex w-24 flex-col items-center gap-1 rounded-lg p-1.5"
    >
      <span className={selected ? "rounded-lg ring-2 ring-white/70" : ""}>{children}</span>
      <span
        className={`max-w-full break-words rounded px-1 text-center text-[12px] font-medium leading-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] ${
          selected ? "bg-[var(--accent)]" : ""
        }`}
      >
        {label}
      </span>
    </button>
  );
}

// ---------------- Window frame ----------------

function MacWindow({
  win,
  active,
  onFocus,
  onClose,
  onMinimize,
  onZoom,
  onMove,
  onResize,
  children,
}: {
  win: WinState;
  active: boolean;
  onFocus: () => void;
  onClose: () => void;
  onMinimize: () => void;
  onZoom: () => void;
  onMove: (x: number, y: number) => void;
  onResize: (w: number, h: number) => void;
  children: ReactNode;
}) {
  const startDrag = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    if (win.maximized) return;
    onFocus();
    const startX = e.clientX - win.x;
    const startY = e.clientY - win.y;
    const move = (ev: PointerEvent) => {
      onMove(
        Math.min(Math.max(ev.clientX - startX, -win.w + 120), window.innerWidth - 80),
        Math.min(Math.max(ev.clientY - startY, 30), window.innerHeight - 60),
      );
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const startResize = (e: ReactPointerEvent) => {
    e.stopPropagation();
    onFocus();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = win.w;
    const startH = win.h;
    const move = (ev: PointerEvent) => {
      onResize(
        Math.max(300, Math.min(startW + ev.clientX - startX, window.innerWidth - win.x - 4)),
        Math.max(220, Math.min(startH + ev.clientY - startY, window.innerHeight - win.y - 4)),
      );
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const traffic = (
    label: string,
    color: string,
    glyph: ReactNode,
    fn: () => void,
  ) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        fn();
      }}
      className="group/dot flex h-5 w-5 items-center justify-center"
    >
      <span
        className="flex h-3 w-3 items-center justify-center rounded-full text-[8px] font-bold text-black/60 shadow-inner"
        style={{ background: active ? color : "#9a9aa2" }}
      >
        <span className="opacity-0 group-hover/dot:opacity-100">{glyph}</span>
      </span>
    </button>
  );

  return (
    <section
      aria-label={win.title}
      className={`mac-window absolute flex flex-col overflow-hidden rounded-[11px] bg-[var(--win-bg)] shadow-[0_24px_70px_rgba(0,0,0,0.5),inset_0_0_0_0.5px_rgba(255,255,255,0.16)] ${
        win.minimized ? "minimized" : ""
      } ${active ? "" : "saturate-[0.85]"}`}
      style={{ left: win.x, top: win.y, width: win.w, height: win.h, zIndex: win.z }}
      onPointerDown={onFocus}
    >
      <header
        className="flex h-[38px] shrink-0 touch-none items-center gap-1 bg-[var(--sidebar-bg)] px-2.5"
        onPointerDown={startDrag}
        onDoubleClick={onZoom}
      >
        <div className="flex items-center">
          {traffic("Close window", "#ff5f57", <X size={8} strokeWidth={3.5} />, onClose)}
          {traffic("Minimize window", "#febc2e", <Minus size={8} strokeWidth={3.5} />, onMinimize)}
          {traffic("Zoom window", "#28c840", <Plus size={8} strokeWidth={3.5} />, onZoom)}
        </div>
        <span
          className={`pointer-events-none flex-1 truncate text-center text-[13px] font-semibold ${
            active ? "text-[var(--win-text)]" : "text-[var(--win-dim)]"
          }`}
        >
          {win.title}
        </span>
        <span className="w-[60px]" />
      </header>
      <div className="min-h-0 flex-1">{children}</div>
      {!win.maximized && (
        <div
          role="button"
          aria-label="Resize window"
          className="absolute bottom-0 right-0 h-5 w-5 cursor-nwse-resize touch-none"
          onPointerDown={startResize}
        />
      )}
    </section>
  );
}

function AppContent({ os, win, close }: { os: OS; win: WinState; close: () => void }) {
  const props = { os, win, close };
  switch (win.app) {
    case "finder":
    case "trash":
      return <FinderApp {...props} />;
    case "safari":
      return <SafariApp {...props} />;
    case "notes":
      return <NotesApp {...props} />;
    case "calendar":
      return <CalendarApp {...props} />;
    case "photos":
      return <PhotosApp {...props} />;
    case "spotify":
      return <SpotifyApp {...props} />;
    case "terminal":
      return <TerminalApp {...props} />;
    case "textedit":
      return <TextEditApp {...props} />;
    case "calculator":
      return <CalculatorApp />;
    case "clock":
      return <ClockApp />;
    case "settings":
      return <SettingsApp {...props} />;
    default:
      return null;
  }
}

// ---------------- Menu bar ----------------

interface MenuEntry {
  label: string;
  shortcut?: string;
  danger?: boolean;
  separator?: boolean;
  action?: () => void;
}

function buildMenuItems(
  name: string,
  ctx: {
    os: OS;
    activeApp: AppId;
    activeWinId: number | null;
    closeWin: (id: number) => void;
    minimizeWin: (id: number) => void;
    zoomWin: (id: number) => void;
    openApp: (app: AppId, opts?: { path?: string; pane?: string; forceNew?: boolean }) => void;
    powerAction: (a: "sleep" | "restart" | "shutdown" | "lock" | "logout") => void;
    setOverlay: (o: "spotlight" | "launchpad" | "control" | "notifications" | null) => void;
    notify: (t: string, b: string) => void;
    isFullscreen: boolean;
    toggleFullscreen: () => void;
    openForceQuit: () => void;
  },
): MenuEntry[] {
  const appName = appMeta(ctx.activeApp).name;
  const exec = (cmd: string) => () => {
    document.execCommand(cmd);
  };
  switch (name) {
    case "apple":
      return [
        { label: "About Mac-and-chOS", action: () => ctx.openApp("settings", { pane: "general" }) },
        { separator: true, label: "" },
        { label: "System Settings…", action: () => ctx.openApp("settings") },
        { label: "App Store…", action: () => ctx.openApp("launchpad") },
        { separator: true, label: "" },
        { label: "Force Quit…", shortcut: "⌥⌘⎋", action: () => ctx.openForceQuit() },
        { separator: true, label: "" },
        { label: "Sleep", action: () => ctx.powerAction("sleep") },
        { label: "Restart…", action: () => ctx.powerAction("restart") },
        { label: "Shut Down…", action: () => ctx.powerAction("shutdown") },
        { separator: true, label: "" },
        { label: "Lock Screen", shortcut: "⌃⌘Q", action: () => ctx.powerAction("lock") },
        { label: `Log Out ${ctx.os.userName}…`, shortcut: "⇧⌘Q", action: () => ctx.powerAction("logout") },
      ];
    case "app":
      return [
        { label: `About ${appName}`, action: () => ctx.notify(appName, "Part of Mac-and-chOS's built-in apps.") },
        { separator: true, label: "" },
        { label: "Settings…", shortcut: "⌘,", action: () => ctx.openApp("settings") },
        { separator: true, label: "" },
        { label: `Hide ${appName}`, shortcut: "⌘H", action: () => ctx.activeWinId !== null && ctx.minimizeWin(ctx.activeWinId) },
        { label: `Quit ${appName}`, shortcut: "⌘Q", action: () => ctx.activeWinId !== null && ctx.closeWin(ctx.activeWinId) },
      ];
    case "File":
      return [
        { label: "New Window", shortcut: "⌘N", action: () => ctx.openApp(ctx.activeApp, { forceNew: true }) },
        { label: "New Finder Window", action: () => ctx.openApp("finder", { path: HOME, forceNew: true }) },
        { label: "New Folder on Desktop", action: () => ctx.os.createDir(uniquePath(ctx.os.files, `${HOME}/Desktop`, "untitled folder")) },
        { separator: true, label: "" },
        { label: "Open Spotlight", shortcut: "⌘Space", action: () => ctx.setOverlay("spotlight") },
        { separator: true, label: "" },
        { label: "Close Window", shortcut: "⌘W", action: () => ctx.activeWinId !== null && ctx.closeWin(ctx.activeWinId) },
      ];
    case "Edit":
      return [
        { label: "Undo", shortcut: "⌘Z", action: exec("undo") },
        { label: "Redo", shortcut: "⇧⌘Z", action: exec("redo") },
        { separator: true, label: "" },
        { label: "Cut", shortcut: "⌘X", action: exec("cut") },
        { label: "Copy", shortcut: "⌘C", action: exec("copy") },
        { label: "Paste", shortcut: "⌘V", action: exec("paste") },
        { label: "Select All", shortcut: "⌘A", action: exec("selectAll") },
      ];
    case "View":
      return [
        { label: "Launchpad", action: () => ctx.setOverlay("launchpad") },
        { label: "Spotlight Search", shortcut: "⌘Space", action: () => ctx.setOverlay("spotlight") },
        { label: "Control Center", action: () => ctx.setOverlay("control") },
        { label: "Notification Center", action: () => ctx.setOverlay("notifications") },
        { separator: true, label: "" },
        {
          label: ctx.isFullscreen ? "Exit Full Screen" : "Enter Full Screen",
          shortcut: "⌃⌘F",
          action: () => ctx.toggleFullscreen(),
        },
      ];
    case "Window":
      return [
        { label: "Minimize", shortcut: "⌘M", action: () => ctx.activeWinId !== null && ctx.minimizeWin(ctx.activeWinId) },
        { label: "Zoom", action: () => ctx.activeWinId !== null && ctx.zoomWin(ctx.activeWinId) },
        { separator: true, label: "" },
        { label: "Close Window", shortcut: "⌘W", action: () => ctx.activeWinId !== null && ctx.closeWin(ctx.activeWinId) },
      ];
    case "Help":
      return [
        { label: "Welcome to Mac-and-chOS", action: () => ctx.os.openFile(`${HOME}/Desktop/Welcome.txt`) },
        { label: "Keyboard Shortcuts", action: () => ctx.os.openFile(`${HOME}/Documents/Keyboard Shortcuts.txt`) },
        { separator: true, label: "" },
        { label: "About Mac-and-chOS", action: () => ctx.openApp("settings", { pane: "general" }) },
      ];
    default:
      return [];
  }
}

function MenuBar({
  dark,
  activeApp,
  now,
  battery,
  wifiOn,
  clock24,
  showWifi,
  showBattery,
  showSpotlight,
  openMenu,
  setOpenMenu,
  isFullscreen,
  onToggleFullscreen,
  onSpotlight,
  onControl,
  onNotifications,
  menuItems,
}: {
  dark: boolean;
  activeApp: AppId;
  now: Date;
  battery: { level: number; charging: boolean } | null;
  wifiOn: boolean;
  clock24: boolean;
  showWifi: boolean;
  showBattery: boolean;
  showSpotlight: boolean;
  openMenu: string | null;
  setOpenMenu: (m: string | null) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onSpotlight: () => void;
  onControl: () => void;
  onNotifications: () => void;
  menuItems: (name: string) => MenuEntry[];
}) {
  const text = dark ? "text-white" : "text-black/85";
  const barBtn = (name: string, label: ReactNode, bold = false) => (
    <div key={name} className="relative">
      <button
        type="button"
        aria-label={name === "apple" ? "Apple menu" : `${name} menu`}
        onClick={(e) => {
          e.stopPropagation();
          setOpenMenu(openMenu === name ? null : name);
        }}
        onMouseEnter={() => {
          if (openMenu && openMenu !== name) setOpenMenu(name);
        }}
        className={`flex h-7 items-center rounded px-2.5 text-[13.5px] ${bold ? "font-bold" : ""} ${
          openMenu === name ? "bg-white/25" : "hover:bg-white/15"
        }`}
      >
        {label}
      </button>
      {openMenu === name && (
        <div className="mac-menu absolute left-0 top-[30px] z-[220] w-60 py-1 text-[13px]">
          {menuItems(name).map((item, i) =>
            item.separator ? (
              <div key={i} className="my-1 h-px bg-black/10 dark:bg-white/15" />
            ) : (
              <MenuItem
                key={i}
                label={item.label}
                shortcut={item.shortcut}
                danger={item.danger}
                onClick={() => {
                  item.action?.();
                  setOpenMenu(null);
                }}
              />
            ),
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`absolute inset-x-0 top-0 z-[150] flex h-[30px] items-center gap-0.5 px-2 pt-safe ${text} ${
        dark ? "bg-black/30" : "bg-white/35"
      } backdrop-blur-2xl backdrop-saturate-150`}
      style={{ height: "calc(30px + env(safe-area-inset-top, 0px))" }}
    >
      {barBtn("apple", <AppleLogo size={17} />)}
      {barBtn("app", appMeta(activeApp).name, true)}
      <div className="hidden sm:contents">
        {MENU_NAMES.map((m) => barBtn(m, m))}
      </div>
      <span className="flex-1" />
      {battery && (
        <span className="hidden items-center gap-1 px-1.5 text-[12.5px] md:flex" title="Battery">
          {showBattery && `${battery.level}%`}
          {battery.charging ? <BatteryCharging size={19} /> : <BatteryFull size={19} />}
        </span>
      )}
      {showWifi && (
        <span className="flex items-center px-1.5" title={wifiOn ? "Wi-Fi on" : "Wi-Fi off"}>
          {wifiOn ? <Wifi size={16} /> : <WifiOff size={16} />}
        </span>
      )}
      <button
        type="button"
        aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
        title={isFullscreen ? "Exit Full Screen (⌃⌘F)" : "Enter Full Screen (⌃⌘F)"}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFullscreen();
        }}
        className="flex h-7 items-center rounded px-2 hover:bg-white/15"
      >
        {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
      </button>
      <button
        type="button"
        aria-label="Control Center"
        onClick={(e) => {
          e.stopPropagation();
          onControl();
        }}
        className="flex h-7 items-center rounded px-2 hover:bg-white/15"
      >
        <SlidersHorizontal size={15} />
      </button>
      {showSpotlight && (
        <button
          type="button"
          aria-label="Spotlight search"
          onClick={(e) => {
            e.stopPropagation();
            onSpotlight();
          }}
          className="flex h-7 items-center rounded px-2 hover:bg-white/15"
        >
          <Search size={15} />
        </button>
      )}
      <button
        type="button"
        aria-label="Date, time, and notifications"
        onClick={(e) => {
          e.stopPropagation();
          onNotifications();
        }}
        className="flex h-7 items-center whitespace-nowrap rounded px-2 text-[13px] hover:bg-white/15"
      >
        <span className="mr-1.5 hidden md:inline">
          {now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
        </span>
        <span>
          {now.toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit",
            hour12: !clock24,
          })}
        </span>
      </button>
    </div>
  );
}

// ---------------- Dock ----------------

function DockIcon({
  app,
  baseSize,
  scale,
  running,
  full,
  vertical,
  onHover,
  onClick,
}: {
  app: AppId;
  baseSize: number;
  scale: number;
  running: boolean;
  full?: boolean;
  vertical?: boolean;
  onHover: () => void;
  onClick: () => void;
}) {
  const [tip, setTip] = useState(false);
  const size = Math.round(baseSize * scale);
  return (
    <div className={`relative flex items-center ${vertical ? "flex-row" : "flex-col"}`}>
      {tip && (
        <span
          className={`mac-menu pointer-events-none absolute z-10 whitespace-nowrap px-2.5 py-1 text-[12.5px] font-medium ${
            vertical ? "left-full ml-3" : "-top-9"
          }`}
        >
          {appMeta(app).name}
          {app === "trash" && full ? " (full)" : ""}
        </span>
      )}
      <button
        type="button"
        aria-label={appMeta(app).name}
        onClick={onClick}
        onMouseEnter={() => {
          onHover();
          setTip(true);
        }}
        onMouseLeave={() => setTip(false)}
        className="transition-[width,height] duration-100 ease-out active:brightness-75"
        style={{ width: size, height: size }}
      >
        <AppIcon app={app} size={size} />
      </button>
      <span
        aria-hidden
        className={`${vertical ? "ml-0.5" : "mt-0.5"} h-1 w-1 rounded-full ${running ? "bg-white/90 shadow" : "bg-transparent"}`}
      />
    </div>
  );
}

// ---------------- Spotlight ----------------

function Spotlight({
  os,
  onClose,
  openApp,
  openFile,
}: {
  os: OS;
  onClose: () => void;
  openApp: (app: AppId, opts?: { path?: string }) => void;
  openFile: (path: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const q = query.trim().toLowerCase();
  const appResults = APPS.filter(
    (a) => a.id !== "launchpad" && (!q || a.name.toLowerCase().includes(q)),
  ).slice(0, q ? 5 : 8);
  const fileResults = q
    ? os.files
        .filter(
          (f) =>
            f.name.toLowerCase().includes(q) &&
            !f.path.includes("/.Trash") &&
            f.path !== "/" &&
            f.path !== "/Users",
        )
        .slice(0, 7)
    : [];
  const total = appResults.length + fileResults.length;

  const pick = (i: number) => {
    const app = appResults[i];
    if (app) {
      openApp(app.id);
      onClose();
      return;
    }
    const file = fileResults[i - appResults.length];
    if (file) {
      openFile(file.path);
      onClose();
    }
  };

  let row = -1;
  const rowClass = (i: number) =>
    `flex w-full items-center gap-3 px-4 py-2 text-left ${
      i === index ? "bg-[var(--accent)] text-white" : ""
    }`;

  return (
    <div className="absolute inset-0 z-[180]" onClick={onClose}>
      <div
        className="mac-menu mx-auto mt-[16vh] w-[min(620px,92vw)] overflow-hidden !rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3">
          <Search size={24} className="shrink-0 opacity-50" />
          <input
            aria-label="Spotlight search"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(total - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && total > 0) {
                pick(index);
              }
            }}
            placeholder="Spotlight Search"
            className="w-full bg-transparent text-[22px] font-light outline-none placeholder:opacity-40"
          />
        </div>
        {(q || appResults.length > 0) && (
          <div className="max-h-[46vh] overflow-y-auto border-t border-black/10 py-1.5 dark:border-white/10">
            {total === 0 && <p className="px-4 py-3 opacity-60">No Results</p>}
            {appResults.map((a) => {
              row++;
              const i = row;
              return (
                <button key={a.id} type="button" onClick={() => pick(i)} onMouseEnter={() => setIndex(i)} className={rowClass(i)}>
                  <AppIcon app={a.id} size={30} />
                  <span className="flex-1">{a.name}</span>
                  <span className="text-[11px] opacity-60">Application</span>
                </button>
              );
            })}
            {fileResults.map((f: VFile) => {
              row++;
              const i = row;
              return (
                <button key={f.path} type="button" onClick={() => pick(i)} onMouseEnter={() => setIndex(i)} className={rowClass(i)}>
                  <FileGlyph file={f} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{f.name}</span>
                    <span className="block truncate text-[11px] opacity-60">{f.path}</span>
                  </span>
                  <span className="text-[11px] opacity-60">{f.kind === "dir" ? "Folder" : "File"}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Launchpad ----------------

function Launchpad({
  onClose,
  openApp,
}: {
  onClose: () => void;
  openApp: (app: AppId) => void;
}) {
  const [query, setQuery] = useState("");
  const apps = APPS.filter(
    (a) => a.id !== "launchpad" && a.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div
      className="mac-launchpad absolute inset-0 z-[170] overflow-y-auto bg-black/35 backdrop-blur-3xl"
      onClick={onClose}
    >
      <div className="mx-auto max-w-4xl px-6 pb-28 pt-16" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-10 flex w-64 items-center gap-2 rounded-lg bg-white/20 px-3 py-1.5 text-white">
          <Search size={15} className="opacity-70" />
          <input
            aria-label="Search applications"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="w-full bg-transparent text-center outline-none placeholder-white/70"
          />
        </div>
        <div className="grid grid-cols-4 gap-x-4 gap-y-9 sm:grid-cols-5 md:grid-cols-6">
          {apps.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => {
                openApp(a.id);
                onClose();
              }}
              className="flex flex-col items-center gap-2 text-white transition hover:scale-105"
            >
              <AppIcon app={a.id} size={72} />
              <span className="text-[13px] drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]">{a.name}</span>
            </button>
          ))}
        </div>
        {apps.length === 0 && <p className="text-center text-white/80">No applications found</p>}
      </div>
    </div>
  );
}

// ---------------- Control Center ----------------

function ControlCenter({
  os,
  dark,
  onClose,
  isFullscreen,
  onToggleFullscreen,
}: {
  os: OS;
  dark: boolean;
  onClose: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}) {
  const toggle = (key: string, dflt = "on") => {
    const on = (os.settings[key] ?? dflt) === "on";
    os.setSetting(key, on ? "off" : "on");
  };
  const tile = (key: string, label: string, icon: ReactNode, sub: string, dflt = "on") => {
    const on = (os.settings[key] ?? dflt) === "on";
    return (
      <button
        type="button"
        aria-label={`${label} ${on ? "on" : "off"}`}
        onClick={() => toggle(key, dflt)}
        className="flex items-center gap-2.5 rounded-2xl bg-black/5 p-3 text-left dark:bg-white/10"
      >
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${
            on ? "bg-[var(--accent)]" : "bg-[#8e8e93]"
          }`}
        >
          {icon}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-semibold">{label}</span>
          <span className="block truncate text-[11px] opacity-60">{on ? sub : "Off"}</span>
        </span>
      </button>
    );
  };

  return (
    <div
      className="mac-menu absolute right-2 top-[38px] z-[190] w-[min(330px,92vw)] !rounded-3xl p-3"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="grid grid-cols-2 gap-2.5">
        {tile("wifi", "Wi-Fi", <Wifi size={17} />, os.settings["wifiNetwork"] ?? "HomeNetwork")}
        {tile("bluetooth", "Bluetooth", <Bluetooth size={17} />, "On")}
        {tile("airdrop", "AirDrop", <span className="text-sm">◎</span>, "Contacts Only", "off")}
        {tile("focus", "Focus", <Moon size={17} />, "Do Not Disturb", "off")}
      </div>
      <button
        type="button"
        onClick={() => os.setSetting("appearance", dark ? "light" : "dark")}
        className="mt-2.5 flex w-full items-center gap-2.5 rounded-2xl bg-black/5 p-3 text-left dark:bg-white/10"
      >
        <span className={`flex h-9 w-9 items-center justify-center rounded-full text-white ${dark ? "bg-[#5e5ce6]" : "bg-[#8e8e93]"}`}>
          <Moon size={17} />
        </span>
        <span>
          <span className="block text-[13px] font-semibold">Dark Mode</span>
          <span className="block text-[11px] opacity-60">{dark ? "On" : "Off"}</span>
        </span>
      </button>
      <button
        type="button"
        aria-label="Full Screen"
        aria-pressed={isFullscreen}
        onClick={onToggleFullscreen}
        className="mt-2.5 flex w-full items-center gap-2.5 rounded-2xl bg-black/5 p-3 text-left dark:bg-white/10"
      >
        <span className={`flex h-9 w-9 items-center justify-center rounded-full text-white ${isFullscreen ? "bg-[var(--accent)]" : "bg-[#8e8e93]"}`}>
          {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
        </span>
        <span>
          <span className="block text-[13px] font-semibold">Full Screen</span>
          <span className="block text-[11px] opacity-60">{isFullscreen ? "On — tap to exit" : "Off — tap to enter"}</span>
        </span>
      </button>
      <div className="mt-2.5 rounded-2xl bg-black/5 p-3 dark:bg-white/10">
        <p className="mb-1.5 text-[13px] font-semibold">Display Brightness</p>
        <input
          aria-label="Display brightness"
          type="range"
          min={25}
          max={100}
          value={Number(os.settings["brightness"] ?? 100)}
          onChange={(e) => os.setSetting("brightness", e.target.value)}
          className="w-full accent-white"
        />
      </div>
      <div className="mt-2.5 rounded-2xl bg-black/5 p-3 dark:bg-white/10">
        <p className="mb-1.5 text-[13px] font-semibold">Sound</p>
        <input
          aria-label="Sound volume"
          type="range"
          min={0}
          max={100}
          value={Number(os.settings["volume"] ?? 70)}
          onChange={(e) => os.setSetting("volume", e.target.value)}
          className="w-full accent-white"
        />
      </div>
      <button type="button" onClick={onClose} className="mt-2 w-full py-1 text-center text-[12px] opacity-60 hover:opacity-100">
        Close
      </button>
    </div>
  );
}

// ---------------- Notification Center ----------------

function NotificationCenter({
  now,
  log,
  events,
  onClear,
  onClose,
}: {
  now: Date;
  log: Toast[];
  events: OS["events"];
  onClear: () => void;
  onClose: () => void;
}) {
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const upcoming = events.filter((e) => e.date >= todayStr).slice(0, 4);
  return (
    <div
      className="mac-menu absolute right-2 top-[38px] z-[190] max-h-[calc(100vh-120px)] w-[min(350px,92vw)] overflow-y-auto !rounded-3xl p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-[13px] font-medium opacity-70">
        {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
      </p>
      <p className="mb-4 text-5xl font-semibold tracking-tight">
        {now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M/i, "")}
      </p>

      <div className="mb-3 rounded-2xl bg-black/5 p-3 dark:bg-white/10">
        <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-[#ff453a]">Calendar</p>
        {upcoming.length === 0 ? (
          <p className="opacity-70">No upcoming events</p>
        ) : (
          upcoming.map((e) => (
            <div key={e.id} className="flex items-center gap-2 py-1">
              <span className="h-7 w-1 rounded bg-[#ff453a]" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{e.title}</span>
                <span className="block text-[11px] opacity-60">
                  {new Date(`${e.date}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
                  {e.time ? ` · ${e.time}` : ""}
                </span>
              </span>
            </div>
          ))
        )}
      </div>

      <div className="mb-1 flex items-center justify-between">
        <p className="text-[12px] font-semibold uppercase tracking-wide opacity-60">Notifications</p>
        {log.length > 0 && (
          <button type="button" onClick={onClear} className="text-[12px] opacity-60 hover:opacity-100">
            Clear All
          </button>
        )}
      </div>
      {log.length === 0 ? (
        <p className="py-2 opacity-60">No notifications</p>
      ) : (
        log.map((t) => (
          <div key={t.id} className="mb-2 rounded-2xl bg-black/5 p-3 dark:bg-white/10">
            <p className="flex justify-between text-[13px] font-semibold">
              {t.title}
              <span className="font-normal opacity-50">
                {t.at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
              </span>
            </p>
            <p className="text-[12.5px] opacity-80">{t.body}</p>
          </div>
        ))
      )}
      <button type="button" onClick={onClose} className="mt-1 w-full py-1 text-center text-[12px] opacity-60 hover:opacity-100">
        Close
      </button>
    </div>
  );
}

// ---------------- Force Quit Applications ----------------

function ForceQuitDialog({
  apps,
  activeApp,
  onForceQuit,
  onClose,
}: {
  apps: AppId[];
  activeApp: AppId;
  onForceQuit: (app: AppId) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<AppId>(
    apps.includes(activeApp) ? activeApp : (apps[0] ?? "finder"),
  );
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the selection valid as apps quit.
  useEffect(() => {
    if (!apps.includes(selected)) setSelected(apps[0] ?? "finder");
  }, [apps, selected]);

  useEffect(() => {
    listRef.current?.focus();
  }, []);

  const selectedIndex = Math.max(0, apps.indexOf(selected));
  const isFinder = selected === "finder";

  const act = () => onForceQuit(selected);

  return (
    <div
      className="absolute inset-0 z-[230] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Force Quit Applications"
        className="mac-menu w-[min(380px,94vw)] overflow-hidden !rounded-[12px] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative flex h-[38px] items-center bg-[var(--sidebar-bg)] px-3">
          <button
            type="button"
            aria-label="Close Force Quit window"
            onClick={onClose}
            className="group/dot flex h-5 w-5 items-center justify-center"
          >
            <span className="flex h-3 w-3 items-center justify-center rounded-full bg-[#ff5f57] text-black/60 shadow-inner">
              <X size={8} strokeWidth={3.5} className="opacity-0 group-hover/dot:opacity-100" />
            </span>
          </button>
          <span className="pointer-events-none absolute inset-x-0 text-center text-[13px] font-semibold text-[var(--win-text)]">
            Force Quit Applications
          </span>
        </div>
        <div className="px-5 pb-5 pt-3 text-[13px] text-[var(--win-text)]">
          <p className="mb-3 leading-relaxed">
            If an app doesn't respond, select it and click Force Quit.
          </p>
          <div
            ref={listRef}
            role="listbox"
            aria-label="Running applications"
            tabIndex={0}
            className="max-h-64 overflow-y-auto rounded-lg bg-black/5 p-1 outline-none focus:ring-2 focus:ring-[var(--accent)] dark:bg-white/5"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelected(apps[Math.min(apps.length - 1, selectedIndex + 1)] ?? selected);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelected(apps[Math.max(0, selectedIndex - 1)] ?? selected);
              } else if (e.key === "Enter") {
                e.preventDefault();
                act();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }
            }}
          >
            {apps.map((app) => (
              <button
                key={app}
                type="button"
                role="option"
                aria-selected={selected === app}
                aria-label={appMeta(app).name}
                onClick={() => setSelected(app)}
                onDoubleClick={() => {
                  setSelected(app);
                  onForceQuit(app);
                }}
                className={`flex w-full items-center gap-3 rounded-md px-2.5 py-1.5 text-left ${
                  selected === app
                    ? "bg-[var(--accent)] text-white"
                    : "hover:bg-black/5 dark:hover:bg-white/10"
                }`}
              >
                <AppIcon app={app} size={30} />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {appMeta(app).name}
                </span>
                {app === activeApp && app !== "finder" && (
                  <span className={`text-[11px] ${selected === app ? "text-white/80" : "text-[var(--win-dim)]"}`}>
                    Active
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md bg-black/10 px-4 py-1.5 font-medium dark:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={act}
              className="rounded-md bg-[var(--accent)] px-4 py-1.5 font-semibold text-white hover:brightness-110"
            >
              {isFinder ? "Relaunch" : "Force Quit"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------- Screen Saver ----------------

function ScreenSaver({
  style,
  now,
  clock24,
  onDismiss,
}: {
  style: string;
  now: Date;
  clock24: boolean;
  onDismiss: () => void;
}) {
  const time = now
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: !clock24 })
    .replace(/\s?[AP]M/i, "");
  const date = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  return (
    <button
      type="button"
      aria-label="Screen saver — click to wake"
      onClick={onDismiss}
      onKeyDown={onDismiss}
      className="absolute inset-0 z-[320] flex flex-col items-center justify-center text-white"
      style={
        style === "golden-gate"
          ? { background: wallpaperCss("golden-gate"), backgroundSize: "cover" }
          : style === "drift"
            ? undefined
            : { background: "#000" }
      }
    >
      {style === "drift" && <span className="mac-drift absolute inset-0" aria-hidden />}
      <span className="relative text-center drop-shadow-lg">
        <span className="block text-lg font-medium">{date}</span>
        <span className="block text-8xl font-bold tracking-tight">{time}</span>
        <span className="mt-4 block text-[13px] text-white/70">
          Click or press any key to wake
        </span>
      </span>
    </button>
  );
}

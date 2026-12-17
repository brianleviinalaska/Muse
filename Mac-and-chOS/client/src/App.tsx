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
import { fileToBase64 } from "./shims";
import {
Bluetooth,
Maximize, Minimize,
Minus,
MonitorUp,
Moon,
Plus,
Power,
Radio,
Search,
Sun,
Volume2,
VolumeX,
Wifi,
WifiOff,
X
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { actionFields } from "./shims";
import type { Actions } from "../../server/src/actions";
import {
AppIcon,
INSTALLED_APPS,
SiriOrb,
MirroredIcon,
MirroredContextMenu,
mirroredHostLabel,
makeMirroredApp,
isMacAndChOSApp,
parseAppsImport,
parseMirroredApps,
type MirroredApp,
AppleLogo,
DOCK_APPS,
FileGlyph,
HOME,
appMeta,
childrenOf,
fileAt,
nameOf,
uniquePath,
wallpaperCss,
WALLPAPERS,
ACCENTS,
CLOCK_KEY,
parseClockStore,
playChime,
writeClockStore,
type AccountInfo,
type AppId, type OS,
type VFile,
type WinState
} from "./os";
import { FinderApp, MenuItem, MirroredAppsControls, NotesApp, TerminalApp, TextEditApp } from "./apps1";
import { CalculatorApp, CalendarApp, ClockApp, PhotosApp } from "./apps2";
import { SafariApp } from "./safari";
import { LocalAppWindow } from "./localapp";
import { SpotifyApp, handleSpotifyOAuthCallback } from "./spotify";
import { MuseApp, RavenCall } from "./muse";
import {
BluetoothDevices,
connectedBluetoothName,
setBluetoothPower,
} from "./bluetooth";
import { WifiNetworks, currentWifiNetwork, setWifiPower } from "./wifi";
import {
getMirrorStream,
mirrorActive,
onMirrorChange,
startMirroring,
stopMirroring,
} from "./devices";
import { SettingsApp } from "./settings";
import { ContactsApp, MailApp, MessagesApp, RemindersApp } from "./apps3";
import {
AppStoreApp,
BooksApp,
MapsApp,
NewsApp,
PodcastsApp,
StocksApp,
TvApp,
WeatherApp,
} from "./apps4";
import {
ActivityMonitorApp,
ChessApp,
DiskUtilityApp,
FaceTimeApp,
FindMyApp,
FreeformApp,
PhotoBoothApp,
PreviewApp,
QuickTimeApp,
TimeMachineApp,
VoiceMemosApp,
} from "./apps5";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Phase = "boot" | "login" | "desktop" | "sleep" | "off";

interface Toast {
  id: number;
  title: string;
  body: string;
  at: Date;
}

const MENU_NAMES = ["File", "Edit", "View", "Window", "Help"] as const;

// Nobody is signed in by default — ever. Every open of Mac-and-chOS
// starts signed out at the login screen, including on a device that
// has never opened it: there is no automatic sign-in, no stored
// session token, and no server-side resume tied to the viewer's Muse
// identity (that feature signed Brian in as himself on fresh devices
// and was removed). A session token exists only in this page's memory
// after a password sign-in here. All that is remembered between opens
// is the last account's identity (id, email, name), so the login
// picker can preselect it — the password is still asked before the
// desktop, Mail, or Spotify opens. Logging out revokes the session.
const LEGACY_SESSION_KEY = "mac-and-chos.session.v1";
const REMEMBERED_ACCOUNT_KEY = "mac-and-chos.remembered-account.v1";

interface RememberedAccount {
  id: string;
  email: string;
  name: string;
}

// Purge any session token an older build stored in this browser, so
// it can never sign anyone in again.
function clearStoredSession() {
  try {
    localStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    /* storage unavailable */
  }
}

function loadRememberedAccount(): RememberedAccount | null {
  try {
    const raw = localStorage.getItem(REMEMBERED_ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      id?: unknown;
      email?: unknown;
      name?: unknown;
    };
    if (typeof parsed.id !== "string" || !parsed.id) return null;
    return {
      id: parsed.id,
      email: typeof parsed.email === "string" ? parsed.email : "",
      name: typeof parsed.name === "string" ? parsed.name : "",
    };
  } catch {
    return null;
  }
}

function storeRememberedAccount(account: RememberedAccount) {
  try {
    localStorage.setItem(REMEMBERED_ACCOUNT_KEY, JSON.stringify(account));
  } catch {
    /* storage unavailable */
  }
}

export function App() {
  const queryClient = useQueryClient();
  // Always starts signed out; only a password sign-in in this page
  // fills this in.
  const [session, setSession] = useState({ email: "", token: "" });
  const sessionEmail = session.email;
  const sessionToken = session.token;
  const [rememberedAccount, setRememberedAccount] =
    useState<RememberedAccount | null>(loadRememberedAccount);
  const stateQuery = useQuery({
    queryKey: ["state", sessionEmail],
    queryFn: () => api.getState({ token: sessionToken }),
  });
  const state: State = stateQuery.data ?? {
    files: [],
    settings: {},
    events: [],
    hasPassword: false,
    account: null,
    accounts: [],
  };
  const account = state.account;
  const accounts = state.accounts;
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
  // Identity comes from the signed-in account. Signed out (login
  // screen) there is no user — nobody is on Brian's account by default.
  const userName = account?.name ?? "";
  const home = account?.home ?? HOME;
  const trash = `${home}/.Trash`;
  const wallpaper =
    settings["wallpaper"] === "custom" && settings["wallpaperCustom"]
      ? `url(${settings["wallpaperCustom"]}) center/cover no-repeat`
      : wallpaperCss(settings["wallpaper"] ?? "golden-gate");
  const brightness = Number(settings["brightness"] ?? 100);
  const [viewport, setViewport] = useState(() =>
    typeof window === "undefined"
      ? { w: 1200, h: 800 }
      : { w: window.innerWidth, h: window.innerHeight },
  );
  useEffect(() => {
    const onResize = () =>
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // The size Brian picked in Settings. The Dock render shrinks this
  // further when the full lineup would not fit the window, so icons
  // scale down to fit instead of clipping or overlapping.
  const dockPreferredSize = Math.min(
    72,
    Math.max(40, Number(settings["dockSize"] ?? 52) || 52),
  );

  const [phase, setPhase] = useState<Phase>("boot");
  const [windows, setWindows] = useState<WinState[]>([]);
  const [activeWinId, setActiveWinId] = useState<number | null>(null);
  const [overlay, setOverlay] = useState<
    | "spotlight"
    | "launchpad"
    | "control"
    | "notifications"
    | "mission"
    | "siri"
    | "bluetooth"
    | "wifi"
    | null
  >(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [desktopMenu, setDesktopMenu] = useState<{ x: number; y: number } | null>(null);
  const [selectedDesktop, setSelectedDesktop] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [notifLog, setNotifLog] = useState<Toast[]>([]);
  const [now, setNow] = useState(new Date());
  const [battery, setBattery] = useState<{ level: number; charging: boolean } | null>(null);
    const [dockRevealed, setDockRevealed] = useState(false);
  // Auto-hide: once revealed, moving the pointer away from the Dock
  // edge hides it again (pointerleave on the Dock alone can miss
  // fast moves).
  useEffect(() => {
    if (!dockRevealed) return;
    const onMove = (e: PointerEvent) => {
      const pos = settings["dockPosition"] ?? "bottom";
      const away =
        pos === "left"
          ? e.clientX > 150
          : pos === "right"
            ? e.clientX < window.innerWidth - 150
            : e.clientY < window.innerHeight - 150;
      if (away && settings["dockAutohide"] !== "off") setDockRevealed(false);
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [dockRevealed, settings]);
  const [realFullscreen, setRealFullscreen] = useState(false);
  const [fsFallback, setFsFallback] = useState(false);
  const isFullscreen = realFullscreen || fsFallback;
  const [forceQuitOpen, setForceQuitOpen] = useState(false);
  const [localMacApps, setLocalMacApps] = useState(false);
  const [messagesBridge, setMessagesBridge] = useState(false);
  const [mailBridge, setMailBridge] = useState(false);
  const [spotifyBridge, setSpotifyBridge] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [hostPlatform, setHostPlatform] = useState("");
  const [launchingMirroredIds, setLaunchingMirroredIds] = useState<Set<string>>(new Set());
  const [runningMirroredIds, setRunningMirroredIds] = useState<Set<string>>(new Set());
  const [loginReason, setLoginReason] = useState<"boot" | "lock" | "logout" | "sleep">("boot");
  const [screenSaverOn, setScreenSaverOn] = useState(false);
  const bootStartRef = useRef(0);
  // The remembered identity (for preselecting an account in the login
  // picker) is asked once on open. It can never sign anyone in: the
  // server returns no session token, on a fresh device or any other.
  // The boot screen waits for it so the picker does not flash.
  const identityTriedRef = useRef(false);
  const [identitySettled, setIdentitySettled] = useState(false);
  useEffect(() => {
    if (identityTriedRef.current) return;
    identityTriedRef.current = true;
    clearStoredSession();
    void (async () => {
      try {
        const res = await api.resumeSession({});
        if (res.remembered) {
          setRememberedAccount(res.remembered);
          storeRememberedAccount(res.remembered);
        }
      } catch {
        /* no remembered identity reachable — plain login picker */
      } finally {
        setIdentitySettled(true);
      }
    })();
  }, []);
  const zRef = useRef(10);
  const winIdRef = useRef(1);
  const toastIdRef = useRef(1);
  const prevRectRef = useRef(new Map<number, { x: number; y: number; w: number; h: number }>());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(t);
  }, []);

  // Keep the remembered identity in step with the signed-in account
  // (name/email can change in Settings). Identity only — the session
  // token itself is never stored anywhere.
  useEffect(() => {
    if (!account || !sessionToken) return;
    const remembered = {
      id: account.id,
      email: account.email,
      name: account.name,
    };
    setRememberedAccount((prev) =>
      prev?.id === remembered.id &&
      prev.email === remembered.email &&
      prev.name === remembered.name
        ? prev
        : remembered,
    );
    storeRememberedAccount(remembered);
    if (sessionEmail !== account.email) {
      setSession({ email: account.email, token: sessionToken });
    }
  }, [account, sessionToken, sessionEmail]);

  // Boot always lands on the login screen, signed out — first open,
  // reopen, Restart, and power-on alike. Nobody reaches a desktop
  // without signing in here, with their password.
  useEffect(() => {
    if (phase !== "boot") {
      bootStartRef.current = 0;
      return;
    }
    if (!bootStartRef.current) bootStartRef.current = Date.now();
    const bootElapsed = Date.now() - bootStartRef.current;
    let settled = false;
    const finish = (force = false) => {
      if (settled) return;
      // Still waiting on the remembered-identity / account-list check.
      if (!force && (!identitySettled || stateQuery.isPending)) return;
      settled = true;
      setPhase("login");
    };
    const giveUp = setTimeout(
      () => finish(true),
      Math.max(0, 6000 - bootElapsed),
    );
    const t = setTimeout(
      () => finish(),
      Math.max(0, 350 - bootElapsed),
    );
    return () => {
      clearTimeout(giveUp);
      clearTimeout(t);
    };
  }, [phase, identitySettled, stateQuery.isPending]);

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

  // System volume (Control Center / Settings / Raven) drives every
  // audio/video element on the desktop, not just Spotify's player.
  const systemVolume = Number(settings["volume"] ?? 70);
  useEffect(() => {
    const apply = () => {
      document
        .querySelectorAll<HTMLMediaElement>("audio, video")
        .forEach((el) => {
          el.volume = Math.min(1, Math.max(0, systemVolume / 100));
        });
    };
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [systemVolume]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // Dock magnification, fluid at 60fps: pointer position is tracked
  // in refs (never React state, so mousemove re-renders nothing) and
  // a requestAnimationFrame spring eases a fractional hover position
  // + strength toward the pointer, writing transform-only styles
  // (scale + neighbor push) straight to the icon elements. Layout
  // size never changes, so there is no layout thrash or stepping.
  const dockIconEls = useRef<Array<HTMLElement | null>>([]);
  const dockBgEl = useRef<HTMLElement | null>(null);
  const dockAnim = useRef({
    pos: 0,
    strength: 0,
    targetPos: 0,
    targetStrength: 0,
    raf: 0,
    centers: [] as number[],
    vertical: false,
    dockPos: "bottom",
    baseSize: 52,
    dockW: 0,
    dockH: 0,
  });
  const dockReducedMotion = () =>
    settingsRef.current["reduceMotion"] === "on" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dockApplyFrame = useCallback(() => {
    const anim = dockAnim.current;
    // Critically-damped-ish spring: fast follow, no overshoot wobble.
    anim.pos += (anim.targetPos - anim.pos) * 0.35;
    anim.strength += (anim.targetStrength - anim.strength) * 0.22;
    const settled =
      Math.abs(anim.targetPos - anim.pos) < 0.001 &&
      Math.abs(anim.targetStrength - anim.strength) < 0.001;
    if (settled) {
      anim.pos = anim.targetPos;
      anim.strength = anim.targetStrength;
    }
    const els = dockIconEls.current;
    if (anim.strength <= 0.001) {
      els.forEach((el) => {
        if (el) el.style.transform = "";
      });
      if (dockBgEl.current) dockBgEl.current.style.transform = "";
    } else {
      // Each icon's added width from magnification. Displacement is
      // solved so the gap between neighboring scaled icons stays
      // exactly the layout gap — magnified icons can never overlap
      // their neighbors — and the whole row stays centered, so both
      // ends expand by the same amount (the fit calculation in the
      // Dock render reserves room for that expansion).
      const extras = els.map((el, i) => {
        if (!el) return 0;
        const d = i - anim.pos;
        const falloff = Math.exp(-(d * d) / 2.2);
        return anim.baseSize * 0.55 * anim.strength * falloff;
      });
      const totalExtra = extras.reduce((a, b) => a + b, 0);
      let prefix = 0;
      els.forEach((el, i) => {
        const extra = extras[i] ?? 0;
        if (el) {
          const scale = 1 + extra / anim.baseSize;
          const push = prefix + extra / 2 - totalExtra / 2;
          el.style.transform = anim.vertical
            ? `translateY(${push.toFixed(2)}px) scale(${scale.toFixed(4)})`
            : `translateX(${push.toFixed(2)}px) scale(${scale.toFixed(4)})`;
        }
        prefix += extra;
      });
      // The glass background grows with the icons (transform only,
      // anchored at the screen edge) so a magnified icon stays
      // inside the Dock instead of poking out of it or being
      // clipped by it.
      const bg = dockBgEl.current;
      if (bg && anim.dockW > 0 && anim.dockH > 0) {
        const growth = Math.max(...extras, 0);
        if (anim.vertical) {
          bg.style.transformOrigin =
            anim.dockPos === "right" ? "right center" : "left center";
          bg.style.transform =
            `scaleX(${((anim.dockW + growth) / anim.dockW).toFixed(4)}) ` +
            `scaleY(${((anim.dockH + totalExtra) / anim.dockH).toFixed(4)})`;
        } else {
          bg.style.transformOrigin = "center bottom";
          bg.style.transform =
            `scaleX(${((anim.dockW + totalExtra) / anim.dockW).toFixed(4)}) ` +
            `scaleY(${((anim.dockH + growth) / anim.dockH).toFixed(4)})`;
        }
      }
    }
    if (!settled) {
      anim.raf = window.requestAnimationFrame(dockApplyFrame);
    } else {
      anim.raf = 0;
    }
  }, []);
  const dockKick = useCallback(() => {
    const anim = dockAnim.current;
    if (!anim.raf) anim.raf = window.requestAnimationFrame(dockApplyFrame);
  }, [dockApplyFrame]);
  const dockPointerMove = useCallback(
    (
      e: ReactPointerEvent<HTMLDivElement>,
      vertical: boolean,
      baseSize: number,
      dockPos: string,
    ) => {
      const anim = dockAnim.current;
      if (
        (settingsRef.current["magnify"] ?? "on") !== "on" ||
        dockReducedMotion()
      ) {
        // Magnification off (or just turned off): ease back to rest
        // instead of leaving icons stuck magnified.
        if (anim.targetStrength !== 0) {
          anim.targetStrength = 0;
          dockKick();
        }
        return;
      }
      const container = e.currentTarget;
      if (
        anim.vertical !== vertical ||
        anim.baseSize !== baseSize ||
        anim.dockPos !== dockPos
      ) {
        anim.centers = [];
      }
      anim.vertical = vertical;
      anim.baseSize = baseSize;
      anim.dockPos = dockPos;
      anim.dockW = container.offsetWidth;
      anim.dockH = container.offsetHeight;
      // Icon centers from layout offsets (transforms don't affect
      // offsetLeft/Top), cached per move burst; refreshed when the
      // icon count, size, or Dock position changes.
      const els = dockIconEls.current.filter(Boolean) as HTMLElement[];
      if (anim.centers.length !== els.length) {
        anim.centers = els.map((el) => {
          let offset = vertical ? el.offsetTop : el.offsetLeft;
          let node: HTMLElement | null = el.offsetParent as HTMLElement | null;
          while (node && node !== container) {
            offset += vertical ? node.offsetTop : node.offsetLeft;
            node = node.offsetParent as HTMLElement | null;
          }
          return offset + baseSize / 2;
        });
      }
      if (anim.centers.length === 0) return;
      const rect = container.getBoundingClientRect();
      const pointer = vertical
        ? e.clientY - rect.top
        : e.clientX - rect.left;
      // Fractional index: interpolate between neighboring centers so
      // magnification glides continuously instead of stepping icon
      // to icon.
      const centers = anim.centers;
      let pos = centers.length - 1;
      if (pointer <= (centers[0] ?? 0)) pos = 0;
      else {
        for (let i = 1; i < centers.length; i++) {
          const prev = centers[i - 1] ?? 0;
          const next = centers[i] ?? prev;
          if (pointer <= next) {
            pos = i - 1 + (next > prev ? (pointer - prev) / (next - prev) : 0);
            break;
          }
        }
      }
      if (anim.strength === 0 && anim.targetStrength === 0) anim.pos = pos;
      anim.targetPos = pos;
      anim.targetStrength = 1;
      dockKick();
    },
    [dockKick],
  );
  const dockPointerLeave = useCallback(() => {
    const anim = dockAnim.current;
    anim.targetStrength = 0;
    anim.centers = [];
    dockKick();
  }, [dockKick]);
  const userNameRef = useRef(userName);
  userNameRef.current = userName;
  const showToast = useCallback((title: string, body: string) => {
    const toast: Toast = { id: toastIdRef.current++, title, body, at: new Date() };
    setNotifLog((t) => [toast, ...t].slice(0, 20));
    setToasts((t) => [...t.slice(-2), toast]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== toast.id)), 5200);
  }, []);
  const notify = useCallback(
    (title: string, body: string) => {
      const s = settingsRef.current;
      const silenced =
        (s["notifications"] ?? "on") !== "on" || (s["focus"] ?? "off") === "on";
      if (silenced) {
        const toast: Toast = {
          id: toastIdRef.current++,
          title,
          body,
          at: new Date(),
        };
        setNotifLog((t) => [toast, ...t].slice(0, 20));
        return;
      }
      showToast(title, body);
    },
    [showToast],
  );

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
  // A clearly visible frame in windowed mode, so full screen is an
  // unmistakable change (edge-to-edge) rather than a subtle one.
  const FS_BEZEL = "clamp(12px, 2.4vmin, 22px)";
  const bezelPx = () =>
    Math.min(
      22,
      Math.max(12, Math.min(window.innerWidth, window.innerHeight) * 0.024),
    );
  const desktopRef = useRef<HTMLDivElement | null>(null);
  const fsFallbackRef = useRef(false);
  const fsWantedRef = useRef(false);
  const refitMaximized = useCallback((fullscreen: boolean) => {
    const inset = fullscreen ? 0 : bezelPx();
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
      showToast("Full Screen off", "Back to the framed desktop.");
      return;
    }
    if (fsFallbackRef.current) {
      fsWantedRef.current = false;
      fsFallbackRef.current = false;
      setFsFallback(false);
      refitMaximized(false);
      showToast("Full Screen off", "Back to the framed desktop.");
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
    showToast(
      "Full Screen on",
      "The desktop now fills the whole window. Press Esc or the full-screen button to exit.",
    );
  }, [refitMaximized, showToast]);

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
      // Must match the state query's key exactly (["state", email]) or
      // optimistic updates land in a cache entry nobody renders — which
      // also broke Raven's app commands, since they travel via settings.
      queryClient.setQueryData<State>(["state", sessionEmail], (old) =>
        old ? updater(old) : old,
      );
    },
    [queryClient, sessionEmail],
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
      persist(api.movePath({ from, to, token: sessionToken }));
    },
    [patchState, persist],
  );

  // Mirrored apps from Brian's real Mac (see os.tsx). Persisted per
  // account in settings; deduped against installed apps and each
  // other. In standalone mode the local server scans /Applications,
  // ~/Applications, and /System/Applications and serves the list.
  //
  // Timing matters: Mac-and-chOS always starts signed out, so the
  // scan result is held independently of any account and merged into
  // the signed-in account's settings only after sign-in, once that
  // account's state has loaded. (The old code scanned once on mount,
  // before login, and tried to save with no session token — the save
  // failed and sign-in then overwrote it, so Launchpad never showed
  // the physical apps.) The scan re-runs after sign-in and whenever
  // Launchpad opens, and scanned apps show in Launchpad immediately,
  // even while their save is still in flight.
  const persistedMirroredApps = useMemo(
    () => parseMirroredApps(settings["mirroredApps.v1"]),
    [settings],
  );
  // Physical apps the person removed: rescans must not bring them back.
  const hiddenMirroredNames = useMemo<string[]>(() => {
    try {
      const rows = JSON.parse(settings["mirroredHidden.v1"] ?? "[]") as unknown;
      return Array.isArray(rows)
        ? rows.filter((r): r is string => typeof r === "string")
        : [];
    } catch {
      return [];
    }
  }, [settings]);
  const [localAppsList, setLocalAppsList] = useState<
    Array<{ name: string; path?: string; icon?: string }>
  >([]);
  const mirroredApps = useMemo<MirroredApp[]>(() => {
    const hidden = new Set(hiddenMirroredNames);
    const installedNames = new Set(
      INSTALLED_APPS.map((a) => a.name.toLowerCase()),
    );
    const seen = new Set<string>();
    const out: MirroredApp[] = [];
    // A saved entry (added by name or an old import, with no path or
    // icon) must not shadow the fresh local scan of the same app: the
    // scan's real path/icon win, so Launchpad shows the app's actual
    // logo instead of a letter tile forever.
    const localByName = new Map(
      localAppsList.map((item) => [
        item.name.replace(/\.app$/i, "").trim().toLowerCase(),
        item,
      ]),
    );
    for (const app of persistedMirroredApps) {
      const key = app.name.toLowerCase();
      if (isMacAndChOSApp(app.name, app.path)) continue;
      if (hidden.has(key) || seen.has(key) || installedNames.has(key)) continue;
      seen.add(key);
      const local = localByName.get(key);
      out.push(
        local
          ? {
              ...app,
              path: local.path ?? app.path,
              icon: local.icon ?? app.icon,
              source: "local" as const,
            }
          : app,
      );
    }
    for (const item of localAppsList) {
      const clean = item.name.replace(/\.app$/i, "").trim();
      const key = clean.toLowerCase();
      if (!clean || isMacAndChOSApp(clean, item.path)) continue;
      if (installedNames.has(key) || hidden.has(key) || seen.has(key))
        continue;
      seen.add(key);
      out.push(makeMirroredApp(clean, "local", item));
    }
    return out;
  }, [persistedMirroredApps, hiddenMirroredNames, localAppsList]);
  const persistedMirroredRef = useRef(persistedMirroredApps);
  persistedMirroredRef.current = persistedMirroredApps;
  const hiddenMirroredRef = useRef(hiddenMirroredNames);
  hiddenMirroredRef.current = hiddenMirroredNames;
  const mirroredAppsRef = useRef(mirroredApps);
  mirroredAppsRef.current = mirroredApps;

  const saveMirroredApps = useCallback(
    (apps: MirroredApp[], hidden: string[] = hiddenMirroredRef.current) => {
      // Mac-and-chOS itself is never persisted as a mirrored app, so a
      // saved copy from before the .app existed cannot resurface.
      const value = JSON.stringify(
        apps.filter((a) => !isMacAndChOSApp(a.name, a.path)).slice(0, 300),
      );
      const hiddenValue = JSON.stringify(hidden.slice(0, 300));
      patchState((st) => ({
        ...st,
        settings: {
          ...st.settings,
          "mirroredApps.v1": value,
          "mirroredHidden.v1": hiddenValue,
        },
      }));
      if (!sessionToken) return;
      // Sequential, not concurrent: the standalone data layer stores
      // whole state in localStorage, so parallel saves can clobber
      // each other and lose the mirrored-apps list.
      persist(
        api
          .setSetting({ key: "mirroredApps.v1", value, token: sessionToken })
          .then(() =>
            api.setSetting({
              key: "mirroredHidden.v1",
              value: hiddenValue,
              token: sessionToken,
            }),
          ),
      );
    },
    [patchState, persist, sessionToken],
  );
  const addMirroredApps = useCallback(
    (
      list: Array<{ name: string; path?: string; color?: string; symbol?: string; icon?: string }>,
      source: MirroredApp["source"],
    ): number => {
      const installedNames = new Set(INSTALLED_APPS.map((a) => a.name.toLowerCase()));
      const persisted = persistedMirroredRef.current;
      const seen = new Set(persisted.map((a) => a.name.toLowerCase()));
      const fresh: MirroredApp[] = [];
      // Re-importing/scanning an app that is already saved upgrades the
      // saved row with the real path/icon instead of skipping it, so a
      // letter-tile entry gains its actual logo.
      const upgrades = new Map<string, { path?: string; icon?: string }>();
      for (const item of list) {
        const clean = item.name.replace(/\.app$/i, "").trim();
        if (!clean || isMacAndChOSApp(clean, item.path)) continue;
        if (installedNames.has(clean.toLowerCase())) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) {
          if (item.path || item.icon) upgrades.set(key, item);
          continue;
        }
        seen.add(key);
        fresh.push(makeMirroredApp(clean, source, item));
      }
      let upgradedAny = false;
      const upgraded = persisted.map((app) => {
        const item = upgrades.get(app.name.toLowerCase());
        if (!item) return app;
        const next = {
          ...app,
          path: item.path ?? app.path,
          icon: item.icon ?? app.icon,
        };
        if (next.path !== app.path || next.icon !== app.icon) upgradedAny = true;
        return next;
      });
      // Explicitly adding/importing an app un-hides it.
      const unhide = new Set(list.map((i) => i.name.replace(/\.app$/i, "").trim().toLowerCase()));
      const hidden = hiddenMirroredRef.current.filter((n) => !unhide.has(n));
      if (fresh.length > 0 || upgradedAny || hidden.length !== hiddenMirroredRef.current.length)
        saveMirroredApps([...upgraded, ...fresh], hidden);
      return fresh.length;
    },
    [saveMirroredApps],
  );
  const removeMirroredApp = useCallback(
    (id: string) => {
      const target = mirroredAppsRef.current.find((a) => a.id === id);
      const hidden = target
        ? [...new Set([...hiddenMirroredRef.current, target.name.toLowerCase()])]
        : hiddenMirroredRef.current;
      saveMirroredApps(
        persistedMirroredRef.current.filter((a) => a.id !== id),
        hidden,
      );
    },
    [saveMirroredApps],
  );

  // Standalone mode on Brian's Mac: the local server scans the real
  // Applications folders and serves the list, so mirroring is
  // automatic. In the Muse space (inside an iframe) this never runs —
  // a browser space cannot read his Mac, and the import flow in
  // Launchpad covers that case.
  const localSyncInFlightRef = useRef(false);
  const localSyncAtRef = useRef(0);
  const syncLocalApps = useCallback(async (force = false) => {
    if (typeof window === "undefined" || window.self !== window.top) return;
    // Only the standalone server on Brian's own Mac serves this; never
    // probe for it from the Muse space or any hosted copy.
    if (!["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)) return;
    if (localSyncInFlightRef.current) return;
    if (!force && Date.now() - localSyncAtRef.current < 4000) return;
    localSyncInFlightRef.current = true;
    localSyncAtRef.current = Date.now();
    try {
      try {
        const res = await fetch("./api/host-info", {
          headers: { Accept: "application/json" },
        });
        if (res.ok) {
          const data = (await res.json()) as { platform?: string };
          if (data.platform) {
            setHostPlatform(data.platform);
            setStandalone(true);
          }
        }
      } catch {
        /* not standalone */
      }
      // Standalone bridges: the local server reports whether it can
      // send through the real Messages / Mail apps on this Mac.
      for (const [endpoint, apply] of [
        ["./api/messages-bridge", setMessagesBridge],
        ["./api/mail-bridge", setMailBridge],
        ["./api/spotify-bridge", setSpotifyBridge],
      ] as const) {
        try {
          const res = await fetch(endpoint, {
            headers: { Accept: "application/json" },
          });
          if (res.ok) {
            const data = (await res.json()) as { available?: boolean };
            if (data.available) {
              apply(true);
              setStandalone(true);
            }
          }
        } catch {
          /* no bridge; that app stays local-only */
        }
      }
      for (const endpoint of ["./local-apps.json", "./api/local-apps"]) {
        try {
          const res = await fetch(endpoint, { headers: { Accept: "application/json" } });
          if (!res.ok) continue;
          const text = await res.text();
          // Only a real JSON app list counts — never an HTML fallback.
          let shapeOk = false;
          try {
            const data = JSON.parse(text) as unknown;
            shapeOk =
              Array.isArray(data) ||
              Array.isArray((data as { apps?: unknown }).apps);
          } catch {
            shapeOk = false;
          }
          if (!shapeOk) continue;
          const list = parseAppsImport(text);
          setLocalMacApps(true);
          setStandalone(true);
          setLocalAppsList((prev) =>
            JSON.stringify(prev) === JSON.stringify(list) ? prev : list,
          );
          return;
        } catch {
          /* not standalone mode */
        }
      }
    } finally {
      localSyncInFlightRef.current = false;
    }
  }, []);
  // Scan on open (result held until sign-in), again after sign-in, and
  // again whenever Launchpad opens — never only once before login.
  useEffect(() => {
    void syncLocalApps();
  }, [syncLocalApps]);
  // Standalone Spotify sign-in returns here (signed out, as always):
  // finish the OAuth exchange and keep the tokens on this Mac only,
  // for Brian's account only. No-op in the Muse space.
  useEffect(() => {
    void handleSpotifyOAuthCallback();
  }, []);
  const signedInEmail = account?.email ?? "";
  useEffect(() => {
    if (signedInEmail && sessionToken) void syncLocalApps(true);
  }, [signedInEmail, sessionToken, syncLocalApps]);
  const mergeAttemptRef = useRef<{ signature: string; at: number }>({
    signature: "",
    at: 0,
  });
  useEffect(() => {
    if (overlay !== "launchpad") return;
    mergeAttemptRef.current = { signature: "", at: 0 };
    void syncLocalApps(true);
  }, [overlay, syncLocalApps]);

  // Merge the scanned physical apps into the signed-in account's
  // persisted mirrored apps. Runs only with a loaded account and a
  // session token, against the latest persisted list, so account-state
  // loading cannot overwrite it; if a refetch ever reverts the list,
  // this runs again and re-merges.
  useEffect(() => {
    if (!account || !sessionToken || localAppsList.length === 0) return;
    const installedNames = new Set(INSTALLED_APPS.map((a) => a.name.toLowerCase()));
    const hidden = new Set(hiddenMirroredNames);
    const persistedNames = new Set(
      persistedMirroredApps.map((a) => a.name.toLowerCase()),
    );
    const missing: MirroredApp[] = [];
    for (const item of localAppsList) {
      const clean = item.name.replace(/\.app$/i, "").trim();
      const key = clean.toLowerCase();
      if (!clean || isMacAndChOSApp(clean, item.path)) continue;
      if (installedNames.has(key) || hidden.has(key) || persistedNames.has(key))
        continue;
      persistedNames.add(key);
      missing.push(makeMirroredApp(clean, "local", item));
    }
    // Saved rows from before icon support (or added by name) get the
    // scan's real path/icon written back, so the logo sticks across
    // reloads instead of depending on the in-memory merge above.
    const localByName = new Map(
      localAppsList.map((item) => [
        item.name.replace(/\.app$/i, "").trim().toLowerCase(),
        item,
      ]),
    );
    let upgradedAny = false;
    const upgraded = persistedMirroredApps.map((app) => {
      const local = localByName.get(app.name.toLowerCase());
      if (!local) return app;
      const next = {
        ...app,
        path: local.path ?? app.path,
        icon: local.icon ?? app.icon,
        source: "local" as const,
      };
      if (next.path !== app.path || next.icon !== app.icon) upgradedAny = true;
      return next;
    });
    if (missing.length === 0 && !upgradedAny) return;
    const signature = `${account.email}|${missing.map((a) => a.name.toLowerCase()).join(",")}|${upgradedAny ? "icons" : ""}|${persistedMirroredApps.length}`;
    const last = mergeAttemptRef.current;
    if (last.signature === signature && Date.now() - last.at < 10000) return;
    mergeAttemptRef.current = { signature, at: Date.now() };
    saveMirroredApps([...upgraded, ...missing]);
  }, [
    account,
    sessionToken,
    localAppsList,
    persistedMirroredApps,
    hiddenMirroredNames,
    saveMirroredApps,
  ]);

  // Sends one iMessage through the standalone local server, which hands
  // it to the real Messages app on Brian's Mac (AppleScript). Only ever
  // called from Brian's explicit Send click in Messages; never automatic.
  const sendIMessage = useCallback(
    async (to: string, text: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch("./send-imessage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ to, text }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (res.ok && data.ok !== false) return { ok: true };
        return {
          ok: false,
          error: data.error ?? `The local server answered ${res.status}.`,
        };
      } catch {
        return { ok: false, error: "Couldn't reach the local server on this Mac." };
      }
    },
    [],
  );
  // Sends one email through the standalone local server, which hands
  // it to the real Mail app on Brian's Mac (AppleScript). Only ever
  // called from Brian's explicit Send click in Mail; never automatic.
  const sendMail = useCallback(
    async (
      to: string,
      subject: string,
      body: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch("./send-mail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ to, subject, body }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (res.ok && data.ok !== false) return { ok: true };
        return {
          ok: false,
          error: data.error ?? `The local server answered ${res.status}.`,
        };
      } catch {
        return { ok: false, error: "Couldn't reach the local server on this Mac." };
      }
    },
    [],
  );
  const canLaunchLocalApps = standalone || localMacApps;
  const launchMirroredApp = useCallback(
    async (app: MirroredApp): Promise<{ ok: boolean; error?: string }> => {
      setLaunchingMirroredIds((prev) => new Set(prev).add(app.id));
      try {
        const res = await fetch("./launch-app", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: app.name, path: app.path ?? "" }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (res.ok && data.ok !== false) {
          setRunningMirroredIds((prev) => new Set(prev).add(app.id));
          return { ok: true };
        }
        return {
          ok: false,
          error: data.error ?? `The local server answered ${res.status}.`,
        };
      } catch {
        return {
          ok: false,
          error: "Couldn't reach the local Mac-and-chOS server.",
        };
      } finally {
        setLaunchingMirroredIds((prev) => {
          const next = new Set(prev);
          next.delete(app.id);
          return next;
        });
      }
    },
    [],
  );
  const revealMirroredApp = useCallback(
    async (app: MirroredApp): Promise<void> => {
      try {
        const res = await fetch("./api/reveal-app", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: app.name, path: app.path ?? "" }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!res.ok || data.ok === false)
          notify(
            "Applications",
            data.error ?? `Couldn't show ${app.name} in Finder.`,
          );
      } catch {
        notify(
          "Applications",
          `Couldn't show ${app.name} — the local server didn't answer.`,
        );
      }
    },
    [notify],
  );
  const controlMirroredApp = useCallback(
    async (
      app: MirroredApp,
      action: "focus" | "quit",
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch("./api/app-control", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, name: app.name, path: app.path ?? "" }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (res.ok && data.ok !== false) {
          if (action === "quit")
            setRunningMirroredIds((prev) => {
              const next = new Set(prev);
              next.delete(app.id);
              return next;
            });
          return { ok: true };
        }
        return {
          ok: false,
          error: data.error ?? `The local server answered ${res.status}.`,
        };
      } catch {
        return {
          ok: false,
          error: "Couldn't reach the local Mac-and-chOS server.",
        };
      }
    },
    [],
  );
  // Running indicator for local apps, where the host can report it:
  // poll the standalone server while signed in; apps launched from
  // here are marked running immediately and confirmed/cleared here.
  useEffect(() => {
    if (!canLaunchLocalApps || mirroredApps.length === 0) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch("./api/running-apps", {
          headers: { Accept: "application/json" },
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { names?: string[] };
        if (!Array.isArray(data.names) || cancelled) return;
        const running = new Set(data.names.map((n) => n.toLowerCase()));
        setRunningMirroredIds(
          new Set(
            mirroredApps
              .filter((a) => running.has(a.name.toLowerCase()))
              .map((a) => a.id),
          ),
        );
      } catch {
        /* host can't report running apps; keep launch marks */
      }
    };
    void poll();
    const t = window.setInterval(poll, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [canLaunchLocalApps, mirroredApps]);

  const os: OS = useMemo(
    () => ({
      files: state.files,
      settings,
      events: state.events,
      dark,
      accent,
      userName,
      accountEmail: account?.email ?? sessionEmail,
      sessionToken,
      home,
      isOwner: account?.isOwner ?? false,
      accounts,
      hasPassword: state.hasPassword,
      lockScreen,
      signOut: () => powerActionRef.current("logout"),
      openCall: () => setOverlay("siri"),
      openApp: (app, opts) => openApp(app, opts),
      mirroredApps,
      addMirroredApps,
      removeMirroredApp,
      openMirroredApp: (app) => {
        // Local apps open ON Mac-and-chOS: clicking one always opens
        // its window on this desktop (live view of the real app when
        // the standalone bridge is present, web version in-window,
        // mirrored window otherwise) — never just an external launch
        // with a toast, and never a Dock entry.
        setOverlay(null);
        openApp("mirrored", { path: app.id, title: app.name });
      },
      localMacApps,
      canLaunchLocalApps,
      hostPlatform,
      launchingMirroredIds,
      runningMirroredIds,
      launchMirroredApp,
      revealMirroredApp,
      controlMirroredApp,
      messagesBridge,
      sendIMessage,
      standalone,
      mailBridge,
      spotifyBridge,
      sendMail,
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
        persist(api.writeFile({ path, content, token: sessionToken }));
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
        persist(api.createDir({ path, token: sessionToken }));
      },
      deletePath: (path) => {
        patchState((s) => ({
          ...s,
          files: s.files.filter((f) => f.path !== path && !f.path.startsWith(path + "/")),
        }));
        persist(api.deletePath({ path, token: sessionToken }));
      },
      movePath: movePathFn,
      trashPath: (path) => {
        const to = uniquePath(state.files, trash, nameOf(path));
        movePathFn(path, to);
        notify("Finder", `Moved “${nameOf(path)}” to Trash`);
      },
      setSetting: (key, value) => {
        patchState((s) => ({ ...s, settings: { ...s.settings, [key]: value } }));
        persist(api.setSetting({ key, value, token: sessionToken }));
      },
      addEvent: (title, date, time) => {
        const tempId = -Date.now();
        patchState((s) => ({ ...s, events: [...s.events, { id: tempId, title, date, time }] }));
        api
          .addEvent({ title, date, time, token: sessionToken })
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
        if (id > 0) persist(api.deleteEvent({ id, token: sessionToken }));
      },
      uploadImage: (file) => {
        if (file.size > 9 * 1024 * 1024) {
          notify("Photos", `“${file.name}” is too large to import here (9 MB max).`);
          return;
        }
        fileToBase64(file)
          .then(({ dataBase64, mimeType }) =>
            api.uploadImage({ name: file.name, dataBase64, mimeType, token: sessionToken }),
          )
          .then(() => {
            notify("Photos", `Imported ${file.name}`);
            return queryClient.invalidateQueries({ queryKey: ["state"] });
          })
          .catch(() => notify("Photos", `Could not import ${file.name}.`));
      },
      refreshFiles: async () => {
        await queryClient.invalidateQueries({ queryKey: ["state"] });
      },
      notify,
    }),
    // openApp/openFile are stable via refs below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, settings, dark, accent, userName, account, accounts, home, trash, sessionEmail, sessionToken, lockScreen, patchState, persist, notify, queryClient, mirroredApps, addMirroredApps, removeMirroredApp, localMacApps, canLaunchLocalApps, hostPlatform, launchingMirroredIds, runningMirroredIds, launchMirroredApp, revealMirroredApp, controlMirroredApp, messagesBridge, sendIMessage, standalone, mailBridge, spotifyBridge, sendMail],
  );

  // ---- window management ----
  const focusWin = useCallback((id: number) => {
    setActiveWinId(id);
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, z: ++zRef.current, minimized: false } : w)));
  }, []);

  const openApp = useCallback(
    (app: AppId, opts?: { path?: string; pane?: string; forceNew?: boolean; title?: string }) => {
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
                  title: opts?.title ?? windowTitle(app, opts?.path, userNameRef.current),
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
          title: opts?.title ?? windowTitle(app, opts?.path, userNameRef.current),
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
      else if (f.kind === "image") openApp("preview", { path });
      else if (/\.(mp4|mov|webm|mp3|m4a|wav|ogg)$/i.test(f.name))
        openApp("quicktime", { path });
      else if (/\.pdf$/i.test(f.name)) openApp("preview", { path });
      else openApp("textedit", { path });
    },
    [state.files, openApp],
  );

  // Keep os.openApp/openFile pointing at the latest callbacks.
  const osRef = useRef(os);
  osRef.current = {
    ...os,
    openApp,
    openFile,
    processes: Array.from(new Set(windows.map((w) => w.app))).map((app) => ({
      app,
      name: appMeta(app).name,
      windows: windows.filter((w) => w.app === app).length,
    })),
    quitApp: (app: AppId) =>
      setWindows((ws) => ws.filter((w) => w.app !== app)),
  };
  const liveOs = osRef.current;

  // Clock watcher: timers and alarms ring (chime + notification) even
  // when the Clock window is closed. State lives in settings, so Raven
  // setting a timer from chat/the call rings here too.
  const clockRaw = settings[CLOCK_KEY];
  const firedAlarmsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (phase !== "desktop" || !clockRaw) return;
    const store = parseClockStore(clockRaw);
    if (!store.timer && !store.alarms.some((a) => a.enabled)) return;
    const tick = () => {
      const current = parseClockStore(settingsRef.current[CLOCK_KEY]);
      const nowMs = Date.now();
      if (current.timer && current.timer.endsAt <= nowMs) {
        const label = current.timer.label;
        writeClockStore(osRef.current, { ...current, timer: null });
        playChime();
        notify("Clock", label ? `Timer finished: ${label}` : "Timer finished.");
      }
      const d = new Date();
      const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      for (const alarm of current.alarms) {
        if (!alarm.enabled || alarm.time !== hhmm) continue;
        const key = `${d.toDateString()} ${alarm.id} ${alarm.time}`;
        if (firedAlarmsRef.current.has(key)) continue;
        firedAlarmsRef.current.add(key);
        playChime();
        notify(
          "Clock",
          alarm.label && alarm.label !== "Alarm"
            ? `Alarm: ${alarm.label}`
            : `Alarm — it's ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`,
        );
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [phase, clockRaw, notify]);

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
        setTimeout(() => openApp("finder", { path: home }), 250);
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
      } else if (e.key === "F3" || (e.ctrlKey && e.key === "ArrowUp")) {
        e.preventDefault();
        setOverlay((o) => (o === "mission" ? null : "mission"));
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

  // Menu-bar status menus (Bluetooth / Wi-Fi) close on any press
  // outside their icon + panel, like real macOS menus. Esc is handled
  // by the keyboard effect above.
  useEffect(() => {
    if (overlay !== "bluetooth" && overlay !== "wifi") return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target?.closest("[data-status-menu-root]")) setOverlay(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [overlay]);

  const powerAction = (action: "sleep" | "restart" | "shutdown" | "lock" | "logout") => {
    setOpenMenu(null);
    setOverlay(null);
    setForceQuitOpen(false);
    if (action === "sleep") {
      // Sleeping from the login screen wakes back to the signed-out
      // picker, not to whoever signed in last on this browser.
      setLoginReason(phase === "desktop" ? "sleep" : "boot");
      setPhase("sleep");
    } else if (action === "restart") {
      // Restart lands on the login screen like a real Mac — the last
      // account stays preselected, but the password (if any) is asked.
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
      // Log out: revoke the session so nobody is signed in. The
      // account's identity stays preselected at the login screen,
      // with its password still required.
      setWindows([]);
      void api.signOut({ token: sessionToken }).catch(() => undefined);
      clearStoredSession();
      setSession({ email: "", token: "" });
      setLoginReason("logout");
      setPhase("login");
    }
  };
  const powerActionRef = useRef(powerAction);
  powerActionRef.current = powerAction;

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

  // A successful password sign-in (or unlock): remember the account's
  // identity for the login picker, load that account's own desktop,
  // then show it. The session token stays in this page's memory only,
  // so the next open — here or on a fresh device — starts signed out.
  const enterDesktop = async (signedIn: AccountInfo, token: string) => {
    const remembered = {
      id: signedIn.id,
      email: signedIn.email,
      name: signedIn.name,
    };
    setRememberedAccount(remembered);
    storeRememberedAccount(remembered);
    clearStoredSession();
    if (signedIn.email !== sessionEmail || token !== sessionToken) {
      setSession({ email: signedIn.email, token });
      await queryClient
        .fetchQuery({
          queryKey: ["state", signedIn.email],
          queryFn: () => api.getState({ token }),
        })
        .catch(() => undefined);
    }
    setPhase("desktop");
    if (windows.length === 0) {
      const first = signedIn.name.split(" ")[0] || signedIn.name;
      setTimeout(() => notify("Welcome", `Good to see you, ${first}.`), 600);
    }
  };

  const themeVars = {
    "--accent": accent,
    "--win-bg": dark ? "#26262a" : "#f5f5f7",
    "--win-text": dark ? "#f2f2f7" : "#1c1c1e",
    "--win-dim": dark ? "#98989f" : "#6e6e73",
    "--win-border": dark ? "rgba(255,255,255,0.11)" : "rgba(0,0,0,0.09)",
    "--sidebar-bg": dark ? "rgba(58,58,64,0.55)" : "rgba(232,232,238,0.72)",
    "--toolbar-bg": dark ? "#323237" : "#ececf0",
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
        padding: isFullscreen ? 0 : FS_BEZEL,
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
          accounts={accounts}
          sessionAccount={account}
          sessionToken={sessionToken}
          rememberedAccount={rememberedAccount}
          reason={loginReason}
          now={now}
          onEnter={enterDesktop}
          onPower={powerAction}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          requirePasswordOnWake={
            (settings["requirePasswordOnWake"] ?? "on") === "on"
          }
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
              if (
                overlay === "control" ||
                overlay === "notifications" ||
                overlay === "bluetooth" ||
                overlay === "wifi"
              )
                setOverlay(null);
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
                onOpen={() => openApp("finder", { path: home })}
              >
                <svg viewBox="0 0 100 100" className="h-12 w-12 drop-shadow-[0_3px_6px_rgba(0,0,0,0.4)]" aria-hidden>
                  <rect x="8" y="26" width="84" height="48" rx="9" fill="#d9dce1" stroke="rgba(0,0,0,0.25)" strokeWidth="1.6" />
                  <rect x="8" y="26" width="84" height="20" rx="9" fill="#f2f3f6" />
                  <rect x="8" y="40" width="84" height="6" fill="#f2f3f6" />
                  <circle cx="50" cy="50" r="15" fill="#b9bec7" stroke="rgba(0,0,0,0.18)" strokeWidth="1.4" />
                  <circle cx="50" cy="50" r="5" fill="#8e959f" />
                  <circle cx="83" cy="66" r="3" fill="#30d158" />
                </svg>
              </DesktopIcon>
              {childrenOf(state.files, `${home}/Desktop`).map((f) => (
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
              titleIcon={
                w.app === "mirrored"
                  ? (() => {
                      const local = mirroredApps.find((a) => a.id === w.payloadPath);
                      return local ? <MirroredIcon app={local} size={19} /> : undefined;
                    })()
                  : undefined
              }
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
            os={liveOs}
            dark={dark}
            activeApp={activeApp}
            now={now}
            battery={battery}
            wifiOn={(settings["wifi"] ?? "on") === "on"}
            wifiNetwork={currentWifiNetwork(liveOs)}
            bluetoothOn={(settings["bluetooth"] ?? "on") === "on"}
            bluetoothName={settings["btConnectedName"] ?? ""}
            focusOn={(settings["focus"] ?? "off") === "on"}
            clock24={(settings["clock24"] ?? "off") === "on"}
            showWifi={(settings["ccShowWifi"] ?? "on") === "on"}
            showBattery={(settings["ccShowBattery"] ?? "on") === "on"}
            showSpotlight={(settings["ccShowSpotlight"] ?? "on") === "on"}
            showBluetooth={(settings["ccShowBluetooth"] ?? "on") === "on"}
            showFocus={(settings["ccShowFocus"] ?? "on") === "on"}
            openMenu={openMenu}
            setOpenMenu={setOpenMenu}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
            statusMenu={
              overlay === "bluetooth" || overlay === "wifi" ? overlay : null
            }
            controlOpen={overlay === "control"}
            onBluetooth={() => {
              setOpenMenu(null);
              setOverlay(overlay === "bluetooth" ? null : "bluetooth");
            }}
            onWifi={() => {
              setOpenMenu(null);
              setOverlay(overlay === "wifi" ? null : "wifi");
            }}
            onOpenSettings={(pane) => openApp("settings", { pane })}
            onSpotlight={() => setOverlay(overlay === "spotlight" ? null : "spotlight")}
            onSiri={() => setOverlay(overlay === "siri" ? null : "siri")}
            onControl={() => {
              setOpenMenu(null);
              setOverlay(overlay === "control" ? null : "control");
            }}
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
            // Auto-hide is the default, like a real Mac; only an
            // explicit "off" in Settings keeps the Dock always shown.
            const autohide = settings["dockAutohide"] !== "off";
            const wrapCls =
              pos === "left"
                ? "absolute inset-y-0 left-0 z-[120] flex items-center"
                : pos === "right"
                  ? "absolute inset-y-0 right-0 z-[120] flex items-center"
                  : "pointer-events-none absolute inset-x-0 bottom-0 z-[120] flex justify-center pb-safe";
            const runningExtra = Array.from(runningApps).filter(
              (a) => !DOCK_APPS.includes(a) && a !== "trash" && a !== "mirrored",
            );
            // The Dock is built-in pinned/running apps plus Trash —
            // never a local/physical app, pinned or running (Brian's
            // rule; physical apps live in Launchpad), and never
            // Mac-and-chOS itself: the .app with its logo belongs on
            // Brian's real computer Dock, not this one. runningExtra
            // already excludes "mirrored", and there is no mirrored
            // entry type here at all, so saved settings or a rescan
            // cannot put one back on the bottom bar.
            const dockList: Array<{ key: string; app: AppId }> = [
              ...DOCK_APPS.map((app) => ({ key: app, app })),
              ...runningExtra.map((app) => ({ key: app, app })),
            ];
            // Fit the whole lineup inside the window: shrink the
            // icon size (never clip, scroll, or overlap) when the
            // preferred size would overflow, reserving room for
            // magnification expansion so a magnified Dock still
            // fits. Gap scales with icon size.
            const iconCount = dockList.length + 1; // + Trash
            const magnifyOn = (settings["magnify"] ?? "on") === "on";
            const padMain = 20; // 10px each end
            const separatorMain = 13; // 1px rule + 6px margins
            const available = vertical
              ? viewport.h - 96 // menu bar + margins
              : viewport.w - 24;
            // Magnification adds at most ~1.6 icon-widths of total
            // expansion (sum of the falloff curve × 0.55).
            const expansionIcons = magnifyOn ? 1.7 : 0;
            const fitSize =
              (available - padMain - separatorMain) /
              (iconCount + expansionIcons + iconCount * 0.11);
            const dockSize = Math.max(
              14,
              Math.min(dockPreferredSize, Math.floor(fitSize)),
            );
            const dockGap = Math.max(
              2,
              Math.min(7, Math.round(dockSize * 0.11)),
            );
            const dockShown = !autohide || dockRevealed;
            // Hidden: slide out until only a 4px sliver shows at the
            // screen edge (the 8px margin is part of the travel).
            // Shown: no transform at all, so the whole Dock —
            // padding, icons, and running dots — is on screen.
            const hideCls = dockShown
              ? ""
              : pos === "left"
                ? "-translate-x-[calc(100%_+_4px)]"
                : pos === "right"
                  ? "translate-x-[calc(100%_+_4px)]"
                  : "translate-y-[calc(100%_+_4px)]";
            const edgeCls =
              pos === "left"
                ? "absolute inset-y-0 left-0 z-[119] w-[10px]"
                : pos === "right"
                  ? "absolute inset-y-0 right-0 z-[119] w-[10px]"
                  : "absolute inset-x-0 bottom-0 z-[119] h-[10px]";
            return (
              <>
                {autohide && !dockRevealed && (
                  <div
                    aria-hidden
                    data-dock-edge=""
                    className={edgeCls}
                    onPointerEnter={() => setDockRevealed(true)}
                    onPointerMove={() => setDockRevealed(true)}
                    onPointerDown={() => setDockRevealed(true)}
                  />
                )}
              <div className={wrapCls}>
                <div
                  data-dock=""
                  data-dock-shown={dockShown ? "true" : "false"}
                  onPointerEnter={() => setDockRevealed(true)}
                  onPointerMove={(e) =>
                    dockPointerMove(e, vertical, dockSize, pos)
                  }
                  onPointerLeave={() => {
                    dockPointerLeave();
                    if (autohide) setDockRevealed(false);
                  }}
                  style={{ gap: dockGap }}
                  className={`mac-dock pointer-events-auto relative flex overflow-visible ${
                    vertical
                      ? "mx-2 flex-col items-center px-2 py-2.5"
                      : "mb-2 items-end px-2.5 pb-1.5 pt-2"
                  } ${hideCls} ${dark ? "text-white" : "text-black/75"}`}
                >
                  {/* Glass background on its own layer: the rAF
                      magnification spring scales it up/outward so
                      magnified icons stay inside the Dock. No
                      overflow clipping anywhere on the Dock. */}
                  <div
                    aria-hidden
                    ref={(el) => {
                      dockBgEl.current = el;
                    }}
                    className={`absolute inset-0 rounded-[26px] ${
                      dark ? "mac-glass" : "mac-glass-light"
                    }`}
                  />
                  {dockList.map((entry, i) => (
                    <DockIcon
                      key={entry.key}
                      app={entry.app}
                      baseSize={dockSize}
                      vertical={vertical}
                      dockPos={pos}
                      magnify={magnifyOn}
                      iconRef={(el) => {
                        dockIconEls.current[i] = el;
                      }}
                      running={runningApps.has(entry.app)}
                      onClick={() => openApp(entry.app)}
                    />
                  ))}
                  <div
                    aria-hidden
                    style={
                      vertical
                        ? { width: Math.round(dockSize * 0.85) }
                        : { height: Math.round(dockSize * 0.85) }
                    }
                    className={`relative z-[1] shrink-0 self-center rounded-full ${
                      vertical ? "my-1.5 h-px" : "mx-1.5 w-px"
                    } ${dark ? "bg-white/28" : "bg-black/22"}`}
                  />
                  <DockIcon
                    app="trash"
                    baseSize={dockSize}
                    vertical={vertical}
                    dockPos={pos}
                    magnify={magnifyOn}
                    iconRef={(el) => {
                      dockIconEls.current[dockList.length] = el;
                    }}
                    running={runningApps.has("trash")}
                    full={childrenOf(state.files, trash).length > 0}
                    onClick={() => openApp("trash")}
                  />
                </div>
              </div>
              </>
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
            <Launchpad onClose={() => setOverlay(null)} openApp={openApp} runningApps={runningApps} os={liveOs} />
          )}
          {overlay === "control" && (
            <ControlCenter
              os={liveOs}
              dark={dark}
              battery={battery}
              onClose={() => setOverlay(null)}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
            />
          )}
          {overlay === "mission" && (
            <MissionControl
              windows={windows}
              wallpaper={wallpaper}
              onClose={() => setOverlay(null)}
              onPick={(id) => {
                focusWin(id);
                setOverlay(null);
              }}
              openApp={openApp}
            />
          )}
          {overlay === "siri" && (
            <RavenCall
              os={liveOs}
              onClose={() => setOverlay(null)}
              openApp={openApp}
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
              className="mac-menu fixed z-[200] w-60 p-[5px] text-[13px]"
              style={{
                left: Math.min(desktopMenu.x, window.innerWidth - 240),
                top: Math.min(desktopMenu.y, window.innerHeight - 220),
              }}
            >
              <MenuItem
                label="New Folder"
                onClick={() => {
                  liveOs.createDir(uniquePath(state.files, `${home}/Desktop`, "untitled folder"));
                  setDesktopMenu(null);
                }}
              />
              <MenuItem
                label="New Text File"
                onClick={() => {
                  liveOs.writeFile(uniquePath(state.files, `${home}/Desktop`, "untitled.txt"), "");
                  setDesktopMenu(null);
                }}
              />
              <div className="mx-2.5 my-[5px] h-px bg-black/10 dark:bg-white/15" />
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
          <div className="pointer-events-none absolute right-3 top-[38px] z-[210] flex w-[344px] max-w-[88vw] flex-col gap-2">
            {toasts.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}
                className="mac-toast mac-menu pointer-events-auto !rounded-[18px] px-4 py-3 text-left"
              >
                <span className="block text-[13px] font-semibold">{t.title}</span>
                <span className="block text-[12.5px] leading-snug opacity-82">{t.body}</span>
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

function windowTitle(app: AppId, path?: string, userName = ""): string {
  if (app === "finder") return path ? (path === "/" ? "Mac-and-chOS HD" : nameOf(path)) : "Finder";
  if (app === "trash") return "Trash";
  if (app === "textedit") return path ? nameOf(path) : "Untitled";
  if (app === "preview" || app === "quicktime")
    return path ? nameOf(path) : appMeta(app).name;
  if (app === "terminal")
    return `${(userName.split(" ")[0] || "user").toLowerCase()} — zsh`;
  return appMeta(app).name;
}

// ---------------- Boot & login ----------------

function BootScreen() {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-black text-white">
      <AppleLogo size={104} />
      <div className="mt-16 h-[6px] w-[210px] overflow-hidden rounded-full bg-white/28">
        <div
          className="h-full rounded-full bg-white"
          style={{ animation: "mac-boot-bar 0.3s ease-out forwards" }}
        />
      </div>
    </div>
  );
}

function LoginScreen({
  accounts,
  sessionAccount,
  sessionToken,
  rememberedAccount,
  reason,
  now,
  onEnter,
  onPower,
  isFullscreen,
  onToggleFullscreen,
  requirePasswordOnWake,
  clock24,
}: {
  accounts: AccountInfo[];
  sessionAccount: AccountInfo | null;
  sessionToken: string;
  rememberedAccount: RememberedAccount | null;
  reason: "boot" | "lock" | "logout" | "sleep";
  now: Date;
  onEnter: (
    account: AccountInfo,
    token: string,
  ) => Promise<void>;
  onPower: (a: "sleep" | "restart" | "shutdown") => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  requirePasswordOnWake: boolean;
  clock24: boolean;
}) {
  // Nobody is signed in here. The last account's identity may be
  // preselected (like a real Mac's login window), but its password is
  // still required — preselection is not a sign-in, on this device or
  // a fresh one. Lock/sleep wake returns to the signed-in account.
  const waking = (reason === "lock" || reason === "sleep") && sessionAccount;
  const remembered =
    accounts.find((a) => a.id === rememberedAccount?.id) ?? null;
  const initialAccount = waking ? sessionAccount : remembered;
  const [mode, setMode] = useState<"pick" | "password" | "signin" | "setup">(
    initialAccount ? "password" : "pick",
  );
  const [selected, setSelected] = useState<AccountInfo | null>(
    initialAccount,
  );
  // After log out the account list reloads a beat after this screen
  // mounts, so the remembered account may only become preselectable
  // then. Do that once, unless the person has already chosen.
  const loginTouchedRef = useRef(Boolean(initialAccount));
  useEffect(() => {
    if (loginTouchedRef.current || !remembered || selected || mode !== "pick")
      return;
    loginTouchedRef.current = true;
    setSelected(remembered);
    setMode("password");
  }, [remembered, selected, mode]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState(rememberedAccount?.email ?? "");
  const [password, setPassword] = useState("");
  const [verify, setVerify] = useState("");
  // Setup Assistant (like setting up a new Mac): hello → email →
  // computer account → appearance → wallpaper → done.
  const [setupStep, setSetupStep] = useState(0);
  const [accountName, setAccountName] = useState("");
  const [accountNameTouched, setAccountNameTouched] = useState(false);
  const [setupAppearance, setSetupAppearance] = useState<
    "light" | "dark" | "auto"
  >("dark");
  const [setupWallpaper, setSetupWallpaper] = useState("golden-gate");
  const [setupAccent, setSetupAccent] = useState("#b5654a");

  const startSetup = () => {
    loginTouchedRef.current = true;
    setError("");
    setSetupStep(0);
    setMode("setup");
  };
  const [shake, setShake] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  const setLoginError = (message: string) => {
    setError(message);
    setPassword("");
    setShake(true);
    setTimeout(() => setShake(false), 450);
  };

  const ownerNeedsPasswordSetup = Boolean(
    selected?.isOwner && !selected.hasPassword,
  );
  const needsPassword =
    (Boolean(selected?.hasPassword) || ownerNeedsPasswordSetup) &&
    (reason === "boot" || reason === "logout" || requirePasswordOnWake);

  const finishSignIn = async (accountEmail: string, accountPassword: string) => {
    const res = await api.signIn({
      email: accountEmail,
      password: accountPassword,
      remember: false,
    });
    if (!res.ok || !res.account) {
      setLoginError(res.error || "Couldn't sign in. Try again.");
      return;
    }
    setError("");
    await onEnter(res.account, res.token);
  };

  const pickAccount = (account: AccountInfo) => {
    loginTouchedRef.current = true;
    setError("");
    setPassword("");
    if (account.hasPassword || account.isOwner) {
      setSelected(account);
      setMode("password");
      setTimeout(() => passwordRef.current?.focus(), 60);
    } else {
      setBusy(true);
      void finishSignIn(account.id, "")
        .catch(() => setLoginError("Couldn't sign in. Try again."))
        .finally(() => setBusy(false));
    }
  };

  const submitPassword = async () => {
    if (!selected || busy) return;
    if (!needsPassword) {
      setBusy(true);
      try {
        if (
          sessionAccount &&
          selected.id === sessionAccount.id &&
          sessionToken
        ) {
          // Already signed in on this device (lock screen, password
          // not required on wake): click-to-enter.
          await onEnter(selected, sessionToken);
        } else {
          // Remembered account after log out / restart, with no
          // password set: sign in fresh.
          await finishSignIn(selected.id, "");
        }
      } catch {
        setLoginError("Couldn't sign in. Try again.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!password) {
      setLoginError(
        ownerNeedsPasswordSetup
          ? "Set a password for this account to continue."
          : "Enter your password.",
      );
      return;
    }
    if (ownerNeedsPasswordSetup && password !== verify) {
      setLoginError("Those passwords don't match. Try again.");
      return;
    }
    setBusy(true);
    try {
      await finishSignIn(selected.id, password);
    } catch {
      setLoginError("Couldn't check the password. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const submitSignIn = async () => {
    if (busy) return;
    if (!email.trim()) {
      setLoginError("Enter your email.");
      return;
    }
    setBusy(true);
    try {
      await finishSignIn(email.trim(), password);
    } catch {
      setLoginError("Couldn't sign in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const derivedAccountName =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 32) ||
    (email.split("@")[0] ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "")
      .slice(0, 32);
  const effectiveAccountName = accountNameTouched
    ? accountName
    : derivedAccountName;

  // Validates the current Setup Assistant step; returns true to advance.
  const setupContinue = () => {
    setError("");
    if (setupStep === 1) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError("Enter a valid email address.");
        return;
      }
    }
    if (setupStep === 2) {
      if (!name.trim()) {
        setError("Enter your full name.");
        return;
      }
      if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(effectiveAccountName)) {
        setError(
          "Account name can use lowercase letters, numbers, dots, dashes, and underscores.",
        );
        return;
      }
      if (password.length < 4) {
        setError("Choose a password of at least 4 characters.");
        return;
      }
      if (password !== verify) {
        setError("Passwords don't match.");
        return;
      }
    }
    setSetupStep((s) => Math.min(s + 1, 5));
  };

  const finishSetup = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.createAccount({
        name: name.trim(),
        email: email.trim(),
        password,
        accountName: effectiveAccountName || undefined,
        appearance: setupAppearance,
        wallpaper: setupWallpaper as
          | "golden-gate"
          | "forest"
          | "sequoia"
          | "sonoma"
          | "dune"
          | "slate"
          | "aurora"
          | "meadow"
          | "graphite",
        accent: setupAccent as
          | "#b5654a"
          | "#0a84ff"
          | "#30b0c7"
          | "#34c759"
          | "#a2845e"
          | "#5a7d6a"
          | "#ff9f0a"
          | "#ff453a"
          | "#bf5af2"
          | "#8e8e93",
        remember: false,
      });
      if (!res.ok || !res.account) {
        setError(res.error || "Couldn't create the account. Try again.");
        // An email that's already taken sends them back to the email step.
        if (/already exists/i.test(res.error)) setSetupStep(1);
        return;
      }
      setError("");
      await onEnter(res.account, res.token);
    } catch {
      setError("Couldn't create the account. Check the email and try again.");
    } finally {
      setBusy(false);
    }
  };

  const avatar = (account: AccountInfo, size: number) => {
    const palettes = [
      "from-[#6b8f7a] via-[#44634f] to-[#22392f]",
      "from-[#7a6a53] via-[#57482f] to-[#33291a]",
      "from-[#5a7d8f] via-[#3d5a6b] to-[#22333d]",
      "from-[#8f6b5a] via-[#6b4a3d] to-[#3d2a22]",
      "from-[#6b7a8f] via-[#47576b] to-[#28323d]",
    ];
    let hash = 0;
    for (const ch of account.id) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
    return (
      <span
        aria-hidden
        className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br font-semibold text-white shadow-[0_18px_44px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.4),inset_0_-18px_30px_rgba(0,0,0,0.35)] ring-1 ring-white/50 ${palettes[hash % palettes.length]}`}
        style={{ width: size, height: size, fontSize: size * 0.42 }}
      >
        <span aria-hidden className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/28 to-transparent" />
        <span className="relative">{account.name[0]?.toUpperCase() ?? "?"}</span>
      </span>
    );
  };

  const fieldClass =
    "h-[34px] w-full rounded-full bg-white/25 px-4 text-center text-[13.5px] text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.4),0_4px_18px_rgba(0,0,0,0.25)] placeholder-white/80 outline-none backdrop-blur-2xl transition focus:bg-white/35 focus:shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.55),0_0_0_3px_rgba(255,255,255,0.22)]";
  const primaryBtn =
    "h-[38px] w-full rounded-full bg-white/90 text-[14px] font-semibold text-black shadow-[0_6px_20px_rgba(0,0,0,0.35)] backdrop-blur-xl transition hover:bg-white active:scale-[0.98] disabled:opacity-50";
  const ghostBtn =
    "rounded-full bg-white/20 px-4 py-2 text-[13px] font-medium text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.3)] backdrop-blur-xl transition hover:bg-white/32 active:scale-[0.98] disabled:opacity-50";

  if (mode === "setup") {
    const setupField =
      "h-10 w-full rounded-lg bg-black/[0.06] px-3 text-[14px] text-[#1c1c1e] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.12)] outline-none transition placeholder:text-[#8e8e93] focus:bg-white focus:shadow-[0_0_0_3px_rgba(10,132,255,0.45)]";
    const setupLabel = "mb-1 block text-[13px] font-medium text-[#3a3a3c]";
    const stepTitles = [
      "Hello",
      "Your Email",
      "Create a Computer Account",
      "Appearance",
      "Wallpaper",
      "You're All Set",
    ];
    return (
      <div className="absolute inset-0 overflow-y-auto text-[#1c1c1e]">
        <div className="absolute inset-0 bg-black/25 backdrop-blur-[6px]" />
        <div className="relative flex min-h-full items-center justify-center px-4 py-8">
          <div className="mac-window w-full max-w-[580px] rounded-[18px] bg-[#f5f5f7]/95 shadow-[0_34px_90px_rgba(0,0,0,0.55)] backdrop-blur-2xl">
            <div className="px-6 pb-6 pt-8 sm:px-10">
              {setupStep === 0 ? (
                <div className="flex flex-col items-center text-center">
                  <AppleLogo size={54} />
                  <p className="mt-5 text-[44px] font-bold leading-none tracking-tight">
                    Hello
                  </p>
                  <p className="mt-4 max-w-sm text-[14px] leading-relaxed text-[#6e6e73]">
                    Welcome to Mac-and-chOS. Let's set up your account —
                    your email, name, and password, then how your desktop
                    looks. Your files and settings will be yours alone.
                  </p>
                </div>
              ) : (
                <>
                  <h2 className="text-center text-[24px] font-bold tracking-tight">
                    {stepTitles[setupStep]}
                  </h2>

                  {setupStep === 1 && (
                    <div className="mx-auto mt-5 max-w-sm">
                      <p className="mb-4 text-center text-[13.5px] leading-relaxed text-[#6e6e73]">
                        This is the email you'll sign in with on this
                        Mac-and-chOS. It's your own local account — not
                        your Apple ID or Google account, and no email is
                        sent.
                      </p>
                      <label className={setupLabel} htmlFor="setup-email">
                        Email
                      </label>
                      <input
                        {...FIELDS.createAccount.email}
                        id="setup-email"
                        aria-label="Email"
                        type="email"
                        autoComplete="email"
                        autoFocus
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setError("");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") setupContinue();
                        }}
                        placeholder="you@example.com"
                        className={setupField}
                      />
                    </div>
                  )}

                  {setupStep === 2 && (
                    <div className="mx-auto mt-5 grid max-w-md gap-3.5">
                      <p className="text-center text-[13.5px] leading-relaxed text-[#6e6e73]">
                        This account is how you'll log in to this
                        Mac-and-chOS.
                      </p>
                      <div>
                        <label className={setupLabel} htmlFor="setup-name">
                          Full name
                        </label>
                        <input
                          {...FIELDS.createAccount.name}
                          id="setup-name"
                          aria-label="Full name"
                          autoComplete="name"
                          autoFocus
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            setError("");
                          }}
                          placeholder="Your name"
                          className={setupField}
                        />
                      </div>
                      <div>
                        <label
                          className={setupLabel}
                          htmlFor="setup-account-name"
                        >
                          Account name
                        </label>
                        <input
                          {...FIELDS.createAccount.accountName}
                          id="setup-account-name"
                          aria-label="Account name"
                          autoComplete="username"
                          value={effectiveAccountName}
                          onChange={(e) => {
                            setAccountNameTouched(true);
                            setAccountName(
                              e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9._-]/g, "")
                                .slice(0, 32),
                            );
                            setError("");
                          }}
                          placeholder="accountname"
                          className={setupField}
                        />
                        <p className="mt-1 text-[12px] text-[#6e6e73]">
                          Your home folder will be{" "}
                          <span className="font-mono">
                            /Users/{effectiveAccountName || "…"}
                          </span>
                        </p>
                      </div>
                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <div>
                          <label
                            className={setupLabel}
                            htmlFor="setup-password"
                          >
                            Password
                          </label>
                          <input
                            {...FIELDS.createAccount.password}
                            id="setup-password"
                            aria-label="Password"
                            type="password"
                            autoComplete="new-password"
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              setError("");
                            }}
                            placeholder="Password"
                            className={setupField}
                          />
                        </div>
                        <div>
                          <label className={setupLabel} htmlFor="setup-verify">
                            Verify
                          </label>
                          <input
                            {...FIELDS.createAccount.password}
                            id="setup-verify"
                            aria-label="Verify password"
                            type="password"
                            autoComplete="new-password"
                            value={verify}
                            onChange={(e) => {
                              setVerify(e.target.value);
                              setError("");
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") setupContinue();
                            }}
                            placeholder="Verify password"
                            className={setupField}
                          />
                        </div>
                      </div>
                      <p className="text-[12px] leading-relaxed text-[#6e6e73]">
                        You'll enter this password at the login screen.
                        It's stored only as a scrambled hash — keep it
                        somewhere safe.
                      </p>
                    </div>
                  )}

                  {setupStep === 3 && (
                    <div className="mt-5">
                      <p className="mb-4 text-center text-[13.5px] text-[#6e6e73]">
                        Choose how your desktop looks. You can change this
                        anytime in System Settings.
                      </p>
                      <div className="grid grid-cols-3 gap-3">
                        {(
                          [
                            ["light", "Light"],
                            ["dark", "Dark"],
                            ["auto", "Auto"],
                          ] as const
                        ).map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            aria-label={`${label} appearance`}
                            aria-pressed={setupAppearance === value}
                            onClick={() => setSetupAppearance(value)}
                            className="flex flex-col items-center gap-2"
                          >
                            <span
                              className={`relative block h-[86px] w-full overflow-hidden rounded-xl shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.15)] ${
                                setupAppearance === value
                                  ? "ring-[3px] ring-[#0a84ff]"
                                  : ""
                              }`}
                            >
                              {value !== "auto" ? (
                                <span
                                  className={`absolute inset-0 ${
                                    value === "dark"
                                      ? "bg-[#26262a]"
                                      : "bg-[#f5f5f7]"
                                  }`}
                                >
                                  <span
                                    className={`absolute left-2.5 top-2.5 h-2 w-10 rounded-full ${
                                      value === "dark"
                                        ? "bg-white/70"
                                        : "bg-black/60"
                                    }`}
                                  />
                                  <span
                                    className={`absolute left-2.5 top-6 h-1.5 w-16 rounded-full ${
                                      value === "dark"
                                        ? "bg-white/35"
                                        : "bg-black/30"
                                    }`}
                                  />
                                  <span
                                    className="absolute bottom-2.5 left-2.5 h-4 w-14 rounded-md"
                                    style={{ background: setupAccent }}
                                  />
                                </span>
                              ) : (
                                <>
                                  <span className="absolute inset-y-0 left-0 w-1/2 bg-[#f5f5f7]" />
                                  <span className="absolute inset-y-0 right-0 w-1/2 bg-[#26262a]" />
                                  <span className="absolute bottom-2.5 left-2.5 h-4 w-14 rounded-md" style={{ background: setupAccent }} />
                                </>
                              )}
                            </span>
                            <span className="text-[13px] font-medium">
                              {label}
                            </span>
                          </button>
                        ))}
                      </div>
                      <p className="mb-2 mt-5 text-center text-[13px] font-medium text-[#3a3a3c]">
                        Accent color
                      </p>
                      <div className="flex flex-wrap justify-center gap-2.5">
                        {ACCENTS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            aria-label={`Accent color ${c}`}
                            aria-pressed={setupAccent === c}
                            onClick={() => setSetupAccent(c)}
                            className={`h-8 w-8 rounded-full shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.15)] ${
                              setupAccent === c
                                ? "ring-2 ring-[#0a84ff] ring-offset-2 ring-offset-[#f5f5f7]"
                                : ""
                            }`}
                            style={{ background: c }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {setupStep === 4 && (
                    <div className="mt-5">
                      <p className="mb-4 text-center text-[13.5px] text-[#6e6e73]">
                        Pick a wallpaper for your desktop and login screen.
                      </p>
                      <div className="grid grid-cols-3 gap-3">
                        {WALLPAPERS.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            aria-label={`${w.name} wallpaper`}
                            aria-pressed={setupWallpaper === w.id}
                            onClick={() => setSetupWallpaper(w.id)}
                            className="flex flex-col items-center gap-1.5"
                          >
                            <span
                              className={`block h-[64px] w-full rounded-xl shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] ${
                                setupWallpaper === w.id
                                  ? "ring-[3px] ring-[#0a84ff]"
                                  : ""
                              }`}
                              style={{ background: w.css }}
                            />
                            <span className="text-[12px] font-medium">
                              {w.name}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {setupStep === 5 && (
                    <div className="mx-auto mt-5 max-w-sm">
                      <div
                        className="mb-4 h-[120px] overflow-hidden rounded-2xl shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)]"
                        style={{ background: wallpaperCss(setupWallpaper) }}
                      >
                        <div
                          className={`m-3 w-40 rounded-lg p-2.5 shadow-lg ${
                            setupAppearance === "light"
                              ? "bg-[#f5f5f7] text-[#1c1c1e]"
                              : "bg-[#26262a] text-white"
                          }`}
                        >
                          <p className="truncate text-[13px] font-semibold">
                            {name.trim() || "Your name"}
                          </p>
                          <p className="truncate text-[11px] opacity-70">
                            {email.trim()}
                          </p>
                          <span
                            className="mt-2 block h-1.5 w-16 rounded-full"
                            style={{ background: setupAccent }}
                          />
                        </div>
                      </div>
                      <dl className="grid gap-2 text-[13.5px]">
                        {[
                          ["Name", name.trim()],
                          ["Email", email.trim()],
                          ["Account name", effectiveAccountName],
                          [
                            "Appearance",
                            setupAppearance[0]?.toUpperCase() +
                              setupAppearance.slice(1),
                          ],
                          [
                            "Wallpaper",
                            WALLPAPERS.find((w) => w.id === setupWallpaper)
                              ?.name ?? setupWallpaper,
                          ],
                        ].map(([k, v]) => (
                          <div
                            key={k}
                            className="flex items-baseline justify-between gap-4 border-b border-black/[0.06] pb-2"
                          >
                            <dt className="text-[#6e6e73]">{k}</dt>
                            <dd className="min-w-0 truncate font-medium">
                              {v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <p className="mt-4 text-center text-[12.5px] leading-relaxed text-[#6e6e73]">
                        Your desktop, files, and settings are yours alone —
                        nobody else signs in as you. Mac-and-chOS always
                        starts signed out at the login screen.
                      </p>
                    </div>
                  )}
                </>
              )}

              {error && (
                <p
                  role="alert"
                  className="mt-4 text-center text-[13px] font-medium text-[#d70015]"
                >
                  {error}
                </p>
              )}

              <div className="mt-7 flex items-center justify-between">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    if (setupStep === 0) setMode("pick");
                    else setSetupStep((s) => s - 1);
                  }}
                  className="rounded-lg bg-black/[0.07] px-4 py-1.5 text-[13.5px] font-medium transition hover:bg-black/[0.12] active:scale-[0.98] disabled:opacity-50"
                >
                  Back
                </button>
                <div
                  className="flex gap-1.5"
                  aria-label={`Step ${setupStep + 1} of 6`}
                >
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <span
                      key={i}
                      className={`h-[7px] w-[7px] rounded-full ${
                        i === setupStep ? "bg-[#0a84ff]" : "bg-black/20"
                      }`}
                    />
                  ))}
                </div>
                {setupStep < 5 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={setupContinue}
                    className="rounded-lg bg-[#0a84ff] px-5 py-1.5 text-[13.5px] font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void finishSetup()}
                    className="rounded-lg bg-[#0a84ff] px-5 py-1.5 text-[13.5px] font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                  >
                    {busy ? "Setting up…" : "Get Started"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex flex-col items-center overflow-y-auto text-white">
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/5 to-black/50" />
      <button
        type="button"
        aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
        title={isFullscreen ? "Exit Full Screen (⌃⌘F)" : "Enter Full Screen (⌃⌘F)"}
        onClick={onToggleFullscreen}
        className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/20 backdrop-blur-md transition hover:bg-white/35"
      >
        {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
      </button>
      <div className="relative mt-[6vh] shrink-0 text-center [text-shadow:0_2px_18px_rgba(0,0,0,0.45)]">
        <p className="text-[20px] font-medium tracking-tight text-white/95">
          {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        </p>
        <p className="text-[92px] font-semibold leading-[1.02] tracking-[-0.02em]">
          {now
            .toLocaleTimeString("en-US", {
              hour: "numeric",
              minute: "2-digit",
              hour12: !clock24,
            })
            .replace(/\s?[AP]M/i, "")}
        </p>
      </div>

      <div className="relative mt-auto flex w-full flex-col items-center px-4 pb-[6vh] pt-6">
        {mode === "pick" && (
          <>
            <p className="text-[21px] font-semibold [text-shadow:0_1px_10px_rgba(0,0,0,0.55)]">
              Who's using this Mac?
            </p>
            <p className="mb-5 mt-1 max-w-md text-center text-[13px] text-white/80 [text-shadow:0_1px_8px_rgba(0,0,0,0.6)]">
              Nobody is signed in. Pick your account and enter its
              password, sign in with your own email, or set up a new
              account like a new Mac.
            </p>
            <div className="flex max-w-2xl flex-wrap items-start justify-center gap-5">
              {accounts.map((account) => (
                <button
                  key={account.id}
                  type="button"
                  aria-label={`Sign in as ${account.name}`}
                  disabled={busy}
                  onClick={() => pickAccount(account)}
                  className="group flex w-32 flex-col items-center gap-2 disabled:opacity-50"
                >
                  <span className="transition group-hover:scale-[1.04] group-active:scale-[0.98]">
                    {avatar(account, 84)}
                  </span>
                  <span className="max-w-full truncate text-[15px] font-semibold [text-shadow:0_1px_8px_rgba(0,0,0,0.6)]">
                    {account.name}
                  </span>
                </button>
              ))}
            </div>
            {error && (
              <p role="alert" className="mt-4 px-8 text-center text-[12.5px] font-medium text-white drop-shadow">
                {error}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                className={ghostBtn}
                onClick={() => {
                  loginTouchedRef.current = true;
                  setError("");
                  setMode("signin");
                }}
              >
                Sign in with your email
              </button>
              <button
                type="button"
                className={ghostBtn}
                onClick={startSetup}
              >
                Set up a new account
              </button>
            </div>
          </>
        )}

        {mode === "password" && selected && (
          <>
            <button
              type="button"
              aria-label={`Log in as ${selected.name}`}
              disabled={busy}
              onClick={() => {
                if (needsPassword) passwordRef.current?.focus();
                else void submitPassword();
              }}
              className="transition hover:scale-[1.04] active:scale-[0.98] disabled:opacity-50"
            >
              {avatar(selected, 96)}
            </button>
            <p className="mt-4 text-[28px] font-semibold tracking-tight [text-shadow:0_1px_12px_rgba(0,0,0,0.55)]">
              {selected.name}
            </p>
            {reason !== "lock" && reason !== "sleep" && (
              <p className="mt-1 text-[12.5px] font-medium text-white/80 [text-shadow:0_1px_8px_rgba(0,0,0,0.6)]">
                {ownerNeedsPasswordSetup
                  ? "Set a password for this account to continue — it is never entered without one."
                  : needsPassword
                    ? "Enter your password to sign in."
                    : "Click your picture to sign in."}
              </p>
            )}
            <div className="mb-3.5" />
            {needsPassword ? (
              <form
                className={`flex w-[240px] max-w-[86vw] items-center gap-2 ${ownerNeedsPasswordSetup ? "w-[280px] flex-col items-stretch" : ""} ${shake ? "mac-shake" : ""}`}
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitPassword();
                }}
              >
                <input
                  {...FIELDS.signIn.password}
                  ref={passwordRef}
                  aria-label="Password"
                  type="password"
                  autoComplete={ownerNeedsPasswordSetup ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError("");
                  }}
                  placeholder={ownerNeedsPasswordSetup ? "Set a password" : "Enter Password"}
                  autoFocus
                  className={fieldClass}
                />
                {ownerNeedsPasswordSetup && (
                  <input
                    aria-label="Verify password"
                    type="password"
                    autoComplete="new-password"
                    value={verify}
                    onChange={(e) => {
                      setVerify(e.target.value);
                      setError("");
                    }}
                    placeholder="Verify password"
                    className={fieldClass}
                  />
                )}
                <button
                  type="submit"
                  aria-label={ownerNeedsPasswordSetup ? "Set password and sign in" : "Log in"}
                  disabled={busy}
                  className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white/25 text-[16px] shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.4),0_4px_18px_rgba(0,0,0,0.25)] backdrop-blur-2xl transition hover:bg-white/40 active:scale-95 disabled:opacity-50"
                >
                  {busy ? "…" : "→"}
                </button>
              </form>
            ) : (
              <p className="text-[12.5px] text-white/80 [text-shadow:0_1px_8px_rgba(0,0,0,0.6)]">
                No password is set for this account — set one in System Settings › Users & Groups.
              </p>
            )}
            {error && (
              <p role="alert" className="mt-2.5 px-8 text-center text-[12.5px] font-medium text-white drop-shadow">
                {error}
              </p>
            )}
            <button
              type="button"
              className="mt-4 text-[13px] font-medium text-white/85 underline-offset-4 [text-shadow:0_1px_8px_rgba(0,0,0,0.6)] hover:underline"
              onClick={() => {
                loginTouchedRef.current = true;
                setError("");
                setPassword("");
                setSelected(null);
                setMode("pick");
              }}
            >
              Switch account
            </button>
          </>
        )}

        {mode === "signin" && (
          <form
            className={`flex w-[300px] max-w-[88vw] flex-col gap-2.5 ${shake ? "mac-shake" : ""}`}
            onSubmit={(e) => {
              e.preventDefault();
              void submitSignIn();
            }}
          >
            <p className="mb-1 text-center text-[21px] font-semibold [text-shadow:0_1px_10px_rgba(0,0,0,0.55)]">
              Sign in
            </p>
            <input
              {...FIELDS.signIn.email}
              aria-label="Email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError("");
              }}
              placeholder="Email"
              autoFocus
              className={fieldClass}
            />
            <input
              {...FIELDS.signIn.password}
              aria-label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError("");
              }}
              placeholder="Password"
              className={fieldClass}
            />
            {error && (
              <p role="alert" className="text-center text-[12.5px] font-medium text-white drop-shadow">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className={primaryBtn}>
              {busy ? "…" : "Sign In"}
            </button>
            <div className="mt-1 flex items-center justify-center gap-5 text-[13px] font-medium">
              <button
                type="button"
                className="text-white/85 underline-offset-4 [text-shadow:0_1px_8px_rgba(0,0,0,0.6)] hover:underline"
                onClick={startSetup}
              >
                Set up a new account
              </button>
              <button
                type="button"
                className="text-white/85 underline-offset-4 [text-shadow:0_1px_8px_rgba(0,0,0,0.6)] hover:underline"
                onClick={() => {
                  loginTouchedRef.current = true;
                  setError("");
                  setMode("pick");
                }}
              >
                All accounts
              </button>
            </div>
          </form>
        )}

        {mode !== "password" && (
          <p className="mt-6 max-w-md px-8 text-center text-[11px] leading-snug text-white/55 [text-shadow:0_1px_6px_rgba(0,0,0,0.6)]">
            Mac-and-chOS runs in your browser — not a real Mac, so native
            Mac apps can't run here. Each account's files and settings are
            its own.
          </p>
        )}
        <div className="mt-8 flex gap-11 text-[12px] font-medium">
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
              className="group flex flex-col items-center gap-1.5 text-white/88 [text-shadow:0_1px_6px_rgba(0,0,0,0.55)] transition hover:text-white"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/22 shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.3)] backdrop-blur-xl transition group-hover:bg-white/35">
                {action === "sleep" ? <Moon size={17} /> : <Power size={17} />}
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
      <span
        className={
          selected
            ? "rounded-[7px] bg-white/25 p-1 ring-1 ring-white/50 backdrop-blur-sm"
            : "p-1"
        }
      >
        {children}
      </span>
      <span
        className={`max-w-full break-words rounded-[5px] px-1.5 py-px text-center text-[12px] font-medium leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85),0_0_6px_rgba(0,0,0,0.45)] ${
          selected ? "bg-[var(--accent)] [text-shadow:none]" : ""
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
  titleIcon,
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
  titleIcon?: ReactNode;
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
      className="flex h-5 w-5 items-center justify-center"
    >
      <span
        className="flex h-3 w-3 items-center justify-center rounded-full text-black/55 shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.35)] transition-[filter] hover:brightness-95 active:brightness-85"
        style={{
          background: active
            ? `linear-gradient(180deg, ${color} 0%, ${color} 100%)`
            : "linear-gradient(180deg,#b8b8bf,#a3a3ab)",
        }}
      >
        <span className="opacity-0 transition-opacity group-hover/lights:opacity-100">
          {glyph}
        </span>
      </span>
    </button>
  );

  return (
    <section
      aria-label={win.title}
      data-active={active ? "true" : "false"}
      className={`mac-window absolute flex flex-col overflow-hidden rounded-[12px] bg-[var(--win-bg)] ${
        win.minimized ? "minimized" : ""
      }`}
      style={{ left: win.x, top: win.y, width: win.w, height: win.h, zIndex: win.z }}
      onPointerDown={onFocus}
    >
      <header
        className={`mac-toolbar flex h-[40px] shrink-0 touch-none items-center gap-1 px-3 ${
          active ? "" : "opacity-75"
        }`}
        onPointerDown={startDrag}
        onDoubleClick={onZoom}
      >
        <div className="group/lights -ml-1 flex items-center gap-0">
          {traffic("Close window", "#ff5f57", <X size={8} strokeWidth={3.2} />, onClose)}
          {traffic("Minimize window", "#febc2e", <Minus size={8} strokeWidth={3.2} />, onMinimize)}
          {traffic("Zoom window", "#28c840", <Plus size={8} strokeWidth={3.2} />, onZoom)}
        </div>
        <span
          className={`pointer-events-none flex flex-1 items-center justify-center gap-1.5 truncate text-center text-[13px] font-semibold tracking-[-0.01em] ${
            active ? "text-[var(--win-text)]" : "text-[var(--win-dim)]"
          }`}
        >
          {titleIcon}
          <span className="truncate">{win.title}</span>
        </span>
        <span className="w-[56px]" />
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
    case "muse":
      return <MuseApp {...props} />;
    case "terminal":
      return <TerminalApp {...props} />;
    case "textedit":
      return <TextEditApp {...props} />;
    case "calculator":
      return <CalculatorApp />;
    case "clock":
      return <ClockApp {...props} />;
    case "settings":
      return <SettingsApp {...props} />;
    case "mail":
      return <MailApp {...props} />;
    case "messages":
      return <MessagesApp {...props} />;
    case "contacts":
      return <ContactsApp {...props} />;
    case "reminders":
      return <RemindersApp {...props} />;
    case "maps":
      return <MapsApp {...props} />;
    case "weather":
      return <WeatherApp {...props} />;
    case "news":
      return <NewsApp {...props} />;
    case "stocks":
      return <StocksApp {...props} />;
    case "podcasts":
      return <PodcastsApp {...props} />;
    case "tv":
      return <TvApp {...props} />;
    case "books":
      return <BooksApp {...props} />;
    case "appstore":
      return <AppStoreApp {...props} />;
    case "facetime":
      return <FaceTimeApp {...props} />;
    case "photobooth":
      return <PhotoBoothApp {...props} />;
    case "preview":
      return <PreviewApp {...props} />;
    case "quicktime":
      return <QuickTimeApp {...props} />;
    case "voicememos":
      return <VoiceMemosApp {...props} />;
    case "freeform":
      return <FreeformApp {...props} />;
    case "chess":
      return <ChessApp {...props} />;
    case "activitymonitor":
      return <ActivityMonitorApp {...props} />;
    case "diskutility":
      return <DiskUtilityApp {...props} />;
    case "timemachine":
      return <TimeMachineApp {...props} />;
    case "findmy":
      return <FindMyApp {...props} />;
    case "mirrored":
      return <LocalAppWindow {...props} />;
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
    setOverlay: (o: "spotlight" | "launchpad" | "control" | "notifications" | "mission" | "siri" | "bluetooth" | "wifi" | null) => void;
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
        { label: "App Store…", action: () => ctx.openApp("appstore") },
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
        { label: "New Finder Window", action: () => ctx.openApp("finder", { path: ctx.os.home, forceNew: true }) },
        { label: "New Folder on Desktop", action: () => ctx.os.createDir(uniquePath(ctx.os.files, `${ctx.os.home}/Desktop`, "untitled folder")) },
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
        { label: "Mission Control", shortcut: "F3", action: () => ctx.setOverlay("mission") },
        { label: "Launchpad", action: () => ctx.setOverlay("launchpad") },
        { label: "Siri — Call Raven", action: () => ctx.setOverlay("siri") },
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
        { label: "Welcome to Mac-and-chOS", action: () => ctx.os.openFile(`${ctx.os.home}/Desktop/Welcome.txt`) },
        { label: "Keyboard Shortcuts", action: () => ctx.os.openFile(`${ctx.os.home}/Documents/Keyboard Shortcuts.txt`) },
        { separator: true, label: "" },
        { label: "About Mac-and-chOS", action: () => ctx.openApp("settings", { pane: "general" }) },
      ];
    default:
      return [];
  }
}

// macOS-style battery: outline + nub, fill proportional to the real
// level, red when low, bolt while charging.
function BatteryGlyph({ level, charging }: { level: number; charging: boolean }) {
  const fillW = Math.max(1.5, (Math.min(100, Math.max(0, level)) / 100) * 17);
  const color = charging ? "#30d158" : level <= 20 ? "#ff453a" : "currentColor";
  return (
    <svg width="27" height="13" viewBox="0 0 27 13" aria-hidden>
      <rect x="0.7" y="0.7" width="21.6" height="11.6" rx="3.4" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.1" />
      <path d="M24.6 4.2v4.6a2.6 2.6 0 0 0 0-4.6Z" fill="currentColor" fillOpacity="0.45" />
      <rect x="2.3" y="2.3" width={fillW} height="8.4" rx="2" fill={color} />
      {charging && (
        <path d="M13.4 1.6 9.2 7h2.9l-1.2 4.4L15.4 6h-3l1-4.4Z" fill="#fff" stroke="rgba(0,0,0,0.25)" strokeWidth="0.5" />
      )}
    </svg>
  );
}

// The real Control Center menu-bar glyph: two horizontal pill toggles.
function ControlCenterGlyph() {
  return (
    <svg width="17" height="15" viewBox="0 0 17 15" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="1" y="1.6" width="15" height="4.6" rx="2.3" />
      <circle cx="11.6" cy="3.9" r="1.55" fill="currentColor" stroke="none" />
      <rect x="1" y="8.8" width="15" height="4.6" rx="2.3" />
      <circle cx="5.4" cy="11.1" r="1.55" fill="currentColor" stroke="none" />
    </svg>
  );
}

// Menu-bar status menus, like real macOS: the Bluetooth icon opens
// the Bluetooth menu (paired devices, on/off, Bluetooth Settings…),
// the Wi-Fi icon opens the Wi-Fi menu (current + other networks,
// on/off, Wi-Fi Settings…), and only the toggles icon opens Control
// Center. Both menus read/write the same live shared state as
// Control Center and System Settings (os.settings via the shared
// BluetoothDevices / WifiNetworks lists).
function StatusPowerSwitch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[27px] w-[47px] shrink-0 rounded-full shadow-[inset_0_1px_3px_rgba(0,0,0,0.18)] transition-colors duration-200 ${
        checked ? "bg-[#34c759]" : "bg-black/25 dark:bg-white/25"
      }`}
    >
      <span
        className="absolute top-[2px] h-[23px] w-[23px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.28)] transition-all duration-200"
        style={{ left: checked ? 22 : 2 }}
      />
    </button>
  );
}

function StatusMenuShell({
  label,
  mobileClass,
  children,
}: {
  label: string;
  mobileClass: string;
  children: ReactNode;
}) {
  return (
    <div
      role="menu"
      aria-label={label}
      className={`mac-menu fixed z-[220] max-h-[calc(100dvh-96px)] w-[min(332px,94vw)] overflow-y-auto p-2 text-left text-[13px] sm:absolute sm:right-0 sm:top-[32px] ${mobileClass}`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

function BluetoothStatusMenu({
  os,
  mobileClass,
  onOpenSettings,
}: {
  os: OS;
  mobileClass: string;
  onOpenSettings: (pane: string) => void;
}) {
  const on = (os.settings["bluetooth"] ?? "on") === "on";
  const [powerNote, setPowerNote] = useState("");
  return (
    <StatusMenuShell label="Bluetooth menu" mobileClass={mobileClass}>
      <div className="flex items-center gap-3 px-2.5 py-1.5">
        <p className="text-[14px] font-semibold">Bluetooth</p>
        <span className="flex-1" />
        <StatusPowerSwitch
          label="Bluetooth"
          checked={on}
          onChange={(next) => {
            setPowerNote("");
            void setBluetoothPower(os, next).then((res) => {
              if (!res.ok) setPowerNote(res.error ?? "");
            });
          }}
        />
      </div>
      <div className="mx-2.5 my-1 h-px bg-black/10 dark:bg-white/15" />
      <div className="px-2.5 pb-1">
        <BluetoothDevices os={os} variant="menu" />
        {powerNote && (
          <p role="status" className="mt-2 text-[12px] leading-snug opacity-70">
            {powerNote}
          </p>
        )}
      </div>
      <div className="mx-2.5 my-1 h-px bg-black/10 dark:bg-white/15" />
      <MenuItem
        label="Bluetooth Settings…"
        onClick={() => onOpenSettings("bluetooth")}
      />
    </StatusMenuShell>
  );
}

function WifiStatusMenu({
  os,
  mobileClass,
  onOpenSettings,
}: {
  os: OS;
  mobileClass: string;
  onOpenSettings: (pane: string) => void;
}) {
  const on = (os.settings["wifi"] ?? "on") === "on";
  const [powerNote, setPowerNote] = useState("");
  return (
    <StatusMenuShell label="Wi-Fi menu" mobileClass={mobileClass}>
      <div className="flex items-center gap-3 px-2.5 py-1.5">
        <p className="text-[14px] font-semibold">Wi-Fi</p>
        <span className="flex-1" />
        <StatusPowerSwitch
          label="Wi-Fi"
          checked={on}
          onChange={(next) => {
            setPowerNote("");
            void setWifiPower(os, next).then((res) => {
              if (!res.ok) setPowerNote(res.error ?? "");
            });
          }}
        />
      </div>
      <div className="mx-2.5 my-1 h-px bg-black/10 dark:bg-white/15" />
      <div className="px-2.5 pb-1">
        <WifiNetworks os={os} variant="menu" />
        {powerNote && (
          <p role="status" className="mt-2 text-[12px] leading-snug opacity-70">
            {powerNote}
          </p>
        )}
      </div>
      <div className="mx-2.5 my-1 h-px bg-black/10 dark:bg-white/15" />
      <MenuItem label="Wi-Fi Settings…" onClick={() => onOpenSettings("wifi")} />
    </StatusMenuShell>
  );
}

function MenuBar({
  os,
  dark,
  activeApp,
  now,
  battery,
  wifiOn,
  wifiNetwork,
  bluetoothOn,
  bluetoothName,
  focusOn,
  clock24,
  showWifi,
  showBattery,
  showSpotlight,
  showBluetooth,
  showFocus,
  openMenu,
  setOpenMenu,
  isFullscreen,
  onToggleFullscreen,
  statusMenu,
  controlOpen,
  onBluetooth,
  onWifi,
  onOpenSettings,
  onSpotlight,
  onSiri,
  onControl,
  onNotifications,
  menuItems,
}: {
  os: OS;
  dark: boolean;
  activeApp: AppId;
  now: Date;
  battery: { level: number; charging: boolean } | null;
  wifiOn: boolean;
  wifiNetwork: string;
  bluetoothOn: boolean;
  bluetoothName: string;
  focusOn: boolean;
  clock24: boolean;
  showWifi: boolean;
  showBattery: boolean;
  showSpotlight: boolean;
  showBluetooth: boolean;
  showFocus: boolean;
  openMenu: string | null;
  setOpenMenu: (m: string | null) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  statusMenu: "bluetooth" | "wifi" | null;
  controlOpen: boolean;
  onBluetooth: () => void;
  onWifi: () => void;
  onOpenSettings: (pane: string) => void;
  onSpotlight: () => void;
  onSiri: () => void;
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
        className={`flex h-[26px] items-center rounded-[5px] px-2.5 text-[13px] leading-none ${
          bold ? "font-semibold" : "font-normal"
        } ${
          openMenu === name
            ? dark
              ? "bg-white/28"
              : "bg-black/14"
            : dark
              ? "hover:bg-white/14"
              : "hover:bg-black/8"
        }`}
      >
        {label}
      </button>
      {openMenu === name && (
        <div className="mac-menu absolute left-0 top-[31px] z-[220] w-[264px] p-[5px] text-[13px]">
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
      className={`mac-menubar absolute inset-x-0 top-0 z-[150] flex items-center gap-px px-2.5 pt-safe ${text} ${
        dark ? "mac-menubar-dark" : "mac-menubar-light"
      }`}
      style={{ height: "calc(29px + env(safe-area-inset-top, 0px))" }}
    >
      {barBtn("apple", <AppleLogo size={16} />)}
      {barBtn("app", appMeta(activeApp).name, true)}
      <div className="hidden sm:contents">
        {MENU_NAMES.map((m) => barBtn(m, m))}
      </div>
      <span className="flex-1" />
      {focusOn && showFocus && (
        <button
          type="button"
          aria-label="Focus on — open Control Center"
          title="Focus is on — notifications are silenced"
          onClick={(e) => { e.stopPropagation(); onControl(); }}
          className={`flex h-[26px] items-center rounded-[5px] px-1.5 ${dark ? "hover:bg-white/14" : "hover:bg-black/8"}`}
        >
          <Moon size={14} fill="currentColor" strokeWidth={1.6} />
        </button>
      )}
      {battery && (
        <button
          type="button"
          aria-label={`Battery ${battery.level}%${battery.charging ? ", charging" : ""} — open Control Center`}
          title={`Battery: ${battery.level}%${battery.charging ? " (charging)" : ""}`}
          onClick={(e) => { e.stopPropagation(); onControl(); }}
          className={`hidden items-center gap-1.5 rounded-[5px] px-1.5 text-[12.5px] tabular-nums md:flex ${dark ? "hover:bg-white/14" : "hover:bg-black/8"}`}
        >
          {showBattery && `${battery.level}%`}
          <BatteryGlyph level={battery.level} charging={battery.charging} />
        </button>
      )}
      {showBluetooth && (
        <div className="relative hidden sm:block" data-status-menu-root="bluetooth">
          <button
            type="button"
            aria-label={
              bluetoothOn
                ? bluetoothName
                  ? `Bluetooth on, connected to ${bluetoothName} — Bluetooth menu`
                  : "Bluetooth on — Bluetooth menu"
                : "Bluetooth off — Bluetooth menu"
            }
            aria-haspopup="menu"
            aria-expanded={statusMenu === "bluetooth"}
            title={
              bluetoothOn
                ? bluetoothName
                  ? `Bluetooth: ${bluetoothName}`
                  : "Bluetooth: On"
                : "Bluetooth: Off"
            }
            onClick={(e) => { e.stopPropagation(); onBluetooth(); }}
            onMouseEnter={() => {
              if (statusMenu && statusMenu !== "bluetooth") onBluetooth();
            }}
            className={`flex h-[26px] items-center rounded-[5px] px-1.5 ${bluetoothOn ? "" : "opacity-45"} ${
              statusMenu === "bluetooth"
                ? dark ? "bg-white/28" : "bg-black/14"
                : dark ? "hover:bg-white/14" : "hover:bg-black/8"
            }`}
          >
            <Bluetooth size={15} strokeWidth={2.1} />
          </button>
          {statusMenu === "bluetooth" && (
            <BluetoothStatusMenu
              os={os}
              mobileClass={isFullscreen ? "right-2.5 top-[37px]" : "right-[22px] top-[49px]"}
              onOpenSettings={onOpenSettings}
            />
          )}
        </div>
      )}
      {showWifi && (
        <div className="relative" data-status-menu-root="wifi">
          <button
            type="button"
            aria-label={
              wifiOn
                ? wifiNetwork
                  ? `Wi-Fi on, connected to ${wifiNetwork} — Wi-Fi menu`
                  : "Wi-Fi on, not connected — Wi-Fi menu"
                : "Wi-Fi off — Wi-Fi menu"
            }
            aria-haspopup="menu"
            aria-expanded={statusMenu === "wifi"}
            title={wifiOn ? (wifiNetwork ? `Wi-Fi: ${wifiNetwork}` : "Wi-Fi: Not connected") : "Wi-Fi: Off"}
            onClick={(e) => { e.stopPropagation(); onWifi(); }}
            onMouseEnter={() => {
              if (statusMenu && statusMenu !== "wifi") onWifi();
            }}
            className={`flex h-[26px] items-center rounded-[5px] px-1.5 ${wifiOn ? "" : "opacity-45"} ${
              statusMenu === "wifi"
                ? dark ? "bg-white/28" : "bg-black/14"
                : dark ? "hover:bg-white/14" : "hover:bg-black/8"
            }`}
          >
            {wifiOn ? <Wifi size={16} strokeWidth={2.1} /> : <WifiOff size={16} strokeWidth={2.1} />}
          </button>
          {statusMenu === "wifi" && (
            <WifiStatusMenu
              os={os}
              mobileClass={isFullscreen ? "right-2.5 top-[37px]" : "right-[22px] top-[49px]"}
              onOpenSettings={onOpenSettings}
            />
          )}
        </div>
      )}
      <button
        type="button"
        aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
        aria-pressed={isFullscreen}
        title={isFullscreen ? "Exit Full Screen (⌃⌘F)" : "Enter Full Screen (⌃⌘F)"}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFullscreen();
        }}
        className={`flex h-[26px] min-w-[34px] items-center justify-center rounded-[5px] px-2 ${
          isFullscreen
            ? dark ? "bg-white/28" : "bg-black/14"
            : dark ? "hover:bg-white/14" : "hover:bg-black/8"
        }`}
      >
        {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
      </button>
      <button
        type="button"
        aria-label="Control Center"
        aria-haspopup="dialog"
        aria-expanded={controlOpen}
        title="Control Center"
        onClick={(e) => {
          e.stopPropagation();
          onControl();
        }}
        className={`flex h-[26px] items-center rounded-[5px] px-2 ${
          controlOpen
            ? dark ? "bg-white/28" : "bg-black/14"
            : dark ? "hover:bg-white/14" : "hover:bg-black/8"
        }`}
      >
        <ControlCenterGlyph />
      </button>
      {showSpotlight && (
        <button
          type="button"
          aria-label="Spotlight search"
          onClick={(e) => {
            e.stopPropagation();
            onSpotlight();
          }}
          className={`flex h-[26px] items-center rounded-[5px] px-2 ${dark ? "hover:bg-white/14" : "hover:bg-black/8"}`}
        >
          <Search size={15} strokeWidth={2.3} />
        </button>
      )}
      <button
        type="button"
        aria-label="Siri — call Raven"
        title="Siri — call Raven (no video)"
        onClick={(e) => {
          e.stopPropagation();
          onSiri();
        }}
        className={`flex h-[26px] items-center rounded-[5px] px-1.5 ${dark ? "hover:bg-white/14" : "hover:bg-black/8"}`}
      >
        <SiriOrb size={18} />
      </button>
      <button
        type="button"
        aria-label="Date, time, and notifications"
        onClick={(e) => {
          e.stopPropagation();
          onNotifications();
        }}
        className={`flex h-[26px] items-center whitespace-nowrap rounded-[5px] px-2 text-[13px] tabular-nums ${dark ? "hover:bg-white/14" : "hover:bg-black/8"}`}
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
  running,
  full,
  vertical,
  dockPos,
  magnify,
  iconRef,
  onClick,
}: {
  app: AppId;
  baseSize: number;
  running: boolean;
  full?: boolean;
  vertical?: boolean;
  dockPos?: string;
  magnify?: boolean;
  iconRef?: (el: HTMLElement | null) => void;
  onClick: () => void;
}) {
  const [tip, setTip] = useState(false);
  const [bouncing, setBouncing] = useState(false);
  // Layout size is fixed at baseSize; magnification is a transform
  // written by the Dock's rAF spring (see dockPointerMove), so hover
  // never triggers layout or re-renders. The wrapper never shrinks
  // below baseSize — a shrunk wrapper under a fixed-size icon is
  // what made icons spill over their neighbors.
  const origin = vertical
    ? dockPos === "right"
      ? "origin-right"
      : "origin-left"
    : "origin-bottom";
  // Tooltip clears the magnified icon (which grows 55% from the
  // Dock edge) plus the Dock's own padding.
  const growth = magnify ? baseSize * 0.55 : 0;
  const tipStyle: CSSProperties = vertical
    ? dockPos === "right"
      ? { right: `calc(100% + ${Math.round(growth + 16)}px)` }
      : { left: `calc(100% + ${Math.round(growth + 16)}px)` }
    : { bottom: `calc(100% + ${Math.round(growth + 14)}px)` };
  return (
    <div
      className={`relative z-[1] flex shrink-0 items-center ${vertical ? "flex-row" : "flex-col"}`}
      style={tip ? { zIndex: 20 } : undefined}
    >
      {tip && (
        <span
          style={tipStyle}
          className="mac-menu pointer-events-none absolute z-10 whitespace-nowrap !rounded-lg px-3 py-[5px] text-[13px] font-medium"
        >
          {appMeta(app).name}
          {app === "trash" && full ? " (full)" : ""}
        </span>
      )}
      <button
        type="button"
        data-dock-app={app}
        aria-label={appMeta(app).name}
        onClick={() => {
          if (!running) {
            setBouncing(true);
            setTimeout(() => setBouncing(false), 1300);
          }
          onClick();
        }}
        onMouseEnter={() => setTip(true)}
        onMouseLeave={() => setTip(false)}
        // Bounce lives on the button so it composes with the
        // magnification transform on the icon span instead of
        // overriding it mid-hover.
        className={`shrink-0 active:brightness-[0.72] ${
          bouncing ? "mac-dock-bounce" : ""
        }`}
        style={{ width: baseSize, height: baseSize }}
      >
        <span
          ref={iconRef}
          data-dock-icon=""
          className={`mac-dock-icon block ${origin}`}
          style={{ width: baseSize, height: baseSize }}
        >
          <AppIcon app={app} size={baseSize} />
        </span>
      </button>
      <span
        aria-hidden
        className={`${vertical ? "ml-1" : "mt-[3px]"} h-[4px] w-[4px] shrink-0 rounded-full transition-opacity ${
          running ? "bg-current opacity-80" : "opacity-0"
        }`}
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
  const appResults = INSTALLED_APPS.filter(
    (a) => !q || a.name.toLowerCase().includes(q),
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
  const mirroredResults = q
    ? os.mirroredApps.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 5)
    : [];
  const total = appResults.length + mirroredResults.length + fileResults.length;

  const pick = (i: number) => {
    const app = appResults[i];
    if (app) {
      openApp(app.id);
      onClose();
      return;
    }
    const mirrored = mirroredResults[i - appResults.length];
    if (mirrored) {
      os.openMirroredApp(mirrored);
      onClose();
      return;
    }
    const file = fileResults[i - appResults.length - mirroredResults.length];
    if (file) {
      openFile(file.path);
      onClose();
    }
  };

  let row = -1;
  const rowClass = (i: number) =>
    `flex w-full items-center gap-3 rounded-[9px] px-3 py-[7px] text-left text-[14px] ${
      i === index ? "bg-[var(--accent)] text-white" : ""
    }`;

  return (
    <div className="absolute inset-0 z-[180]" onClick={onClose}>
      <div
        className="mac-menu mac-spotlight mx-auto mt-[15vh] w-[min(640px,92vw)] overflow-hidden !rounded-[18px] shadow-[0_36px_90px_rgba(0,0,0,0.5)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-3.5">
          <Search size={25} strokeWidth={2.2} className="shrink-0 opacity-55" />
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
            className="w-full bg-transparent text-[24px] font-light tracking-[-0.01em] outline-none placeholder:opacity-45"
          />
        </div>
        {(q || appResults.length > 0) && (
          <div className="max-h-[46vh] overflow-y-auto border-t border-black/10 px-2 py-2 dark:border-white/10">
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
            {mirroredResults.map((a) => {
              row++;
              const i = row;
              return (
                <button key={a.id} type="button" onClick={() => pick(i)} onMouseEnter={() => setIndex(i)} className={rowClass(i)}>
                  <MirroredIcon app={a} size={30} />
                  <span className="flex-1">{a.name}</span>
                  <span className="text-[11px] opacity-60">{os.launchingMirroredIds.has(a.id) ? "Opening…" : os.runningMirroredIds.has(a.id) ? "Running" : `From ${mirroredHostLabel(os.hostPlatform)}`}</span>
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
  runningApps,
  os,
}: {
  onClose: () => void;
  openApp: (app: AppId) => void;
  runningApps: Set<AppId>;
  os: OS;
}) {
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<{ app: MirroredApp; x: number; y: number } | null>(null);
  // The apps screen reflects the apps actually installed on this
  // device, straight from the registry — nothing shown that does not
  // exist here, nothing installed that is missing.
  const apps = INSTALLED_APPS.filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const mirrored = os.mirroredApps.filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  // Built-in and physical-Mac apps interleaved alphabetically, like a
  // real Mac's Launchpad — mirrored apps are not buried after every
  // built-in where they look missing.
  const tiles = [
    ...apps.map((a) => ({ kind: "installed" as const, name: a.name, app: a })),
    ...mirrored.map((a) => ({ kind: "mirrored" as const, name: a.name, app: a })),
  ].sort((x, y) => x.name.localeCompare(y.name));
  return (
    <div
      className="mac-launchpad absolute inset-0 z-[170] overflow-y-auto bg-black/30 backdrop-blur-[44px] backdrop-saturate-150"
      onClick={onClose}
      role="dialog"
      aria-label={`Launchpad, ${INSTALLED_APPS.length + os.mirroredApps.length} applications installed`}
    >
      <button
        type="button"
        aria-label="Close Launchpad"
        title="Close Launchpad"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/22 text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.35)] backdrop-blur-xl transition hover:bg-white/35 active:scale-95"
      >
        <X size={20} strokeWidth={2.4} />
      </button>
      <div className="mx-auto max-w-4xl px-6 pb-28 pt-16" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-6 flex w-[248px] items-center gap-1.5 rounded-[9px] bg-white/22 px-2.5 py-[5px] text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.3)] backdrop-blur-xl">
          <Search size={14} strokeWidth={2.4} className="opacity-75" />
          <input
            aria-label="Search applications"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="w-full bg-transparent text-[13px] outline-none placeholder-white/75"
          />
        </div>
        <MirroredAppsControls os={os} dark />
        <div className="grid grid-cols-4 gap-x-6 gap-y-10 sm:grid-cols-5 md:grid-cols-6">
          {tiles.map((tile) =>
            tile.kind === "installed" ? (
              <button
                key={tile.app.id}
                type="button"
                onClick={() => {
                  openApp(tile.app.id);
                  onClose();
                }}
                className="flex flex-col items-center gap-2.5 text-white transition duration-150 hover:scale-[1.06] active:scale-95"
              >
                <AppIcon app={tile.app.id} size={76} />
                <span className="text-[13px] font-medium [text-shadow:0_1px_4px_rgba(0,0,0,0.75)]">{tile.app.name}</span>
                <span
                  aria-hidden
                  className={`-mt-1.5 h-[5px] w-[5px] rounded-full ${runningApps.has(tile.app.id) ? "bg-white shadow-[0_1px_3px_rgba(0,0,0,0.8)]" : "bg-transparent"}`}
                />
              </button>
            ) : (
              <div key={tile.app.id} className="relative flex flex-col items-center">
                <button
                  type="button"
                  aria-label={`Open ${tile.app.name}`}
                  onClick={() => {
                    os.openMirroredApp(tile.app);
                    onClose();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu({ app: tile.app, x: e.clientX, y: e.clientY });
                  }}
                  className="flex flex-col items-center gap-2.5 text-white transition duration-150 hover:scale-[1.06] active:scale-95"
                >
                  <span className={os.launchingMirroredIds.has(tile.app.id) ? "mac-dock-bounce" : ""}>
                    <MirroredIcon app={tile.app} size={76} />
                  </span>
                  <span className="text-[13px] font-medium [text-shadow:0_1px_4px_rgba(0,0,0,0.75)]">{tile.app.name}</span>
                  <span className="-mt-2 text-[10.5px] text-white/75 [text-shadow:0_1px_4px_rgba(0,0,0,0.75)]">
                    {os.launchingMirroredIds.has(tile.app.id)
                      ? "Opening…"
                      : os.runningMirroredIds.has(tile.app.id)
                        ? "Running"
                        : `From ${mirroredHostLabel(os.hostPlatform)}`}
                  </span>
                  <span
                    aria-hidden
                    className={`-mt-1.5 h-[5px] w-[5px] rounded-full ${os.runningMirroredIds.has(tile.app.id) ? "bg-white shadow-[0_1px_3px_rgba(0,0,0,0.8)]" : "bg-transparent"}`}
                  />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${tile.app.name} from Mac-and-chOS`}
                  title={`Remove ${tile.app.name} from Mac-and-chOS`}
                  onClick={() => {
                    os.removeMirroredApp(tile.app.id);
                    os.notify("Applications", `Removed ${tile.app.name} from Mac-and-chOS.`);
                  }}
                  className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white shadow ring-1 ring-white/40 backdrop-blur-md transition hover:bg-black/75 active:scale-95"
                >
                  <X size={13} strokeWidth={2.6} />
                </button>
              </div>
            ),
          )}
        </div>
        {apps.length === 0 && mirrored.length === 0 && (
          <p className="text-center text-white/80">No applications found</p>
        )}
      </div>
      {menu && (
        <MirroredContextMenu
          app={menu.app}
          x={menu.x}
          y={menu.y}
          canLaunch={os.canLaunchLocalApps}
          hostPlatform={os.hostPlatform}
          onOpen={() => {
            os.openMirroredApp(menu.app);
            onClose();
          }}
          onReveal={() => void os.revealMirroredApp(menu.app)}
          onRemove={() => {
            os.removeMirroredApp(menu.app.id);
            os.notify("Applications", `Removed ${menu.app.name} from Launchpad.`);
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

// ---------------- Control Center ----------------

function ControlCenter({
  os,
  dark,
  battery,
  onClose,
  isFullscreen,
  onToggleFullscreen,
}: {
  os: OS;
  dark: boolean;
  battery: { level: number; charging: boolean } | null;
  onClose: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}) {
  const [expanded, setExpanded] = useState<
    "wifi" | "bluetooth" | "mirror" | null
  >(null);
  const [powerNote, setPowerNote] = useState("");
  const [mirrorOn, setMirrorOn] = useState(mirrorActive());
  const [mirrorNote, setMirrorNote] = useState("");
  const mirrorVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => onMirrorChange(() => setMirrorOn(mirrorActive())), []);
  useEffect(() => {
    const stream = getMirrorStream();
    if (expanded === "mirror" && mirrorVideoRef.current && stream) {
      mirrorVideoRef.current.srcObject = stream;
      void mirrorVideoRef.current.play().catch(() => {});
    }
  }, [expanded, mirrorOn]);

  const toggle = (key: string, dflt = "on") => {
    const on = (os.settings[key] ?? dflt) === "on";
    os.setSetting(key, on ? "off" : "on");
    return !on;
  };
  const isOn = (key: string, dflt = "on") => (os.settings[key] ?? dflt) === "on";

  const card =
    "rounded-[20px] bg-black/6 dark:bg-white/10 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.18)]";
  const roundIcon = (on: boolean, _color = "#0a84ff") =>
    `flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_2px_6px_rgba(0,0,0,0.22)] transition-colors ${
      on ? "" : "bg-[#8e8e93]"
    }`;
  const roundStyle = (on: boolean, color = "#0a84ff") =>
    on ? { background: color } : undefined;

  // Connectivity rows (Wi-Fi / Bluetooth / AirDrop), like real macOS.
  const connRow = (
    label: string,
    icon: ReactNode,
    sub: string,
    on: boolean,
    onClick: () => void,
    color = "#0a84ff",
    expandedState?: boolean,
  ) => (
    <button
      type="button"
      aria-label={`${label}: ${sub}`}
      aria-pressed={on}
      aria-expanded={expandedState}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-[14px] px-2 py-[7px] text-left transition hover:bg-black/6 dark:hover:bg-white/10"
    >
      <span className={roundIcon(on, color)} style={roundStyle(on, color)}>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold leading-tight">{label}</span>
        <span className="block truncate text-[11px] leading-tight opacity-60">{sub}</span>
      </span>
    </button>
  );

  const bigTile = (
    label: string,
    icon: ReactNode,
    sub: string,
    on: boolean,
    onClick: () => void,
    color = "#5e5ce6",
  ) => (
    <button
      type="button"
      aria-label={`${label}: ${sub}`}
      aria-pressed={on}
      onClick={onClick}
      className={`${card} flex items-center gap-2.5 p-3 text-left transition hover:bg-black/9 dark:hover:bg-white/13`}
    >
      <span className={roundIcon(on, color)} style={roundStyle(on, color)}>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold leading-tight">{label}</span>
        <span className="block truncate text-[11px] leading-tight opacity-60">{sub}</span>
      </span>
    </button>
  );

  const powerSwitch = (
    label: string,
    checked: boolean,
    onChange: (on: boolean) => void,
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[27px] w-[47px] shrink-0 rounded-full shadow-[inset_0_1px_3px_rgba(0,0,0,0.18)] transition-colors duration-200 ${
        checked ? "bg-[#34c759]" : "bg-black/25 dark:bg-white/25"
      }`}
    >
      <span
        className="absolute top-[2px] h-[23px] w-[23px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.28)] transition-all duration-200"
        style={{ left: checked ? 22 : 2 }}
      />
    </button>
  );

  const airdropRaw = os.settings["airdrop"] ?? "off";
  const airdropMode =
    airdropRaw === "everyone" ? "everyone" : airdropRaw === "off" ? "off" : "contacts";
  const cycleAirdrop = () => {
    const next =
      airdropMode === "off" ? "contacts" : airdropMode === "contacts" ? "everyone" : "off";
    os.setSetting("airdrop", next);
  };

  const startMirror = async () => {
    setMirrorNote("");
    try {
      await startMirroring();
      setExpanded("mirror");
    } catch {
      setMirrorNote(
        "Screen sharing was cancelled or blocked — allow it in the browser picker to mirror.",
      );
      setExpanded("mirror");
    }
  };

  const brightness = Number(os.settings["brightness"] ?? 100);
  const volume = Number(os.settings["volume"] ?? 70);

  return (
    <div
      className="mac-menu absolute right-2.5 top-[37px] z-[190] max-h-[calc(100dvh-110px)] w-[min(348px,94vw)] overflow-y-auto !rounded-[26px] p-3"
      onClick={(e) => e.stopPropagation()}
      aria-label="Control Center panel"
    >
      <div className="grid grid-cols-2 gap-2.5">
        {/* Connectivity cluster */}
        <div className={`${card} p-1.5`}>
          {connRow(
            "Wi-Fi",
            isOn("wifi") ? <Wifi size={17} /> : <WifiOff size={17} />,
            isOn("wifi") ? currentWifiNetwork(os) || "Not connected" : "Off",
            isOn("wifi"),
            () => {
              setPowerNote("");
              if (!isOn("wifi")) {
                void setWifiPower(os, true).then((res) => {
                  if (!res.ok) setPowerNote(res.error ?? "");
                });
                setExpanded("wifi");
                return;
              }
              setExpanded(expanded === "wifi" ? null : "wifi");
            },
            "#0a84ff",
            expanded === "wifi",
          )}
          {connRow(
            "Bluetooth",
            <Bluetooth size={17} />,
            isOn("bluetooth")
              ? connectedBluetoothName(os) || "On"
              : "Off",
            isOn("bluetooth"),
            () => {
              setPowerNote("");
              if (!isOn("bluetooth")) {
                void setBluetoothPower(os, true).then((res) => {
                  if (!res.ok) setPowerNote(res.error ?? "");
                });
                setExpanded("bluetooth");
                return;
              }
              setExpanded(expanded === "bluetooth" ? null : "bluetooth");
            },
            "#0a84ff",
            expanded === "bluetooth",
          )}
          {connRow(
            "AirDrop",
            <Radio size={17} />,
            airdropMode === "off"
              ? "Off"
              : airdropMode === "contacts"
                ? "Contacts Only"
                : "Everyone",
            airdropMode !== "off",
            cycleAirdrop,
          )}
        </div>
        {/* Focus + mirroring column */}
        <div className="flex flex-col gap-2.5">
          {bigTile(
            "Focus",
            <Moon size={17} fill="currentColor" />,
            isOn("focus", "off") ? "Do Not Disturb" : "Off",
            isOn("focus", "off"),
            () => toggle("focus", "off"),
          )}
          {bigTile(
            "Screen Mirroring",
            <MonitorUp size={17} />,
            mirrorOn ? "Mirroring" : "Off",
            mirrorOn,
            () => {
              if (mirrorOn) setExpanded(expanded === "mirror" ? null : "mirror");
              else void startMirror();
            },
            "#0a84ff",
          )}
        </div>
      </div>

      {expanded === "wifi" && (
        <div className={`${card} mt-2.5 px-3.5 py-3`}>
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold">Wi-Fi</p>
            {powerSwitch("Wi-Fi", isOn("wifi"), (next) => {
              setPowerNote("");
              void setWifiPower(os, next).then((res) => {
                if (!res.ok) setPowerNote(res.error ?? "");
              });
            })}
          </div>
          <WifiNetworks os={os} variant="panel" />
          {powerNote && (
            <p role="status" className="mt-2 text-[12px] leading-snug opacity-70">
              {powerNote}
            </p>
          )}
        </div>
      )}

      {expanded === "bluetooth" && (
        <div className={`${card} mt-2.5 px-3.5 py-3`}>
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold">Bluetooth</p>
            {powerSwitch("Bluetooth", isOn("bluetooth"), (next) => {
              setPowerNote("");
              void setBluetoothPower(os, next).then((res) => {
                if (!res.ok) setPowerNote(res.error ?? "");
              });
            })}
          </div>
          <BluetoothDevices os={os} variant="panel" />
          {powerNote && (
            <p role="status" className="mt-2 text-[12px] leading-snug opacity-70">
              {powerNote}
            </p>
          )}
        </div>
      )}

      {expanded === "mirror" && (
        <div className={`${card} mt-2.5 px-3.5 py-3`}>
          <p className="text-[13px] font-semibold">Screen Mirroring</p>
          {mirrorOn ? (
            <>
              <video
                ref={mirrorVideoRef}
                aria-label="Mirrored screen preview"
                className="mt-2 aspect-video w-full rounded-[12px] bg-black object-contain"
                muted
                playsInline
              />
              <p className="mt-1.5 text-[12px] opacity-70">
                Mirroring the screen you picked. It keeps going if you close this panel.
              </p>
              <button
                type="button"
                aria-label="Stop mirroring"
                onClick={() => stopMirroring()}
                className="mac-btn mt-2 px-3 py-1.5 text-[12.5px] font-medium"
              >
                Stop Mirroring
              </button>
            </>
          ) : (
            <>
              <p className="mt-0.5 text-[12px] leading-snug opacity-70">
                {mirrorNote || "Pick a screen or window to mirror it here."}
              </p>
              <button
                type="button"
                aria-label="Start screen mirroring"
                onClick={() => void startMirror()}
                className="mac-btn mt-2 px-3 py-1.5 text-[12.5px] font-medium"
              >
                Mirror a screen…
              </button>
            </>
          )}
        </div>
      )}

      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
        {bigTile(
          "Dark Mode",
          <Moon size={17} />,
          dark ? "On" : "Off",
          dark,
          () => os.setSetting("appearance", dark ? "light" : "dark"),
        )}
        {bigTile(
          "Full Screen",
          isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />,
          isFullscreen ? "On — tap to exit" : "Off — tap to enter",
          isFullscreen,
          onToggleFullscreen,
          "#0a84ff",
        )}
      </div>

      <div className={`${card} mt-2.5 px-3.5 pb-3 pt-2.5`}>
        <p className="mb-1 flex items-center justify-between text-[13px] font-semibold">
          Display
          <span className="text-[11.5px] font-medium tabular-nums opacity-60">{brightness}%</span>
        </p>
        <div className="flex items-center gap-2.5">
          <Sun size={15} className="shrink-0 opacity-60" />
          <input
            aria-label="Display brightness"
            type="range"
            min={25}
            max={100}
            value={brightness}
            onChange={(e) => os.setSetting("brightness", e.target.value)}
            className="mac-slider min-w-0 flex-1"
            style={{ "--fill": `${((brightness - 25) / 75) * 100}%` } as CSSProperties}
          />
          <Sun size={19} className="shrink-0 opacity-80" />
        </div>
      </div>
      <div className={`${card} mt-2.5 px-3.5 pb-3 pt-2.5`}>
        <p className="mb-1 flex items-center justify-between text-[13px] font-semibold">
          Sound
          <span className="text-[11.5px] font-medium tabular-nums opacity-60">
            {volume === 0 ? "Muted" : `${volume}%`}
          </span>
        </p>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label={volume === 0 ? "Unmute" : "Mute"}
            onClick={() => os.setSetting("volume", volume === 0 ? "70" : "0")}
            className="shrink-0 rounded-full p-0.5 transition hover:bg-black/8 dark:hover:bg-white/12"
          >
            {volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <input
            aria-label="Sound volume"
            type="range"
            min={0}
            max={100}
            value={volume}
            onChange={(e) => os.setSetting("volume", e.target.value)}
            className="mac-slider min-w-0 flex-1"
            style={{ "--fill": `${volume}%` } as CSSProperties}
          />
        </div>
      </div>

      <div className={`${card} mt-2.5 flex items-center gap-2.5 px-3.5 py-3`}>
        {battery ? (
          <>
            <BatteryGlyph level={battery.level} charging={battery.charging} />
            <span className="text-[13px] font-semibold">
              Battery {battery.level}%
              <span className="ml-1.5 text-[11.5px] font-medium opacity-60">
                {battery.charging ? "Charging" : battery.level <= 20 ? "Low battery" : "On battery"}
              </span>
            </span>
          </>
        ) : (
          <span className="text-[12.5px] opacity-70">
            Battery level isn't reported by this browser.
          </span>
        )}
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
      className="mac-menu absolute right-2.5 top-[37px] z-[190] max-h-[calc(100vh-120px)] w-[min(354px,92vw)] overflow-y-auto !rounded-[26px] p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-[13px] font-medium opacity-70">
        {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
      </p>
      <p className="mb-4 text-5xl font-semibold tracking-tight">
        {now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M/i, "")}
      </p>

      <div className="mb-3 rounded-[20px] bg-black/6 p-3.5 dark:bg-white/10">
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
          <div key={t.id} className="mb-2 rounded-[20px] bg-black/6 p-3.5 dark:bg-white/10">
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
            className="max-h-64 overflow-y-auto rounded-[9px] bg-black/6 p-1 shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)] outline-none focus:ring-[3px] focus:ring-[var(--accent)]/60 dark:bg-white/6"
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
              className="mac-btn px-4 py-[5px] font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={act}
              className="mac-btn mac-btn-primary px-4 py-[5px] font-semibold"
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

// ---------------- Mission Control ----------------

function MissionControl({
  windows,
  wallpaper,
  onClose,
  onPick,
  openApp,
}: {
  windows: WinState[];
  wallpaper: string;
  onClose: () => void;
  onPick: (id: number) => void;
  openApp: (app: AppId) => void;
}) {
  const visible = windows.filter((w) => !w.minimized);
  return (
    <div
      className="mac-launchpad absolute inset-0 z-[175] overflow-y-auto bg-black/35 backdrop-blur-[40px] backdrop-saturate-150"
      onClick={onClose}
      role="dialog"
      aria-label="Mission Control"
    >
      <div
        className="mx-auto max-w-5xl px-6 pb-28 pt-14"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-10 flex justify-center">
          <button
            type="button"
            onClick={onClose}
            aria-label="Desktop 1"
            className="group text-center"
          >
            <span
              className="block h-[86px] w-[150px] rounded-[10px] shadow-2xl ring-2 ring-white/85 transition group-hover:scale-[1.03]"
              style={{ background: wallpaper, backgroundSize: "cover" }}
            />
            <span className="mt-2 block text-[13px] font-medium text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.7)]">
              Desktop
            </span>
          </button>
        </div>
        {visible.length === 0 ? (
          <div className="text-center text-white">
            <p className="text-[17px] font-semibold">No open windows</p>
            <p className="mt-1 text-white/75">
              Open an app and it will appear here. Press F3 or Control–↑ to
              come back.
            </p>
            <button
              type="button"
              className="mt-4 rounded-full bg-white px-4 py-1.5 font-semibold text-black hover:bg-white/85"
              onClick={() => openApp("launchpad")}
            >
              Open Launchpad
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-5 md:grid-cols-3">
            {visible.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => onPick(w.id)}
                aria-label={`Switch to ${w.title}`}
                className="group text-left"
              >
                <span className="flex aspect-[16/10] flex-col overflow-hidden rounded-[12px] bg-[var(--win-bg)] shadow-2xl ring-1 ring-white/25 transition group-hover:scale-[1.02] group-hover:ring-2 group-hover:ring-white/80">
                  <span className="mac-toolbar flex items-center gap-1.5 px-3 py-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
                    <span className="ml-2 min-w-0 flex-1 truncate text-center text-[12px] font-semibold text-[var(--win-text)]">
                      {w.title}
                    </span>
                    <span className="w-10" />
                  </span>
                  <span className="flex flex-1 items-center justify-center">
                    <AppIcon app={w.app} size={76} />
                  </span>
                </span>
                <span className="mt-2 flex items-center justify-center gap-2 text-[13px] font-medium text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.7)]">
                  <AppIcon app={w.app} size={18} />
                  {appMeta(w.app).name}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// System Settings: faithful macOS-style sidebar + panes. Every control
// here changes the actual desktop (appearance, wallpaper, Dock, Wi-Fi,
// sound, notifications, lock screen…) — no dead toggles. The account
// password is set/changed here and stored server-side as a salted hash.

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
Accessibility,
BatteryFull,
Bell,
Bluetooth,
ChevronRight,
Clock3,
Contrast,
Globe,
Image as ImageIcon,
Info,
LayoutGrid,
Lock,
MessageCircle,
Monitor,
Moon,
Search,
Shield,
SlidersHorizontal,
Sparkles,
Sun,
User,
Users,
Volume2,
Wifi,
} from "lucide-react";
import { api } from "./api";
import { actionFields } from "./shims";
import { ACCENTS, WALLPAPERS, fmtSize, playChime, type AppProps } from "./os";
import macAndChOSLogo from "./assets/mac-and-chos-logo.png";
import {
BluetoothDevices,
connectedBluetoothName,
loadPairedDevices,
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

const FIELDS = actionFields();

interface PaneDef {
  id: string;
  label: string;
  icon: ReactNode;
  color: string;
}

const PANES: PaneDef[] = [
  { id: "wifi", label: "Wi-Fi", icon: <Wifi size={15} />, color: "#0a84ff" },
  { id: "bluetooth", label: "Bluetooth", icon: <Bluetooth size={15} />, color: "#0a84ff" },
  { id: "network", label: "Network", icon: <Globe size={15} />, color: "#0a84ff" },
  { id: "notifications", label: "Notifications", icon: <Bell size={15} />, color: "#ff453a" },
  { id: "messages", label: "Messages", icon: <MessageCircle size={15} />, color: "#34c759" },
  { id: "sound", label: "Sound", icon: <Volume2 size={15} />, color: "#ff453a" },
  { id: "focus", label: "Focus", icon: <Moon size={15} />, color: "#5e5ce6" },
  { id: "general", label: "General", icon: <Info size={15} />, color: "#8e8e93" },
  { id: "appearance", label: "Appearance", icon: <Contrast size={15} />, color: "#1c1c1e" },
  { id: "accessibility", label: "Accessibility", icon: <Accessibility size={15} />, color: "#0a84ff" },
  { id: "controlcenter", label: "Control Center", icon: <SlidersHorizontal size={15} />, color: "#8e8e93" },
  { id: "privacy", label: "Privacy & Security", icon: <Shield size={15} />, color: "#0a84ff" },
  { id: "dock", label: "Desktop & Dock", icon: <LayoutGrid size={15} />, color: "#1c1c1e" },
  { id: "displays", label: "Displays", icon: <Monitor size={15} />, color: "#0a84ff" },
  { id: "wallpaper", label: "Wallpaper", icon: <ImageIcon size={15} />, color: "#30b0c7" },
  { id: "screensaver", label: "Screen Saver", icon: <Sparkles size={15} />, color: "#5e5ce6" },
  { id: "battery", label: "Battery", icon: <BatteryFull size={15} />, color: "#34c759" },
  { id: "lockscreen", label: "Lock Screen", icon: <Lock size={15} />, color: "#ff9f0a" },
  { id: "users", label: "Users & Groups", icon: <Users size={15} />, color: "#8e8e93" },
];

export function SettingsApp({ os, win }: AppProps) {
  const [pane, setPane] = useState(win.payloadPane ?? "general");
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (win.payloadPane) setPane(win.payloadPane);
  }, [win.payloadPane]);

  const visiblePanes = PANES.filter((p) =>
    p.label.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const paneLabel =
    pane === "account"
      ? "Mac-and-chOS Account"
      : (PANES.find((p) => p.id === pane)?.label ?? "General");

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[236px] shrink-0 flex-col border-r border-[var(--win-border)] max-sm:w-36">
        <div className="p-2.5 pb-1">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--win-dim)]"
            />
            <input
              aria-label="Search settings"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              className="mac-searchfield h-[28px] w-full pl-8 pr-2 placeholder:text-[var(--win-dim)]"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <button
            type="button"
            onClick={() => setPane("account")}
            className={`mb-2.5 flex w-full items-center gap-2.5 rounded-[9px] px-2 py-2 text-left ${
              pane === "account" ? "bg-[var(--accent)] text-white" : "hover:bg-black/5 dark:hover:bg-white/5"
            }`}
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5a7d6a] to-[#2e4a3e] text-lg font-semibold text-white">
              {os.userName[0]?.toUpperCase() ?? "?"}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{os.userName}</span>
              <span className={`block truncate text-[11px] ${pane === "account" ? "text-white/80" : "text-[var(--win-dim)]"}`}>
                {os.accountEmail}
              </span>
            </span>
          </button>
          {visiblePanes.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPane(p.id)}
              aria-pressed={pane === p.id}
              className={`mb-px flex h-[30px] w-full items-center gap-2.5 rounded-[7px] px-2 text-left text-[13.5px] ${
                pane === p.id
                  ? "bg-[var(--accent)] text-white"
                  : "hover:bg-black/5 dark:hover:bg-white/5"
              }`}
            >
              <span
                className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] text-white"
                style={{ background: p.color }}
              >
                {p.icon}
              </span>
              <span className="truncate">{p.label}</span>
            </button>
          ))}
          {visiblePanes.length === 0 && (
            <p className="px-2 py-3 text-[var(--win-dim)]">No settings found</p>
          )}
        </div>
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <h2 className="sticky top-0 z-10 bg-[var(--win-bg)]/88 px-6 pb-2.5 pt-5 text-[20px] font-bold tracking-[-0.01em] backdrop-blur-xl">
          {paneLabel}
        </h2>
        <div className="px-6 pb-8">
          <PaneBody pane={pane} os={os} goPane={setPane} />
        </div>
      </div>
    </div>
  );
}

// ---- shared bits ----

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="mb-5">
      {title && (
        <h3 className="mb-1.5 px-1 text-[12px] font-semibold text-[var(--win-dim)]">
          {title}
        </h3>
      )}
      <div className="overflow-hidden rounded-[11px] bg-black/5 shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.05)] dark:bg-white/6">
        {children}
      </div>
    </div>
  );
}

function Row({
  label,
  sub,
  children,
  onClick,
}: {
  label: string;
  sub?: string;
  children?: ReactNode;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block font-normal">{label}</span>
        {sub && <span className="block text-[12px] leading-snug text-[var(--win-dim)]">{sub}</span>}
      </span>
      <span className="flex shrink-0 items-center justify-end gap-2">{children}</span>
      {onClick && <ChevronRight size={15} className="shrink-0 text-[var(--win-dim)]" />}
    </>
  );
  const cls =
    "flex min-h-[42px] w-full items-center gap-3 border-b border-[var(--win-border)] px-3.5 py-2 text-left last:border-0";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:bg-black/5 dark:hover:bg-white/5`}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

function Toggle({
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
        checked ? "bg-[#34c759]" : "bg-black/22 dark:bg-white/24"
      }`}
    >
      <span
        className="absolute top-[2px] h-[23px] w-[23px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.28),inset_0_0_0_0.5px_rgba(0,0,0,0.05)] transition-all duration-200"
        style={{ left: checked ? 22 : 2 }}
      />
    </button>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex shrink-0 rounded-[8px] bg-black/9 p-[2px] dark:bg-white/11"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-[6px] px-3 py-[3px] text-[12.5px] font-medium transition ${
            value === o.value
              ? "bg-white text-black shadow-[0_1px_4px_rgba(0,0,0,0.22),inset_0_0_0_0.5px_rgba(0,0,0,0.05)] dark:bg-[#5a5a60] dark:text-white"
              : "text-[var(--win-dim)] hover:text-[var(--win-text)]"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PaneBody({
  pane,
  os,
  goPane,
}: {
  pane: string;
  os: AppProps["os"];
  goPane: (p: string) => void;
}) {
  const s = os.settings;
  const on = (key: string, dflt = "on") => (s[key] ?? dflt) === "on";
  const setOn = (key: string) => (v: boolean) => os.setSetting(key, v ? "on" : "off");
  const used = useMemo(() => os.files.reduce((sum, f) => sum + f.size, 0), [os.files]);

  switch (pane) {
    case "account":
      return <AccountPane os={os} goPane={goPane} />;
    case "messages":
      return <MessagesPane os={os} />;
    case "wifi":
      return <WifiPane os={os} />;
    case "bluetooth":
      return <BluetoothPane os={os} />;
    case "network":
      return <NetworkPane os={os} goPane={goPane} />;
    case "notifications":
      return (
        <>
          <Group>
            <Row label="Allow notifications" sub="Banners in the top-right corner">
              <Toggle label="Allow notifications" checked={on("notifications")} onChange={setOn("notifications")} />
            </Row>
            <Row label="Do Not Disturb" sub="Silence banners; they still land in Notification Center">
              <Toggle label="Do Not Disturb" checked={on("focus", "off")} onChange={setOn("focus")} />
            </Row>
          </Group>
          <button
            type="button"
            onClick={() => os.notify("Notifications", "This is a test notification.")}
            className="rounded-lg bg-[var(--accent)] px-4 py-1.5 font-medium text-white"
          >
            Send Test Notification
          </button>
        </>
      );
    case "sound":
      return (
        <>
          <Group title="Output">
            <Row label="Output volume">
              <Volume2 size={15} className="shrink-0 text-[var(--win-dim)]" />
              <input
                aria-label="Output volume"
                type="range"
                min={0}
                max={100}
                value={Number(s["volume"] ?? 70)}
                onChange={(e) => os.setSetting("volume", e.target.value)}
                className="mac-slider-thin w-40"
                style={{ "--fill": `${Number(s["volume"] ?? 70)}%` } as CSSProperties}
              />
              <span className="w-9 text-right tabular-nums text-[var(--win-dim)]">
                {s["volume"] ?? 70}%
              </span>
            </Row>
            <Row label="Mute">
              <Toggle
                label="Mute"
                checked={Number(s["volume"] ?? 70) === 0}
                onChange={(v) => os.setSetting("volume", v ? "0" : "70")}
              />
            </Row>
          </Group>
          <Group>
            <Row
              label="Play test sound"
              sub="Hear the current output volume"
              onClick={() => playChime()}
            />
          </Group>
          <p className="px-1 text-[12px] text-[var(--win-dim)]">
            This is the same volume Control Center, Spotify, and every app
            on this desktop use — change it anywhere and it changes everywhere.
          </p>
        </>
      );
    case "focus":
      return (
        <Group>
          <Row label="Do Not Disturb" sub="Silence notification banners">
            <Toggle label="Do Not Disturb" checked={on("focus", "off")} onChange={setOn("focus")} />
          </Row>
          <Row label="Share across devices" sub="Focus status shows in Control Center">
            <span className="text-[var(--win-dim)]">{on("focus", "off") ? "On" : "Off"}</span>
          </Row>
        </Group>
      );
    case "general":
      return <GeneralPane os={os} used={used} />;
    case "appearance":
      return (
        <>
          <Group title="Appearance">
            <div className="flex gap-3 p-4">
              {(["light", "dark", "auto"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => os.setSetting("appearance", mode)}
                  aria-pressed={(s["appearance"] ?? "dark") === mode}
                  className={`flex-1 rounded-xl border-2 p-2 capitalize ${
                    (s["appearance"] ?? "dark") === mode ? "border-[var(--accent)]" : "border-transparent"
                  }`}
                >
                  <span
                    className={`mb-2 block h-16 overflow-hidden rounded-lg shadow-inner ${
                      mode === "dark"
                        ? "bg-[#232326]"
                        : mode === "light"
                          ? "bg-[#f2f2f7]"
                          : "bg-[linear-gradient(90deg,#f2f2f7_50%,#232326_50%)]"
                    }`}
                  >
                    <span className={`block h-3 ${mode === "dark" ? "bg-[#3a3a3c]" : "bg-white/80"}`} />
                  </span>
                  {mode}
                </button>
              ))}
            </div>
          </Group>
          <Group title="Accent color">
            <div className="flex flex-wrap gap-2.5 p-4">
              {ACCENTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Accent color ${c}`}
                  aria-pressed={os.accent === c}
                  onClick={() => os.setSetting("accent", c)}
                  className={`h-8 w-8 rounded-full ${os.accent === c ? "ring-2 ring-[var(--win-dim)] ring-offset-2 ring-offset-[var(--win-bg)]" : ""}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </Group>
        </>
      );
    case "accessibility":
      return (
        <Group>
          <Row label="Reduce motion" sub="Turn off window and menu animations">
            <Toggle label="Reduce motion" checked={on("reduceMotion", "off")} onChange={setOn("reduceMotion")} />
          </Row>
          <Row label="Reduce transparency" sub="Make menus and the Dock solid">
            <Toggle label="Reduce transparency" checked={on("reduceTransparency", "off")} onChange={setOn("reduceTransparency")} />
          </Row>
        </Group>
      );
    case "controlcenter":
      return (
        <Group title="Menu Bar">
          <Row label="Show Wi-Fi in menu bar">
            <Toggle label="Show Wi-Fi in menu bar" checked={on("ccShowWifi")} onChange={setOn("ccShowWifi")} />
          </Row>
          <Row label="Show battery percentage">
            <Toggle label="Show battery percentage" checked={on("ccShowBattery")} onChange={setOn("ccShowBattery")} />
          </Row>
          <Row label="Show Spotlight in menu bar">
            <Toggle label="Show Spotlight in menu bar" checked={on("ccShowSpotlight")} onChange={setOn("ccShowSpotlight")} />
          </Row>
          <Row label="Show Bluetooth in menu bar">
            <Toggle label="Show Bluetooth in menu bar" checked={on("ccShowBluetooth")} onChange={setOn("ccShowBluetooth")} />
          </Row>
          <Row label="Show Focus in menu bar" sub="Moon icon while Do Not Disturb is on">
            <Toggle label="Show Focus in menu bar" checked={on("ccShowFocus")} onChange={setOn("ccShowFocus")} />
          </Row>
        </Group>
      );
    case "privacy":
      return (
        <>
          <Group title="Login">
            <Row
              label="Account password"
              sub={os.hasPassword ? "Password is set — required at login" : "No password set"}
              onClick={() => goPane("users")}
            >
              <Lock size={15} className="text-[var(--win-dim)]" />
            </Row>
            <Row label="Require password after screen locks">
              <Toggle
                label="Require password after screen locks"
                checked={on("requirePasswordOnWake")}
                onChange={setOn("requirePasswordOnWake")}
              />
            </Row>
          </Group>
          <Group title="Security">
            <Row label="FileVault" sub="Your files here are saved on this VM's disk">
              <span className="text-[var(--win-dim)]">On</span>
            </Row>
            <Row label="Firewall">
              <Toggle label="Firewall" checked={on("firewall")} onChange={setOn("firewall")} />
            </Row>
          </Group>
        </>
      );
    case "dock":
      return (
        <>
          <Group>
            <Row label="Size">
              <input
                aria-label="Dock size"
                type="range"
                min={40}
                max={72}
                value={Number(s["dockSize"] ?? 52)}
                onChange={(e) => os.setSetting("dockSize", e.target.value)}
                className="mac-slider-thin w-44"
                style={{ "--fill": `${((Number(s["dockSize"] ?? 52) - 40) / 32) * 100}%` } as CSSProperties}
              />
            </Row>
            <Row label="Magnification">
              <Toggle label="Dock magnification" checked={on("magnify")} onChange={setOn("magnify")} />
            </Row>
            <Row label="Position on screen">
              <Segmented
                label="Dock position"
                value={(s["dockPosition"] ?? "bottom") as "left" | "bottom" | "right"}
                options={[
                  { value: "left", label: "Left" },
                  { value: "bottom", label: "Bottom" },
                  { value: "right", label: "Right" },
                ]}
                onChange={(v) => os.setSetting("dockPosition", v)}
              />
            </Row>
            <Row label="Automatically hide and show the Dock">
              <Toggle label="Automatically hide the Dock" checked={on("dockAutohide", "on")} onChange={setOn("dockAutohide")} />
            </Row>
          </Group>
        </>
      );
    case "displays":
      return (
        <>
          <Group>
            <Row label="Brightness">
              <Sun size={15} className="shrink-0 text-[var(--win-dim)]" />
              <input
                aria-label="Display brightness"
                type="range"
                min={25}
                max={100}
                value={Number(s["brightness"] ?? 100)}
                onChange={(e) => os.setSetting("brightness", e.target.value)}
                className="mac-slider-thin w-44"
                style={{ "--fill": `${((Number(s["brightness"] ?? 100) - 25) / 75) * 100}%` } as CSSProperties}
              />
              <span className="w-9 text-right tabular-nums text-[var(--win-dim)]">
                {s["brightness"] ?? 100}%
              </span>
            </Row>
            <Row label="Night Shift" sub="Warm the screen colors after dark">
              <Toggle label="Night Shift" checked={on("nightShift", "off")} onChange={setOn("nightShift")} />
            </Row>
            <MirrorRow os={os} />
            <Row label="Resolution">
              <span className="text-[var(--win-dim)]">
                {typeof window !== "undefined" ? `${window.innerWidth} × ${window.innerHeight}` : "—"}
              </span>
            </Row>
          </Group>
        </>
      );
    case "wallpaper":
      return (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {WALLPAPERS.map((w) => {
              const selected = (s["wallpaper"] ?? "golden-gate") === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => os.setSetting("wallpaper", w.id)}
                  aria-pressed={selected}
                  className={`overflow-hidden rounded-xl border-2 text-left ${
                    selected ? "border-[var(--accent)]" : "border-transparent"
                  }`}
                >
                  <span className="block h-20 bg-cover bg-center" style={{ background: w.css }} />
                  <span className="block px-2 py-1.5 font-medium">{w.name}</span>
                </button>
              );
            })}
            {s["wallpaperCustom"] && (
              <button
                type="button"
                onClick={() => os.setSetting("wallpaper", "custom")}
                aria-pressed={s["wallpaper"] === "custom"}
                className={`overflow-hidden rounded-xl border-2 text-left ${
                  s["wallpaper"] === "custom" ? "border-[var(--accent)]" : "border-transparent"
                }`}
              >
                <span
                  className="block h-20 bg-cover bg-center"
                  style={{ backgroundImage: `url(${s["wallpaperCustom"]})` }}
                />
                <span className="block px-2 py-1.5 font-medium">Your Photo</span>
              </button>
            )}
          </div>
          <p className="mt-3 px-1 text-[12px] text-[var(--win-dim)]">
            The wallpaper shows on the desktop and the lock screen. Set your own
            picture from Photos.
          </p>
        </>
      );
    case "screensaver":
      return (
        <Group>
          <Row label="Screen saver">
            <Segmented
              label="Screen saver style"
              value={(s["screenSaverStyle"] ?? "golden-gate") as "golden-gate" | "clock" | "drift"}
              options={[
                { value: "golden-gate", label: "Golden Gate" },
                { value: "clock", label: "Clock" },
                { value: "drift", label: "Drift" },
              ]}
              onChange={(v) => os.setSetting("screenSaverStyle", v)}
            />
          </Row>
          <Row label="Start after">
            <Segmented
              label="Screen saver start time"
              value={(s["screenSaverAfter"] ?? "never") as "never" | "1" | "5" | "10"}
              options={[
                { value: "never", label: "Never" },
                { value: "1", label: "1 min" },
                { value: "5", label: "5 min" },
                { value: "10", label: "10 min" },
              ]}
              onChange={(v) => os.setSetting("screenSaverAfter", v)}
            />
          </Row>
          <Row label="Preview now" onClick={() => os.setSetting("screenSaverPreview", String(Date.now()))} />
        </Group>
      );
    case "battery":
      return <BatteryPane os={os} />;
    case "lockscreen":
      return (
        <>
          <Group>
            <Row
              label="Require password after screen locks"
              sub={os.hasPassword ? undefined : "Set a password in Users & Groups first"}
            >
              <Toggle
                label="Require password after screen locks"
                checked={on("requirePasswordOnWake")}
                onChange={setOn("requirePasswordOnWake")}
              />
            </Row>
            <Row label="Show user name on lock screen">
              <Toggle label="Show user name on lock screen" checked={on("lockShowName")} onChange={setOn("lockShowName")} />
            </Row>
            <Row label="Lock screen now" onClick={() => os.lockScreen()} />
          </Group>
          <Group>
            <Row label="Account password" sub={os.hasPassword ? "Password is set" : "No password set"} onClick={() => goPane("users")} />
          </Group>
        </>
      );
    case "users":
      return <UsersPane os={os} />;
    default:
      return <GeneralPane os={os} used={used} />;
  }
}

// Settings > Messages: the iMessage identity for this account — Apple
// Account email + phone number only. No Apple Account password is ever
// asked for or stored; Mac-and-chOS cannot sign into Apple directly.
function MessagesPane({ os }: { os: AppProps["os"] }) {
  const identity = (() => {
    try {
      const raw = os.settings["app.messages.identity.v1"];
      return raw
        ? (JSON.parse(raw) as { appleEmail?: string; phone?: string } | null)
        : null;
    } catch {
      return null;
    }
  })();
  const [appleEmail, setAppleEmail] = useState(identity?.appleEmail ?? "");
  const [phone, setPhone] = useState(identity?.phone ?? "");
  const [error, setError] = useState("");
  useEffect(() => {
    setAppleEmail(identity?.appleEmail ?? "");
    setPhone(identity?.phone ?? "");
    // identity fields are the real dependencies
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity?.appleEmail, identity?.phone]);

  if (!identity?.appleEmail && !identity?.phone) {
    return (
      <>
        <Group title="iMessage">
          <Row
            label="Not signed in"
            sub="Sign in with your Apple Account email and phone number in Messages. No password is asked for — Mac-and-chOS can't sign into Apple directly."
          >
            <button
              type="button"
              className="mac-btn mac-btn-primary px-3.5 py-[4px] font-semibold"
              onClick={() => os.openApp("messages")}
            >
              Open Messages
            </button>
          </Row>
        </Group>
      </>
    );
  }

  const save = () => {
    const email = appleEmail.trim();
    const number = phone.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Enter your Apple Account email address.");
      return;
    }
    if (number.replace(/\D/g, "").length < 7) {
      setError("Enter your phone number.");
      return;
    }
    setError("");
    os.setSetting(
      "app.messages.identity.v1",
      JSON.stringify({
        appleEmail: email,
        phone: number,
        signedInAt: new Date().toISOString(),
      }),
    );
    os.notify("Messages", `iMessage identity updated to ${number}.`);
  };

  return (
    <>
      <Group title="iMessage">
        <Row label="Apple Account" sub={identity.appleEmail} />
        <Row label="Phone number" sub={identity.phone} />
        <Row
          label="You can be reached for messages at"
          sub={`${identity.phone} · ${identity.appleEmail}`}
        />
        <Row
          label="Start conversations from"
          sub={identity.phone}
        />
      </Group>
      <Group title="Change identity">
        <div className="flex flex-col gap-2.5 p-3.5">
          <label className="block">
            <span className="mb-1 block font-medium">Apple Account email</span>
            <input
              aria-label="Apple Account email"
              type="email"
              autoComplete="email"
              value={appleEmail}
              onChange={(e) => setAppleEmail(e.target.value)}
              className="h-9 w-full rounded-md bg-black/10 px-3 outline-none dark:bg-white/10"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Phone number</span>
            <input
              aria-label="Phone number"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-9 w-full rounded-md bg-black/10 px-3 outline-none dark:bg-white/10"
            />
          </label>
          {error && (
            <p role="alert" className="text-[12px] font-medium text-[#ff453a]">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              className="mac-btn mac-btn-primary px-3.5 py-[5px] font-semibold"
              onClick={save}
            >
              Save
            </button>
            <button
              type="button"
              aria-label="Sign out of iMessage"
              className="mac-btn px-3.5 py-[5px] font-medium text-[#ff453a]"
              onClick={() => {
                os.setSetting("app.messages.identity.v1", "null");
                os.notify("Messages", "Signed out of iMessage on this account.");
              }}
            >
              Sign Out
            </button>
          </div>
        </div>
      </Group>
      <p className="px-1 text-[12px] leading-relaxed text-[var(--win-dim)]">
        Only your Apple Account email and phone number are saved, as your
        iMessage identity on this Mac-and-chOS account — never an Apple
        Account password, which is never asked for. Mac-and-chOS can't
        sign into Apple directly:{" "}
        {os.messagesBridge
          ? "sending goes through the real Messages app on this Mac, already signed in to your Apple Account there."
          : "in this space messages stay local and aren't sent to anyone; the standalone version on your Mac sends real iMessages through Messages there."}
      </p>
    </>
  );
}

function AccountPane({ os, goPane }: { os: AppProps["os"]; goPane: (p: string) => void }) {
  const queryClient = useQueryClient();
  const [nameDraft, setNameDraft] = useState(os.userName);
  const [nameError, setNameError] = useState("");
  return (
    <>
      <div className="mb-5 flex items-center gap-4 px-1">
        <span className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5a7d6a] to-[#2e4a3e] text-3xl font-semibold text-white">
          {os.userName[0]?.toUpperCase() ?? "?"}
        </span>
        <div>
          <p className="text-lg font-bold">{os.userName}</p>
          <p className="text-[var(--win-dim)]">{os.accountEmail} · Mac-and-chOS account · {os.isOwner ? "Administrator" : "Standard"}</p>
        </div>
      </div>
      <Group title="Name">
        <form
          className="flex gap-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!nameDraft.trim()) {
              setNameError("Name can't be empty.");
              return;
            }
            setNameError("");
            void api
              .renameAccount({ token: os.sessionToken, name: nameDraft.trim() })
              .then(() => queryClient.invalidateQueries({ queryKey: ["state"] }))
              .then(() => os.notify("System Settings", "Name updated."))
              .catch(() => setNameError("Couldn't save the name. Try again."));
          }}
        >
          <input
            {...FIELDS.renameAccount.name}
            aria-label="Full name"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-md bg-black/10 px-3 outline-none dark:bg-white/10"
          />
          <button type="submit" className="rounded-md bg-[var(--accent)] px-3.5 font-medium text-white">
            Save
          </button>
        </form>
        {nameError && <p className="px-4 pb-3 text-[12px] text-[#ff453a]">{nameError}</p>}
      </Group>
      <Group>
        <Row
          label="Account type"
          sub="Your own account on this Mac-and-chOS desktop — not signed in to Apple or Google"
        />
        {os.isOwner && (
          <Row
            label="Gmail"
            sub={(() => {
              try {
                const meta = JSON.parse(os.settings["gmail.meta.v1"] ?? "{}") as {
                  connected?: boolean;
                  email?: string;
                };
                return meta.connected
                  ? `Connected${meta.email ? ` as ${meta.email}` : ""} — Mail shows your real inbox and sends through Gmail`
                  : "Not connected yet — connect it and Mail becomes your real Gmail";
              } catch {
                return "Not connected yet — connect it and Mail becomes your real Gmail";
              }
            })()}
          >
            <a
              className="mac-btn px-3 py-[4px] font-medium"
              href="https://agent.meta.ai/connectors/connect/gmail"
              target="_blank"
              rel="noreferrer"
            >
              Connect Gmail
            </a>
            <button
              type="button"
              className="mac-btn px-3 py-[4px] font-medium"
              onClick={() => os.openApp("mail")}
            >
              Open Mail
            </button>
          </Row>
        )}
        <Row label="Sign-In & Security" sub={os.hasPassword ? "Password is set" : "No password set"} onClick={() => goPane("users")} />
        <Row label="Users & Groups" onClick={() => goPane("users")} />
      </Group>
    </>
  );
}

function GeneralPane({ os, used }: { os: AppProps["os"]; used: number }) {
  const [updateState, setUpdateState] = useState<"idle" | "checking" | "done">("idle");
  const s = os.settings;
  return (
    <>
      <div className="mb-5 flex flex-col items-center text-center">
        <img
          src={macAndChOSLogo}
          alt="Mac-and-chOS logo"
          width={96}
          height={96}
          draggable={false}
          className="mb-3 h-24 w-24 drop-shadow-[0_10px_24px_rgba(0,0,0,0.35)]"
        />
        <h3 className="text-lg font-bold">Mac-and-chOS</h3>
        <p className="text-[var(--win-dim)]">14-inch, Browser Edition</p>
      </div>
      <Group title="Mac-and-chOS app">
        <Row
          label="On your computer's Dock"
          sub="The standalone package includes Mac-and-chOS.app with this logo — drag it to your real Dock (or Applications) and click it to open Mac-and-chOS. On Windows, run “Install Mac-and-chOS (Windows)” to pin it to the taskbar. It never appears in the Dock inside Mac-and-chOS."
        />
      </Group>
      <Group title="About">
        {(
          [
            ["Chip", "Apple silicon (virtual)"],
            ["Memory", "16 GB"],
            ["System", "Mac-and-chOS — Golden Gate-style desktop, in your browser"],
            ["Serial number", "C02BROWSERVM"],
            ["Startup disk", "Mac-and-chOS HD"],
            ["Account", `${os.userName} (${os.accountEmail})`],
          ] as Array<[string, string]>
        ).map(([k, v]) => (
          <Row key={k} label={k}>
            <span className="text-right text-[var(--win-dim)]">{v}</span>
          </Row>
        ))}
      </Group>
      <Group title="Storage">
        <div className="p-4">
          <div className="h-4 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-[var(--accent)]"
              style={{ width: `${Math.max(2, Math.min(100, (used / (512 * 1024 * 1024)) * 100))}%` }}
            />
          </div>
          <p className="mt-1.5 text-[12px] text-[var(--win-dim)]">
            {fmtSize(used)} of 512 GB used by your files here.
          </p>
        </div>
      </Group>
      <Group title="AirDrop & Handoff">
        <Row
          label="AirDrop"
          sub="Who can send you files — same switch as Control Center"
        >
          <Segmented
            label="AirDrop"
            value={
              (s["airdrop"] === "everyone"
                ? "everyone"
                : s["airdrop"] === "contacts" || s["airdrop"] === "on"
                  ? "contacts"
                  : "off") as "off" | "contacts" | "everyone"
            }
            options={[
              { value: "off", label: "Off" },
              { value: "contacts", label: "Contacts Only" },
              { value: "everyone", label: "Everyone" },
            ]}
            onChange={(v) => os.setSetting("airdrop", v)}
          />
        </Row>
        <Row
          label="Handoff"
          sub="Needs your real Apple devices signed into the same Apple Account — a browser desktop can't hand off"
        >
          <span className="text-[var(--win-dim)]">Unavailable here</span>
        </Row>
      </Group>
      <Group>
        <Row
          label="Software Update"
          sub={
            updateState === "checking"
              ? "Checking…"
              : updateState === "done"
                ? "Mac-and-chOS is up to date."
                : "Check for updates"
          }
          onClick={() => {
            setUpdateState("checking");
            setTimeout(() => setUpdateState("done"), 900);
          }}
        />
        <Row label="24-hour time" sub="Menu bar clock">
          <Toggle
            label="24-hour time"
            checked={(s["clock24"] ?? "off") === "on"}
            onChange={(v) => os.setSetting("clock24", v ? "on" : "off")}
          />
        </Row>
        <Row label="Date & Time">
          <span className="flex items-center gap-1.5 text-[var(--win-dim)]">
            <Clock3 size={14} />
            {new Date().toLocaleString("en-US", {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
          </span>
        </Row>
      </Group>
    </>
  );
}

// Settings > Wi-Fi: same toggle and network list as Control
// Center (shared component + shared per-account settings). Click a
// network to switch; secured networks ask for a password, known
// networks join directly. Passwords are never stored.
function WifiPane({ os }: { os: AppProps["os"] }) {
  const on = (os.settings["wifi"] ?? "on") === "on";
  const [note, setNote] = useState("");
  return (
    <>
      <Group>
        <Row
          label="Wi-Fi"
          sub={
            on
              ? currentWifiNetwork(os)
                ? `Connected to ${currentWifiNetwork(os)}`
                : "Not connected"
              : "Off — Safari and Weather are offline"
          }
        >
          <Toggle
            label="Wi-Fi"
            checked={on}
            onChange={(v) => {
              setNote("");
              void setWifiPower(os, v).then((res) => {
                if (!res.ok) setNote(res.error ?? "");
              });
            }}
          />
        </Row>
      </Group>
      <Group title="Networks">
        <div className="px-3.5 py-2.5">
          <WifiNetworks os={os} variant="settings" />
        </div>
      </Group>
      {note && (
        <p role="status" className="px-1 text-[12px] leading-relaxed text-[#ff453a]">
          {note}
        </p>
      )}
      <p className="px-1 text-[12px] leading-relaxed text-[var(--win-dim)]">
        Click a network to switch to it — the name updates in Control
        Center, the menu bar, and here, and your choice is remembered
        for your account. Secured networks ask for a password the
        first time; known networks join directly. Passwords are never
        stored. In the standalone app on your Mac this lists your
        Mac's real Wi-Fi networks and joins them for real — if macOS
        withholds network names, allow Location Services for
        Mac-and-chOS in Privacy &amp; Security. Here in the space a
        browser can't scan, so no networks are listed; turning
        Wi-Fi off takes Safari and Weather offline.
      </p>
    </>
  );
}

// Settings > Bluetooth: same toggle, paired-device list, and
// pairing flow as Control Center (shared component + shared
// per-account settings).
function BluetoothPane({ os }: { os: AppProps["os"] }) {
  const on = (os.settings["bluetooth"] ?? "on") === "on";
  const connected = connectedBluetoothName(os);
  const pairedCount = loadPairedDevices(os).length;
  const [note, setNote] = useState("");
  return (
    <>
      <Group>
        <Row
          label="Bluetooth"
          sub={
            !on
              ? "Off — devices can't connect"
              : connected
                ? `Connected to ${connected}`
                : pairedCount > 0
                  ? `On — ${pairedCount} paired device${pairedCount === 1 ? "" : "s"}`
                  : "On — pair real nearby devices from here or Control Center"
          }
        >
          <Toggle
            label="Bluetooth"
            checked={on}
            onChange={(v) => {
              setNote("");
              void setBluetoothPower(os, v).then((res) => {
                if (!res.ok) setNote(res.error ?? "");
              });
            }}
          />
        </Row>
      </Group>
      <Group title="My Devices">
        <div className="px-3.5 py-2.5">
          <BluetoothDevices os={os} variant="settings" />
        </div>
      </Group>
      {note && (
        <p role="status" className="px-1 text-[12px] leading-relaxed text-[#ff453a]">
          {note}
        </p>
      )}
      <p className="px-1 text-[12px] leading-relaxed text-[var(--win-dim)]">
        Already-paired devices show here and in Control Center with
        their type, connected state, and battery where they report
        it. In the standalone app on your Mac this is your Mac's real
        paired list; in this space it shows devices this browser was
        granted and devices paired through Mac-and-chOS, remembered
        for your account. The on/off switch here, in Control Center,
        and in the menu bar are the same switch.
      </p>
    </>
  );
}

// Settings > Network: live state shared with Control Center, plus the
// browser's real connection info where it shares it (no fake IPs).
function NetworkPane({
  os,
  goPane,
}: {
  os: AppProps["os"];
  goPane: (p: string) => void;
}) {
  const s = os.settings;
  const on = (key: string, dflt = "on") => (s[key] ?? dflt) === "on";
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const conn = (
    navigator as Navigator & {
      connection?: { effectiveType?: string; downlink?: number };
    }
  ).connection;
  return (
    <>
      <Group>
        <Row
          label="Wi-Fi"
          sub={on("wifi") ? (currentWifiNetwork(os) ? `Connected to ${currentWifiNetwork(os)}` : "Not connected") : "Off"}
          onClick={() => goPane("wifi")}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${on("wifi") ? "bg-[#34c759]" : "bg-[#ff453a]"}`} />
        </Row>
        <Row
          label="Bluetooth"
          sub={
            on("bluetooth")
              ? connectedBluetoothName(os)
                ? `Connected to ${connectedBluetoothName(os)}`
                : loadPairedDevices(os).length > 0
                  ? `On — ${loadPairedDevices(os).length} paired`
                  : "On"
              : "Off"
          }
          onClick={() => goPane("bluetooth")}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${on("bluetooth") ? "bg-[#34c759]" : "bg-[#8e8e93]"}`} />
        </Row>
        <Row
          label="AirDrop"
          sub={
            s["airdrop"] === "everyone"
              ? "Everyone"
              : s["airdrop"] === "contacts" || s["airdrop"] === "on"
                ? "Contacts Only"
                : "Off"
          }
          onClick={() => goPane("general")}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              s["airdrop"] && s["airdrop"] !== "off" ? "bg-[#34c759]" : "bg-[#8e8e93]"
            }`}
          />
        </Row>
      </Group>
      <Group title="This Device's Connection">
        <Row label="Internet">
          <span className="text-[var(--win-dim)]">
            {online ? "Online" : "Offline (browser reports no connection)"}
          </span>
        </Row>
        {conn?.effectiveType && (
          <Row label="Connection type">
            <span className="text-[var(--win-dim)]">
              {conn.effectiveType}
              {conn.downlink ? ` · ~${conn.downlink} Mbps` : ""}
            </span>
          </Row>
        )}
      </Group>
      <p className="px-1 text-[12px] leading-relaxed text-[var(--win-dim)]">
        Wi-Fi, Bluetooth, and AirDrop here are the same switches as
        Control Center — change one and the other updates immediately.
      </p>
    </>
  );
}

// Settings > Displays > Screen Mirroring: same shared stream as
// Control Center.
function MirrorRow({ os }: { os: AppProps["os"] }) {
  const [active, setActive] = useState(mirrorActive());
  const [note, setNote] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => onMirrorChange(() => setActive(mirrorActive())), []);
  useEffect(() => {
    const stream = getMirrorStream();
    if (active && videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => {});
    }
  }, [active]);
  void os;
  return (
    <>
      <Row
        label="Screen Mirroring"
        sub={active ? "Mirroring — same as Control Center" : "Mirror a screen or window here"}
      >
        {active ? (
          <button
            type="button"
            aria-label="Stop screen mirroring"
            onClick={() => stopMirroring()}
            className="mac-btn px-3 py-1 font-medium"
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            aria-label="Start screen mirroring"
            onClick={() => {
              setNote("");
              startMirroring().catch(() =>
                setNote("Screen sharing was cancelled or blocked by the browser."),
              );
            }}
            className="mac-btn px-3 py-1 font-medium"
          >
            Mirror…
          </button>
        )}
      </Row>
      {active && (
        <div className="px-3.5 pb-3">
          <video
            ref={videoRef}
            aria-label="Mirrored screen preview"
            className="aspect-video w-full rounded-[10px] bg-black object-contain"
            muted
            playsInline
          />
        </div>
      )}
      {note && (
        <p role="status" className="px-3.5 pb-2.5 text-[12px] text-[var(--win-dim)]">
          {note}
        </p>
      )}
    </>
  );
}

function BatteryPane({ os }: { os: AppProps["os"] }) {
  const [battery, setBattery] = useState<{ level: number; charging: boolean } | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (e: string, fn: () => void) => void;
      }>;
    };
    nav
      .getBattery?.()
      .then((b) => {
        const update = () => setBattery({ level: Math.round(b.level * 100), charging: b.charging });
        update();
        b.addEventListener("levelchange", update);
        b.addEventListener("chargingchange", update);
      })
      .catch(() => {});
  }, []);
  const lowPower = (os.settings["lowPower"] ?? "off") === "on";
  return (
    <>
      <Group>
        <Row label="Battery level" sub={battery ? (battery.charging ? "Charging" : "On battery") : "This browser doesn't report a battery"}>
          <span className="text-[var(--win-dim)]">{battery ? `${battery.level}%` : "—"}</span>
        </Row>
        {battery && (
          <div className="px-4 pb-3">
            <div className="h-3 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
              <div
                className={`h-full rounded-full ${battery.level <= 20 ? "bg-[#ff453a]" : "bg-[#34c759]"}`}
                style={{ width: `${battery.level}%` }}
              />
            </div>
          </div>
        )}
        <Row label="Low Power Mode" sub="Dims the display and reduces motion">
          <Toggle
            label="Low Power Mode"
            checked={lowPower}
            onChange={(v) => {
              os.setSetting("lowPower", v ? "on" : "off");
              if (v) {
                os.setSetting("brightness", "70");
                os.setSetting("reduceMotion", "on");
              }
            }}
          />
        </Row>
      </Group>
      <p className="flex items-center gap-1.5 px-1 text-[12px] text-[var(--win-dim)]">
        <User size={13} /> Battery level comes from this device when the browser shares it.
      </p>
    </>
  );
}

function UsersPane({ os }: { os: AppProps["os"] }) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [verify, setVerify] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["state"] });

  const submitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      setEmailError("Enter a valid email address.");
      return;
    }
    setEmailBusy(true);
    try {
      const res = await api.changeEmail({
        token: os.sessionToken,
        newEmail: newEmail.trim(),
        currentPassword: emailPassword,
      });
      if (!res.ok) {
        setEmailError(res.error || "Couldn't change the email.");
        return;
      }
      setNewEmail("");
      setEmailPassword("");
      await refresh();
      os.notify(
        "Users & Groups",
        `Email changed. Sign in with ${res.account?.email ?? "your new email"} from now on.`,
      );
    } catch {
      setEmailError("Couldn't change the email. Try again.");
    } finally {
      setEmailBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (next.length < 1) {
      setError("Enter a new password.");
      return;
    }
    if (next !== verify) {
      setError("Passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.setPassword({ token: os.sessionToken, currentPassword: current, newPassword: next });
      if (!res.ok) {
        setError(res.error || "Couldn't set the password.");
        return;
      }
      setCurrent("");
      setNext("");
      setVerify("");
      await refresh();
      os.notify(
        "Users & Groups",
        os.hasPassword
          ? "Password changed. Use it next time you log in."
          : "Password set. You'll need it at the login screen.",
      );
    } catch {
      setError("Couldn't set the password. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await api.removePassword({ token: os.sessionToken, currentPassword: current });
      if (!res.ok) {
        setError(res.error || "Couldn't remove the password.");
        return;
      }
      setCurrent("");
      setRemoving(false);
      await refresh();
      os.notify("Users & Groups", "Password removed. Login is click-to-enter again.");
    } catch {
      setError("Couldn't remove the password. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const field =
    "h-9 w-full rounded-md bg-black/10 px-3 outline-none focus:ring-2 focus:ring-[var(--accent)] dark:bg-white/10";

  return (
    <>
      <div className="mb-5 flex items-center gap-4 px-1">
        <span className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5a7d6a] to-[#2e4a3e] text-3xl font-semibold text-white">
          {os.userName[0]?.toUpperCase() ?? "?"}
        </span>
        <div>
          <p className="text-lg font-bold">{os.userName}</p>
          <p className="text-[var(--win-dim)]">{os.isOwner ? "Administrator" : "Standard"} · {os.accountEmail} · {os.home}</p>
          <p className="text-[var(--win-dim)]">
            {os.hasPassword ? "Password is set" : "No password set"}
          </p>
        </div>
      </div>

      <Group title="Email">
        <form onSubmit={submitEmail} className="space-y-3 p-4">
          <p className="leading-relaxed text-[var(--win-dim)]">
            You sign in as <span className="font-medium text-[var(--win-text)]">{os.accountEmail}</span>.
            Changing it moves your desktop, files, and settings to the new
            email — sign in with it from then on. No email is sent or
            verified; this is your local Mac-and-chOS account.
          </p>
          <div>
            <label htmlFor="email-new" className="mb-1 block font-medium">
              New email
            </label>
            <input
              {...FIELDS.changeEmail.newEmail}
              id="email-new"
              aria-label="New email"
              type="email"
              autoComplete="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="you@example.com"
              className={field}
            />
          </div>
          {os.hasPassword && (
            <div>
              <label htmlFor="email-password" className="mb-1 block font-medium">
                Current password
              </label>
              <input
                {...FIELDS.changeEmail.currentPassword}
                id="email-password"
                aria-label="Current password for email change"
                type="password"
                autoComplete="current-password"
                value={emailPassword}
                onChange={(e) => setEmailPassword(e.target.value)}
                className={field}
              />
            </div>
          )}
          {emailError && (
            <p role="alert" className="text-[12.5px] font-medium text-[#ff453a]">
              {emailError}
            </p>
          )}
          <button
            type="submit"
            disabled={emailBusy}
            className="rounded-md bg-[var(--accent)] px-4 py-1.5 font-medium text-white disabled:opacity-50"
          >
            {emailBusy ? "Saving…" : "Change Email"}
          </button>
        </form>
      </Group>

      <Group title={os.hasPassword ? "Change Password" : "Set Password"}>
        <form onSubmit={submit} className="space-y-3 p-4">
          {os.hasPassword && (
            <div>
              <label htmlFor="pw-current" className="mb-1 block font-medium">
                Current password
              </label>
              <input
                {...FIELDS.setPassword.currentPassword}
                id="pw-current"
                aria-label="Current password"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                className={field}
              />
            </div>
          )}
          <div>
            <label htmlFor="pw-new" className="mb-1 block font-medium">
              New password
            </label>
            <input
              {...FIELDS.setPassword.newPassword}
              id="pw-new"
              aria-label="New password"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className={field}
            />
          </div>
          <div>
            <label htmlFor="pw-verify" className="mb-1 block font-medium">
              Verify
            </label>
            <input
              {...FIELDS.setPassword.newPassword}
              id="pw-verify"
              aria-label="Verify password"
              type="password"
              autoComplete="new-password"
              value={verify}
              onChange={(e) => setVerify(e.target.value)}
              className={field}
            />
          </div>
          {error && <p className="text-[12.5px] font-medium text-[#ff453a]">{error}</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-[var(--accent)] px-4 py-1.5 font-medium text-white disabled:opacity-50"
            >
              {busy ? "Saving…" : os.hasPassword ? "Change Password" : "Set Password"}
            </button>
            {os.hasPassword && !removing && (
              <button
                type="button"
                onClick={() => setRemoving(true)}
                className="rounded-md bg-black/10 px-4 py-1.5 font-medium dark:bg-white/10"
              >
                Remove Password…
              </button>
            )}
          </div>
          <p className="text-[12px] leading-relaxed text-[var(--win-dim)]">
            The password is stored only as a scrambled hash — never in plain
            text. You'll need it at the login screen; keep it somewhere safe.
          </p>
        </form>
      </Group>

      {os.hasPassword && removing && (
        <Group title="Remove Password">
          <div className="space-y-3 p-4">
            <p className="leading-relaxed">
              Enter your current password to remove it. Login will go back to
              click-to-enter.
            </p>
            <input
              {...FIELDS.removePassword.currentPassword}
              aria-label="Current password to remove"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={field}
            />
            {error && <p className="text-[12.5px] font-medium text-[#ff453a]">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void remove()}
                className="rounded-md bg-[#ff453a] px-4 py-1.5 font-medium text-white disabled:opacity-50"
              >
                Remove Password
              </button>
              <button
                type="button"
                onClick={() => setRemoving(false)}
                className="rounded-md bg-black/10 px-4 py-1.5 font-medium dark:bg-white/10"
              >
                Cancel
              </button>
            </div>
          </div>
        </Group>
      )}

      <Group title="This Device">
        <Row
          label="Automatic sign-in"
          sub="Off — Mac-and-chOS always starts signed out at the login screen, on this device and on a device that has never opened it. Your password is required before your desktop, Mail, or Spotify opens; nobody is signed in as you by default."
        >
          <span className="font-medium text-[var(--win-dim)]">Off</span>
        </Row>
      </Group>

      <Group title="Accounts on This Mac">
        {os.accounts.map((account) => (
          <Row
            key={account.email}
            label={account.name}
            sub={`${account.email}${account.isOwner ? " · Administrator" : ""}`}
          >
            {account.email === os.accountEmail && (
              <span className="text-[var(--win-dim)]">Signed in</span>
            )}
          </Row>
        ))}
        <div className="p-4">
          <p className="mb-3 leading-relaxed text-[var(--win-dim)]">
            Each person signs in with their own email and gets their own
            files and settings. Signing out — and every fresh open —
            leaves this Mac at the login screen with nobody signed in.
            Your account may be preselected there, but its password is
            still required.
          </p>
          <button
            type="button"
            onClick={() => os.signOut()}
            className="rounded-md bg-black/10 px-4 py-1.5 font-medium dark:bg-white/10"
          >
            Sign Out {os.userName}…
          </button>
        </div>
      </Group>
    </>
  );
}

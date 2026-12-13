// Shared Wi-Fi network list for the menu-bar Wi-Fi menu, Control
// Center, and System Settings > Wi-Fi — same live state, same
// per-account persistence,
// like real macOS: current network with checkmark, signal and lock
// icons, click another network to switch, password prompt for
// secured networks, remembered networks join directly.
//
// Sources, in order: the standalone local-server bridge (the Mac's
// real networks; joining sends the password Brian entered to the
// local server once and never stores it), otherwise the in-desktop
// Mac-and-chOS network set. The current network, on/off state, and
// known-network names (never passwords) persist per account in
// settings, so Control Center, Settings, the menu bar, and Safari's
// online/offline state always agree.

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Lock, RefreshCw } from "lucide-react";
import type { OS } from "./os";
import {
fetchWifiBridge,
isLocalStandalone,
joinWifiBridge,
wifiPowerBridge,
type BridgeWifiState,
} from "./devices";

export interface WifiNetwork {
  ssid: string;
  /** 0–100 signal strength. */
  signal: number;
  secured: boolean;
  known: boolean;
}

export function currentWifiNetwork(os: OS): string {
  return os.settings["wifiNetwork"] ?? "HomeNetwork";
}

export function loadKnownWifi(os: OS): string[] {
  try {
    const raw = os.settings["wifiKnown.v1"];
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (s): s is string => typeof s === "string" && s.length > 0,
        );
      }
    }
  } catch {
    /* fall through */
  }
  return [currentWifiNetwork(os)];
}

/**
 * Turn Wi-Fi on/off everywhere at once: the shared per-account
 * setting (Safari/Weather follow it), plus the Mac's real radio in
 * standalone mode.
 */
export async function setWifiPower(
  os: OS,
  on: boolean,
): Promise<{ ok: boolean; error?: string }> {
  os.setSetting("wifi", on ? "on" : "off");
  if (!isLocalStandalone()) return { ok: true };
  const res = await wifiPowerBridge(on);
  if (!res.ok && res.error !== "not-standalone") {
    return { ok: false, error: res.error };
  }
  return { ok: true };
}

// The in-desktop network set for the Muse space, where a browser
// cannot scan for real networks. Generic names only; the current
// network and any remembered networks merge in beside these.
const DESKTOP_NETWORKS: Array<Omit<WifiNetwork, "known">> = [
  { ssid: "HomeNetwork", signal: 92, secured: true },
  { ssid: "HomeNetwork-5G", signal: 78, secured: true },
  { ssid: "Guest Network", signal: 71, secured: false },
  { ssid: "Office", signal: 64, secured: true },
  { ssid: "Coffee Shop", signal: 58, secured: false },
  { ssid: "Neighbor's Wi-Fi", signal: 43, secured: true },
  { ssid: "Airport Free WiFi", signal: 28, secured: false },
];

function desktopNetworks(os: OS): WifiNetwork[] {
  const known = new Set(loadKnownWifi(os));
  const current = currentWifiNetwork(os);
  known.add(current);
  const list = DESKTOP_NETWORKS.map((n) => ({
    ...n,
    known: known.has(n.ssid),
  }));
  for (const ssid of known) {
    if (!list.some((n) => n.ssid === ssid)) {
      list.push({
        ssid,
        signal: ssid === current ? 88 : 55,
        secured: true,
        known: true,
      });
    }
  }
  return list;
}

function SignalBars({ signal }: { signal: number }) {
  const filled = signal >= 75 ? 4 : signal >= 50 ? 3 : signal >= 25 ? 2 : 1;
  return (
    <span aria-hidden className="flex shrink-0 items-end gap-[2px]">
      {[5, 8, 11, 14].map((h, i) => (
        <span
          key={h}
          className={`w-[3px] rounded-full ${
            i < filled ? "bg-current" : "bg-current opacity-25"
          }`}
          style={{ height: h }}
        />
      ))}
    </span>
  );
}

export function WifiNetworks({
  os,
  variant,
}: {
  os: OS;
  variant: "panel" | "settings" | "menu";
}) {
  const on = (os.settings["wifi"] ?? "on") === "on";
  const current = currentWifiNetwork(os);
  const [bridge, setBridge] = useState<BridgeWifiState | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState("");
  const [passwordFor, setPasswordFor] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const osRef = useRef(os);
  osRef.current = os;
  const bridgeSeenRef = useRef(false);

  const saveKnown = useCallback((ssids: string[]) => {
    const unique = [...new Set(ssids.filter(Boolean))];
    const raw = JSON.stringify(unique);
    if (osRef.current.settings["wifiKnown.v1"] !== raw) {
      osRef.current.setSetting("wifiKnown.v1", raw);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const state = await fetchWifiBridge();
      setBridge(state);
      if (state) {
        // The Mac's real state wins: current network always, radio
        // power when the bridge is first discovered.
        if (state.current && state.current !== currentWifiNetwork(osRef.current)) {
          osRef.current.setSetting("wifiNetwork", state.current);
        }
        if (!bridgeSeenRef.current && state.powered !== null) {
          osRef.current.setSetting("wifi", state.powered ? "on" : "off");
        }
        bridgeSeenRef.current = true;
        const known = new Set(loadKnownWifi(osRef.current));
        for (const n of state.networks) if (n.known) known.add(n.ssid);
        if (state.current) known.add(state.current);
        saveKnown([...known]);
      }
    } finally {
      setLoading(false);
    }
  }, [saveKnown]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const knownSet = new Set(loadKnownWifi(os));
  knownSet.add(current);
  const networks: WifiNetwork[] = bridge
    ? bridge.networks.map((n) => ({
        ...n,
        known: n.known || knownSet.has(n.ssid),
      }))
    : desktopNetworks(os);
  if (on && current && !networks.some((n) => n.ssid === current)) {
    networks.push({ ssid: current, signal: 80, secured: true, known: true });
  }
  const currentNetwork = on
    ? networks.find((n) => n.ssid === current)
    : undefined;
  const others = networks
    .filter((n) => n.ssid !== current || !on)
    .sort((a, b) => b.signal - a.signal);

  const join = async (network: WifiNetwork, enteredPassword?: string) => {
    setError("");
    setNote("");
    if (on && network.ssid === current) {
      setNote(`Already connected to ${network.ssid}.`);
      return;
    }
    if (network.secured && !network.known && enteredPassword === undefined) {
      setPasswordFor(network.ssid);
      setPassword("");
      setShowPassword(false);
      return;
    }
    if (
      network.secured &&
      !network.known &&
      enteredPassword !== undefined &&
      (enteredPassword.length < 8 || enteredPassword.length > 63)
    ) {
      setError("Wi-Fi passwords are 8 to 63 characters. Check it and try again.");
      return;
    }
    setJoining(network.ssid);
    try {
      if (bridge) {
        const res = await joinWifiBridge(network.ssid, enteredPassword);
        if (!res.ok) {
          setError(
            res.error ??
              `Couldn't join ${network.ssid}. Check the password and try again.`,
          );
          return;
        }
        osRef.current.setSetting("wifi", "on");
        osRef.current.setSetting("wifiNetwork", res.current || network.ssid);
      } else {
        // In-desktop join: brief connecting state, then the switch
        // lands everywhere (tile, Settings, menu bar, Safari).
        await new Promise((r) => window.setTimeout(r, 700));
        osRef.current.setSetting("wifi", "on");
        osRef.current.setSetting("wifiNetwork", network.ssid);
      }
      saveKnown([...loadKnownWifi(osRef.current), network.ssid]);
      setPasswordFor("");
      setPassword("");
      setNote(`Connected to ${network.ssid}.`);
      if (bridge) window.setTimeout(() => void refresh(), 800);
    } finally {
      setJoining("");
    }
  };

  const forget = (ssid: string) => {
    saveKnown(loadKnownWifi(osRef.current).filter((s) => s !== ssid));
    setNote(`Forgot ${ssid}. You'll need its password to join again.`);
  };

  const dim = variant === "settings" ? "text-[var(--win-dim)]" : "opacity-70";
  const btn =
    variant === "settings"
      ? "mac-btn shrink-0 px-3 py-1 text-[12.5px] font-medium disabled:opacity-50"
      : "shrink-0 rounded-full bg-black/8 px-3 py-1 text-[12px] font-semibold transition hover:bg-black/14 active:scale-95 disabled:opacity-50 dark:bg-white/16 dark:hover:bg-white/24";

  const renderRow = (network: WifiNetwork, isCurrent: boolean) => {
    const isJoining = joining === network.ssid;
    const sub = isJoining
      ? "Connecting…"
      : isCurrent
        ? "Connected"
        : network.known
          ? "Known network"
          : network.secured
            ? "Secured"
            : "Open network";
    return (
      <li key={network.ssid}>
        <div
          className={`flex items-center gap-2 ${
            variant === "settings"
              ? "border-b border-[var(--win-border)] last:border-0"
              : ""
          }`}
        >
          <button
            type="button"
            aria-label={`${network.ssid}, ${sub}, signal ${network.signal} percent${
              network.secured ? ", secured" : ", open"
            }${isCurrent ? "" : ". Join this network"}`}
            aria-current={isCurrent ? "true" : undefined}
            disabled={Boolean(joining)}
            onClick={() => void join(network)}
            className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] px-1.5 py-2 text-left transition disabled:opacity-60 ${
              variant === "settings"
                ? "hover:bg-black/5 dark:hover:bg-white/5"
                : "hover:bg-black/6 dark:hover:bg-white/10"
            }`}
          >
            <span aria-hidden className="flex w-4 shrink-0 justify-center">
              {isCurrent && <Check size={15} strokeWidth={2.6} />}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={`block truncate text-[13px] leading-tight ${
                  isCurrent ? "font-semibold" : "font-medium"
                }`}
              >
                {network.ssid}
              </span>
              <span className={`block truncate text-[11.5px] leading-tight ${dim}`}>
                {sub}
              </span>
            </span>
            {network.secured && (
              <Lock size={12} aria-hidden className={`shrink-0 ${dim}`} />
            )}
            {isJoining ? (
              <RefreshCw size={14} aria-hidden className="shrink-0 animate-spin" />
            ) : (
              <SignalBars signal={network.signal} />
            )}
          </button>
          {variant === "settings" && network.known && !isCurrent && (
            <button
              type="button"
              aria-label={`Forget network ${network.ssid}`}
              onClick={() => forget(network.ssid)}
              className={btn}
            >
              Forget
            </button>
          )}
        </div>
        {passwordFor === network.ssid && (
          <form
            className={`mx-1.5 mb-2 rounded-[12px] p-3 ${
              variant === "settings"
                ? "bg-black/5 dark:bg-white/6"
                : "bg-black/6 dark:bg-white/10"
            }`}
            onSubmit={(e) => {
              e.preventDefault();
              void join(network, password);
            }}
          >
            <label
              htmlFor={`wifi-password-${variant}`}
              className="block text-[12.5px] font-semibold"
            >
              Password for “{network.ssid}”
            </label>
            <input
              id={`wifi-password-${variant}`}
              aria-label={`Password for ${network.ssid}`}
              type={showPassword ? "text" : "password"}
              autoFocus
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className={`mt-2 h-[30px] w-full rounded-[8px] px-2.5 text-[13px] outline-none ${
                variant === "settings"
                  ? "mac-searchfield"
                  : "bg-white/75 text-black placeholder:text-black/40 dark:bg-black/30 dark:text-white dark:placeholder:text-white/50"
              }`}
            />
            <label className={`mt-2 flex items-center gap-1.5 text-[12px] ${dim}`}>
              <input
                type="checkbox"
                aria-label="Show password"
                checked={showPassword}
                onChange={(e) => setShowPassword(e.target.checked)}
              />
              Show password
            </label>
            {error && (
              <p role="alert" className="mt-2 text-[12px] leading-snug text-[#ff453a]">
                {error}
              </p>
            )}
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                aria-label={`Cancel joining ${network.ssid}`}
                onClick={() => {
                  setPasswordFor("");
                  setPassword("");
                  setError("");
                }}
                className={btn}
              >
                Cancel
              </button>
              <button
                type="submit"
                aria-label={`Join ${network.ssid}`}
                disabled={!password || joining === network.ssid}
                className={`${btn} ${
                  variant === "settings"
                    ? "mac-btn-primary"
                    : "!bg-[#0a84ff] !text-white"
                }`}
              >
                {joining === network.ssid ? "Joining…" : "Join"}
              </button>
            </div>
          </form>
        )}
      </li>
    );
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className={`text-[12px] font-medium ${dim}`}>
          {bridge ? "Networks on this Mac" : "Wi-Fi Networks"}
        </p>
        <button
          type="button"
          aria-label="Refresh Wi-Fi networks"
          disabled={loading}
          onClick={() => void refresh()}
          className={`${btn} flex items-center gap-1.5`}
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {!on ? (
        <div className="mt-2">
          <p className={`text-[12.5px] leading-snug ${dim}`}>
            Wi-Fi is off. Safari and Weather are offline until you turn
            it back on.
          </p>
          <button
            type="button"
            aria-label="Turn Wi-Fi on"
            onClick={() => {
              void setWifiPower(osRef.current, true).then((res) => {
                if (!res.ok) {
                  setNote(
                    res.error ??
                      "Couldn't turn Wi-Fi on on this Mac — try your Mac's Wi-Fi menu.",
                  );
                }
              });
            }}
            className={`${btn} mt-2.5`}
          >
            Turn Wi-Fi On
          </button>
        </div>
      ) : (
        <>
          {currentNetwork && (
            <>
              <p className={`mt-2 text-[11px] font-semibold uppercase tracking-wide ${dim}`}>
                Current Network
              </p>
              <ul aria-label="Current Wi-Fi network">
                {renderRow(currentNetwork, true)}
              </ul>
            </>
          )}
          <p className={`mt-2 text-[11px] font-semibold uppercase tracking-wide ${dim}`}>
            Other Networks
          </p>
          {loading && others.length === 0 ? (
            <p className={`mt-1.5 text-[12.5px] ${dim}`}>Looking for networks…</p>
          ) : others.length === 0 ? (
            <p className={`mt-1.5 text-[12.5px] ${dim}`}>
              No other networks in range.
            </p>
          ) : (
            <ul aria-label="Other Wi-Fi networks">
              {others.map((n) => renderRow(n, false))}
            </ul>
          )}
        </>
      )}

      {error && !passwordFor && (
        <p role="alert" className="mt-2 text-[12px] leading-snug text-[#ff453a]">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className={`mt-2 text-[12px] leading-snug ${dim}`}>
          {note}
        </p>
      )}
      {!bridge && variant !== "settings" && (
        <p className={`mt-2 text-[11px] leading-snug ${dim}`}>
          Mac-and-chOS networks — the standalone app shows your Mac's
          real Wi-Fi.
        </p>
      )}
    </div>
  );
}

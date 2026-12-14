// Shared Bluetooth device list for the menu-bar Bluetooth menu,
// Control Center, and System Settings > Bluetooth — same live state,
// same persisted paired list
// (per account, in settings), like the real macOS Bluetooth menu:
// type icon, name, connected state, battery, Connect/Disconnect/
// Forget.
//
// Sources, in order: the standalone local-server bridge (the Mac's
// already-paired devices), navigator.bluetooth.getDevices()
// (previously granted in this browser), and devices paired through
// Mac-and-chOS persisted per account. The paired list always shows,
// even where the browser radio is unavailable — that state is a
// note under the list, not a dead end. No fake devices, and no
// device names are hardcoded: everything listed came from one of
// those sources.

import { useCallback, useEffect, useRef, useState } from "react";
import {
Bluetooth,
Camera,
Ear,
Gamepad2,
Headphones,
Keyboard,
Laptop,
Mouse,
Printer,
RefreshCw,
Smartphone,
Speaker,
Tablet,
Trash2,
Tv,
Watch,
} from "lucide-react";
import type { OS } from "./os";
import {
bluetoothAvailability,
bluetoothBridgeAction,
bluetoothConnected,
bluetoothDeviceKind,
bluetoothLive,
bluetoothPowerBridge,
connectBluetoothDevice,
disconnectBluetoothDevice,
fetchBluetoothBridge,
forgetBluetoothDevice,
isLocalStandalone,
onBluetoothChange,
pairBluetoothDevice,
restoreBluetoothDevices,
scanBluetoothBridge,
type NearbyBluetoothDevice,
type BridgeBluetoothState,
type BtAvailability,
type BtConnectionInfo,
type BtDeviceKind,
} from "./devices";

export interface PairedDevice {
  id: string;
  name: string;
  kind: BtDeviceKind;
  /** mac = standalone bridge scan, browser = Web Bluetooth grant,
   * remembered = paired through Mac-and-chOS earlier. */
  source: "mac" | "browser" | "remembered";
  address?: string;
  battery?: number | null;
  /** Live connected state (bridge/GATT); never persisted. */
  connected?: boolean;
}

const KINDS: BtDeviceKind[] = [
  "speaker", "headphones", "earbuds", "mouse", "controller",
  "keyboard", "watch", "phone", "computer", "tablet", "tv",
  "printer", "camera", "generic",
];

export function loadPairedDevices(os: OS): PairedDevice[] {
  try {
    const raw = os.settings["btDevices.v1"];
    if (raw) {
      const parsed = JSON.parse(raw) as Array<Partial<PairedDevice>>;
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (d) =>
              d && typeof d.id === "string" && typeof d.name === "string" && d.name,
          )
          .map((d) => ({
            id: d.id as string,
            name: d.name as string,
            kind:
              d.kind && KINDS.includes(d.kind)
                ? d.kind
                : bluetoothDeviceKind(d.name as string),
            source:
              d.source === "mac" || d.source === "browser"
                ? d.source
                : "remembered",
            address: typeof d.address === "string" ? d.address : undefined,
            battery: typeof d.battery === "number" ? d.battery : null,
          }));
      }
    }
  } catch {
    /* fall through to legacy */
  }
  const legacy = os.settings["btDevice"];
  return legacy
    ? [
        {
          id: `legacy:${legacy}`,
          name: legacy,
          kind: bluetoothDeviceKind(legacy),
          source: "remembered" as const,
          battery: null,
        },
      ]
    : [];
}

/** The connected device's name for the Control Center tile/menu bar. */
export function connectedBluetoothName(os: OS): string {
  return os.settings["btConnectedName"] ?? "";
}

/**
 * Turn Bluetooth on/off everywhere at once: the shared per-account
 * setting, plus the Mac's real radio in standalone mode.
 */
export async function setBluetoothPower(
  os: OS,
  on: boolean,
): Promise<{ ok: boolean; error?: string }> {
  os.setSetting("bluetooth", on ? "on" : "off");
  if (!isLocalStandalone()) return { ok: true };
  const res = await bluetoothPowerBridge(on);
  if (!res.ok && res.error !== "not-standalone") {
    // The bridge may not implement power yet; the desktop switch
    // still flips and the device list reports the Mac's real state.
    return { ok: false, error: res.error };
  }
  return { ok: true };
}

function kindIcon(kind: BtDeviceKind, size = 16) {
  switch (kind) {
    case "speaker":
      return <Speaker size={size} />;
    case "headphones":
      return <Headphones size={size} />;
    case "earbuds":
      return <Ear size={size} />;
    case "mouse":
      return <Mouse size={size} />;
    case "controller":
      return <Gamepad2 size={size} />;
    case "keyboard":
      return <Keyboard size={size} />;
    case "watch":
      return <Watch size={size} />;
    case "phone":
      return <Smartphone size={size} />;
    case "computer":
      return <Laptop size={size} />;
    case "tablet":
      return <Tablet size={size} />;
    case "tv":
      return <Tv size={size} />;
    case "printer":
      return <Printer size={size} />;
    case "camera":
      return <Camera size={size} />;
    default:
      return <Bluetooth size={size} />;
  }
}

const normName = (name: string) => name.trim().toLowerCase();

/**
 * Merge one incoming device into the list. Exact id/address matches
 * always merge; a name match merges only when it is unambiguous, so
 * two genuinely distinct devices that share a name (two controllers,
 * two mice) both stay listed, like the real menu.
 */
function mergeDevice(list: PairedDevice[], incoming: PairedDevice): PairedDevice[] {
  const exact = list.findIndex(
    (d) =>
      d.id === incoming.id ||
      (incoming.address && d.address && d.address === incoming.address),
  );
  const nameMatches = list
    .map((d, i) => (normName(d.name) === normName(incoming.name) ? i : -1))
    .filter((i) => i >= 0);
  const idx = exact >= 0 ? exact : nameMatches.length === 1 ? nameMatches[0]! : -1;
  if (idx < 0) return [...list, incoming];
  const prev = list[idx]!;
  const next = [...list];
  next[idx] = {
    ...prev,
    ...incoming,
    // Keep the browser-grant id when we have one: GATT connect and
    // getDevices key off it.
    id: prev.source === "browser" ? prev.id : incoming.id,
    kind: incoming.kind !== "generic" ? incoming.kind : prev.kind,
    battery: incoming.battery ?? prev.battery ?? null,
    address: incoming.address ?? prev.address,
    connected: incoming.connected ?? prev.connected,
  };
  return next;
}

const sortDevices = (list: PairedDevice[]) =>
  [...list].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );

export function BluetoothDevices({
  os,
  variant,
}: {
  os: OS;
  variant: "panel" | "settings" | "menu";
}) {
  const on = (os.settings["bluetooth"] ?? "on") === "on";
  const [availability, setAvailability] = useState<BtAvailability | null>(null);
  const [bridge, setBridge] = useState<BridgeBluetoothState | null>(null);
  const [devices, setDevices] = useState<PairedDevice[]>(() =>
    sortDevices(loadPairedDevices(os)),
  );
  const [info, setInfo] = useState<Record<string, BtConnectionInfo>>({});
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState("");
  const [showPairHelp, setShowPairHelp] = useState(false);
  const [nearby, setNearby] = useState<NearbyBluetoothDevice[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [, setTick] = useState(0);
  const osRef = useRef(os);
  osRef.current = os;
  const devicesRef = useRef(devices);
  devicesRef.current = devices;

  const persist = useCallback((next: PairedDevice[]) => {
    const sorted = sortDevices(next);
    setDevices(sorted);
    const stored = sorted.map(({ connected: _connected, ...rest }) => rest);
    const raw = JSON.stringify(stored);
    if (osRef.current.settings["btDevices.v1"] !== raw) {
      osRef.current.setSetting("btDevices.v1", raw);
    }
    const connectedName =
      sorted.find((d) => d.connected || bluetoothConnected(d.id))?.name ?? "";
    if (osRef.current.settings["btConnectedName"] !== connectedName) {
      osRef.current.setSetting("btConnectedName", connectedName);
    }
    const legacy = connectedName || sorted[0]?.name || "";
    if (osRef.current.settings["btDevice"] !== legacy) {
      osRef.current.setSetting("btDevice", legacy);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [avail, bridgeState, restored] = await Promise.all([
        bluetoothAvailability(),
        fetchBluetoothBridge(),
        restoreBluetoothDevices(),
      ]);
      setAvailability(avail);
      setBridge(bridgeState);
      const remembered = loadPairedDevices(osRef.current);
      let merged: PairedDevice[];
      if (bridgeState && bridgeState.available) {
        // The Mac's paired list is authoritative for Mac devices;
        // browser-granted/remembered ones merge in beside it.
        merged = bridgeState.devices.map((d) => ({
          id: d.id,
          name: d.name,
          kind: d.kind,
          source: "mac" as const,
          address: d.address || undefined,
          battery: d.battery,
          connected: d.connected,
        }));
        for (const d of remembered) {
          if (d.source !== "mac") merged = mergeDevice(merged, d);
        }
      } else {
        merged = remembered.map((d) => ({ ...d, connected: undefined }));
      }
      for (const d of restored) {
        merged = mergeDevice(merged, {
          id: d.id,
          name: d.name,
          kind: d.kind,
          source: "browser",
          battery: null,
          connected: bluetoothConnected(d.id),
        });
      }
      persist(merged);
    } finally {
      setLoading(false);
    }
  }, [persist]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 12000);
    const off = onBluetoothChange(() => setTick((t) => t + 1));
    return () => {
      window.clearInterval(timer);
      off();
    };
  }, [refresh]);

  const pair = async () => {
    if (isLocalStandalone()) {
      // Real Mac pairing: scan nearby devices through the bridge,
      // then Pair connects/pairs the chosen one on the Mac.
      setScanning(true);
      setNote("");
      try {
        const res = await scanBluetoothBridge();
        if (!res.ok) {
          setNearby(null);
          setNote(
            res.error ??
              "Couldn't scan for Bluetooth devices on this Mac.",
          );
          return;
        }
        setNearby(res.devices.filter((d) => !d.paired));
        if (res.devices.every((d) => d.paired)) {
          setNote(
            "No new devices found nearby. Put the device in pairing mode, keep it close, and scan again.",
          );
        }
      } finally {
        setScanning(false);
      }
      return;
    }
    if (!availability?.supported) {
      setShowPairHelp((v) => !v);
      return;
    }
    setBusy("pair");
    setNote("");
    try {
      const device = await pairBluetoothDevice();
      persist(
        mergeDevice(devicesRef.current, {
          ...device,
          source: "browser",
          battery: null,
        }),
      );
      setNote(`Paired with ${device.name}. Tap Connect to link it.`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setNote(
        msg === "unsupported"
          ? "Web Bluetooth isn't available in this browser. Pair in your real system settings instead."
          : "No device chosen — pairing was cancelled, blocked, or no device was in range. Make sure the device is in pairing mode.",
      );
    } finally {
      setBusy("");
    }
  };

  const pairNearby = async (device: NearbyBluetoothDevice) => {
    setBusy(device.address);
    setNote("");
    try {
      const res = await bluetoothBridgeAction("pair", {
        id: device.address,
        address: device.address,
        name: device.name,
      });
      if (!res.ok) {
        setNote(
          res.error ??
            `Couldn't pair with ${device.name} — put it in pairing mode and retry.`,
        );
        return;
      }
      setNearby((prev) =>
        prev ? prev.filter((d) => d.address !== device.address) : prev,
      );
      setNote(
        res.connected
          ? `Paired and connected to ${device.name}.`
          : `Paired with ${device.name}. Tap Connect to link it.`,
      );
      void refresh();
      window.setTimeout(() => void refresh(), 2000);
    } finally {
      setBusy("");
    }
  };

  const connect = async (device: PairedDevice) => {
    setBusy(device.id);
    setNote("");
    try {
      if (device.source === "mac" && bridge) {
        const res = await bluetoothBridgeAction("connect", device);
        if (!res.ok) {
          setNote(
            res.error ??
              `Couldn't connect to ${device.name} from here — try the Bluetooth menu on your Mac.`,
          );
          return;
        }
        // Only claim success the bridge verified on the Mac.
        persist(
          devicesRef.current.map((d) =>
            d.id === device.id
              ? { ...d, connected: res.connected ?? true }
              : d,
          ),
        );
        setNote(
          res.connected === false
            ? `${device.name} paired but didn't connect — tap Connect to try again.`
            : `Connected to ${device.name}.`,
        );
        void refresh();
        window.setTimeout(() => void refresh(), 2000);
        return;
      }
      if (bluetoothLive(device.id)) {
        const result = await connectBluetoothDevice(device.id);
        setInfo((prev) => ({ ...prev, [device.id]: result }));
        persist(
          devicesRef.current.map((d) =>
            d.id === device.id
              ? { ...d, connected: true, battery: result.battery ?? d.battery }
              : d,
          ),
        );
        setNote(`Connected to ${device.name}.`);
        return;
      }
      if (availability?.supported) {
        // Paired earlier but this browser session can't reach it yet:
        // the picker re-grants it, then we connect for real.
        const picked = await pairBluetoothDevice();
        const merged = mergeDevice(devicesRef.current, {
          ...picked,
          source: "browser",
          battery: null,
        });
        persist(merged);
        const result = await connectBluetoothDevice(picked.id);
        setInfo((prev) => ({ ...prev, [picked.id]: result }));
        persist(
          merged.map((d) =>
            d.id === picked.id
              ? { ...d, connected: true, battery: result.battery ?? d.battery }
              : d,
          ),
        );
        setNote(`Connected to ${picked.name}.`);
        return;
      }
      setNote(
        `${device.name} is paired, but this browser can't reach Bluetooth devices. Open the standalone Mac-and-chOS on your Mac to connect it, or connect from your Mac's Bluetooth menu.`,
      );
    } catch {
      setNote(
        `Couldn't connect to ${device.name} — it may be out of range, off, or busy with another device.`,
      );
    } finally {
      setBusy("");
      setTick((t) => t + 1);
    }
  };

  const disconnect = async (device: PairedDevice) => {
    setBusy(device.id);
    setNote("");
    try {
      if (device.source === "mac" && bridge) {
        const res = await bluetoothBridgeAction("disconnect", device);
        if (!res.ok) {
          setNote(
            res.error ??
              `Couldn't disconnect ${device.name} from here — try the Bluetooth menu on your Mac.`,
          );
          return;
        }
        void refresh();
        window.setTimeout(() => void refresh(), 2000);
      } else {
        disconnectBluetoothDevice(device.id);
      }
      persist(
        devicesRef.current.map((d) =>
          d.id === device.id ? { ...d, connected: false } : d,
        ),
      );
      setNote(`Disconnected from ${device.name}.`);
    } finally {
      setBusy("");
      setTick((t) => t + 1);
    }
  };

  const forget = async (device: PairedDevice) => {
    setBusy(device.id);
    setNote("");
    try {
      if (device.source === "mac" && bridge) {
        const res = await bluetoothBridgeAction("forget", device);
        if (!res.ok) {
          setNote(
            res.error ??
              `Couldn't forget ${device.name} on this Mac — forget it in your Mac's Bluetooth settings.`,
          );
          return;
        }
      }
      forgetBluetoothDevice(device.id);
      persist(devicesRef.current.filter((d) => d.id !== device.id));
      setConfirming("");
      setNote(`Forgot ${device.name}.`);
      if (bridge) window.setTimeout(() => void refresh(), 800);
    } finally {
      setBusy("");
    }
  };

  const dim = variant === "settings" ? "text-[var(--win-dim)]" : "opacity-70";
  const btn =
    variant === "settings"
      ? "mac-btn shrink-0 px-3 py-1 text-[12.5px] font-medium disabled:opacity-50"
      : "shrink-0 rounded-full bg-black/8 px-3 py-1 text-[12px] font-semibold transition hover:bg-black/14 active:scale-95 disabled:opacity-50 dark:bg-white/16 dark:hover:bg-white/24";
  const radioNote =
    !bridge && availability && availability.reason ? availability.reason : "";
  const macPowerNote =
    bridge?.available && bridge.powered === false
      ? "Bluetooth is off on this Mac — turn it on to connect devices."
      : "";

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className={`text-[12px] font-medium ${dim}`}>
          {variant === "menu"
            ? "Devices"
            : bridge?.available
              ? "Paired on this Mac"
              : devices.length > 0
                ? `${devices.length} paired device${devices.length === 1 ? "" : "s"}`
                : "Devices"}
        </p>
        <button
          type="button"
          aria-label="Refresh Bluetooth devices"
          disabled={loading}
          onClick={() => void refresh()}
          className={`${btn} flex items-center gap-1.5`}
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {!on && (
        <p className={`mt-1.5 text-[12.5px] leading-snug ${dim}`}>
          Bluetooth is off. Your paired devices stay listed here — turn
          Bluetooth on to connect them.
        </p>
      )}
      {macPowerNote && (
        <p className={`mt-1.5 text-[12.5px] leading-snug ${dim}`}>{macPowerNote}</p>
      )}

      {loading && devices.length === 0 ? (
        <p className={`mt-2 text-[12.5px] leading-snug ${dim}`}>
          Looking for paired devices…
        </p>
      ) : devices.length === 0 ? (
        <p className={`mt-2 text-[12.5px] leading-snug ${dim}`}>
          No paired devices yet.
          {availability?.supported
            ? " Put a device in pairing mode, then pair it here."
            : " Devices you pair on your Mac show here in the standalone app."}
        </p>
      ) : (
        <ul
          className={`mt-1 flex flex-col ${on ? "" : "opacity-55"}`}
          aria-label="Paired Bluetooth devices"
        >
          {devices.map((device) => {
            const connected =
              Boolean(device.connected) || bluetoothConnected(device.id);
            const detail = info[device.id];
            const battery = detail?.battery ?? device.battery;
            const status = connected
              ? `Connected${
                  battery !== null && battery !== undefined
                    ? ` · Battery ${battery}%`
                    : ""
                }${
                  detail?.services.length
                    ? ` · ${detail.services.join(", ")}`
                    : ""
                }`
              : "Not connected";
            return (
              <li
                key={device.id}
                className={`flex items-center gap-2.5 py-2 ${
                  variant === "settings"
                    ? "border-b border-[var(--win-border)] last:border-0"
                    : ""
                }`}
              >
                <span
                  aria-hidden
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${
                    connected ? "bg-[#0a84ff]" : "bg-[#8e8e93]"
                  }`}
                >
                  {kindIcon(device.kind)}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate text-[13px] font-semibold leading-tight ${
                      connected ? "" : dim
                    }`}
                  >
                    {device.name}
                  </span>
                  <span
                    className={`block truncate text-[11.5px] leading-tight ${dim}`}
                  >
                    {status}
                  </span>
                </span>
                {confirming === device.id ? (
                  <>
                    <button
                      type="button"
                      aria-label={`Confirm forget ${device.name}`}
                      disabled={busy === device.id}
                      onClick={() => void forget(device)}
                      className={`${btn} !bg-[#ff453a] !text-white`}
                    >
                      Forget?
                    </button>
                    <button
                      type="button"
                      aria-label={`Keep ${device.name}`}
                      onClick={() => setConfirming("")}
                      className={btn}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    {connected ? (
                      <button
                        type="button"
                        aria-label={`Disconnect ${device.name}`}
                        disabled={!on || busy === device.id}
                        onClick={() => void disconnect(device)}
                        className={btn}
                      >
                        {busy === device.id ? "Working…" : "Disconnect"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Connect ${device.name}`}
                        disabled={!on || busy === device.id}
                        onClick={() => void connect(device)}
                        className={btn}
                      >
                        {busy === device.id ? "Connecting…" : "Connect"}
                      </button>
                    )}
                    {variant === "settings" ? (
                      <button
                        type="button"
                        aria-label={`Forget ${device.name}`}
                        disabled={busy === device.id}
                        onClick={() => setConfirming(device.id)}
                        className={btn}
                      >
                        Forget
                      </button>
                    ) : variant === "panel" ? (
                      <button
                        type="button"
                        aria-label={`Forget ${device.name}`}
                        title={`Forget ${device.name}`}
                        disabled={busy === device.id}
                        onClick={() => setConfirming(device.id)}
                        className={`${btn} !px-2`}
                      >
                        <Trash2 size={13} />
                      </button>
                    ) : null}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {bridge && !bridge.available && (
        <div className="mt-1.5">
          <p role="alert" className="text-[12.5px] leading-snug">
            Couldn't read this Mac's Bluetooth devices.
          </p>
          {bridge.error && (
            <p className={`mt-1 text-[12px] leading-snug ${dim}`}>
              {bridge.error}
            </p>
          )}
          <button
            type="button"
            aria-label="Retry Bluetooth scan"
            disabled={loading}
            onClick={() => void refresh()}
            className={`${btn} mt-2`}
          >
            {loading ? "Scanning…" : "Retry"}
          </button>
        </div>
      )}
      {nearby !== null && nearby.length > 0 && (
        <div className="mt-2.5">
          <p
            className={`text-[11px] font-semibold uppercase tracking-wide ${dim}`}
          >
            Nearby Devices
          </p>
          <ul aria-label="Nearby Bluetooth devices">
            {nearby.map((device) => (
              <li
                key={device.address}
                className="flex items-center gap-2.5 py-2"
              >
                <span
                  aria-hidden
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#8e8e93] text-white"
                >
                  {kindIcon(bluetoothDeviceKind(device.name))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold leading-tight">
                    {device.name}
                  </span>
                  <span
                    className={`block truncate text-[11.5px] leading-tight ${dim}`}
                  >
                    Not paired
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Pair ${device.name}`}
                  disabled={busy === device.address}
                  onClick={() => void pairNearby(device)}
                  className={btn}
                >
                  {busy === device.address ? "Pairing…" : "Pair"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {radioNote && devices.length > 0 && (
        <p className={`mt-1.5 text-[12px] leading-snug ${dim}`}>{radioNote}</p>
      )}
      {radioNote && devices.length === 0 && (
        <p className={`mt-1.5 text-[12px] leading-snug ${dim}`}>{radioNote}</p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-label="Pair a Bluetooth device"
          aria-expanded={availability?.supported ? undefined : showPairHelp}
          disabled={busy === "pair" || scanning || !on}
          onClick={() => void pair()}
          className={`${btn} flex items-center gap-1.5`}
        >
          <Bluetooth size={14} />
          {busy === "pair" || scanning ? "Looking for devices…" : "Pair a device…"}
        </button>
        {variant === "panel" && (
          <button
            type="button"
            aria-label="Open Bluetooth Settings"
            onClick={() => os.openApp("settings", { pane: "bluetooth" })}
            className={btn}
          >
            Bluetooth Settings…
          </button>
        )}
      </div>
      {showPairHelp && !availability?.supported && (
        <p className={`mt-2 text-[12px] leading-snug ${dim}`}>
          This browser can't pair Bluetooth devices. Pair the device in
          your Mac's System Settings &gt; Bluetooth, then open the
          standalone Mac-and-chOS on your Mac — it will show in this
          list as already paired. Tap Refresh after pairing.
        </p>
      )}
      {note && (
        <p role="status" className={`mt-2 text-[12px] leading-snug ${dim}`}>
          {note}
        </p>
      )}
    </div>
  );
}

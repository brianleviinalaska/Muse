// Real device access for Control Center + System Settings, shared so
// both surfaces always agree.
//
// Bluetooth sources, in order:
//   1. Standalone mode on Brian's Mac: the local server bridge scans
//      the Mac's already-paired devices (system_profiler
//      SPBluetoothDataType) and serves them at ./api/bluetooth-devices;
//      connect/disconnect/forget POST to ./bluetooth-device.
//   2. The browser: navigator.bluetooth.getDevices() returns devices
//      this origin was previously granted; requestDevice pairs new
//      ones from a click; GATT connect exposes battery + services.
//   3. Devices paired through Mac-and-chOS, persisted per account by
//      bluetooth.tsx, so they reappear as paired even where the
//      browser radio is unavailable.
//
// Wi-Fi sources, in order:
//   1. Standalone bridge: ./api/wifi-networks lists the Mac's real
//      networks, ./join-wifi joins on Brian's click (password he
//      entered, sent once, never stored), ./wifi-power toggles radio.
//   2. The Muse space: the in-desktop network set in wifi.tsx.
//
// Bridge endpoints are only ever probed on localhost top-level pages
// (the standalone server on Brian's own Mac) — never from the Muse
// space or any hosted copy. Where a source can't do something,
// callers show the honest reason — never a fake list.

export type BtDeviceKind =
  | "speaker"
  | "headphones"
  | "earbuds"
  | "mouse"
  | "controller"
  | "keyboard"
  | "watch"
  | "phone"
  | "computer"
  | "tablet"
  | "tv"
  | "printer"
  | "camera"
  | "generic";

/** Guess a device type from its name / reported type, for its icon. */
export function bluetoothDeviceKind(
  name: string,
  reported?: string,
): BtDeviceKind {
  const t = `${reported ?? ""} ${name}`.toLowerCase();
  if (/earbud|airpod|buds|in-?ear/.test(t)) return "earbuds";
  if (/headphone|headset|over-?ear/.test(t))
    return "headphones";
  if (/speaker|soundbar|homepod/.test(t))
    return "speaker";
  if (/mouse|trackpad/.test(t)) return "mouse";
  if (/controller|gamepad|dualshock|dualsense|joy-?con/.test(t))
    return "controller";
  if (/keyboard/.test(t)) return "keyboard";
  if (/watch/.test(t)) return "watch";
  if (/iphone|phone|galaxy|pixel/.test(t)) return "phone";
  if (/ipad|tablet/.test(t)) return "tablet";
  if (/macbook|imac|mac mini|mac studio|laptop|computer/.test(t))
    return "computer";
  if (/\btv\b|television|apple tv|chromecast|roku/.test(t)) return "tv";
  if (/printer|print/.test(t)) return "printer";
  if (/camera|gopro/.test(t)) return "camera";
  if (/audio|head/.test(t)) return "headphones";
  return "generic";
}

interface BtCharacteristic {
  readValue: () => Promise<DataView>;
}
interface BtService {
  uuid: string;
  getCharacteristic: (c: string) => Promise<BtCharacteristic>;
}
interface BtServer {
  connected: boolean;
  connect: () => Promise<BtServer>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<BtService[]>;
  getPrimaryService: (s: string) => Promise<BtService>;
}
export interface BtDevice {
  id: string;
  name?: string;
  gatt?: BtServer;
  addEventListener: (e: string, fn: () => void) => void;
  forget?: () => Promise<void>;
}
interface BluetoothApi {
  requestDevice: (opts: {
    acceptAllDevices: boolean;
    optionalServices?: string[];
  }) => Promise<BtDevice>;
  getAvailability?: () => Promise<boolean>;
  getDevices?: () => Promise<BtDevice[]>;
}

function bluetoothApi(): BluetoothApi | null {
  const nav = navigator as Navigator & { bluetooth?: BluetoothApi };
  return nav.bluetooth ?? null;
}

export interface BtAvailability {
  supported: boolean;
  available: boolean | null;
  reason: string;
}

export async function bluetoothAvailability(): Promise<BtAvailability> {
  if (!window.isSecureContext) {
    return {
      supported: false,
      available: false,
      reason:
        "Web Bluetooth needs a secure (HTTPS) page — this desktop isn't in one right now.",
    };
  }
  const api = bluetoothApi();
  if (!api) {
    return {
      supported: false,
      available: false,
      reason:
        "This browser doesn't support Web Bluetooth (Chrome/Edge do; Safari and Firefox don't), so new devices can't be paired from here. Pair in your real system settings, then they'll show here in the standalone app.",
    };
  }
  try {
    const available = api.getAvailability ? await api.getAvailability() : null;
    return {
      supported: true,
      available,
      reason:
        available === false
          ? "Bluetooth radio isn't available in this browser frame — turn Bluetooth on in your real system settings. Your paired devices are still listed below."
          : "",
    };
  } catch {
    return { supported: true, available: null, reason: "" };
  }
}

// Live device objects only exist for this page session (the browser
// re-grants previously paired devices via getDevices where supported).
const liveDevices = new Map<string, BtDevice>();
const disconnectListeners = new Set<() => void>();

export function onBluetoothChange(fn: () => void): () => void {
  disconnectListeners.add(fn);
  return () => disconnectListeners.delete(fn);
}
function emitBluetoothChange() {
  disconnectListeners.forEach((fn) => fn());
}

function remember(device: BtDevice) {
  if (!liveDevices.has(device.id)) {
    device.addEventListener("gattserverdisconnected", emitBluetoothChange);
  }
  liveDevices.set(device.id, device);
}

export async function restoreBluetoothDevices(): Promise<
  Array<{ id: string; name: string; kind: BtDeviceKind }>
> {
  const api = bluetoothApi();
  if (!api?.getDevices) return [];
  try {
    const devices = await api.getDevices();
    devices.forEach(remember);
    return devices.map((d) => {
      const name = d.name || "Bluetooth device";
      return { id: d.id, name, kind: bluetoothDeviceKind(name) };
    });
  } catch {
    return [];
  }
}

export async function pairBluetoothDevice(): Promise<{
  id: string;
  name: string;
  kind: BtDeviceKind;
}> {
  const api = bluetoothApi();
  if (!api) throw new Error("unsupported");
  const device = await api.requestDevice({
    acceptAllDevices: true,
    optionalServices: ["battery_service", "device_information"],
  });
  remember(device);
  emitBluetoothChange();
  const name = device.name || "Bluetooth device";
  return { id: device.id, name, kind: bluetoothDeviceKind(name) };
}

export function bluetoothConnected(id: string): boolean {
  return Boolean(liveDevices.get(id)?.gatt?.connected);
}
export function bluetoothLive(id: string): boolean {
  return liveDevices.has(id);
}

export interface BtConnectionInfo {
  battery: number | null;
  services: string[];
}

const SERVICE_NAMES: Record<string, string> = {
  "00001800-0000-1000-8000-00805f9b34fb": "Generic Access",
  "00001801-0000-1000-8000-00805f9b34fb": "Generic Attribute",
  "0000180a-0000-1000-8000-00805f9b34fb": "Device Information",
  "0000180f-0000-1000-8000-00805f9b34fb": "Battery",
  "00001812-0000-1000-8000-00805f9b34fb": "Human Interface Device",
  "0000180d-0000-1000-8000-00805f9b34fb": "Heart Rate",
  "00001809-0000-1000-8000-00805f9b34fb": "Health Thermometer",
  "00001816-0000-1000-8000-00805f9b34fb": "Cycling Speed and Cadence",
  "0000181a-0000-1000-8000-00805f9b34fb": "Environmental Sensing",
};

export async function connectBluetoothDevice(
  id: string,
): Promise<BtConnectionInfo> {
  const device = liveDevices.get(id);
  if (!device?.gatt) throw new Error("not-live");
  const server = await device.gatt.connect();
  emitBluetoothChange();
  let battery: number | null = null;
  try {
    const svc = await server.getPrimaryService("battery_service");
    const ch = await svc.getCharacteristic("battery_level");
    const value = await ch.readValue();
    battery = value.getUint8(0);
  } catch {
    /* device doesn't expose battery */
  }
  let services: string[] = [];
  try {
    const found = await server.getPrimaryServices();
    services = found.map((s) => SERVICE_NAMES[s.uuid] ?? s.uuid.slice(4, 8));
  } catch {
    /* services not enumerable for this device */
  }
  return { battery, services };
}

export function disconnectBluetoothDevice(id: string): void {
  try {
    liveDevices.get(id)?.gatt?.disconnect();
  } catch {
    /* already disconnected */
  }
  emitBluetoothChange();
}

export function forgetBluetoothDevice(id: string): void {
  const device = liveDevices.get(id);
  disconnectBluetoothDevice(id);
  // Chrome can revoke this origin's grant so getDevices stops
  // returning it; best-effort where the browser supports it.
  try {
    void device?.forget?.().catch(() => {});
  } catch {
    /* forget() unsupported */
  }
  liveDevices.delete(id);
  emitBluetoothChange();
}

// ---- Standalone localhost bridges (Bluetooth + Wi-Fi) ----

/** True only on the standalone server on Brian's own Mac. */
export function isLocalStandalone(): boolean {
  return (
    typeof window !== "undefined" &&
    window.self === window.top &&
    ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
  );
}

async function bridgeGet(endpoint: string): Promise<unknown | null> {
  if (!isLocalStandalone()) return null;
  try {
    const res = await fetch(endpoint, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

async function bridgePost(
  endpoint: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string; data?: Record<string, unknown> }> {
  if (!isLocalStandalone()) return { ok: false, error: "not-standalone" };
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (res.ok && data.ok !== false) return { ok: true, data };
    return {
      ok: false,
      error:
        typeof data.error === "string"
          ? data.error
          : `The local server answered ${res.status}.`,
      data,
    };
  } catch {
    return { ok: false, error: "Couldn't reach the local server on this Mac." };
  }
}

export interface BridgeBluetoothDevice {
  id: string;
  address: string;
  name: string;
  kind: BtDeviceKind;
  connected: boolean;
  battery: number | null;
}

export interface BridgeBluetoothState {
  available: boolean;
  powered: boolean | null;
  devices: BridgeBluetoothDevice[];
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/**
 * The Mac's already-paired Bluetooth devices from the standalone
 * bridge. Contract: GET ./api/bluetooth-devices ->
 * { available: true, powered: true, devices: [{ id, address, name,
 * kind, connected, battery }] }. Returns null outside standalone
 * mode or when the bridge doesn't answer.
 */
export async function fetchBluetoothBridge(): Promise<BridgeBluetoothState | null> {
  const data = await bridgeGet("./api/bluetooth-devices");
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  if (root.available === false) return null;
  const rows = Array.isArray(root.devices) ? root.devices : [];
  const devices: BridgeBluetoothDevice[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const name = str(r.name).trim();
    if (!name) continue;
    const address = str(r.address) || str(r.id);
    const batteryRaw = numOrNull(r.battery);
    devices.push({
      id: str(r.id) || address || `mac:${name}`,
      address,
      name,
      kind: bluetoothDeviceKind(name, str(r.kind) || str(r.type) || str(r.minorType)),
      connected: r.connected === true,
      battery:
        batteryRaw === null
          ? null
          : Math.max(0, Math.min(100, Math.round(batteryRaw))),
    });
  }
  return {
    available: true,
    powered: typeof root.powered === "boolean" ? root.powered : null,
    devices,
  };
}

/**
 * Connect / disconnect / forget a Mac-paired device through the
 * standalone bridge. Contract: POST ./bluetooth-device
 * { action, id, address, name } -> { ok: true }.
 */
export async function bluetoothBridgeAction(
  action: "connect" | "disconnect" | "forget",
  device: { id: string; address?: string; name: string },
): Promise<{ ok: boolean; error?: string }> {
  const res = await bridgePost("./bluetooth-device", {
    action,
    id: device.id,
    address: device.address ?? "",
    name: device.name,
  });
  if (res.ok) emitBluetoothChange();
  return res;
}

/** Toggle the Mac's Bluetooth radio through the standalone bridge. */
export async function bluetoothPowerBridge(
  on: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const res = await bridgePost("./bluetooth-power", { on });
  if (res.ok) emitBluetoothChange();
  return res;
}

export interface BridgeWifiNetwork {
  ssid: string;
  /** 0–100 signal strength. */
  signal: number;
  secured: boolean;
  known: boolean;
}

export interface BridgeWifiState {
  available: boolean;
  powered: boolean | null;
  current: string;
  networks: BridgeWifiNetwork[];
}

/**
 * The Mac's real Wi-Fi networks from the standalone bridge.
 * Contract: GET ./api/wifi-networks -> { available: true,
 * powered: true, current: "SSID", networks: [{ ssid, signal (0-100)
 * or rssi (dBm), secured, known }] }. Null outside standalone mode.
 */
export async function fetchWifiBridge(): Promise<BridgeWifiState | null> {
  const data = await bridgeGet("./api/wifi-networks");
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  if (root.available === false) return null;
  const rows = Array.isArray(root.networks) ? root.networks : [];
  const networks: BridgeWifiNetwork[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const ssid = str(r.ssid) || str(r.name);
    if (!ssid || seen.has(ssid)) continue;
    seen.add(ssid);
    let signal = numOrNull(r.signal);
    if (signal === null) {
      const rssi = numOrNull(r.rssi);
      // -30 dBm ≈ excellent, -90 dBm ≈ unusable.
      signal = rssi === null ? 60 : Math.round(((rssi + 90) / 60) * 100);
    }
    networks.push({
      ssid,
      signal: Math.max(0, Math.min(100, Math.round(signal))),
      secured: r.secured !== false,
      known: r.known === true,
    });
  }
  return {
    available: true,
    powered: typeof root.powered === "boolean" ? root.powered : null,
    current: str(root.current),
    networks,
  };
}

/**
 * Join a Wi-Fi network through the standalone bridge. The password
 * Brian entered is sent once to the local server and never stored
 * by Mac-and-chOS. Contract: POST ./join-wifi { ssid, password? }
 * -> { ok: true, current }.
 */
export async function joinWifiBridge(
  ssid: string,
  password?: string,
): Promise<{ ok: boolean; error?: string; current?: string }> {
  const res = await bridgePost("./join-wifi", {
    ssid,
    ...(password ? { password } : {}),
  });
  return {
    ok: res.ok,
    error: res.error,
    current: typeof res.data?.current === "string" ? res.data.current : undefined,
  };
}

/** Toggle the Mac's Wi-Fi radio through the standalone bridge. */
export async function wifiPowerBridge(
  on: boolean,
): Promise<{ ok: boolean; error?: string }> {
  return bridgePost("./wifi-power", { on });
}

// ---- Screen mirroring (shared stream; survives panels closing) ----

let mirrorStream: MediaStream | null = null;
const mirrorListeners = new Set<() => void>();

export function onMirrorChange(fn: () => void): () => void {
  mirrorListeners.add(fn);
  return () => mirrorListeners.delete(fn);
}
function emitMirrorChange() {
  mirrorListeners.forEach((fn) => fn());
}

export function mirrorActive(): boolean {
  return Boolean(mirrorStream?.active);
}
export function getMirrorStream(): MediaStream | null {
  return mirrorStream;
}

export async function startMirroring(): Promise<void> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
  });
  mirrorStream = stream;
  stream.getVideoTracks()[0]?.addEventListener("ended", () => {
    mirrorStream = null;
    emitMirrorChange();
  });
  emitMirrorChange();
}

export function stopMirroring(): void {
  mirrorStream?.getTracks().forEach((t) => t.stop());
  mirrorStream = null;
  emitMirrorChange();
}

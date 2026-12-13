// Real device access for Control Center + System Settings, shared so
// both surfaces always agree: Web Bluetooth (pair real nearby devices,
// GATT connect/disconnect, battery + services where the device exposes
// them) and screen mirroring (getDisplayMedia). Where the browser
// can't do it, callers show the honest reason — never a fake list.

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
        "This browser doesn't support Web Bluetooth (Chrome/Edge do; Safari and Firefox don't), so nearby devices can't be paired from here. Pair in your real system settings instead.",
    };
  }
  try {
    const available = api.getAvailability ? await api.getAvailability() : null;
    return {
      supported: true,
      available,
      reason:
        available === false
          ? "Bluetooth radio isn't available — turn Bluetooth on in your real system settings, then pair here."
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
  liveDevices.set(device.id, device);
  device.addEventListener("gattserverdisconnected", emitBluetoothChange);
}

export async function restoreBluetoothDevices(): Promise<
  Array<{ id: string; name: string }>
> {
  const api = bluetoothApi();
  if (!api?.getDevices) return [];
  try {
    const devices = await api.getDevices();
    devices.forEach(remember);
    return devices.map((d) => ({ id: d.id, name: d.name || "Bluetooth device" }));
  } catch {
    return [];
  }
}

export async function pairBluetoothDevice(): Promise<{
  id: string;
  name: string;
}> {
  const api = bluetoothApi();
  if (!api) throw new Error("unsupported");
  const device = await api.requestDevice({
    acceptAllDevices: true,
    optionalServices: ["battery_service", "device_information"],
  });
  remember(device);
  emitBluetoothChange();
  return { id: device.id, name: device.name || "Bluetooth device" };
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
  disconnectBluetoothDevice(id);
  liveDevices.delete(id);
  emitBluetoothChange();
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

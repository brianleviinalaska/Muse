// Shared Bluetooth device list for Control Center and System
// Settings > Bluetooth — same live state, same persisted paired list
// (per account, in settings). Pairing uses the real Web Bluetooth
// picker; where the browser can't, it says why. No fake devices.

import { useCallback, useEffect, useState } from "react";
import { Bluetooth } from "lucide-react";
import type { OS } from "./os";
import {
bluetoothAvailability,
bluetoothConnected,
bluetoothLive,
connectBluetoothDevice,
disconnectBluetoothDevice,
forgetBluetoothDevice,
onBluetoothChange,
pairBluetoothDevice,
restoreBluetoothDevices,
type BtAvailability,
type BtConnectionInfo,
} from "./devices";

export interface PairedDevice {
  id: string;
  name: string;
}

export function loadPairedDevices(os: OS): PairedDevice[] {
  try {
    const raw = os.settings["btDevices.v1"];
    if (raw) {
      const parsed = JSON.parse(raw) as PairedDevice[];
      if (Array.isArray(parsed)) {
        return parsed.filter((d) => d && typeof d.id === "string");
      }
    }
  } catch {
    /* fall through to legacy */
  }
  const legacy = os.settings["btDevice"];
  return legacy ? [{ id: `legacy:${legacy}`, name: legacy }] : [];
}

export function BluetoothDevices({
  os,
  variant,
}: {
  os: OS;
  variant: "panel" | "settings";
}) {
  const on = (os.settings["bluetooth"] ?? "on") === "on";
  const [availability, setAvailability] = useState<BtAvailability | null>(null);
  const [devices, setDevices] = useState<PairedDevice[]>(() =>
    loadPairedDevices(os),
  );
  const [info, setInfo] = useState<Record<string, BtConnectionInfo>>({});
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [, setTick] = useState(0);

  const save = useCallback(
    (next: PairedDevice[]) => {
      setDevices(next);
      os.setSetting("btDevices.v1", JSON.stringify(next));
      os.setSetting("btDevice", next[0]?.name ?? "");
    },
    [os],
  );

  useEffect(() => {
    void bluetoothAvailability().then(setAvailability);
    void restoreBluetoothDevices().then((restored) => {
      if (restored.length === 0) return;
      setDevices((prev) => {
        const merged = [...prev];
        for (const d of restored) {
          if (!merged.some((m) => m.id === d.id)) merged.push(d);
        }
        return merged;
      });
    });
    return onBluetoothChange(() => setTick((t) => t + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pair = async () => {
    setBusy("pair");
    setNote("");
    try {
      const device = await pairBluetoothDevice();
      const next = devices.some((d) => d.id === device.id)
        ? devices
        : [...devices, device];
      save(next);
      setNote(`Paired with ${device.name}. Tap Connect to link it.`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setNote(
        msg === "unsupported"
          ? "Web Bluetooth isn't available in this browser."
          : "No device chosen — pairing was cancelled, blocked, or no device was in range. Make sure the device is in pairing mode.",
      );
    } finally {
      setBusy("");
    }
  };

  const connect = async (device: PairedDevice) => {
    setBusy(device.id);
    setNote("");
    try {
      const result = await connectBluetoothDevice(device.id);
      setInfo((prev) => ({ ...prev, [device.id]: result }));
      setNote(`Connected to ${device.name}.`);
    } catch {
      setNote(
        bluetoothLive(device.id)
          ? `Couldn't connect to ${device.name} — it may be out of range or busy with another device.`
          : `${device.name} was paired in an earlier session. Pair it again so this browser can reach it.`,
      );
    } finally {
      setBusy("");
      setTick((t) => t + 1);
    }
  };

  const dim = variant === "panel" ? "opacity-70" : "text-[var(--win-dim)]";
  const btn =
    variant === "panel"
      ? "rounded-full bg-white/20 px-3 py-1 text-[12px] font-semibold text-white transition hover:bg-white/30 active:scale-95 disabled:opacity-50"
      : "mac-btn px-3 py-1 text-[12.5px] font-medium disabled:opacity-50";

  if (!on) {
    return (
      <p className={`text-[12.5px] leading-snug ${dim}`}>
        Bluetooth is off. Turn it on to pair and connect devices.
      </p>
    );
  }

  return (
    <div>
      {availability && !availability.supported && (
        <p className={`text-[12.5px] leading-snug ${dim}`}>{availability.reason}</p>
      )}
      {availability?.supported && availability.available === false && (
        <p className={`text-[12.5px] leading-snug ${dim}`}>{availability.reason}</p>
      )}

      {devices.length === 0 ? (
        <p className={`mt-1 text-[12.5px] leading-snug ${dim}`}>
          No paired devices yet.
          {availability?.supported
            ? " Put a device in pairing mode, then pair it here."
            : ""}
        </p>
      ) : (
        <ul className="mt-1 flex flex-col">
          {devices.map((device) => {
            const connected = bluetoothConnected(device.id);
            const live = bluetoothLive(device.id);
            const detail = info[device.id];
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
                  <Bluetooth size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold leading-tight">
                    {device.name}
                  </span>
                  <span className={`block truncate text-[11.5px] leading-tight ${dim}`}>
                    {connected
                      ? `Connected${
                          detail?.battery !== null && detail?.battery !== undefined
                            ? ` · Battery ${detail.battery}%`
                            : ""
                        }${
                          detail?.services.length
                            ? ` · ${detail.services.join(", ")}`
                            : ""
                        }`
                      : live
                        ? "Paired · not connected"
                        : "Paired earlier · pair again to connect"}
                  </span>
                </span>
                {connected ? (
                  <button
                    type="button"
                    aria-label={`Disconnect ${device.name}`}
                    onClick={() => disconnectBluetoothDevice(device.id)}
                    className={btn}
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={`Connect ${device.name}`}
                    disabled={busy === device.id}
                    onClick={() => void connect(device)}
                    className={btn}
                  >
                    {busy === device.id ? "Connecting…" : "Connect"}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Forget ${device.name}`}
                  onClick={() => {
                    forgetBluetoothDevice(device.id);
                    save(devices.filter((d) => d.id !== device.id));
                  }}
                  className={btn}
                >
                  Forget
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {availability?.supported && (
        <button
          type="button"
          aria-label="Pair a Bluetooth device"
          disabled={busy === "pair"}
          onClick={() => void pair()}
          className={`${btn} mt-2.5 flex items-center gap-1.5`}
        >
          <Bluetooth size={14} />
          {busy === "pair" ? "Looking for devices…" : "Pair a device…"}
        </button>
      )}
      {note && (
        <p role="status" className={`mt-2 text-[12px] leading-snug ${dim}`}>
          {note}
        </p>
      )}
    </div>
  );
}

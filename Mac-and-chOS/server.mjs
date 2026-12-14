// Mac-and-chOS standalone server — runs only on Brian's own computer
// (Mac or Windows; same desktop either way).
//
// Serves the built desktop (dist/) on 127.0.0.1:5181 and provides the
// local bridges the desktop expects when running standalone:
//   GET  /local-apps.json, /api/local-apps  scan this computer's real apps
//                                           (/Applications on a Mac, Start
//                                           Menu shortcuts on Windows) so the
//                                           apps screen auto-reflects it
//   GET  /api/host-info                     {platform} darwin / win32 / …
//   POST /launch-app      {name, path}      launch a real app;
//                                           name/path must match the scanned list
//   GET  /api/messages-bridge               {available} real Messages sending
//   POST /send-imessage   {to, text}        AppleScript to the Messages app
//   GET  /api/mail-bridge                   {available} real Mail sending
//   POST /send-mail       {to, subject, body} AppleScript to the Mail app
//   GET  /api/bluetooth-devices             paired devices (system_profiler
//                                           on a Mac, PnP devices on Windows)
//   POST /bluetooth-device {action,address} connect/disconnect/forget
//                                           (blueutil on a Mac; on Windows
//                                           this points at Windows Settings)
//   POST /bluetooth-power  {on}             radio on/off (blueutil on a Mac)
//   GET  /api/wifi-networks                 real networks + current SSID
//                                           (networksetup / netsh wlan)
//   POST /join-wifi        {ssid,password?} password used once, never stored
//   POST /wifi-power       {on}             radio on/off (Windows may need
//                                           an administrator window)
//   GET  /api/spotify-bridge                {available} real Spotify app control
//   POST /api/spotify-control {action,uri?} AppleScript on a Mac; spotify:
//                                           URI + media keys on Windows;
//                                           play always starts at 0:00
//   POST /api/register-session {token,email}  remember a signed-in account
//                                           (hash only) for owner gating
//   GET  /api/spotify-library               Brian's bundled library, owner
//                                           account only (personal/ in ZIP)
//   POST /api/reveal-app {name,path}        show a local app in Finder/Explorer
//   GET  /api/running-apps                  names of running local apps
//   POST /api/fetch-page {url,method,body}  Safari page proxy (server-side
//                                           fetch; browser fetch is CORS-blocked)
//   GET  /api/web-search?q=                 Safari address-bar search results
//   GET  /api/app-icon?path=<app>           real app icon PNG (QuickLook/.icns
//                                           on a Mac, shortcut icon on Windows)
//   GET  /api/messages-history              real iMessage history (chat.db)
//   GET  /api/mail-history                  real Mail history (AppleScript)
//   GET  /api/full-track?title&artist&durationMs
//                                           server-side official-audio match so
//                                           songs play in full from 0:00 instead
//                                           of a mid-song preview clip
//
// Safety: binds localhost only, rejects non-local Host headers, never runs
// shell text from request input (execFile with argument arrays), validates
// launch targets against the scanned Applications list, escapes AppleScript
// string literals, and only sends on an explicit POST from the desktop UI.
// macOS will ask for Automation permission the first time Messages/Mail
// sending is used — that prompt is expected.
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, "dist");
const PORT = 5181;
const IS_MAC = process.platform === "darwin";
const IS_WIN = process.platform === "win32";
// Test hook: MAC_AND_CHOS_APPS_DIRS overrides scan folders (path-delimited).
const APP_DIRS = process.env.MAC_AND_CHOS_APPS_DIRS
  ? process.env.MAC_AND_CHOS_APPS_DIRS.split(delimiter).filter(Boolean)
  : IS_WIN
    ? [
        join(process.env.ProgramData ?? "C:\\ProgramData", "Microsoft", "Windows", "Start Menu", "Programs"),
        join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs"),
      ]
    : ["/Applications", join(homedir(), "Applications"), "/System/Applications"];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json",
};

async function scanApps() {
  // Mac: .app bundles at the top of the Applications folders (as
  // before). Windows: .lnk shortcuts anywhere under the Start Menu
  // Programs folders, skipping uninstallers. Both feed the same
  // Launchpad list; the desktop itself is identical either way.
  const apps = [];
  const seen = new Set();
  const add = (name, path, skipUninstallers = false) => {
    const clean = name.trim();
    if (!clean || seen.has(clean.toLowerCase())) return;
    if (skipUninstallers && /uninstall/i.test(clean)) return;
    seen.add(clean.toLowerCase());
    apps.push({ name: clean, path, icon: `./api/app-icon?path=${encodeURIComponent(path)}` });
  };
  const walk = async (folder, depth) => {
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const lower = entry.name.toLowerCase();
      if (lower.endsWith(".app") && depth === 0) {
        add(entry.name.slice(0, -4), join(folder, entry.name));
      } else if (lower.endsWith(".lnk")) {
        add(entry.name.slice(0, -4), join(folder, entry.name), true);
      } else if (entry.isDirectory() && !lower.endsWith(".app") && depth < 6) {
        await walk(join(folder, entry.name), depth + 1);
      }
    }
  };
  for (const folder of APP_DIRS) await walk(folder, 0);
  return apps;
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > 1_000_000) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function run(file, args, timeoutMs = 30000, env) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, env: env ? { ...process.env, ...env } : undefined }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? err?.message ?? ""),
      });
    });
  });
}

// Windows: run a fixed PowerShell script. Values from requests are
// passed through environment variables, never interpolated into the
// script text, so nothing a request contains can become a command.
function powershell(script, timeoutMs = 30000, env) {
  return run(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    timeoutMs,
    env,
  );
}

// Escape a JS string for embedding in an AppleScript double-quoted literal.
function asString(value) {
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, "\\n")}"`;
}

async function handleLaunch(req, res) {
  if (!IS_MAC && !IS_WIN && !process.env.MAC_AND_CHOS_APPS_DIRS) {
    return json(res, 501, { ok: false, error: "Launching real apps only works in the standalone app on a Mac or Windows PC." });
  }
  const body = await readBody(req).catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const path = typeof body?.path === "string" ? body.path.trim() : "";
  const apps = await scanApps();
  const match = apps.find(
    (a) => a.name.toLowerCase() === name.toLowerCase() && (!path || a.path === path),
  );
  if (!match) {
    return json(res, 404, {
      ok: false,
      error: IS_WIN
        ? `"${name}" was not found in this PC's Start Menu.`
        : `"${name}" was not found in this Mac's Applications folders.`,
    });
  }
  if (!IS_MAC && !IS_WIN) {
    // Test mode (fake app dir off-Mac/Windows): validate only.
    return json(res, 200, { ok: true, launched: match.name, testMode: true });
  }
  const result = IS_WIN
    ? await powershell("Start-Process -FilePath $env:MAC_AND_CHOS_LAUNCH_PATH", 30000, {
        MAC_AND_CHOS_LAUNCH_PATH: match.path,
      })
    : await run("/usr/bin/open", ["-a", match.path]);
  if (!result.ok) {
    return json(res, 500, { ok: false, error: result.stderr.trim() || `Couldn't launch ${match.name}.` });
  }
  return json(res, 200, { ok: true, launched: match.name });
}

async function handleRevealApp(req, res) {
  if (!IS_MAC && !IS_WIN && !process.env.MAC_AND_CHOS_APPS_DIRS) {
    return json(res, 501, { ok: false, error: "Showing real apps in Finder/Explorer only works in the standalone app on a Mac or Windows PC." });
  }
  const body = await readBody(req).catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const path = typeof body?.path === "string" ? body.path.trim() : "";
  const apps = await scanApps();
  const match = apps.find(
    (a) => a.name.toLowerCase() === name.toLowerCase() && (!path || a.path === path),
  );
  if (!match) {
    return json(res, 404, { ok: false, error: `"${name}" was not found on this computer.` });
  }
  if (!IS_MAC && !IS_WIN) {
    return json(res, 200, { ok: true, revealed: match.name, testMode: true });
  }
  const result = IS_WIN
    ? await run("explorer.exe", [`/select,${match.path}`], 15000)
    : await run("/usr/bin/open", ["-R", match.path], 15000);
  // explorer.exe exits nonzero even on success; only Mac failure counts.
  if (IS_MAC && !result.ok) {
    return json(res, 500, { ok: false, error: result.stderr.trim() || `Couldn't show ${match.name} in Finder.` });
  }
  return json(res, 200, { ok: true, revealed: match.name });
}

async function handleRunningApps(res) {
  if (IS_MAC) {
    const r = await run(
      "/usr/bin/osascript",
      ["-e", 'tell application "System Events" to get name of every application process whose background only is false'],
      15000,
    );
    const names = r.ok
      ? r.stdout.split(",").map((n) => n.trim()).filter(Boolean)
      : [];
    return json(res, 200, { names });
  }
  if (IS_WIN) {
    const r = await powershell(
      "Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.ProcessName; $_.MainWindowTitle }",
      15000,
    );
    const names = r.ok
      ? r.stdout.split(/\r?\n/).map((n) => n.trim()).filter(Boolean)
      : [];
    return json(res, 200, { names });
  }
  return json(res, 200, { names: [] });
}

async function handleSendIMessage(req, res) {
  if (!IS_MAC) return json(res, 501, { ok: false, error: IS_WIN ? "iMessage sending needs the Messages app on a Mac — there is no Messages app on Windows, so this stays local here." : "iMessage sending only works on a Mac." });
  const body = await readBody(req).catch(() => null);
  const to = typeof body?.to === "string" ? body.to.trim() : "";
  const text = typeof body?.text === "string" ? body.text : "";
  if (!to || !text.trim()) return json(res, 400, { ok: false, error: "A recipient and message are required." });
  if (to.length > 200 || text.length > 5000) return json(res, 400, { ok: false, error: "Recipient or message is too long." });
  const script = [
    'tell application "Messages"',
    "  set targetService to 1st service whose service type = iMessage",
    `  set targetBuddy to buddy ${asString(to)} of targetService`,
    `  send ${asString(text)} to targetBuddy`,
    "end tell",
  ].join("\n");
  const result = await run("/usr/bin/osascript", ["-e", script], 60000);
  if (!result.ok) {
    return json(res, 500, {
      ok: false,
      error:
        result.stderr.trim() ||
        "Messages refused the send. Check Automation permission for Terminal/Bun in System Settings > Privacy & Security > Automation.",
    });
  }
  return json(res, 200, { ok: true });
}

async function handleSendMail(req, res) {
  if (!IS_MAC) return json(res, 501, { ok: false, error: IS_WIN ? "Sending through the real Mail app only works on a Mac. On Windows this mailbox is local — use “Send with Mail app” to send from your own mail app." : "Mail sending only works on a Mac." });
  const body = await readBody(req).catch(() => null);
  const to = typeof body?.to === "string" ? body.to.trim() : "";
  const subject = typeof body?.subject === "string" ? body.subject : "";
  const text = typeof body?.body === "string" ? body.body : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
    return json(res, 400, { ok: false, error: "A valid recipient email address is required." });
  }
  if (subject.length > 500 || text.length > 50000) {
    return json(res, 400, { ok: false, error: "Subject or message is too long." });
  }
  const script = [
    'tell application "Mail"',
    `  set newMessage to make new outgoing message with properties {subject:${asString(subject)}, content:${asString(text)}, visible:false}`,
    "  tell newMessage",
    `    make new to recipient at end of to recipients with properties {address:${asString(to)}}`,
    "    send",
    "  end tell",
    "end tell",
  ].join("\n");
  const result = await run("/usr/bin/osascript", ["-e", script], 60000);
  if (!result.ok) {
    return json(res, 500, {
      ok: false,
      error:
        result.stderr.trim() ||
        "Mail refused the send. Check Automation permission for Terminal/Bun in System Settings > Privacy & Security > Automation.",
    });
  }
  return json(res, 200, { ok: true });
}

// ---- Bluetooth + Wi-Fi bridges (real Mac hardware, standalone only) ----
// Test hooks: MAC_AND_CHOS_BT_FIXTURE / MAC_AND_CHOS_WIFI_FIXTURE point at
// JSON files shaped like system_profiler output, for off-Mac testing.
async function fixtureJson(envName) {
  const path = process.env[envName];
  if (!path) return null;
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}
function parseBattery(v) {
  if (typeof v === "number") return Math.max(0, Math.min(100, Math.round(v)));
  if (typeof v === "string") { const n = parseInt(v, 10); if (Number.isFinite(n)) return Math.max(0, Math.min(100, n)); }
  return null;
}
async function windowsBluetoothState() {
  // Paired devices from Windows' own PnP list. Status "OK" means the
  // device is present/connected; paired-but-away devices report
  // "Unknown". The address rides in the instance id (DEV_<12 hex>).
  const script = [
    "$rows = Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue |",
    "  Where-Object { $_.FriendlyName } |",
    "  Select-Object FriendlyName, Status, InstanceId;",
    "ConvertTo-Json -InputObject @($rows) -Compress",
  ].join(" ");
  const r = await powershell(script, 30000);
  if (!r.ok) return { available: false, powered: null, devices: [], error: "Couldn't read this PC's Bluetooth devices." };
  let rows;
  try { rows = JSON.parse(r.stdout || "[]"); } catch { return { available: false, powered: null, devices: [], error: "Couldn't parse Bluetooth data." }; }
  if (!Array.isArray(rows)) rows = rows ? [rows] : [];
  const devices = [];
  const seen = new Set();
  for (const row of rows) {
    const name = String(row?.FriendlyName ?? "").trim();
    const instance = String(row?.InstanceId ?? "");
    // The radio/adapter itself and its enumerator aren't paired devices.
    if (!name || /bluetooth.*(adapter|radio|enumerator)|enumerator/i.test(name)) continue;
    const hex = instance.match(/DEV_([0-9A-Fa-f]{12})/)?.[1] ?? "";
    const address = hex ? hex.toUpperCase().match(/../g).join(":") : "";
    const key = (address || name).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    devices.push({
      id: address || `win:${name}`,
      address,
      name,
      kind: "",
      minorType: "",
      connected: String(row?.Status ?? "") === "OK",
      battery: null,
    });
  }
  return { available: true, powered: null, devices };
}
async function bluetoothState() {
  let data = await fixtureJson("MAC_AND_CHOS_BT_FIXTURE");
  if (!data) {
    if (IS_WIN) return windowsBluetoothState();
    if (!IS_MAC) return { available: false, powered: null, devices: [], error: "Bluetooth bridge only works in the standalone app on a Mac or Windows PC." };
    const r = await run("/usr/sbin/system_profiler", ["SPBluetoothDataType", "-json"], 30000);
    if (!r.ok) return { available: false, powered: null, devices: [], error: "Couldn't read this Mac's Bluetooth devices." };
    try { data = JSON.parse(r.stdout); } catch { return { available: false, powered: null, devices: [], error: "Couldn't parse Bluetooth data." }; }
  }
  const root = Array.isArray(data?.SPBluetoothDataType) ? data.SPBluetoothDataType[0] ?? {} : {};
  const state = String(root.controller_properties?.controller_state ?? "");
  const powered = state ? /on/i.test(state) : null;
  const devices = [];
  const collect = (rows, connected) => {
    for (const row of Array.isArray(rows) ? rows : []) {
      for (const [name, info] of Object.entries(row ?? {})) {
        const d = info && typeof info === "object" ? info : {};
        const address = String(d.device_address ?? d.address ?? "");
        devices.push({
          id: address || `mac:${name}`,
          address,
          name,
          kind: String(d.device_minorType ?? d.minorType ?? d.device_type ?? ""),
          minorType: String(d.device_minorType ?? d.minorType ?? ""),
          connected,
          battery: parseBattery(d.device_batteryLevelMain ?? d.device_batteryLevel ?? d.battery),
        });
      }
    }
  };
  collect(root.device_connected, true);
  collect(root.device_not_connected, false);
  return { available: true, powered, devices };
}
function blueutilPath() {
  for (const p of ["/opt/homebrew/bin/blueutil", "/usr/local/bin/blueutil"]) if (existsSync(p)) return p;
  return null;
}
const BT_ADDRESS = /^[0-9A-Fa-f]{2}([:-][0-9A-Fa-f]{2}){5}$/;
async function handleBluetoothDevice(req, res) {
  const body = await readBody(req).catch(() => null);
  const action = ["connect", "disconnect", "forget"].includes(body?.action) ? body.action : "";
  const address = typeof body?.address === "string" ? body.address.trim() : "";
  if (!action || !BT_ADDRESS.test(address)) return json(res, 400, { ok: false, error: "A valid action and Bluetooth address are required." });
  if (!IS_MAC) {
    if (process.env.MAC_AND_CHOS_BT_FIXTURE) return json(res, 200, { ok: true, testMode: true, action, address });
    if (IS_WIN) return json(res, 501, { ok: false, error: `Windows doesn't let apps ${action} Bluetooth devices directly — use Settings > Bluetooth & devices. Your paired devices are still listed here.` });
    return json(res, 501, { ok: false, error: "Bluetooth control only works on a Mac." });
  }
  const tool = blueutilPath();
  if (!tool) return json(res, 501, { ok: false, error: "Connect/disconnect/forget needs blueutil on this Mac (brew install blueutil). Your paired devices are still listed." });
  const flag = action === "connect" ? "--connect" : action === "disconnect" ? "--disconnect" : "--unpair";
  const r = await run(tool, [flag, address.replace(/:/g, "-")], 30000);
  if (!r.ok) return json(res, 500, { ok: false, error: r.stderr.trim() || `Couldn't ${action} that device.` });
  return json(res, 200, { ok: true });
}
async function handleBluetoothPower(req, res) {
  const body = await readBody(req).catch(() => null);
  if (typeof body?.on !== "boolean") return json(res, 400, { ok: false, error: "on (boolean) is required." });
  if (!IS_MAC) {
    if (process.env.MAC_AND_CHOS_BT_FIXTURE) return json(res, 200, { ok: true, testMode: true, powered: body.on });
    if (IS_WIN) return json(res, 501, { ok: false, error: "Windows doesn't let apps switch Bluetooth power — use Settings > Bluetooth & devices." });
    return json(res, 501, { ok: false, error: "Bluetooth power only works on a Mac." });
  }
  const tool = blueutilPath();
  if (!tool) return json(res, 501, { ok: false, error: "Bluetooth power needs blueutil on this Mac (brew install blueutil)." });
  const r = await run(tool, ["-p", body.on ? "1" : "0"], 30000);
  if (!r.ok) return json(res, 500, { ok: false, error: r.stderr.trim() || "Couldn't change Bluetooth power." });
  return json(res, 200, { ok: true, powered: body.on });
}
async function wifiInterface() {
  const r = await run("/usr/sbin/networksetup", ["-listallhardwareports"], 15000);
  const m = r.stdout.match(/Hardware Port: Wi-Fi\s*\nDevice: (\S+)/);
  return m ? m[1] : "en0";
}
function parseSignal(v) {
  if (typeof v === "number") return v;
  const m = String(v ?? "").match(/-?\d+/);
  return m ? parseInt(m[0], 10) : null;
}
async function windowsWifiState() {
  // netsh wlan: interfaces (current SSID + state), networks (visible
  // SSIDs with signal/authentication), profiles (known networks).
  const [ifaceR, netsR, profR] = await Promise.all([
    run("netsh.exe", ["wlan", "show", "interfaces"], 20000),
    run("netsh.exe", ["wlan", "show", "networks", "mode=bssid"], 20000),
    run("netsh.exe", ["wlan", "show", "profiles"], 20000),
  ]);
  if (!ifaceR.ok && !netsR.ok) {
    return { available: false, powered: null, current: "", networks: [], error: "Couldn't read this PC's Wi-Fi networks." };
  }
  const field = (text, label) => {
    const m = text.match(new RegExp(`^\\s*${label}\\s*:\\s*(.+)$`, "im"));
    return m ? m[1].trim() : "";
  };
  const state = field(ifaceR.stdout, "State");
  const powered = state ? /^(connected|associating|authenticating|discovering)/i.test(state) : null;
  const current = field(ifaceR.stdout, "SSID");
  const known = new Set(
    [...profR.stdout.matchAll(/:\s*(.+)$/gm)].map((m) => m[1].trim()).filter(Boolean),
  );
  const networks = [];
  const seen = new Set();
  const addNet = (ssid, signalPct, authentication) => {
    if (!ssid || seen.has(ssid)) return;
    seen.add(ssid);
    // netsh signal is a percentage; the desktop expects dBm-ish rssi.
    const pct = Number.parseInt(signalPct, 10);
    networks.push({
      ssid,
      rssi: Number.isFinite(pct) ? Math.round(pct / 2) - 100 : null,
      secured: authentication ? !/open/i.test(authentication) : true,
      known: known.has(ssid) || ssid === current,
    });
  };
  if (current) addNet(current, field(ifaceR.stdout, "Signal"), field(ifaceR.stdout, "Authentication"));
  // Each visible network is an "SSID n : name" block followed by
  // Authentication / Signal lines.
  const blocks = netsR.stdout.split(/^SSID \d+\s*:\s*/m).slice(1);
  for (const block of blocks) {
    const ssid = (block.split("\n")[0] ?? "").trim();
    addNet(ssid, field(block, "Signal"), field(block, "Authentication"));
  }
  return { available: true, powered, current, networks };
}
async function wifiState() {
  let data = await fixtureJson("MAC_AND_CHOS_WIFI_FIXTURE");
  let known = new Set();
  if (!data) {
    if (IS_WIN) return windowsWifiState();
    if (!IS_MAC) return { available: false, powered: null, current: "", networks: [], error: "Wi-Fi bridge only works in the standalone app on a Mac or Windows PC." };
    const r = await run("/usr/sbin/system_profiler", ["SPAirPortDataType", "-json"], 30000);
    if (!r.ok) return { available: false, powered: null, current: "", networks: [], error: "Couldn't read this Mac's Wi-Fi networks." };
    try { data = JSON.parse(r.stdout); } catch { return { available: false, powered: null, current: "", networks: [], error: "Couldn't parse Wi-Fi data." }; }
    const iface = await wifiInterface();
    const pref = await run("/usr/sbin/networksetup", ["-listpreferredwirelessnetworks", iface], 15000);
    known = new Set(pref.stdout.split("\n").slice(1).map((s) => s.trim()).filter(Boolean));
  }
  const root = Array.isArray(data?.SPAirPortDataType) ? data.SPAirPortDataType[0] ?? {} : {};
  const ifaceInfo = Array.isArray(root.spairport_airport_interfaces) ? root.spairport_airport_interfaces[0] ?? {} : {};
  const status = String(ifaceInfo.spairport_status_information ?? ifaceInfo.spairport_airport_status ?? "");
  const powered = status ? !/off/i.test(status) : null;
  const currentInfo = ifaceInfo.spairport_current_network_information ?? null;
  const current = currentInfo?._name ? String(currentInfo._name) : "";
  const networks = [];
  const seen = new Set();
  const addNet = (n) => {
    const ssid = String(n?._name ?? n?.ssid ?? "");
    if (!ssid || seen.has(ssid)) return;
    seen.add(ssid);
    const security = String(n?.spairport_security_mode ?? n?.security ?? "");
    networks.push({
      ssid,
      rssi: parseSignal(n?.spairport_signal_noise ?? n?.rssi),
      secured: security ? !/none|open/i.test(security) : n?.secured !== false,
      known: known.has(ssid) || n?.known === true || ssid === current,
    });
  };
  if (currentInfo) addNet(currentInfo);
  for (const n of ifaceInfo.spairport_airport_other_local_wireless_networks ?? []) addNet(n);
  return { available: true, powered, current, networks };
}
async function handleJoinWifi(req, res) {
  const body = await readBody(req).catch(() => null);
  const ssid = typeof body?.ssid === "string" ? body.ssid.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!ssid || ssid.length > 64 || password.length > 128) return json(res, 400, { ok: false, error: "A valid network name is required." });
  if (!IS_MAC && !IS_WIN) {
    if (process.env.MAC_AND_CHOS_WIFI_FIXTURE) return json(res, 200, { ok: true, testMode: true, current: ssid });
    return json(res, 501, { ok: false, error: "Joining Wi-Fi only works in the standalone app on a Mac or Windows PC." });
  }
  if (IS_WIN) {
    if (process.env.MAC_AND_CHOS_WIFI_FIXTURE) return json(res, 200, { ok: true, testMode: true, current: ssid });
    // Known network: connect by saved profile. New secured network:
    // hand netsh a one-time profile file (password inside), connect,
    // then delete the file — the password is never kept by us.
    let r = await run("netsh.exe", ["wlan", "connect", `name=${ssid}`, `ssid=${ssid}`], 60000);
    if (!r.ok || /not available|no profile|failed/i.test(r.stdout)) {
      if (!password) {
        return json(res, 500, { ok: false, error: "Couldn't join that network. If it's new to this PC, enter its password and try again." });
      }
      const xmlEscape = (v) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const ssidHex = [...Buffer.from(ssid, "utf8")].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
      const profile = `<?xml version="1.0"?>\n<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1"><name>${xmlEscape(ssid)}</name><SSIDConfig><SSID><hex>${ssidHex}</hex><name>${xmlEscape(ssid)}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security><authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption><sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${xmlEscape(password)}</keyMaterial></sharedKey></security></MSM></WLANProfile>`;
      const tmp = join(tmpdir(), `mac-and-chos-wifi-${createHash("sha256").update(ssid).digest("hex").slice(0, 12)}.xml`);
      try {
        await writeFile(tmp, profile, { mode: 0o600 });
        const add = await run("netsh.exe", ["wlan", "add", "profile", `filename=${tmp}`], 30000);
        if (!add.ok) return json(res, 500, { ok: false, error: "Couldn't join that network. Check the password and try again." });
        r = await run("netsh.exe", ["wlan", "connect", `name=${ssid}`, `ssid=${ssid}`], 60000);
      } finally {
        await writeFile(tmp, "").catch(() => {});
        await unlink(tmp).catch(() => {});
      }
      if (!r.ok || /failed|not available/i.test(r.stdout)) {
        return json(res, 500, { ok: false, error: "Couldn't join that network. Check the password and try again." });
      }
    }
    return json(res, 200, { ok: true, current: ssid });
  }
  const iface = await wifiInterface();
  const args = ["-setairportnetwork", iface, ssid];
  if (password) args.push(password); // used once, never stored or logged
  const r = await run("/usr/sbin/networksetup", args, 60000);
  if (!r.ok || /error|failed/i.test(r.stdout)) return json(res, 500, { ok: false, error: "Couldn't join that network. Check the password and try again." });
  return json(res, 200, { ok: true, current: ssid });
}
async function handleWifiPower(req, res) {
  const body = await readBody(req).catch(() => null);
  if (typeof body?.on !== "boolean") return json(res, 400, { ok: false, error: "on (boolean) is required." });
  if (!IS_MAC && !IS_WIN) {
    if (process.env.MAC_AND_CHOS_WIFI_FIXTURE) return json(res, 200, { ok: true, testMode: true, powered: body.on });
    return json(res, 501, { ok: false, error: "Wi-Fi power only works in the standalone app on a Mac or Windows PC." });
  }
  if (IS_WIN) {
    if (process.env.MAC_AND_CHOS_WIFI_FIXTURE) return json(res, 200, { ok: true, testMode: true, powered: body.on });
    const ifaceR = await run("netsh.exe", ["wlan", "show", "interfaces"], 20000);
    const nameMatch = ifaceR.stdout.match(/^\s*Name\s*:\s*(.+)$/im);
    const ifaceName = nameMatch ? nameMatch[1].trim() : "Wi-Fi";
    const r = await run(
      "netsh.exe",
      ["interface", "set", "interface", `name=${ifaceName}`, `admin=${body.on ? "enabled" : "disabled"}`],
      30000,
    );
    if (!r.ok) {
      return json(res, 501, {
        ok: false,
        error: "Windows needs an administrator window to switch Wi-Fi power — use Settings > Network & internet, or restart Mac-and-chOS as administrator.",
      });
    }
    return json(res, 200, { ok: true, powered: body.on });
  }
  const iface = await wifiInterface();
  const r = await run("/usr/sbin/networksetup", ["-setairportpower", iface, body.on ? "on" : "off"], 30000);
  if (!r.ok) return json(res, 500, { ok: false, error: r.stderr.trim() || "Couldn't change Wi-Fi power." });
  return json(res, 200, { ok: true, powered: body.on });
}


// ---- Session registry + owner-gated personal Spotify library ----
// The desktop registers each sign-in (token hash -> account email) so
// owner-only data is never served to another account. Hashes only,
// memory only, localhost only.
const OWNER_EMAIL = "brianleviinalaska@gmail.com";
const sessions = new Map(); // sha256(token) -> {email, expiresAt}
const tokenHash = (t) => createHash("sha256").update(String(t)).digest("hex");
async function handleRegisterSession(req, res) {
  const body = await readBody(req).catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!token || token.length > 200) return json(res, 400, { ok: false, error: "token required" });
  if (body?.action === "unregister") { sessions.delete(tokenHash(token)); return json(res, 200, { ok: true }); }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { ok: false, error: "valid email required" });
  sessions.set(tokenHash(token), { email, expiresAt: Date.now() + 90 * 24 * 3600 * 1000 });
  return json(res, 200, { ok: true });
}
function sessionEmail(req) {
  const token = String(req.headers["x-mac-and-chos-token"] ?? "");
  if (!token) return "";
  const row = sessions.get(tokenHash(token));
  if (!row || row.expiresAt < Date.now()) { sessions.delete(tokenHash(token)); return ""; }
  return row.email;
}
async function handleSpotifyLibrary(req, res) {
  // Owner account only; everyone else (and signed-out) gets nothing.
  if (sessionEmail(req) !== OWNER_EMAIL) {
    return json(res, 200, { available: false, items: [], error: "Brian's account only." });
  }
  try {
    const raw = await readFile(join(ROOT, "personal", "spotify-library.json"), "utf8");
    const data = JSON.parse(raw);
    const items = Array.isArray(data?.items) ? data.items : [];
    return json(res, 200, { available: items.length > 0, asOf: data?.asOf ?? "", items });
  } catch {
    return json(res, 200, { available: false, items: [], error: "No bundled Spotify library in this copy." });
  }
}

// ---- Real app icons (Launchpad logos) ----
// Every local app gets its real logo. Mac: QuickLook thumbnail of the
// .app bundle first (qlmanage renders the true icon even for modern
// asset-catalog apps that ship no .icns — the old .icns-only path left
// those as letter tiles), then the bundle .icns via sips, then a PNG
// in Resources. Windows: resolve the Start Menu shortcut to its target
// (and its declared icon location) before extracting, so the logo is
// the app's, not a generic shortcut glyph. Results are cached on disk
// keyed by path + bundle mtime, so an updated app re-extracts.
async function handleAppIcon(url, res) {
  const path = url.searchParams.get("path") ?? "";
  const apps = await scanApps();
  const match = apps.find((a) => a.path === path);
  if (!match) { res.writeHead(404); return res.end("Unknown app"); }
  const cacheDir = join(tmpdir(), "mac-and-chos-icons");
  await mkdir(cacheDir, { recursive: true }).catch(() => {});
  let mtime = 0;
  try { mtime = Math.round((await stat(match.path)).mtimeMs); } catch { /* keep 0 */ }
  const cacheFile = join(
    cacheDir,
    `${createHash("sha256").update(`${match.path}|${mtime}`).digest("hex")}.png`,
  );
  const servePng = async (file) => {
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" });
    return res.end(data);
  };
  if (existsSync(cacheFile)) {
    try { return await servePng(cacheFile); } catch { /* re-extract below */ }
  }
  if (IS_WIN) {
    const script = [
      "Add-Type -AssemblyName System.Drawing;",
      "$target = $env:MAC_AND_CHOS_ICON_PATH;",
      "try {",
      "  $shell = New-Object -ComObject WScript.Shell;",
      "  $lnk = $shell.CreateShortcut($env:MAC_AND_CHOS_ICON_PATH);",
      "  if ($lnk.IconLocation) { $loc = ($lnk.IconLocation -split ',')[0].Trim(); if ($loc -and (Test-Path $loc)) { $target = $loc } }",
      "  elseif ($lnk.TargetPath -and (Test-Path $lnk.TargetPath)) { $target = $lnk.TargetPath }",
      "} catch {}",
      "$icon = [System.Drawing.Icon]::ExtractAssociatedIcon($target);",
      "if (-not $icon) { $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($env:MAC_AND_CHOS_ICON_PATH) }",
      "if ($icon) { $bmp = $icon.ToBitmap(); $bmp.Save($env:MAC_AND_CHOS_ICON_OUT, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose(); $icon.Dispose() }",
    ].join(" ");
    const r = await powershell(script, 30000, {
      MAC_AND_CHOS_ICON_PATH: match.path,
      MAC_AND_CHOS_ICON_OUT: cacheFile,
    });
    if (r.ok && existsSync(cacheFile)) return servePng(cacheFile);
    res.writeHead(404);
    return res.end("No icon");
  }
  if (IS_MAC) {
    // QuickLook renders the bundle's real icon (asset catalog included)
    // to <App>.app.png in the output folder.
    const ql = await run(
      "/usr/bin/qlmanage",
      ["-t", "-s", "256", "-o", cacheDir, match.path],
      30000,
    );
    const qlOut = join(cacheDir, `${basename(match.path)}.png`);
    if (ql.ok && existsSync(qlOut)) {
      try { await rename(qlOut, cacheFile); } catch { /* serve in place */ }
      return servePng(existsSync(cacheFile) ? cacheFile : qlOut);
    }
  }
  const resources = join(match.path, "Contents", "Resources");
  let names = [];
  try { names = await readdir(resources); } catch { /* no Resources */ }
  // Prefer the bundle's declared icon, then largest .icns, then a PNG.
  let iconName = "";
  const plist = await run("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleIconFile", join(match.path, "Contents", "Info.plist")], 10000);
  if (plist.ok) {
    const declared = plist.stdout.trim();
    iconName = names.find((n) => n === declared || n === `${declared}.icns`) ?? "";
  }
  if (!iconName) {
    const icns = names.filter((n) => n.toLowerCase().endsWith(".icns"));
    let best = 0;
    for (const n of icns) {
      try { const st = await stat(join(resources, n)); if (st.size > best) { best = st.size; iconName = n; } } catch { /* skip */ }
    }
  }
  const pngName = names.find((n) => n.toLowerCase().endsWith(".png"));
  if (iconName && IS_MAC) {
    const r = await run("/usr/bin/sips", ["-s", "format", "png", "-Z", "256", join(resources, iconName), "--out", cacheFile], 30000);
    if (r.ok && existsSync(cacheFile)) return servePng(cacheFile);
  }
  if (pngName) return servePng(join(resources, pngName));
  if (iconName && !IS_MAC && process.env.MAC_AND_CHOS_APPS_DIRS) {
    // Test mode: a fixture .icns that is really PNG bytes still serves.
    try { return await servePng(join(resources, iconName)); } catch { /* fall through */ }
  }
  res.writeHead(404);
  return res.end("No icon");
}


// ---- Safari page proxy + search ----
// The desktop's Safari fetches pages through this local server instead
// of from the browser: browser fetches are CORS-blocked by nearly
// every site, which is why Safari "didn't work" in the standalone ZIP.
// Same contract as the Muse space's fetchPage action.
function isPrivateHost(hostname) {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal"))
    return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
  }
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd"))
    return true;
  return false;
}

const NAV_INTERCEPTOR = `<script>
(function(){
  function abs(href){ try { return new URL(href, document.baseURI).href; } catch(e){ return null; } }
  document.addEventListener('click', function(e){
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if(!a) return;
    var href = a.getAttribute('href') || '';
    if(!href || href.charAt(0) === '#' || /^(javascript|mailto|tel):/i.test(href)) return;
    var url = abs(href);
    if(!url || !/^https?:/i.test(url)) return;
    e.preventDefault(); e.stopPropagation();
    var newTab = a.target === '_blank' || e.metaKey || e.ctrlKey || e.button === 1;
    parent.postMessage({ type: 'safari-nav', url: url, newTab: !!newTab }, '*');
  }, true);
  document.addEventListener('submit', function(e){
    var f = e.target;
    if(!f || !f.action) return;
    var method = (f.method || 'get').toLowerCase();
    e.preventDefault(); e.stopPropagation();
    try {
      var url = new URL(f.action, document.baseURI);
      var data = new FormData(f);
      if(method === 'get'){
        data.forEach(function(v, k){ if(typeof v === 'string') url.searchParams.set(k, v); });
        parent.postMessage({ type: 'safari-nav', url: url.href }, '*');
        return;
      }
      if(f.querySelector('input[type="password"]')){
        parent.postMessage({ type: 'safari-blocked', reason: 'password' }, '*');
        return;
      }
      var body = new URLSearchParams();
      data.forEach(function(v, k){ if(typeof v === 'string') body.append(k, v); });
      parent.postMessage({ type: 'safari-form', url: url.href, body: body.toString() }, '*');
    } catch(err){}
  }, true);
  window.addEventListener('message', function(e){
    var d = e.data || {};
    if(d.type === 'safari-find' && typeof d.text === 'string' && d.text){
      var found = false;
      try { found = window.find(d.text, false, !!d.backwards, true, false, false, false); } catch(err){}
      parent.postMessage({ type: 'safari-find-result', found: !!found }, '*');
    }
    if(d.type === 'safari-zoom' && typeof d.level === 'number'){
      try { document.documentElement.style.zoom = String(d.level); } catch(err){}
    }
  });
  // JS-heavy pages that render nothing without their APIs: tell Safari
  // so it can offer the live page instead of a blank white box.
  window.addEventListener('load', function(){
    setTimeout(function(){
      try {
        var text = (document.body && document.body.innerText || '').trim();
        if(text.length < 40) parent.postMessage({ type: 'safari-empty' }, '*');
      } catch(err){}
    }, 2500);
  });
})();
</script>`;

function prepareHtml(html, finalUrl) {
  let out = html;
  // Drop CSP metas (they would block the injected interceptor / assets).
  out = out.replace(
    /<meta[^>]+http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi,
    "",
  );
  // Meta-refresh redirects would navigate the frame invisibly; Safari
  // owns navigation, so drop them (the server already followed real
  // HTTP redirects).
  out = out.replace(
    /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi,
    "",
  );
  // Drop any existing <base>; we set our own to the final URL.
  out = out.replace(/<base[^>]*>/gi, "");
  const titleMatch = out.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = (titleMatch?.[1] ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  // Favicon: declared icon link, else the conventional /favicon.ico.
  let favicon = "";
  const iconMatch = out.match(
    /<link[^>]+rel\s*=\s*["'][^"']*icon[^"']*["'][^>]*>/i,
  );
  const hrefMatch = iconMatch?.[0].match(/href\s*=\s*["']([^"']+)["']/i);
  try {
    favicon = new URL(hrefMatch?.[1] ?? "/favicon.ico", finalUrl).href;
  } catch {
    favicon = "";
  }
  // Lazy-loaded images often keep the real URL in data-src and a
  // placeholder in src; promote it so images actually show.
  out = out.replace(
    /(<img\b[^>]*?)\sdata-(?:src|lazy-src|original)\s*=\s*(["'])([^"']+)\2/gi,
    (m, pre, _q, src) =>
      /\ssrc\s*=\s*["']data:/i.test(pre) || !/\ssrc\s*=/i.test(pre)
        ? `${pre.replace(/\ssrc\s*=\s*["'][^"']*["']/i, "")} src="${src}"`
        : m,
  );
  const inject = `<base href="${finalUrl.replace(/"/g, "%22")}">`;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => m + inject);
  } else {
    out = inject + out;
  }
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, NAV_INTERCEPTOR + "</body>");
  } else {
    out = out + NAV_INTERCEPTOR;
  }
  return { html: out, title, favicon };
}


const safariPageCache = new Map();

async function handleFetchPage(req, res) {
  const body = await readBody(req).catch(() => null);
  const url = typeof body?.url === "string" ? body.url : "";
  const method = body?.method === "POST" ? "POST" : "GET";
  const formBody = typeof body?.body === "string" ? body.body.slice(0, 20000) : "";
  const fail = (finalUrl, status, error, contentType = "") =>
    json(res, 200, { ok: false, finalUrl, title: "", html: "", status, error, favicon: "", contentType });
  let target;
  try { target = new URL(url); } catch { return fail(url, 0, "That address doesn't look valid."); }
  if (target.protocol !== "http:" && target.protocol !== "https:")
    return fail(url, 0, "Only http and https pages can load here.");
  if (isPrivateHost(target.hostname))
    return fail(url, 0, "Local network addresses can't load here.");
  const cacheKey = `${method} ${target.href} ${formBody}`;
  const cached = safariPageCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 60000) return json(res, 200, cached.value);
  try {
    const fetchWithUa = async (ua) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        return await fetch(target.href, {
          method,
          body: method === "POST" ? formBody : undefined,
          redirect: "follow",
          signal: controller.signal,
          headers: {
            "User-Agent": ua,
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
          },
        });
      } finally { clearTimeout(timer); }
    };
    let r = await fetchWithUa("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15");
    if (r.status === 403 || r.status === 429) {
      const retry = await fetchWithUa("Mozilla/5.0 (compatible; MuseMacSafari/1.0)").catch(() => null);
      if (retry && retry.status < 400) r = retry;
    }
    const finalUrl = r.url || target.href;
    let finalHost = "";
    try { finalHost = new URL(finalUrl).hostname; } catch { /* keep */ }
    if (isPrivateHost(finalHost))
      return fail(finalUrl, r.status, "That page redirected to a local address.");
    const contentType = (r.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!/text\/html|application\/xhtml/i.test(contentType)) {
      return fail(finalUrl, r.status,
        contentType ? `This is a ${contentType} file, not a web page.` : "This address didn't return a web page.",
        contentType || "application/octet-stream");
    }
    const buf = await r.arrayBuffer();
    const charset = r.headers.get("content-type")?.match(/charset=([\w-]+)/i)?.[1] ?? "utf-8";
    let text;
    try { text = new TextDecoder(charset).decode(buf); }
    catch { text = new TextDecoder("utf-8").decode(buf); }
    if (text.length > 3000000) text = text.slice(0, 3000000);
    if (r.status === 403 || r.status === 429 ||
        /robot policy|are you a robot|unusual traffic|verify you are human/i.test(text.slice(0, 6000)))
      return fail(finalUrl, r.status, "This site blocked the in-browser fetch with a bot check.", contentType);
    if (text.trim().length < 100)
      return fail(finalUrl, r.status, "The site returned an empty page — it likely blocks other browsers from showing it.", contentType);
    if (!r.ok && text.length < 200)
      return fail(finalUrl, r.status, `The site answered with an error (${r.status}).`, contentType);
    const prepared = prepareHtml(text, finalUrl);
    const value = { ok: true, finalUrl, title: prepared.title, html: prepared.html, status: r.status, error: "", favicon: prepared.favicon, contentType };
    if (method === "GET") {
      safariPageCache.set(cacheKey, { at: Date.now(), value });
      if (safariPageCache.size > 40) safariPageCache.delete(safariPageCache.keys().next().value);
    }
    return json(res, 200, value);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return fail(target.href, 0, /abort/i.test(msg) ? "The page took too long to load." : "Safari couldn't reach that site.");
  }
}

async function handleWebSearch(url, res) {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 300);
  if (!q) return json(res, 200, { results: [] });
  const strip = (h) =>
    String(h ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
  const fetchHtml = async (target) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const r = await fetch(target, {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
          Accept: "text/html",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      if (!r.ok) return "";
      return await r.text();
    } catch {
      return "";
    } finally {
      clearTimeout(timer);
    }
  };
  // Bing first: DuckDuckGo bot-blocks server fetches (202 challenge).
  const bing = await fetchHtml(
    `https://www.bing.com/search?q=${encodeURIComponent(q)}&count=15`,
  );
  const results = [];
  if (bing) {
    const blocks = bing.split(/<li class="b_algo"/).slice(1);
    for (const block of blocks) {
      if (results.length >= 15) break;
      const link = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
      if (!link) continue;
      let href = link[1].replace(/&amp;/g, "&");
      try {
        const u = new URL(href, "https://www.bing.com");
        const encoded = u.searchParams.get("u");
        if (encoded && encoded.startsWith("a1")) {
          href = Buffer.from(
            encoded.slice(2).replace(/-/g, "+").replace(/_/g, "/"),
            "base64",
          ).toString("utf8");
        } else {
          href = u.href;
        }
      } catch { /* keep */ }
      if (!/^https?:/i.test(href)) continue;
      const snippet =
        block.match(/<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "";
      let source = "";
      try { source = new URL(href).hostname; } catch { /* keep */ }
      results.push({
        title: strip(link[2]) || href,
        url: href,
        source,
        snippet: strip(snippet).slice(0, 400),
      });
    }
  }
  if (results.length === 0) {
    const ddg = await fetchHtml(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
    );
    const re =
      /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while (ddg && (m = re.exec(ddg)) !== null && results.length < 15) {
      let link = m[1].replace(/&amp;/g, "&");
      try {
        const u = new URL(link, "https://html.duckduckgo.com");
        link = u.searchParams.get("uddg") ?? u.href;
      } catch { /* keep */ }
      if (!/^https?:/i.test(link)) continue;
      let source = "";
      try { source = new URL(link).hostname; } catch { /* keep */ }
      results.push({ title: strip(m[2]) || link, url: link, source, snippet: "" });
    }
  }
  return json(res, 200, { results });
}

// ---- Real Messages / Mail history (received + sent outside) ----
async function handleMessagesHistory(res) {
  const fixture = await fixtureJson("MAC_AND_CHOS_MESSAGES_FIXTURE");
  if (fixture) return json(res, 200, fixture);
  if (!IS_MAC) return json(res, 200, { available: false, threads: [], error: IS_WIN ? "Real iMessage history needs the Messages app on a Mac — there is no Messages app on Windows, so Messages stays local here." : "Real iMessage history only works in the standalone app on your Mac." });
  const db = join(homedir(), "Library", "Messages", "chat.db");
  const sql = [
    "SELECT c.ROWID, COALESCE(c.display_name,''), COALESCE(h.id,''),",
    " m.ROWID, COALESCE(m.text,''), m.date, m.is_from_me",
    "FROM message m",
    "JOIN chat_message_join cmj ON cmj.message_id = m.ROWID",
    "JOIN chat c ON c.ROWID = cmj.chat_id",
    "LEFT JOIN handle h ON h.ROWID = m.handle_id",
    "WHERE m.text IS NOT NULL AND m.text <> ''",
    "ORDER BY m.date DESC LIMIT 2000;",
  ].join(" ");
  const r = await run("/usr/bin/sqlite3", ["-readonly", "-separator", "\t", db, sql], 30000);
  if (!r.ok) {
    return json(res, 200, {
      available: false, threads: [],
      error: "Couldn't read Messages history. macOS may need Full Disk Access for Terminal/Bun (System Settings > Privacy & Security > Full Disk Access), then reopen Messages.",
    });
  }
  const byChat = new Map();
  for (const line of r.stdout.split("\n")) {
    if (!line.trim()) continue;
    const [chatId, displayName, handle, msgId, text, dateRaw, fromMe] = line.split("\t");
    if (!chatId || !text) continue;
    // chat.db dates: ns (new) or s (old) since 2001-01-01.
    let ts = Number(dateRaw) || 0;
    if (ts > 1e17) ts = ts / 1e6; else if (ts > 1e14) ts = ts / 1e3; else ts = ts * 1000;
    const date = new Date(ts + 978307200000).toISOString();
    if (!byChat.has(chatId)) {
      byChat.set(chatId, { id: `chat:${chatId}`, name: displayName || handle || "Conversation", handle: handle || displayName || "", messages: [] });
    }
    byChat.get(chatId).messages.push({ id: msgId, text, date, fromMe: fromMe === "1" });
  }
  const threads = [...byChat.values()]
    .map((t) => ({ ...t, messages: t.messages.sort((a, b) => a.date.localeCompare(b.date)).slice(-100) }))
    .sort((a, b) => (b.messages.at(-1)?.date ?? "").localeCompare(a.messages.at(-1)?.date ?? ""))
    .slice(0, 50);
  return json(res, 200, { available: true, threads });
}
async function handleMailHistory(res) {
  const fixture = await fixtureJson("MAC_AND_CHOS_MAIL_FIXTURE");
  if (fixture) return json(res, 200, fixture);
  if (!IS_MAC) return json(res, 200, { available: false, messages: [], error: IS_WIN ? "Real Mail history comes from the Mail app on a Mac. On Windows this mailbox is local only." : "Real Mail history only works in the standalone app on your Mac." });
  // AppleScript: recent messages from Inbox/Sent/Drafts/Trash of the
  // first account, tab-delimited with unit/record separators escaped.
  const script = `
set out to ""
set sep to character id 31
set rec to character id 30
tell application "Mail"
  set acct to first account
  set boxes to {{"inbox", inbox}, {"sent", sent mailbox}, {"drafts", drafts mailbox}, {"trash", trash mailbox}}
  repeat with pair in boxes
    set boxName to item 1 of pair
    set mbox to item 2 of pair
    set msgs to messages 1 thru (min(50, count of messages of mbox)) of mbox
    repeat with m in msgs
      try
        set bodyText to content of m
        if (length of bodyText) > 4000 then set bodyText to text 1 thru 4000 of bodyText
        set out to out & boxName & sep & (id of m as text) & sep & (sender of m) & sep & (subject of m) & sep & ((date received of m) as «class isot» as text) & sep & (read status of m as text) & sep & bodyText & rec
      end try
    end repeat
  end repeat
  return (name of acct) & rec & out
end tell`;
  const r = await run("/usr/bin/osascript", ["-e", script], 90000);
  if (!r.ok) {
    return json(res, 200, {
      available: false, messages: [],
      error: "Couldn't read Mail history. Check Automation permission for Terminal/Bun (System Settings > Privacy & Security > Automation), then reopen Mail.",
    });
  }
  const [account, ...records] = r.stdout.split("\x1e");
  const messages = [];
  for (const record of records) {
    const parts = record.replace(/^\n/, "").split("\x1f");
    if (parts.length < 7) continue;
    const [box, id, from, subject, date, read, ...bodyParts] = parts;
    const body = bodyParts.join("\x1f").trim();
    messages.push({
      id: `mail:${box}:${id}`, box, from, to: "", cc: "", subject,
      body, snippet: body.slice(0, 140),
      date: Number.isNaN(Date.parse(date)) ? new Date().toISOString() : new Date(date).toISOString(),
      unread: read !== "true", starred: false, attachments: [],
    });
  }
  return json(res, 200, { available: true, account: (account ?? "").trim(), messages });
}

// ---- Spotify bridge + full-track matching (standalone only) ----
async function spotifyBridgeState() {
  const apps = await scanApps();
  const found = apps.some((a) => a.name.toLowerCase() === "spotify");
  return { available: found && (IS_MAC || IS_WIN || Boolean(process.env.MAC_AND_CHOS_APPS_DIRS)), app: "Spotify" };
}
async function handleSpotifyControl(req, res) {
  const body = await readBody(req).catch(() => null);
  const action = ["play", "pause", "playpause", "next", "previous", "seek0"].includes(body?.action)
    ? body.action
    : "";
  const uri = typeof body?.uri === "string" ? body.uri.trim() : "";
  if (!action) return json(res, 400, { ok: false, error: "A valid Spotify action is required." });
  if (action === "play" && uri && !/^spotify:(track|album|playlist|artist|episode|show):[A-Za-z0-9]+$/.test(uri)) {
    return json(res, 400, { ok: false, error: "That Spotify link doesn't look right." });
  }
  const bridge = await spotifyBridgeState();
  if (!bridge.available) {
    return json(res, 501, { ok: false, error: IS_WIN ? "The Spotify app wasn't found on this PC." : "The Spotify app wasn't found on this Mac." });
  }
  if (!IS_MAC && !IS_WIN) {
    // Test mode (fake app dir off-Mac/Windows): validate only.
    return json(res, 200, { ok: true, testMode: true, action, uri, position: 0 });
  }
  if (IS_WIN) {
    // Play a specific track through its spotify: URI (starts at 0:00);
    // transport through the same media keys a keyboard sends.
    if (action === "play" && uri) {
      const r = await powershell("Start-Process $env:MAC_AND_CHOS_SPOTIFY_URI", 30000, {
        MAC_AND_CHOS_SPOTIFY_URI: uri,
      });
      if (!r.ok) return json(res, 500, { ok: false, error: "Spotify refused the command. Open Spotify once, then try again." });
      return json(res, 200, { ok: true, action, uri, position: 0 });
    }
    if (action === "seek0") {
      return json(res, 501, { ok: false, error: "Restarting a track in the Spotify app isn't available on Windows — play it again to start from 0:00." });
    }
    const vk = { play: 0xb3, pause: 0xb3, playpause: 0xb3, next: 0xb0, previous: 0xb1 }[action];
    const script = [
      "Add-Type -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, System.UIntPtr dwExtraInfo);' -Name MacAndChosKeys -Namespace MacAndChos;",
      `$vk = ${vk};`,
      "[MacAndChos.MacAndChosKeys]::keybd_event($vk, 0, 0, [System.UIntPtr]::Zero);",
      "[MacAndChos.MacAndChosKeys]::keybd_event($vk, 0, 2, [System.UIntPtr]::Zero)",
    ].join(" ");
    const r = await powershell(script, 30000);
    if (!r.ok) return json(res, 500, { ok: false, error: "Spotify refused the command. Open Spotify once, then try again." });
    return json(res, 200, { ok: true, action, uri, position: 0 });
  }
  const lines = ['tell application "Spotify"'];
  if (action === "play" && uri) {
    lines.push(`  play track ${asString(uri)}`);
    // Never jump in in the middle: reset to 0:00 right after starting.
    lines.push("  set player position to 0");
  } else if (action === "play") {
    lines.push("  play");
  } else if (action === "pause") lines.push("  pause");
  else if (action === "playpause") lines.push("  playpause");
  else if (action === "next") lines.push("  next track", "  set player position to 0");
  else if (action === "previous") lines.push("  previous track", "  set player position to 0");
  else if (action === "seek0") lines.push("  set player position to 0");
  lines.push("end tell");
  const result = await run("/usr/bin/osascript", ["-e", lines.join("\n")], 30000);
  if (!result.ok) {
    return json(res, 500, {
      ok: false,
      error:
        result.stderr.trim() ||
        "Spotify refused the command. Open Spotify once and check Automation permission in System Settings > Privacy & Security > Automation.",
    });
  }
  return json(res, 200, { ok: true, action, uri, position: 0 });
}

async function handleFullTrack(url, res) {
  const title = (url.searchParams.get("title") ?? "").trim().slice(0, 300);
  const artist = (url.searchParams.get("artist") ?? "").trim().slice(0, 300);
  const durationMs = Math.max(0, Math.min(3600000, Number(url.searchParams.get("durationMs") ?? 0) || 0));
  const none = { ok: false, videoId: "", videoTitle: "", durationSec: 0 };
  if (!title) return json(res, 400, none);
  const cleanTitle = title
    .replace(/\s*[\[(](feat\.?|featuring|with)\s[^)\]]*[)\]]/gi, "")
    .replace(/\s*-\s*(single|ep|remaster(ed)?(\s+\d{4})?|[^\-]*version)$/i, "")
    .trim();
  const cleanArtist = artist.split(",")[0]?.trim() ?? "";
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const wantTitle = norm(cleanTitle);
  const wantArtist = norm(cleanArtist);
  const wantSec = durationMs > 0 ? durationMs / 1000 : 0;
  const decode = (raw) => {
    try { return JSON.parse(`"${raw}"`); } catch { return raw; }
  };
  const search = async (query) => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let html;
      try {
        const r = await fetch(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAQ%253D%253D`,
          {
            signal: controller.signal,
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
              "Accept-Language": "en-US,en;q=0.9",
            },
          },
        );
        if (!r.ok) return null;
        html = await r.text();
      } finally {
        clearTimeout(timer);
      }
      const candidates = [];
      const seen = new Set();
      const re = /"videoRenderer":\{"videoId":"([\w-]{11})"/g;
      let m;
      while ((m = re.exec(html)) !== null && candidates.length < 12) {
        const videoId = m[1];
        if (!videoId || seen.has(videoId)) continue;
        seen.add(videoId);
        const seg = html.slice(m.index, m.index + 6000);
        const tm = seg.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
        if (!tm?.[1]) continue;
        const videoTitle = decode(tm[1]);
        const om = seg.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
        const owner = om?.[1] ? decode(om[1]) : "";
        const lm = seg.match(/"simpleText":"(\d+(?::\d{2}){1,2})"/);
        const durationSec = lm?.[1]
          ? lm[1].split(":").reduce((a, x) => a * 60 + Number(x), 0)
          : 0;
        const nT = norm(videoTitle);
        const nO = norm(owner);
        let score = 0;
        if (wantTitle && nT.includes(wantTitle)) score += 40;
        if (wantArtist && (nT.includes(wantArtist) || nO.includes(wantArtist))) score += 25;
        if (nO.endsWith("topic")) score += 15;
        if (nT.includes("official audio")) score += 12;
        if (nT.includes("official lyric")) score += 6;
        if (durationSec > 0 && wantSec > 0) {
          const d = Math.abs(durationSec - wantSec);
          if (d <= 3) score += 30;
          else if (d <= 8) score += 20;
          else if (d <= 15) score += 10;
          else if (d > 60) score -= 80;
          else if (d > 30) score -= 40;
        }
        if (durationSec > 0 && durationSec < 60) score -= 60;
        for (const bad of ["snippet", "teaser", "sped up", "slowed", "8d audio", "nightcore", "karaoke", "cover", "remix", "instrumental"]) {
          if (nT.includes(bad) && !wantTitle.includes(bad)) score -= 25;
        }
        if (nT.includes("live") && !wantTitle.includes("live")) score -= 20;
        candidates.push({ videoId, videoTitle, durationSec, score });
      }
      candidates.sort((a, b) => b.score - a.score);
      return candidates[0] ?? null;
    } catch {
      return null;
    }
  };
  const queries = [
    `${cleanArtist} ${cleanTitle} official audio`.trim(),
    `${cleanArtist} ${cleanTitle}`.trim(),
    cleanTitle,
  ].filter((q, i, all) => q && all.indexOf(q) === i);
  const [first, second, third] = queries;
  const results = await Promise.all([
    first ? search(first) : null,
    second ? search(second) : null,
  ]);
  const bars = [45, 55];
  for (let i = 0; i < results.length; i++) {
    const best = results[i];
    if (best && best.score >= bars[i]) {
      return json(res, 200, { ok: true, videoId: best.videoId, videoTitle: best.videoTitle, durationSec: best.durationSec });
    }
  }
  if (third) {
    const best = await search(third);
    if (best && best.score >= 55) {
      return json(res, 200, { ok: true, videoId: best.videoId, videoTitle: best.videoTitle, durationSec: best.durationSec });
    }
  }
  return json(res, 200, none);
}

// Music catalog + preview proxy: Apple's endpoints send no CORS
// headers, so the browser can't read them directly from localhost.
async function handleMusicCatalog(url, res) {
  const path = url.searchParams.get("path") ?? "";
  if (!/^(search|lookup)\?[A-Za-z0-9=&%+._-]+$/.test(path) || path.length > 500) {
    return json(res, 400, { ok: false, body: "" });
  }
  try {
    const r = await fetch(`https://itunes.apple.com/${path}`, {
      headers: { Accept: "application/json" },
    });
    if (!r.ok) return json(res, 200, { ok: false, body: "" });
    const body = (await r.text()).slice(0, 2000000);
    return json(res, 200, { ok: true, body });
  } catch {
    return json(res, 200, { ok: false, body: "" });
  }
}
async function handleMusicPreview(url, res) {
  let target;
  try {
    target = new URL(url.searchParams.get("url") ?? "");
  } catch {
    return json(res, 400, { ok: false, dataBase64: "", contentType: "" });
  }
  const host = target.hostname.toLowerCase();
  const allowed =
    host.endsWith(".mzstatic.com") ||
    host.endsWith(".apple.com") ||
    host === "mzstatic.com";
  if (target.protocol !== "https:" || !allowed) {
    return json(res, 400, { ok: false, dataBase64: "", contentType: "" });
  }
  try {
    const r = await fetch(target.toString());
    if (!r.ok) return json(res, 200, { ok: false, dataBase64: "", contentType: "" });
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length > 8000000) return json(res, 200, { ok: false, dataBase64: "", contentType: "" });
    return json(res, 200, {
      ok: true,
      dataBase64: bytes.toString("base64"),
      contentType: r.headers.get("content-type") ?? "audio/mp4",
    });
  } catch {
    return json(res, 200, { ok: false, dataBase64: "", contentType: "" });
  }
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  const filePath = normalize(join(DIST, rel));
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("not a file");
    const data = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": rel === "/index.html" ? "no-store" : "public, max-age=3600",
    });
    return res.end(data);
  } catch {
    // SPA fallback
    try {
      const data = await readFile(join(DIST, "index.html"));
      res.writeHead(200, { "Content-Type": MIME[".html"], "Cache-Control": "no-store" });
      return res.end(data);
    } catch {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(`Mac-and-chOS isn't built yet. Run ${IS_WIN ? "START.bat" : "START.command"}, which builds it first.`);
    }
  }
}

const server = createServer(async (req, res) => {
  try {
    const host = String(req.headers.host ?? "").split(":")[0];
    if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const path = url.pathname;
    if (req.method === "GET" && (path === "/local-apps.json" || path === "/api/local-apps")) {
      const apps = await scanApps();
      return json(res, 200, { source: "mac-and-chos-standalone", apps });
    }
    if (req.method === "GET" && path === "/api/host-info") {
      return json(res, 200, { platform: process.platform, standalone: true });
    }
    if (req.method === "POST" && path === "/api/register-session") return await handleRegisterSession(req, res);
    if (req.method === "GET" && path === "/api/spotify-library") return await handleSpotifyLibrary(req, res);
    if (req.method === "GET" && path === "/api/app-icon") return await handleAppIcon(url, res);
    if (req.method === "GET" && path === "/api/messages-history") return await handleMessagesHistory(res);
    if (req.method === "GET" && path === "/api/mail-history") return await handleMailHistory(res);
    if (req.method === "GET" && path === "/api/messages-bridge") {
      return json(res, 200, { available: IS_MAC, app: "Messages" });
    }
    if (req.method === "GET" && path === "/api/mail-bridge") {
      return json(res, 200, { available: IS_MAC, app: "Mail" });
    }
    if (req.method === "POST" && path === "/launch-app") return await handleLaunch(req, res);
    if (req.method === "POST" && path === "/api/reveal-app") return await handleRevealApp(req, res);
    if (req.method === "GET" && path === "/api/running-apps") return await handleRunningApps(res);
    if (req.method === "POST" && path === "/api/fetch-page") return await handleFetchPage(req, res);
    if (req.method === "GET" && path === "/api/web-search") return await handleWebSearch(url, res);
    if (req.method === "POST" && path === "/send-imessage") return await handleSendIMessage(req, res);
    if (req.method === "POST" && path === "/send-mail") return await handleSendMail(req, res);
    if (req.method === "GET" && path === "/api/bluetooth-devices") return json(res, 200, await bluetoothState());
    if (req.method === "POST" && path === "/bluetooth-device") return await handleBluetoothDevice(req, res);
    if (req.method === "POST" && path === "/bluetooth-power") return await handleBluetoothPower(req, res);
    if (req.method === "GET" && path === "/api/wifi-networks") return json(res, 200, await wifiState());
    if (req.method === "POST" && path === "/join-wifi") return await handleJoinWifi(req, res);
    if (req.method === "POST" && path === "/wifi-power") return await handleWifiPower(req, res);
    if (req.method === "GET" && path === "/api/spotify-bridge") return json(res, 200, await spotifyBridgeState());
    if (req.method === "POST" && path === "/api/spotify-control") return await handleSpotifyControl(req, res);
    if (req.method === "GET" && path === "/api/full-track") return await handleFullTrack(url, res);
    if (req.method === "GET" && path === "/api/music-catalog") return await handleMusicCatalog(url, res);
    if (req.method === "GET" && path === "/api/music-preview") return await handleMusicPreview(url, res);
    if (req.method === "GET" || req.method === "HEAD") return await serveStatic(req, res, path);
    res.writeHead(405);
    return res.end("Method not allowed");
  } catch (err) {
    return json(res, 500, { ok: false, error: String(err?.message ?? err) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Mac-and-chOS is running at http://127.0.0.1:${PORT}/`);
  console.log(
    IS_MAC
      ? "Local bridges on: Applications auto-scan, app launching, Messages + Mail sending (macOS may ask for Automation permission)."
      : IS_WIN
        ? "Local bridges on: Start Menu app scan + launching, real Wi-Fi and paired Bluetooth list, Spotify app control. Messages/Mail app bridges are Mac-only and stay local here."
        : "Note: not running on macOS or Windows, so real-app launching and Messages/Mail bridges are unavailable.",
  );
  if (!existsSync(join(DIST, "index.html"))) {
    console.log(`dist/ is missing — run the build first (${IS_WIN ? "START.bat" : "START.command"} does this).`);
  }
});

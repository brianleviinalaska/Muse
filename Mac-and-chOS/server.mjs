// Mac-and-chOS standalone server — runs only on Brian's own Mac.
//
// Serves the built desktop (dist/) on 127.0.0.1:5181 and provides the
// local bridges the desktop expects when running standalone:
//   GET  /local-apps.json, /api/local-apps  scan /Applications (+ ~/Applications,
//                                           /System/Applications) so the apps
//                                           screen auto-reflects this Mac
//   POST /launch-app      {name, path}      launch a real app (open -a);
//                                           name/path must match the scanned list
//   GET  /api/messages-bridge               {available} real Messages sending
//   POST /send-imessage   {to, text}        AppleScript to the Messages app
//   GET  /api/mail-bridge                   {available} real Mail sending
//   POST /send-mail       {to, subject, body} AppleScript to the Mail app
//   GET  /api/bluetooth-devices             paired devices (system_profiler)
//   POST /bluetooth-device {action,address} connect/disconnect/forget (blueutil)
//   POST /bluetooth-power  {on}             radio on/off (blueutil)
//   GET  /api/wifi-networks                 real networks + current SSID
//   POST /join-wifi        {ssid,password?} networksetup; password never stored
//   POST /wifi-power       {on}             networksetup -setairportpower
//
// Safety: binds localhost only, rejects non-local Host headers, never runs
// shell text from request input (execFile with argument arrays), validates
// launch targets against the scanned Applications list, escapes AppleScript
// string literals, and only sends on an explicit POST from the desktop UI.
// macOS will ask for Automation permission the first time Messages/Mail
// sending is used — that prompt is expected.
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, "dist");
const PORT = 5181;
const IS_MAC = process.platform === "darwin";
// Test hook: MAC_AND_CHOS_APPS_DIRS="/tmp/FakeApps" overrides scan folders.
const APP_DIRS = process.env.MAC_AND_CHOS_APPS_DIRS
  ? process.env.MAC_AND_CHOS_APPS_DIRS.split(":").filter(Boolean)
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
  const apps = [];
  const seen = new Set();
  for (const folder of APP_DIRS) {
    let names;
    try {
      names = await readdir(folder);
    } catch {
      continue;
    }
    for (const name of names.sort((a, b) => a.localeCompare(b))) {
      if (!name.toLowerCase().endsWith(".app")) continue;
      const clean = name.slice(0, -4).trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      apps.push({ name: clean, path: join(folder, name) });
    }
  }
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

function run(file, args, timeoutMs = 30000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? err?.message ?? ""),
      });
    });
  });
}

// Escape a JS string for embedding in an AppleScript double-quoted literal.
function asString(value) {
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, "\\n")}"`;
}

async function handleLaunch(req, res) {
  if (!IS_MAC && !process.env.MAC_AND_CHOS_APPS_DIRS) {
    return json(res, 501, { ok: false, error: "Launching real apps only works on a Mac." });
  }
  const body = await readBody(req).catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const path = typeof body?.path === "string" ? body.path.trim() : "";
  const apps = await scanApps();
  const match = apps.find(
    (a) => a.name.toLowerCase() === name.toLowerCase() && (!path || a.path === path),
  );
  if (!match) {
    return json(res, 404, { ok: false, error: `"${name}" was not found in this Mac's Applications folders.` });
  }
  if (!IS_MAC) {
    // Test mode (fake Applications dir off-Mac): validate only.
    return json(res, 200, { ok: true, launched: match.name, testMode: true });
  }
  const result = await run("/usr/bin/open", ["-a", match.path]);
  if (!result.ok) {
    return json(res, 500, { ok: false, error: result.stderr.trim() || `Couldn't launch ${match.name}.` });
  }
  return json(res, 200, { ok: true, launched: match.name });
}

async function handleSendIMessage(req, res) {
  if (!IS_MAC) return json(res, 501, { ok: false, error: "iMessage sending only works on a Mac." });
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
  if (!IS_MAC) return json(res, 501, { ok: false, error: "Mail sending only works on a Mac." });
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
async function bluetoothState() {
  let data = await fixtureJson("MAC_AND_CHOS_BT_FIXTURE");
  if (!data) {
    if (!IS_MAC) return { available: false, powered: null, devices: [], error: "Bluetooth bridge only works on a Mac." };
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
async function wifiState() {
  let data = await fixtureJson("MAC_AND_CHOS_WIFI_FIXTURE");
  let known = new Set();
  if (!data) {
    if (!IS_MAC) return { available: false, powered: null, current: "", networks: [], error: "Wi-Fi bridge only works on a Mac." };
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
  if (!IS_MAC) {
    if (process.env.MAC_AND_CHOS_WIFI_FIXTURE) return json(res, 200, { ok: true, testMode: true, current: ssid });
    return json(res, 501, { ok: false, error: "Joining Wi-Fi only works on a Mac." });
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
  if (!IS_MAC) {
    if (process.env.MAC_AND_CHOS_WIFI_FIXTURE) return json(res, 200, { ok: true, testMode: true, powered: body.on });
    return json(res, 501, { ok: false, error: "Wi-Fi power only works on a Mac." });
  }
  const iface = await wifiInterface();
  const r = await run("/usr/sbin/networksetup", ["-setairportpower", iface, body.on ? "on" : "off"], 30000);
  if (!r.ok) return json(res, 500, { ok: false, error: r.stderr.trim() || "Couldn't change Wi-Fi power." });
  return json(res, 200, { ok: true, powered: body.on });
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
      return res.end("Mac-and-chOS isn't built yet. Run START.command, which builds it first.");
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
    if (req.method === "GET" && path === "/api/messages-bridge") {
      return json(res, 200, { available: IS_MAC, app: "Messages" });
    }
    if (req.method === "GET" && path === "/api/mail-bridge") {
      return json(res, 200, { available: IS_MAC, app: "Mail" });
    }
    if (req.method === "POST" && path === "/launch-app") return await handleLaunch(req, res);
    if (req.method === "POST" && path === "/send-imessage") return await handleSendIMessage(req, res);
    if (req.method === "POST" && path === "/send-mail") return await handleSendMail(req, res);
    if (req.method === "GET" && path === "/api/bluetooth-devices") return json(res, 200, await bluetoothState());
    if (req.method === "POST" && path === "/bluetooth-device") return await handleBluetoothDevice(req, res);
    if (req.method === "POST" && path === "/bluetooth-power") return await handleBluetoothPower(req, res);
    if (req.method === "GET" && path === "/api/wifi-networks") return json(res, 200, await wifiState());
    if (req.method === "POST" && path === "/join-wifi") return await handleJoinWifi(req, res);
    if (req.method === "POST" && path === "/wifi-power") return await handleWifiPower(req, res);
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
      : "Note: not running on macOS, so real-app launching and Messages/Mail bridges are unavailable.",
  );
  if (!existsSync(join(DIST, "index.html"))) {
    console.log("dist/ is missing — run the build first (START.command does this).");
  }
});

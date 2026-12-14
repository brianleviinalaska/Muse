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
//   POST /bluetooth-device {action,address} connect/disconnect/pair/forget
//                                           (Swift IOBluetooth helper, blueutil fallback)
//   POST /bluetooth-scan                    nearby devices for pairing (helper inquiry)
//                                           (blueutil on a Mac; on Windows
//                                           this points at Windows Settings)
//   POST /bluetooth-power  {on}             radio on/off (helper/blueutil on a Mac)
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
//   POST /api/app-control {action,name,path} bring a local app to
//                                           front / quit it (scan-validated)
//   GET  /api/app-screenshot?name&path      PNG of the real app window
//                                           for the live view inside
//                                           Mac-and-chOS (scan-validated)
//   POST /api/fetch-page {url,method,body}  Safari page proxy (server-side
//                                           fetch; browser fetch is CORS-blocked)
//   GET  /api/web-search?q=                 Safari address-bar search results
//   GET  /api/app-icon?path=<app>           real app icon PNG (QuickLook/.icns
//                                           on a Mac, shortcut icon on Windows)
//   GET  /api/messages-history              real iMessage history (chat.db)
//   GET  /api/mail-history                  real Mail history (AppleScript, owner only)
//   GET  /api/gmail-mail                    Brian's bundled Gmail copy (owner only)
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
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, "dist");
// Fixed port the .app launcher, START.command, and Spotify redirect
// URI all agree on; env override is a test/manual escape hatch only.
const PORT = Number(process.env.MAC_AND_CHOS_PORT) || 5181;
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
  ".webmanifest": "application/manifest+json; charset=utf-8",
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

// Mac-and-chOS is itself an openable app on the physical computer
// (Mac-and-chOS.app for the real Dock, a pinned shortcut on Windows),
// but it never mirrors itself back inside Mac-and-chOS — not in the
// internal Dock, Launchpad, Applications, or Spotlight. The scan
// drops it by name/path, which also keeps launch/reveal/icon
// validation from ever targeting it.
function isMacAndChOSApp(name, path) {
  const normalize = (value) =>
    String(value ?? "")
      .replace(/\.(app|lnk|exe)$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  if (normalize(name) === "macandchos") return true;
  if (path) {
    const segments = String(path).split(/[\\/]+/).filter(Boolean);
    if (segments.some((s) => normalize(s) === "macandchos")) return true;
  }
  return false;
}

async function scanApps() {
  // Mac: .app bundles at the top of the Applications folders (as
  // before). Windows: .lnk shortcuts anywhere under the Start Menu
  // Programs folders, skipping uninstallers. Both feed the same
  // Launchpad list; the desktop itself is identical either way.
  const apps = [];
  const seen = new Set();
  const add = (name, path, skipUninstallers = false) => {
    const clean = name.trim();
    if (!clean || isMacAndChOSApp(clean, path)) return;
    if (seen.has(clean.toLowerCase())) return;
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
        code: typeof err?.code === "number" ? err.code : err ? 1 : 0,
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
    : await run("/usr/bin/open", ["-g", "-a", match.path]);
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

// ---- Local apps open ON Mac-and-chOS: window controls + live view ----
// The desktop window launches the real app (background on a Mac, so
// Mac-and-chOS stays in front), streams a screenshot of its actual
// window into the Mac-and-chOS window, and controls it (bring to
// front / quit). Every target is validated against the scanned app
// list first — Mac-and-chOS itself is never in that list.

async function findScannedApp(name, path) {
  const apps = await scanApps();
  return apps.find(
    (a) => a.name.toLowerCase() === name.toLowerCase() && (!path || a.path === path),
  );
}

const WIN_RESOLVE_PROC = `
$shell = New-Object -ComObject WScript.Shell
$target = $env:MAC_AND_CHOS_APP_PATH
try { $link = $shell.CreateShortcut($env:MAC_AND_CHOS_APP_PATH); if ($link.TargetPath) { $target = $link.TargetPath } } catch {}
$procName = [IO.Path]::GetFileNameWithoutExtension($target)
$procs = @(Get-Process -Name $procName -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
if ($procs.Count -eq 0) { $procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like ('*' + $env:MAC_AND_CHOS_APP_NAME + '*') }) }
`;

async function handleAppControl(req, res) {
  if (!IS_MAC && !IS_WIN && !process.env.MAC_AND_CHOS_APPS_DIRS) {
    return json(res, 501, { ok: false, error: "Controlling real apps only works in the standalone app on a Mac or Windows PC." });
  }
  const body = await readBody(req).catch(() => null);
  const action = body?.action === "quit" ? "quit" : body?.action === "focus" ? "focus" : "";
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const path = typeof body?.path === "string" ? body.path.trim() : "";
  if (!action) return json(res, 400, { ok: false, error: "Action must be focus or quit." });
  const match = await findScannedApp(name, path);
  if (!match) {
    return json(res, 404, { ok: false, error: `"${name}" was not found on this computer.` });
  }
  if (!IS_MAC && !IS_WIN) {
    return json(res, 200, { ok: true, action, app: match.name, testMode: true });
  }
  let result;
  if (IS_MAC) {
    const script =
      action === "focus"
        ? `tell application ${asString(match.name)} to activate`
        : `tell application ${asString(match.name)} to quit`;
    result = await run("/usr/bin/osascript", ["-e", script], 20000);
  } else {
    const script =
      WIN_RESOLVE_PROC +
      (action === "focus"
        ? `
if ($procs.Count -eq 0) { [Console]::Error.WriteLine("$env:MAC_AND_CHOS_APP_NAME is not running yet."); exit 2 }
Add-Type -Namespace MacAndChOS -Name Win32 -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);'
foreach ($p in $procs) { [MacAndChOS.Win32]::ShowWindow($p.MainWindowHandle, 9) | Out-Null; [MacAndChOS.Win32]::SetForegroundWindow($p.MainWindowHandle) | Out-Null }
`
        : `
if ($procs.Count -eq 0) { [Console]::Error.WriteLine("$env:MAC_AND_CHOS_APP_NAME is not running."); exit 2 }
foreach ($p in $procs) { $p.CloseMainWindow() | Out-Null }
`);
    result = await powershell(script, 30000, {
      MAC_AND_CHOS_APP_PATH: match.path,
      MAC_AND_CHOS_APP_NAME: match.name,
    });
  }
  if (!result.ok) {
    return json(res, 500, {
      ok: false,
      error:
        result.stderr.trim() ||
        (action === "focus"
          ? `Couldn't bring ${match.name} to front.`
          : `Couldn't quit ${match.name}.`),
    });
  }
  return json(res, 200, { ok: true, action, app: match.name });
}

// Mac live view: a tiny Swift helper (compiled once into the cache
// folder when swiftc is available) captures the app's actual window
// with CGWindowListCreateImage — including while Mac-and-chOS is in
// front of it. Without swiftc, fall back to a region capture, but
// only while the app is frontmost (otherwise the region would show
// whatever covers it, which would be a lie). Screen Recording
// permission (Privacy & Security) may be required either way.
const MAC_CAPTURE_SWIFT = `
import Cocoa
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
let appName = CommandLine.arguments[1]
let outPath = CommandLine.arguments[2]
guard let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { exit(3) }
var best: (id: CGWindowID, area: CGFloat)? = nil
for w in windows {
  guard let owner = w[kCGWindowOwnerName as String] as? String,
        owner == appName || owner.hasPrefix(appName),
        let layer = w[kCGWindowLayer as String] as? Int, layer == 0,
        let bounds = w[kCGWindowBounds as String] as? [String: Any],
        let width = bounds["Width"] as? CGFloat, let height = bounds["Height"] as? CGFloat,
        width > 200, height > 140,
        let number = w[kCGWindowNumber as String] as? CGWindowID
  else { continue }
  let area = width * height
  if best == nil || area > best!.area { best = (number, area) }
}
guard let target = best else { exit(2) }
guard let image = CGWindowListCreateImage(.null, .optionIncludingWindow, target.id, [.boundsIgnoreFraming, .bestResolution]) else { exit(3) }
let url = URL(fileURLWithPath: outPath) as CFURL
guard let dest = CGImageDestinationCreateWithURL(url, UTType.png.identifier as CFString, 1, nil) else { exit(3) }
CGImageDestinationAddImage(dest, image, nil)
exit(CGImageDestinationFinalize(dest) ? 0 : 3)
`;

let macCaptureHelperPromise = null;
function macCaptureHelper() {
  if (macCaptureHelperPromise) return macCaptureHelperPromise;
  macCaptureHelperPromise = (async () => {
    const cacheDir = join(homedir(), "Library", "Caches", "Mac-and-chOS");
    const srcPath = join(cacheDir, "window-capture.swift");
    const binPath = join(cacheDir, "window-capture");
    const hash = createHash("sha256").update(MAC_CAPTURE_SWIFT).digest("hex").slice(0, 16);
    const stampPath = join(cacheDir, `window-capture.${hash}.stamp`);
    if (existsSync(binPath) && existsSync(stampPath)) return binPath;
    const found = await run("/usr/bin/xcrun", ["--find", "swiftc"], 20000);
    const swiftc = found.ok ? found.stdout.trim() : "";
    if (!swiftc) return "";
    await mkdir(cacheDir, { recursive: true }).catch(() => {});
    await writeFile(srcPath, MAC_CAPTURE_SWIFT, "utf8").catch(() => {});
    const built = await run(swiftc, ["-O", srcPath, "-o", binPath], 180000);
    if (!built.ok) return "";
    await writeFile(stampPath, hash, "utf8").catch(() => {});
    return binPath;
  })();
  return macCaptureHelperPromise;
}

async function macAppScreenshot(match, outPath) {
  const helper = await macCaptureHelper();
  if (helper) {
    const r = await run(helper, [match.name, outPath], 30000);
    if (r.ok && existsSync(outPath)) return { ok: true };
    if (r.code === 2) {
      // Helper exit 2 = no window; distinguish by re-checking running.
      return {
        ok: false,
        error: `${match.name} doesn't have a window open yet — Bring to front or Relaunch, then the live view connects. If it is open, macOS may need Screen Recording permission for the app running Mac-and-chOS (System Settings > Privacy & Security > Screen Recording).`,
      };
    }
    return { ok: false, error: `Live view of ${match.name} couldn't capture its window. macOS may need Screen Recording permission for the app running Mac-and-chOS (System Settings > Privacy & Security > Screen Recording).` };
  }
  // No swiftc: region capture only while the app is frontmost.
  const front = await run(
    "/usr/bin/osascript",
    ["-e", 'tell application "System Events" to get name of first application process whose frontmost is true'],
    15000,
  );
  if (!front.ok || front.stdout.trim().toLowerCase() !== match.name.toLowerCase()) {
    return {
      ok: false,
      error: `Live view behind the desktop needs Apple's command line tools on this Mac (for window capture). ${match.name} is running — Bring to front shows it, or use the Web version tab.`,
    };
  }
  const bounds = await run(
    "/usr/bin/osascript",
    [
      "-e",
      `tell application "System Events" to tell process ${asString(match.name)} to get {position, size} of front window`,
    ],
    15000,
  );
  const nums = bounds.stdout.match(/-?\d+/g)?.map(Number) ?? [];
  if (!bounds.ok || nums.length < 4) {
    return { ok: false, error: `${match.name} doesn't have a window open yet — Bring to front or Relaunch.` };
  }
  const [x, y, w, h] = nums;
  const shot = await run(
    "/usr/sbin/screencapture",
    ["-x", "-t", "png", "-R", `${x},${y},${w},${h}`, outPath],
    30000,
  );
  if (shot.ok && existsSync(outPath)) return { ok: true };
  return {
    ok: false,
    error: `Live view of ${match.name} couldn't capture its window. macOS may need Screen Recording permission for the app running Mac-and-chOS (System Settings > Privacy & Security > Screen Recording).`,
  };
}

async function winAppScreenshot(match, outPath) {
  const script =
    WIN_RESOLVE_PROC +
    `
if ($procs.Count -eq 0) { [Console]::Error.WriteLine("$env:MAC_AND_CHOS_APP_NAME doesn't have a window open yet - Bring to front or Relaunch, then the live view connects."); exit 2 }
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace MacAndChOS -Name Capture -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
'@
$handle = $procs[0].MainWindowHandle
$rect = New-Object MacAndChOS.Capture+RECT
[MacAndChOS.Capture]::GetWindowRect($handle, [ref]$rect) | Out-Null
$width = [Math]::Max(1, $rect.Right - $rect.Left)
$height = [Math]::Max(1, $rect.Bottom - $rect.Top)
$bmp = New-Object System.Drawing.Bitmap($width, $height)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $gfx.GetHdc()
$ok = [MacAndChOS.Capture]::PrintWindow($handle, $hdc, 2)
$gfx.ReleaseHdc($hdc)
if (-not $ok) { $gfx.Dispose(); $bmp.Dispose(); [Console]::Error.WriteLine("Live view couldn't capture the $env:MAC_AND_CHOS_APP_NAME window."); exit 3 }
$bmp.Save($env:MAC_AND_CHOS_SHOT_PATH, [System.Drawing.Imaging.ImageFormat]::Png)
$gfx.Dispose(); $bmp.Dispose()
`;
  const r = await powershell(script, 30000, {
    MAC_AND_CHOS_APP_PATH: match.path,
    MAC_AND_CHOS_APP_NAME: match.name,
    MAC_AND_CHOS_SHOT_PATH: outPath,
  });
  if (r.ok && existsSync(outPath)) return { ok: true };
  return {
    ok: false,
    error:
      r.stderr.trim() ||
      `Live view of ${match.name} isn't available yet — Bring to front or Relaunch, then it connects.`,
  };
}

async function handleAppScreenshot(url, res) {
  const name = (url.searchParams.get("name") ?? "").trim();
  const path = (url.searchParams.get("path") ?? "").trim();
  if (!IS_MAC && !IS_WIN) {
    return json(res, 501, {
      available: false,
      error: process.env.MAC_AND_CHOS_APPS_DIRS
        ? "Live view needs the real app window on a Mac or Windows PC (test mode has no window to capture)."
        : "Live view only works in the standalone app on a Mac or Windows PC.",
    });
  }
  const match = await findScannedApp(name, path);
  if (!match) {
    return json(res, 404, { available: false, error: `"${name}" was not found on this computer.` });
  }
  const outPath = join(
    tmpdir(),
    `mac-and-chos-shot-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`,
  );
  try {
    const result = IS_MAC
      ? await macAppScreenshot(match, outPath)
      : await winAppScreenshot(match, outPath);
    if (!result.ok) return json(res, 503, { available: false, error: result.error });
    const data = await readFile(outPath);
    res.writeHead(200, {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
    });
    return res.end(data);
  } catch (err) {
    return json(res, 500, { available: false, error: String(err?.message ?? err) });
  } finally {
    await unlink(outPath).catch(() => {});
  }
}

async function handleRunningApps(res) {
  if (IS_MAC) {
    const r = await run(
      "/usr/bin/osascript",
      ["-e", 'tell application "System Events" to get name of every application process whose background only is false'],
      15000,
    );
    const names = r.ok
      ? r.stdout.split(",").map((n) => n.trim()).filter((n) => n && !isMacAndChOSApp(n))
      : [];
    return json(res, 200, { names });
  }
  if (IS_WIN) {
    const r = await powershell(
      "Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.ProcessName; $_.MainWindowTitle }",
      15000,
    );
    const names = r.ok
      ? r.stdout.split(/\r?\n/).map((n) => n.trim()).filter((n) => n && !isMacAndChOSApp(n))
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
  if (data?.__btState) return data.__btState;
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
// Mac Bluetooth control without Homebrew/blueutil: a tiny Swift
// IOBluetooth helper compiled once into the cache folder (same
// pattern as the window-capture helper). Brian's Mac has no
// Homebrew, so requiring blueutil meant Connect could never work.
// Order: Swift helper -> blueutil if installed -> honest error.
// macOS may ask for Bluetooth permission for Mac-and-chOS the first
// time (NSBluetoothAlwaysUsageDescription is in the app's
// Info.plist); the helper reports the device's real final state so
// the UI never shows a fake success.
const MAC_BT_SWIFT = `
import Foundation
import IOBluetooth

@_silgen_name("IOBluetoothPreferenceSetControllerPowerState")
func IOBluetoothPreferenceSetControllerPowerState(_ state: Int32)
@_silgen_name("IOBluetoothPreferenceGetControllerPowerState")
func IOBluetoothPreferenceGetControllerPowerState() -> Int32

func waitFor(_ seconds: Double, _ condition: () -> Bool) -> Bool {
  let deadline = Date().addingTimeInterval(seconds)
  while Date() < deadline {
    if condition() { return true }
    RunLoop.current.run(until: Date().addingTimeInterval(0.2))
  }
  return condition()
}

let args = CommandLine.arguments
guard args.count >= 2 else { print("usage"); exit(2) }
let action = args[1]

if action == "power" {
  guard args.count >= 3 else { print("usage"); exit(2) }
  let on = args[2] == "1"
  IOBluetoothPreferenceSetControllerPowerState(on ? 1 : 0)
  let ok = waitFor(5) { (IOBluetoothPreferenceGetControllerPowerState() != 0) == on }
  print(ok ? (on ? "powered-on" : "powered-off") : "power-failed")
  exit(ok ? 0 : 3)
}

if action == "scan" {
  final class InquiryDelegate: NSObject, IOBluetoothDeviceInquiryDelegate {
    var found: [String: IOBluetoothDevice] = [:]
    func deviceInquiryDeviceFound(_ sender: IOBluetoothDeviceInquiry, device: IOBluetoothDevice) {
      if let addr = device.addressString { found[addr] = device }
    }
  }
  let delegate = InquiryDelegate()
  guard let inquiry = IOBluetoothDeviceInquiry(delegate: delegate) else {
    print("scan-unavailable"); exit(3)
  }
  inquiry.updateNewDeviceNames = true
  let started = inquiry.start()
  if started != kIOReturnSuccess {
    print("scan-failed:\\(started)"); exit(3)
  }
  _ = waitFor(9) { false }
  inquiry.stop()
  for device in delegate.found.values {
    let name = (device.name ?? "").replacingOccurrences(of: "\\t", with: " ")
    print("\\(device.addressString ?? "")\\t\\(name)\\t\\(device.isPaired() ? 1 : 0)\\t\\(device.isConnected() ? 1 : 0)")
  }
  exit(0)
}

guard args.count >= 3, let device = IOBluetoothDevice(addressString: args[2]) else {
  print("bad-address"); exit(2)
}

switch action {
case "connect":
  if device.isConnected() { print("connected"); exit(0) }
  let result = device.openConnection()
  let ok = waitFor(12) { device.isConnected() }
  print(ok ? "connected" : "connect-failed:\\(result)")
  exit(ok ? 0 : 3)
case "disconnect":
  if !device.isConnected() { print("disconnected"); exit(0) }
  let result = device.closeConnection()
  let ok = waitFor(8) { !device.isConnected() }
  print(ok ? "disconnected" : "disconnect-failed:\\(result)")
  exit(ok ? 0 : 3)
case "pair":
  if !device.isPaired() {
    guard let pair = IOBluetoothDevicePair(device: device) else {
      print("pair-unavailable"); exit(3)
    }
    let result = pair.start()
    let paired = waitFor(30) { device.isPaired() }
    if !paired { print("pair-failed:\\(result)"); exit(3) }
  }
  if !device.isConnected() { _ = device.openConnection() }
  let ok = waitFor(12) { device.isConnected() }
  print(ok ? "connected" : "paired")
  exit(0)
case "state":
  print(device.isConnected() ? "connected" : "disconnected")
  exit(0)
default:
  print("usage"); exit(2)
}
`;

let macBtHelperPromise = null;
function macBtHelper() {
  if (macBtHelperPromise) return macBtHelperPromise;
  macBtHelperPromise = (async () => {
    const cacheDir = join(homedir(), "Library", "Caches", "Mac-and-chOS");
    const srcPath = join(cacheDir, "bt-helper.swift");
    const binPath = join(cacheDir, "bt-helper");
    const hash = createHash("sha256").update(MAC_BT_SWIFT).digest("hex").slice(0, 16);
    const stampPath = join(cacheDir, `bt-helper.${hash}.stamp`);
    if (existsSync(binPath) && existsSync(stampPath)) return binPath;
    const found = await run("/usr/bin/xcrun", ["--find", "swiftc"], 20000);
    const swiftc = found.ok ? found.stdout.trim() : "";
    if (!swiftc) return "";
    await mkdir(cacheDir, { recursive: true }).catch(() => {});
    await writeFile(srcPath, MAC_BT_SWIFT, "utf8").catch(() => {});
    const built = await run(swiftc, ["-O", srcPath, "-o", binPath], 180000);
    if (!built.ok) return "";
    await writeFile(stampPath, hash, "utf8").catch(() => {});
    return binPath;
  })();
  return macBtHelperPromise;
}

const BT_HELPER_MISSING =
  "Connecting Bluetooth devices needs Apple's command-line tools on this Mac (free, one-time): open Terminal, run xcode-select --install, then try Connect again. Until then, connect from your Mac's Bluetooth menu — devices you connect there show here.";

let btCache = { at: 0, state: null };
async function bluetoothStateCached() {
  if (process.env.MAC_AND_CHOS_BT_FIXTURE) return bluetoothState();
  if (btCache.state && Date.now() - btCache.at < 5000) return btCache.state;
  const state = await bluetoothState();
  btCache = { at: Date.now(), state };
  return state;
}
async function handleBluetoothDevice(req, res) {
  const body = await readBody(req).catch(() => null);
  const action = ["connect", "disconnect", "forget", "pair"].includes(body?.action) ? body.action : "";
  const address = typeof body?.address === "string" ? body.address.trim() : "";
  if (!action || !BT_ADDRESS.test(address)) return json(res, 400, { ok: false, error: "A valid action and Bluetooth address are required." });
  if (!IS_MAC) {
    if (process.env.MAC_AND_CHOS_BT_FIXTURE) return json(res, 200, { ok: true, testMode: true, action, address, connected: action === "connect" || action === "pair" });
    if (IS_WIN) return json(res, 501, { ok: false, error: `Windows doesn't let apps ${action} Bluetooth devices directly — use Settings > Bluetooth & devices. Your paired devices are still listed here.` });
    return json(res, 501, { ok: false, error: "Bluetooth control only works on a Mac." });
  }
  btCache = { at: 0, state: null };
  const addr = address.replace(/-/g, ":");
  if (action !== "forget") {
    const helper = await macBtHelper();
    if (helper) {
      const r = await run(helper, [action, addr], action === "pair" ? 60000 : 30000);
      const out = r.stdout.trim();
      if (r.ok && (out === "connected" || out === "disconnected" || out === "paired")) {
        return json(res, 200, { ok: true, action, address: addr, connected: out === "connected" });
      }
      return json(res, 500, {
        ok: false,
        error:
          action === "connect"
            ? "Couldn't connect — the device may be off, out of range, or connected to something else. If macOS asked for Bluetooth permission for Mac-and-chOS, allow it in System Settings > Privacy & Security > Bluetooth, then retry."
            : action === "pair"
              ? "Couldn't pair — put the device in pairing mode, keep it close, and retry. If macOS asked for Bluetooth permission for Mac-and-chOS, allow it in System Settings > Privacy & Security > Bluetooth."
              : "Couldn't disconnect that device — try your Mac's Bluetooth menu.",
        detail: out || r.stderr.trim(),
      });
    }
  }
  const tool = blueutilPath();
  if (!tool) {
    if (action === "forget") {
      return json(res, 501, { ok: false, error: "Forgetting a device needs your Mac's Bluetooth settings (System Settings > Bluetooth > Forget This Device) — macOS doesn't let Mac-and-chOS unpair it directly." });
    }
    return json(res, 501, { ok: false, error: BT_HELPER_MISSING });
  }
  const flag = action === "connect" || action === "pair" ? "--connect" : action === "disconnect" ? "--disconnect" : "--unpair";
  const r = await run(tool, [flag, addr.replace(/:/g, "-")], 30000);
  if (!r.ok) return json(res, 500, { ok: false, error: r.stderr.trim() || `Couldn't ${action} that device.` });
  return json(res, 200, { ok: true, action, address: addr, connected: action === "connect" || action === "pair" });
}
async function handleBluetoothScan(req, res) {
  if (!IS_MAC) {
    const fixture = await fixtureJson("MAC_AND_CHOS_BT_SCAN_FIXTURE");
    if (fixture) return json(res, 200, fixture);
    if (process.env.MAC_AND_CHOS_BT_FIXTURE) return json(res, 200, { ok: true, testMode: true, devices: [] });
    return json(res, 501, { ok: false, error: "Scanning for Bluetooth devices only works on a Mac." });
  }
  const helper = await macBtHelper();
  if (!helper) return json(res, 501, { ok: false, error: BT_HELPER_MISSING });
  const r = await run(helper, ["scan"], 30000);
  if (!r.ok) {
    return json(res, 500, {
      ok: false,
      error: "Couldn't scan for Bluetooth devices. If macOS asked for Bluetooth permission for Mac-and-chOS, allow it in System Settings > Privacy & Security > Bluetooth, then retry.",
      detail: r.stdout.trim() || r.stderr.trim(),
    });
  }
  const devices = r.stdout
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((parts) => parts.length >= 2 && BT_ADDRESS.test(parts[0]))
    .map(([address, name, paired, connected]) => ({
      address,
      name: (name ?? "").trim() || address,
      paired: paired === "1",
      connected: connected === "1",
    }));
  return json(res, 200, { ok: true, devices });
}
async function handleBluetoothPower(req, res) {
  const body = await readBody(req).catch(() => null);
  if (typeof body?.on !== "boolean") return json(res, 400, { ok: false, error: "on (boolean) is required." });
  if (!IS_MAC) {
    if (process.env.MAC_AND_CHOS_BT_FIXTURE) return json(res, 200, { ok: true, testMode: true, powered: body.on });
    if (IS_WIN) return json(res, 501, { ok: false, error: "Windows doesn't let apps switch Bluetooth power — use Settings > Bluetooth & devices." });
    return json(res, 501, { ok: false, error: "Bluetooth power only works on a Mac." });
  }
  btCache = { at: 0, state: null };
  const helper = await macBtHelper();
  if (helper) {
    const r = await run(helper, ["power", body.on ? "1" : "0"], 20000);
    if (r.ok) return json(res, 200, { ok: true, powered: body.on });
    return json(res, 500, { ok: false, error: "Couldn't change Bluetooth power on this Mac — try your Mac's Bluetooth menu.", detail: r.stdout.trim() || r.stderr.trim() });
  }
  const tool = blueutilPath();
  if (!tool) return json(res, 501, { ok: false, error: BT_HELPER_MISSING });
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
const isRedactedSsid = (v) => /^<?redacted>?$/i.test(String(v ?? "").trim());
let wifiCache = { at: 0, state: null };
async function wifiState() {
  // Fixtures: SPAirPortDataType-shaped JSON (parsed below), or
  // { "__wifiState": {...} } for exact contract states (scan error,
  // redacted SSIDs, empty) in off-Mac tests.
  const fixture = await fixtureJson("MAC_AND_CHOS_WIFI_FIXTURE");
  if (fixture?.__wifiState) return fixture.__wifiState;
  if (!fixture && wifiCache.state && Date.now() - wifiCache.at < 8000) {
    return wifiCache.state;
  }
  const state = await wifiStateUncached(fixture);
  if (!fixture) wifiCache = { at: Date.now(), state };
  return state;
}
async function wifiStateUncached(fixture) {
  let data = fixture;
  let known = new Set();
  let macCurrent = "";
  let macPowered = null;
  let scanError = "";
  if (!data) {
    if (IS_WIN) return windowsWifiState();
    if (!IS_MAC) return { available: false, powered: null, current: "", networks: [], error: "Wi-Fi bridge only works in the standalone app on a Mac or Windows PC." };
    // system_profiler is the scan (other networks + signal/security);
    // networksetup is the reliable current-network/power source and
    // the fallback when the profiler scan fails or times out.
    const iface = await wifiInterface();
    const [profiler, power, current, pref] = await Promise.all([
      run("/usr/sbin/system_profiler", ["SPAirPortDataType", "-json"], 30000),
      run("/usr/sbin/networksetup", ["-getairportpower", iface], 15000),
      run("/usr/sbin/networksetup", ["-getairportnetwork", iface], 15000),
      run("/usr/sbin/networksetup", ["-listpreferredwirelessnetworks", iface], 15000),
    ]);
    const powerMatch = power.stdout.match(/:\s*(On|Off)/i);
    if (powerMatch) macPowered = /on/i.test(powerMatch[1]);
    const currentMatch = current.stdout.match(/Current Wi-Fi Network:\s*(.+)/i);
    if (currentMatch && !isRedactedSsid(currentMatch[1])) {
      macCurrent = currentMatch[1].trim();
    }
    known = new Set(pref.stdout.split("\n").slice(1).map((x) => x.trim()).filter(Boolean));
    if (profiler.ok) {
      try { data = JSON.parse(profiler.stdout); } catch { scanError = "Couldn't parse this Mac's Wi-Fi scan."; }
    } else {
      scanError = "Couldn't scan for Wi-Fi networks on this Mac (system_profiler failed).";
    }
    if (!data) {
      // Honest partial state: real power/current if we have them,
      // no invented network list.
      const networks = macCurrent
        ? [{ ssid: macCurrent, rssi: null, secured: true, known: true }]
        : [];
      return {
        available: macPowered !== null || Boolean(macCurrent),
        powered: macPowered,
        current: macCurrent,
        networks,
        error: scanError,
        ssidsRedacted: isRedactedSsid(currentMatch?.[1]) || undefined,
      };
    }
  }
  const root = Array.isArray(data?.SPAirPortDataType) ? data.SPAirPortDataType[0] ?? {} : {};
  const ifaceInfo = Array.isArray(root.spairport_airport_interfaces) ? root.spairport_airport_interfaces[0] ?? {} : {};
  const status = String(ifaceInfo.spairport_status_information ?? ifaceInfo.spairport_airport_status ?? "");
  const powered = macPowered ?? (status ? !/off/i.test(status) : null);
  const currentInfo = ifaceInfo.spairport_current_network_information ?? null;
  let ssidsRedacted = false;
  let current = currentInfo?._name ? String(currentInfo._name) : "";
  if (isRedactedSsid(current)) { ssidsRedacted = true; current = ""; }
  if (!current) current = macCurrent;
  const networks = [];
  const seen = new Set();
  const addNet = (n) => {
    const ssid = String(n?._name ?? n?.ssid ?? "");
    if (isRedactedSsid(ssid)) { ssidsRedacted = true; return; }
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
  if (current && !seen.has(current)) {
    networks.unshift({ ssid: current, rssi: null, secured: true, known: true });
  }
  // Powered on, associated (or networks exist in the scan) but every
  // name withheld: that is macOS SSID redaction, not an empty room.
  const otherCount = (ifaceInfo.spairport_airport_other_local_wireless_networks ?? []).length;
  if (!ssidsRedacted && powered && networks.length === 0 && otherCount > 0) {
    ssidsRedacted = true;
  }
  return {
    available: true,
    powered,
    current,
    networks,
    ...(scanError ? { error: scanError } : {}),
    ...(ssidsRedacted
      ? {
          ssidsRedacted: true,
          error:
            "macOS withheld Wi-Fi network names. Newer macOS redacts SSIDs for programs without Location Services permission.",
        }
      : {}),
  };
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
  wifiCache = { at: 0, state: null };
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
  wifiCache = { at: 0, state: null };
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

async function handleGmailMail(req, res) {
  if (sessionEmail(req) !== OWNER_EMAIL)
    return json(res, 200, { connected: false, email: "", syncedAt: "", messages: [], error: "Brian's account only." });
  try {
    const data = JSON.parse(await readFile(join(ROOT, "personal", "gmail-mail.json"), "utf8"));
    const messages = Array.isArray(data?.messages) ? data.messages : [];
    return json(res, 200, {
      connected: Boolean(data?.connected && messages.length),
      email: data?.email ?? "", syncedAt: data?.syncedAt ?? "", messages,
      error: messages.length ? "" : "The bundled Gmail copy is empty — a fresh ZIP from Muse includes your inbox.",
    });
  } catch {
    return json(res, 200, { connected: false, email: "", syncedAt: "", messages: [],
      error: "No Gmail copy bundled in this standalone copy — a fresh ZIP from Muse includes your Gmail inbox. Mail on this Mac still shows below." });
  }
}
function ownerGate(req, res, kind) {
  if (sessionEmail(req) === OWNER_EMAIL) return true;
  json(res, 200, { available: false, threads: [], messages: [],
    error: `Brian's ${kind} only shows on the Brianleviinalaska account — sign in as Brianleviinalaska to see received ${kind === "mail" ? "mail" : "messages"}.` });
  return false;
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
// Modern macOS stores most message text in message.attributedBody (a
// typedstream) with message.text NULL — filtering on text alone drops
// nearly every received iMessage. Extract the NSString payload.
function attributedBodyText(hex) {
  if (!hex) return "";
  try {
    const buf = Buffer.from(hex, "hex");
    // Scan every NSString marker, not just the first: sent messages
    // with mentions/links/attachments can carry attribute strings
    // before the message text, and taking only the first marker
    // dropped those sent bubbles while received ones showed.
    let best = "";
    let from = 0;
    for (;;) {
      const marker = buf.indexOf("NSString", from);
      if (marker < 0) break;
      from = marker + 8;
      // After the class name: typedstream framing, then '+' (0x2b),
      // then a length (1 byte, or 0x81 + uint16 LE, or 0x82 +
      // uint32 LE), then the UTF-8 text.
      for (let i = marker + 8; i < Math.min(buf.length, marker + 40); i++) {
        if (buf[i] !== 0x2b) continue;
        let len = buf[i + 1]; let off = i + 2;
        if (len === 0x81) { len = buf.readUInt16LE(off); off += 2; }
        else if (len === 0x82) { len = buf.readUInt32LE(off); off += 4; }
        if (!(len > 0 && off + len <= buf.length)) continue;
        const text = buf.subarray(off, off + len).toString("utf8")
          .replace(/\uFFFC/g, "").trim();
        // Attribute keys (__kIM…) and class names are not the
        // message; the real text is the longest plausible payload.
        if (!text || text.startsWith("__kIM") || text === "NSString") continue;
        if (text.length > best.length) best = text;
        break;
      }
    }
    return best;
  } catch { return ""; }
}
// One person, one conversation: chat.db keeps a separate chat row
// per service/handle form (iMessage vs SMS, phone vs email), so
// received messages can sit in one row and Brian's sent messages in
// another — grouping by chat ROWID alone showed only the received
// half. Merge by normalized participant set instead.
function participantKey(raw) {
  const value = String(raw ?? "").trim().toLowerCase();
  if (value.includes("@")) return `mail:${value}`;
  const digits = value.replace(/\D/g, "");
  if (digits.length >= 7) return `tel:${digits.slice(-10)}`;
  return `name:${value}`;
}
async function handleMessagesHistory(req, res) {
  const fixture = await fixtureJson("MAC_AND_CHOS_MESSAGES_FIXTURE");
  if (fixture) return json(res, 200, fixture);
  if (!ownerGate(req, res, "messages")) return;
  if (!IS_MAC) return json(res, 200, { available: false, threads: [], error: IS_WIN ? "Real iMessage history needs the Messages app on a Mac — there is no Messages app on Windows, so Messages stays local here." : "Real iMessage history only works in the standalone app on your Mac." });
  const src = join(homedir(), "Library", "Messages", "chat.db");
  // Query a copy (db + WAL) so recent received messages still in the
  // write-ahead log are visible and Messages' lock never blocks us.
  const dir = await mkdtemp(join(tmpdir(), "mac-and-chos-chat-")).catch(() => "");
  let db = src;
  if (dir) {
    try {
      await copyFile(src, join(dir, "chat.db"));
      for (const ext of ["-wal", "-shm"])
        await copyFile(src + ext, join(dir, "chat.db" + ext)).catch(() => {});
      db = join(dir, "chat.db");
    } catch { db = src; }
  }
  const sql = [
    "SELECT c.ROWID AS chatId, COALESCE(c.display_name,'') AS displayName,",
    " COALESCE(c.chat_identifier,'') AS chatIdentifier,",
    " COALESCE((SELECT GROUP_CONCAT(h2.id, ', ') FROM chat_handle_join chj",
    "   JOIN handle h2 ON h2.ROWID = chj.handle_id WHERE chj.chat_id = c.ROWID),'') AS handles,",
    " COALESCE(h.id,'') AS sender, m.ROWID AS msgId, COALESCE(m.text,'') AS text,",
    " COALESCE(hex(m.attributedBody),'') AS abHex, m.date AS dateRaw, m.is_from_me AS fromMe",
    "FROM message m",
    "JOIN chat_message_join cmj ON cmj.message_id = m.ROWID",
    "JOIN chat c ON c.ROWID = cmj.chat_id",
    "LEFT JOIN handle h ON h.ROWID = m.handle_id",
    "WHERE (m.text IS NOT NULL AND m.text <> '') OR m.attributedBody IS NOT NULL",
    "ORDER BY m.date DESC LIMIT 3000;",
  ].join(" ");
  const r = await run("/usr/bin/sqlite3", ["-readonly", "-json", db, sql], 30000);
  if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  if (!r.ok) {
    const detail = (r.stderr || "").trim().split("\n")[0]?.slice(0, 200) ?? "";
    return json(res, 200, {
      available: false, threads: [],
      error: `Couldn't read Messages history${detail ? ` (${detail})` : ""}. macOS may need Full Disk Access for the app that launched Mac-and-chOS (System Settings > Privacy & Security > Full Disk Access — add Terminal, Bun, or Mac-and-chOS), then tap Refresh conversations.`,
    });
  }
  let rows = [];
  try { rows = JSON.parse(r.stdout || "[]"); } catch { rows = []; }
  const byParticipant = new Map();
  const seenMsg = new Set();
  for (const row of rows) {
    const text = ((row.text || "").replace(/\uFFFC/g, "").trim()) ||
      attributedBodyText(row.abHex).trim();
    if (!row.chatId || !text) continue;
    // The same message can join more than one chat row; keep one.
    if (seenMsg.has(row.msgId)) continue;
    seenMsg.add(row.msgId);
    let ts = Number(row.dateRaw) || 0;
    if (ts > 1e17) ts = ts / 1e6; else if (ts > 1e14) ts = ts / 1e3; else ts = ts * 1000;
    const date = new Date(ts + 978307200000).toISOString();
    // Sent rows have handle_id 0, so a sent-only chat row can have
    // no sender and no handle join; chat_identifier still names the
    // other party in a 1:1 chat, which is what merges it with the
    // received half instead of stranding it as its own thread.
    const ident = String(row.chatIdentifier || "");
    const handle = row.handles || row.sender ||
      (ident.includes("@") || ident.replace(/\D/g, "").length >= 7 ? ident : "");
    const key = handle
      ? handle.split(",").map((h) => participantKey(h)).sort().join("|")
      : `chat:${row.chatId}`;
    if (!byParticipant.has(key)) {
      byParticipant.set(key, {
        id: `chat:${row.chatId}`,
        name: row.displayName || handle || "Conversation",
        handle, messages: [],
      });
    }
    const thread = byParticipant.get(key);
    if (thread.name === thread.handle && row.displayName)
      thread.name = row.displayName;
    if (!thread.handle && handle) thread.handle = handle;
    thread.messages.push({
      id: String(row.msgId), text, date,
      // is_from_me is Brian's sent side; accept every truthy shape
      // sqlite -json might produce so sent never reads as received.
      fromMe: row.fromMe === 1 || row.fromMe === "1" || row.fromMe === true,
    });
  }
  const threads = [...byParticipant.values()]
    .map((t) => ({ ...t, messages: t.messages.sort((a, b) => a.date.localeCompare(b.date)).slice(-200) }))
    .sort((a, b) => (b.messages.at(-1)?.date ?? "").localeCompare(a.messages.at(-1)?.date ?? ""))
    .slice(0, 50);
  const counts = {
    received: threads.reduce((n, t) => n + t.messages.filter((m) => !m.fromMe).length, 0),
    sent: threads.reduce((n, t) => n + t.messages.filter((m) => m.fromMe).length, 0),
  };
  return json(res, 200, { available: true, threads, counts });
}
async function handleMailHistory(req, res) {
  const fixture = await fixtureJson("MAC_AND_CHOS_MAIL_FIXTURE");
  if (fixture) return json(res, 200, fixture);
  if (!ownerGate(req, res, "mail")) return;
  if (!IS_MAC) return json(res, 200, { available: false, messages: [], error: IS_WIN ? "Real Mail history comes from the Mail app on a Mac. On Windows this mailbox is local only." : "Real Mail history only works in the standalone app on your Mac." });
  // Mailbox discovery is where sent mail used to vanish: accounts do
  // not expose `inbox of acct` / `sent mailbox of acct` (those are
  // application-level unified mailboxes), so every per-account box
  // silently failed its try block and only the bundled Gmail copy
  // showed — received, with sent only as fresh as that copy. Now:
  // unified special mailboxes + every enumerated account mailbox
  // classified by name (bound by index, names re-resolve) + direct
  // special-folder names enumeration hides ([Gmail]/Sent Mail …).
  // Messages are read from both ends of each mailbox (special
  // folders list newest first, ordinary ones oldest first), dates
  // prefer date sent for sent/drafts, and JS dedupes the overlap.
  const script = `
on classifyBox(boxName)
  if boxName is "INBOX" or boxName is "Inbox" then return "inbox"
  if boxName is "Sent" or boxName is "Sent Messages" or boxName is "Sent Items" or boxName is "Sent Mail" or boxName is "[Gmail]/Sent Mail" or boxName ends with "/Sent" or boxName ends with ".Sent" then return "sent"
  if boxName is "Drafts" or boxName is "[Gmail]/Drafts" or boxName ends with "/Drafts" then return "drafts"
  if boxName is "Trash" or boxName is "[Gmail]/Trash" or boxName is "Deleted Items" or boxName is "Deleted Messages" or boxName ends with "/Trash" then return "trash"
  return ""
end classifyBox
set out to ""
set sep to character id 31
set rec to character id 30
tell application "Mail"
  set acctNames to ""
  set boxes to {}
  try
    set end of boxes to {"inbox", inbox, "All accounts"}
  end try
  try
    set end of boxes to {"sent", sent mailbox, "All accounts"}
  end try
  try
    set end of boxes to {"drafts", drafts mailbox, "All accounts"}
  end try
  try
    set end of boxes to {"trash", trash mailbox, "All accounts"}
  end try
  repeat with acct in accounts
    set acctName to ""
    try
      set acctName to name of acct
    end try
    set acctNames to acctNames & acctName & ", "
    try
      set mboxNames to name of every mailbox of acct
      repeat with i from 1 to count of mboxNames
        set cls to my classifyBox(item i of mboxNames)
        if cls is not "" then
          try
            set end of boxes to {cls, mailbox i of acct, acctName}
          end try
        end if
      end repeat
    end try
    repeat with pair in {{"inbox", "INBOX"}, {"sent", "[Gmail]/Sent Mail"}, {"sent", "Sent Messages"}, {"sent", "Sent Items"}, {"sent", "Sent"}, {"drafts", "[Gmail]/Drafts"}, {"drafts", "Drafts"}, {"trash", "[Gmail]/Trash"}, {"trash", "Trash"}, {"trash", "Deleted Items"}}
      try
        set end of boxes to {item 1 of pair, mailbox (item 2 of pair) of acct, acctName}
      end try
    end repeat
  end repeat
  repeat with pair in boxes
    set boxName to item 1 of pair
    set mbox to item 2 of pair
    set acctName to item 3 of pair
    set total to 0
    try
      set total to count of messages of mbox
    end try
    if total > 0 then
      set take to total
      if take > 50 then set take to 50
      set msgs to {}
      try
        set msgs to messages 1 thru take of mbox
      end try
      if total > take then
        try
          set msgs to msgs & (messages (total - take + 1) thru total of mbox)
        end try
      end if
      repeat with m in msgs
        set mid to ""
        set senderText to ""
        set subjectText to ""
        set dateText to ""
        set readText to "true"
        set toText to ""
        set bodyText to ""
        try
          set mid to id of m as text
        end try
        try
          set senderText to sender of m
        end try
        try
          set subjectText to subject of m
        end try
        set d to missing value
        if boxName is "sent" or boxName is "drafts" then
          try
            set d to date sent of m
          end try
          if d is missing value then
            try
              set d to date received of m
            end try
          end if
        else
          try
            set d to date received of m
          end try
          if d is missing value then
            try
              set d to date sent of m
            end try
          end if
        end if
        if d is not missing value then
          try
            set dateText to (year of d as text) & "-" & text -2 thru -1 of ("0" & ((month of d) as integer as text)) & "-" & text -2 thru -1 of ("0" & (day of d as text)) & "T" & text -2 thru -1 of ("0" & (hours of d as text)) & ":" & text -2 thru -1 of ("0" & (minutes of d as text)) & ":" & text -2 thru -1 of ("0" & (seconds of d as text))
          end try
        end if
        try
          set readText to read status of m as text
        end try
        try
          set toList to address of every to recipient of m
          set AppleScript's text item delimiters to ", "
          set toText to toList as text
          set AppleScript's text item delimiters to ""
        end try
        try
          set bodyText to content of m
          if (length of bodyText) > 4000 then set bodyText to text 1 thru 4000 of bodyText
        end try
        set out to out & boxName & sep & acctName & sep & mid & sep & senderText & sep & toText & sep & subjectText & sep & dateText & sep & readText & sep & bodyText & rec
      end repeat
    end if
  end repeat
  return acctNames & rec & out
end tell`;
  const r = await run("/usr/bin/osascript", ["-e", script], 120000);
  if (!r.ok) {
    const detail = (r.stderr || "").trim().split("\n")[0]?.slice(0, 200) ?? "";
    return json(res, 200, {
      available: false, messages: [],
      error: `Couldn't read Mail history${detail ? ` (${detail})` : ""}. Check Automation permission for the app that launched Mac-and-chOS (System Settings > Privacy & Security > Automation > Mail), make sure your Gmail account is added in Mail, then tap Refresh.`,
    });
  }
  const [account, ...records] = r.stdout.split("\x1e");
  const messages = [];
  const seenMail = new Set();
  for (const record of records) {
    const parts = record.replace(/^\n/, "").split("\x1f");
    if (parts.length < 9) continue;
    const [box, acctName, id, from, to, subject, date, read, ...bodyParts] = parts;
    if (!["inbox", "sent", "drafts", "trash"].includes(box)) continue;
    const body = bodyParts.join("\x1f").trim();
    const isoDate = Number.isNaN(Date.parse(date)) ? new Date().toISOString() : new Date(date).toISOString();
    // Unified + account mailboxes return the same message twice.
    const dedupeKey = `${box}|${from.toLowerCase()}|${to.toLowerCase()}|${subject.trim().toLowerCase()}|${isoDate.slice(0, 16)}`;
    if (seenMail.has(dedupeKey)) continue;
    seenMail.add(dedupeKey);
    messages.push({
      id: `mail:${acctName}:${box}:${id}`, box, account: acctName, from, to, cc: "",
      subject, body, snippet: body.slice(0, 140),
      date: isoDate,
      unread: read !== "true", starred: false, attachments: [],
    });
  }
  messages.sort((a, b) => b.date.localeCompare(a.date));
  const perBox = { inbox: 0, sent: 0, drafts: 0, trash: 0 };
  const capped = messages.filter((m) => (perBox[m.box] = (perBox[m.box] ?? 0) + 1) <= 80);
  const counts = {
    inbox: capped.filter((m) => m.box === "inbox").length,
    sent: capped.filter((m) => m.box === "sent").length,
    drafts: capped.filter((m) => m.box === "drafts").length,
    trash: capped.filter((m) => m.box === "trash").length,
    total: capped.length,
  };
  return json(res, 200, {
    available: true,
    account: (account ?? "").replace(/, $/, "").trim(),
    messages: capped,
    counts,
    error: capped.length === 0
      ? "Mail on this Mac returned no messages — check your Gmail account is added and signed in in the Mail app, then tap Refresh."
      : counts.sent === 0 && counts.inbox > 0
        ? "Mail on this Mac returned received mail but no sent mail — check the Sent mailbox is shown for your account in Mail (Settings > Accounts > Mailbox Behaviors), then tap Refresh."
        : "",
  });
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
    if (req.method === "GET" && path === "/api/gmail-mail") return await handleGmailMail(req, res);
    if (req.method === "GET" && path === "/api/app-icon") return await handleAppIcon(url, res);
    if (req.method === "GET" && path === "/api/messages-history") return await handleMessagesHistory(req, res);
    if (req.method === "GET" && path === "/api/mail-history") return await handleMailHistory(req, res);
    if (req.method === "GET" && path === "/api/messages-bridge") {
      return json(res, 200, { available: IS_MAC, app: "Messages" });
    }
    if (req.method === "GET" && path === "/api/mail-bridge") {
      return json(res, 200, { available: IS_MAC, app: "Mail" });
    }
    if (req.method === "POST" && path === "/launch-app") return await handleLaunch(req, res);
    if (req.method === "POST" && path === "/api/app-control") return await handleAppControl(req, res);
    if (req.method === "GET" && path === "/api/app-screenshot") return await handleAppScreenshot(url, res);
    if (req.method === "POST" && path === "/api/reveal-app") return await handleRevealApp(req, res);
    if (req.method === "GET" && path === "/api/running-apps") return await handleRunningApps(res);
    if (req.method === "POST" && path === "/api/fetch-page") return await handleFetchPage(req, res);
    if (req.method === "GET" && path === "/api/web-search") return await handleWebSearch(url, res);
    if (req.method === "POST" && path === "/send-imessage") return await handleSendIMessage(req, res);
    if (req.method === "POST" && path === "/send-mail") return await handleSendMail(req, res);
    if (req.method === "GET" && path === "/api/bluetooth-devices") return json(res, 200, await bluetoothStateCached());
    if (req.method === "POST" && path === "/bluetooth-device") return await handleBluetoothDevice(req, res);
    if (req.method === "POST" && path === "/bluetooth-power") return await handleBluetoothPower(req, res);
    if (req.method === "POST" && path === "/bluetooth-scan") return await handleBluetoothScan(req, res);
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

// Bun's node:http masks every listen failure as "Failed to start
// server. Is port 5181 in use?" — log the real code/errno so the
// .app log says whether the port was taken or the bind was denied.
server.on("error", (err) => {
  console.error(
    `Mac-and-chOS server failed to listen on 127.0.0.1:${PORT}: ` +
      `code=${err?.code ?? "?"} errno=${err?.errno ?? "?"} ` +
      `syscall=${err?.syscall ?? "?"} message=${err?.message ?? err}`,
  );
  process.exit(1);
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

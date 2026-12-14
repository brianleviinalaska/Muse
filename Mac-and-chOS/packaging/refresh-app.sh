#!/bin/bash
# Refresh Mac-and-chOS.app (and the Windows .ico) from the current
# standalone build. Run after rebuilding dist/ and before zipping:
#   bun run build && bash packaging/refresh-app.sh
# The .app is self-contained: server.mjs + dist/ (+ personal/ when
# present, Brian's ZIP only — never GitHub) live inside
# Contents/Resources/Mac-and-chOS/, so the app keeps working after
# being dragged to /Applications or the Dock.
set -eu
cd "$(dirname "$0")/.."

APP="Mac-and-chOS.app"
PAYLOAD="$APP/Contents/Resources/Mac-and-chOS"

# Launcher + Info.plist + native-window source are canonical in
# packaging/ so a refresh can never resurrect an old launcher (the
# pre-launchd launcher spawned the server as a child of the script
# app and failed to bind 127.0.0.1:5181 on Brian's Mac while
# Terminal worked). The window itself is compiled on Brian's Mac on
# first launch (swiftc), so no prebuilt binary ships; remove any
# stale compiled window so a refresh never pairs new source with
# an old binary.
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$PAYLOAD"
cp packaging/Mac-and-chOS-launcher.sh "$APP/Contents/MacOS/Mac-and-chOS"
cp packaging/Info.plist "$APP/Contents/Info.plist"
cp packaging/Mac-and-chOSWindow.swift "$APP/Contents/Resources/Mac-and-chOSWindow.swift"
rm -f "$APP/Contents/MacOS/Mac-and-chOSWindow"
chmod +x "$APP/Contents/MacOS/Mac-and-chOS"
rm -rf "$PAYLOAD/dist" "$PAYLOAD/personal"
cp server.mjs "$PAYLOAD/server.mjs"
cp -R dist "$PAYLOAD/dist"
for f in spotify-library.json gmail-mail.json; do
  if [ -f "personal/$f" ]; then
    mkdir -p "$PAYLOAD/personal"
    cp "personal/$f" "$PAYLOAD/personal/$f"
    echo "Included personal/$f in the app (Brian's ZIP only, never GitHub)."
  fi
done

# Regenerate AppIcon.icns + Mac-and-chOS.ico from the logo PNG.
python3 - <<'PY'
from PIL import Image
import io, struct, pathlib
root = pathlib.Path.cwd()
src = Image.open(root / "assets/mac-and-chos-logo.png").convert("RGBA")

def png(size):
    buf = io.BytesIO()
    src.resize((size, size), Image.LANCZOS).save(buf, format="PNG")
    return buf.getvalue()

entries = [(b"icp4", 16), (b"icp5", 32), (b"ic11", 32), (b"ic12", 64),
           (b"ic07", 128), (b"ic13", 256), (b"ic08", 256), (b"ic14", 512),
           (b"ic09", 512), (b"ic10", 1024)]
body = b""
for typ, size in entries:
    data = png(size)
    body += typ + struct.pack(">I", len(data) + 8) + data
(root / "Mac-and-chOS.app/Contents/Resources/AppIcon.icns").write_bytes(
    b"icns" + struct.pack(">I", len(body) + 8) + body)

sizes = [16, 24, 32, 48, 64, 128, 256]
imgs = [png(s) for s in sizes]
header = struct.pack("<HHH", 0, 1, len(sizes))
offset = 6 + 16 * len(sizes)
dirs = b""
data = b""
for s, im in zip(sizes, imgs):
    dirs += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(im), offset)
    offset += len(im)
    data += im
(root / "Mac-and-chOS.ico").write_bytes(header + dirs + data)
print("Regenerated AppIcon.icns and Mac-and-chOS.ico from assets/mac-and-chos-logo.png")
PY

chmod +x "$APP/Contents/MacOS/Mac-and-chOS"
echo "Mac-and-chOS.app refreshed: $(du -sh "$APP" | cut -f1)"

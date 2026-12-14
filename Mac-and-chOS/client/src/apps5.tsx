// FaceTime, Photo Booth, Preview, QuickTime Player, Voice Memos,
// Freeform, Chess, Activity Monitor, Disk Utility, Time Machine, Find My.

import {
useCallback,
useEffect,
useMemo,
useRef,
useState,
type ReactNode,
} from "react";
import {
Camera,
Circle,
ExternalLink,
FileUp,
HardDrive,
History,
LoaderCircle,
Mic,
MicOff,
Monitor,
Phone,
Play,
Plus,
RotateCw,
Square,
Trash2,
Video,
VideoOff,
Volume2,
ZoomIn,
ZoomOut,
} from "lucide-react";
import { PdfViewer } from "./shims";
import { MapViewer } from "./shims";
// Fairbanks map art: the per-app ZIP includes the real image. This
// GitHub copy is text-only, so it uses a muted stand-in.
const fairbanksMap =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="700"><rect width="900" height="700" fill="#dfe8d8"/><path d="M0 480 Q300 400 520 470 T900 430" fill="none" stroke="#7fa3b8" stroke-width="46"/><path d="M120 700 L420 120 L900 260" fill="none" stroke="#c9b18c" stroke-width="18"/><circle cx="450" cy="350" r="16" fill="#b5654a"/><text x="450" y="320" font-family="sans-serif" font-size="34" text-anchor="middle" fill="#334155">Fairbanks</text></svg>`,
  );
import { fileToBase64 } from "./shims";
import {
AppIcon,
FileGlyph,
childrenOf,
fileAt,
fmtSize,
nameOf,
type AppProps,
type VFile,
} from "./os";
import { ToolbarBtn } from "./apps1";
import {
Avatar,
EmptyState,
SearchBox,
SidebarLabel,
SidebarRow,
fmtWhen,
uid,
useStored,
} from "./apps3";
import { api } from "./api";

// ---------- media helpers ----------

async function uploadBlob(
  blob: Blob,
  name: string,
  folder: string,
  os: AppProps["os"],
): Promise<string> {
  const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
  const { dataBase64, mimeType } = await fileToBase64(file);
  const res = await api.uploadMedia({
    name,
    folder,
    dataBase64,
    mimeType,
    token: os.sessionToken,
  });
  // The desktop renders os.files from its state query, which does not
  // refetch on its own after a direct action call. Without this the
  // recording/photo is saved on the server but never shows up in the
  // app — it looks exactly like it didn't save.
  await os.refreshFiles();
  return res.path;
}

function useCamera(enabled: boolean, audio = false) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    navigator.mediaDevices
      ?.getUserMedia({ video: true, audio })
      .then((stream) => {
        if (!live) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        setReady(true);
        setError("");
      })
      .catch(() => {
        if (live)
          setError(
            "Camera isn't available here — permission was denied, or this browser can't share it inside the space.",
          );
      });
    return () => {
      live = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setReady(false);
    };
  }, [enabled, audio]);

  return { videoRef, streamRef, error, ready };
}

const extOf = (name: string) =>
  name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";

// ---------- FaceTime ----------

export function FaceTimeApp({ os }: AppProps) {
  const [store, setStore] = useStored<{
    recents: Array<{ id: string; name: string; date: string }>;
  }>(os, "app.facetime.v1", { recents: [] });
  const [cameraOn, setCameraOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const [calling, setCalling] = useState<string | null>(null);
  const [callSecs, setCallSecs] = useState(0);
  const [name, setName] = useState("");
  const { videoRef, streamRef, error, ready } = useCamera(cameraOn, true);

  useEffect(() => {
    streamRef.current
      ?.getAudioTracks()
      .forEach((t) => (t.enabled = !muted));
  }, [muted, streamRef, ready]);

  useEffect(() => {
    if (!calling) return;
    setCallSecs(0);
    const t = setInterval(() => setCallSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [calling]);

  const startCall = (who: string) => {
    if (!who.trim()) return;
    setCalling(who.trim());
    setStore((s) => ({
      recents: [
        { id: uid(), name: who.trim(), date: new Date().toISOString() },
        ...s.recents.filter((r) => r.name !== who.trim()),
      ].slice(0, 12),
    }));
    setName("");
  };

  const mmss = `${Math.floor(callSecs / 60)}:${String(callSecs % 60).padStart(2, "0")}`;

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[240px] shrink-0 flex-col border-r border-[var(--win-border)] px-3 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="px-1 pb-2 text-[17px] font-bold text-[#0a9d58]">FaceTime</p>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            startCall(name);
          }}
        >
          <input
            aria-label="Call name or email"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name or email"
            className="mac-searchfield h-[30px] min-w-0 flex-1 px-2.5 placeholder:text-[var(--win-dim)]"
          />
          <button
            type="submit"
            aria-label="Start FaceTime call"
            className="flex h-[30px] w-[34px] shrink-0 items-center justify-center rounded-[8px] bg-[#0a9d58] text-white hover:brightness-110"
          >
            <Video size={16} />
          </button>
        </form>
        <SidebarLabel>Recents</SidebarLabel>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {store.recents.length === 0 && (
            <p className="px-1 py-3 leading-relaxed text-[var(--win-dim)]">
              No recent calls. Start one above — your camera preview is live,
              and the call log is saved here.
            </p>
          )}
          {store.recents.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => startCall(r.name)}
              className="flex w-full items-center gap-2.5 rounded-[9px] px-2 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Avatar name={r.name} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.name}</span>
                <span className="block text-[11.5px] text-[var(--win-dim)]">
                  FaceTime Video · {fmtWhen(r.date)}
                </span>
              </span>
              <Video size={16} className="shrink-0 text-[#0a9d58]" />
            </button>
          ))}
        </div>
        {os.standalone ? (
          <a
            href={name.trim() ? `facetime://${encodeURIComponent(name.trim())}` : "facetime://"}
            className="mac-btn mt-2 flex items-center justify-center gap-1.5 px-3 py-[6px] font-medium"
          >
            Open FaceTime on this Mac <ExternalLink size={12} />
          </a>
        ) : (
          <a
            href="https://facetime.apple.com/"
            target="_blank"
            rel="noreferrer"
            className="mac-btn mt-2 flex items-center justify-center gap-1.5 px-3 py-[6px] font-medium"
          >
            Open real FaceTime on the web <ExternalLink size={12} />
          </a>
        )}
        <p className="px-1 pt-2 text-[11px] leading-relaxed text-[var(--win-dim)]">
          {os.standalone
            ? "Standalone mode: the button above launches the real FaceTime app on this Mac (to the name or email entered, if any). Calls started here show your live camera and keep a log."
            : "A browser desktop can't place real FaceTime calls, so calls here show your live camera and keep a log. The link above opens Apple's real FaceTime."}
        </p>
      </aside>

      <div className="relative min-w-0 flex-1 bg-black">
        {cameraOn && !error ? (
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Your camera preview"
            className="h-full w-full -scale-x-100 object-cover"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center text-white">
            <Avatar name={os.userName} size={96} />
            <p className="text-[17px] font-semibold">{os.userName}</p>
            <p className="max-w-sm text-[12.5px] leading-relaxed text-white/65">
              {error || "Camera is off."}
            </p>
          </div>
        )}
        {calling && (
          <div className="absolute left-1/2 top-5 flex -translate-x-1/2 flex-col items-center gap-1 rounded-[18px] bg-black/45 px-6 py-3 text-white backdrop-blur-xl">
            <Avatar name={calling} size={52} />
            <p className="font-semibold">{calling}</p>
            <p className="text-[12px] text-white/75">
              {callSecs < 3 ? "Connecting…" : `FaceTime · ${mmss}`}
            </p>
          </div>
        )}
        <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/45 px-4 py-2.5 backdrop-blur-xl">
          <button
            type="button"
            aria-label={muted ? "Unmute" : "Mute"}
            aria-pressed={muted}
            onClick={() => setMuted(!muted)}
            className={`flex h-11 w-11 items-center justify-center rounded-full text-white transition ${muted ? "bg-white text-black" : "bg-white/22 hover:bg-white/35"}`}
          >
            {muted ? <MicOff size={19} /> : <Mic size={19} />}
          </button>
          <button
            type="button"
            aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}
            aria-pressed={!cameraOn}
            onClick={() => setCameraOn(!cameraOn)}
            className={`flex h-11 w-11 items-center justify-center rounded-full text-white transition ${!cameraOn ? "bg-white text-black" : "bg-white/22 hover:bg-white/35"}`}
          >
            {cameraOn ? <Video size={19} /> : <VideoOff size={19} />}
          </button>
          {calling ? (
            <button
              type="button"
              aria-label="End call"
              onClick={() => setCalling(null)}
              className="flex h-11 w-14 items-center justify-center rounded-full bg-[#ff3b30] text-white transition hover:brightness-110"
            >
              <Phone size={19} className="rotate-[135deg]" />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Start a call"
              onClick={() => startCall(name || "FaceTime")}
              className="flex h-11 w-14 items-center justify-center rounded-full bg-[#0a9d58] text-white transition hover:brightness-110"
            >
              <Phone size={19} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Photo Booth ----------

const BOOTH_EFFECTS: Array<{ name: string; filter: string }> = [
  { name: "Normal", filter: "none" },
  { name: "Sepia", filter: "sepia(0.85) contrast(1.05)" },
  { name: "Black & White", filter: "grayscale(1) contrast(1.1)" },
  { name: "Vivid", filter: "saturate(1.9) contrast(1.12)" },
  { name: "Warm", filter: "sepia(0.35) saturate(1.5) hue-rotate(-12deg)" },
  { name: "Cool", filter: "saturate(1.2) hue-rotate(18deg) brightness(1.05)" },
  { name: "Fade", filter: "contrast(0.82) brightness(1.14) saturate(0.72)" },
  { name: "Invert", filter: "invert(1) hue-rotate(180deg)" },
];

export function PhotoBoothApp({ os }: AppProps) {
  const [effect, setEffect] = useState(0);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const { videoRef, error, ready } = useCamera(!fallbackUrl);
  const photos = childrenOf(os.files, `${os.home}/Pictures`).filter(
    (f) => f.kind === "image",
  );

  const capture = async () => {
    const canvas = document.createElement("canvas");
    const filter = BOOTH_EFFECTS[effect]?.filter ?? "none";
    if (fallbackUrl) {
      const img = new Image();
      img.src = fallbackUrl;
      await img.decode().catch(() => {});
      canvas.width = img.naturalWidth || 960;
      canvas.height = img.naturalHeight || 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.filter = filter;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    } else {
      const video = videoRef.current;
      if (!video || !ready) return;
      canvas.width = video.videoWidth || 960;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.filter = filter;
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    }
    setFlash(true);
    setTimeout(() => setFlash(false), 220);
    setBusy(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (!blob) return;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      await uploadBlob(blob, `Photo Booth ${stamp}.jpg`, `${os.home}/Pictures`, os);
      os.notify("Photo Booth", "Photo saved to Pictures.");
    } catch {
      os.notify("Photo Booth", "Couldn't save that photo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#1c1c1e] text-[13px] text-white">
      <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
        {fallbackUrl ? (
          <img
            src={fallbackUrl}
            alt="Photo Booth preview"
            className="h-full w-full object-cover"
            style={{ filter: BOOTH_EFFECTS[effect]?.filter }}
          />
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
            <Camera size={48} className="text-white/40" />
            <p className="max-w-md leading-relaxed text-white/70">{error}</p>
            <button
              type="button"
              className="rounded-full bg-white px-4 py-1.5 font-semibold text-black hover:bg-white/85"
              onClick={() => fileRef.current?.click()}
            >
              Use a photo instead
            </button>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Photo Booth camera"
            className="h-full w-full -scale-x-100 object-cover"
            style={{ filter: BOOTH_EFFECTS[effect]?.filter }}
          />
        )}
        {flash && <div className="absolute inset-0 bg-white" aria-hidden />}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label="Choose a photo for Photo Booth"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setFallbackUrl(URL.createObjectURL(file));
          }}
        />
      </div>

      <div className="flex items-center gap-2 overflow-x-auto px-3 py-2.5">
        {BOOTH_EFFECTS.map((fx, i) => (
          <button
            key={fx.name}
            type="button"
            aria-pressed={effect === i}
            onClick={() => setEffect(i)}
            className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-medium ${
              effect === i ? "bg-white text-black" : "bg-white/14 text-white hover:bg-white/24"
            }`}
          >
            {fx.name}
          </button>
        ))}
        <span className="flex-1" />
        {fallbackUrl && (
          <button
            type="button"
            className="shrink-0 rounded-full bg-white/14 px-3 py-1 text-[12px] font-medium hover:bg-white/24"
            onClick={() => setFallbackUrl(null)}
          >
            Back to camera
          </button>
        )}
        <button
          type="button"
          aria-label="Take photo"
          disabled={busy || (!fallbackUrl && !ready)}
          onClick={() => void capture()}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-4 border-white/85 bg-[#ff3b30] text-white transition hover:brightness-110 disabled:opacity-40"
        >
          <Camera size={19} />
        </button>
      </div>

      {photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto border-t border-white/10 px-3 py-2">
          {photos.slice(-14).map((f) => (
            <button
              key={f.path}
              type="button"
              aria-label={`Open ${f.name} in Photos`}
              onClick={() => os.openApp("photos", { path: f.path })}
              className="shrink-0"
            >
              <FileGlyph file={f} size={52} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Preview ----------

export function PreviewApp({ os, win }: AppProps) {
  const candidates = useMemo(
    () =>
      os.files.filter(
        (f) =>
          f.path.startsWith(`${os.home}/`) &&
          !f.path.split("/").some((part) => part.startsWith(".")) &&
          (f.kind === "image" ||
            ["txt", "md", "pdf"].includes(extOf(f.name))),
      ),
    [os.files],
  );
  const [path, setPath] = useState<string | null>(win.payloadPath ?? null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [query, setQuery] = useState("");
  const [annotating, setAnnotating] = useState(false);
  const drawRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (win.payloadPath) setPath(win.payloadPath);
  }, [win.payloadPath]);

  const file = path ? fileAt(os.files, path) : (candidates[0] ?? null);
  const isPdf = file ? extOf(file.name) === "pdf" : false;
  const isImage = file?.kind === "image";
  const matches =
    file && !isImage && query
      ? file.content.toLowerCase().split(query.toLowerCase()).length - 1
      : 0;

  const saveAnnotation = async () => {
    if (!file?.imageUrl || !drawRef.current) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = file.imageUrl;
    await img.decode().catch(() => {});
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 960;
    canvas.height = img.naturalHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    ctx.drawImage(drawRef.current, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) =>
      canvas.toBlob(r, "image/jpeg", 0.9),
    );
    if (!blob) return;
    try {
      const saved = await uploadBlob(
        blob,
        `${file.name.replace(/\.[^.]+$/, "")} annotated.jpg`,
        `${os.home}/Pictures`,
        os,
      );
      os.notify("Preview", `Saved ${nameOf(saved)} to Pictures.`);
      setAnnotating(false);
    } catch {
      os.notify("Preview", "Couldn't save the annotation.");
    }
  };

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[208px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <SidebarLabel>Documents</SidebarLabel>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {candidates.map((f) => (
            <SidebarRow
              key={f.path}
              active={file?.path === f.path}
              onClick={() => {
                setPath(f.path);
                setZoom(1);
                setRotation(0);
                setAnnotating(false);
              }}
              icon={<FileGlyph file={f} size={18} />}
              label={f.name}
            />
          ))}
          {candidates.length === 0 && (
            <p className="px-2 py-3 leading-relaxed text-[var(--win-dim)]">
              No images or documents yet. Open a file from Finder, or add one
              below.
            </p>
          )}
        </div>
        <button
          type="button"
          className="mac-btn mt-2 flex items-center justify-center gap-1.5 px-3 py-[6px] font-medium"
          onClick={() => fileRef.current?.click()}
        >
          <FileUp size={14} /> Open File…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*,.pdf,.txt,.md"
          aria-label="Open a file in Preview"
          className="hidden"
          onChange={async (e) => {
            const picked = e.target.files?.[0];
            if (!picked) return;
            try {
              const saved = await uploadBlob(
                picked,
                picked.name,
                picked.type.startsWith("image/")
                  ? `${os.home}/Pictures`
                  : `${os.home}/Documents`,
                os,
              );
              setPath(saved);
            } catch {
              os.notify("Preview", "Couldn't open that file.");
            }
          }}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mac-toolbar flex items-center gap-1 px-2 py-[5px]">
          <span className="min-w-0 flex-1 truncate px-1 font-semibold">
            {file ? file.name : "Preview"}
          </span>
          {isImage && (
            <>
              <ToolbarBtn label="Zoom out" onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))}>
                <ZoomOut size={16} strokeWidth={1.9} />
              </ToolbarBtn>
              <span className="w-12 text-center tabular-nums text-[var(--win-dim)]">
                {Math.round(zoom * 100)}%
              </span>
              <ToolbarBtn label="Zoom in" onClick={() => setZoom((z) => Math.min(4, z + 0.25))}>
                <ZoomIn size={16} strokeWidth={1.9} />
              </ToolbarBtn>
              <ToolbarBtn label="Rotate" onClick={() => setRotation((r) => (r + 90) % 360)}>
                <RotateCw size={16} strokeWidth={1.9} />
              </ToolbarBtn>
              <button
                type="button"
                aria-pressed={annotating}
                className={`mac-btn ml-1 px-3 py-[4px] font-medium ${annotating ? "mac-btn-primary" : ""}`}
                onClick={() => setAnnotating(!annotating)}
              >
                Markup
              </button>
              {annotating && (
                <button
                  type="button"
                  className="mac-btn mac-btn-primary px-3 py-[4px] font-semibold"
                  onClick={() => void saveAnnotation()}
                >
                  Save Copy
                </button>
              )}
            </>
          )}
          {file && !isImage && !isPdf && (
            <div className="flex items-center gap-2">
              {query && (
                <span className="text-[12px] text-[var(--win-dim)]">
                  {matches} match{matches === 1 ? "" : "es"}
                </span>
              )}
              <div className="w-44">
                <SearchBox label="Search in document" value={query} onChange={setQuery} placeholder="Find" />
              </div>
            </div>
          )}
        </div>

        <div className="relative min-h-0 flex-1 overflow-auto bg-[#3a3a3e] dark:bg-[#232326]">
          {!file ? (
            <div className="flex h-full items-center justify-center text-white/60">
              Choose a document on the left.
            </div>
          ) : isPdf && file.imageUrl ? (
            <PdfViewer
              src={file.imageUrl}
              ariaLabel={file.name}
              className="h-full w-full"
              style={{ height: "100%" }}
            />
          ) : isImage && file.imageUrl ? (
            <div className="relative flex min-h-full items-center justify-center p-6">
              <div
                className="relative shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
                style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
              >
                <img
                  src={file.imageUrl}
                  alt={file.name}
                  className="max-h-[62vh] max-w-full object-contain"
                  draggable={false}
                />
                {annotating && (
                  <canvas
                    ref={drawRef}
                    width={960}
                    height={720}
                    aria-label="Markup drawing area"
                    className="absolute inset-0 h-full w-full touch-none"
                    onPointerDown={(e) => {
                      drawingRef.current = true;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ctx = e.currentTarget.getContext("2d");
                      if (!ctx) return;
                      ctx.strokeStyle = "#ff3b30";
                      ctx.lineWidth = 5;
                      ctx.lineCap = "round";
                      ctx.beginPath();
                      ctx.moveTo(
                        ((e.clientX - rect.left) / rect.width) * 960,
                        ((e.clientY - rect.top) / rect.height) * 720,
                      );
                    }}
                    onPointerMove={(e) => {
                      if (!drawingRef.current) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ctx = e.currentTarget.getContext("2d");
                      if (!ctx) return;
                      ctx.lineTo(
                        ((e.clientX - rect.left) / rect.width) * 960,
                        ((e.clientY - rect.top) / rect.height) * 720,
                      );
                      ctx.stroke();
                    }}
                    onPointerUp={() => (drawingRef.current = false)}
                    onPointerLeave={() => (drawingRef.current = false)}
                  />
                )}
              </div>
            </div>
          ) : (
            <div className="mx-auto my-6 w-[min(660px,92%)] whitespace-pre-wrap rounded-[3px] bg-white px-9 py-8 font-[Georgia,serif] text-[15px] leading-[1.7] text-[#1c1c1e] shadow-xl">
              {file.content || "(Empty document)"}
            </div>
          )}
        </div>
        {file && (
          <p className="mac-toolbar px-3 py-[3px] text-[11px] text-[var(--win-dim)]">
            {file.path} · {fmtSize(file.size)}
          </p>
        )}
      </div>
    </div>
  );
}

// ---------- QuickTime Player ----------

export function QuickTimeApp({ os, win }: AppProps) {
  const media = os.files.filter(
    (f) =>
      f.imageUrl &&
      ["mp4", "mov", "webm", "mp3", "m4a", "wav", "ogg"].includes(extOf(f.name)),
  );
  const [path, setPath] = useState<string | null>(win.payloadPath ?? null);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (win.payloadPath) setPath(win.payloadPath);
  }, [win.payloadPath]);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setRecordSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const file = path ? fileAt(os.files, path) : (media[0] ?? null);
  const isAudio = file ? ["mp3", "m4a", "wav", "ogg"].includes(extOf(file.name)) : false;

  const startRecording = async (source: "camera" | "screen") => {
    try {
      const stream =
        source === "screen"
          ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
          : await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "video/webm",
        });
        if (blob.size === 0) {
          os.notify("QuickTime Player", "Recording was empty — nothing saved.");
          return;
        }
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
        try {
          const saved = await uploadBlob(
            blob,
            `${source === "screen" ? "Screen Recording" : "Movie Recording"} ${stamp}.webm`,
            `${os.home}/Movies`,
            os,
          );
          setPath(saved);
          os.notify("QuickTime Player", `Saved ${nameOf(saved)} to Movies.`);
        } catch {
          os.notify("QuickTime Player", "Couldn't save that recording.");
        }
      };
      recorderRef.current = recorder;
      setRecordSecs(0);
      recorder.start(250);
      setRecording(true);
    } catch {
      os.notify(
        "QuickTime Player",
        source === "screen"
          ? "Screen recording isn't available here — permission was denied."
          : "Camera recording isn't available here — permission was denied.",
      );
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#141416] text-[13px] text-white">
      <div className="flex items-center gap-2 px-4 py-2.5">
        <span className="min-w-0 flex-1 truncate font-semibold">
          {file ? file.name : "QuickTime Player"}
        </span>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-full bg-white/14 px-3.5 py-1.5 font-medium hover:bg-white/24"
          onClick={() => fileRef.current?.click()}
        >
          <FileUp size={14} /> Open File…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="video/*,audio/*"
          aria-label="Open a movie or audio file"
          className="hidden"
          onChange={async (e) => {
            const picked = e.target.files?.[0];
            if (!picked) return;
            try {
              const saved = await uploadBlob(picked, picked.name, `${os.home}/Movies`, os);
              setPath(saved);
            } catch {
              os.notify("QuickTime Player", "Couldn't open that file.");
            }
          }}
        />
        {recording ? (
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-full bg-[#ff3b30] px-3.5 py-1.5 font-semibold hover:brightness-110"
            onClick={() => recorderRef.current?.stop()}
          >
            <Square size={13} fill="currentColor" /> Stop · {recordSecs}s
          </button>
        ) : (
          <>
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-full bg-white/14 px-3.5 py-1.5 font-medium hover:bg-white/24"
              onClick={() => void startRecording("camera")}
            >
              <Circle size={12} fill="#ff3b30" className="text-[#ff3b30]" /> Movie Recording
            </button>
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-full bg-white/14 px-3.5 py-1.5 font-medium hover:bg-white/24"
              onClick={() => void startRecording("screen")}
            >
              <Monitor size={14} /> Screen Recording
            </button>
          </>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
        {file?.imageUrl ? (
          isAudio ? (
            <div className="flex w-[min(520px,90%)] flex-col items-center gap-5 px-6">
              <span className="flex h-28 w-28 items-center justify-center rounded-[22px] bg-gradient-to-br from-[#5ac8fa] to-[#147ce5] shadow-2xl">
                <Volume2 size={52} />
              </span>
              <p className="text-center font-semibold">{file.name}</p>
              <audio src={file.imageUrl} controls className="w-full" aria-label={file.name} />
            </div>
          ) : (
            <video
              key={file.path}
              src={file.imageUrl}
              controls
              className="max-h-full w-full"
              aria-label={file.name}
            />
          )
        ) : (
          <div className="px-8 text-center text-white/65">
            <Play size={52} className="mx-auto mb-3 text-white/35" />
            <p className="font-semibold text-white">No movie open</p>
            <p className="mt-1 leading-relaxed">
              Open a video or audio file, or record one with your camera or
              screen. Recordings save to Movies.
            </p>
          </div>
        )}
      </div>

      {media.length > 0 && (
        <div className="flex gap-2 overflow-x-auto border-t border-white/10 px-3 py-2">
          {media.map((f) => (
            <button
              key={f.path}
              type="button"
              onClick={() => setPath(f.path)}
              aria-pressed={file?.path === f.path}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-medium ${
                file?.path === f.path
                  ? "bg-white text-black"
                  : "bg-white/14 hover:bg-white/24"
              }`}
            >
              {f.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Voice Memos ----------

export function VoiceMemosApp({ os }: AppProps) {
  // Every saved memo file lists here, even if its playback URL is
  // momentarily unavailable — hiding it would look like it never saved.
  const memos = childrenOf(os.files, `${os.home}/Music/Voice Memos`).filter(
    (f) => f.kind !== "dir",
  );
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [secs, setSecs] = useState(0);
  const [level, setLevel] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const analyserRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const selected =
    memos.find((m) => m.path === selectedPath) ?? memos[memos.length - 1] ?? null;

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (analyserRef.current) cancelAnimationFrame(analyserRef.current);
        setLevel(0);
        setRecording(false);
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        if (blob.size === 0) {
          setSaveError(
            "That recording came out empty, so there was nothing to save. Try again and speak for a few seconds.",
          );
          os.notify("Voice Memos", "Recording was empty — nothing saved.");
          return;
        }
        // Name the file for the format the browser actually recorded
        // (Safari records MP4/AAC, Chrome WebM/Opus) so it plays back.
        const ext = mime.includes("mp4")
          ? "m4a"
          : mime.includes("ogg")
            ? "ogg"
            : mime.includes("mpeg")
              ? "mp3"
              : mime.includes("wav")
                ? "wav"
                : "webm";
        const stamp = new Date().toLocaleString("en-US", {
          month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
        });
        setSaving(true);
        setSaveError("");
        try {
          const saved = await uploadBlob(
            blob,
            `New Recording ${stamp}.${ext}`,
            `${os.home}/Music/Voice Memos`,
            os,
          );
          setSelectedPath(saved);
          os.notify("Voice Memos", "Recording saved.");
        } catch (e) {
          const reason =
            e instanceof Error && e.message ? ` (${e.message})` : "";
          setSaveError(`Couldn't save that recording${reason}.`);
          os.notify("Voice Memos", "Couldn't save that recording.");
        } finally {
          setSaving(false);
        }
      };
      recorder.onerror = () => {
        setSaveError("The recorder hit an error and stopped.");
        setRecording(false);
      };
      // Live level meter from the real microphone signal.
      try {
        const ctx = new AudioContext();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / data.length;
          setLevel(Math.min(1, avg / 90));
          analyserRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        /* meter is optional */
      }
      recorderRef.current = recorder;
      setSecs(0);
      setSaveError("");
      // Flush chunks as we go so stopping never loses the tail.
      recorder.start(250);
      setRecording(true);
    } catch {
      setSaveError(
        "Microphone isn't available here — permission was denied. You can import an audio file instead.",
      );
      os.notify(
        "Voice Memos",
        "Microphone isn't available here — permission was denied. You can import an audio file instead.",
      );
    }
  };

  const mmss = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <div className="flex w-[292px] shrink-0 flex-col border-r border-[var(--win-border)] max-sm:w-[52%]">
        <div className="mac-toolbar flex items-center px-3 py-2">
          <span className="flex-1 text-[16px] font-bold">Voice Memos</span>
          <ToolbarBtn label="Import audio file" onClick={() => fileRef.current?.click()}>
            <FileUp size={16} strokeWidth={1.9} />
          </ToolbarBtn>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            aria-label="Import an audio file"
            className="hidden"
            onChange={async (e) => {
              const picked = e.target.files?.[0];
              e.target.value = "";
              if (!picked) return;
              setSaving(true);
              setSaveError("");
              try {
                const saved = await uploadBlob(
                  picked,
                  picked.name,
                  `${os.home}/Music/Voice Memos`,
                  os,
                );
                setSelectedPath(saved);
                os.notify("Voice Memos", `Imported ${picked.name}.`);
              } catch (err) {
                const reason =
                  err instanceof Error && err.message
                    ? ` (${err.message})`
                    : "";
                setSaveError(`Couldn't import that file${reason}.`);
                os.notify("Voice Memos", "Couldn't import that file.");
              } finally {
                setSaving(false);
              }
            }}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
          {memos.length === 0 && (
            <p className="px-2 py-6 text-center leading-relaxed text-[var(--win-dim)]">
              No recordings yet.
              <br />
              Tap the red button to record.
            </p>
          )}
          {[...memos].reverse().map((m) => (
            <button
              key={m.path}
              type="button"
              onClick={() => setSelectedPath(m.path)}
              className={`mb-0.5 w-full rounded-[10px] px-3 py-2.5 text-left ${
                selected?.path === m.path
                  ? "bg-[var(--accent)] text-white"
                  : "hover:bg-black/5 dark:hover:bg-white/5"
              }`}
            >
              <span className="block truncate font-medium">
                {m.name.replace(/\.[^.]+$/, "")}
              </span>
              <span className="block text-[11.5px] opacity-65">
                {new Date(m.updatedAt).toLocaleString("en-US", {
                  month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                })}{" "}
                · {fmtSize(m.size)}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-5 px-6 py-6">
        {recording ? (
          <>
            <div className="flex h-24 items-end gap-1" aria-hidden>
              {Array.from({ length: 28 }).map((_, i) => {
                const wave = Math.abs(Math.sin(i * 1.7)) * 0.7 + 0.3;
                return (
                  <span
                    key={i}
                    className="w-[4px] rounded-full bg-[#ff3b30] transition-all duration-100"
                    style={{ height: `${8 + level * wave * 84}px` }}
                  />
                );
              })}
            </div>
            <p className="text-[30px] font-light tabular-nums">{mmss}</p>
            <button
              type="button"
              aria-label="Stop recording"
              onClick={() => recorderRef.current?.stop()}
              className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-[#ff3b30]/40 bg-white shadow-lg transition hover:scale-105 dark:bg-[#2c2c2e]"
            >
              <Square size={26} fill="#ff3b30" className="text-[#ff3b30]" />
            </button>
            <p className="text-[var(--win-dim)]">Recording… tap to stop and save.</p>
          </>
        ) : (
          <>
            {selected ? (
              <div className="w-[min(440px,100%)] text-center">
                <p className="truncate text-[17px] font-bold">
                  {selected.name.replace(/\.[^.]+$/, "")}
                </p>
                <p className="mb-4 mt-1 text-[12px] text-[var(--win-dim)]">
                  {new Date(selected.updatedAt).toLocaleString()}
                </p>
                <audio
                  key={selected.path}
                  src={selected.imageUrl ?? undefined}
                  controls
                  className="w-full"
                  aria-label={selected.name}
                />
                <div className="mt-4 flex justify-center gap-2">
                  <button
                    type="button"
                    className="mac-btn flex items-center gap-1.5 px-3.5 py-[5px] font-medium text-[#ff453a]"
                    onClick={() => {
                      os.trashPath(selected.path);
                      setSelectedPath(null);
                    }}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                  <a
                    href={selected.imageUrl ?? "#"}
                    download={selected.name}
                    className="mac-btn px-3.5 py-[5px] font-medium"
                  >
                    Download
                  </a>
                </div>
              </div>
            ) : (
              <p className="text-center leading-relaxed text-[var(--win-dim)]">
                Record a memo, an idea, or the room.
                <br />
                It saves to Music › Voice Memos.
              </p>
            )}
            <button
              type="button"
              aria-label="Start recording"
              disabled={saving}
              onClick={() => void start()}
              className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-[#ff3b30]/40 bg-white shadow-lg transition hover:scale-105 disabled:opacity-45 dark:bg-[#2c2c2e]"
            >
              <span className="h-9 w-9 rounded-full bg-[#ff3b30]" aria-hidden />
            </button>
            {saving && (
              <p role="status" className="text-[var(--win-dim)]">
                Saving recording…
              </p>
            )}
            {saveError && (
              <p
                role="alert"
                className="max-w-sm text-center font-medium text-[#ff453a]"
              >
                {saveError}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export type { ReactNode, VFile };

// ---------- Freeform ----------

interface BoardEl {
  id: string;
  kind: "sticky" | "text" | "rect" | "ellipse" | "draw";
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color: string;
  points?: Array<[number, number]>;
}
interface Board {
  id: string;
  name: string;
  elements: BoardEl[];
  updated: string;
}

const STICKY_COLORS = ["#ffe873", "#ffb3c7", "#a8e6a1", "#9fd8ff", "#e3c6ff", "#ffd1a8"];

export function FreeformApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ boards: Board[] }>(os, "app.freeform.v1", {
    boards: [{ id: "welcome", name: "Welcome Board", elements: [
      { id: "w1", kind: "sticky", x: 60, y: 60, w: 190, h: 150, text: "Welcome to Freeform!\n\nAdd stickies, shapes, text, and sketches. Everything saves.", color: "#ffe873" },
      { id: "w2", kind: "sticky", x: 300, y: 110, w: 190, h: 150, text: "Ideas for Mac-and-chOS…", color: "#9fd8ff" },
    ], updated: new Date().toISOString() }],
  });
  const [boardId, setBoardId] = useState<string | null>(null);
  const [tool, setTool] = useState<"select" | "sticky" | "text" | "rect" | "ellipse" | "draw">("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const drawIdRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const board = store.boards.find((b) => b.id === boardId) ?? store.boards[0] ?? null;

  const updateBoard = (patch: Partial<Board>) => {
    if (!board) return;
    setStore((s) => ({
      boards: s.boards.map((b) =>
        b.id === board.id ? { ...b, ...patch, updated: new Date().toISOString() } : b,
      ),
    }));
  };
  const setElements = (elements: BoardEl[]) => updateBoard({ elements });

  const addElement = (kind: BoardEl["kind"], x = 120, y = 120) => {
    if (!board) return;
    const el: BoardEl = {
      id: uid(),
      kind,
      x, y,
      w: kind === "sticky" ? 190 : 170,
      h: kind === "sticky" ? 150 : kind === "text" ? 44 : 120,
      text: kind === "sticky" ? "New note" : kind === "text" ? "Text" : "",
      color:
        kind === "sticky"
          ? (STICKY_COLORS[board.elements.length % STICKY_COLORS.length] ?? "#ffe873")
          : "#bf5af2",
      points: kind === "draw" ? [] : undefined,
    };
    setElements([...board.elements, el]);
    setSelectedId(el.id);
    return el;
  };

  const canvasPoint = (e: React.PointerEvent): [number, number] => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    return [(e.clientX - rect.left) / zoom, (e.clientY - rect.top) / zoom];
  };

  if (!board) {
    return (
      <EmptyState
        icon={<Plus size={48} strokeWidth={1.2} />}
        title="No boards"
        action={
          <button
            type="button"
            className="mac-btn mac-btn-primary px-4 py-1.5 font-semibold"
            onClick={() =>
              setStore({
                boards: [{ id: uid(), name: "Untitled Board", elements: [], updated: new Date().toISOString() }],
              })
            }
          >
            New Board
          </button>
        }
      />
    );
  }

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[204px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="px-2 pb-2 text-[17px] font-bold text-[#bf5af2]">Freeform</p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {store.boards.map((b) => (
            <SidebarRow
              key={b.id}
              active={board.id === b.id}
              onClick={() => setBoardId(b.id)}
              icon={<Square size={15} strokeWidth={1.9} />}
              label={b.name}
              badge={b.elements.length}
            />
          ))}
        </div>
        <button
          type="button"
          className="mac-btn mt-2 flex items-center justify-center gap-1.5 px-3 py-[6px] font-medium"
          onClick={() => {
            const b: Board = {
              id: uid(),
              name: `Untitled Board ${store.boards.length + 1}`,
              elements: [],
              updated: new Date().toISOString(),
            };
            setStore((s) => ({ boards: [...s.boards, b] }));
            setBoardId(b.id);
          }}
        >
          <Plus size={14} /> New Board
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mac-toolbar flex flex-wrap items-center gap-1.5 px-3 py-[6px]">
          <input
            aria-label="Board name"
            value={board.name}
            onChange={(e) => updateBoard({ name: e.target.value })}
            className="w-44 bg-transparent font-semibold outline-none"
          />
          <span className="flex-1" />
          {(
            [
              ["select", "Select"],
              ["sticky", "Sticky"],
              ["text", "Text"],
              ["rect", "Rectangle"],
              ["ellipse", "Ellipse"],
              ["draw", "Draw"],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              aria-pressed={tool === t}
              className={`rounded-full px-3 py-1 text-[12px] font-medium ${
                tool === t
                  ? "bg-[#bf5af2] text-white"
                  : "bg-black/7 hover:bg-black/12 dark:bg-white/10 dark:hover:bg-white/16"
              }`}
              onClick={() => {
                setTool(t);
                if (t === "sticky" || t === "text" || t === "rect" || t === "ellipse")
                  addElement(t, 90 + (board.elements.length % 5) * 36, 90 + (board.elements.length % 4) * 30);
              }}
            >
              {label}
            </button>
          ))}
          <ToolbarBtn label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, z - 0.1))}>
            <ZoomOut size={15} />
          </ToolbarBtn>
          <span className="w-11 text-center tabular-nums text-[var(--win-dim)]">
            {Math.round(zoom * 100)}%
          </span>
          <ToolbarBtn label="Zoom in" onClick={() => setZoom((z) => Math.min(2, z + 0.1))}>
            <ZoomIn size={15} />
          </ToolbarBtn>
          {selectedId && (
            <button
              type="button"
              className="mac-btn px-3 py-[4px] font-medium text-[#ff453a]"
              onClick={() => {
                setElements(board.elements.filter((el) => el.id !== selectedId));
                setSelectedId(null);
              }}
            >
              Delete
            </button>
          )}
        </div>

        <div className="relative min-h-0 flex-1 overflow-auto bg-[#f4f2ee] dark:bg-[#242422]">
          <div
            ref={canvasRef}
            role="application"
            aria-label={`${board.name} canvas`}
            className="relative h-[900px] w-[1400px] origin-top-left"
            style={{
              transform: `scale(${zoom})`,
              backgroundImage:
                "radial-gradient(circle, rgba(120,120,128,0.28) 1.2px, transparent 1.2px)",
              backgroundSize: "26px 26px",
              touchAction: tool === "draw" ? "none" : "auto",
            }}
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget) return;
              setSelectedId(null);
              if (tool === "draw") {
                const [x, y] = canvasPoint(e);
                const el = addElement("draw", 0, 0);
                if (el) {
                  drawIdRef.current = el.id;
                  setElements([
                    ...board.elements,
                    { ...el, points: [[x, y]] },
                  ]);
                }
              }
            }}
            onPointerMove={(e) => {
              const [x, y] = canvasPoint(e);
              if (drawIdRef.current) {
                setElements(
                  board.elements.map((el) =>
                    el.id === drawIdRef.current
                      ? { ...el, points: [...(el.points ?? []), [x, y] as [number, number]].slice(-400) }
                      : el,
                  ),
                );
                return;
              }
              if (!dragRef.current) return;
              const { id, dx, dy } = dragRef.current;
              setElements(
                board.elements.map((el) =>
                  el.id === id ? { ...el, x: x - dx, y: y - dy } : el,
                ),
              );
            }}
            onPointerUp={() => {
              dragRef.current = null;
              drawIdRef.current = null;
            }}
          >
            <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
              {board.elements
                .filter((el) => el.kind === "draw" && (el.points?.length ?? 0) > 1)
                .map((el) => (
                  <polyline
                    key={el.id}
                    points={(el.points ?? []).map(([x, y]) => `${x},${y}`).join(" ")}
                    fill="none"
                    stroke={el.color}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
            </svg>
            {board.elements
              .filter((el) => el.kind !== "draw")
              .map((el) => (
                <div
                  key={el.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${el.kind} ${el.text.slice(0, 30)}`}
                  className={`absolute ${
                    selectedId === el.id ? "ring-2 ring-[#bf5af2] ring-offset-2" : ""
                  } ${
                    el.kind === "sticky"
                      ? "rounded-[4px] p-3 shadow-[0_8px_20px_rgba(0,0,0,0.22)]"
                      : el.kind === "text"
                        ? "p-1"
                        : ""
                  }`}
                  style={{
                    left: el.x,
                    top: el.y,
                    width: el.w,
                    height: el.h,
                    background:
                      el.kind === "sticky"
                        ? el.color
                        : el.kind === "rect" || el.kind === "ellipse"
                          ? `${el.color}33`
                          : "transparent",
                    border:
                      el.kind === "rect" || el.kind === "ellipse"
                        ? `3px solid ${el.color}`
                        : undefined,
                    borderRadius: el.kind === "ellipse" ? "50%" : undefined,
                    cursor: tool === "select" ? "grab" : "default",
                    touchAction: "none",
                  }}
                  onPointerDown={(e) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    setSelectedId(el.id);
                    const [x, y] = canvasPoint(e);
                    dragRef.current = { id: el.id, dx: x - el.x, dy: y - el.y };
                  }}
                  onDoubleClick={() => setSelectedId(el.id)}
                >
                  {(el.kind === "sticky" || el.kind === "text") &&
                    (selectedId === el.id ? (
                      <textarea
                        aria-label="Edit text"
                        value={el.text}
                        autoFocus
                        onChange={(e) =>
                          setElements(
                            board.elements.map((x) =>
                              x.id === el.id ? { ...x, text: e.target.value } : x,
                            ),
                          )
                        }
                        onPointerDown={(e) => e.stopPropagation()}
                        className={`h-full w-full resize-none bg-transparent outline-none ${
                          el.kind === "sticky"
                            ? "text-[14px] leading-snug text-[#2c2c2e]"
                            : "text-[19px] font-semibold"
                        }`}
                      />
                    ) : (
                      <p
                        className={`whitespace-pre-wrap ${
                          el.kind === "sticky"
                            ? "text-[14px] leading-snug text-[#2c2c2e]"
                            : "text-[19px] font-semibold"
                        }`}
                      >
                        {el.text}
                      </p>
                    ))}
                </div>
              ))}
          </div>
        </div>
        <p className="mac-toolbar px-3 py-[3px] text-[11px] text-[var(--win-dim)]">
          {board.elements.length} items · saved automatically · drag to move, click text to edit
        </p>
      </div>
    </div>
  );
}

// ---------- Chess ----------

type Piece = string; // PNBRQK white, pnbrqk black, "" empty
interface ChessState {
  board: Piece[];
  turn: "w" | "b";
  castling: string;
  ep: number; // en passant target square or -1
  half: number;
}

const FILES = "abcdefgh";
const sqName = (i: number) => `${FILES[i % 8]}${8 - Math.floor(i / 8)}`;
const isWhite = (p: Piece) => p !== "" && p === p.toUpperCase();
const colorOf = (p: Piece): "w" | "b" => (isWhite(p) ? "w" : "b");
const VALUES: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

function initialChess(): ChessState {
  const back = ["r", "n", "b", "q", "k", "b", "n", "r"];
  const board: Piece[] = [
    ...back,
    ...Array(8).fill("p"),
    ...Array(32).fill(""),
    ...Array(8).fill("P"),
    ...back.map((p) => p.toUpperCase()),
  ];
  return { board, turn: "w", castling: "KQkq", ep: -1, half: 0 };
}

interface Move {
  from: number;
  to: number;
  piece: Piece;
  captured: Piece;
  promotion?: boolean;
  castle?: "K" | "Q";
  epCapture?: boolean;
}

function pseudoMoves(state: ChessState, color: "w" | "b"): Move[] {
  const { board } = state;
  const moves: Move[] = [];
  const inside = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;
  for (let i = 0; i < 64; i++) {
    const piece = board[i]!;
    if (!piece || colorOf(piece) !== color) continue;
    const r = Math.floor(i / 8);
    const c = i % 8;
    const kind = piece.toLowerCase();
    const push = (to: number, extra: Partial<Move> = {}) => {
      const target = board[to]!;
      if (target && colorOf(target) === color) return false;
      moves.push({ from: i, to, piece, captured: target, ...extra });
      return !target;
    };
    if (kind === "p") {
      const dir = color === "w" ? -1 : 1;
      const startRow = color === "w" ? 6 : 1;
      const promoRow = color === "w" ? 0 : 7;
      const oneR = r + dir;
      if (inside(oneR, c) && !board[oneR * 8 + c]) {
        push(oneR * 8 + c, { promotion: oneR === promoRow });
        const twoR = r + dir * 2;
        if (r === startRow && !board[twoR * 8 + c]) push(twoR * 8 + c);
      }
      for (const dc of [-1, 1]) {
        const nr = r + dir;
        const nc = c + dc;
        if (!inside(nr, nc)) continue;
        const to = nr * 8 + nc;
        const target = board[to]!;
        if (target && colorOf(target) !== color)
          push(to, { promotion: nr === promoRow });
        else if (to === state.ep)
          moves.push({ from: i, to, piece, captured: color === "w" ? "p" : "P", epCapture: true });
      }
    } else if (kind === "n" || kind === "k") {
      const deltas =
        kind === "n"
          ? [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]
          : [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
      for (const [dr, dc] of deltas) {
        const nr = r + dr!;
        const nc = c + dc!;
        if (inside(nr, nc)) push(nr * 8 + nc);
      }
      if (kind === "k") {
        const home = color === "w" ? 60 : 4;
        if (i === home) {
          const rights = color === "w" ? ["K", "Q"] : ["k", "q"];
          if (
            state.castling.includes(rights[0]!) &&
            !board[home + 1] && !board[home + 2] &&
            board[home + 3]?.toLowerCase() === "r"
          )
            moves.push({ from: i, to: home + 2, piece, captured: "", castle: "K" });
          if (
            state.castling.includes(rights[1]!) &&
            !board[home - 1] && !board[home - 2] && !board[home - 3] &&
            board[home - 4]?.toLowerCase() === "r"
          )
            moves.push({ from: i, to: home - 2, piece, captured: "", castle: "Q" });
        }
      }
    } else {
      const dirs: Array<[number, number]> =
        kind === "b"
          ? [[-1,-1],[-1,1],[1,-1],[1,1]]
          : kind === "r"
            ? [[-1,0],[1,0],[0,-1],[0,1]]
            : [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (inside(nr, nc)) {
          if (!push(nr * 8 + nc)) break;
          nr += dr;
          nc += dc;
        }
      }
    }
  }
  return moves;
}

function applyMove(state: ChessState, move: Move): ChessState {
  const board = [...state.board];
  board[move.from] = "";
  board[move.to] = move.promotion
    ? state.turn === "w"
      ? "Q"
      : "q"
    : move.piece;
  if (move.epCapture) {
    const capSq = move.to + (state.turn === "w" ? 8 : -8);
    board[capSq] = "";
  }
  if (move.castle) {
    const home = state.turn === "w" ? 60 : 4;
    if (move.castle === "K") {
      board[home + 1] = board[home + 3]!;
      board[home + 3] = "";
    } else {
      board[home - 1] = board[home - 4]!;
      board[home - 4] = "";
    }
  }
  let castling = state.castling;
  if (move.piece === "K") castling = castling.replace("K", "").replace("Q", "");
  if (move.piece === "k") castling = castling.replace("k", "").replace("q", "");
  const rookHomes: Record<number, string> = { 63: "K", 56: "Q", 7: "k", 0: "q" };
  if (rookHomes[move.from]) castling = castling.replace(rookHomes[move.from]!, "");
  if (rookHomes[move.to]) castling = castling.replace(rookHomes[move.to]!, "");
  const ep =
    move.piece.toLowerCase() === "p" && Math.abs(move.to - move.from) === 16
      ? (move.to + move.from) / 2
      : -1;
  return {
    board,
    turn: state.turn === "w" ? "b" : "w",
    castling,
    ep,
    half: move.captured || move.piece.toLowerCase() === "p" ? 0 : state.half + 1,
  };
}

function inCheck(state: ChessState, color: "w" | "b"): boolean {
  const king = color === "w" ? "K" : "k";
  const kingSq = state.board.indexOf(king);
  if (kingSq < 0) return false;
  const enemy: "w" | "b" = color === "w" ? "b" : "w";
  return pseudoMoves(state, enemy).some((m) => m.to === kingSq);
}

function legalMoves(state: ChessState, color: "w" | "b"): Move[] {
  return pseudoMoves(state, color).filter((m) => {
    if (m.castle) {
      // King may not castle out of, through, or into check.
      const step = m.castle === "K" ? 1 : -1;
      for (const offset of [0, step, step * 2]) {
        const probe: ChessState = {
          ...state,
          board: state.board.map((p, i) =>
            i === m.from ? "" : i === m.from + offset ? m.piece : p,
          ),
        };
        if (inCheck(probe, color)) return false;
      }
      return true;
    }
    return !inCheck(applyMove({ ...state, turn: color }, m), color);
  });
}

function evaluate(state: ChessState): number {
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const p = state.board[i]!;
    if (!p) continue;
    const v = VALUES[p.toLowerCase()] ?? 0;
    const r = Math.floor(i / 8);
    const c = i % 8;
    const center = (3.5 - Math.abs(3.5 - c)) + (3.5 - Math.abs(3.5 - r));
    const bonus = p.toLowerCase() === "p" ? (isWhite(p) ? 6 - r : r - 1) * 6 : center * 4;
    score += (isWhite(p) ? 1 : -1) * (v + bonus);
  }
  return score;
}

function search(state: ChessState, depth: number, alpha: number, beta: number): number {
  const moves = legalMoves(state, state.turn);
  if (moves.length === 0) {
    if (inCheck(state, state.turn))
      return state.turn === "w" ? -100000 - depth : 100000 + depth;
    return 0;
  }
  if (depth === 0) return evaluate(state);
  const ordered = moves.sort(
    (a, b) =>
      (VALUES[b.captured.toLowerCase()] ?? 0) - (VALUES[a.captured.toLowerCase()] ?? 0),
  );
  if (state.turn === "w") {
    let best = -Infinity;
    for (const m of ordered) {
      best = Math.max(best, search(applyMove(state, m), depth - 1, alpha, beta));
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const m of ordered) {
    best = Math.min(best, search(applyMove(state, m), depth - 1, alpha, beta));
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

const GLYPHS: Record<string, string> = {
  K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙",
  k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟",
};

export function ChessApp({ os }: AppProps) {
  const [state, setState] = useState<ChessState>(initialChess);
  const [history, setHistory] = useState<ChessState[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [playerColor, setPlayerColor] = useState<"w" | "b">("w");
  const [thinking, setThinking] = useState(false);
  const [level, setLevel] = useState(3);

  const moves = useMemo(
    () => (state.turn === playerColor ? legalMoves(state, state.turn) : []),
    [state, playerColor],
  );
  const allLegal = useMemo(() => legalMoves(state, state.turn), [state]);
  const checked = inCheck(state, state.turn);
  const gameOver = allLegal.length === 0;
  const status = gameOver
    ? checked
      ? state.turn === playerColor
        ? "Checkmate — the computer wins."
        : "Checkmate — you win!"
      : "Stalemate — it's a draw."
    : thinking
      ? "Computer is thinking…"
      : state.turn === playerColor
        ? checked
          ? "Check! Your move."
          : "Your move."
        : "Computer to move.";

  const doMove = useCallback(
    (s: ChessState, m: Move, label: string) => {
      setHistory((h) => [...h, s]);
      setLog((l) => [...l, label]);
      setState(applyMove(s, m));
      setSelected(null);
    },
    [],
  );

  useEffect(() => {
    if (state.turn === playerColor || gameOver) return;
    setThinking(true);
    const t = setTimeout(() => {
      const candidates = legalMoves(state, state.turn);
      let bestMove: Move | null = null;
      let bestScore = state.turn === "w" ? -Infinity : Infinity;
      for (const m of candidates) {
        const score = search(applyMove(state, m), level - 1, -Infinity, Infinity);
        if (state.turn === "w" ? score > bestScore : score < bestScore) {
          bestScore = score;
          bestMove = m;
        }
      }
      setThinking(false);
      if (bestMove) {
        const label = `${GLYPHS[bestMove.piece]} ${sqName(bestMove.from)}–${sqName(bestMove.to)}${bestMove.captured ? " ×" : ""}`;
        doMove(state, bestMove, label);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [state, playerColor, gameOver, level, doMove]);

  const newGame = (color: "w" | "b") => {
    setPlayerColor(color);
    setState(initialChess());
    setHistory([]);
    setLog([]);
    setSelected(null);
  };

  const undo = () => {
    if (history.length === 0 || thinking) return;
    const steps = Math.min(2, history.length);
    const target = history[history.length - steps]!;
    setHistory(history.slice(0, history.length - steps));
    setLog(log.slice(0, log.length - steps));
    setState(target);
    setSelected(null);
  };

  const targets = selected !== null ? moves.filter((m) => m.from === selected) : [];
  const capturedByWhite = state.board.filter((p) => p && !isWhite(p)).length;
  void capturedByWhite;
  const order = playerColor === "w"
    ? Array.from({ length: 64 }, (_, i) => i)
    : Array.from({ length: 64 }, (_, i) => 63 - i);

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <div className="flex min-w-0 flex-1 items-center justify-center bg-[#3a3229] p-4 dark:bg-[#211c16]">
        <div className="grid aspect-square w-[min(92%,520px)] grid-cols-8 overflow-hidden rounded-[8px] shadow-[0_24px_60px_rgba(0,0,0,0.55)] ring-1 ring-black/40">
          {order.map((i) => {
            const piece = state.board[i]!;
            const r = Math.floor(i / 8);
            const c = i % 8;
            const darkSq = (r + c) % 2 === 1;
            const isTarget = targets.some((m) => m.to === i);
            const isSelected = selected === i;
            return (
              <button
                key={i}
                type="button"
                aria-label={`${sqName(i)}${piece ? ` ${piece}` : ""}`}
                onClick={() => {
                  if (state.turn !== playerColor || gameOver) return;
                  const move = targets.find((m) => m.to === i);
                  if (move) {
                    doMove(
                      state,
                      move,
                      `${GLYPHS[move.piece]} ${sqName(move.from)}–${sqName(move.to)}${move.captured ? " ×" : ""}`,
                    );
                  } else if (piece && colorOf(piece) === playerColor) {
                    setSelected(isSelected ? null : i);
                  } else {
                    setSelected(null);
                  }
                }}
                className="relative flex aspect-square items-center justify-center"
                style={{
                  background: isSelected
                    ? "#f6d365"
                    : darkSq
                      ? "#a67c52"
                      : "#ecd9b8",
                }}
              >
                {isTarget && !piece && (
                  <span className="absolute h-[26%] w-[26%] rounded-full bg-black/22" aria-hidden />
                )}
                {isTarget && piece && (
                  <span className="absolute inset-[3%] rounded-full border-4 border-black/25" aria-hidden />
                )}
                {piece && (
                  <span
                    aria-hidden
                    className="select-none leading-none"
                    style={{
                      fontSize: "clamp(24px, 5.2vw, 44px)",
                      color: isWhite(piece) ? "#fafafa" : "#161616",
                      textShadow: isWhite(piece)
                        ? "0 1px 2px rgba(0,0,0,0.75), 0 0 2px rgba(0,0,0,0.6)"
                        : "0 1px 1px rgba(255,255,255,0.35)",
                    }}
                  >
                    {GLYPHS[piece]}
                  </span>
                )}
                {c === (playerColor === "w" ? 0 : 7) && (
                  <span className={`absolute left-1 top-0.5 text-[10px] font-semibold ${darkSq ? "text-[#ecd9b8]" : "text-[#a67c52]"}`}>
                    {8 - r}
                  </span>
                )}
                {r === (playerColor === "w" ? 7 : 0) && (
                  <span className={`absolute bottom-0.5 right-1 text-[10px] font-semibold ${darkSq ? "text-[#ecd9b8]" : "text-[#a67c52]"}`}>
                    {FILES[c]}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <aside className="mac-sidebar flex w-[218px] shrink-0 flex-col border-l border-[var(--win-border)] px-3 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="text-[16px] font-bold">Chess</p>
        <p className="mt-1 leading-snug text-[var(--win-dim)]" role="status">
          {status}
        </p>
        <div className="mt-3 flex gap-1.5">
          <button type="button" className="mac-btn flex-1 px-2 py-[5px] font-medium" onClick={() => newGame("w")}>
            New · White
          </button>
          <button type="button" className="mac-btn flex-1 px-2 py-[5px] font-medium" onClick={() => newGame("b")}>
            New · Black
          </button>
        </div>
        <button
          type="button"
          className="mac-btn mt-1.5 px-2 py-[5px] font-medium disabled:opacity-40"
          disabled={history.length === 0 || thinking}
          onClick={undo}
        >
          Take Back
        </button>
        <label className="mt-4 block">
          <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">
            Difficulty
          </span>
          <select
            aria-label="Difficulty"
            value={level}
            onChange={(e) => setLevel(Number(e.target.value))}
            className="mac-searchfield h-[30px] w-full px-2"
          >
            <option value={1}>Easy</option>
            <option value={2}>Medium</option>
            <option value={3}>Hard</option>
          </select>
        </label>
        <SidebarLabel>Moves</SidebarLabel>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {log.length === 0 && (
            <p className="px-1 text-[var(--win-dim)]">No moves yet.</p>
          )}
          {Array.from({ length: Math.ceil(log.length / 2) }).map((_, i) => (
            <p key={i} className="flex gap-2 px-1 py-0.5 tabular-nums">
              <span className="w-6 shrink-0 text-[var(--win-dim)]">{i + 1}.</span>
              <span className="flex-1">{log[i * 2]}</span>
              <span className="flex-1">{log[i * 2 + 1] ?? ""}</span>
            </p>
          ))}
        </div>
        <p className="pt-2 text-[11px] leading-relaxed text-[var(--win-dim)]">
          Full rules: castling, en passant, promotion (to queen), check and
          checkmate. {os.userName} vs. the Mac.
        </p>
      </aside>
    </div>
  );
}

// ---------- Activity Monitor ----------

export function ActivityMonitorApp({ os }: AppProps) {
  const [tab, setTab] = useState<"cpu" | "memory" | "storage">("cpu");
  const [fps, setFps] = useState(0);
  const [frameMs, setFrameMs] = useState(0);
  const [mem, setMem] = useState<{ used: number; total: number } | null>(null);

  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let raf = 0;
    let deltas: number[] = [];
    let prev = performance.now();
    const tick = (now: number) => {
      frames++;
      deltas.push(now - prev);
      prev = now;
      if (now - last >= 1000) {
        setFps(frames);
        setFrameMs(deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length));
        frames = 0;
        deltas = [];
        last = now;
        const perf = performance as Performance & {
          memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
        };
        if (perf.memory)
          setMem({ used: perf.memory.usedJSHeapSize, total: perf.memory.jsHeapSizeLimit });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const processes = os.processes ?? [];
  const totalSize = os.files.reduce((s, f) => s + f.size, 0);
  const byKind = {
    documents: os.files.filter((f) => f.kind === "file").reduce((s, f) => s + f.size, 0),
    images: os.files.filter((f) => f.kind === "image").reduce((s, f) => s + f.size, 0),
    trash: os.files
      .filter((f) => f.path.includes("/.Trash/"))
      .reduce((s, f) => s + f.size, 0),
  };

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      <div className="mac-toolbar flex items-center gap-1 px-3 py-2">
        {(
          [
            ["cpu", "CPU"],
            ["memory", "Memory"],
            ["storage", "Storage"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-[7px] px-3.5 py-1 font-medium ${
              tab === id
                ? "bg-black/14 dark:bg-white/20"
                : "hover:bg-black/6 dark:hover:bg-white/8"
            }`}
          >
            {label}
          </button>
        ))}
        <span className="flex-1" />
        <span className="tabular-nums text-[var(--win-dim)]">
          {processes.length} app{processes.length === 1 ? "" : "s"} running
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[var(--win-border)] text-left text-[11px] text-[var(--win-dim)]">
              <th className="px-4 py-2 font-medium">Process Name</th>
              <th className="px-3 py-2 font-medium">Windows</th>
              <th className="px-3 py-2 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-[var(--win-border)]">
              <td className="px-4 py-2">
                <span className="flex items-center gap-2.5">
                  <AppIcon app="finder" size={24} /> Finder
                  <span className="text-[11px] text-[var(--win-dim)]">always running</span>
                </span>
              </td>
              <td className="px-3 py-2 tabular-nums">
                {processes.find((p) => p.app === "finder")?.windows ?? 0}
              </td>
              <td className="px-3 py-2 text-right text-[var(--win-dim)]">—</td>
            </tr>
            {processes
              .filter((p) => p.app !== "finder")
              .map((p) => (
                <tr key={p.app} className="border-b border-[var(--win-border)] hover:bg-black/4 dark:hover:bg-white/4">
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2.5">
                      <AppIcon app={p.app} size={24} />
                      {p.name}
                    </span>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{p.windows}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      className="mac-btn px-3 py-[3px] text-[12px] font-medium"
                      onClick={() => os.quitApp?.(p.app)}
                    >
                      Quit
                    </button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {processes.filter((p) => p.app !== "finder").length === 0 && (
          <p className="px-4 py-6 text-center text-[var(--win-dim)]">
            No other apps are running. Open something from the Dock and it
            will show up here.
          </p>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3 border-t border-[var(--win-border)] px-4 py-3 max-sm:grid-cols-1">
        {tab === "cpu" && (
          <>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">Frame rate</p>
              <p className="text-[22px] font-bold tabular-nums">{fps} fps</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">Frame time</p>
              <p className="text-[22px] font-bold tabular-nums">{frameMs.toFixed(1)} ms</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">Processes</p>
              <p className="text-[22px] font-bold tabular-nums">{processes.length + 1}</p>
            </div>
          </>
        )}
        {tab === "memory" && (
          <>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">JS heap used</p>
              <p className="text-[22px] font-bold tabular-nums">
                {mem ? fmtSize(mem.used) : "Not reported"}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">Heap limit</p>
              <p className="text-[22px] font-bold tabular-nums">
                {mem ? fmtSize(mem.total) : "—"}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">Pressure</p>
              <p className="text-[22px] font-bold">
                {mem
                  ? mem.used / mem.total > 0.75
                    ? "High"
                    : mem.used / mem.total > 0.45
                      ? "Medium"
                      : "Low"
                  : "—"}
              </p>
            </div>
          </>
        )}
        {tab === "storage" && (
          <>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">Documents</p>
              <p className="text-[22px] font-bold tabular-nums">{fmtSize(byKind.documents)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">Photos & media</p>
              <p className="text-[22px] font-bold tabular-nums">{fmtSize(byKind.images)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--win-dim)]">Total used</p>
              <p className="text-[22px] font-bold tabular-nums">{fmtSize(totalSize)}</p>
            </div>
          </>
        )}
      </div>
      <p className="px-4 pb-2.5 text-[11px] text-[var(--win-dim)]">
        Live numbers from this browser session and the apps running in this
        desktop. Quitting a process really closes its windows.
      </p>
    </div>
  );
}

// ---------- Disk Utility ----------

export function DiskUtilityApp({ os }: AppProps) {
  const [report, setReport] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const totalSize = os.files.reduce((s, f) => s + f.size, 0);
  const trashItems = childrenOf(os.files, `${os.home}/.Trash`);

  const firstAid = () => {
    setRunning(true);
    setReport([]);
    const paths = new Set(os.files.map((f) => f.path));
    const orphans = os.files.filter((f) => {
      if (f.path === "/") return false;
      const parent = f.path.slice(0, f.path.lastIndexOf("/")) || "/";
      return !paths.has(parent);
    });
    const dupes = os.files.length - paths.size;
    const lines = [
      "Running First Aid on Mac-and-chOS HD…",
      `Checking catalog: ${os.files.length} entries found.`,
      dupes === 0
        ? "No duplicate paths. ✓"
        : `Found ${dupes} duplicate path(s). ✗`,
      orphans.length === 0
        ? "Every file has a home folder. ✓"
        : `${orphans.length} orphaned item(s): ${orphans.map((o) => o.path).join(", ")}`,
      `Trash holds ${trashItems.length} item(s), ${fmtSize(trashItems.reduce((s, f) => s + f.size, 0))}.`,
      orphans.length === 0 && dupes === 0
        ? "The volume Mac-and-chOS HD appears to be OK."
        : "First Aid found problems it can't repair automatically.",
    ];
    lines.forEach((line, i) => {
      setTimeout(() => {
        setReport((r) => [...r, line]);
        if (i === lines.length - 1) setRunning(false);
      }, 320 * (i + 1));
    });
  };

  const categories: Array<[string, number, string]> = [
    ["Documents", os.files.filter((f) => f.kind === "file" && !f.path.includes("/.Trash/")).reduce((s, f) => s + f.size, 0), "#0a84ff"],
    ["Photos & media", os.files.filter((f) => f.kind === "image").reduce((s, f) => s + f.size, 0), "#ff9f0a"],
    ["Trash", trashItems.reduce((s, f) => s + f.size, 0), "#8e8e93"],
  ];

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[228px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <SidebarLabel>Internal</SidebarLabel>
        <SidebarRow
          active
          onClick={() => {}}
          icon={<HardDrive size={16} strokeWidth={1.9} />}
          label="Mac-and-chOS HD"
        />
        <p className="px-2 pt-2 text-[11.5px] leading-relaxed text-[var(--win-dim)]">
          APFS Volume · {os.files.length} items · {fmtSize(totalSize)} used
        </p>
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 items-center justify-center rounded-[14px] bg-gradient-to-b from-[#e8e8ec] to-[#b9b9c2] text-[#48484a] shadow">
            <HardDrive size={34} strokeWidth={1.6} />
          </span>
          <div>
            <h2 className="text-[21px] font-bold leading-tight">Mac-and-chOS HD</h2>
            <p className="text-[var(--win-dim)]">
              {fmtSize(totalSize)} used · {os.files.filter((f) => f.kind !== "dir").length} files ·{" "}
              {os.files.filter((f) => f.kind === "dir").length} folders
            </p>
          </div>
        </div>

        <div className="mt-6 flex h-7 w-full overflow-hidden rounded-[8px] bg-black/10 dark:bg-white/12" role="img" aria-label="Storage breakdown">
          {categories.map(([label, size, color]) =>
            size > 0 ? (
              <span
                key={label}
                style={{
                  width: `${Math.max(2, (size / Math.max(1, totalSize)) * 100)}%`,
                  background: color,
                }}
                title={`${label}: ${fmtSize(size)}`}
              />
            ) : null,
          )}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
          {categories.map(([label, size, color]) => (
            <span key={label} className="flex items-center gap-1.5 text-[12px]">
              <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />
              {label} · {fmtSize(size)}
            </span>
          ))}
        </div>

        <div className="mt-7 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={running}
            onClick={firstAid}
            className="mac-btn mac-btn-primary px-4 py-[6px] font-semibold disabled:opacity-50"
          >
            {running ? "Running First Aid…" : "First Aid"}
          </button>
          <button
            type="button"
            disabled={trashItems.length === 0}
            className="mac-btn px-4 py-[6px] font-medium disabled:opacity-40"
            onClick={() => {
              trashItems.forEach((f) => os.deletePath(f.path));
              os.notify("Disk Utility", "Trash emptied.");
            }}
          >
            Empty Trash ({fmtSize(trashItems.reduce((s, f) => s + f.size, 0))})
          </button>
          <button
            type="button"
            className="mac-btn px-4 py-[6px] font-medium"
            onClick={() => os.openApp("timemachine")}
          >
            Back Up with Time Machine
          </button>
        </div>

        {report.length > 0 && (
          <div className="mt-5 rounded-[12px] bg-black/6 p-4 font-[ui-monospace,Menlo,monospace] text-[12.5px] leading-relaxed dark:bg-white/6">
            {report.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
            {running && (
              <p className="flex items-center gap-2 text-[var(--win-dim)]">
                <LoaderCircle size={14} className="animate-spin" /> Checking…
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Time Machine ----------

export function TimeMachineApp({ os }: AppProps) {
  const TM_DIR = `${os.home}/.TimeMachine`;
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const snapshots = childrenOf(os.files, TM_DIR)
    .filter((f) => f.name.endsWith(".json"))
    .sort((a, b) => b.name.localeCompare(a.name));

  const backup = () => {
    setBusy(true);
    const payload = {
      created: new Date().toISOString(),
      files: os.files
        .filter((f) => !f.path.startsWith(TM_DIR))
        .map((f) => ({
          path: f.path,
          kind: f.kind,
          content: f.kind === "file" ? f.content.slice(0, 20000) : "",
        })),
      settings: Object.fromEntries(
        Object.entries(os.settings).filter(
          ([k]) => !k.startsWith("app.") && k !== "wallpaperCustom",
        ),
      ),
    };
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    os.createDir(TM_DIR);
    os.writeFile(
      `${TM_DIR}/backup-${stamp}.json`,
      JSON.stringify(payload).slice(0, 195000),
    );
    // Keep the five newest snapshots.
    snapshots.slice(4).forEach((s) => os.deletePath(s.path));
    setTimeout(() => {
      setBusy(false);
      os.notify("Time Machine", "Backup complete.");
    }, 600);
  };

  const restore = (snap: VFile) => {
    try {
      const payload = JSON.parse(snap.content) as {
        files: Array<{ path: string; kind: string; content: string }>;
        settings: Record<string, string>;
      };
      setRestoring(snap.path);
      for (const f of payload.files) {
        if (f.kind === "dir") os.createDir(f.path);
      }
      for (const f of payload.files) {
        if (f.kind === "file") os.writeFile(f.path, f.content);
      }
      for (const [k, v] of Object.entries(payload.settings)) {
        os.setSetting(k, v);
      }
      setTimeout(() => {
        setRestoring(null);
        os.notify("Time Machine", "Restore complete. Your files are back.");
      }, 500);
    } catch {
      os.notify("Time Machine", "That snapshot couldn't be read.");
    }
  };

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      <div className="flex flex-col items-center px-6 pb-2 pt-7 text-center">
        <span className="flex h-[74px] w-[74px] items-center justify-center rounded-full bg-gradient-to-br from-[#0e7a63] to-[#083f34] text-white shadow-xl">
          <History size={38} strokeWidth={1.8} />
        </span>
        <h2 className="mt-3 text-[21px] font-bold">Time Machine</h2>
        <p className="mt-1 max-w-md leading-relaxed text-[var(--win-dim)]">
          Backups snapshot your files and settings on this Mac. Restore
          brings text files, folders, and settings back — photos and media
          stay where they are.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={backup}
          className="mac-btn mac-btn-primary mt-4 px-5 py-[7px] font-semibold disabled:opacity-50"
        >
          {busy ? "Backing up…" : "Back Up Now"}
        </button>
        <p className="mt-2 text-[12px] text-[var(--win-dim)]">
          {snapshots.length === 0
            ? "No backups yet."
            : `Latest backup: ${new Date(snapshots[0]!.updatedAt).toLocaleString()}`}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        {snapshots.map((snap) => (
          <div
            key={snap.path}
            className="flex items-center gap-3 border-b border-[var(--win-border)] py-3"
          >
            <History size={20} className="shrink-0 text-[#0e7a63]" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {new Date(snap.updatedAt).toLocaleString("en-US", {
                  weekday: "short", month: "short", day: "numeric",
                  hour: "numeric", minute: "2-digit",
                })}
              </p>
              <p className="text-[12px] text-[var(--win-dim)]">
                {snap.name} · {fmtSize(snap.size)}
              </p>
            </div>
            <button
              type="button"
              disabled={restoring !== null}
              className="mac-btn px-3.5 py-[5px] font-medium disabled:opacity-50"
              onClick={() => restore(snap)}
            >
              {restoring === snap.path ? "Restoring…" : "Restore"}
            </button>
            <ToolbarBtn label={`Delete backup ${snap.name}`} onClick={() => os.deletePath(snap.path)}>
              <Trash2 size={15} strokeWidth={1.9} />
            </ToolbarBtn>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Find My ----------

interface FindItem {
  id: string;
  name: string;
  place: string;
  kind: "person" | "device" | "item";
  lost: boolean;
}

export function FindMyApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ items: FindItem[] }>(os, "app.findmy.v1", {
    items: [],
  });
  const [tab, setTab] = useState<"people" | "devices" | "items">("devices");
  const [selectedId, setSelectedId] = useState<string>("this-mac");
  const [newName, setNewName] = useState("");
  const [newPlace, setNewPlace] = useState("");
  const [mapFailed, setMapFailed] = useState(false);
  const [myCoords, setMyCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locStatus, setLocStatus] = useState("");

  const useMyLocation = () => {
    if (!("geolocation" in navigator)) {
      setLocStatus("This browser doesn't offer location.");
      return;
    }
    setLocStatus("Asking your browser for location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMyCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocStatus(
          `Location from your browser · ±${Math.round(pos.coords.accuracy)} m`,
        );
        setSelectedId("this-mac");
      },
      () =>
        setLocStatus(
          "Location not shared — showing Fairbanks, approximately. Allow location in your browser to use your real position.",
        ),
      { timeout: 10000 },
    );
  };

  const thisMac: FindItem = {
    id: "this-mac",
    name: `${os.userName}'s Mac-and-chOS`,
    place: myCoords
      ? `Your browser location (${myCoords.lat.toFixed(4)}, ${myCoords.lng.toFixed(4)})`
      : "Fairbanks, Alaska (approximate)",
    kind: "device",
    lost: false,
  };
  const all = [thisMac, ...store.items];
  const shown = all.filter((i) =>
    tab === "people" ? i.kind === "person" : tab === "devices" ? i.kind === "device" : i.kind === "item",
  );
  const selected = all.find((i) => i.id === selectedId) ?? thisMac;

  const playSound = () => {
    try {
      const ctx = new AudioContext();
      [0, 0.28, 0.56, 0.84].forEach((delay) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = 1568;
        g.gain.setValueAtTime(0.16, ctx.currentTime + delay);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.24);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + delay);
        o.stop(ctx.currentTime + delay + 0.26);
      });
    } catch {
      /* audio unavailable */
    }
    os.notify("Find My", `Playing sound on ${selected.name}.`);
  };

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[272px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-[52%]">
        <div className="mb-2 flex rounded-[9px] bg-black/9 p-[2px] dark:bg-white/11">
          {(
            [
              ["people", "People"],
              ["devices", "Devices"],
              ["items", "Items"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={`flex-1 rounded-[7px] py-1 text-[12.5px] font-medium ${
                tab === id
                  ? "bg-white text-black shadow dark:bg-[#5a5a60] dark:text-white"
                  : "text-[var(--win-dim)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {shown.length === 0 && (
            <p className="px-2 py-4 leading-relaxed text-[var(--win-dim)]">
              Nothing here yet. Add {tab === "people" ? "a person" : tab === "devices" ? "a device" : "an item"} below.
            </p>
          )}
          {shown.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedId(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2.5 text-left ${
                selected.id === item.id
                  ? "bg-[var(--accent)] text-white"
                  : "hover:bg-black/5 dark:hover:bg-white/5"
              }`}
            >
              <Avatar name={item.name} size={38} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {item.name}
                  {item.lost && <span className="ml-1.5 text-[11px] font-bold text-[#ff453a]">LOST</span>}
                </span>
                <span className="block truncate text-[12px] opacity-70">{item.place}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 border-t border-[var(--win-border)] pt-2.5">
          <input
            aria-label="Name to add"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={tab === "people" ? "Person's name" : tab === "devices" ? "Device name" : "Item name"}
            className="mac-searchfield h-[28px] px-2.5 placeholder:text-[var(--win-dim)]"
          />
          <input
            aria-label="Place"
            value={newPlace}
            onChange={(e) => setNewPlace(e.target.value)}
            placeholder="Place (e.g. Home, Fairbanks)"
            className="mac-searchfield h-[28px] px-2.5 placeholder:text-[var(--win-dim)]"
          />
          <button
            type="button"
            disabled={!newName.trim()}
            className="mac-btn px-3 py-[5px] font-medium disabled:opacity-40"
            onClick={() => {
              const item: FindItem = {
                id: uid(),
                name: newName.trim(),
                place: newPlace.trim() || "Fairbanks, Alaska",
                kind: tab === "people" ? "person" : tab === "devices" ? "device" : "item",
                lost: false,
              };
              setStore((s) => ({ items: [...s.items, item] }));
              setSelectedId(item.id);
              setNewName("");
              setNewPlace("");
            }}
          >
            Add {tab === "people" ? "Person" : tab === "devices" ? "Device" : "Item"}
          </button>
          <button type="button" className="mac-btn px-3 py-[5px] font-medium" onClick={useMyLocation}>
            Use my location for this Mac
          </button>
          {locStatus && (
            <p role="status" className="px-1 text-[11px] leading-relaxed text-[var(--win-dim)]">
              {locStatus}
            </p>
          )}
          <p className="px-1 text-[11px] leading-relaxed text-[var(--win-dim)]">
            A browser desktop can't track real Apple devices, so other
            locations here are the places you set. This Mac shows Fairbanks,
            approximately, unless you share your browser location above.
          </p>
        </div>
      </aside>

      <div className="relative min-w-0 flex-1">
        {mapFailed ? (
          <div className="flex h-full flex-col">
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <img
                src={fairbanksMap}
                alt="Map of Fairbanks, Alaska"
                width={900}
                height={640}
                className="h-full w-full object-cover"
              />
              <p className="mac-menu absolute left-3 top-3 z-10 max-w-[86%] !rounded-[12px] px-3 py-2 text-[12px] leading-snug">
                The interactive map couldn't start in this browser.
                {` ${selected.name} · ${selected.place}`}
              </p>
            </div>
            <p className="px-3 py-1.5 text-[11px] text-[var(--win-dim)]">
              <a
                href="https://www.facebook.com/maps/attribution_terms"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                © OpenStreetMap contributors, Map Data Legal Notices
              </a>
            </p>
          </div>
        ) : (
          <MapViewer
            places={[
              {
                label: selected.name,
                lat: selected.id === "this-mac" && myCoords ? myCoords.lat : 64.84527,
                lng: selected.id === "this-mac" && myCoords ? myCoords.lng : -147.72213,
              },
            ]}
            center={
              selected.id === "this-mac" && myCoords
                ? myCoords
                : { lat: 64.84527, lng: -147.72213 }
            }
            zoom={11}
            baseStyle={os.dark ? "dark" : "light"}
            selectedIndex={0}
            onUnavailable={() => setMapFailed(true)}
            className="h-full w-full"
            style={{ height: "100%" }}
          />
        )}
        <div className={`mac-menu absolute left-3 z-10 w-[min(330px,88%)] !rounded-[16px] p-3.5 ${mapFailed ? "bottom-10" : "bottom-3"}`}>
          <div className="flex items-center gap-2.5">
            <Avatar name={selected.name} size={40} />
            <div className="min-w-0">
              <p className="truncate font-bold">{selected.name}</p>
              <p className="truncate text-[12px] text-[var(--win-dim)]">{selected.place}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="mac-btn flex items-center gap-1.5 px-3 py-[5px] font-medium" onClick={playSound}>
              <Volume2 size={14} /> Play Sound
            </button>
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(selected.place)}`}
              target="_blank"
              rel="noreferrer"
              className="mac-btn flex items-center gap-1.5 px-3 py-[5px] font-medium"
            >
              Directions <ExternalLink size={12} />
            </a>
            {selected.id !== "this-mac" && (
              <>
                <button
                  type="button"
                  aria-pressed={selected.lost}
                  className="mac-btn px-3 py-[5px] font-medium"
                  onClick={() =>
                    setStore((s) => ({
                      items: s.items.map((i) =>
                        i.id === selected.id ? { ...i, lost: !i.lost } : i,
                      ),
                    }))
                  }
                >
                  {selected.lost ? "Found It" : "Mark as Lost"}
                </button>
                <button
                  type="button"
                  className="mac-btn px-3 py-[5px] font-medium text-[#ff453a]"
                  onClick={() => {
                    setStore((s) => ({
                      items: s.items.filter((i) => i.id !== selected.id),
                    }));
                    setSelectedId("this-mac");
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export { AppIcon };

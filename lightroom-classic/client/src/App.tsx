import {
useCallback,
useEffect,
useMemo,
useRef,
useState,
type FocusEvent,
type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fileToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import {
DEFAULT_EDITS,
HSL_COLORS,
PRESETS,
histogramBins,
isEdited,
parseEdits,
renderEdited,
thumbFilter,
type Edits,
type HslColor,
} from "./edits";

const FIELDS = actionFields<typeof Actions>();

type Catalog = ApiResponse<typeof api, "listCatalog">;
type Photo = Catalog["photos"][number];
type Collection = Catalog["collections"][number];
type ModuleName = "library" | "develop" | "map" | "book" | "slideshow" | "print" | "web";
type Flag = Photo["flag"];
type ColorLabel = Photo["colorLabel"];

const MODULES: { id: ModuleName; label: string }[] = [
  { id: "library", label: "Library" },
  { id: "develop", label: "Develop" },
  { id: "map", label: "Map" },
  { id: "book", label: "Book" },
  { id: "slideshow", label: "Slideshow" },
  { id: "print", label: "Print" },
  { id: "web", label: "Web" },
];

const LABEL_COLORS: Record<Exclude<ColorLabel, "none">, string> = {
  red: "#b04a44",
  yellow: "#c2a93c",
  green: "#5d8a4e",
  blue: "#4a6fa5",
  purple: "#7d5ba6",
};

const HSL_DOT: Record<HslColor, string> = {
  red: "#c0392b",
  orange: "#d97b2f",
  yellow: "#c9b037",
  green: "#5d8a4e",
  aqua: "#3f9aa5",
  blue: "#4a6fa5",
  purple: "#7d5ba6",
  magenta: "#b04a8a",
};

function formatBytes(n: number): string {
  if (!n) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/* ---------- small building blocks ---------- */

function Panel({
  title,
  children,
  defaultOpen = true,
  action,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  action?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-black/60">
      <div className="flex items-center pr-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex flex-1 items-center gap-1.5 px-3 py-2 text-left text-[12px] font-semibold tracking-wide text-[#d6d6d6] hover:text-white"
        >
          <span aria-hidden className="text-[9px] text-[#8a8a8a]">{open ? "▼" : "▶"}</span>
          {title}
        </button>
        {action}
      </div>
      {open && <div className="px-3 pb-3">{children}</div>}
    </section>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  disabled,
  format,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  onCommit?: () => void;
}) {
  const shown = format ? format(value) : String(Math.round(value));
  return (
    <div className="flex items-center gap-2 py-[1px]">
      <button
        type="button"
        disabled={disabled}
        title={`Double-click to reset ${label}`}
        aria-label={`${label} (double-click to reset)`}
        onDoubleClick={() => {
          onChange(0 >= min && 0 <= max ? 0 : min);
          onCommit?.();
        }}
        className="w-[92px] shrink-0 text-left text-[11.5px] text-[#b5b5b5] disabled:opacity-40"
      >
        {label}
      </button>
      <input
        type="range"
        aria-label={label}
        className="lr-slider min-w-0 flex-1"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={() => onCommit?.()}
        onKeyUp={() => onCommit?.()}
        onBlur={() => onCommit?.()}
      />
      <input
        type="text"
        inputMode="decimal"
        aria-label={`${label} value`}
        disabled={disabled}
        key={shown}
        defaultValue={shown}
        onBlur={(e) => {
          const v = Number(e.target.value.replace("+", ""));
          if (!Number.isNaN(v)) {
            onChange(Math.max(min, Math.min(max, v)));
            onCommit?.();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className="w-11 shrink-0 rounded-[3px] bg-[#1c1c1c] px-1 py-[2px] text-right text-[11.5px] text-[#d6d6d6] tabular-nums outline-none ring-[#555] focus:ring-1 disabled:opacity-40"
      />
    </div>
  );
}

function Stars({
  rating,
  onRate,
  size = "text-[13px]",
}: {
  rating: number;
  onRate?: (r: number) => void;
  size?: string;
}) {
  return (
    <span className="inline-flex items-center" role={onRate ? "group" : undefined} aria-label={onRate ? "Star rating" : `${rating} stars`}>
      {[1, 2, 3, 4, 5].map((n) =>
        onRate ? (
          <button
            key={n}
            type="button"
            aria-label={`Rate ${n} star${n > 1 ? "s" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onRate(rating === n ? 0 : n);
            }}
            className={`${size} leading-none ${n <= rating ? "text-[#e8e8e8]" : "text-[#5a5a5a] hover:text-[#999]"}`}
          >
            ★
          </button>
        ) : (
          <span key={n} aria-hidden className={`${size} leading-none ${n <= rating ? "text-[#e8e8e8]" : "text-[#4a4a4a]"}`}>
            ★
          </span>
        ),
      )}
    </span>
  );
}

function Histogram({ bins }: { bins: { r: number[]; g: number[]; b: number[] } | null }) {
  const W = 260;
  const H = 92;
  const path = (arr: number[]) => {
    const max = Math.max(1, ...arr);
    const pts = arr.map((v, i) => {
      const x = (i / (arr.length - 1)) * W;
      const y = H - Math.sqrt(v / max) * (H - 4) - 1;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return `M0,${H} L${pts.join(" L")} L${W},${H} Z`;
  };
  return (
    <div className="overflow-hidden rounded-[3px] bg-[#171717] ring-1 ring-black">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-[92px] w-full" role="img" aria-label="RGB histogram">
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={W * f} y1={0} x2={W * f} y2={H} stroke="#2c2c2c" strokeWidth={1} />
        ))}
        {bins && (
          <>
            <path d={path(bins.r)} fill="rgba(200,70,60,0.45)" />
            <path d={path(bins.g)} fill="rgba(80,170,80,0.45)" />
            <path d={path(bins.b)} fill="rgba(70,110,200,0.5)" />
          </>
        )}
      </svg>
    </div>
  );
}

function LrButton({
  children,
  onClick,
  disabled,
  active,
  ariaLabel,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  ariaLabel?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={active !== undefined ? active : undefined}
      title={title}
      className={`rounded-[4px] px-3 py-1 text-[12px] ring-1 ring-black/70 transition-colors disabled:opacity-40 ${
        active
          ? "bg-[#5a5a5a] text-white"
          : "bg-[#3d3d3d] text-[#d6d6d6] hover:bg-[#4a4a4a] hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

interface PendingFile {
  file: File;
  url: string;
  width: number;
  height: number;
}

interface Snapshot {
  name: string;
  edits: Edits;
}

interface HistoryStep {
  label: string;
  edits: Edits;
}

export function App() {
  const queryClient = useQueryClient();
  const catalog = useQuery({ queryKey: ["catalog"], queryFn: () => api.listCatalog({}) });
  const photos = useMemo(() => catalog.data?.photos ?? [], [catalog.data]);
  const collections = useMemo(() => catalog.data?.collections ?? [], [catalog.data]);

  const [moduleName, setModuleName] = useState<ModuleName>("library");
  const [view, setView] = useState<"grid" | "loupe">("grid");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [source, setSource] = useState<{ kind: "all" | "flagged" | "recent" | "collection"; id?: number; label: string }>({
    kind: "all",
    label: "All Photographs",
  });
  const [recentIds, setRecentIds] = useState<number[]>([]);
  const [search, setSearch] = useState("");
  const [minRating, setMinRating] = useState(0);
  const [flagFilter, setFlagFilter] = useState<"all" | Flag>("all");
  const [labelFilter, setLabelFilter] = useState<"all" | ColorLabel>("all");
  const [sortBy, setSortBy] = useState<"import" | "filename" | "rating">("import");
  const [thumbSize, setThumbSize] = useState(180);
  const [mobilePanel, setMobilePanel] = useState<"left" | "right" | null>(null);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: "photo" | "collection"; id: number; label: string } | null>(null);
  const [newCollection, setNewCollection] = useState("");
  const [collectionError, setCollectionError] = useState("");
  const [snapshotName, setSnapshotName] = useState("");
  const [beforeAfter, setBeforeAfter] = useState(false);
  const [zoom, setZoom] = useState<"fit" | "100">("fit");
  const [cropTool, setCropTool] = useState(false);
  const [hslColor, setHslColor] = useState<HslColor>("red");
  const [copiedEdits, setCopiedEdits] = useState<Edits | null>(null);
  const [bins, setBins] = useState<{ r: number[]; g: number[]; b: number[] } | null>(null);
  const [loadedImg, setLoadedImg] = useState<{ id: number; img: HTMLImageElement } | null>(null);

  // Slideshow / Book / Print / Web module settings
  const [slideIndex, setSlideIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [slideSeconds, setSlideSeconds] = useState(4);
  const [showCaption, setShowCaption] = useState(true);
  const [bookPerPage, setBookPerPage] = useState(2);
  const [bookPage, setBookPage] = useState(0);
  const [printLayout, setPrintLayout] = useState(1);
  const [printPaper, setPrintPaper] = useState("4x6");
  const [printMargin, setPrintMargin] = useState(24);
  const [webTitle, setWebTitle] = useState("My Gallery");
  const [webCols, setWebCols] = useState(3);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const slideshowRef = useRef<HTMLDivElement>(null);
  const imgCacheRef = useRef(new Map<number, HTMLImageElement>());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((n) => (n === msg ? "" : n)), 4200);
  }, []);

  const invalidateCatalog = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
  }, [queryClient]);
  const updatePhoto = useMutation({
    mutationFn: (args: Parameters<typeof api.updatePhoto>[0]) => api.updatePhoto(args),
    onError: (e) => showNotice(e.message),
    onSuccess: invalidateCatalog,
  });
  const saveEditsMut = useMutation({
    mutationFn: (args: Parameters<typeof api.saveEdits>[0]) => api.saveEdits(args),
    onError: (e) => showNotice(`Couldn't save edits: ${e.message}`),
  });
  const deletePhotoMut = useMutation({
    mutationFn: (id: number) => api.deletePhoto({ id }),
    onError: (e) => showNotice(e.message),
    onSuccess: () => {
      showNotice("Photo removed from catalog.");
      invalidateCatalog();
    },
  });
  const createCollectionMut = useMutation({
    mutationFn: (name: string) => api.createCollection({ name }),
    onError: (e) => setCollectionError(e.message),
    onSuccess: () => {
      setNewCollection("");
      setCollectionError("");
      invalidateCatalog();
    },
  });
  const deleteCollectionMut = useMutation({
    mutationFn: (id: number) => api.deleteCollection({ id }),
    onError: (e) => showNotice(e.message),
    onSuccess: invalidateCatalog,
  });

  /* ----- filtering ----- */
  // Previous Import: this session's import batch, or (after a reload) the
  // photos imported on the most recent import day.
  const previousImportIds = useMemo(() => {
    if (recentIds.length > 0) return recentIds;
    if (photos.length === 0) return [];
    const latest = photos.reduce((a, b) => (a.createdAt > b.createdAt ? a : b));
    const day = new Date(latest.createdAt).toDateString();
    return photos.filter((p) => new Date(p.createdAt).toDateString() === day).map((p) => p.id);
  }, [photos, recentIds]);

  const filtered = useMemo(() => {
    let list = photos;
    if (source.kind === "flagged") list = list.filter((p) => p.flag === "pick");
    if (source.kind === "recent") list = list.filter((p) => previousImportIds.includes(p.id));
    if (source.kind === "collection") list = list.filter((p) => p.collectionId === source.id);
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((p) =>
        [p.filename, p.title, p.caption, p.keywords, p.location]
          .join(" ")
          .toLowerCase()
          .includes(q),
      );
    }
    if (minRating > 0) list = list.filter((p) => p.rating >= minRating);
    if (flagFilter !== "all") list = list.filter((p) => p.flag === flagFilter);
    if (labelFilter !== "all") list = list.filter((p) => p.colorLabel === labelFilter);
    const sorted = [...list];
    if (sortBy === "filename") sorted.sort((a, b) => a.filename.localeCompare(b.filename));
    if (sortBy === "rating") sorted.sort((a, b) => b.rating - a.rating || a.id - b.id);
    return sorted;
  }, [photos, source, previousImportIds, search, minRating, flagFilter, labelFilter, sortBy]);

  const selected: Photo | null =
    photos.find((p) => p.id === selectedId) ?? filtered[0] ?? photos[0] ?? null;

  /* ----- edits state for the selected photo ----- */
  const [edits, setEdits] = useState<Edits>(DEFAULT_EDITS);
  const editsRef = useRef(edits);
  editsRef.current = edits;
  const editsPhotoIdRef = useRef<number | null>(null);
  const [history, setHistory] = useState<HistoryStep[]>([]);
  const [historyPos, setHistoryPos] = useState(-1);

  const snapshots: Snapshot[] = useMemo(() => {
    if (!selected) return [];
    try {
      const raw = JSON.parse(selected.snapshots) as { name: string; edits: string }[];
      return raw.map((s) => ({ name: s.name, edits: parseEdits(s.edits) }));
    } catch {
      return [];
    }
  }, [selected]);

  useEffect(() => {
    if (selected && editsPhotoIdRef.current !== selected.id) {
      editsPhotoIdRef.current = selected.id;
      const initial = parseEdits(selected.edits);
      setEdits(initial);
      setHistory([{ label: "Import", edits: initial }]);
      setHistoryPos(0);
      setBeforeAfter(false);
      setCropTool(false);
    }
    if (!selected) editsPhotoIdRef.current = null;
  }, [selected]);

  const scheduleSave = useCallback(
    (photoId: number, next: Edits) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        const json = JSON.stringify(next);
        saveEditsMut.mutate({ id: photoId, edits: json });
        queryClient.setQueryData<Catalog>(["catalog"], (old) =>
          old
            ? {
                ...old,
                photos: old.photos.map((p) => (p.id === photoId ? { ...p, edits: json } : p)),
              }
            : old,
        );
      }, 500);
    },
    [queryClient, saveEditsMut],
  );

  const applyEdits = useCallback(
    (next: Edits, historyLabel?: string) => {
      setEdits(next);
      editsRef.current = next;
      const pid = editsPhotoIdRef.current;
      if (pid !== null) scheduleSave(pid, next);
      if (historyLabel) {
        setHistory((h) => {
          const base = h.slice(0, historyPos + 1);
          if (base[base.length - 1]?.label === historyLabel && JSON.stringify(base[base.length - 1]?.edits) === JSON.stringify(next)) {
            return h;
          }
          const nextHistory = [...base, { label: historyLabel, edits: next }];
          setHistoryPos(nextHistory.length - 1);
          return nextHistory;
        });
      }
    },
    [historyPos, scheduleSave],
  );

  const patchEdits = useCallback(
    (patch: Partial<Edits>, historyLabel?: string) => {
      applyEdits({ ...editsRef.current, ...patch }, historyLabel);
    },
    [applyEdits],
  );

  const commitHistory = useCallback(
    (label: string) => {
      applyEdits(editsRef.current, label);
    },
    [applyEdits],
  );

  /* ----- image loading + preview rendering ----- */
  const loadImage = useCallback(async (photo: Photo): Promise<HTMLImageElement> => {
    const cached = imgCacheRef.current.get(photo.id);
    if (cached) return cached;
    const res = await fetch(photo.url);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not load photo"));
      img.src = objectUrl;
    });
    imgCacheRef.current.set(photo.id, img);
    return img;
  }, []);

  useEffect(() => {
    if (!selected) {
      setLoadedImg(null);
      setBins(null);
      return;
    }
    let cancelled = false;
    loadImage(selected)
      .then((img) => {
        if (!cancelled) setLoadedImg({ id: selected.id, img });
      })
      .catch(() => {
        if (!cancelled) setLoadedImg(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, loadImage]);

  const showCanvas =
    selected !== null &&
    ((moduleName === "develop") || (moduleName === "library" && view === "loupe"));

  useEffect(() => {
    if (!showCanvas || !selected || !loadedImg || loadedImg.id !== selected.id) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const rendered = renderEdited(
      loadedImg.img,
      beforeAfter ? DEFAULT_EDITS : edits,
      zoom === "100" ? 2000 : 1150,
    );
    canvas.width = rendered.width;
    canvas.height = rendered.height;
    const ctx = canvas.getContext("2d");
    ctx?.drawImage(rendered, 0, 0);
    setBins(histogramBins(rendered));
  }, [showCanvas, selected, loadedImg, edits, beforeAfter, zoom]);

  // Histogram also in Library grid view (from the unedited/edited render, small)
  useEffect(() => {
    if (moduleName !== "library" || view !== "grid" || !selected || !loadedImg || loadedImg.id !== selected.id) return;
    const rendered = renderEdited(loadedImg.img, edits, 320);
    setBins(histogramBins(rendered));
  }, [moduleName, view, selected, loadedImg, edits]);

  /* ----- import ----- */
  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
      if (list.length === 0) {
        showNotice("Choose image files to import.");
        return;
      }
      const next: PendingFile[] = [];
      for (const file of list) {
        const url = URL.createObjectURL(file);
        const dims = await new Promise<{ width: number; height: number }>((resolve) => {
          const img = new Image();
          img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
          img.onerror = () => resolve({ width: 0, height: 0 });
          img.src = url;
        });
        next.push({ file, url, width: dims.width, height: dims.height });
      }
      setPending((p) => [...p, ...next]);
      setImportOpen(true);
    },
    [showNotice],
  );

  const runImport = useCallback(async () => {
    const importedIds: number[] = [];
    for (let i = 0; i < pending.length; i++) {
      const item = pending[i];
      if (!item) continue;
      setImporting(`Importing ${i + 1} of ${pending.length}: ${item.file.name}`);
      try {
        let blob: Blob = item.file;
        let width = item.width;
        let height = item.height;
        // Downscale very large files so the catalog stays responsive.
        if (item.file.size > 7 * 1024 * 1024 || Math.max(width, height) > 3600) {
          const bitmap = await createImageBitmap(item.file);
          const scale = Math.min(1, 3200 / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(bitmap.width * scale);
          canvas.height = Math.round(bitmap.height * scale);
          canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const encoded = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/jpeg", 0.9),
          );
          if (encoded) {
            blob = encoded;
            width = canvas.width;
            height = canvas.height;
          }
        }
        const { dataBase64, mimeType } = await fileToBase64(blob);
        const result = await api.importPhoto({
          filename: item.file.name,
          dataBase64,
          mimeType: blob.type || mimeType || item.file.type,
          width,
          height,
          fileSize: blob.size,
        });
        importedIds.push(result.id);
      } catch (e) {
        showNotice(`Couldn't import ${item.file.name}: ${e instanceof Error ? e.message : "unknown error"}`);
      }
    }
    setImporting("");
    setPending([]);
    setImportOpen(false);
    if (importedIds.length > 0) {
      setRecentIds(importedIds);
      setSource({ kind: "recent", label: "Previous Import" });
      const first = importedIds[0];
      if (first !== undefined) setSelectedId(first);
      setModuleName("library");
      setView("grid");
      showNotice(`Imported ${importedIds.length} photo${importedIds.length > 1 ? "s" : ""}.`);
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
    }
  }, [pending, queryClient, showNotice]);

  /* ----- export ----- */
  const downloadBlob = useCallback((blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, []);

  const exportPhoto = useCallback(
    async (format: "jpeg" | "png", quality: number, longEdge: number, suffix: string) => {
      if (!selected) return;
      try {
        const img = await loadImage(selected);
        const rendered = renderEdited(img, editsRef.current, longEdge);
        const blob = await new Promise<Blob | null>((resolve) =>
          rendered.toBlob(resolve, format === "jpeg" ? "image/jpeg" : "image/png", quality),
        );
        if (!blob) throw new Error("Export failed");
        const base = selected.filename.replace(/\.[^.]+$/, "");
        downloadBlob(blob, `${base}${suffix}.${format === "jpeg" ? "jpg" : "png"}`);
        setExportOpen(false);
        showNotice(`Exported ${base}${suffix}.${format === "jpeg" ? "jpg" : "png"}`);
      } catch (e) {
        showNotice(e instanceof Error ? e.message : "Export failed");
      }
    },
    [selected, loadImage, downloadBlob, showNotice],
  );

  const selectPhoto = useCallback((id: number) => {
    setSelectedId(id);
  }, []);

  const stepPhoto = useCallback(
    (dir: 1 | -1) => {
      if (!selected || filtered.length === 0) return;
      const idx = filtered.findIndex((p) => p.id === selected.id);
      const next = filtered[(idx + dir + filtered.length) % filtered.length];
      if (next) setSelectedId(next.id);
    },
    [selected, filtered],
  );

  /* ----- keyboard shortcuts (Lightroom's own) ----- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return;
      const key = e.key.toLowerCase();
      if (key === "g") {
        setModuleName("library");
        setView("grid");
      } else if (key === "e") {
        setModuleName("library");
        setView("loupe");
      } else if (key === "d") {
        setModuleName("develop");
      } else if (key === "arrowright") {
        stepPhoto(1);
      } else if (key === "arrowleft") {
        stepPhoto(-1);
      } else if (selected && key === "p") {
        updatePhoto.mutate({ id: selected.id, flag: "pick" });
      } else if (selected && key === "x") {
        updatePhoto.mutate({ id: selected.id, flag: "reject" });
      } else if (selected && key === "u") {
        updatePhoto.mutate({ id: selected.id, flag: "none" });
      } else if (selected && /^[0-5]$/.test(key)) {
        updatePhoto.mutate({ id: selected.id, rating: Number(key) });
      } else if (key === "\\") {
        setBeforeAfter((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, stepPhoto, updatePhoto]);

  /* ----- slideshow timer ----- */
  useEffect(() => {
    if (!playing || moduleName !== "slideshow" || filtered.length === 0) return;
    const t = window.setInterval(
      () => setSlideIndex((i) => (i + 1) % filtered.length),
      slideSeconds * 1000,
    );
    return () => window.clearInterval(t);
  }, [playing, moduleName, filtered.length, slideSeconds]);

  /* ---------- shared panel pieces ---------- */

  const editSlider = (
    label: string,
    key: keyof Edits,
    min: number,
    max: number,
    step = 1,
    format?: (v: number) => string,
  ) => (
    <Slider
      label={label}
      value={Number(edits[key])}
      min={min}
      max={max}
      step={step}
      format={format}
      disabled={!selected}
      onChange={(v) => patchEdits({ [key]: v } as Partial<Edits>)}
      onCommit={() => commitHistory(label)}
    />
  );

  const signed = (v: number) => (v > 0 ? `+${Math.round(v)}` : String(Math.round(v)));

  const navigatorPanel = (
    <Panel title="Navigator">
      {selected ? (
        <div>
          <img
            src={selected.url}
            alt={selected.filename}
            className="max-h-36 w-full rounded-[2px] object-contain bg-[#1c1c1c]"
            style={{ filter: thumbFilter(edits) }}
          />
          <div className="mt-2 flex items-center gap-2 text-[11.5px] text-[#b5b5b5]">
            <span>Zoom:</span>
            <button type="button" aria-pressed={zoom === "fit"} onClick={() => setZoom("fit")} className={zoom === "fit" ? "font-semibold text-white" : "hover:text-white"}>
              Fit
            </button>
            <button type="button" aria-pressed={zoom === "100"} onClick={() => setZoom("100")} className={zoom === "100" ? "font-semibold text-white" : "hover:text-white"}>
              1:1
            </button>
          </div>
        </div>
      ) : (
        <p className="text-[11.5px] text-[#8a8a8a]">No photo selected</p>
      )}
    </Panel>
  );

  const sourceRow = (
    label: string,
    count: number,
    active: boolean,
    onClick: () => void,
    icon = "▦",
  ) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-[3px] px-2 py-1 text-left text-[12px] ${
        active ? "bg-[#3d3d3d] text-white" : "text-[#c9c9c9] hover:bg-[#303030]"
      }`}
    >
      <span aria-hidden className="text-[10px] text-[#8a8a8a]">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      <span className="text-[#8a8a8a] tabular-nums">{count}</span>
    </button>
  );

  const collectionsPanel = (
    <Panel
      title="Collections"
      action={
        <span className="text-[11px] text-[#8a8a8a]">{collections.length}</span>
      }
    >
      <div>
        {collections.map((c: Collection) => (
          <div key={c.id} className="group flex items-center">
            <div className="flex-1">
              {sourceRow(
                c.name,
                photos.filter((p) => p.collectionId === c.id).length,
                source.kind === "collection" && source.id === c.id,
                () => {
                  setSource({ kind: "collection", id: c.id, label: c.name });
                  setMobilePanel(null);
                },
                "▤",
              )}
            </div>
            <button
              type="button"
              aria-label={`Delete collection ${c.name}`}
              title="Delete collection"
              onClick={() => setConfirmDelete({ kind: "collection", id: c.id, label: c.name })}
              className="px-1 text-[#8a8a8a] hover:text-white"
            >
              −
            </button>
          </div>
        ))}
        {collections.length === 0 && (
          <p className="px-2 py-1 text-[11.5px] text-[#8a8a8a]">No collections yet</p>
        )}
        <form
          className="mt-2 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newCollection.trim()) {
              setCollectionError("Type a collection name first.");
              return;
            }
            createCollectionMut.mutate(newCollection.trim());
          }}
        >
          <input
            {...FIELDS.createCollection.name}
            aria-label="New collection name"
            placeholder="New collection"
            value={newCollection}
            onChange={(e) => setNewCollection(e.target.value)}
            className="min-w-0 flex-1 rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] placeholder:text-[#666] focus:ring-1"
          />
          <LrButton ariaLabel="Create collection" onClick={() => {
            if (!newCollection.trim()) {
              setCollectionError("Type a collection name first.");
              return;
            }
            createCollectionMut.mutate(newCollection.trim());
          }}>
            +
          </LrButton>
        </form>
        {collectionError && <p role="alert" className="mt-1 text-[11.5px] text-[#d08a84]">{collectionError}</p>}
      </div>
    </Panel>
  );

  const catalogPanel = (
    <>
      <Panel title="Catalog">
        {sourceRow("All Photographs", photos.length, source.kind === "all", () => {
          setSource({ kind: "all", label: "All Photographs" });
          setMobilePanel(null);
        })}
        {sourceRow("Previous Import", previousImportIds.length, source.kind === "recent", () => {
          setSource({ kind: "recent", label: "Previous Import" });
          setMobilePanel(null);
        }, "◷")}
        {sourceRow("Flagged Photos", photos.filter((p) => p.flag === "pick").length, source.kind === "flagged", () => {
          setSource({ kind: "flagged", label: "Flagged Photos" });
          setMobilePanel(null);
        }, "⚑")}
      </Panel>
      <Panel title="Folders">
        {sourceRow("Imported Photos", photos.length, source.kind === "all", () => {
          setSource({ kind: "all", label: "All Photographs" });
          setMobilePanel(null);
        }, "▭")}
      </Panel>
      {collectionsPanel}
    </>
  );

  const histogramPanel = (
    <Panel title="Histogram">
      <Histogram bins={selected ? bins : null} />
      <div className="mt-1 flex justify-between text-[10.5px] text-[#8a8a8a]">
        <span>{selected ? selected.filename : "—"}</span>
        <span>
          {selected && selected.width > 0 ? `${selected.width} × ${selected.height}` : ""}
        </span>
      </div>
    </Panel>
  );

  const metadataField = (
    label: string,
    field: "title" | "caption" | "copyright" | "location",
    multiline = false,
  ) => {
    if (!selected) return null;
    const common = {
      "aria-label": label,
      defaultValue: selected[field],
      key: `${selected.id}-${field}`,
      onBlur: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (e.target.value !== selected[field]) {
          updatePhoto.mutate({ id: selected.id, [field]: e.target.value });
        }
      },
      className:
        "w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1",
    };
    return (
      <label className="mb-2 block">
        <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">{label}</span>
        {multiline ? (
          <textarea {...FIELDS.updatePhoto[field]} {...common} rows={2} />
        ) : (
          <input {...FIELDS.updatePhoto[field]} {...common} />
        )}
      </label>
    );
  };

  const metadataPanel = (
    <Panel title="Metadata">
      {selected ? (
        <div>
          <dl className="mb-2 space-y-[3px] text-[11.5px]">
            {[
              ["File Name", selected.filename],
              ["Dimensions", selected.width > 0 ? `${selected.width} × ${selected.height}` : "—"],
              ["File Size", formatBytes(selected.fileSize)],
              ["Imported", formatDate(selected.createdAt)],
              ["Edited", isEdited(edits) ? "Yes" : "No"],
            ].map(([k, v]) => (
              <div key={k} className="flex gap-2">
                <dt className="w-24 shrink-0 text-[#8a8a8a]">{k}</dt>
                <dd className="min-w-0 flex-1 truncate text-[#d6d6d6]">{v}</dd>
              </div>
            ))}
          </dl>
          {metadataField("Title", "title")}
          {metadataField("Caption", "caption", true)}
          {metadataField("Copyright", "copyright")}
          {metadataField("Location", "location")}
          <label className="block">
            <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Collection</span>
            <select
              aria-label="Collection"
              value={selected.collectionId ?? ""}
              onChange={(e) =>
                updatePhoto.mutate({
                  id: selected.id,
                  collectionId: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
            >
              <option value="">None</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <p className="text-[11.5px] text-[#8a8a8a]">No photo selected</p>
      )}
    </Panel>
  );

  const allKeywords = useMemo(() => {
    const set = new Set<string>();
    for (const p of photos) {
      for (const k of p.keywords.split(",")) {
        const t = k.trim();
        if (t) set.add(t);
      }
    }
    return [...set].sort();
  }, [photos]);

  const keywordPanel = (
    <Panel title="Keywording">
      {selected ? (
        <div>
          <label className="block">
            <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Keywords (comma separated)</span>
            <input
              {...FIELDS.updatePhoto.keywords}
              aria-label="Keywords"
              key={`${selected.id}-keywords`}
              defaultValue={selected.keywords}
              onBlur={(e) => {
                if (e.target.value !== selected.keywords) {
                  updatePhoto.mutate({ id: selected.id, keywords: e.target.value });
                }
              }}
              className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
            />
          </label>
          {allKeywords.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {allKeywords.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-label={`Add keyword ${k}`}
                  onClick={() => {
                    const current = selected.keywords.split(",").map((s) => s.trim()).filter(Boolean);
                    if (!current.includes(k)) {
                      updatePhoto.mutate({ id: selected.id, keywords: [...current, k].join(", ") });
                    }
                  }}
                  className="rounded-full bg-[#3d3d3d] px-2 py-[2px] text-[11px] text-[#d6d6d6] hover:bg-[#4a4a4a]"
                >
                  {k}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-[11.5px] text-[#8a8a8a]">No photo selected</p>
      )}
    </Panel>
  );

  /* ---------- Library panels ---------- */

  const libraryLeft = (
    <>
      {navigatorPanel}
      {catalogPanel}
      <Panel title="Publish Services">
        <button
          type="button"
          onClick={() => setExportOpen(true)}
          disabled={!selected}
          className="flex w-full items-center gap-2 rounded-[3px] px-2 py-1 text-left text-[12px] text-[#c9c9c9] hover:bg-[#303030] disabled:opacity-40"
        >
          <span aria-hidden className="text-[10px] text-[#8a8a8a]">▭</span>
          Hard Drive — Export…
        </button>
      </Panel>
    </>
  );

  const libraryRight = (
    <>
      {histogramPanel}
      <Panel title="Quick Develop">
        <label className="mb-2 block">
          <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Saved Preset</span>
          <select
            aria-label="Saved Preset"
            disabled={!selected}
            value=""
            onChange={(e) => {
              const preset = PRESETS.find((p) => p.name === e.target.value);
              if (preset) {
                applyEdits({ ...editsRef.current, ...preset.apply }, `Preset: ${preset.name}`);
                showNotice(`Applied preset ${preset.name}`);
              }
            }}
            className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1 disabled:opacity-40"
          >
            <option value="">Choose a preset…</option>
            {PRESETS.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <p className="mb-1 mt-2 text-[11px] font-semibold text-[#8a8a8a]">White Balance</p>
        {editSlider("Temp", "temp", -100, 100, 1, signed)}
        {editSlider("Tint", "tint", -100, 100, 1, signed)}
        <p className="mb-1 mt-2 text-[11px] font-semibold text-[#8a8a8a]">Tone Control</p>
        {editSlider("Exposure", "exposure", -5, 5, 0.05, (v) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)))}
        {editSlider("Contrast", "contrast", -100, 100, 1, signed)}
        {editSlider("Highlights", "highlights", -100, 100, 1, signed)}
        {editSlider("Shadows", "shadows", -100, 100, 1, signed)}
        {editSlider("Clarity", "clarity", -100, 100, 1, signed)}
        {editSlider("Vibrance", "vibrance", -100, 100, 1, signed)}
      </Panel>
      {keywordPanel}
      {metadataPanel}
    </>
  );

  /* ---------- Develop panels ---------- */

  const presetGroups = useMemo(() => {
    const groups = new Map<string, typeof PRESETS>();
    for (const p of PRESETS) {
      const arr = groups.get(p.group) ?? [];
      arr.push(p);
      groups.set(p.group, arr);
    }
    return [...groups.entries()];
  }, []);

  const developLeft = (
    <>
      {navigatorPanel}
      <Panel title="Presets">
        {presetGroups.map(([group, presets]) => (
          <div key={group} className="mb-1">
            <p className="px-2 py-[2px] text-[11px] font-semibold text-[#8a8a8a]">{group}</p>
            {presets.map((p) => (
              <button
                key={p.name}
                type="button"
                disabled={!selected}
                onClick={() => applyEdits({ ...editsRef.current, ...p.apply }, `Preset: ${p.name}`)}
                className="block w-full rounded-[3px] px-4 py-[3px] text-left text-[12px] text-[#c9c9c9] hover:bg-[#303030] hover:text-white disabled:opacity-40"
              >
                {p.name}
              </button>
            ))}
          </div>
        ))}
      </Panel>
      <Panel title="Snapshots">
        {snapshots.map((s, i) => (
          <div key={`${s.name}-${i}`} className="flex items-center">
            <button
              type="button"
              onClick={() => applyEdits(s.edits, `Snapshot: ${s.name}`)}
              className="flex-1 rounded-[3px] px-2 py-1 text-left text-[12px] text-[#c9c9c9] hover:bg-[#303030] hover:text-white"
            >
              {s.name}
            </button>
            <button
              type="button"
              aria-label={`Delete snapshot ${s.name}`}
              onClick={() => {
                if (!selected) return;
                const next = snapshots.filter((_, j) => j !== i);
                const json = JSON.stringify(next.map((x) => ({ name: x.name, edits: JSON.stringify(x.edits) })));
                saveEditsMut.mutate({ id: selected.id, edits: JSON.stringify(editsRef.current), snapshots: json });
                queryClient.setQueryData<Catalog>(["catalog"], (old) =>
                  old ? { ...old, photos: old.photos.map((p) => (p.id === selected.id ? { ...p, snapshots: json } : p)) } : old,
                );
              }}
              className="px-1 text-[#8a8a8a] hover:text-white"
            >
              −
            </button>
          </div>
        ))}
        {snapshots.length === 0 && <p className="px-2 py-1 text-[11.5px] text-[#8a8a8a]">No snapshots</p>}
        <form
          className="mt-2 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!selected) return;
            const name = snapshotName.trim() || `Snapshot ${snapshots.length + 1}`;
            const next = [...snapshots, { name, edits: editsRef.current }];
            const json = JSON.stringify(next.map((x) => ({ name: x.name, edits: JSON.stringify(x.edits) })));
            saveEditsMut.mutate({ id: selected.id, edits: JSON.stringify(editsRef.current), snapshots: json });
            queryClient.setQueryData<Catalog>(["catalog"], (old) =>
              old ? { ...old, photos: old.photos.map((p) => (p.id === selected.id ? { ...p, snapshots: json } : p)) } : old,
            );
            setSnapshotName("");
            showNotice(`Snapshot “${name}” saved.`);
          }}
        >
          <input
            aria-label="Snapshot name"
            placeholder="Snapshot name"
            value={snapshotName}
            onChange={(e) => setSnapshotName(e.target.value)}
            disabled={!selected}
            className="min-w-0 flex-1 rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] placeholder:text-[#666] focus:ring-1 disabled:opacity-40"
          />
          <LrButton ariaLabel="Create snapshot" disabled={!selected} onClick={() => {
            if (!selected) return;
            const name = snapshotName.trim() || `Snapshot ${snapshots.length + 1}`;
            const next = [...snapshots, { name, edits: editsRef.current }];
            const json = JSON.stringify(next.map((x) => ({ name: x.name, edits: JSON.stringify(x.edits) })));
            saveEditsMut.mutate({ id: selected.id, edits: JSON.stringify(editsRef.current), snapshots: json });
            queryClient.setQueryData<Catalog>(["catalog"], (old) =>
              old ? { ...old, photos: old.photos.map((p) => (p.id === selected.id ? { ...p, snapshots: json } : p)) } : old,
            );
            setSnapshotName("");
            showNotice(`Snapshot “${name}” saved.`);
          }}>
            +
          </LrButton>
        </form>
      </Panel>
      <Panel title="History">
        {history.length === 0 && <p className="px-2 py-1 text-[11.5px] text-[#8a8a8a]">No history</p>}
        <div className="flex flex-col-reverse">
          {history.map((step, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === historyPos}
              onClick={() => {
                setHistoryPos(i);
                setEdits(step.edits);
                editsRef.current = step.edits;
                if (selected) scheduleSave(selected.id, step.edits);
              }}
              className={`rounded-[3px] px-2 py-1 text-left text-[12px] ${
                i === historyPos ? "bg-[#3d3d3d] text-white" : i > historyPos ? "text-[#666]" : "text-[#c9c9c9] hover:bg-[#303030]"
              }`}
            >
              {step.label}
            </button>
          ))}
        </div>
      </Panel>
      {collectionsPanel}
      <div className="flex gap-2 p-3">
        <LrButton
          disabled={!selected}
          onClick={() => {
            setCopiedEdits(editsRef.current);
            showNotice("Develop settings copied.");
          }}
        >
          Copy…
        </LrButton>
        <LrButton
          disabled={!selected || !copiedEdits}
          onClick={() => {
            if (copiedEdits) applyEdits(copiedEdits, "Paste Settings");
          }}
        >
          Paste
        </LrButton>
      </div>
    </>
  );

  const curvePath = (() => {
    const amt = edits.curve === "medium" ? 26 : edits.curve === "strong" ? 52 : 0;
    return `M0,100 C30,${100 - 30 - amt * 0.4} 70,${amt * 0.4} 100,0`;
  })();

  const developRight = (
    <>
      {histogramPanel}
      <div className="flex items-center gap-1 border-b border-black/60 px-3 py-2">
        <button
          type="button"
          aria-pressed={cropTool}
          aria-label="Crop and straighten tool"
          title="Crop & Straighten (R)"
          disabled={!selected}
          onClick={() => setCropTool((v) => !v)}
          className={`rounded-[3px] px-2 py-1 text-[13px] disabled:opacity-40 ${cropTool ? "bg-[#5a5a5a] text-white" : "text-[#b5b5b5] hover:bg-[#383838] hover:text-white"}`}
        >
          ⛶
        </button>
        <button
          type="button"
          aria-label="Rotate left"
          title="Rotate Left"
          disabled={!selected}
          onClick={() => patchEdits({ rotate90: (edits.rotate90 + 270) % 360 }, "Rotate Left")}
          className="rounded-[3px] px-2 py-1 text-[13px] text-[#b5b5b5] hover:bg-[#383838] hover:text-white disabled:opacity-40"
        >
          ⟲
        </button>
        <button
          type="button"
          aria-label="Rotate right"
          title="Rotate Right"
          disabled={!selected}
          onClick={() => patchEdits({ rotate90: (edits.rotate90 + 90) % 360 }, "Rotate Right")}
          className="rounded-[3px] px-2 py-1 text-[13px] text-[#b5b5b5] hover:bg-[#383838] hover:text-white disabled:opacity-40"
        >
          ⟳
        </button>
        <span className="flex-1" />
        <button
          type="button"
          aria-pressed={beforeAfter}
          onClick={() => setBeforeAfter((v) => !v)}
          disabled={!selected}
          className={`rounded-[3px] px-2 py-1 text-[11.5px] disabled:opacity-40 ${beforeAfter ? "bg-[#5a5a5a] text-white" : "text-[#b5b5b5] hover:bg-[#383838] hover:text-white"}`}
        >
          Before / After
        </button>
      </div>
      {cropTool && (
        <Panel title="Crop & Straighten">
          <label className="mb-2 block">
            <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Aspect</span>
            <select
              aria-label="Crop aspect"
              value={edits.cropAspect}
              disabled={!selected}
              onChange={(e) => patchEdits({ cropAspect: e.target.value }, "Crop Aspect")}
              className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
            >
              <option value="original">Original</option>
              <option value="1:1">1 × 1</option>
              <option value="4:5">4 × 5</option>
              <option value="5:4">5 × 4</option>
              <option value="3:2">3 × 2</option>
              <option value="2:3">2 × 3</option>
              <option value="16:9">16 × 9</option>
              <option value="9:16">9 × 16</option>
            </select>
          </label>
          {editSlider("Angle", "angle", -45, 45, 0.1, (v) => v.toFixed(1))}
          <div className="mt-2 flex gap-2">
            <LrButton onClick={() => patchEdits({ flipH: !edits.flipH }, "Flip Horizontal")}>Flip Horizontal</LrButton>
            <LrButton onClick={() => patchEdits({ flipV: !edits.flipV }, "Flip Vertical")}>Flip Vertical</LrButton>
          </div>
        </Panel>
      )}
      <Panel title="Basic">
        <div className="mb-2 flex items-center gap-2 text-[12px]">
          <span className="w-[92px] text-[#b5b5b5]">Treatment:</span>
          <button
            type="button"
            aria-pressed={edits.treatment === "color"}
            disabled={!selected}
            onClick={() => patchEdits({ treatment: "color" }, "Treatment: Color")}
            className={edits.treatment === "color" ? "font-semibold text-white" : "text-[#8a8a8a] hover:text-white"}
          >
            Color
          </button>
          <button
            type="button"
            aria-pressed={edits.treatment === "bw"}
            disabled={!selected}
            onClick={() => patchEdits({ treatment: "bw" }, "Treatment: Black & White")}
            className={edits.treatment === "bw" ? "font-semibold text-white" : "text-[#8a8a8a] hover:text-white"}
          >
            Black &amp; White
          </button>
        </div>
        <p className="mb-1 text-[11px] font-semibold text-[#8a8a8a]">WB</p>
        {editSlider("Temp", "temp", -100, 100, 1, signed)}
        {editSlider("Tint", "tint", -100, 100, 1, signed)}
        <p className="mb-1 mt-2 text-[11px] font-semibold text-[#8a8a8a]">Tone</p>
        {editSlider("Exposure", "exposure", -5, 5, 0.05, (v) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)))}
        {editSlider("Contrast", "contrast", -100, 100, 1, signed)}
        {editSlider("Highlights", "highlights", -100, 100, 1, signed)}
        {editSlider("Shadows", "shadows", -100, 100, 1, signed)}
        {editSlider("Whites", "whites", -100, 100, 1, signed)}
        {editSlider("Blacks", "blacks", -100, 100, 1, signed)}
        <p className="mb-1 mt-2 text-[11px] font-semibold text-[#8a8a8a]">Presence</p>
        {editSlider("Texture", "texture", -100, 100, 1, signed)}
        {editSlider("Clarity", "clarity", -100, 100, 1, signed)}
        {editSlider("Dehaze", "dehaze", -100, 100, 1, signed)}
        {editSlider("Vibrance", "vibrance", -100, 100, 1, signed)}
        {editSlider("Saturation", "saturation", -100, 100, 1, signed)}
      </Panel>
      <Panel title="Tone Curve" defaultOpen={false}>
        <div className="overflow-hidden rounded-[3px] bg-[#1c1c1c] ring-1 ring-black">
          <svg viewBox="0 0 100 100" className="block h-36 w-full" role="img" aria-label="Tone curve graph">
            {[25, 50, 75].map((p) => (
              <g key={p} stroke="#2c2c2c">
                <line x1={p} y1={0} x2={p} y2={100} />
                <line x1={0} y1={p} x2={100} y2={p} />
              </g>
            ))}
            <line x1={0} y1={100} x2={100} y2={0} stroke="#3d3d3d" strokeDasharray="3 3" />
            <path d={curvePath} fill="none" stroke="#e0e0e0" strokeWidth={1.6} />
          </svg>
        </div>
        <label className="mt-2 block">
          <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Point Curve</span>
          <select
            aria-label="Point Curve"
            value={edits.curve}
            disabled={!selected}
            onChange={(e) => patchEdits({ curve: e.target.value as Edits["curve"] }, "Point Curve")}
            className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
          >
            <option value="linear">Linear</option>
            <option value="medium">Medium Contrast</option>
            <option value="strong">Strong Contrast</option>
          </select>
        </label>
      </Panel>
      <Panel title="HSL / Color" defaultOpen={false}>
        <div className="mb-2 flex items-center gap-1" role="group" aria-label="HSL color">
          {HSL_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`${c} adjustments`}
              aria-pressed={hslColor === c}
              onClick={() => setHslColor(c)}
              className={`h-5 w-5 rounded-full ring-2 ${hslColor === c ? "ring-white" : "ring-black/60"}`}
              style={{ backgroundColor: HSL_DOT[c] }}
            />
          ))}
          <span className="ml-1 text-[11.5px] capitalize text-[#b5b5b5]">{hslColor}</span>
        </div>
        {(["h", "s", "l"] as const).map((band) => (
          <Slider
            key={band}
            label={band === "h" ? "Hue" : band === "s" ? "Saturation" : "Luminance"}
            value={edits.hsl[hslColor][band]}
            min={-100}
            max={100}
            format={signed}
            disabled={!selected}
            onChange={(v) =>
              patchEdits({
                hsl: {
                  ...editsRef.current.hsl,
                  [hslColor]: { ...editsRef.current.hsl[hslColor], [band]: v },
                },
              })
            }
            onCommit={() => commitHistory(`${hslColor} ${band === "h" ? "Hue" : band === "s" ? "Saturation" : "Luminance"}`)}
          />
        ))}
      </Panel>
      <Panel title="Color Grading" defaultOpen={false}>
        <p className="mb-1 text-[11px] font-semibold text-[#8a8a8a]">Shadows</p>
        {editSlider("Hue", "gradeShadowHue", 0, 360)}
        {editSlider("Saturation", "gradeShadowSat", 0, 100)}
        <p className="mb-1 mt-2 text-[11px] font-semibold text-[#8a8a8a]">Midtones</p>
        {editSlider("Hue", "gradeMidHue", 0, 360)}
        {editSlider("Saturation", "gradeMidSat", 0, 100)}
        <p className="mb-1 mt-2 text-[11px] font-semibold text-[#8a8a8a]">Highlights</p>
        {editSlider("Hue", "gradeHighHue", 0, 360)}
        {editSlider("Saturation", "gradeHighSat", 0, 100)}
      </Panel>
      <Panel title="Detail" defaultOpen={false}>
        <p className="mb-1 text-[11px] font-semibold text-[#8a8a8a]">Sharpening</p>
        {editSlider("Amount", "sharpen", 0, 150)}
        <p className="mb-1 mt-2 text-[11px] font-semibold text-[#8a8a8a]">Noise Reduction</p>
        {editSlider("Luminance", "noise", 0, 100)}
      </Panel>
      <Panel title="Lens Corrections" defaultOpen={false}>
        {editSlider("Vignetting", "lensVignette", -100, 100, 1, signed)}
      </Panel>
      <Panel title="Transform" defaultOpen={false}>
        {editSlider("Straighten", "angle", -45, 45, 0.1, (v) => v.toFixed(1))}
        <div className="mt-2 flex flex-wrap gap-2">
          <LrButton disabled={!selected} onClick={() => patchEdits({ rotate90: (edits.rotate90 + 270) % 360 }, "Rotate Left")}>Rotate Left</LrButton>
          <LrButton disabled={!selected} onClick={() => patchEdits({ rotate90: (edits.rotate90 + 90) % 360 }, "Rotate Right")}>Rotate Right</LrButton>
          <LrButton disabled={!selected} onClick={() => patchEdits({ flipH: !edits.flipH }, "Flip Horizontal")}>Flip Horizontal</LrButton>
          <LrButton disabled={!selected} onClick={() => patchEdits({ flipV: !edits.flipV }, "Flip Vertical")}>Flip Vertical</LrButton>
        </div>
      </Panel>
      <Panel title="Effects" defaultOpen={false}>
        <p className="mb-1 text-[11px] font-semibold text-[#8a8a8a]">Post-Crop Vignetting</p>
        {editSlider("Amount", "vignette", -100, 100, 1, signed)}
        <p className="mb-1 mt-2 text-[11px] font-semibold text-[#8a8a8a]">Grain</p>
        {editSlider("Amount", "grain", 0, 100)}
      </Panel>
      <Panel title="Calibration" defaultOpen={false}>
        {editSlider("Red Primary Hue", "calibRedHue", -100, 100, 1, signed)}
        {editSlider("Green Primary Hue", "calibGreenHue", -100, 100, 1, signed)}
        {editSlider("Blue Primary Hue", "calibBlueHue", -100, 100, 1, signed)}
      </Panel>
      <div className="flex justify-end p-3">
        <LrButton
          disabled={!selected}
          onClick={() => applyEdits({ ...DEFAULT_EDITS, hsl: parseEdits("{}").hsl }, "Reset Settings")}
        >
          Reset
        </LrButton>
      </div>
    </>
  );

  /* ---------- other modules ---------- */

  const renderCollage = useCallback(
    async (
      list: Photo[],
      cols: number,
      cellW: number,
      cellH: number,
      gap: number,
      bg: string,
    ): Promise<Blob | null> => {
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const canvas = document.createElement("canvas");
      canvas.width = cols * cellW + gap * (cols + 1);
      canvas.height = rows * cellH + gap * (rows + 1);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < list.length; i++) {
        const photo = list[i];
        if (!photo) continue;
        const img = await loadImage(photo);
        const rendered = renderEdited(img, parseEdits(photo.edits), Math.max(cellW, cellH));
        const x = gap + (i % cols) * (cellW + gap);
        const y = gap + Math.floor(i / cols) * (cellH + gap);
        const scale = Math.max(cellW / rendered.width, cellH / rendered.height);
        const dw = rendered.width * scale;
        const dh = rendered.height * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, cellW, cellH);
        ctx.clip();
        ctx.drawImage(rendered, x + (cellW - dw) / 2, y + (cellH - dh) / 2, dw, dh);
        ctx.restore();
      }
      return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    },
    [loadImage],
  );

  const otherLeft = (
    <>
      {navigatorPanel}
      {catalogPanel}
    </>
  );

  const mapGroups = useMemo(() => {
    const groups = new Map<string, Photo[]>();
    for (const p of filtered) {
      const key = p.location.trim() || "No location";
      const arr = groups.get(key) ?? [];
      arr.push(p);
      groups.set(key, arr);
    }
    return [...groups.entries()];
  }, [filtered]);

  const rightForModule = (): ReactNode => {
    switch (moduleName) {
      case "library":
        return libraryRight;
      case "develop":
        return developRight;
      case "map":
        return (
          <>
            {histogramPanel}
            <Panel title="Location">
              {selected ? (
                <div>
                  <p className="mb-2 text-[11.5px] text-[#8a8a8a]">
                    Tag where <span className="text-[#d6d6d6]">{selected.filename}</span> was taken;
                    photos group by place in the Map module.
                  </p>
                  {metadataField("Location", "location")}
                </div>
              ) : (
                <p className="text-[11.5px] text-[#8a8a8a]">No photo selected</p>
              )}
            </Panel>
            {metadataPanel}
          </>
        );
      case "book": {
        const pageCount = Math.max(1, Math.ceil(filtered.length / (bookPerPage * 2)));
        return (
          <>
            <Panel title="Book Settings">
              <label className="mb-2 block">
                <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Photos per page</span>
                <select
                  aria-label="Photos per page"
                  value={bookPerPage}
                  onChange={(e) => {
                    setBookPerPage(Number(e.target.value));
                    setBookPage(0);
                  }}
                  className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                >
                  {[1, 2, 4].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <p className="text-[11.5px] text-[#8a8a8a]">
                Spread {bookPage + 1} of {pageCount} · {filtered.length} photos
              </p>
              <div className="mt-2 flex gap-2">
                <LrButton disabled={bookPage === 0} onClick={() => setBookPage((p) => Math.max(0, p - 1))}>Previous</LrButton>
                <LrButton disabled={bookPage >= pageCount - 1} onClick={() => setBookPage((p) => Math.min(pageCount - 1, p + 1))}>Next</LrButton>
              </div>
            </Panel>
            <Panel title="Export Book">
              <LrButton
                disabled={filtered.length === 0}
                onClick={async () => {
                  const spread = filtered.slice(bookPage * bookPerPage * 2, (bookPage + 1) * bookPerPage * 2);
                  const blob = await renderCollage(spread, bookPerPage, 700, 520, 28, "#f4f1ea");
                  if (blob) downloadBlob(blob, `book-spread-${bookPage + 1}.jpg`);
                }}
              >
                Export This Spread…
              </LrButton>
            </Panel>
          </>
        );
      }
      case "slideshow":
        return (
          <>
            <Panel title="Playback">
              <label className="mb-2 block">
                <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Slide duration (seconds)</span>
                <select
                  aria-label="Slide duration"
                  value={slideSeconds}
                  onChange={(e) => setSlideSeconds(Number(e.target.value))}
                  className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                >
                  {[2, 3, 4, 6, 10].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-[12px] text-[#c9c9c9]">
                <input
                  type="checkbox"
                  checked={showCaption}
                  onChange={(e) => setShowCaption(e.target.checked)}
                  className="h-4 w-4 accent-[#8a8a8a]"
                />
                Show caption
              </label>
              <div className="mt-3 flex gap-2">
                <LrButton
                  disabled={filtered.length === 0}
                  onClick={() => setPlaying((v) => !v)}
                >
                  {playing ? "Pause" : "Play"}
                </LrButton>
                <LrButton
                  disabled={filtered.length === 0}
                  onClick={() => {
                    void slideshowRef.current?.requestFullscreen?.().catch(() => undefined);
                    setPlaying(true);
                  }}
                >
                  Full Screen
                </LrButton>
              </div>
            </Panel>
          </>
        );
      case "print":
        return (
          <>
            <Panel title="Layout">
              <label className="mb-2 block">
                <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Photos per sheet</span>
                <select
                  aria-label="Photos per sheet"
                  value={printLayout}
                  onChange={(e) => setPrintLayout(Number(e.target.value))}
                  className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                >
                  {[1, 2, 4, 6, 9].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="mb-2 block">
                <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Paper</span>
                <select
                  aria-label="Paper size"
                  value={printPaper}
                  onChange={(e) => setPrintPaper(e.target.value)}
                  className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                >
                  <option value="4x6">4 × 6 in</option>
                  <option value="5x7">5 × 7 in</option>
                  <option value="8x10">8 × 10 in</option>
                  <option value="a4">A4</option>
                </select>
              </label>
              <Slider label="Margins" value={printMargin} min={0} max={80} onChange={setPrintMargin} />
            </Panel>
            <Panel title="Print Job">
              <LrButton
                disabled={filtered.length === 0}
                onClick={async () => {
                  const cols = printLayout === 1 ? 1 : printLayout === 2 ? 1 : printLayout === 4 ? 2 : 3;
                  const blob = await renderCollage(
                    filtered.slice(0, printLayout),
                    cols,
                    800,
                    600,
                    Math.max(4, printMargin),
                    "#ffffff",
                  );
                  if (blob) downloadBlob(blob, `print-sheet-${printPaper}.jpg`);
                }}
              >
                Export Sheet…
              </LrButton>
              <p className="mt-2 text-[11.5px] text-[#8a8a8a]">
                Exports the sheet as a JPEG you can print from any photo app.
              </p>
            </Panel>
          </>
        );
      case "web":
        return (
          <>
            <Panel title="Site Info">
              <label className="block">
                <span className="mb-[2px] block text-[11px] text-[#8a8a8a]">Gallery Title</span>
                <input
                  aria-label="Gallery Title"
                  value={webTitle}
                  onChange={(e) => setWebTitle(e.target.value)}
                  className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1 text-[12px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                />
              </label>
            </Panel>
            <Panel title="Layout">
              <Slider label="Columns" value={webCols} min={2} max={5} onChange={setWebCols} />
            </Panel>
            <Panel title="Export">
              <LrButton
                disabled={filtered.length === 0}
                onClick={async () => {
                  showNotice("Building gallery…");
                  const items: string[] = [];
                  for (const photo of filtered.slice(0, 30)) {
                    const img = await loadImage(photo);
                    const rendered = renderEdited(img, parseEdits(photo.edits), 900);
                    const dataUrl = rendered.toDataURL("image/jpeg", 0.85);
                    const caption = (photo.title || photo.filename).replace(/</g, "&lt;");
                    items.push(`<figure><img src="${dataUrl}" alt="${caption}"><figcaption>${caption}</figcaption></figure>`);
                  }
                  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${webTitle.replace(/</g, "&lt;")}</title><style>body{font-family:system-ui;background:#111;color:#eee;margin:24px}h1{font-weight:600}.grid{display:grid;grid-template-columns:repeat(${webCols},1fr);gap:12px}figure{margin:0}img{width:100%;height:100%;object-fit:cover;display:block}figcaption{font-size:12px;color:#999;padding:4px 0}</style></head><body><h1>${webTitle.replace(/</g, "&lt;")}</h1><div class="grid">${items.join("")}</div></body></html>`;
                  downloadBlob(new Blob([html], { type: "text/html" }), "gallery.html");
                  showNotice("Gallery exported.");
                }}
              >
                Export Gallery…
              </LrButton>
            </Panel>
          </>
        );
    }
  };

  /* ---------- center stage ---------- */

  const emptyStage = (message: string, action?: ReactNode) => (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-[15px] text-[#b5b5b5]">{message}</p>
      {action}
    </div>
  );

  const thumbCell = (photo: Photo) => {
    const isSel = selected?.id === photo.id;
    const pEdits = photo.id === selected?.id ? edits : parseEdits(photo.edits);
    return (
      <div
        key={photo.id}
        className={`group relative cursor-pointer rounded-[3px] p-2 pb-1 ${
          isSel ? "bg-[#3a3a3a] ring-1 ring-[#d6d6d6]" : "hover:bg-[#2b2b2b]"
        }`}
        onClick={() => selectPhoto(photo.id)}
        onDoubleClick={() => {
          selectPhoto(photo.id);
          setView("loupe");
        }}
        role="button"
        tabIndex={0}
        aria-label={`Select ${photo.filename}`}
        aria-pressed={isSel}
        onKeyDown={(e) => {
          if (e.key === "Enter") selectPhoto(photo.id);
        }}
      >
        {photo.colorLabel !== "none" && (
          <span
            aria-hidden
            className="absolute inset-x-2 top-1 h-[3px] rounded"
            style={{ backgroundColor: LABEL_COLORS[photo.colorLabel] }}
          />
        )}
        <div className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-[#1c1c1c]">
          <img
            src={photo.url}
            alt={photo.filename}
            loading="lazy"
            className="max-h-full max-w-full object-contain"
            style={{ filter: thumbFilter(pEdits), opacity: photo.flag === "reject" ? 0.45 : 1 }}
          />
        </div>
        <div className="mt-1 flex items-center gap-1 text-[10.5px] text-[#9a9a9a]">
          {photo.flag === "pick" && <span aria-label="Flagged as pick" className="text-[#e8e8e8]">⚑</span>}
          {photo.flag === "reject" && <span aria-label="Flagged as reject" className="text-[#b04a44]">⚑</span>}
          <span className="min-w-0 flex-1 truncate">{photo.filename}</span>
          {isEdited(pEdits) && <span aria-label="Edited" title="Edited" className="text-[#8a8a8a]">✎</span>}
        </div>
        <div className="flex items-center justify-between">
          <Stars rating={photo.rating} size="text-[11px]" />
          <span className="text-[10px] text-[#666]">{photo.width > 0 ? `${photo.width}×${photo.height}` : ""}</span>
        </div>
      </div>
    );
  };

  const filterBar = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-black/60 bg-[#2b2b2b] px-3 py-1.5 text-[11.5px]">
      <span className="font-semibold text-[#b5b5b5]">Library Filter:</span>
      <input
        aria-label="Filter by text"
        placeholder="Text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-32 rounded-[3px] bg-[#1c1c1c] px-2 py-[3px] text-[12px] text-[#e0e0e0] outline-none ring-[#555] placeholder:text-[#666] focus:ring-1"
      />
      <span className="flex items-center gap-1" role="group" aria-label="Filter by rating">
        <span className="text-[#8a8a8a]">Rating ≥</span>
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={minRating === n}
            aria-label={n === 0 ? "Any rating" : `${n} stars and up`}
            onClick={() => setMinRating(n)}
            className={`px-[3px] ${minRating === n ? "font-semibold text-white" : "text-[#8a8a8a] hover:text-white"}`}
          >
            {n === 0 ? "Any" : `${n}★`}
          </button>
        ))}
      </span>
      <span className="flex items-center gap-1" role="group" aria-label="Filter by flag">
        {(["all", "pick", "reject"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={flagFilter === f}
            onClick={() => setFlagFilter(f)}
            className={`rounded-[3px] px-1.5 py-[2px] capitalize ${flagFilter === f ? "bg-[#4a4a4a] text-white" : "text-[#8a8a8a] hover:text-white"}`}
          >
            {f === "all" ? "All flags" : f === "pick" ? "⚑ Pick" : "⚑ Reject"}
          </button>
        ))}
      </span>
      <span className="flex items-center gap-1" role="group" aria-label="Filter by color label">
        {(Object.keys(LABEL_COLORS) as (keyof typeof LABEL_COLORS)[]).map((label) => (
          <button
            key={label}
            type="button"
            aria-label={`Filter ${label} label`}
            aria-pressed={labelFilter === label}
            onClick={() => setLabelFilter(labelFilter === label ? "all" : label)}
            className={`h-3.5 w-3.5 rounded-[2px] ring-2 ${labelFilter === label ? "ring-white" : "ring-black/50"}`}
            style={{ backgroundColor: LABEL_COLORS[label] }}
          />
        ))}
      </span>
      {(search || minRating > 0 || flagFilter !== "all" || labelFilter !== "all") && (
        <button
          type="button"
          onClick={() => {
            setSearch("");
            setMinRating(0);
            setFlagFilter("all");
            setLabelFilter("all");
          }}
          className="text-[#b5b5b5] underline hover:text-white"
        >
          Clear filter
        </button>
      )}
    </div>
  );

  const loupeStage = (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="lr-scroll flex min-h-0 flex-1 items-center justify-center overflow-auto p-3">
        {selected ? (
          loadedImg && loadedImg.id === selected.id ? (
            <canvas
              ref={previewCanvasRef}
              aria-label={`${selected.filename} preview`}
              className={zoom === "fit" ? "max-h-full max-w-full shadow-[0_2px_18px_rgba(0,0,0,0.7)]" : "max-w-none shadow-[0_2px_18px_rgba(0,0,0,0.7)]"}
              style={cropTool ? { outline: "1px dashed #d6d6d6", outlineOffset: "-14px" } : undefined}
            />
          ) : (
            <img
              src={selected.url}
              alt={selected.filename}
              className="max-h-full max-w-full object-contain"
              style={{ filter: thumbFilter(edits) }}
            />
          )
        ) : null}
      </div>
      {selected && (
        <div className="pointer-events-none absolute left-4 top-3 text-[11.5px] text-[#d6d6d6] [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
          <div className="font-semibold">{selected.filename}</div>
          <div className="text-[#b5b5b5]">
            {selected.width > 0 ? `${selected.width} × ${selected.height}` : ""}{" "}
            {beforeAfter ? "· Before" : isEdited(edits) ? "· Edited" : ""}
          </div>
        </div>
      )}
    </div>
  );

  const centerStage = (): ReactNode => {
    if (catalog.isPending) return emptyStage("Opening catalog…");
    if (catalog.isError)
      return emptyStage("The catalog couldn't be opened.", (
        <LrButton onClick={() => void catalog.refetch()}>Try Again</LrButton>
      ));
    if (photos.length === 0) {
      return emptyStage(
        "No photos in this catalog yet. Import photos to get started.",
        <div className="flex flex-col items-center gap-2">
          <LrButton onClick={() => fileInputRef.current?.click()}>Import Photos…</LrButton>
          <p className="text-[11.5px] text-[#8a8a8a]">or drag and drop image files here</p>
        </div>,
      );
    }
    if (filtered.length === 0) {
      return emptyStage(`No photos in ${source.label} match the current filter.`, (
        <LrButton
          onClick={() => {
            setSearch("");
            setMinRating(0);
            setFlagFilter("all");
            setLabelFilter("all");
            setSource({ kind: "all", label: "All Photographs" });
          }}
        >
          Show All Photographs
        </LrButton>
      ));
    }
    switch (moduleName) {
      case "library":
        return view === "grid" ? (
          <div className="lr-scroll h-full overflow-y-auto p-2">
            <div
              className="grid gap-1"
              style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))` }}
            >
              {filtered.map(thumbCell)}
            </div>
          </div>
        ) : (
          loupeStage
        );
      case "develop":
        return loupeStage;
      case "map":
        return (
          <div className="lr-scroll h-full overflow-y-auto p-4">
            {mapGroups.map(([place, list]) => (
              <div key={place} className="mb-5">
                <h2 className="mb-2 flex items-baseline gap-2 text-[13px] font-semibold text-[#e0e0e0]">
                  <span aria-hidden className="text-[#8a8a8a]">◎</span> {place}
                  <span className="text-[11px] font-normal text-[#8a8a8a]">{list.length} photos</span>
                </h2>
                <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-5">
                  {list.map(thumbCell)}
                </div>
              </div>
            ))}
          </div>
        );
      case "book": {
        const spread = filtered.slice(bookPage * bookPerPage * 2, (bookPage + 1) * bookPerPage * 2);
        const leftPage = spread.slice(0, bookPerPage);
        const rightPage = spread.slice(bookPerPage);
        const page = (list: Photo[], label: string) => (
          <div className="flex min-h-0 flex-1 flex-col bg-[#f4f1ea] p-3 shadow-[0_2px_16px_rgba(0,0,0,0.6)]">
            <div
              className="grid min-h-0 flex-1 gap-2"
              style={{ gridTemplateColumns: bookPerPage === 4 ? "1fr 1fr" : "1fr" }}
            >
              {list.map((p) => (
                <button key={p.id} type="button" aria-label={`Select ${p.filename}`} onClick={() => selectPhoto(p.id)} className="min-h-0 overflow-hidden">
                  <img src={p.url} alt={p.filename} className="h-full w-full object-cover" style={{ filter: thumbFilter(parseEdits(p.edits)) }} />
                </button>
              ))}
              {list.length === 0 && <div className="flex items-center justify-center text-[12px] text-[#999]">Blank page</div>}
            </div>
            <p className="pt-2 text-center text-[10.5px] text-[#999]">{label}</p>
          </div>
        );
        return (
          <div className="flex h-full gap-1 p-3 sm:p-5">
            {page(leftPage, String(bookPage * 2 + 1))}
            {page(rightPage, String(bookPage * 2 + 2))}
          </div>
        );
      }
      case "slideshow": {
        const slide = filtered[Math.min(slideIndex, filtered.length - 1)];
        return (
          <div ref={slideshowRef} className="relative flex h-full flex-col bg-black">
            <div className="flex min-h-0 flex-1 items-center justify-center p-3">
              {slide && (
                <img
                  key={slide.id}
                  src={slide.url}
                  alt={slide.filename}
                  className="lr-fade max-h-full max-w-full object-contain"
                  style={{ filter: thumbFilter(parseEdits(slide.edits)) }}
                />
              )}
            </div>
            {slide && showCaption && (
              <p className="pb-3 text-center text-[13px] text-[#d6d6d6]">
                {slide.title || slide.filename}
                {slide.caption ? <span className="text-[#8a8a8a]"> — {slide.caption}</span> : null}
              </p>
            )}
            <div className="flex items-center justify-center gap-2 pb-3">
              <LrButton ariaLabel="Previous slide" onClick={() => setSlideIndex((i) => (i - 1 + filtered.length) % filtered.length)}>‹</LrButton>
              <LrButton onClick={() => setPlaying((v) => !v)}>{playing ? "Pause" : "Play"}</LrButton>
              <LrButton ariaLabel="Next slide" onClick={() => setSlideIndex((i) => (i + 1) % filtered.length)}>›</LrButton>
              <span className="text-[11.5px] text-[#8a8a8a]">
                {Math.min(slideIndex + 1, filtered.length)} / {filtered.length}
              </span>
            </div>
          </div>
        );
      }
      case "print": {
        const sheet = filtered.slice(0, printLayout);
        const cols = printLayout === 1 ? 1 : printLayout === 2 ? 1 : printLayout === 4 ? 2 : 3;
        const aspect = printPaper === "4x6" ? "3/2" : printPaper === "5x7" ? "7/5" : printPaper === "8x10" ? "5/4" : "297/210";
        return (
          <div className="flex h-full items-center justify-center p-4">
            <div
              className="grid max-h-full w-full max-w-[760px] bg-white shadow-[0_2px_18px_rgba(0,0,0,0.7)]"
              style={{
                aspectRatio: aspect,
                gridTemplateColumns: `repeat(${cols}, 1fr)`,
                gap: printMargin / 3,
                padding: printMargin / 2,
              }}
            >
              {sheet.map((p) => (
                <button key={p.id} type="button" aria-label={`Select ${p.filename}`} onClick={() => selectPhoto(p.id)} className="min-h-0 overflow-hidden">
                  <img src={p.url} alt={p.filename} className="h-full w-full object-cover" style={{ filter: thumbFilter(parseEdits(p.edits)) }} />
                </button>
              ))}
            </div>
          </div>
        );
      }
      case "web":
        return (
          <div className="lr-scroll h-full overflow-y-auto bg-[#141414] p-5">
            <h2 className="mb-1 text-[22px] font-semibold text-[#f0f0f0]">{webTitle || "Gallery"}</h2>
            <p className="mb-4 text-[12px] text-[#8a8a8a]">{filtered.length} photos</p>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${webCols}, 1fr)` }}>
              {filtered.map((p) => (
                <figure key={p.id} className="m-0">
                  <button type="button" aria-label={`Select ${p.filename}`} onClick={() => selectPhoto(p.id)} className="block w-full">
                    <img src={p.url} alt={p.filename} loading="lazy" className="aspect-[4/3] w-full object-cover" style={{ filter: thumbFilter(parseEdits(p.edits)) }} />
                  </button>
                  <figcaption className="py-1 text-[11px] text-[#8a8a8a]">{p.title || p.filename}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        );
    }
  };

  const [exportFormat, setExportFormat] = useState<"jpeg" | "png">("jpeg");
  const [exportQuality, setExportQuality] = useState(90);
  const [exportLongEdge, setExportLongEdge] = useState(3000);
  const [exportSuffix, setExportSuffix] = useState("-Edit");

  const leftPanel =
    moduleName === "library" ? libraryLeft : moduleName === "develop" ? developLeft : otherLeft;

  return (
    <div
      className="flex h-[100dvh] flex-col overflow-hidden bg-[#1a1a1a] text-[#c9c9c9]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void addFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        aria-label="Choose photos to import"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Top panel: identity plate + module picker */}
      <header className="pt-safe shrink-0 bg-[#333] shadow-[0_1px_0_rgba(0,0,0,0.8)]">
        <div className="flex items-end gap-3 px-3 pt-2 sm:px-4">
          <div className="min-w-0 flex-1 pb-1.5">
            <div className="truncate text-[15px] font-semibold tracking-wide text-[#e8e8e8]">
              Lightroom Classic
            </div>
            <div className="truncate text-[10.5px] text-[#8a8a8a]">
              Catalog.lrcat — {source.label}
            </div>
          </div>
          <nav aria-label="Modules" className="lr-scroll hidden overflow-x-auto md:block">
            <div className="flex items-end gap-4 pb-1.5">
              {MODULES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={moduleName === m.id}
                  onClick={() => {
                    setModuleName(m.id);
                    setMobilePanel(null);
                  }}
                  className={`whitespace-nowrap text-[13.5px] ${
                    moduleName === m.id
                      ? "font-bold text-white"
                      : "text-[#9a9a9a] hover:text-[#e0e0e0]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </nav>
        </div>
        <nav aria-label="Modules" className="lr-scroll overflow-x-auto md:hidden">
          <div className="flex items-end gap-4 px-3 pb-1.5">
            {MODULES.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={moduleName === m.id}
                onClick={() => {
                  setModuleName(m.id);
                  setMobilePanel(null);
                }}
                className={`whitespace-nowrap py-1 text-[13.5px] ${
                  moduleName === m.id ? "font-bold text-white" : "text-[#9a9a9a]"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      {/* Main row: left panels / center / right panels */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {mobilePanel && (
          <button
            type="button"
            aria-label="Close panel"
            className="absolute inset-0 z-30 bg-black/50 lg:hidden"
            onClick={() => setMobilePanel(null)}
          />
        )}
        <aside
          aria-label="Left panels"
          className={`lr-scroll absolute inset-y-0 left-0 z-40 w-[272px] shrink-0 overflow-y-auto bg-[#262626] shadow-[1px_0_0_rgba(0,0,0,0.8)] transition-transform lg:static lg:w-[238px] lg:translate-x-0 ${
            mobilePanel === "left" ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {leftPanel}
        </aside>

        <main className="flex min-w-0 flex-1 flex-col bg-[#1e1e1e]">
          {moduleName === "library" && filterBar}
          <div className="min-h-0 flex-1">{centerStage()}</div>

          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-black/70 bg-[#2b2b2b] px-3 py-1.5 text-[11.5px]">
            <button
              type="button"
              aria-label="Show left panel"
              onClick={() => setMobilePanel(mobilePanel === "left" ? null : "left")}
              className="rounded-[3px] px-1.5 py-1 text-[#b5b5b5] hover:bg-[#383838] hover:text-white lg:hidden"
            >
              ◧
            </button>
            {moduleName === "library" && (
              <span className="flex items-center gap-1" role="group" aria-label="Library view">
                <button
                  type="button"
                  aria-pressed={view === "grid"}
                  title="Grid View (G)"
                  onClick={() => setView("grid")}
                  className={`rounded-[3px] px-2 py-1 ${view === "grid" ? "bg-[#4a4a4a] text-white" : "text-[#b5b5b5] hover:text-white"}`}
                >
                  ▦ Grid
                </button>
                <button
                  type="button"
                  aria-pressed={view === "loupe"}
                  title="Loupe View (E)"
                  onClick={() => setView("loupe")}
                  className={`rounded-[3px] px-2 py-1 ${view === "loupe" ? "bg-[#4a4a4a] text-white" : "text-[#b5b5b5] hover:text-white"}`}
                >
                  ▢ Loupe
                </button>
              </span>
            )}
            {selected && (
              <>
                <Stars
                  rating={selected.rating}
                  onRate={(r) => updatePhoto.mutate({ id: selected.id, rating: r })}
                />
                <span className="flex items-center gap-1" role="group" aria-label="Flag">
                  <button
                    type="button"
                    aria-pressed={selected.flag === "pick"}
                    title="Flag as Pick (P)"
                    onClick={() =>
                      updatePhoto.mutate({ id: selected.id, flag: selected.flag === "pick" ? "none" : "pick" })
                    }
                    className={`rounded-[3px] px-1.5 py-1 ${selected.flag === "pick" ? "bg-[#4a4a4a] text-white" : "text-[#8a8a8a] hover:text-white"}`}
                  >
                    ⚑ Pick
                  </button>
                  <button
                    type="button"
                    aria-pressed={selected.flag === "reject"}
                    title="Flag as Reject (X)"
                    onClick={() =>
                      updatePhoto.mutate({ id: selected.id, flag: selected.flag === "reject" ? "none" : "reject" })
                    }
                    className={`rounded-[3px] px-1.5 py-1 ${selected.flag === "reject" ? "bg-[#4a4a4a] text-[#e0a49e]" : "text-[#8a8a8a] hover:text-white"}`}
                  >
                    ⚑ Reject
                  </button>
                </span>
                <span className="flex items-center gap-1" role="group" aria-label="Color label">
                  {(Object.keys(LABEL_COLORS) as (keyof typeof LABEL_COLORS)[]).map((label) => (
                    <button
                      key={label}
                      type="button"
                      aria-label={`${label} label`}
                      aria-pressed={selected.colorLabel === label}
                      onClick={() =>
                        updatePhoto.mutate({
                          id: selected.id,
                          colorLabel: selected.colorLabel === label ? "none" : label,
                        })
                      }
                      className={`h-4 w-4 rounded-[2px] ring-2 ${selected.colorLabel === label ? "ring-white" : "ring-black/50"}`}
                      style={{ backgroundColor: LABEL_COLORS[label] }}
                    />
                  ))}
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmDelete({ kind: "photo", id: selected.id, label: selected.filename })}
                  className="rounded-[3px] px-1.5 py-1 text-[#8a8a8a] hover:bg-[#383838] hover:text-[#e0a49e]"
                >
                  Remove Photo
                </button>
              </>
            )}
            <span className="flex-1" />
            {moduleName === "library" && view === "grid" && (
              <span className="flex items-center gap-2">
                <label htmlFor="thumb-size" className="text-[#8a8a8a]">Thumbnails</label>
                <input
                  id="thumb-size"
                  type="range"
                  aria-label="Thumbnail size"
                  className="lr-slider w-24"
                  min={110}
                  max={320}
                  step={10}
                  value={thumbSize}
                  onChange={(e) => setThumbSize(Number(e.target.value))}
                />
              </span>
            )}
            {moduleName === "library" && (
              <label className="flex items-center gap-1.5">
                <span className="text-[#8a8a8a]">Sort:</span>
                <select
                  aria-label="Sort photos"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="rounded-[3px] bg-[#1c1c1c] px-1.5 py-1 text-[11.5px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                >
                  <option value="import">Import Order</option>
                  <option value="filename">File Name</option>
                  <option value="rating">Rating</option>
                </select>
              </label>
            )}
            <button
              type="button"
              aria-label="Show right panel"
              onClick={() => setMobilePanel(mobilePanel === "right" ? null : "right")}
              className="rounded-[3px] px-1.5 py-1 text-[#b5b5b5] hover:bg-[#383838] hover:text-white lg:hidden"
            >
              ◨
            </button>
          </div>
        </main>

        <aside
          aria-label="Right panels"
          className={`lr-scroll absolute inset-y-0 right-0 z-40 w-[300px] shrink-0 overflow-y-auto bg-[#262626] shadow-[-1px_0_0_rgba(0,0,0,0.8)] transition-transform lg:static lg:w-[302px] lg:translate-x-0 ${
            mobilePanel === "right" ? "translate-x-0" : "translate-x-full"
          }`}
        >
          {rightForModule()}
        </aside>
      </div>

      {/* Filmstrip */}
      <footer className="pb-safe shrink-0 border-t border-black bg-[#262626]">
        <div className="flex items-stretch">
          <div className="flex shrink-0 flex-col justify-center gap-1.5 px-3 py-2">
            <LrButton onClick={() => fileInputRef.current?.click()}>Import…</LrButton>
            <LrButton disabled={!selected} onClick={() => setExportOpen(true)}>Export…</LrButton>
          </div>
          <div className="lr-scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1 py-2" aria-label="Filmstrip">
            {filtered.map((photo) => {
              const isSel = selected?.id === photo.id;
              const pEdits = photo.id === selected?.id ? edits : parseEdits(photo.edits);
              return (
                <button
                  key={photo.id}
                  type="button"
                  aria-label={`Filmstrip ${photo.filename}`}
                  aria-pressed={isSel}
                  onClick={() => selectPhoto(photo.id)}
                  onDoubleClick={() => {
                    selectPhoto(photo.id);
                    setModuleName("develop");
                  }}
                  className={`relative shrink-0 rounded-[2px] p-[3px] ${
                    isSel ? "bg-[#4a4a4a] ring-1 ring-[#d6d6d6]" : "hover:bg-[#333]"
                  }`}
                >
                  {photo.colorLabel !== "none" && (
                    <span
                      aria-hidden
                      className="absolute inset-x-[3px] top-[1px] h-[3px] rounded"
                      style={{ backgroundColor: LABEL_COLORS[photo.colorLabel] }}
                    />
                  )}
                  <img
                    src={photo.url}
                    alt=""
                    loading="lazy"
                    className="h-[54px] w-[76px] object-cover"
                    style={{ filter: thumbFilter(pEdits), opacity: photo.flag === "reject" ? 0.45 : 1 }}
                  />
                  <span className="mt-[2px] flex items-center justify-between text-[9px] leading-none text-[#9a9a9a]">
                    <span>{photo.flag === "pick" ? "⚑" : photo.flag === "reject" ? "⚑" : ""}</span>
                    <span aria-hidden>{"★".repeat(photo.rating)}</span>
                  </span>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <p className="px-2 text-[11.5px] text-[#8a8a8a]">
                {photos.length === 0 ? "Import photos to fill the filmstrip" : "No photos match the filter"}
              </p>
            )}
          </div>
          <div className="hidden shrink-0 flex-col items-end justify-center px-3 py-2 text-[11px] text-[#8a8a8a] sm:flex">
            <span className="max-w-[180px] truncate text-[#b5b5b5]">{selected?.filename ?? ""}</span>
            <span>
              {filtered.length} of {photos.length} photos shown
            </span>
          </div>
        </div>
      </footer>

      {notice && (
        <div
          role="status"
          className="fixed bottom-32 left-1/2 z-[60] -translate-x-1/2 rounded-[4px] bg-[#3d3d3d] px-4 py-2 text-[12.5px] text-white shadow-[0_4px_18px_rgba(0,0,0,0.7)] ring-1 ring-black"
        >
          {notice}
        </div>
      )}

      {/* Import dialog */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="Import Photos">
          <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-[6px] bg-[#2e2e2e] shadow-[0_10px_40px_rgba(0,0,0,0.8)] ring-1 ring-black">
            <div className="flex items-center gap-3 border-b border-black/60 px-4 py-3">
              <h2 className="flex-1 text-[15px] font-semibold text-white">Import Photos</h2>
              <span className="text-[12px] text-[#8a8a8a]">From: This device</span>
              <span className="text-[12px] text-[#8a8a8a]">To: Catalog.lrcat</span>
            </div>
            <div className="lr-scroll min-h-0 flex-1 overflow-y-auto p-4">
              {pending.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-[#b5b5b5]">No photos chosen.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {pending.map((item, i) => (
                    <figure key={`${item.file.name}-${i}`} className="m-0 rounded-[3px] bg-[#262626] p-1.5">
                      <img src={item.url} alt={item.file.name} className="aspect-[4/3] w-full object-cover" />
                      <figcaption className="truncate pt-1 text-[10.5px] text-[#9a9a9a]">
                        {item.file.name}
                        {item.width > 0 ? ` · ${item.width}×${item.height}` : ""}
                      </figcaption>
                      <button
                        type="button"
                        aria-label={`Remove ${item.file.name} from import`}
                        onClick={() => setPending((p) => p.filter((_, j) => j !== i))}
                        className="text-[11px] text-[#8a8a8a] underline hover:text-white"
                      >
                        Remove
                      </button>
                    </figure>
                  ))}
                </div>
              )}
              {importing && <p role="status" className="mt-3 text-[12.5px] text-[#d6d6d6]">{importing}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-black/60 px-4 py-3">
              <LrButton onClick={() => fileInputRef.current?.click()}>Add More…</LrButton>
              <span className="flex-1" />
              <LrButton
                disabled={importing !== ""}
                onClick={() => {
                  setPending([]);
                  setImportOpen(false);
                }}
              >
                Cancel
              </LrButton>
              <button
                type="button"
                disabled={pending.length === 0 || importing !== ""}
                onClick={() => void runImport()}
                className="rounded-[4px] bg-[#5a5a5a] px-5 py-1.5 text-[13px] font-semibold text-white ring-1 ring-black/70 hover:bg-[#6a6a6a] disabled:opacity-40"
              >
                Import {pending.length > 0 ? `${pending.length} ` : ""}Photo{pending.length === 1 ? "" : "s"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export dialog */}
      {exportOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="Export One File">
          <div className="w-full max-w-md rounded-[6px] bg-[#2e2e2e] shadow-[0_10px_40px_rgba(0,0,0,0.8)] ring-1 ring-black">
            <div className="border-b border-black/60 px-4 py-3">
              <h2 className="text-[15px] font-semibold text-white">Export One File</h2>
              <p className="text-[11.5px] text-[#8a8a8a]">{selected.filename} with current Develop settings</p>
            </div>
            <div className="space-y-3 px-4 py-3">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-[#8a8a8a]">File Settings — Image Format</span>
                <select
                  aria-label="Image Format"
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as "jpeg" | "png")}
                  className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1.5 text-[12.5px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                >
                  <option value="jpeg">JPEG</option>
                  <option value="png">PNG</option>
                </select>
              </label>
              {exportFormat === "jpeg" && (
                <Slider label="Quality" value={exportQuality} min={10} max={100} onChange={setExportQuality} />
              )}
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-[#8a8a8a]">Image Sizing — Long Edge</span>
                <select
                  aria-label="Long Edge"
                  value={exportLongEdge}
                  onChange={(e) => setExportLongEdge(Number(e.target.value))}
                  className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1.5 text-[12.5px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                >
                  <option value={1200}>1200 px</option>
                  <option value={2048}>2048 px</option>
                  <option value={3000}>3000 px</option>
                  <option value={6000}>Full size (up to 6000 px)</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-[#8a8a8a]">File Naming — Suffix</span>
                <input
                  aria-label="Filename suffix"
                  value={exportSuffix}
                  onChange={(e) => setExportSuffix(e.target.value)}
                  className="w-full rounded-[3px] bg-[#1c1c1c] px-2 py-1.5 text-[12.5px] text-[#e0e0e0] outline-none ring-[#555] focus:ring-1"
                />
              </label>
            </div>
            <div className="flex items-center gap-2 border-t border-black/60 px-4 py-3">
              <span className="flex-1" />
              <LrButton onClick={() => setExportOpen(false)}>Cancel</LrButton>
              <button
                type="button"
                onClick={() => void exportPhoto(exportFormat, exportQuality / 100, exportLongEdge, exportSuffix)}
                className="rounded-[4px] bg-[#5a5a5a] px-5 py-1.5 text-[13px] font-semibold text-white ring-1 ring-black/70 hover:bg-[#6a6a6a]"
              >
                Export
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3" role="alertdialog" aria-modal="true" aria-label="Confirm removal">
          <div className="w-full max-w-sm rounded-[6px] bg-[#2e2e2e] p-4 shadow-[0_10px_40px_rgba(0,0,0,0.8)] ring-1 ring-black">
            <h2 className="text-[14.5px] font-semibold text-white">
              {confirmDelete.kind === "photo"
                ? `Remove “${confirmDelete.label}” from the catalog?`
                : `Delete collection “${confirmDelete.label}”?`}
            </h2>
            <p className="mt-1 text-[12.5px] text-[#b5b5b5]">
              {confirmDelete.kind === "photo"
                ? "The photo and its edits will be deleted from this catalog."
                : "Photos in it stay in the catalog, unassigned."}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <LrButton onClick={() => setConfirmDelete(null)}>Cancel</LrButton>
              <button
                type="button"
                onClick={() => {
                  if (confirmDelete.kind === "photo") {
                    deletePhotoMut.mutate(confirmDelete.id);
                    if (selectedId === confirmDelete.id) setSelectedId(null);
                  } else {
                    deleteCollectionMut.mutate(confirmDelete.id);
                    if (source.kind === "collection" && source.id === confirmDelete.id) {
                      setSource({ kind: "all", label: "All Photographs" });
                    }
                  }
                  setConfirmDelete(null);
                }}
                className="rounded-[4px] bg-[#7a3b36] px-4 py-1.5 text-[12.5px] font-semibold text-white ring-1 ring-black/70 hover:bg-[#8a453f]"
              >
                {confirmDelete.kind === "photo" ? "Remove" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

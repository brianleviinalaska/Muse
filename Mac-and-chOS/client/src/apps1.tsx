// Finder, Terminal, TextEdit, and Notes.

import {
useEffect,
useMemo,
useRef,
useState,
type KeyboardEvent,
type MouseEvent,
type ReactNode,
} from "react";
import {
ArrowDownCircle,
ChevronLeft,
ChevronRight,
FilePlus2,
FileText,
FolderPlus,
HardDrive,
House,
Image as ImageIcon,
LayoutGrid,
List,
Monitor,
Music,
NotebookPen,
Search,
SquarePen,
Trash2,
} from "lucide-react";
import {
APPS,
AppIcon,
INSTALLED_APPS,
MIRRORED_COLORS,
MIRRORED_SYMBOLS,
MirroredIcon,
MirroredContextMenu,
mirroredHostLabel,
downloadSyncScript,
makeMirroredApp,
isMacAndChOSApp,
parseAppsImport,
FileGlyph,
childrenOf,
fileAt,
fmtSize,
joinPath,
nameOf,
parentOf,
prettyPath,
uniquePath,
type AppProps,
type MirroredApp,
type OS,
type VFile,
} from "./os";

export function ToolbarBtn({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-[28px] w-[30px] items-center justify-center rounded-[6px] text-[var(--win-dim)] transition hover:bg-black/8 hover:text-[var(--win-text)] active:bg-black/14 disabled:opacity-28 dark:hover:bg-white/10 dark:active:bg-white/16"
    >
      {children}
    </button>
  );
}

/**
 * Mirror Brian's real Mac apps into Mac-and-chOS: one-step import of
 * the sync script's file, the script download itself, and manual add.
 * A browser space cannot scan his Mac directly — the UI says so.
 */
export function MirroredAppsControls({
  os,
  dark = false,
}: {
  os: OS;
  dark?: boolean;
}) {
  const [mode, setMode] = useState<"none" | "add" | "import">("none");
  const [name, setName] = useState("");
  const [color, setColor] = useState(MIRRORED_COLORS[2]!);
  const [symbol, setSymbol] = useState("");
  const [message, setMessage] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const btn = dark
    ? "rounded-full bg-white/22 px-3.5 py-1.5 text-[12.5px] font-semibold text-white backdrop-blur-xl transition hover:bg-white/35"
    : "mac-btn px-3 py-[5px] text-[12.5px] font-medium";
  const panel = dark
    ? "mx-auto mt-3 max-w-md rounded-[16px] bg-white/16 p-4 text-left text-white backdrop-blur-xl"
    : "mb-3 rounded-[12px] bg-black/5 p-3.5 dark:bg-white/8";
  const field = dark
    ? "h-[32px] w-full rounded-[8px] bg-white/20 px-2.5 text-white outline-none placeholder-white/60"
    : "mac-searchfield h-[32px] w-full px-2.5";

  const doImport = async (file: File) => {
    try {
      const list = parseAppsImport(await file.text());
      if (list.length === 0) {
        setMessage("No apps found in that file. Run “Sync My Mac Apps” on your Mac first, then import Mac-and-chOS-Apps.json.");
        return;
      }
      const added = os.addMirroredApps(list, "import");
      setMessage(
        added > 0
          ? `Mirrored ${added} app${added === 1 ? "" : "s"} from your Mac. They are in Launchpad, Applications, and Spotlight — not the Dock.`
          : "Those apps are already here — nothing new to mirror.",
      );
      os.notify("Applications", added > 0 ? `${added} apps mirrored from your Mac.` : "No new apps to mirror.");
    } catch {
      setMessage("That file could not be read. Import the Mac-and-chOS-Apps.json file from your Desktop.");
    }
  };

  return (
    <div className={dark ? "mb-10 text-center" : "mb-3"}>
      <div className={`flex flex-wrap gap-2 ${dark ? "justify-center" : ""}`}>
        <button type="button" className={btn} onClick={() => setMode(mode === "import" ? "none" : "import")}>
          Mirror apps from my Mac
        </button>
        <button type="button" className={btn} onClick={() => setMode(mode === "add" ? "none" : "add")}>
          Add app from my Mac
        </button>
        {os.mirroredApps.length > 0 && (
          <span className={`self-center text-[12px] ${dark ? "text-white/80" : "text-[var(--win-dim)]"}`}>
            {os.mirroredApps.length} mirrored from your Mac
            {os.localMacApps ? " · synced automatically from this Mac" : ""}
          </span>
        )}
      </div>
      {mode === "import" && (
        <div className={panel}>
          <p className="font-semibold">Auto-mirror your Mac's apps</p>
          <p className={`mt-1 leading-relaxed ${dark ? "text-white/85" : "text-[var(--win-dim)]"}`}>
            {os.localMacApps
              ? "This standalone Mac-and-chOS is running on your Mac, so your real apps from /Applications, ~/Applications, and /System/Applications appear here automatically — and clicking one opens it in a window on this Mac-and-chOS desktop, with a live view of the real app. The import below is only a fallback."
              : "The Muse space can't scan your physical Mac's Applications folders. Run this one script on your Mac and it lists every app for you — then import the file here and they all appear at once. (The standalone version on your Mac syncs automatically.)"}
          </p>
          <ol className={`mt-2 list-decimal space-y-1 pl-5 leading-relaxed ${dark ? "text-white/85" : "text-[var(--win-dim)]"}`}>
            <li>Download “Sync My Mac Apps.command”.</li>
            <li>On your Mac, right-click it and choose Open (if macOS blocks it, run <span className="font-mono">chmod +x</span> on it in Terminal first).</li>
            <li>It writes Mac-and-chOS-Apps.json to your Desktop. Import that file below.</li>
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={downloadSyncScript}>
              Download sync script
            </button>
            <button type="button" className={btn} onClick={() => fileRef.current?.click()}>
              Import apps file
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.txt,application/json,text/plain"
            aria-label="Import apps file from your Mac"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void doImport(file);
              e.target.value = "";
            }}
          />
        </div>
      )}
      {mode === "add" && (
        <form
          className={panel}
          onSubmit={(e) => {
            e.preventDefault();
            const clean = name.trim();
            if (!clean) {
              setMessage("Type the app's name as it appears on your Mac.");
              return;
            }
            if (isMacAndChOSApp(clean)) {
              setMessage(
                "Mac-and-chOS itself stays out of here — its app and logo go on your real computer's Dock, not inside Mac-and-chOS.",
              );
              return;
            }
            const added = os.addMirroredApps([{ name: clean, color, symbol }], "manual");
            setMessage(
              added > 0
                ? `“${clean}” is now in Launchpad, Applications, and Spotlight — not the Dock.`
                : `“${clean}” is already here.`,
            );
            if (added > 0) setName("");
          }}
        >
          <p className="font-semibold">Add an app from your Mac</p>
          <div className="mt-2.5 flex items-center gap-3">
            <MirroredIcon app={makeMirroredApp(name || "App", "manual", { color, symbol })} size={52} />
            <input
              aria-label="App name from your Mac"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="App name, e.g. ProPresenter"
              className={field}
            />
          </div>
          <p className={`mt-3 text-[11px] font-semibold uppercase tracking-wide ${dark ? "text-white/70" : "text-[var(--win-dim)]"}`}>Icon color</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {MIRRORED_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Icon color ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full ${color === c ? "ring-2 ring-white ring-offset-2 ring-offset-transparent" : ""}`}
                style={{ background: c }}
              />
            ))}
          </div>
          <p className={`mt-3 text-[11px] font-semibold uppercase tracking-wide ${dark ? "text-white/70" : "text-[var(--win-dim)]"}`}>Icon symbol</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {MIRRORED_SYMBOLS.map((sym) => (
              <button
                key={sym || "letter"}
                type="button"
                aria-label={sym ? `Icon symbol ${sym}` : "Icon symbol first letter"}
                aria-pressed={symbol === sym}
                onClick={() => setSymbol(sym)}
                className={`${btn} min-w-9 ${symbol === sym ? "outline outline-2 outline-current" : ""}`}
              >
                {sym || "Aa"}
              </button>
            ))}
          </div>
          <button type="submit" className={`${btn} mt-3.5`}>
            Add app
          </button>
        </form>
      )}
      {message && (
        <p role="status" className={`mt-2.5 leading-relaxed ${dark ? "text-white" : ""}`}>
          {message}
        </p>
      )}
    </div>
  );
}

interface MenuState {
  x: number;
  y: number;
  file: VFile;
}

export function FinderApp({ os, win }: AppProps) {
  const start = win.payloadPath ?? (win.app === "trash" ? `${os.home}/.Trash` : os.home);
  const [cwd, setCwd] = useState(start);
  const [history, setHistory] = useState<string[]>([start]);
  const [histIdx, setHistIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [mirroredMenu, setMirroredMenu] = useState<{ app: MirroredApp; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");

  const navigate = (path: string) => {
    setCwd(path);
    setSelected(null);
    setQuery("");
    const next = [...history.slice(0, histIdx + 1), path];
    setHistory(next);
    setHistIdx(next.length - 1);
  };
  const goHist = (delta: number) => {
    const idx = histIdx + delta;
    const path = history[idx];
    if (!path) return;
    setHistIdx(idx);
    setCwd(path);
    setSelected(null);
  };

  const isApps = cwd === "/Applications";
  const items = useMemo(() => {
    const all = childrenOf(os.files, cwd).filter(
      (f) => f.name !== ".Trash" || cwd === os.home,
    );
    const visible = cwd === os.home ? all.filter((f) => f.name !== ".Trash") : all;
    if (!query.trim()) return visible;
    const q = query.toLowerCase();
    return os.files.filter(
      (f) =>
        f.path.startsWith(cwd === "/" ? "/" : cwd + "/") &&
        f.name.toLowerCase().includes(q) &&
        !f.path.includes("/.Trash"),
    );
  }, [os.files, cwd, query]);

  const openItem = (f: VFile) => {
    if (f.kind === "dir") navigate(f.path);
    else os.openFile(f.path);
  };

  const newFolder = () => {
    const path = uniquePath(os.files, cwd, "untitled folder");
    os.createDir(path);
    setSelected(path);
    setRenaming(path);
    setRenameText(nameOf(path));
  };
  const newFile = () => {
    const path = uniquePath(os.files, cwd, "untitled.txt");
    os.writeFile(path, "");
    setSelected(path);
    setRenaming(path);
    setRenameText(nameOf(path));
  };
  const commitRename = () => {
    if (!renaming) return;
    const name = renameText.trim().replace(/\//g, "-");
    if (name && name !== nameOf(renaming)) {
      const to = joinPath(parentOf(renaming), name);
      if (!fileAt(os.files, to)) {
        os.movePath(renaming, to);
        setSelected(to);
      }
    }
    setRenaming(null);
  };

  const sidebar: Array<{ label: string; path: string; icon: ReactNode }> = [
    { label: os.userName, path: os.home, icon: <House size={16} strokeWidth={1.9} /> },
    { label: "Desktop", path: `${os.home}/Desktop`, icon: <Monitor size={16} strokeWidth={1.9} /> },
    { label: "Documents", path: `${os.home}/Documents`, icon: <FileText size={16} strokeWidth={1.9} /> },
    { label: "Downloads", path: `${os.home}/Downloads`, icon: <ArrowDownCircle size={16} strokeWidth={1.9} /> },
    { label: "Pictures", path: `${os.home}/Pictures`, icon: <ImageIcon size={16} strokeWidth={1.9} /> },
    { label: "Music", path: `${os.home}/Music`, icon: <Music size={16} strokeWidth={1.9} /> },
    { label: "Notes", path: `${os.home}/Notes`, icon: <NotebookPen size={16} strokeWidth={1.9} /> },
    { label: "Applications", path: "/Applications", icon: <LayoutGrid size={16} strokeWidth={1.9} /> },
    { label: "Trash", path: `${os.home}/.Trash`, icon: <Trash2 size={16} strokeWidth={1.9} /> },
  ];

  const onItemContext = (e: MouseEvent, f: VFile) => {
    e.preventDefault();
    e.stopPropagation();
    setSelected(f.path);
    setMenu({ x: e.clientX, y: e.clientY, file: f });
  };

  const inTrash = cwd === `${os.home}/.Trash`;
  const totalSize = os.files.reduce((s, f) => s + f.size, 0);

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]" onClick={() => setMenu(null)}>
      {/* Sidebar */}
      <aside className="mac-sidebar hidden w-[184px] shrink-0 flex-col gap-px overflow-y-auto border-r border-[var(--win-border)] px-2.5 py-3 sm:flex">
        <p className="px-2 pb-1.5 text-[11px] font-semibold text-[var(--win-dim)]">Favorites</p>
        {sidebar.map((s) => (
          <button
            key={s.path}
            type="button"
            onClick={() => navigate(s.path)}
            className={`flex h-[28px] items-center gap-2 rounded-[6px] px-2 text-left ${
              cwd === s.path
                ? "bg-black/11 font-medium dark:bg-white/16"
                : "hover:bg-black/5 dark:hover:bg-white/6"
            }`}
          >
            <span className={cwd === s.path ? "text-[var(--accent)]" : "text-[var(--win-dim)]"}>
              {s.icon}
            </span>
            <span className="truncate">{s.label}</span>
          </button>
        ))}
        <p className="px-2 pb-1.5 pt-4 text-[11px] font-semibold text-[var(--win-dim)]">Locations</p>
        <button
          type="button"
          onClick={() => navigate("/")}
          className={`flex h-[28px] items-center gap-2 rounded-[6px] px-2 text-left ${
            cwd === "/" ? "bg-black/11 font-medium dark:bg-white/16" : "hover:bg-black/5 dark:hover:bg-white/6"
          }`}
        >
          <span className={cwd === "/" ? "text-[var(--accent)]" : "text-[var(--win-dim)]"}>
            <HardDrive size={16} strokeWidth={1.9} />
          </span>
          <span className="truncate">Mac-and-chOS HD</span>
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Toolbar */}
        <div className="mac-toolbar flex items-center gap-0.5 px-2 py-[5px]">
          <ToolbarBtn label="Back" onClick={() => goHist(-1)} disabled={histIdx === 0}>
            <ChevronLeft size={18} />
          </ToolbarBtn>
          <ToolbarBtn label="Forward" onClick={() => goHist(1)} disabled={histIdx >= history.length - 1}>
            <ChevronRight size={18} />
          </ToolbarBtn>
          <span className="min-w-0 flex-1 truncate px-1 font-semibold">
            {cwd === "/" ? "Mac-and-chOS HD" : cwd === `${os.home}/.Trash` ? "Trash" : nameOf(cwd)}
            <span className="ml-2 hidden font-normal text-[var(--win-dim)] md:inline">{prettyPath(cwd, os.home)}</span>
          </span>
          {!isApps && !inTrash && (
            <>
              <ToolbarBtn label="New folder" onClick={newFolder}>
                <FolderPlus size={17} />
              </ToolbarBtn>
              <ToolbarBtn label="New text file" onClick={newFile}>
                <FilePlus2 size={17} />
              </ToolbarBtn>
            </>
          )}
          {inTrash && items.length > 0 && (
            <button
              type="button"
              onClick={() => items.forEach((f) => os.deletePath(f.path))}
              className="mac-btn px-3 py-[4px] font-medium"
            >
              Empty Trash
            </button>
          )}
          <ToolbarBtn label="Icon view" onClick={() => setView("grid")}>
            <LayoutGrid size={16} className={view === "grid" ? "text-[var(--accent)]" : ""} />
          </ToolbarBtn>
          <ToolbarBtn label="List view" onClick={() => setView("list")}>
            <List size={16} className={view === "list" ? "text-[var(--accent)]" : ""} />
          </ToolbarBtn>
          <label className="relative hidden md:block">
            <Search size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--win-dim)]" />
            <input
              aria-label="Search files"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              className="mac-searchfield h-[28px] w-[150px] pl-7 pr-2 text-[13px] placeholder:text-[var(--win-dim)]"
            />
          </label>
        </div>

        {/* Mobile folder picker */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-[var(--win-border)] px-2 py-1.5 sm:hidden">
          {sidebar.map((s) => (
            <button
              key={s.path}
              type="button"
              onClick={() => navigate(s.path)}
              className={`shrink-0 rounded-full px-3 py-1 ${
                cwd === s.path ? "bg-[var(--accent)] text-white" : "bg-black/10 dark:bg-white/10"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Items */}
        <div
          className="min-h-0 flex-1 overflow-y-auto p-3"
          onClick={() => setSelected(null)}
          onContextMenu={(e) => e.preventDefault()}
        >
          {isApps ? (
            <>
            <MirroredAppsControls os={os} />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
              {INSTALLED_APPS.filter((a) => !query.trim() || a.name.toLowerCase().includes(query.trim().toLowerCase())).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onDoubleClick={() => os.openApp(a.id)}
                  onClick={() => setSelected(a.id)}
                  className={`flex flex-col items-center gap-1.5 rounded-lg p-2 ${selected === a.id ? "bg-black/10 dark:bg-white/12" : ""}`}
                >
                  <AppIcon app={a.id} size={52} />
                  <span className="text-center leading-tight">{a.name}</span>
                </button>
              ))}
              {os.mirroredApps
                .filter((a) => !query.trim() || a.name.toLowerCase().includes(query.trim().toLowerCase()))
                .map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-label={`Open ${a.name}`}
                    onDoubleClick={() => os.openMirroredApp(a)}
                    onClick={() => setSelected(a.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelected(a.id);
                      setMirroredMenu({ app: a, x: e.clientX, y: e.clientY });
                    }}
                    className={`flex flex-col items-center gap-1.5 rounded-lg p-2 ${selected === a.id ? "bg-black/10 dark:bg-white/12" : ""}`}
                  >
                    <MirroredIcon app={a} size={52} />
                    <span className="text-center leading-tight">{a.name}</span>
                    <span className="text-[10px] leading-tight text-[var(--win-dim)]">
                      {os.launchingMirroredIds.has(a.id)
                        ? "Opening…"
                        : os.runningMirroredIds.has(a.id)
                          ? "Running"
                          : `From ${mirroredHostLabel(os.hostPlatform)}`}
                    </span>
                  </button>
                ))}
            </div>
            </>
          ) : items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-[var(--win-dim)]">
              <p className="text-base font-medium">{inTrash ? "Trash is empty" : "This folder is empty"}</p>
              {!inTrash && <p>Use the + buttons above to add a folder or file.</p>}
            </div>
          ) : view === "grid" ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-1">
              {items.map((f) => (
                <div
                  key={f.path}
                  role="button"
                  tabIndex={0}
                  aria-label={f.name}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelected(f.path);
                  }}
                  onDoubleClick={() => openItem(f)}
                  onContextMenu={(e) => onItemContext(e, f)}
                  onKeyDown={(e) => e.key === "Enter" && openItem(f)}
className="flex cursor-default flex-col items-center gap-1.5 rounded-lg p-2"
                >
                  <FileGlyph file={f} size={52} />
                  {renaming === f.path ? (
                    <input
                      aria-label="Rename file"
                      autoFocus
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => e.key === "Enter" && commitRename()}
                      onClick={(e) => e.stopPropagation()}
                      className="w-full rounded bg-white px-1 text-center text-black outline-none ring-2 ring-[var(--accent)]"
                    />
                  ) : (
                    <span
                      className={`max-w-full break-words rounded px-1 text-center leading-tight ${
                        selected === f.path ? "bg-[var(--accent)] text-white" : ""
                      }`}
                    >
                      {f.name}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="text-left text-[11px] text-[var(--win-dim)]">
                  <th className="py-1 pr-2 font-medium">Name</th>
                  <th className="py-1 pr-2 font-medium">Kind</th>
                  <th className="py-1 pr-2 font-medium">Size</th>
                  <th className="hidden py-1 font-medium md:table-cell">Modified</th>
                </tr>
              </thead>
              <tbody>
                {items.map((f) => (
                  <tr
                    key={f.path}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelected(f.path);
                    }}
                    onDoubleClick={() => openItem(f)}
                    onContextMenu={(e) => onItemContext(e, f)}
                    className={`cursor-default ${selected === f.path ? "bg-[var(--accent)] text-white" : ""}`}
                  >
                    <td className="py-1 pr-2">
                      <span className="flex items-center gap-2">
                        <FileGlyph file={f} size={20} />
                        {renaming === f.path ? (
                          <input
                            aria-label="Rename file"
                            autoFocus
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            onBlur={commitRename}
                            onKeyDown={(e) => e.key === "Enter" && commitRename()}
                            onClick={(e) => e.stopPropagation()}
                            className="rounded bg-white px-1 text-black outline-none ring-2 ring-[var(--accent)]"
                          />
                        ) : (
                          f.name
                        )}
                      </span>
                    </td>
                    <td className="py-1 pr-2">{f.kind === "dir" ? "Folder" : f.kind === "image" ? "Image" : "Text"}</td>
                    <td className="py-1 pr-2">{f.kind === "dir" ? "—" : fmtSize(f.size)}</td>
                    <td className="hidden py-1 md:table-cell">
                      {new Date(f.updatedAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Status bar */}
        <div className="mac-toolbar flex items-center justify-between px-3 py-[3px] text-[11px] text-[var(--win-dim)]">
          <span>
            {isApps ? `${INSTALLED_APPS.length + os.mirroredApps.length} applications${os.mirroredApps.length ? ` (${os.mirroredApps.length} from your Mac)` : ""}` : `${items.length} item${items.length === 1 ? "" : "s"}`}
            {selected ? `, “${isApps ? (INSTALLED_APPS.find((a) => a.id === selected)?.name ?? os.mirroredApps.find((a) => a.id === selected)?.name ?? selected) : nameOf(selected)}” selected — double-click to open` : ""}
          </span>
          <span>{fmtSize(totalSize)} used</span>
        </div>
      </div>

      {menu && (
        <div
          className="mac-menu fixed z-[200] w-56 p-[5px] text-[13px]"
          style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 190) }}
          onClick={(e) => e.stopPropagation()}
        >
          <MenuItem label="Open" onClick={() => { openItem(menu.file); setMenu(null); }} />
          <MenuItem
            label="Rename"
            onClick={() => {
              setRenaming(menu.file.path);
              setRenameText(menu.file.name);
              setMenu(null);
            }}
          />
          <div className="my-1 h-px bg-black/10 dark:bg-white/15" />
          {parentOf(menu.file.path) === `${os.home}/.Trash` ? (
            <>
              <MenuItem
                label="Put Back"
                onClick={() => {
                  os.movePath(menu.file.path, uniquePath(os.files, os.home, menu.file.name));
                  setMenu(null);
                }}
              />
              <MenuItem
                label="Delete Immediately"
                danger
                onClick={() => {
                  os.deletePath(menu.file.path);
                  setMenu(null);
                }}
              />
            </>
          ) : (
            <MenuItem
              label="Move to Trash"
              onClick={() => {
                os.trashPath(menu.file.path);
                setMenu(null);
              }}
            />
          )}
        </div>
      )}
      {mirroredMenu && (
        <MirroredContextMenu
          app={mirroredMenu.app}
          x={mirroredMenu.x}
          y={mirroredMenu.y}
          canLaunch={os.canLaunchLocalApps}
          hostPlatform={os.hostPlatform}
          onOpen={() => os.openMirroredApp(mirroredMenu.app)}
          onReveal={() => void os.revealMirroredApp(mirroredMenu.app)}
          onRemove={() => {
            os.removeMirroredApp(mirroredMenu.app.id);
            os.notify("Applications", `Removed ${mirroredMenu.app.name} from Launchpad.`);
          }}
          onClose={() => setMirroredMenu(null)}
        />
      )}
    </div>
  );
}

export function MenuItem({
  label,
  onClick,
  danger,
  shortcut,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-6 rounded-[6px] px-2.5 py-[4.5px] text-left leading-tight hover:bg-[var(--accent)] hover:text-white ${
        danger ? "text-[#ff453a]" : ""
      }`}
    >
      <span className="truncate">{label}</span>
      {shortcut && (
        <span className="shrink-0 text-[12px] tracking-[0.08em] opacity-55">{shortcut}</span>
      )}
    </button>
  );
}

// ---------------- Terminal ----------------

const HELP = `Available commands:
  ls [-la] [path]     list a folder
  cd <path>           change folder (cd ~, cd .., cd /)
  pwd                 print working folder
  cat <file>          print a file
  echo <text> [> f]   print text, or write it to a file (>> appends)
  touch <file>        create an empty file
  mkdir <folder>      create a folder
  rm [-rf] <path>     delete a file or folder
  mv <from> <to>      move or rename
  cp <from> <to>      copy a file
  open <app|file>     open an app (finder, safari, notes…) or a file
  clear               clear the screen
  history             show command history
  date, whoami, hostname, uname, sw_vers, df, uptime, neofetch
  say <text>          speak your mind
  exit                close this window`;

export function TerminalApp({ os, close }: AppProps) {
  const shortName = (os.userName.split(" ")[0] || "user").toLowerCase();
  const [cwd, setCwd] = useState(os.home);
  const [lines, setLines] = useState<string[]>([
    `Last login: ${new Date().toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} on ttys000`,
    "Type `help` to see what this shell can do.",
  ]);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  const resolve = (p: string): string => {
    if (!p || p === "~") return os.home;
    let abs = p.startsWith("~/") ? os.home + p.slice(1) : p.startsWith("/") ? p : joinPath(cwd, p);
    const parts: string[] = [];
    for (const seg of abs.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    abs = "/" + parts.join("/");
    return abs;
  };

  const run = (raw: string) => {
    const cmdLine = raw.trim();
    const prompt = `brian@Brians-Mac-and-chOS ${cwd === os.home ? "~" : nameOf(cwd)} % ${raw}`;
    if (!cmdLine) {
      setLines((l) => [...l, prompt]);
      return;
    }
    setHistory((h) => [...h, cmdLine]);
    setHistIdx(-1);
    const out: string[] = [prompt];
    const tokens = cmdLine.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
    const args = tokens.map((t) => t.replace(/^["']|["']$/g, ""));
    const cmd = (args[0] ?? "").toLowerCase();
    const rest = args.slice(1);
    const files = os.files;

    switch (cmd) {
      case "help":
        out.push(...HELP.split("\n"));
        break;
      case "clear":
        setLines([]);
        return;
      case "exit":
        close();
        return;
      case "pwd":
        out.push(cwd);
        break;
      case "whoami":
        out.push(shortName);
        break;
      case "hostname":
        out.push("Brians-Mac-and-chOS.local");
        break;
      case "date":
        out.push(new Date().toString());
        break;
      case "uname":
        out.push(rest.includes("-a") ? "Darwin Brians-Mac-and-chOS 24.2.0 Darwin Kernel Version 24.2.0 arm64" : "Darwin");
        break;
      case "sw_vers":
        out.push("ProductName:\t\tmacOS", "ProductVersion:\t\t15.2", "BuildVersion:\t\t24C101");
        break;
      case "uptime":
        out.push(` ${new Date().toLocaleTimeString("en-US", { hour12: false })}  up 3 days,  4:12, 1 user, load averages: 1.42 1.18 1.03`);
        break;
      case "df": {
        const used = files.reduce((s, f) => s + f.size, 0);
        out.push(
          "Filesystem        Size    Used   Avail Capacity  Mounted on",
          `/dev/disk3s1s1   460Gi   ${fmtSize(used).padStart(6)}   460Gi     1%    /`,
        );
        break;
      }
      case "neofetch":
        out.push(
          `                    'c.          ${shortName}@Mac-and-chOS`,
          "                 ,xNMM.          ------------------------",
          "               .OMMMMo           OS: macOS 15.2 arm64",
          "               OMMM0,            Host: Mac-and-chOS (browser)",
          "     .;loddo:' loolloddol;.      Kernel: 24.2.0",
          "   cKMMMMMMMMMMNWMMMMMMMMMM0:    Shell: zsh 5.9",
          " .KMMMMMMMMMMMMMMMMMMMMMMMWd.    Resolution: " + `${window.innerWidth}x${window.innerHeight}`,
          " XMMMMMMMMMMMMMMMMMMMMMMMX.      DE: Aqua",
          ";MMMMMMMMMMMMMMMMMMMMMMMM:       Terminal: Apple_Terminal",
          ":MMMMMMMMMMMMMMMMMMMMMMMMX.      CPU: Apple silicon (virtual)",
          ".MMMMMMMMMMMMMMMMMMMMMMMMWd.     Memory: 16384MiB",
        );
        break;
      case "history":
        history.forEach((h, i) => out.push(`  ${i + 1}  ${h}`));
        out.push(`  ${history.length + 1}  ${cmdLine}`);
        break;
      case "say":
        out.push(rest.join(" ") || "");
        break;
      case "echo": {
        const gt = rest.indexOf(">");
        const ggt = rest.indexOf(">>");
        const idx = gt >= 0 ? gt : ggt;
        if (idx >= 0 && rest[idx + 1]) {
          const target = resolve(rest[idx + 1]!);
          const text = rest.slice(0, idx).join(" ");
          const existing = fileAt(files, target);
          os.writeFile(target, ggt >= 0 && existing ? existing.content + text + "\n" : text + "\n");
        } else {
          out.push(rest.join(" "));
        }
        break;
      }
      case "ls": {
        const flags = rest.filter((a) => a.startsWith("-")).join("");
        const targetArg = rest.find((a) => !a.startsWith("-"));
        const dir = targetArg ? resolve(targetArg) : cwd;
        const node = fileAt(files, dir);
        if (!node) out.push(`ls: ${targetArg}: No such file or directory`);
        else if (node.kind !== "dir") out.push(node.name);
        else {
          let kids = childrenOf(files, dir);
          if (!flags.includes("a")) kids = kids.filter((k) => !k.name.startsWith("."));
          if (flags.includes("l")) {
            out.push(`total ${kids.length}`);
            kids.forEach((k) =>
              out.push(
                `${k.kind === "dir" ? "drwxr-xr-x" : "-rw-r--r--"}  1 ${shortName}  staff  ${String(k.size).padStart(7)} ${new Date(k.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${k.name}`,
              ),
            );
          } else if (kids.length) {
            out.push(kids.map((k) => (k.kind === "dir" ? k.name + "/" : k.name)).join("   "));
          }
        }
        break;
      }
      case "cd": {
        const dir = resolve(rest[0] ?? "~");
        const node = fileAt(files, dir);
        if (!node) out.push(`cd: no such file or directory: ${rest[0]}`);
        else if (node.kind !== "dir") out.push(`cd: not a directory: ${rest[0]}`);
        else setCwd(dir);
        break;
      }
      case "cat": {
        if (!rest[0]) out.push("usage: cat <file>");
        else {
          const node = fileAt(files, resolve(rest[0]));
          if (!node) out.push(`cat: ${rest[0]}: No such file or directory`);
          else if (node.kind === "dir") out.push(`cat: ${rest[0]}: Is a directory`);
          else if (node.kind === "image") out.push(`cat: ${rest[0]}: binary file (image)`);
          else out.push(...node.content.replace(/\n$/, "").split("\n"));
        }
        break;
      }
      case "touch":
        if (!rest[0]) out.push("usage: touch <file>");
        else {
          const p = resolve(rest[0]);
          if (!fileAt(files, p)) os.writeFile(p, "");
        }
        break;
      case "mkdir":
        if (!rest[0]) out.push("usage: mkdir <folder>");
        else {
          const p = resolve(rest[0]);
          if (fileAt(files, p)) out.push(`mkdir: ${rest[0]}: File exists`);
          else os.createDir(p);
        }
        break;
      case "rm": {
        const target = rest.find((a) => !a.startsWith("-"));
        if (!target) out.push("usage: rm [-rf] <path>");
        else {
          const p = resolve(target);
          const node = fileAt(files, p);
          if (!node) out.push(`rm: ${target}: No such file or directory`);
          else if (node.kind === "dir" && !rest.some((a) => a.includes("r")))
            out.push(`rm: ${target}: is a directory`);
          else if (p === os.home || p === "/") out.push("rm: nice try.");
          else os.deletePath(p);
        }
        break;
      }
      case "mv":
      case "cp": {
        if (!rest[0] || !rest[1]) out.push(`usage: ${cmd} <from> <to>`);
        else {
          const from = resolve(rest[0]);
          let to = resolve(rest[1]);
          const node = fileAt(files, from);
          if (!node) out.push(`${cmd}: ${rest[0]}: No such file or directory`);
          else {
            const destNode = fileAt(files, to);
            if (destNode?.kind === "dir") to = joinPath(to, node.name);
            if (cmd === "mv") os.movePath(from, to);
            else if (node.kind === "dir") out.push("cp: directories need -R (not supported here)");
            else os.writeFile(to, node.content);
          }
        }
        break;
      }
      case "open": {
        if (!rest[0]) out.push("usage: open <app|file>");
        else {
          const app = APPS.find(
            (a) => a.id === rest[0]!.toLowerCase() || a.name.toLowerCase() === rest.join(" ").toLowerCase(),
          );
          if (app) os.openApp(app.id);
          else {
            const p = resolve(rest[0]);
            const node = fileAt(files, p);
            if (!node) out.push(`The file ${rest[0]} does not exist.`);
            else if (node.kind === "dir") os.openApp("finder", { path: p });
            else os.openFile(p);
          }
        }
        break;
      }
      case "sudo":
        out.push(`${shortName} is not in the sudoers file. This incident will be reported.`);
        break;
      default:
        out.push(`zsh: command not found: ${cmd}`);
    }
    setLines((l) => [...l, ...out]);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      run(input);
      setInput("");
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (history.length) {
        const idx = histIdx === -1 ? history.length - 1 : Math.max(0, histIdx - 1);
        setHistIdx(idx);
        setInput(history[idx] ?? "");
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (histIdx >= 0) {
        const idx = histIdx + 1;
        if (idx >= history.length) {
          setHistIdx(-1);
          setInput("");
        } else {
          setHistIdx(idx);
          setInput(history[idx] ?? "");
        }
      }
    } else if (e.key === "Tab") {
      e.preventDefault();
      const parts = input.split(/\s+/);
      const last = parts[parts.length - 1] ?? "";
      if (parts.length > 1 && last) {
        const dirPart = last.includes("/") ? last.slice(0, last.lastIndexOf("/") + 1) : "";
        const frag = last.slice(dirPart.length);
        const dir = resolve(dirPart || ".");
        const match = childrenOf(os.files, dir).find((k) =>
          k.name.toLowerCase().startsWith(frag.toLowerCase()),
        );
        if (match) {
          parts[parts.length - 1] = dirPart + match.name + (match.kind === "dir" ? "/" : "");
          setInput(parts.join(" "));
        }
      }
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setLines([]);
    }
  };

  return (
    <div
      className="flex h-full flex-col bg-[#1a1a1c] font-[ui-monospace,'SF_Mono',Menlo,Monaco,monospace] text-[12.5px] leading-[1.55] text-[#e8e8e8]"
      onClick={() => inputRef.current?.focus()}
    >
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words px-3 py-2">
        {lines.map((l, i) => (
          <div key={i}>{l || " "}</div>
        ))}
        <div className="flex items-baseline gap-1.5">
          <span className="shrink-0 text-[#7ee787]">
            brian@Brians-Mac-and-chOS {cwd === os.home ? "~" : nameOf(cwd)} %
          </span>
          <input
            ref={inputRef}
            aria-label="Terminal command"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
            autoFocus
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent caret-[#e8e8e8] outline-none"
          />
        </div>
      </div>
    </div>
  );
}

// ---------------- TextEdit ----------------

export function TextEditApp({ os, win }: AppProps) {
  const [path, setPath] = useState<string | null>(win.payloadPath ?? null);
  const file = path ? fileAt(os.files, path) : undefined;
  const [text, setText] = useState(file?.content ?? "");
  const [dirty, setDirty] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [fontSize, setFontSize] = useState(14);
  const loadedFor = useRef<string | null>(win.payloadPath ?? null);

  useEffect(() => {
    if (win.payloadPath && win.payloadPath !== loadedFor.current) {
      loadedFor.current = win.payloadPath;
      setPath(win.payloadPath);
      setText(fileAt(os.files, win.payloadPath)?.content ?? "");
      setDirty(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win.payloadPath]);

  const save = () => {
    if (path) {
      os.writeFile(path, text);
      setDirty(false);
      os.notify("TextEdit", `Saved ${nameOf(path)}`);
    }
  };
  const saveAs = () => {
    const name = saveName.trim();
    if (!name) return;
    const p = joinPath(`${os.home}/Documents`, name.endsWith(".txt") ? name : `${name}.txt`);
    os.writeFile(p, text);
    setPath(p);
    loadedFor.current = p;
    setDirty(false);
    setSaveName("");
  };

  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      <div className="mac-toolbar flex flex-wrap items-center gap-2 px-3 py-[5px]">
        <span className="font-semibold">
          {path ? nameOf(path) : "Untitled"}
          {dirty ? " — Edited" : ""}
        </span>
        <span className="text-[var(--win-dim)]">{path ? prettyPath(path, os.home) : "Not saved yet"}</span>
        <span className="flex-1" />
        <button type="button" aria-label="Smaller text" onClick={() => setFontSize((s) => Math.max(11, s - 1))} className="mac-btn px-2.5 py-[3px] text-[12px] font-medium">A−</button>
        <button type="button" aria-label="Bigger text" onClick={() => setFontSize((s) => Math.min(24, s + 1))} className="mac-btn px-2.5 py-[3px] text-[12px] font-medium">A+</button>
        {path ? (
          <button type="button" onClick={save} className="mac-btn mac-btn-primary px-3.5 py-[3px] font-medium">
            Save
          </button>
        ) : (
          <>
            <input
              aria-label="File name"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="Name in Documents"
              className="mac-searchfield h-[28px] w-44 px-2.5 placeholder:text-[var(--win-dim)]"
            />
            <button type="button" onClick={saveAs} disabled={!saveName.trim()} className="rounded-md bg-[var(--accent)] px-3 py-1 font-medium text-white disabled:opacity-40">
              Save
            </button>
          </>
        )}
      </div>
      <div className="flex min-h-0 flex-1 justify-center overflow-y-auto bg-black/12 px-4 py-5 dark:bg-black/35">
      <textarea
        aria-label="Document text"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            save();
          }
        }}
        placeholder="Start typing…"
        className="min-h-full w-full max-w-[660px] resize-none rounded-[3px] bg-[var(--win-bg)] px-9 py-8 leading-[1.65] shadow-[0_4px_24px_rgba(0,0,0,0.28)] outline-none ring-1 ring-black/10"
        style={{ fontSize }}
      />
      </div>
      <div className="mac-toolbar px-3 py-[3px] text-[11px] text-[var(--win-dim)]">
        {words} words · {text.length} characters
      </div>
    </div>
  );
}

// ---------------- Notes ----------------

export function NotesApp({ os }: AppProps) {
  const notesDir = `${os.home}/Notes`;
  const notes = useMemo(
    () =>
      childrenOf(os.files, notesDir)
        .filter((f) => f.kind === "file")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [os.files, notesDir],
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activePath = selected && fileAt(os.files, selected) ? selected : notes[0]?.path ?? null;
  const active = activePath ? fileAt(os.files, activePath) : undefined;

  useEffect(() => {
    setDraft(active?.content ?? "");
    // Only resync when switching notes, not on every save echo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath]);

  const filtered = notes.filter(
    (n) =>
      n.name.toLowerCase().includes(query.toLowerCase()) ||
      n.content.toLowerCase().includes(query.toLowerCase()),
  );

  const newNote = () => {
    const path = uniquePath(os.files, notesDir, "New Note.txt");
    os.writeFile(path, "");
    setSelected(path);
  };

  const onEdit = (value: string) => {
    setDraft(value);
    if (!activePath) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const p = activePath;
    saveTimer.current = setTimeout(() => os.writeFile(p, value), 500);
  };

  const titleOf = (f: VFile) =>
    f.content.split("\n").find((l) => l.trim())?.slice(0, 60) || f.name.replace(/\.txt$/, "");

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[218px] shrink-0 flex-col border-r border-[var(--win-border)] max-sm:w-36">
        <div className="flex items-center gap-1 p-2">
          <label className="relative flex-1">
            <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--win-dim)]" />
            <input
              aria-label="Search notes"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              className="mac-searchfield h-[28px] w-full pl-7 pr-2 placeholder:text-[var(--win-dim)]"
            />
          </label>
          <button type="button" aria-label="New note" onClick={newNote} className="flex h-[28px] w-[30px] shrink-0 items-center justify-center rounded-[6px] text-[var(--win-dim)] transition hover:bg-black/8 hover:text-[var(--win-text)] dark:hover:bg-white/10">
            <SquarePen size={16} strokeWidth={1.9} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {filtered.length === 0 && <p className="px-2 py-4 text-[var(--win-dim)]">No notes</p>}
          {filtered.map((n) => (
            <button
              key={n.path}
              type="button"
              onClick={() => setSelected(n.path)}
              className={`mb-0.5 w-full rounded-[9px] px-3 py-2.5 text-left ${
                n.path === activePath ? "bg-[#e8c96a]/55 dark:bg-[#e8c96a]/28" : "hover:bg-black/5 dark:hover:bg-white/5"
              }`}
            >
              <span className="block truncate font-semibold">{titleOf(n)}</span>
              <span className="block truncate text-[11px] text-[var(--win-dim)]">
                {new Date(n.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })} ·{" "}
                {n.content.split("\n").filter((l) => l.trim())[1] ?? "No additional text"}
              </span>
            </button>
          ))}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {active ? (
          <>
            <div className="mac-toolbar flex items-center justify-between px-3 py-[5px]">
              <span className="truncate text-[var(--win-dim)]">
                {new Date(active.updatedAt).toLocaleString("en-US", {
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </span>
              <button
                type="button"
                aria-label="Delete note"
                onClick={() => {
                  os.trashPath(active.path);
                  setSelected(null);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--win-dim)] hover:bg-black/10 dark:hover:bg-white/10"
              >
                <Trash2 size={16} />
              </button>
            </div>
            <textarea
              aria-label="Note text"
              value={draft}
              onChange={(e) => onEdit(e.target.value)}
              placeholder="Start writing…"
              className="min-h-0 flex-1 resize-none bg-[var(--win-bg)] px-6 py-5 text-[14px] leading-[1.65] outline-none"
            />
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[var(--win-dim)]">
            <p>No note selected</p>
            <button type="button" onClick={newNote} className="mac-btn mac-btn-primary px-3.5 py-[5px] font-medium">
              New Note
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

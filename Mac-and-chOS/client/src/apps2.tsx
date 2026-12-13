// Calculator, Calendar, Clock, and Photos. (Safari, Spotify, and System
// Settings live in their own modules.)

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2, Upload } from "lucide-react";
import { HOME, childrenOf, fileAt, type AppProps } from "./os";
import { ToolbarBtn } from "./apps1";
import { actionFields } from "./shims";

const FIELDS = actionFields();

// ---------------- Calculator ----------------

export function CalculatorApp() {
  const [display, setDisplay] = useState("0");
  const [acc, setAcc] = useState<number | null>(null);
  const [op, setOp] = useState<string | null>(null);
  const [fresh, setFresh] = useState(true);

  const calc = (a: number, b: number, o: string): number => {
    switch (o) {
      case "+": return a + b;
      case "−": return a - b;
      case "×": return a * b;
      case "÷": return b === 0 ? NaN : a / b;
      default: return b;
    }
  };
  const fmt = (n: number) => {
    if (!isFinite(n)) return "Error";
    const r = Math.round(n * 1e10) / 1e10;
    return String(r).length > 12 ? r.toExponential(6) : String(r);
  };

  const digit = (d: string) => {
    if (fresh || display === "0" || display === "Error") {
      setDisplay(d === "." ? "0." : d);
      setFresh(false);
    } else if (display.replace("-", "").length < 12) {
      if (d === "." && display.includes(".")) return;
      setDisplay(display + d);
    }
  };
  const doOp = (o: string) => {
    const cur = parseFloat(display);
    if (acc !== null && op && !fresh) {
      const r = calc(acc, cur, op);
      setAcc(r);
      setDisplay(fmt(r));
    } else {
      setAcc(cur);
    }
    setOp(o);
    setFresh(true);
  };
  const equals = () => {
    if (acc === null || !op) return;
    const r = calc(acc, parseFloat(display), op);
    setDisplay(fmt(r));
    setAcc(null);
    setOp(null);
    setFresh(true);
  };
  const clear = () => {
    setDisplay("0");
    setAcc(null);
    setOp(null);
    setFresh(true);
  };

  const keys: Array<{ label: string; fn: () => void; kind: "fn" | "op" | "num" }> = [
    { label: display === "0" && acc === null ? "AC" : "C", fn: clear, kind: "fn" },
    { label: "+/−", fn: () => setDisplay(fmt(-parseFloat(display) || 0)), kind: "fn" },
    { label: "%", fn: () => setDisplay(fmt((parseFloat(display) || 0) / 100)), kind: "fn" },
    { label: "÷", fn: () => doOp("÷"), kind: "op" },
    ...["7", "8", "9"].map((d) => ({ label: d, fn: () => digit(d), kind: "num" as const })),
    { label: "×", fn: () => doOp("×"), kind: "op" },
    ...["4", "5", "6"].map((d) => ({ label: d, fn: () => digit(d), kind: "num" as const })),
    { label: "−", fn: () => doOp("−"), kind: "op" },
    ...["1", "2", "3"].map((d) => ({ label: d, fn: () => digit(d), kind: "num" as const })),
    { label: "+", fn: () => doOp("+"), kind: "op" },
    { label: "0", fn: () => digit("0"), kind: "num" },
    { label: ".", fn: () => digit("."), kind: "num" },
    { label: "=", fn: equals, kind: "op" },
  ];

  return (
    <div className="flex h-full flex-col bg-[#242426] p-3 text-white">
      <div className="flex flex-1 items-end justify-end px-2 pb-3">
        <span className="text-[54px] font-light leading-none tracking-[-0.02em] tabular-nums" aria-live="polite">{display}</span>
      </div>
      <div className="grid grid-cols-4 gap-[7px]">
        {keys.map((k, i) => (
          <button
            key={i}
            type="button"
            aria-label={
              (
                {
                  "÷": "Divide",
                  "×": "Multiply",
                  "−": "Subtract",
                  "+": "Add",
                  "=": "Equals",
                  "%": "Percent",
                  "+/−": "Toggle sign",
                  ".": "Decimal point",
                  AC: "All clear",
                  C: "Clear",
                } as Record<string, string>
              )[k.label] ?? k.label
            }
            onClick={k.fn}
            className={`flex h-[52px] items-center justify-center rounded-[13px] text-[21px] font-normal shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] transition active:brightness-140 ${
              k.label === "0" ? "col-span-2 justify-start pl-6" : ""
            } ${
              k.kind === "op"
                ? op === k.label && fresh
                  ? "bg-white text-[#ff9f0a]"
                  : "bg-[#ff9f0a] text-white"
                : k.kind === "fn"
                  ? "bg-[#5c5c60] text-white"
                  : "bg-[#3a3a3e] text-white"
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------- Calendar ----------------

export function CalendarApp({ os }: AppProps) {
  const today = new Date();
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`,
  );
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("");
  const [titleError, setTitleError] = useState("");

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const dateStr = (d: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const dayEvents = os.events.filter((e) => e.date === selected);
  const monthEvents = (d: number) => os.events.filter((e) => e.date === dateStr(d));

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)] max-sm:flex-col">
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="text-xl font-bold">
            {cursor.toLocaleDateString("en-US", { month: "long" })}{" "}
            <span className="font-light text-[var(--win-dim)]">{year}</span>
          </h2>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => {
              setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
              setSelected(todayStr);
            }}
            className="rounded-md bg-black/10 px-2.5 py-1 dark:bg-white/10"
          >
            Today
          </button>
          <ToolbarBtn label="Previous month" onClick={() => setCursor(new Date(year, month - 1, 1))}>
            <ChevronLeft size={17} />
          </ToolbarBtn>
          <ToolbarBtn label="Next month" onClick={() => setCursor(new Date(year, month + 1, 1))}>
            <ChevronRight size={17} />
          </ToolbarBtn>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] font-medium text-[var(--win-dim)]">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="py-1">{d}</div>
          ))}
        </div>
        <div className="grid flex-1 grid-cols-7 grid-rows-6">
          {cells.map((d, i) => (
            <button
              key={i}
              type="button"
              disabled={d === null}
              aria-label={d ? `${cursor.toLocaleDateString("en-US", { month: "long" })} ${d}` : "Empty"}
              onClick={() => d && setSelected(dateStr(d))}
              className={`relative flex flex-col items-center border-t border-[var(--win-border)] pt-1 ${
                d && dateStr(d) === selected ? "bg-[var(--accent)]/15" : ""
              }`}
            >
              {d && (
                <>
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full ${
                      dateStr(d) === todayStr ? "bg-[#ff3b30] font-bold text-white" : ""
                    }`}
                  >
                    {d}
                  </span>
                  <span className="mt-0.5 hidden w-full space-y-0.5 px-1 md:block">
                    {monthEvents(d).slice(0, 2).map((e) => (
                      <span key={e.id} className="block truncate rounded bg-[var(--accent)]/25 px-1 text-left text-[10px]">
                        {e.title}
                      </span>
                    ))}
                  </span>
                  {monthEvents(d).length > 0 && (
                    <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)] md:hidden" />
                  )}
                </>
              )}
            </button>
          ))}
        </div>
      </div>
      <aside className="w-60 shrink-0 overflow-y-auto border-l border-[var(--win-border)] bg-[var(--sidebar-bg)] p-3 max-sm:w-full max-sm:border-l-0 max-sm:border-t">
        <h3 className="mb-2 font-semibold">
          {new Date(`${selected}T00:00:00`).toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}
        </h3>
        {dayEvents.length === 0 ? (
          <p className="mb-3 text-[var(--win-dim)]">No events</p>
        ) : (
          <ul className="mb-3 space-y-1.5">
            {dayEvents.map((e) => (
              <li key={e.id} className="flex items-center gap-2 rounded-lg bg-black/5 px-2.5 py-2 dark:bg-white/5">
                <span className="h-8 w-1 rounded bg-[var(--accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.title}</span>
                  {e.time && <span className="text-[11px] text-[var(--win-dim)]">{e.time}</span>}
                </span>
                <button type="button" aria-label={`Delete ${e.title}`} onClick={() => os.deleteEvent(e.id)} className="rounded p-1 text-[var(--win-dim)] hover:text-[#ff453a]">
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) {
              setTitleError("Give the event a title first.");
              return;
            }
            setTitleError("");
            os.addEvent(title.trim(), selected, time);
            setTitle("");
            setTime("");
          }}
        >
          <input
            {...FIELDS.addEvent.title}
            aria-label="Event title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New event"
            className="h-9 w-full rounded-md bg-black/10 px-2.5 outline-none dark:bg-white/10"
          />
          {titleError && <p className="text-[12px] text-[#ff453a]">{titleError}</p>}
          <input
            {...FIELDS.addEvent.time}
            aria-label="Event time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="h-9 w-full rounded-md bg-black/10 px-2.5 outline-none dark:bg-white/10"
          />
          <button type="submit" disabled={!title.trim()} className="w-full rounded-md bg-[var(--accent)] py-1.5 font-medium text-white disabled:opacity-40">
            Add Event
          </button>
        </form>
      </aside>
    </div>
  );
}

// ---------------- Clock ----------------

export function ClockApp() {
  const [tab, setTab] = useState<"world" | "stopwatch" | "timer">("world");
  const [now, setNow] = useState(new Date());
  const [swStart, setSwStart] = useState<number | null>(null);
  const [swElapsed, setSwElapsed] = useState(0);
  const [laps, setLaps] = useState<number[]>([]);
  const [timerMins, setTimerMins] = useState(5);
  const [timerLeft, setTimerLeft] = useState<number | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (timerLeft === null) return;
    if (timerLeft <= 0) {
      try {
        const ctx = new AudioContext();
        [0, 0.35, 0.7].forEach((delay) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = 880;
          g.gain.setValueAtTime(0.15, ctx.currentTime + delay);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.3);
          o.connect(g).connect(ctx.destination);
          o.start(ctx.currentTime + delay);
          o.stop(ctx.currentTime + delay + 0.32);
        });
      } catch {
        /* audio unavailable */
      }
      setTimerLeft(null);
      return;
    }
    const t = setTimeout(() => setTimerLeft((v) => (v === null ? null : v - 1)), 1000);
    return () => clearTimeout(t);
  }, [timerLeft]);

  const swNow = swElapsed + (swStart ? now.getTime() - swStart : 0);
  const fmtSw = (ms: number) => {
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const cs = Math.floor((ms % 1000) / 10);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  };

  const cities: Array<{ name: string; tz: string }> = [
    { name: "Fairbanks", tz: "America/Anchorage" },
    { name: "New York", tz: "America/New_York" },
    { name: "Chicago", tz: "America/Chicago" },
    { name: "Denver", tz: "America/Denver" },
    { name: "Los Angeles", tz: "America/Los_Angeles" },
    { name: "London", tz: "Europe/London" },
    { name: "Tokyo", tz: "Asia/Tokyo" },
    { name: "Sydney", tz: "Australia/Sydney" },
  ];

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      <div className="flex justify-center gap-1 border-b border-[var(--win-border)] p-2">
        {(["world", "stopwatch", "timer"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-md px-3 py-1 capitalize ${tab === t ? "bg-black/15 font-medium dark:bg-white/20" : "hover:bg-black/5 dark:hover:bg-white/5"}`}
          >
            {t === "world" ? "World Clock" : t}
          </button>
        ))}
      </div>
      {tab === "world" && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {cities.map((c) => (
            <div key={c.tz} className="flex items-center justify-between border-b border-[var(--win-border)] px-4 py-2.5">
              <div>
                <p className="text-[15px] font-medium">{c.name}</p>
                <p className="text-[11px] text-[var(--win-dim)]">
                  {now.toLocaleDateString("en-US", { timeZone: c.tz, weekday: "long", month: "short", day: "numeric" })}
                </p>
              </div>
              <span className="text-2xl font-light tabular-nums">
                {now.toLocaleTimeString("en-US", { timeZone: c.tz, hour: "numeric", minute: "2-digit" })}
              </span>
            </div>
          ))}
        </div>
      )}
      {tab === "stopwatch" && (
        <div className="flex min-h-0 flex-1 flex-col items-center p-4">
          <p className="py-6 text-6xl font-extralight tabular-nums">{fmtSw(swNow)}</p>
          <div className="flex gap-8">
            <button
              type="button"
              onClick={() => {
                if (swStart) setLaps((l) => [swNow, ...l]);
                else {
                  setSwElapsed(0);
                  setLaps([]);
                }
              }}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-black/10 font-medium dark:bg-white/10"
            >
              {swStart ? "Lap" : "Reset"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (swStart) {
                  setSwElapsed(swNow);
                  setSwStart(null);
                } else setSwStart(Date.now());
              }}
              className={`flex h-16 w-16 items-center justify-center rounded-full font-medium ${
                swStart ? "bg-[#ff453a]/20 text-[#ff453a]" : "bg-[#30d158]/20 text-[#1d9e47] dark:text-[#30d158]"
              }`}
            >
              {swStart ? "Stop" : "Start"}
            </button>
          </div>
          <div className="mt-4 w-full max-w-xs overflow-y-auto">
            {laps.map((l, i) => (
              <div key={i} className="flex justify-between border-b border-[var(--win-border)] py-1.5 tabular-nums">
                <span className="text-[var(--win-dim)]">Lap {laps.length - i}</span>
                <span>{fmtSw(l)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {tab === "timer" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 p-4">
          {timerLeft === null ? (
            <>
              <div className="flex items-center gap-3">
                <button type="button" aria-label="Fewer minutes" onClick={() => setTimerMins((m) => Math.max(1, m - 1))} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/10 text-xl dark:bg-white/10">−</button>
                <span className="w-36 text-center text-5xl font-extralight tabular-nums">{timerMins}:00</span>
                <button type="button" aria-label="More minutes" onClick={() => setTimerMins((m) => Math.min(120, m + 1))} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/10 text-xl dark:bg-white/10">+</button>
              </div>
              <div className="flex gap-2">
                {[1, 5, 10, 20, 30].map((m) => (
                  <button key={m} type="button" onClick={() => setTimerMins(m)} className="rounded-full bg-black/10 px-3 py-1 dark:bg-white/10">
                    {m} min
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setTimerLeft(timerMins * 60)} className="rounded-full bg-[#30d158]/20 px-6 py-2 font-medium text-[#1d9e47] dark:text-[#30d158]">
                Start
              </button>
            </>
          ) : (
            <>
              <p className="text-6xl font-extralight tabular-nums">
                {Math.floor(timerLeft / 60)}:{String(timerLeft % 60).padStart(2, "0")}
              </p>
              <button type="button" onClick={() => setTimerLeft(null)} className="rounded-full bg-[#ff453a]/20 px-6 py-2 font-medium text-[#ff453a]">
                Cancel
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- Photos ----------------

export function PhotosApp({ os, win }: AppProps) {
  const photos = childrenOf(os.files, `${HOME}/Pictures`).filter((f) => f.kind === "image");
  const [viewing, setViewing] = useState<string | null>(win.payloadPath ?? null);
  const fileRef = useRef<HTMLInputElement>(null);
  const current = viewing ? fileAt(os.files, viewing) : undefined;

  useEffect(() => {
    if (win.payloadPath) setViewing(win.payloadPath);
  }, [win.payloadPath]);

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      <div className="flex items-center gap-2 border-b border-[var(--win-border)] px-3 py-1.5">
        <span className="font-semibold">Library</span>
        <span className="text-[var(--win-dim)]">{photos.length} photos</span>
        <span className="flex-1" />
        {current && (
          <>
            <button
              type="button"
              onClick={() => {
                if (current.imageUrl) {
                  os.setSetting("wallpaperCustom", current.imageUrl);
                  os.setSetting("wallpaper", "custom");
                  os.notify("Photos", "Wallpaper updated");
                }
              }}
              className="rounded-md bg-black/10 px-2.5 py-1 dark:bg-white/10"
            >
              Set as Wallpaper
            </button>
            <button
              type="button"
              aria-label="Move photo to Trash"
              onClick={() => {
                os.trashPath(current.path);
                setViewing(null);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-black/10 dark:hover:bg-white/10"
            >
              <Trash2 size={16} />
            </button>
            <button type="button" onClick={() => setViewing(null)} className="rounded-md bg-black/10 px-2.5 py-1 dark:bg-white/10">
              All Photos
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1 font-medium text-white"
        >
          <Upload size={14} /> Import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          aria-label="Import photos"
          className="hidden"
          onChange={(e) => {
            Array.from(e.target.files ?? []).forEach((f) => os.uploadImage(f));
            e.target.value = "";
          }}
        />
      </div>
      {current?.imageUrl ? (
        <div className="flex min-h-0 flex-1 flex-col bg-black">
          <img src={current.imageUrl} alt={current.name} className="min-h-0 flex-1 object-contain" />
          <p className="py-2 text-center text-[12px] text-white/70">{current.name}</p>
        </div>
      ) : photos.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-[var(--win-dim)]">
          <p className="text-base font-medium text-[var(--win-text)]">No photos yet</p>
          <p>Import pictures from this device — they will live in ~/Pictures and still be here next visit.</p>
          <button type="button" onClick={() => fileRef.current?.click()} className="rounded-md bg-[var(--accent)] px-4 py-1.5 font-medium text-white">
            Import Photos
          </button>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(130px,1fr))] content-start gap-1 overflow-y-auto p-1">
          {photos.map((p) => (
            <button key={p.path} type="button" onClick={() => setViewing(p.path)} aria-label={p.name} className="aspect-square overflow-hidden">
              {p.imageUrl && <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover transition hover:scale-105" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}


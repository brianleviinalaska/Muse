// Calculator, Calendar, Clock, and Photos. (Safari, Spotify, and System
// Settings live in their own modules.)

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2, Upload } from "lucide-react";
import {
  CLOCK_KEY,
  childrenOf,
  fileAt,
  parseClockStore,
  useAppCommand,
  writeClockStore,
  type AppProps,
  type ClockStore,
} from "./os";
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
// Alarms, timer, and stopwatch persist in settings (app.clock.v1), so
// Raven can set them from chat/the call and they keep running — and
// ring, via the desktop watcher — with this window closed.

type ClockTab = "world" | "alarms" | "stopwatch" | "timer";

const fmtClockTime = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};

export function ClockApp({ os }: AppProps) {
  const [tab, setTab] = useState<ClockTab>("world");
  const [now, setNow] = useState(new Date());
  const [timerMins, setTimerMins] = useState(5);
  const [alarmTime, setAlarmTime] = useState("07:00");
  const [alarmLabel, setAlarmLabel] = useState("");

  const store = parseClockStore(os.settings[CLOCK_KEY]);
  const save = (next: ClockStore) => writeClockStore(os, next);

  // Raven: "set a timer…", "wake me at 7", "start the stopwatch" land
  // here on the right tab (the state itself is already in settings).
  useAppCommand(os, "clock", (cmd) => {
    if (cmd.action === "showTab" && cmd.tab) setTab(cmd.tab as ClockTab);
  });

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 250);
    return () => clearInterval(t);
  }, []);

  const sw = store.stopwatch;
  const swNow = sw.elapsedMs + (sw.startedAt ? now.getTime() - sw.startedAt : 0);
  const fmtSw = (ms: number) => {
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const cs = Math.floor((ms % 1000) / 10);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  };

  const timerLeft = store.timer
    ? Math.max(0, Math.ceil((store.timer.endsAt - now.getTime()) / 1000))
    : null;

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

  const tabs: Array<{ id: ClockTab; label: string }> = [
    { id: "world", label: "World Clock" },
    { id: "alarms", label: "Alarms" },
    { id: "stopwatch", label: "Stopwatch" },
    { id: "timer", label: "Timer" },
  ];

  return (
    <div className="flex h-full flex-col text-[13px] text-[var(--win-text)]">
      <div className="flex justify-center gap-1 border-b border-[var(--win-border)] p-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-md px-3 py-1 ${tab === t.id ? "bg-black/15 font-medium dark:bg-white/20" : "hover:bg-black/5 dark:hover:bg-white/5"}`}
          >
            {t.label}
            {t.id === "timer" && timerLeft !== null && (
              <span className="ml-1.5 tabular-nums text-[#ff9f0a]">
                {Math.floor(timerLeft / 60)}:{String(timerLeft % 60).padStart(2, "0")}
              </span>
            )}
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
      {tab === "alarms" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {store.alarms.length === 0 && (
              <p className="px-6 py-8 text-center leading-relaxed text-[var(--win-dim)]">
                No alarms yet. Add one below, or ask Raven: “Wake me at 7 AM.”
                Alarms ring while Mac-and-chOS is open.
              </p>
            )}
            {[...store.alarms]
              .sort((a, b) => a.time.localeCompare(b.time))
              .map((a) => (
                <div
                  key={a.id}
                  className={`flex items-center gap-3 border-b border-[var(--win-border)] px-4 py-3 ${a.enabled ? "" : "opacity-45"}`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[26px] font-light leading-none tabular-nums">
                      {fmtClockTime(a.time)}
                    </p>
                    <p className="mt-1 truncate text-[12px] text-[var(--win-dim)]">
                      {a.label || "Alarm"}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={a.enabled}
                    aria-label={`${a.enabled ? "Turn off" : "Turn on"} alarm for ${fmtClockTime(a.time)}`}
                    onClick={() =>
                      save({
                        ...store,
                        alarms: store.alarms.map((x) =>
                          x.id === a.id ? { ...x, enabled: !x.enabled } : x,
                        ),
                      })
                    }
                    className={`relative h-[28px] w-[48px] shrink-0 rounded-full transition ${a.enabled ? "bg-[#30d158]" : "bg-black/20 dark:bg-white/25"}`}
                  >
                    <span
                      className={`absolute top-[2px] h-[24px] w-[24px] rounded-full bg-white shadow transition-all ${a.enabled ? "left-[22px]" : "left-[2px]"}`}
                    />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete alarm for ${fmtClockTime(a.time)}`}
                    onClick={() =>
                      save({ ...store, alarms: store.alarms.filter((x) => x.id !== a.id) })
                    }
                    className="rounded p-1 text-[var(--win-dim)] hover:text-[#ff453a]"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
          </div>
          <form
            className="flex flex-wrap items-center gap-2 border-t border-[var(--win-border)] px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!alarmTime) return;
              save({
                ...store,
                alarms: [
                  ...store.alarms,
                  {
                    id: `${Date.now()}`,
                    time: alarmTime,
                    label: alarmLabel.trim() || "Alarm",
                    enabled: true,
                  },
                ],
              });
              setAlarmLabel("");
              os.notify("Clock", `Alarm set for ${fmtClockTime(alarmTime)}.`);
            }}
          >
            <input
              aria-label="Alarm time"
              type="time"
              value={alarmTime}
              onChange={(e) => setAlarmTime(e.target.value)}
              className="h-9 rounded-md bg-black/10 px-2.5 outline-none dark:bg-white/10"
            />
            <input
              aria-label="Alarm label"
              value={alarmLabel}
              onChange={(e) => setAlarmLabel(e.target.value)}
              placeholder="Label (optional)"
              className="h-9 min-w-0 flex-1 rounded-md bg-black/10 px-2.5 outline-none placeholder:text-[var(--win-dim)] dark:bg-white/10"
            />
            <button
              type="submit"
              className="rounded-md bg-[var(--accent)] px-4 py-2 font-medium text-white"
            >
              Add Alarm
            </button>
          </form>
        </div>
      )}
      {tab === "stopwatch" && (
        <div className="flex min-h-0 flex-1 flex-col items-center p-4">
          <p className="py-6 text-6xl font-extralight tabular-nums">{fmtSw(swNow)}</p>
          <div className="flex gap-8">
            <button
              type="button"
              onClick={() => {
                if (sw.startedAt) {
                  save({
                    ...store,
                    stopwatch: { ...sw, laps: [swNow, ...sw.laps] },
                  });
                } else {
                  save({
                    ...store,
                    stopwatch: { startedAt: null, elapsedMs: 0, laps: [] },
                  });
                }
              }}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-black/10 font-medium dark:bg-white/10"
            >
              {sw.startedAt ? "Lap" : "Reset"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (sw.startedAt) {
                  save({
                    ...store,
                    stopwatch: { ...sw, startedAt: null, elapsedMs: swNow },
                  });
                } else {
                  save({
                    ...store,
                    stopwatch: { ...sw, startedAt: Date.now() },
                  });
                }
              }}
              className={`flex h-16 w-16 items-center justify-center rounded-full font-medium ${
                sw.startedAt ? "bg-[#ff453a]/20 text-[#ff453a]" : "bg-[#30d158]/20 text-[#1d9e47] dark:text-[#30d158]"
              }`}
            >
              {sw.startedAt ? "Stop" : "Start"}
            </button>
          </div>
          <div className="mt-4 w-full max-w-xs overflow-y-auto">
            {sw.laps.map((l, i) => (
              <div key={i} className="flex justify-between border-b border-[var(--win-border)] py-1.5 tabular-nums">
                <span className="text-[var(--win-dim)]">Lap {sw.laps.length - i}</span>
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
                <button type="button" aria-label="More minutes" onClick={() => setTimerMins((m) => Math.min(720, m + 1))} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/10 text-xl dark:bg-white/10">+</button>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {[1, 5, 10, 20, 30, 60].map((m) => (
                  <button key={m} type="button" onClick={() => setTimerMins(m)} className="rounded-full bg-black/10 px-3 py-1 dark:bg-white/10">
                    {m} min
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  save({
                    ...store,
                    timer: {
                      endsAt: Date.now() + timerMins * 60_000,
                      totalSec: timerMins * 60,
                      label: "",
                    },
                  })
                }
                className="rounded-full bg-[#30d158]/20 px-6 py-2 font-medium text-[#1d9e47] dark:text-[#30d158]"
              >
                Start
              </button>
              <p className="text-center text-[12px] text-[var(--win-dim)]">
                Or ask Raven: “Set a timer for 10 minutes.”
              </p>
            </>
          ) : (
            <>
              <p className="text-6xl font-extralight tabular-nums">
                {Math.floor(timerLeft / 3600) > 0
                  ? `${Math.floor(timerLeft / 3600)}:${String(Math.floor((timerLeft % 3600) / 60)).padStart(2, "0")}:${String(timerLeft % 60).padStart(2, "0")}`
                  : `${Math.floor(timerLeft / 60)}:${String(timerLeft % 60).padStart(2, "0")}`}
              </p>
              {store.timer?.label && (
                <p className="text-[var(--win-dim)]">{store.timer.label}</p>
              )}
              <button
                type="button"
                onClick={() => save({ ...store, timer: null })}
                className="rounded-full bg-[#ff453a]/20 px-6 py-2 font-medium text-[#ff453a]"
              >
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
  const photos = childrenOf(os.files, `${os.home}/Pictures`).filter((f) => f.kind === "image");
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


import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";

// Standalone build: identical UI to the Muse space. The only changes are
// that `api` (./api.ts) stores everything in this browser's localStorage
// instead of calling Muse server actions, the Muse safe-area scrim is a
// plain safe-area spacer, and the server-driven input limits are written
// out as maxLength props below.

type Task = ApiResponse<typeof api, "listTasks">["tasks"][number];
type LogReset = ApiResponse<typeof api, "getCheckLog">["resets"][number];
type Category = string;
type Priority = Task["priority"];
type Status = Task["status"];
type CustomCategory = ApiResponse<typeof api, "getConfig">["categories"][number];
type ThemeColors = NonNullable<ApiResponse<typeof api, "getConfig">["theme"]>;

type CategoryOption = {
  value: Category;
  label: string;
  color: string;
  customId?: number;
  // Default due day tasks in this category inherit (0=Sunday…6=Saturday).
  defaultDueWeekday: number | null;
  // Default due time tasks in this category inherit ("HH:MM").
  defaultDueTime: string | null;
};

// Matches theme.css, used as the starting point for the color pickers
// before the user saves their own theme.
const SYSTEM_THEMES: { light: ThemeColors; dark: ThemeColors } = {
  light: { accent: "#4d7c0f", background: "#e9eef2", surface: "#f7fafc", text: "#14202b" },
  dark: { accent: "#7d9b57", background: "#0c1116", surface: "#141d26", text: "#e6edf3" },
};

// Earthy, muted presets — no bright or neon options.
const THEME_PRESETS: { name: string; theme: ThemeColors }[] = [
  { name: "Paper lime", theme: SYSTEM_THEMES.light },
  { name: "Moss", theme: SYSTEM_THEMES.dark },
  {
    name: "Navy",
    theme: { accent: "#7d9bbd", background: "#101826", surface: "#1a2436", text: "#dbe2ec" },
  },
  {
    name: "Forest",
    theme: { accent: "#3f6b45", background: "#e9efe7", surface: "#f7faf5", text: "#1d2b1f" },
  },
  {
    name: "Bark",
    theme: { accent: "#b07d4f", background: "#1d1712", surface: "#2a211a", text: "#eadfd2" },
  },
  {
    name: "Slate",
    theme: { accent: "#94a3b8", background: "#161a1e", surface: "#20262c", text: "#e2e6ea" },
  },
  {
    name: "Olive",
    theme: { accent: "#a3ad6b", background: "#191c12", surface: "#242819", text: "#e8ead6" },
  },
  {
    name: "Stone",
    theme: { accent: "#5f7350", background: "#eceae4", surface: "#f7f5ef", text: "#2b2b26" },
  },
];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a: string, b: string, amount: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const channel = (x: number, y: number) =>
    Math.round(x + (y - x) * amount)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(ar, br)}${channel(ag, bg)}${channel(ab, bb)}`;
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/** CSS variables for a saved theme; secondary tones derive from the four main colors. */
function themeVars(theme: ThemeColors): Record<string, string> {
  return {
    "--bg": theme.background,
    "--surface": theme.surface,
    "--surface-2": mixHex(theme.surface, theme.text, 0.08),
    "--text": theme.text,
    "--dim": mixHex(theme.text, theme.background, 0.38),
    "--border": mixHex(theme.surface, theme.text, 0.24),
    "--accent": theme.accent,
    "--accent-bright": mixHex(theme.accent, theme.text, 0.18),
    "--on-accent":
      contrastRatio(theme.accent, "#ffffff") >= contrastRatio(theme.accent, "#101510")
        ? "#ffffff"
        : "#101510",
  };
}

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
];

const STATUSES: { value: Status; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "doing", label: "Doing" },
  { value: "blocked", label: "Blocked" },
  { value: "done", label: "Done" },
];

function categoryOption(
  c: Category,
  categories: CategoryOption[],
): CategoryOption {
  return (
    categories.find((x) => x.value === c) ?? {
      value: c,
      label: c === "" ? "No category" : c,
      color: "#94a3b8",
      defaultDueWeekday: null,
      defaultDueTime: null,
    }
  );
}

// Weekly due days, Monday first. Values match JS getDay: 0=Sunday…6=Saturday.
const WEEKDAYS: { value: number; short: string; full: string }[] = [
  { value: 1, short: "Mon", full: "Monday" },
  { value: 2, short: "Tue", full: "Tuesday" },
  { value: 3, short: "Wed", full: "Wednesday" },
  { value: 4, short: "Thu", full: "Thursday" },
  { value: 5, short: "Fri", full: "Friday" },
  { value: 6, short: "Sat", full: "Saturday" },
  { value: 0, short: "Sun", full: "Sunday" },
];

function weekdayShort(value: number): string {
  return WEEKDAYS.find((d) => d.value === value)?.short ?? "";
}

function weekdayFull(value: number): string {
  return WEEKDAYS.find((d) => d.value === value)?.full ?? "";
}

/** "15:00" -> "3:00 PM" for display; the stored value stays 24-hour. */
function formatTime(time: string): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  const suffix = hour < 12 ? "AM" : "PM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

/** " · due Tue 3:00 PM" suffix for category options, or "" with no default. */
function categoryDueSuffix(cat: {
  defaultDueWeekday: number | null;
  defaultDueTime: string | null;
}): string {
  if (cat.defaultDueWeekday === null && cat.defaultDueTime === null) return "";
  const day =
    cat.defaultDueWeekday !== null ? weekdayShort(cat.defaultDueWeekday) : "";
  const time =
    cat.defaultDueTime !== null ? formatTime(cat.defaultDueTime) : "";
  return ` · due ${[day, time].filter(Boolean).join(" ")}`;
}

/** Explains whether a due day comes from the category default or an override. */
function dueHint(cat: CategoryOption, isCustom: boolean): string {
  if (cat.value === "")
    return "No category, so this task uses its own due day. Pick a category when editing to use that category's default.";
  if (isCustom)
    return `Custom due day for this task. The ${cat.label} default is ${
      cat.defaultDueWeekday !== null
        ? weekdayFull(cat.defaultDueWeekday)
        : "no due day"
    }.`;
  if (cat.defaultDueWeekday !== null)
    return `Using the ${cat.label} default (${weekdayFull(cat.defaultDueWeekday)}). Pick a different day to override just this task.`;
  return `${cat.label} has no default due day. Pick a day for just this task, or set a default in Theme & categories.`;
}

/** Explains whether a due time comes from the category default or an override. */
function dueTimeHint(cat: CategoryOption, isCustom: boolean): string {
  if (cat.value === "")
    return "No category, so this task uses its own due time. Pick a category when editing to use that category's default.";
  if (isCustom)
    return `Custom due time for this task. The ${cat.label} default is ${
      cat.defaultDueTime !== null
        ? formatTime(cat.defaultDueTime)
        : "no due time"
    }.`;
  if (cat.defaultDueTime !== null)
    return `Using the ${cat.label} default (${formatTime(cat.defaultDueTime)}). Pick a different time to override just this task.`;
  return `${cat.label} has no default due time. Pick a time for just this task, or set a default in Theme & categories.`;
}

/** Most recent Sunday 5:00 PM local time — when checks last reset. */
function cycleStart(now: Date): Date {
  const sunday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - now.getDay(),
    17,
    0,
    0,
    0,
  );
  if (sunday.getTime() > now.getTime()) sunday.setDate(sunday.getDate() - 7);
  return sunday;
}

function nextReset(now: Date): Date {
  const next = cycleStart(now);
  next.setDate(next.getDate() + 7);
  return next;
}

/**
 * When a due weekday falls due in the week containing `now` (weeks run
 * Sunday 5 PM to Sunday 5 PM): at its due time when one is set, otherwise
 * Monday–Saturday at end of day and Sunday at the 5 PM reset.
 */
function dueInstantFor(weekday: number, time: string | null, now: Date): Date {
  const due = cycleStart(now);
  due.setDate(due.getDate() + (weekday === 0 ? 7 : weekday));
  if (time !== null) {
    const [hour = 0, minute = 0] = time.split(":").map(Number);
    due.setHours(hour, minute, 0, 0);
  } else if (weekday !== 0) {
    due.setHours(23, 59, 59, 999);
  }
  return due;
}

function isTaskOverdue(task: Task, now: Date): boolean {
  return (
    task.status !== "done" &&
    task.dueWeekday !== null &&
    now.getTime() > dueInstantFor(task.dueWeekday, task.dueTime, now).getTime()
  );
}

function wasDoneOverdue(task: Task): boolean {
  if (!task.completedAt || task.dueWeekday === null) return false;
  const completed = new Date(task.completedAt);
  return (
    completed.getTime() >
    dueInstantFor(task.dueWeekday, task.dueTime, completed).getTime()
  );
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dueInfo(
  task: Task,
  now: Date,
): { label: string; overdue: boolean; soon: boolean } | null {
  const timeSuffix = task.dueTime !== null ? ` ${formatTime(task.dueTime)}` : "";
  if (task.dueWeekday === null) {
    // A due time with no due day still shows, but can't be overdue.
    return task.dueTime !== null
      ? { label: `Due${timeSuffix}`, overdue: false, soon: false }
      : null;
  }
  const short = weekdayShort(task.dueWeekday);
  const full = weekdayFull(task.dueWeekday);
  if (task.status === "done") {
    return wasDoneOverdue(task)
      ? {
          label: `Done overdue · Due ${short}${timeSuffix}`,
          overdue: true,
          soon: false,
        }
      : { label: `Due ${full}${timeSuffix}`, overdue: false, soon: false };
  }
  const due = dueInstantFor(task.dueWeekday, task.dueTime, now);
  if (now.getTime() > due.getTime())
    return {
      label: `Overdue · Due ${short}${timeSuffix}`,
      overdue: true,
      soon: false,
    };
  if (sameDay(due, now))
    return { label: `Due today${timeSuffix}`, overdue: false, soon: true };
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (sameDay(due, tomorrow))
    return { label: `Due tomorrow${timeSuffix}`, overdue: false, soon: true };
  return { label: `Due ${full}${timeSuffix}`, overdue: false, soon: false };
}

const priorityWeight: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

type SortMode = "manual" | "smart" | "due" | "priority" | "newest" | "oldest";
type StatusFilter = "all" | "open" | Status;

function sortTasks(tasks: Task[], mode: SortMode, now: Date): Task[] {
  const byCreated = (a: Task, b: Task) => a.createdAt.localeCompare(b.createdAt);
  // Monday first through Sunday, earlier due time first within a day
  // (no due time sorts as end of day); no due day last.
  const dueOrder = (t: Task) => {
    if (t.dueWeekday === null) return 99;
    const day = t.dueWeekday === 0 ? 7 : t.dueWeekday;
    const [hour = 23, minute = 59] =
      t.dueTime !== null ? t.dueTime.split(":").map(Number) : [23, 59];
    return day + (hour * 60 + minute) / (24 * 60);
  };
  const byDue = (a: Task, b: Task) =>
    dueOrder(a) - dueOrder(b) || byCreated(a, b);
  const sorted = [...tasks];
  switch (mode) {
    case "manual":
      break;
    case "newest":
      sorted.sort((a, b) => byCreated(b, a));
      break;
    case "oldest":
      sorted.sort(byCreated);
      break;
    case "due":
      sorted.sort((a, b) => (a.status === "done" ? 1 : 0) - (b.status === "done" ? 1 : 0) || byDue(a, b));
      break;
    case "priority":
      sorted.sort(
        (a, b) =>
          (a.status === "done" ? 1 : 0) - (b.status === "done" ? 1 : 0) ||
          priorityWeight[a.priority] - priorityWeight[b.priority] ||
          byDue(a, b),
      );
      break;
    default:
      sorted.sort((a, b) => {
        const doneDiff = (a.status === "done" ? 1 : 0) - (b.status === "done" ? 1 : 0);
        if (doneDiff) return doneDiff;
        const aOver = isTaskOverdue(a, now) ? 0 : 1;
        const bOver = isTaskOverdue(b, now) ? 0 : 1;
        if (aOver !== bOver) return aOver - bOver;
        const aDoing = a.status === "doing" ? 0 : 1;
        const bDoing = b.status === "doing" ? 0 : 1;
        if (aDoing !== bDoing) return aDoing - bDoing;
        return priorityWeight[a.priority] - priorityWeight[b.priority] || byDue(a, b);
      });
  }
  return sorted;
}

const inputClass =
  "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-2 focus:outline-[var(--accent)]";
const selectClass =
  "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1.5 text-sm text-[var(--text)] focus:outline-2 focus:outline-[var(--accent)]";
const labelClass = "mono block text-xs tracking-wide text-[var(--dim)] uppercase";
// Panel close buttons get a full 44px tap target with a visible border:
// the old bare ✕ was only ~24px wide, easy for a finger tap to miss.
const closeButtonClass =
  "mono grid h-11 w-11 shrink-0 place-items-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] text-lg leading-none text-[var(--text)] active:bg-[var(--border)]";

/** Whether a quick-add panel was left open last time (defaults open). */
function panelStartsOpen(key: string): boolean {
  try {
    return window.localStorage.getItem(key) !== "closed";
  } catch {
    return true;
  }
}

function rememberPanelOpen(key: string, open: boolean) {
  try {
    window.localStorage.setItem(key, open ? "open" : "closed");
  } catch {
    // Storage unavailable (e.g. blocked in the shell): closing still
    // works for this visit, it just won't stick across visits.
  }
}

/**
 * Weekly due-day picker; null means no due day. Tapping the chosen day
 * keeps it — only the explicit Clear button clears, so a confirming tap
 * on an inherited default can't silently wipe it.
 */
function DueDayField({
  label,
  chipPrefix,
  clearLabel,
  value,
  onChange,
  disabled,
  heading = "Due day of the week",
  hint,
}: {
  label: string;
  chipPrefix: string;
  clearLabel: string;
  value: number | null;
  onChange: (value: number | null) => void;
  disabled?: boolean;
  heading?: string;
  hint?: string;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className={labelClass}>{heading}</span>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {WEEKDAYS.map((day) => {
          const active = value === day.value;
          return (
            <button
              key={day.value}
              type="button"
              aria-label={`${chipPrefix} ${day.full}`}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onChange(day.value)}
              className="mono min-w-11 rounded-full border px-2.5 py-1.5 text-xs disabled:opacity-60"
              style={
                active
                  ? {
                      background: "var(--accent)",
                      color: "var(--on-accent)",
                      borderColor: "var(--accent)",
                      fontWeight: 600,
                    }
                  : { borderColor: "var(--border)", color: "var(--dim)" }
              }
            >
              {day.short}
            </button>
          );
        })}
        {value !== null && (
          <button
            type="button"
            aria-label={clearLabel}
            disabled={disabled}
            onClick={() => onChange(null)}
            className="mono rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--dim)] disabled:opacity-60"
          >
            Clear
          </button>
        )}
      </div>
      {hint && <p className="mt-1.5 text-xs text-[var(--dim)]">{hint}</p>}
    </div>
  );
}

/** Due-time picker; null means no due time. Clear removes it explicitly. */
function DueTimeField({
  label,
  clearLabel,
  value,
  onChange,
  disabled,
  heading = "Due time",
  hint,
}: {
  label: string;
  clearLabel: string;
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  heading?: string;
  hint?: string;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className={labelClass}>{heading}</span>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input
          type="time"
          aria-label={label}
          value={value ?? ""}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value || null)}
          className={`${selectClass} mono disabled:opacity-60`}
        />
        {value !== null && (
          <>
            <span className="mono text-xs text-[var(--dim)]">
              {formatTime(value)}
            </span>
            <button
              type="button"
              aria-label={clearLabel}
              disabled={disabled}
              onClick={() => onChange(null)}
              className="mono rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--dim)] disabled:opacity-60"
            >
              Clear
            </button>
          </>
        )}
      </div>
      {hint && <p className="mt-1.5 text-xs text-[var(--dim)]">{hint}</p>}
    </div>
  );
}

// The few category colors on offer: earthy greens first, then muted
// neutrals and navy. Nothing bright or neon.
const CATEGORY_COLORS: { name: string; value: string }[] = [
  { name: "Green", value: "#527a52" },
  { name: "Dark green", value: "#2f5233" },
  { name: "Olive green", value: "#6f7d3a" },
  { name: "Grey", value: "#7a7d7a" },
  { name: "Charcoal", value: "#3c4145" },
  { name: "Brown", value: "#7a5230" },
  { name: "Navy", value: "#2e4057" },
  { name: "Black", value: "#1c1c1a" },
];

/** Category color picker: a short row of swatches instead of a full color wheel. */
function CategoryColorPicker({
  label,
  chipPrefix,
  value,
  onChange,
}: {
  label: string;
  chipPrefix: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const selected = CATEGORY_COLORS.find((c) => c.value === value);
  return (
    <div role="group" aria-label={label}>
      <span className={labelClass}>
        Color{selected ? ` · ${selected.name}` : ""}
      </span>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {CATEGORY_COLORS.map((c) => {
          const active = value === c.value;
          return (
            <button
              key={c.value}
              type="button"
              aria-label={`${chipPrefix} ${c.name}`}
              aria-pressed={active}
              onClick={() => onChange(c.value)}
              className="h-9 w-9 shrink-0 rounded-full border border-[var(--border)]"
              style={{
                background: c.value,
                boxShadow: active
                  ? "0 0 0 2px var(--surface), 0 0 0 4px var(--accent)"
                  : undefined,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

function StatusDot({ status }: { status: Status }) {
  const color =
    status === "done"
      ? "var(--accent)"
      : status === "doing"
        ? "var(--info)"
        : status === "blocked"
          ? "var(--warn)"
          : "var(--dim)";
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ background: color }}
    />
  );
}

/** Returns ids with fromId moved to toId's slot; unchanged if either is missing. */
function moveId(ids: number[], fromId: number, toId: number): number[] {
  const from = ids.indexOf(fromId);
  const to = ids.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return ids;
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return ids;
  next.splice(to, 0, moved);
  return next;
}

function GripIcon() {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
      {[2, 8, 14].map((y) =>
        [2, 8].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill="currentColor" />),
      )}
    </svg>
  );
}

function DragHandle({
  label,
  dragging,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onKeyDown,
}: {
  label: string;
  dragging: boolean;
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title="Drag to move"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      className="flex h-9 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-[var(--radius)] text-[var(--dim)] select-none active:cursor-grabbing"
      style={dragging ? { color: "var(--accent)" } : undefined}
    >
      <GripIcon />
    </button>
  );
}

/** Id of the row under the pointer, for rows tagged with the given data attribute. */
function rowIdAtPoint(x: number, y: number, attr: string): number | null {
  const el = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>(`[data-${attr}]`);
  const raw = el?.dataset[attr.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())];
  const id = raw ? Number(raw) : NaN;
  return Number.isFinite(id) ? id : null;
}

function autoScroll(e: PointerEvent<HTMLButtonElement>) {
  const margin = 72;
  if (e.clientY < margin) window.scrollBy(0, -14);
  else if (e.clientY > window.innerHeight - margin) window.scrollBy(0, 14);
}

/** Add-category form, styled like the quick-add task form below it. */
function AddCategoryForm({
  existingCategories,
  onAdded,
  onChanged,
  onClose,
  hidden,
}: {
  existingCategories: CustomCategory[];
  onAdded: (slug: string, name: string, message?: string) => void;
  onChanged: () => void;
  onClose: () => void;
  hidden: boolean;
}) {
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [color, setColor] = useState(CATEGORY_COLORS[0]?.value ?? "#527a52");
  const [defaultDue, setDefaultDue] = useState<number | null>(null);
  const [defaultDueTime, setDefaultDueTime] = useState<string | null>(null);

  const addCategory = useMutation({
    mutationFn: async () => {
      // Naming a category that already exists updates its default due
      // day/time (when picked here) instead of failing as a duplicate,
      // so setting a default from this form always lands somewhere.
      const existing = existingCategories.find(
        (c) => c.name.toLowerCase() === name.trim().toLowerCase(),
      );
      if (existing) {
        if (defaultDue !== null)
          await api.setCategoryDefaultDueDay({
            id: existing.id,
            defaultDueWeekday: defaultDue,
          });
        if (defaultDueTime !== null)
          await api.setCategoryDefaultDueTime({
            id: existing.id,
            defaultDueTime,
          });
        const defaultParts = [
          defaultDue !== null ? weekdayFull(defaultDue) : null,
          defaultDueTime !== null ? formatTime(defaultDueTime) : null,
        ].filter(Boolean);
        return {
          slug: existing.slug,
          name: existing.name,
          message:
            defaultParts.length > 0
              ? `“${existing.name}” already exists — its default due is now ${defaultParts.join(" ")}, and it's selected for your next task below.`
              : `“${existing.name}” already exists — it's selected for your next task below.`,
        };
      }
      const result = await api.addCategory({
        name: name.trim(),
        color,
        defaultDueWeekday: defaultDue,
        defaultDueTime,
      });
      return { slug: result.slug, name: name.trim(), message: undefined };
    },
    onSuccess: (result) => {
      setName("");
      setDefaultDue(null);
      setDefaultDueTime(null);
      setNameError(null);
      onChanged();
      onAdded(result.slug, result.name, result.message);
    },
    onError: (e: unknown) =>
      setNameError(
        e instanceof Error ? e.message : "Could not add that category.",
      ),
  });

  function submitCategory(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setNameError("Name the category first — e.g. “Home lab”.");
      return;
    }
    setNameError(null);
    addCategory.mutate();
  }

  return (
    <form
      onSubmit={submitCategory}
      className={`mb-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 ${hidden ? "hidden" : ""}`}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className={`${labelClass} pl-1`}>New category</p>
        <button
          type="button"
          aria-label="Close new category"
          onClick={onClose}
          className={closeButtonClass}
        >
          ✕
        </button>
      </div>
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="mono pl-1 text-lg text-[var(--accent)]">
          &gt;
        </span>
        <input
          maxLength={40}
          aria-label="New category"
          placeholder="Add a category…"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (nameError) setNameError(null);
          }}
          className="min-w-0 flex-1 bg-transparent px-1 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none"
        />
        <button
          type="submit"
          aria-label="Add category"
          disabled={addCategory.isPending}
          className="shrink-0 rounded-[var(--radius)] px-4 py-2 text-base font-semibold disabled:opacity-60"
          style={{ background: "var(--accent)", color: "var(--on-accent)" }}
        >
          {addCategory.isPending ? "Adding…" : "Add"}
        </button>
      </div>
      {nameError && (
        <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
          {nameError}
        </p>
      )}
      <div className="mt-3 border-t border-[var(--border)] pt-3">
        <CategoryColorPicker
          label="New category color"
          chipPrefix="Set new category color to"
          value={color}
          onChange={setColor}
        />
      </div>
      <div className="mt-3 border-t border-[var(--border)] pt-3">
        <DueDayField
          label="Default due day for new category"
          chipPrefix="Set new category default due day to"
          clearLabel="Clear new category default due day"
          heading="Default due day for tasks in this category"
          value={defaultDue}
          onChange={setDefaultDue}
          hint="Saved when you tap Add. Tasks in this category will be due this day unless you override them. To change a category you already have, type its name here or open Theme & categories."
        />
        <div className="mt-3">
          <DueTimeField
            label="Default due time for new category"
            clearLabel="Clear new category default due time"
            heading="Default due time for tasks in this category"
            value={defaultDueTime}
            onChange={setDefaultDueTime}
            hint="Saved when you tap Add. Tasks in this category will be due at this time on their due day unless you override them."
          />
        </div>
      </div>
    </form>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const tasksQuery = useQuery({
    queryKey: ["tasks"],
    // Report the local timezone so the Sunday 5 PM reset follows it.
    queryFn: () =>
      api.listTasks({
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
  });
  const logQuery = useQuery({
    queryKey: ["check-log"],
    queryFn: () => api.getCheckLog({}),
  });
  const tasks = useMemo(() => tasksQuery.data?.tasks ?? [], [tasksQuery.data]);
  const configQuery = useQuery({
    queryKey: ["config"],
    queryFn: () => api.getConfig({}),
  });
  const customCategories = useMemo(
    () => configQuery.data?.categories ?? [],
    [configQuery.data],
  );
  const categories = useMemo<CategoryOption[]>(
    () =>
      customCategories.map((c) => ({
        value: c.slug,
        label: c.name,
        color: c.color,
        customId: c.id,
        defaultDueWeekday: c.defaultDueWeekday,
        defaultDueTime: c.defaultDueTime,
      })),
    [customCategories],
  );

  const [notice, setNotice] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["tasks"] });
  const invalidateLog = () =>
    queryClient.invalidateQueries({ queryKey: ["check-log"] });

  // Listing tasks applies a due Sunday reset first, so refresh the log
  // after each task fetch to pick up a reset that just landed.
  const tasksUpdatedAt = tasksQuery.dataUpdatedAt;
  useEffect(() => {
    if (tasksUpdatedAt > 0) invalidateLog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasksUpdatedAt]);

  // Tick so overdue labels stay current, and refetch when the Sunday 5 PM
  // reset boundary passes while the page is open.
  const [now, setNow] = useState(() => new Date());
  const boundaryRef = useRef(cycleStart(now).getTime());
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = new Date();
      setNow(current);
      const boundary = cycleStart(current).getTime();
      if (boundary !== boundaryRef.current) {
        boundaryRef.current = boundary;
        queryClient.invalidateQueries({ queryKey: ["tasks"] });
        queryClient.invalidateQueries({ queryKey: ["check-log"] });
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [queryClient]);
  const invalidateConfig = () => {
    queryClient.invalidateQueries({ queryKey: ["config"] });
    invalidate();
  };

  // Theme: undefined draft = use the saved theme; null = system light/dark.
  const [themeDraft, setThemeDraft] = useState<ThemeColors | null | undefined>(
    undefined,
  );
  const [showCustomize, setShowCustomize] = useState(false);
  const savedTheme = configQuery.data?.theme ?? null;
  const effectiveTheme = themeDraft !== undefined ? themeDraft : savedTheme;
  const systemTheme =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? SYSTEM_THEMES.dark
      : SYSTEM_THEMES.light;
  const pickerTheme = effectiveTheme ?? systemTheme;

  useEffect(() => {
    const root = document.documentElement;
    const vars = effectiveTheme ? themeVars(effectiveTheme) : {};
    const names = [
      "--bg",
      "--surface",
      "--surface-2",
      "--text",
      "--dim",
      "--border",
      "--accent",
      "--accent-bright",
      "--on-accent",
    ];
    for (const name of names) {
      const value = vars[name];
      if (value) root.style.setProperty(name, value);
      else root.style.removeProperty(name);
    }
    return () => {
      for (const name of names) root.style.removeProperty(name);
    };
  }, [effectiveTheme]);

  const updateTheme = useMutation({
    mutationFn: (theme: ThemeColors | null) => api.updateTheme({ theme }),
    onSuccess: () => {
      setNotice(null);
      queryClient.invalidateQueries({ queryKey: ["config"] });
    },
    onError: (e: unknown) =>
      setNotice(e instanceof Error ? e.message : "Something went wrong. Try again."),
  });
  const themeSaveTimer = useRef<number | null>(null);
  function applyTheme(theme: ThemeColors | null) {
    setThemeDraft(theme);
    if (themeSaveTimer.current) window.clearTimeout(themeSaveTimer.current);
    themeSaveTimer.current = window.setTimeout(() => updateTheme.mutate(theme), 400);
  }
  const onError = (e: unknown) =>
    setNotice(e instanceof Error ? e.message : "Something went wrong. Try again.");

  // Quick-add state
  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>("");
  const [priority, setPriority] = useState<Priority>("normal");
  // Until the user picks a day themselves, the new task inherits its
  // category's default due day.
  const [dueDay, setDueDay] = useState<number | null>(null);
  const [dueIsCustom, setDueIsCustom] = useState(false);
  const [dueTime, setDueTime] = useState<string | null>(null);
  const [dueTimeIsCustom, setDueTimeIsCustom] = useState(false);
  const selectedCategory = categoryOption(category, categories);
  const effectiveDueDay = dueIsCustom
    ? dueDay
    : selectedCategory.defaultDueWeekday;
  const effectiveDueTime = dueTimeIsCustom
    ? dueTime
    : selectedCategory.defaultDueTime;
  const [notes, setNotes] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  // Both quick-add panels can be closed to get them out of the way;
  // they stay mounted while closed so a half-typed entry isn't lost.
  // The open/closed choice is remembered, so a closed panel stays
  // closed next visit instead of popping back open.
  const [showNewCategory, setShowNewCategory] = useState(() =>
    panelStartsOpen("tech-to-do:new-category-panel"),
  );
  const [showNewTask, setShowNewTask] = useState(() =>
    panelStartsOpen("tech-to-do:new-task-panel"),
  );
  useEffect(() => {
    rememberPanelOpen("tech-to-do:new-category-panel", showNewCategory);
  }, [showNewCategory]);
  useEffect(() => {
    rememberPanelOpen("tech-to-do:new-task-panel", showNewTask);
  }, [showNewTask]);

  // List state
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<Category | "all">("all");

  // A just-added category is selected before the config refetch lands;
  // don't let the stale-category guard below clear it in the meantime.
  const justAddedCategoryRef = useRef<string | null>(null);

  // If the selected category is deleted, fall back instead of filtering to nothing.
  useEffect(() => {
    if (!configQuery.data) return;
    if (category !== "" && category === justAddedCategoryRef.current) {
      if (categories.some((c) => c.value === category))
        justAddedCategoryRef.current = null;
    } else if (category !== "" && !categories.some((c) => c.value === category)) {
      setCategory("");
      setDueIsCustom(false);
      setDueDay(null);
      setDueTimeIsCustom(false);
      setDueTime(null);
    }
    if (
      categoryFilter !== "all" &&
      categoryFilter !== "" &&
      !categories.some((c) => c.value === categoryFilter)
    )
      setCategoryFilter("all");
  }, [configQuery.data, categories, category, categoryFilter]);
  const [sort, setSort] = useState<SortMode>("manual");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // Category stacks the user has collapsed, by category slug ("" is the
  // uncategorized stack). Everything starts expanded.
  const [collapsedCategories, setCollapsedCategories] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [confirmReset, setConfirmReset] = useState(false);

  // Drag-to-reorder state
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const dragRef = useRef<{ id: number; overId: number } | null>(null);

  const addTask = useMutation({
    mutationFn: () =>
      api.addTask({
        title: title.trim(),
        notes: notes.trim(),
        category,
        priority,
        dueWeekday: dueIsCustom ? dueDay : null,
        dueIsCustom,
        dueTime: dueTimeIsCustom ? dueTime : null,
        dueTimeIsCustom,
      }),
    onSuccess: () => {
      setTitle("");
      setNotes("");
      setDueDay(null);
      setDueIsCustom(false);
      setDueTime(null);
      setDueTimeIsCustom(false);
      setPriority("normal");
      setNotice(null);
      invalidate();
    },
    onError,
  });

  const setStatus = useMutation({
    mutationFn: (args: { id: number; status: Status }) => api.setStatus(args),
    onSuccess: () => {
      setNotice(null);
      invalidate();
    },
    onError,
  });

  const reorderTasks = useMutation({
    mutationFn: (ids: number[]) => api.reorderTasks({ ids }),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const prev = queryClient.getQueryData<ApiResponse<typeof api, "listTasks">>([
        "tasks",
      ]);
      if (prev) {
        const byId = new Map(prev.tasks.map((t) => [t.id, t]));
        const ordered = ids
          .map((id) => byId.get(id))
          .filter((t): t is Task => t !== undefined);
        const rest = prev.tasks.filter((t) => !ids.includes(t.id));
        queryClient.setQueryData(["tasks"], { tasks: [...ordered, ...rest] });
      }
      return { prev };
    },
    onError: (e, _ids, context) => {
      if (context?.prev) queryClient.setQueryData(["tasks"], context.prev);
      onError(e);
    },
    onSuccess: () => {
      setNotice(null);
      invalidate();
    },
  });

  const resetChecks = useMutation({
    mutationFn: () => api.resetChecks({}),
    onSuccess: (result) => {
      setConfirmReset(false);
      setNotice(null);
      const total = result.clearedTasks + result.clearedSteps;
      setInfo(
        total === 0
          ? "No checks to reset."
          : `Checks reset — ${result.clearedTasks} task${result.clearedTasks === 1 ? "" : "s"} and ${result.clearedSteps} step${result.clearedSteps === 1 ? "" : "s"} unchecked. Nothing was logged.`,
      );
      invalidate();
    },
    onError,
  });

  const doneCount = tasks.filter((t) => t.status === "done").length;
  const doingCount = tasks.filter((t) => t.status === "doing").length;
  const blockedCount = tasks.filter((t) => t.status === "blocked").length;
  const openCount = tasks.length - doneCount;
  const overdueCount = tasks.filter((t) => isTaskOverdue(t, now)).length;
  const pct = tasks.length === 0 ? 0 : Math.round((doneCount / tasks.length) * 100);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = tasks.filter((t) => {
      if (statusFilter === "open" && t.status === "done") return false;
      if (statusFilter !== "all" && statusFilter !== "open" && t.status !== statusFilter)
        return false;
      if (categoryFilter !== "all" && t.category !== categoryFilter) return false;
      if (
        q &&
        !`${t.title} ${t.notes} ${categoryOption(t.category, categories).label}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
    return sortTasks(filtered, sort, now);
  }, [tasks, search, statusFilter, categoryFilter, sort, categories, now]);

  // Tasks stack under their category: one section per category with the
  // category name on top and its tasks below, in the chosen sort order.
  // Sections follow the categories' own order, with uncategorized tasks
  // last. Categories with no visible tasks get no section.
  const groups = useMemo(() => {
    const byCategory = new Map<string, Task[]>();
    for (const task of visible) {
      const stack = byCategory.get(task.category);
      if (stack) stack.push(task);
      else byCategory.set(task.category, [task]);
    }
    const ordered: { option: CategoryOption; tasks: Task[] }[] = [];
    for (const cat of categories) {
      const stack = byCategory.get(cat.value);
      if (stack && stack.length > 0) {
        ordered.push({ option: cat, tasks: stack });
        byCategory.delete(cat.value);
      }
    }
    const uncategorized = byCategory.get("");
    byCategory.delete("");
    for (const [slug, stack] of byCategory) {
      ordered.push({ option: categoryOption(slug, categories), tasks: stack });
    }
    if (uncategorized && uncategorized.length > 0) {
      ordered.push({
        option: categoryOption("", categories),
        tasks: uncategorized,
      });
    }
    return ordered;
  }, [visible, categories]);
  // The order on screen, stack by stack — what drag-to-move works on.
  const displayed = useMemo(() => groups.flatMap((g) => g.tasks), [groups]);

  function commitReorder(fromId: number, toId: number) {
    if (fromId === toId) return;
    // Dragging reorders within a category stack; it never moves a task
    // into a different category.
    const from = tasks.find((t) => t.id === fromId);
    const to = tasks.find((t) => t.id === toId);
    if (!from || !to || from.category !== to.category) return;
    const displayedIds = displayed.map((t) => t.id);
    const newDisplayed = moveId(displayedIds, fromId, toId);
    if (newDisplayed === displayedIds) return;
    // Keep the order currently on screen as the manual order, with the
    // dragged task moved; filtered-out tasks keep their relative slots.
    const baseIds = sortTasks(tasks, sort, now).map((t) => t.id);
    const displayedSet = new Set(displayedIds);
    let slot = 0;
    const nextIds = baseIds.map((id) =>
      displayedSet.has(id) ? (newDisplayed[slot++] ?? id) : id,
    );
    setSort("manual");
    reorderTasks.mutate(nextIds);
  }

  function startTaskDrag(e: PointerEvent<HTMLButtonElement>, id: number) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { id, overId: id };
    setDraggingId(id);
    setOverId(id);
  }

  function moveTaskDrag(e: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    autoScroll(e);
    const target = rowIdAtPoint(e.clientX, e.clientY, "task-id");
    // Only rows in the dragged task's own category stack are drop targets.
    const dragged = tasks.find((t) => t.id === drag.id);
    const targetTask =
      target !== null ? tasks.find((t) => t.id === target) : undefined;
    if (
      target !== null &&
      target !== drag.overId &&
      dragged &&
      targetTask &&
      targetTask.category === dragged.category
    ) {
      drag.overId = target;
      setOverId(target);
    }
  }

  function endTaskDrag() {
    const drag = dragRef.current;
    dragRef.current = null;
    setDraggingId(null);
    setOverId(null);
    if (drag) commitReorder(drag.id, drag.overId);
  }

  function taskDragKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: number) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const index = displayed.findIndex((t) => t.id === id);
    const neighbor = displayed[index + (e.key === "ArrowUp" ? -1 : 1)];
    // commitReorder ignores a neighbor in a different category stack.
    if (neighbor) commitReorder(id, neighbor.id);
  }

  function submitAdd(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setTitleError("Type the task first — e.g. “Update router firmware”.");
      return;
    }
    setTitleError(null);
    addTask.mutate();
  }

  const filterTabs: { value: StatusFilter; label: string; count: number }[] = [
    { value: "all", label: "All", count: tasks.length },
    { value: "open", label: "Open", count: openCount },
    { value: "doing", label: "Doing", count: doingCount },
    { value: "blocked", label: "Blocked", count: blockedCount },
    { value: "done", label: "Done", count: doneCount },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div aria-hidden="true" style={{ height: "env(safe-area-inset-top)" }} />
      <main className="mx-auto w-full max-w-3xl px-4 pt-5 pb-16">
        {/* Queue readout */}
        <section aria-label="Progress" className="mb-5">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="mono text-xs tracking-widest text-[var(--dim)] uppercase">
                Tech queue
              </p>
              <p className="mono mt-1 text-4xl leading-none font-semibold">
                {doneCount}
                <span className="text-[var(--dim)]">/{tasks.length}</span>
                <span className="ml-3 text-lg text-[var(--accent)]">{pct}%</span>
              </p>
            </div>
            <dl className="mono grid grid-cols-3 gap-x-4 text-right text-xs text-[var(--dim)]">
              <div>
                <dt className="uppercase">Open</dt>
                <dd className="text-base text-[var(--text)]">{openCount}</dd>
              </div>
              <div>
                <dt className="uppercase">Doing</dt>
                <dd className="text-base" style={{ color: "var(--info)" }}>
                  {doingCount}
                </dd>
              </div>
              <div>
                <dt className="uppercase">Overdue</dt>
                <dd
                  className="text-base"
                  style={{ color: overdueCount > 0 ? "var(--warn)" : "var(--text)" }}
                >
                  {overdueCount}
                </dd>
              </div>
            </dl>
          </div>
          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Tasks completed"
          >
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${pct}%`, background: "var(--accent)" }}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {tasks.length > 0 && openCount === 0 ? (
              <p className="mono text-sm text-[var(--accent)]">
                Queue clear. Everything is done.
              </p>
            ) : (
              <p className="mono text-xs text-[var(--dim)]">
                Checks reset Sundays at 5:00 PM · next{" "}
                {nextReset(now).toLocaleDateString(undefined, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
              </p>
            )}
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                aria-expanded={confirmReset}
                onClick={() => setConfirmReset((v) => !v)}
                className="mono rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--dim)]"
              >
                Reset checks
              </button>
              <button
                type="button"
                aria-expanded={showCustomize}
                onClick={() => setShowCustomize((v) => !v)}
                className="mono rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--dim)]"
              >
                {showCustomize ? "Close customize" : "Theme & categories"}
              </button>
            </div>
          </div>
          {confirmReset && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-[var(--dim)]">
                Uncheck all done tasks and steps? Tasks stay, and this reset
                won&apos;t be logged.
              </span>
              <button
                type="button"
                disabled={resetChecks.isPending}
                onClick={() => resetChecks.mutate()}
                className="rounded-[var(--radius)] border px-3 py-1.5 font-medium disabled:opacity-60"
                style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
              >
                {resetChecks.isPending ? "Resetting…" : "Yes, reset checks"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5"
              >
                Keep
              </button>
            </div>
          )}
          {info && (
            <p
              role="status"
              className="mt-2 flex items-center justify-between gap-3 rounded-[var(--radius)] border px-3 py-2 text-sm"
              style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
            >
              <span>{info}</span>
              <button
                type="button"
                aria-label="Dismiss message"
                onClick={() => setInfo(null)}
                className="mono shrink-0 px-1 text-sm"
              >
                ✕
              </button>
            </p>
          )}
        </section>

        {showCustomize && (
          <CustomizePanel
            customCategories={customCategories}
            pickerTheme={pickerTheme}
            hasCustomTheme={effectiveTheme !== null}
            onApplyTheme={applyTheme}
            onChanged={invalidateConfig}
            onError={onError}
          />
        )}

        {/* Quick add category, above quick add task */}
        {!showNewCategory && (
          <div className="mb-3">
            <button
              type="button"
              aria-expanded={false}
              onClick={() => setShowNewCategory(true)}
              className="mono min-h-11 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--dim)]"
            >
              + New category
            </button>
          </div>
        )}
        <AddCategoryForm
          existingCategories={customCategories}
          hidden={!showNewCategory}
          onClose={() => setShowNewCategory(false)}
          onChanged={invalidateConfig}
          onAdded={(slug, name, message) => {
            justAddedCategoryRef.current = slug;
            setCategory(slug);
            setNotice(null);
            setInfo(
              message ??
                `Category “${name}” added and selected for your next task below.`,
            );
          }}
        />

        {/* Quick add */}
        {!showNewTask && (
          <button
            type="button"
            aria-expanded={false}
            onClick={() => setShowNewTask(true)}
            className="mono min-h-11 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--dim)]"
          >
            + New task
          </button>
        )}
        <form
          onSubmit={submitAdd}
          className={`rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 ${showNewTask ? "" : "hidden"}`}
        >
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className={`${labelClass} pl-1`}>New task</p>
            <button
              type="button"
              aria-label="Close new task"
              onClick={() => setShowNewTask(false)}
              className={closeButtonClass}
            >
              ✕
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="mono pl-1 text-lg text-[var(--accent)]">
              &gt;
            </span>
            <input
              maxLength={200}
              aria-label="New task"
              placeholder="Add a tech task…"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (titleError) setTitleError(null);
              }}
              className="min-w-0 flex-1 bg-transparent px-1 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none"
            />
            <button
              type="button"
              aria-expanded={showDetails}
              onClick={() => setShowDetails((v) => !v)}
              className="mono shrink-0 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--dim)]"
            >
              {showDetails ? "Less" : "Details"}
            </button>
            <button
              type="submit"
              disabled={addTask.isPending}
              className="shrink-0 rounded-[var(--radius)] px-4 py-2 text-base font-semibold disabled:opacity-60"
              style={{ background: "var(--accent)", color: "var(--on-accent)" }}
            >
              {addTask.isPending ? "Adding…" : "Add"}
            </button>
          </div>
          {titleError && (
            <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
              {titleError}
            </p>
          )}
          <div className="mt-3 border-t border-[var(--border)] pt-3">
            <label htmlFor="add-category" className={labelClass}>
              Category
            </label>
            <select
              id="add-category"
              aria-label="Category"
              value={category}
              onChange={(e) => {
                // An explicitly picked due day survives a category
                // change; without one, the new category's default applies.
                setCategory(e.target.value as Category);
              }}
              className={`${selectClass} mt-1 w-full sm:w-64`}
            >
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                  {categoryDueSuffix(c)}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-3">
            <DueDayField
              label="Due day"
              chipPrefix="Set due day to"
              clearLabel="Clear due day"
              value={effectiveDueDay}
              onChange={(value) => {
                setDueDay(value);
                setDueIsCustom(true);
              }}
              hint={
                category === ""
                  ? categories.length === 0
                    ? "No categories yet — add one above to give its tasks a default due day."
                    : "Pick a category to use its default due day, or choose a day for just this task."
                  : dueIsCustom
                    ? `Custom due day for this task. The ${selectedCategory.label} default is ${
                        selectedCategory.defaultDueWeekday !== null
                          ? weekdayFull(selectedCategory.defaultDueWeekday)
                          : "no due day"
                      }.`
                    : selectedCategory.defaultDueWeekday !== null
                      ? `Using the ${selectedCategory.label} default (${weekdayFull(selectedCategory.defaultDueWeekday)}). Pick a different day to override just this task.`
                      : `${selectedCategory.label} has no default due day. Pick a day for just this task, or set a default in Theme & categories.`
              }
            />
            {dueIsCustom && category !== "" && (
              <button
                type="button"
                onClick={() => {
                  setDueIsCustom(false);
                  setDueDay(null);
                }}
                className="mono mt-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)]"
              >
                Use category default
              </button>
            )}
            <div className="mt-3">
              <DueTimeField
                label="Due time"
                clearLabel="Clear due time"
                value={effectiveDueTime}
                onChange={(value) => {
                  setDueTime(value);
                  setDueTimeIsCustom(true);
                }}
                hint={
                  category === ""
                    ? categories.length === 0
                      ? "No categories yet — add one above to give its tasks a default due time."
                      : "Pick a category to use its default due time, or choose a time for just this task."
                    : dueTimeHint(selectedCategory, dueTimeIsCustom)
                }
              />
              {dueTimeIsCustom && category !== "" && (
                <button
                  type="button"
                  onClick={() => {
                    setDueTimeIsCustom(false);
                    setDueTime(null);
                  }}
                  className="mono mt-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)]"
                >
                  Use category default time
                </button>
              )}
            </div>
          </div>
          {showDetails && (
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[var(--border)] pt-3">
              <div>
                <label htmlFor="add-priority" className={labelClass}>
                  Priority
                </label>
                <select
                  id="add-priority"
                  aria-label="Priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  className={`${selectClass} mt-1 w-full`}
                >
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label htmlFor="add-notes" className={labelClass}>
                  Notes
                </label>
                <textarea
                  maxLength={2000}
                  id="add-notes"
                  aria-label="Notes"
                  rows={2}
                  placeholder="Model number, link, where you left off…"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={`${inputClass} mt-1`}
                />
              </div>
            </div>
          )}
        </form>

        {notice && (
          <p
            role="alert"
            className="mt-3 rounded-[var(--radius)] border px-3 py-2 text-sm"
            style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
          >
            {notice}
          </p>
        )}

        {tasksQuery.isPending ? (
          <p className="mono py-12 text-center text-sm text-[var(--dim)]">Loading queue…</p>
        ) : tasksQuery.isError ? (
          <div className="py-12 text-center">
            <p className="text-base">Couldn&apos;t load your tasks.</p>
            <button
              type="button"
              onClick={() => tasksQuery.refetch()}
              className="mono mt-3 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 text-sm"
            >
              Try again
            </button>
          </div>
        ) : tasks.length === 0 ? (
          <section className="py-10 text-center">
            <p className="text-lg font-medium">Nothing in the queue yet.</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">
              Add your first tech task above.
            </p>
          </section>
        ) : (
          <>
            {/* Filters */}
            <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
              {filterTabs.map((tab) => {
                const active = statusFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(tab.value)}
                    className="mono rounded-full border px-3 py-1.5 text-sm"
                    style={
                      active
                        ? {
                            background: "var(--accent)",
                            color: "var(--on-accent)",
                            borderColor: "var(--accent)",
                            fontWeight: 600,
                          }
                        : { borderColor: "var(--border)", color: "var(--dim)" }
                    }
                  >
                    {tab.label} {tab.count}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
              <input
                type="search"
                aria-label="Search tasks"
                placeholder="Search tasks…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={inputClass}
              />
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as Category | "all")}
                className={selectClass}
              >
                <option value="all">All categories</option>
                <option value="">No category</option>
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort tasks"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortMode)}
                className={selectClass}
              >
                <option value="manual">Sort: My order</option>
                <option value="smart">Sort: Smart</option>
                <option value="due">Sort: Due day & time</option>
                <option value="priority">Sort: Priority</option>
                <option value="newest">Sort: Newest</option>
                <option value="oldest">Sort: Oldest</option>
              </select>
            </div>

            <p className="mono mt-3 text-xs text-[var(--dim)]">
              Drag a task&apos;s grip handle to move it within its category
              {sort !== "manual" ? " — that switches the list to My order" : ""}.
              Focus a handle and use the arrow keys to move it too.
            </p>

            {/* Tasks stacked under their category, category name on top */}
            {visible.length === 0 ? (
              <p className="py-10 text-center text-sm text-[var(--dim)]">
                No tasks match this filter.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {groups.map((group) => {
                  const collapsed = collapsedCategories.has(group.option.value);
                  const categoryTasks = tasks.filter(
                    (t) => t.category === group.option.value,
                  );
                  const categoryDone = categoryTasks.filter(
                    (t) => t.status === "done",
                  ).length;
                  return (
                  <section
                    key={`category:${group.option.value}`}
                    aria-label={`${group.option.label} tasks`}
                    className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
                  >
                    <h2
                      className={`border-b bg-[var(--surface-2)] text-lg leading-snug font-semibold motion-safe:transition-colors motion-safe:duration-500 ${
                        collapsed
                          ? "border-transparent"
                          : "border-[var(--border)]"
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={!collapsed}
                        aria-label={`${collapsed ? "Expand" : "Collapse"} ${group.option.label} category, ${categoryDone} of ${categoryTasks.length} done`}
                        onClick={() =>
                          setCollapsedCategories((prev) => {
                            const next = new Set(prev);
                            if (next.has(group.option.value))
                              next.delete(group.option.value);
                            else next.add(group.option.value);
                            return next;
                          })
                        }
                        className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 16 16"
                          aria-hidden="true"
                          className={`shrink-0 text-[var(--dim)] motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-in-out ${
                            collapsed ? "-rotate-90" : ""
                          }`}
                        >
                          <path
                            d="M4 6 8 10 12 6"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <span
                          aria-hidden="true"
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            background: group.option.color,
                            boxShadow: "0 0 0 1px var(--border)",
                          }}
                        />
                        <span className="min-w-0 flex-1 break-words">
                          {group.option.label}
                        </span>
                        <span
                          aria-hidden="true"
                          className="mono shrink-0 text-sm font-normal text-[var(--dim)]"
                        >
                          {categoryDone}/{categoryTasks.length}
                        </span>
                      </button>
                    </h2>
                    {/* Animated collapse: the grid row eases between 1fr
                        and 0fr while the tasks fade. Collapsed content
                        stays mounted but inert and hidden from assistive
                        tech; motion-safe keeps it instant for people who
                        prefer reduced motion. */}
                    <div
                      aria-hidden={collapsed}
                      inert={collapsed}
                      className={`grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-500 motion-safe:ease-in-out ${
                        collapsed
                          ? "grid-rows-[0fr] opacity-0"
                          : "grid-rows-[1fr] opacity-100"
                      }`}
                    >
                    <ul className="min-h-0 divide-y divide-[var(--border)] overflow-hidden">
                      {group.tasks.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          now={now}
                          categories={categories}
                          expanded={expandedId === task.id}
                          onToggleExpand={() =>
                            setExpandedId((id) => (id === task.id ? null : task.id))
                          }
                          onSetStatus={(s) => setStatus.mutate({ id: task.id, status: s })}
                          dragging={draggingId === task.id}
                          dropTarget={overId === task.id && draggingId !== null && draggingId !== task.id}
                          onDragStart={(e) => startTaskDrag(e, task.id)}
                          onDragMove={moveTaskDrag}
                          onDragEnd={endTaskDrag}
                          onDragKeyDown={(e) => taskDragKeyDown(e, task.id)}
                          onError={onError}
                          onChanged={() => {
                            setNotice(null);
                            invalidate();
                          }}
                        />
                      ))}
                    </ul>
                    </div>
                  </section>
                  );
                })}
              </div>
            )}

          </>
        )}

        <CheckLogSection
          resets={logQuery.data?.resets ?? []}
          isPending={logQuery.isPending}
          isError={logQuery.isError}
          onRetry={() => logQuery.refetch()}
        />
      </main>
    </div>
  );
}

function CheckLogSection({
  resets,
  isPending,
  isError,
  onRetry,
}: {
  resets: LogReset[];
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  return (
    <section aria-label="Weekly check log" className="mt-8">
      <h2 className="mono text-xs tracking-widest text-[var(--dim)] uppercase">
        Weekly check log
      </h2>
      {isPending ? (
        <p className="mono mt-3 text-sm text-[var(--dim)]">Loading log…</p>
      ) : isError ? (
        <div className="mt-3 flex items-center gap-3 text-sm">
          <span>Couldn&apos;t load the log.</span>
          <button
            type="button"
            onClick={onRetry}
            className="mono rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm"
          >
            Try again
          </button>
        </div>
      ) : resets.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          No weekly resets logged yet. The first log lands Sunday at 5:00 PM,
          with everything checked that week.
        </p>
      ) : (
        <div className="mt-3 space-y-4">
          {resets.map((reset) => {
            const resetAt = new Date(reset.resetAt);
            return (
              <div
                key={reset.id}
                className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-base font-medium">
                    {resetAt.toLocaleDateString(undefined, {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                    })}{" "}
                    ·{" "}
                    {resetAt.toLocaleTimeString(undefined, {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </h3>
                  <p className="mono text-xs text-[var(--dim)]">
                    {reset.checkedCount} checked
                    {reset.overdueCount > 0 && (
                      <span style={{ color: "var(--warn)", fontWeight: 700 }}>
                        {" "}
                        · {reset.overdueCount} overdue
                      </span>
                    )}
                  </p>
                </div>
                {reset.entries.length === 0 ? (
                  <p className="mt-2 text-sm text-[var(--dim)]">
                    Nothing was checked this week.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-[var(--border)]">
                    {reset.entries.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 text-sm"
                      >
                        <span
                          aria-hidden="true"
                          className="mono"
                          style={{ color: "var(--accent)" }}
                        >
                          {entry.kind === "step" ? "↳" : "✓"}
                        </span>
                        <span className="min-w-0 break-words">
                          {entry.itemTitle}
                          {entry.kind === "step" && (
                            <span className="text-[var(--dim)]">
                              {" "}
                              — {entry.taskTitle}
                            </span>
                          )}
                        </span>
                        <span className="mono ml-auto shrink-0 text-xs text-[var(--dim)]">
                          {(entry.dueWeekday !== null || entry.dueTime !== null) && (
                            <>
                              Due{" "}
                              {[
                                entry.dueWeekday !== null
                                  ? weekdayShort(entry.dueWeekday)
                                  : null,
                                entry.dueTime !== null
                                  ? formatTime(entry.dueTime)
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" ")}{" "}
                              ·{" "}
                            </>
                          )}
                          {entry.dueWeekday !== null &&
                            (entry.overdue ? (
                              <span
                                style={{ color: "var(--danger)", fontWeight: 700 }}
                              >
                                Done overdue
                              </span>
                            ) : (
                              <span>On time</span>
                            ))}
                          {entry.checkedAt && (
                            <>
                              {entry.dueWeekday !== null || entry.dueTime !== null
                                ? " · "
                                : ""}
                              Checked{" "}
                              {new Date(entry.checkedAt).toLocaleDateString(
                                undefined,
                                { weekday: "short" },
                              )}{" "}
                              {new Date(entry.checkedAt).toLocaleTimeString(
                                undefined,
                                { hour: "numeric", minute: "2-digit" },
                              )}
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function TaskRow({
  task,
  now,
  categories,
  expanded,
  onToggleExpand,
  onSetStatus,
  onError,
  onChanged,
  dragging,
  dropTarget,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragKeyDown,
}: {
  task: Task;
  now: Date;
  categories: CategoryOption[];
  expanded: boolean;
  onToggleExpand: () => void;
  onSetStatus: (s: Status) => void;
  onError: (e: unknown) => void;
  onChanged: () => void;
  dragging: boolean;
  dropTarget: boolean;
  onDragStart: (e: PointerEvent<HTMLButtonElement>) => void;
  onDragMove: (e: PointerEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onDragKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const due = dueInfo(task, now);
  const subDone = task.subtasks.filter((s) => s.done).length;
  const isDone = task.status === "done";

  return (
    <li
      data-task-id={task.id}
      className="px-3 py-3"
      style={{
        opacity: dragging ? 0.45 : 1,
        boxShadow: dropTarget ? "inset 0 0 0 2px var(--accent)" : undefined,
        background: dropTarget ? "var(--surface-2)" : undefined,
      }}
    >
      <div className="flex items-start gap-2">
        <DragHandle
          label={`Drag to move “${task.title}”`}
          dragging={dragging}
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onKeyDown={onDragKeyDown}
        />
        <button
          type="button"
          aria-label={isDone ? `Reopen “${task.title}”` : `Mark “${task.title}” done`}
          aria-pressed={isDone}
          onClick={() => onSetStatus(isDone ? "todo" : "done")}
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius)] border text-lg"
          style={
            isDone
              ? { background: "var(--accent)", borderColor: "var(--accent)", color: "var(--on-accent)" }
              : { borderColor: "var(--border)", color: "transparent" }
          }
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M2.5 8.5 6 12 13.5 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} “${task.title}”`}
            className="block w-full text-left"
          >
            <span
              className={`text-base font-medium break-words ${isDone ? "text-[var(--dim)] line-through" : ""}`}
            >
              {task.title}
            </span>
          </button>
          <div className="mono mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dim)]">
            <span className="inline-flex items-center gap-1.5">
              <StatusDot status={task.status} />
              {STATUSES.find((s) => s.value === task.status)?.label}
            </span>
            {task.priority !== "normal" && (
              <span
                style={{
                  color: task.priority === "high" ? "var(--warn)" : "var(--dim)",
                  fontWeight: task.priority === "high" ? 700 : 400,
                }}
              >
                {task.priority === "high" ? "▲ High" : "▽ Low"}
              </span>
            )}
            {due && (
              <span
                style={{
                  color: due.overdue
                    ? "var(--danger)"
                    : due.soon
                      ? "var(--warn)"
                      : "var(--dim)",
                  fontWeight: due.overdue || due.soon ? 700 : 400,
                }}
              >
                {due.label}
              </span>
            )}
            {due &&
              task.category !== "" &&
              ((task.dueWeekday !== null && !task.dueIsCustom) ||
                (task.dueTime !== null && !task.dueTimeIsCustom)) && (
                <span>category default</span>
              )}
            {task.subtasks.length > 0 && (
              <span>
                ☑ {subDone}/{task.subtasks.length}
              </span>
            )}
          </div>
        </div>
      </div>
      {expanded && (
        <TaskDetail
          key={task.id}
          task={task}
          categories={categories}
          onError={onError}
          onChanged={onChanged}
        />
      )}
    </li>
  );
}

function TaskDetail({
  task,
  categories,
  onError,
  onChanged,
}: {
  task: Task;
  categories: CategoryOption[];
  onError: (e: unknown) => void;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState("");
  const [stepError, setStepError] = useState<string | null>(null);
  const [draggingStepId, setDraggingStepId] = useState<number | null>(null);
  const [overStepId, setOverStepId] = useState<number | null>(null);
  const stepDragRef = useRef<{ id: number; overId: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);

  const [editTitle, setEditTitle] = useState(task.title);
  const [editNotes, setEditNotes] = useState(task.notes);
  const [editCategory, setEditCategory] = useState<Category>(task.category);
  const [editPriority, setEditPriority] = useState<Priority>(task.priority);
  const [editDue, setEditDue] = useState<number | null>(
    task.dueIsCustom ? task.dueWeekday : null,
  );
  const [editDueIsCustom, setEditDueIsCustom] = useState(task.dueIsCustom);
  const [editDueTime, setEditDueTime] = useState<string | null>(
    task.dueTimeIsCustom ? task.dueTime : null,
  );
  const [editDueTimeIsCustom, setEditDueTimeIsCustom] = useState(
    task.dueTimeIsCustom,
  );
  const [editError, setEditError] = useState<string | null>(null);
  const taskCategory = categoryOption(task.category, categories);
  const editCategoryOption = categoryOption(editCategory, categories);
  const editEffectiveDue = editDueIsCustom
    ? editDue
    : editCategoryOption.defaultDueWeekday;
  const editEffectiveDueTime = editDueTimeIsCustom
    ? editDueTime
    : editCategoryOption.defaultDueTime;

  const addSubtask = useMutation({
    mutationFn: () => api.addSubtask({ taskId: task.id, title: step.trim() }),
    onSuccess: () => {
      setStep("");
      onChanged();
    },
    onError,
  });
  const setSubtaskDone = useMutation({
    mutationFn: (args: { id: number; done: boolean }) => api.setSubtaskDone(args),
    onSuccess: onChanged,
    onError,
  });
  const reorderSubtasks = useMutation({
    mutationFn: (ids: number[]) => api.reorderSubtasks({ taskId: task.id, ids }),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const prev = queryClient.getQueryData<ApiResponse<typeof api, "listTasks">>([
        "tasks",
      ]);
      if (prev) {
        queryClient.setQueryData(["tasks"], {
          tasks: prev.tasks.map((t) => {
            if (t.id !== task.id) return t;
            const byId = new Map(t.subtasks.map((s) => [s.id, s]));
            const ordered = ids
              .map((id) => byId.get(id))
              .filter((s): s is Task["subtasks"][number] => s !== undefined);
            const rest = t.subtasks.filter((s) => !ids.includes(s.id));
            return { ...t, subtasks: [...ordered, ...rest] };
          }),
        });
      }
      return { prev };
    },
    onError: (e, _ids, context) => {
      if (context?.prev) queryClient.setQueryData(["tasks"], context.prev);
      onError(e);
    },
    onSuccess: onChanged,
  });
  const deleteSubtask = useMutation({
    mutationFn: (id: number) => api.deleteSubtask({ id }),
    onSuccess: onChanged,
    onError,
  });
  const updateTask = useMutation({
    mutationFn: () =>
      api.updateTask({
        id: task.id,
        title: editTitle.trim(),
        notes: editNotes.trim(),
        category: editCategory,
        priority: editPriority,
        status: task.status,
        dueWeekday: editDueIsCustom ? editDue : null,
        dueIsCustom: editDueIsCustom,
        dueTime: editDueTimeIsCustom ? editDueTime : null,
        dueTimeIsCustom: editDueTimeIsCustom,
      }),
    onSuccess: () => {
      setEditing(false);
      onChanged();
    },
    onError,
  });
  const setDueDay = useMutation({
    mutationFn: (args: { dueWeekday: number | null; dueIsCustom: boolean }) =>
      api.setDueDay({ id: task.id, ...args }),
    onMutate: async (args) => {
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const prev = queryClient.getQueryData<ApiResponse<typeof api, "listTasks">>([
        "tasks",
      ]);
      if (prev) {
        queryClient.setQueryData(["tasks"], {
          tasks: prev.tasks.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  dueWeekday: args.dueIsCustom
                    ? args.dueWeekday
                    : taskCategory.defaultDueWeekday,
                  dueIsCustom: args.dueIsCustom,
                }
              : t,
          ),
        });
      }
      return { prev };
    },
    onError: (e, _args, context) => {
      if (context?.prev) queryClient.setQueryData(["tasks"], context.prev);
      onError(e);
    },
    onSuccess: onChanged,
  });
  const setDueTime = useMutation({
    mutationFn: (args: { dueTime: string | null; dueTimeIsCustom: boolean }) =>
      api.setDueTime({ id: task.id, ...args }),
    onMutate: async (args) => {
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const prev = queryClient.getQueryData<ApiResponse<typeof api, "listTasks">>([
        "tasks",
      ]);
      if (prev) {
        queryClient.setQueryData(["tasks"], {
          tasks: prev.tasks.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  dueTime: args.dueTimeIsCustom
                    ? args.dueTime
                    : taskCategory.defaultDueTime,
                  dueTimeIsCustom: args.dueTimeIsCustom,
                }
              : t,
          ),
        });
      }
      return { prev };
    },
    onError: (e, _args, context) => {
      if (context?.prev) queryClient.setQueryData(["tasks"], context.prev);
      onError(e);
    },
    onSuccess: onChanged,
  });
  const deleteTask = useMutation({
    mutationFn: () => api.deleteTask({ id: task.id }),
    onSuccess: onChanged,
    onError,
  });

  function commitStepReorder(fromId: number, toId: number) {
    if (fromId === toId) return;
    const ids = task.subtasks.map((s) => s.id);
    const next = moveId(ids, fromId, toId);
    if (next !== ids) reorderSubtasks.mutate(next);
  }

  function startStepDrag(e: PointerEvent<HTMLButtonElement>, id: number) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    stepDragRef.current = { id, overId: id };
    setDraggingStepId(id);
    setOverStepId(id);
  }

  function moveStepDrag(e: PointerEvent<HTMLButtonElement>) {
    const drag = stepDragRef.current;
    if (!drag) return;
    autoScroll(e);
    const target = rowIdAtPoint(e.clientX, e.clientY, "subtask-id");
    if (target !== null && target !== drag.overId) {
      drag.overId = target;
      setOverStepId(target);
    }
  }

  function endStepDrag() {
    const drag = stepDragRef.current;
    stepDragRef.current = null;
    setDraggingStepId(null);
    setOverStepId(null);
    if (drag) commitStepReorder(drag.id, drag.overId);
  }

  function stepDragKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: number) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const index = task.subtasks.findIndex((s) => s.id === id);
    const neighbor = task.subtasks[index + (e.key === "ArrowUp" ? -1 : 1)];
    if (neighbor) commitStepReorder(id, neighbor.id);
  }

  function submitStep(e: FormEvent) {
    e.preventDefault();
    if (!step.trim()) {
      setStepError("Write the checklist step first.");
      return;
    }
    setStepError(null);
    addSubtask.mutate();
  }

  function submitEdit(e: FormEvent) {
    e.preventDefault();
    if (!editTitle.trim()) {
      setEditError("Give the task a title.");
      return;
    }
    setEditError(null);
    updateTask.mutate();
  }

  return (
    <div className="mt-3 ml-2 border-t border-[var(--border)] pt-3 sm:ml-20">
      {task.notes && !editing && (
        <p className="mb-3 text-sm whitespace-pre-wrap text-[var(--dim)]">{task.notes}</p>
      )}

      {/* Checklist */}
      {task.subtasks.length > 0 && (
        <ul className="mb-2 space-y-1">
          {task.subtasks.map((s) => (
            <li
              key={s.id}
              data-subtask-id={s.id}
              className="flex items-center gap-1 rounded-[var(--radius)]"
              style={{
                opacity: draggingStepId === s.id ? 0.45 : 1,
                boxShadow:
                  overStepId === s.id &&
                  draggingStepId !== null &&
                  draggingStepId !== s.id
                    ? "inset 0 0 0 2px var(--accent)"
                    : undefined,
                background:
                  overStepId === s.id &&
                  draggingStepId !== null &&
                  draggingStepId !== s.id
                    ? "var(--surface-2)"
                    : undefined,
              }}
            >
              <DragHandle
                label={`Drag to move step “${s.title}”`}
                dragging={draggingStepId === s.id}
                onPointerDown={(e) => startStepDrag(e, s.id)}
                onPointerMove={moveStepDrag}
                onPointerUp={endStepDrag}
                onKeyDown={(e) => stepDragKeyDown(e, s.id)}
              />
              <label className="flex min-h-9 flex-1 cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={s.done}
                  onChange={(e) =>
                    setSubtaskDone.mutate({ id: s.id, done: e.target.checked })
                  }
                  aria-label={`Checklist step “${s.title}”`}
                  className="h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
                <span className={s.done ? "text-[var(--dim)] line-through" : ""}>
                  {s.title}
                </span>
              </label>
              <button
                type="button"
                aria-label={`Remove step “${s.title}”`}
                onClick={() => deleteSubtask.mutate(s.id)}
                className="mono shrink-0 rounded-[var(--radius)] px-2 py-1 text-sm text-[var(--dim)]"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submitStep} className="flex items-center gap-2">
        <input
          maxLength={200}
          aria-label={`Add a checklist step to “${task.title}”`}
          placeholder="Add a checklist step…"
          value={step}
          onChange={(e) => {
            setStep(e.target.value);
            if (stepError) setStepError(null);
          }}
          className={`${inputClass} min-w-0 flex-1 py-1.5 text-sm`}
        />
        <button
          type="submit"
          disabled={addSubtask.isPending}
          className="mono shrink-0 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-60"
        >
          {addSubtask.isPending ? "Adding…" : "Add step"}
        </button>
      </form>
      {stepError && (
        <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          {stepError}
        </p>
      )}

      {/* Edit / delete */}
      {editing ? (
        <form onSubmit={submitEdit} className="mt-4 space-y-3">
          <div>
            <label htmlFor={`edit-title-${task.id}`} className={labelClass}>
              Title
            </label>
            <input
              maxLength={200}
              id={`edit-title-${task.id}`}
              aria-label={`Title for “${task.title}”`}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className={`${inputClass} mt-1`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`edit-category-${task.id}`} className={labelClass}>
                Category
              </label>
              <select
                id={`edit-category-${task.id}`}
                aria-label={`Category for “${task.title}”`}
                value={editCategory}
                onChange={(e) => {
                  // An explicitly picked due day survives a category
                  // change; without one, the new category's default applies.
                  setEditCategory(e.target.value as Category);
                }}
                className={`${selectClass} mt-1 w-full`}
              >
                <option value="">No category</option>
                {editCategory !== "" &&
                  !categories.some((c) => c.value === editCategory) && (
                    <option value={editCategory}>{editCategory}</option>
                  )}
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                    {categoryDueSuffix(c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`edit-priority-${task.id}`} className={labelClass}>
                Priority
              </label>
              <select
                id={`edit-priority-${task.id}`}
                aria-label={`Priority for “${task.title}”`}
                value={editPriority}
                onChange={(e) => setEditPriority(e.target.value as Priority)}
                className={`${selectClass} mt-1 w-full`}
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <DueDayField
              label={`Due day for “${task.title}”`}
              chipPrefix={`Set due day for “${task.title}” to`}
              clearLabel={`Clear due day for “${task.title}”`}
              value={editEffectiveDue}
              onChange={(value) => {
                setEditDue(value);
                setEditDueIsCustom(true);
              }}
              hint={dueHint(editCategoryOption, editDueIsCustom)}
            />
            {editDueIsCustom && editCategory !== "" && (
              <button
                type="button"
                onClick={() => {
                  setEditDueIsCustom(false);
                  setEditDue(null);
                }}
                className="mono mt-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)]"
              >
                Use category default
              </button>
            )}
            <div className="mt-3">
              <DueTimeField
                label={`Due time for “${task.title}”`}
                clearLabel={`Clear due time for “${task.title}”`}
                value={editEffectiveDueTime}
                onChange={(value) => {
                  setEditDueTime(value);
                  setEditDueTimeIsCustom(true);
                }}
                hint={dueTimeHint(editCategoryOption, editDueTimeIsCustom)}
              />
              {editDueTimeIsCustom && editCategory !== "" && (
                <button
                  type="button"
                  onClick={() => {
                    setEditDueTimeIsCustom(false);
                    setEditDueTime(null);
                  }}
                  className="mono mt-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)]"
                >
                  Use category default time
                </button>
              )}
            </div>
          </div>
          <div>
            <label htmlFor={`edit-notes-${task.id}`} className={labelClass}>
              Notes
            </label>
            <textarea
              maxLength={2000}
              id={`edit-notes-${task.id}`}
              aria-label={`Notes for “${task.title}”`}
              rows={3}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className={`${inputClass} mt-1`}
            />
          </div>
          {editError && (
            <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>
              {editError}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={updateTask.isPending}
              className="rounded-[var(--radius)] px-4 py-2 font-semibold disabled:opacity-60"
              style={{ background: "var(--accent)", color: "var(--on-accent)" }}
            >
              {updateTask.isPending ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-[var(--radius)] border border-[var(--border)] px-4 py-2"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="mt-4">
            <DueDayField
              label={`Due day for “${task.title}”`}
              chipPrefix={`Set due day for “${task.title}” to`}
              clearLabel={`Clear due day for “${task.title}”`}
              value={task.dueWeekday}
              disabled={setDueDay.isPending}
              onChange={(value) =>
                setDueDay.mutate({ dueWeekday: value, dueIsCustom: true })
              }
              hint={dueHint(taskCategory, task.dueIsCustom)}
            />
            {task.dueIsCustom && task.category !== "" && (
              <button
                type="button"
                disabled={setDueDay.isPending}
                onClick={() =>
                  setDueDay.mutate({ dueWeekday: null, dueIsCustom: false })
                }
                className="mono mt-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)] disabled:opacity-60"
              >
                Use category default
              </button>
            )}
            <div className="mt-3">
              <DueTimeField
                label={`Due time for “${task.title}”`}
                clearLabel={`Clear due time for “${task.title}”`}
                value={task.dueTime}
                disabled={setDueTime.isPending}
                onChange={(value) =>
                  setDueTime.mutate({ dueTime: value, dueTimeIsCustom: true })
                }
                hint={dueTimeHint(taskCategory, task.dueTimeIsCustom)}
              />
              {task.dueTimeIsCustom && task.category !== "" && (
                <button
                  type="button"
                  disabled={setDueTime.isPending}
                  onClick={() =>
                    setDueTime.mutate({ dueTime: null, dueTimeIsCustom: false })
                  }
                  className="mono mt-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)] disabled:opacity-60"
                >
                  Use category default time
                </button>
              )}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditTitle(task.title);
              setEditNotes(task.notes);
              setEditCategory(task.category);
              setEditPriority(task.priority);
              setEditDue(task.dueIsCustom ? task.dueWeekday : null);
              setEditDueIsCustom(task.dueIsCustom);
              setEditDueTime(task.dueTimeIsCustom ? task.dueTime : null);
              setEditDueTimeIsCustom(task.dueTimeIsCustom);
              setEditing(true);
            }}
            className="mono rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm"
          >
            Edit task
          </button>
          {confirmDelete ? (
            <>
              <span className="text-sm text-[var(--dim)]">Delete this task?</span>
              <button
                type="button"
                disabled={deleteTask.isPending}
                onClick={() => deleteTask.mutate()}
                className="rounded-[var(--radius)] border px-3 py-1.5 text-sm font-medium disabled:opacity-60"
                style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
              >
                {deleteTask.isPending ? "Deleting…" : "Yes, delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm"
              >
                Keep
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="mono rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm"
              style={{ color: "var(--danger)" }}
            >
              Delete
            </button>
          )}
          </div>
        </>
      )}
    </div>
  );
}

function CustomizePanel({
  customCategories,
  pickerTheme,
  hasCustomTheme,
  onApplyTheme,
  onChanged,
  onError,
}: {
  customCategories: CustomCategory[];
  pickerTheme: ThemeColors;
  hasCustomTheme: boolean;
  onApplyTheme: (theme: ThemeColors | null) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const themeFields: { key: keyof ThemeColors; label: string }[] = [
    { key: "accent", label: "Accent" },
    { key: "background", label: "Background" },
    { key: "surface", label: "Cards" },
    { key: "text", label: "Text" },
  ];
  const lowContrast = contrastRatio(pickerTheme.text, pickerTheme.background) < 4.5;

  return (
    <section
      aria-label="Customize theme and categories"
      className="mb-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <h2 className="text-base font-semibold">Theme colors</h2>
      <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-8">
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            aria-label={`Use ${preset.name} theme`}
            onClick={() => onApplyTheme(preset.theme)}
            className="flex flex-col items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] px-1 py-2"
          >
            <span
              aria-hidden="true"
              className="h-8 w-8 rounded-full border border-[var(--border)]"
              style={{
                background: `linear-gradient(135deg, ${preset.theme.background} 50%, ${preset.theme.accent} 50%)`,
              }}
            />
            <span className="text-center text-xs leading-tight text-[var(--dim)]">
              {preset.name}
            </span>
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {themeFields.map((field) => (
          <div key={field.key}>
            <label htmlFor={`theme-${field.key}`} className={labelClass}>
              {field.label}
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id={`theme-${field.key}`}
                type="color"
                aria-label={`${field.label} color`}
                value={pickerTheme[field.key]}
                onChange={(e) =>
                  onApplyTheme({ ...pickerTheme, [field.key]: e.target.value })
                }
                className="h-10 w-12 shrink-0 cursor-pointer rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-1"
              />
              <span className="mono text-xs text-[var(--dim)] uppercase">
                {pickerTheme[field.key]}
              </span>
            </div>
          </div>
        ))}
      </div>
      {lowContrast && (
        <p role="alert" className="mt-3 text-sm" style={{ color: "var(--warn)" }}>
          This text color may be hard to read on this background.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!hasCustomTheme}
          onClick={() => onApplyTheme(null)}
          className="mono rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)] disabled:opacity-50"
        >
          Reset to system theme
        </button>
        <span className="text-xs text-[var(--dim)]">Colors save automatically.</span>
      </div>

      <h2 className="mt-6 text-base font-semibold">Categories</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Each category can have a default due day and due time. Tasks in it
        use those unless you set a different day or time on the task itself.
      </p>
      {customCategories.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          No categories yet — add one with the form above the add-task form.
        </p>
      ) : (
        <ul className="mt-3 space-y-4">
          {customCategories.map((c) => (
            <CategoryRow key={c.id} category={c} onChanged={onChanged} onError={onError} />
          ))}
        </ul>
      )}
    </section>
  );
}

function CategoryRow({
  category,
  onChanged,
  onError,
}: {
  category: CustomCategory;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmApplyAll, setConfirmApplyAll] = useState(false);
  const [rowMessage, setRowMessage] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const dirty = name.trim() !== category.name || color !== category.color;

  const updateCategory = useMutation({
    mutationFn: () =>
      api.updateCategory({ id: category.id, name: name.trim(), color }),
    onSuccess: () => {
      setRowError(null);
      onChanged();
    },
    onError: (e: unknown) =>
      setRowError(e instanceof Error ? e.message : "Could not save that category."),
  });
  const deleteCategory = useMutation({
    mutationFn: () => api.deleteCategory({ id: category.id }),
    onSuccess: onChanged,
    onError,
  });
  const setDefaultDueDay = useMutation({
    mutationFn: (defaultDueWeekday: number | null) =>
      api.setCategoryDefaultDueDay({ id: category.id, defaultDueWeekday }),
    onSuccess: (_result, defaultDueWeekday) => {
      setRowError(null);
      setRowMessage(
        defaultDueWeekday === null
          ? `“${category.name}” no longer has a default due day.`
          : `Default due day saved: tasks in “${category.name}” are due ${weekdayFull(defaultDueWeekday)} unless they have their own due day.`,
      );
      onChanged();
    },
    onError: (e: unknown) =>
      setRowError(
        e instanceof Error ? e.message : "Could not save that default due day.",
      ),
  });
  const setDefaultDueTime = useMutation({
    mutationFn: (defaultDueTime: string | null) =>
      api.setCategoryDefaultDueTime({ id: category.id, defaultDueTime }),
    onSuccess: (_result, defaultDueTime) => {
      setRowError(null);
      setRowMessage(
        defaultDueTime === null
          ? `“${category.name}” no longer has a default due time.`
          : `Default due time saved: tasks in “${category.name}” are due at ${formatTime(defaultDueTime)} on their due day unless they have their own due time.`,
      );
      onChanged();
    },
    onError: (e: unknown) =>
      setRowError(
        e instanceof Error ? e.message : "Could not save that default due time.",
      ),
  });
  const applyDefaultToTasks = useMutation({
    mutationFn: () => api.applyCategoryDefaultToTasks({ id: category.id }),
    onSuccess: (result) => {
      setConfirmApplyAll(false);
      setRowError(null);
      setRowMessage(
        result.updatedTasks === 0
          ? `No tasks in “${category.name}” yet.`
          : `All ${result.updatedTasks} task${result.updatedTasks === 1 ? "" : "s"} in “${category.name}” now use the category default due day and time.`,
      );
      onChanged();
    },
    onError: (e: unknown) =>
      setRowError(
        e instanceof Error ? e.message : "Could not apply that default due day.",
      ),
  });

  return (
    <li>
      <div className="flex items-center gap-2">
        <input
          maxLength={40}
          aria-label={`Rename category “${category.name}”`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={`${inputClass} min-w-0 flex-1 py-1.5 text-sm`}
        />
        <button
          type="button"
          disabled={!dirty || updateCategory.isPending}
          onClick={() => {
            if (!name.trim()) {
              setRowError("Name the category first.");
              return;
            }
            setRowError(null);
            updateCategory.mutate();
          }}
          className="mono shrink-0 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-50"
        >
          {updateCategory.isPending ? "Saving…" : "Save"}
        </button>
        {confirmDelete ? (
          <>
            <button
              type="button"
              disabled={deleteCategory.isPending}
              onClick={() => deleteCategory.mutate()}
              className="shrink-0 rounded-[var(--radius)] border px-3 py-1.5 text-sm font-medium disabled:opacity-60"
              style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
            >
              {deleteCategory.isPending ? "Deleting…" : "Yes, delete"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="shrink-0 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              Keep
            </button>
          </>
        ) : (
          <button
            type="button"
            aria-label={`Delete category “${category.name}”`}
            onClick={() => setConfirmDelete(true)}
            className="mono shrink-0 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm"
            style={{ color: "var(--danger)" }}
          >
            Delete
          </button>
        )}
      </div>
      <div className="mt-2">
        <CategoryColorPicker
          label={`Color for category “${category.name}”`}
          chipPrefix={`Set color for category “${category.name}” to`}
          value={color}
          onChange={setColor}
        />
      </div>
      <div className="mt-2">
        <DueDayField
          label={`Default due day for category “${category.name}”`}
          chipPrefix={`Set default due day for category “${category.name}” to`}
          clearLabel={`Clear default due day for category “${category.name}”`}
          heading={`Default due day for “${category.name}” tasks`}
          value={
            setDefaultDueDay.isPending
              ? (setDefaultDueDay.variables ?? null)
              : category.defaultDueWeekday
          }
          disabled={setDefaultDueDay.isPending}
          onChange={(value) => setDefaultDueDay.mutate(value)}
          hint="Tasks in this category use this day unless they have their own due day set."
        />
        <div className="mt-3">
          <DueTimeField
            label={`Default due time for category “${category.name}”`}
            clearLabel={`Clear default due time for category “${category.name}”`}
            heading={`Default due time for “${category.name}” tasks`}
            value={
              setDefaultDueTime.isPending
                ? (setDefaultDueTime.variables ?? null)
                : category.defaultDueTime
            }
            disabled={setDefaultDueTime.isPending}
            onChange={(value) => setDefaultDueTime.mutate(value)}
            hint="Tasks in this category use this time on their due day unless they have their own due time set."
          />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {confirmApplyAll ? (
          <>
            <span className="text-sm text-[var(--dim)]">
              Reset every task in “{category.name}” to the category default,
              clearing any custom due days and times?
            </span>
            <button
              type="button"
              disabled={applyDefaultToTasks.isPending}
              onClick={() => applyDefaultToTasks.mutate()}
              className="rounded-[var(--radius)] border px-3 py-1.5 text-sm font-medium disabled:opacity-60"
              style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
            >
              {applyDefaultToTasks.isPending ? "Applying…" : "Yes, apply to all"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmApplyAll(false)}
              className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              Keep
            </button>
          </>
        ) : (
          <button
            type="button"
            aria-label={`Apply category default due day and time to all tasks in “${category.name}”`}
            onClick={() => setConfirmApplyAll(true)}
            className="mono rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)]"
          >
            Apply default to all tasks
          </button>
        )}
      </div>
      {rowMessage && (
        <p role="status" className="mt-1 text-sm" style={{ color: "var(--accent)" }}>
          {rowMessage}
        </p>
      )}
      {confirmDelete && (
        <p className="mt-1 text-xs text-[var(--dim)]">
          Tasks in “{category.name}” will be left with no category.
        </p>
      )}
      {rowError && (
        <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          {rowError}
        </p>
      )}
    </li>
  );
}

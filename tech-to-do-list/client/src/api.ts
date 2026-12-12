// Standalone data layer — no server, no Muse runtime.
//
// This is a faithful port of the Muse space's server actions
// (server/src/actions.ts + the Drizzle schema) to the browser: every
// action keeps the same name, arguments, return shape, validation
// messages, and behavior, but reads/writes one JSON document in this
// browser's localStorage on your own computer instead of a database.
//
// Differences from the Muse version, by necessity:
// - Data lives in the browser profile you open the app in (key below),
//   tied to the http://127.0.0.1:5177/ address. It starts empty — tasks
//   from the Muse space do not transfer — and clearing that browser's
//   site data erases it. There is no sync between browsers or devices.
// - The Sunday 5:00 PM check reset is applied when the app lists tasks:
//   on open, and (via the page's existing 30-second tick) within half a
//   minute of the boundary while the page stays open. If the app is
//   closed over a Sunday 5 PM, the reset runs — and is logged, dated
//   that Sunday 5 PM — the next time you open it. Same as the Muse
//   version, which also only applied the reset when tasks were listed.
// - Times follow this computer's local timezone (the browser reports it
//   on every list, exactly as it did to the server).

export type Priority = "low" | "normal" | "high";
export type Status = "todo" | "doing" | "blocked" | "done";
export type ThemeColors = {
  accent: string;
  background: string;
  surface: string;
  text: string;
};

type StoredSubtask = {
  id: number;
  title: string;
  done: boolean;
  position: number;
  createdAt: string;
  checkedAt: string | null;
};

type StoredTask = {
  id: number;
  title: string;
  notes: string;
  // Slug of a user-created category, or "" for no category.
  category: string;
  priority: Priority;
  status: Status;
  // The task's own due-day override (0=Sunday…6=Saturday); only used
  // when dueIsCustom, otherwise the category default is inherited.
  dueWeekday: number | null;
  dueIsCustom: boolean;
  // The task's own due-time override ("HH:MM"); only used when
  // dueTimeIsCustom, otherwise the category default is inherited.
  dueTime: string | null;
  dueTimeIsCustom: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  subtasks: StoredSubtask[];
};

type StoredCategory = {
  id: number;
  name: string;
  slug: string;
  color: string;
  defaultDueWeekday: number | null;
  defaultDueTime: string | null;
  position: number;
  createdAt: string;
};

type StoredCheckEntry = {
  id: number;
  kind: "task" | "step";
  taskTitle: string;
  itemTitle: string;
  dueWeekday: number | null;
  dueTime: string | null;
  overdue: boolean;
  checkedAt: string | null;
};

type StoredReset = {
  id: number;
  resetAt: string;
  checkedCount: number;
  overdueCount: number;
  entries: StoredCheckEntry[];
};

type Store = {
  tasks: StoredTask[];
  categories: StoredCategory[];
  resets: StoredReset[];
  settings: {
    theme: ThemeColors | null;
    timezone: string | null;
    lastWeeklyResetAt: string | null;
  };
  nextIds: { task: number; subtask: number; category: number; reset: number; entry: number };
};

const KEY = "tech-to-do-list-standalone-v1";
const RESET_HOUR = 17; // Sunday 5:00 PM local time

function emptyStore(): Store {
  return {
    tasks: [],
    categories: [],
    resets: [],
    settings: { theme: null, timezone: null, lastWeeklyResetAt: null },
    nextIds: { task: 1, subtask: 1, category: 1, reset: 1, entry: 1 },
  };
}

function load(): Store {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<Store>;
    const base = emptyStore();
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      resets: Array.isArray(parsed.resets) ? parsed.resets : [],
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      nextIds: { ...base.nextIds, ...(parsed.nextIds ?? {}) },
    };
  } catch {
    return emptyStore();
  }
}

function save(store: Store) {
  window.localStorage.setItem(KEY, JSON.stringify(store));
}

// ---- validation (same rules and messages as the server's zod schemas) ----

const HEX = /^#[0-9a-fA-F]{6}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function cleanTitle(value: string, message: string, max: number): string {
  const title = (value ?? "").trim();
  if (title.length < 1) throw new Error(message);
  if (title.length > max) throw new Error(`Keep it under ${max} characters.`);
  return title;
}

function cleanNotes(value: string): string {
  const notes = (value ?? "").trim();
  if (notes.length > 2000) throw new Error("Keep notes under 2000 characters.");
  return notes;
}

function cleanCategorySlug(value: string): string {
  const slug = (value ?? "").trim();
  if (slug.length > 80) throw new Error("That category name is too long.");
  return slug;
}

function cleanPriority(value: Priority): Priority {
  if (value !== "low" && value !== "normal" && value !== "high")
    throw new Error("Pick a priority: low, normal, or high.");
  return value;
}

function cleanStatus(value: Status): Status {
  if (!["todo", "doing", "blocked", "done"].includes(value))
    throw new Error("Pick a status: todo, doing, blocked, or done.");
  return value;
}

function cleanDueWeekday(value: number | null): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < 0 || value > 6)
    throw new Error("Pick a due day from Sunday to Saturday.");
  return value;
}

function cleanDueTime(value: string | null): string | null {
  if (value === null || value === undefined) return null;
  if (!TIME.test(value)) throw new Error("Pick a time like 15:00.");
  return value;
}

function cleanHex(value: string): string {
  if (!HEX.test(value ?? "")) throw new Error("Pick a color like #38bdf8.");
  return value;
}

function assertCategoryExists(store: Store, slug: string) {
  if (slug === "") return;
  if (!store.categories.some((c) => c.slug === slug))
    throw new Error("That category no longer exists. Pick another one.");
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "category";
}

// ---- due day/time inheritance ----

type CategoryDefault = { weekday: number | null; time: string | null };

function categoryDefaults(store: Store): Map<string, CategoryDefault> {
  return new Map(
    store.categories.map((c) => [
      c.slug,
      { weekday: c.defaultDueWeekday, time: c.defaultDueTime },
    ]),
  );
}

function effectiveDueWeekday(
  task: StoredTask,
  defaults: Map<string, CategoryDefault>,
): number | null {
  return task.dueIsCustom
    ? task.dueWeekday
    : (defaults.get(task.category)?.weekday ?? null);
}

function effectiveDueTime(
  task: StoredTask,
  defaults: Map<string, CategoryDefault>,
): string | null {
  return task.dueTimeIsCustom
    ? task.dueTime
    : (defaults.get(task.category)?.time ?? null);
}

/**
 * Resolves a due day or due time write. An explicit custom flag wins;
 * without one, a value that differs from the category default is a
 * custom override and anything else inherits the category default.
 */
function resolveDueWrite<T extends number | string>(
  value: T | null,
  isCustom: boolean | undefined,
  categoryDefault: T | null,
): { value: T | null; isCustom: boolean } {
  const custom = isCustom ?? (value !== null && value !== categoryDefault);
  return { value: custom ? value : null, isCustom: custom };
}

// ---- weekly reset (Sunday 5 PM local) ----

/** Most recent Sunday 5:00 PM local time at or before `now`. */
function mostRecentResetBoundary(now: Date): Date {
  const sunday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - now.getDay(),
    RESET_HOUR,
    0,
    0,
    0,
  );
  if (sunday.getTime() > now.getTime()) sunday.setDate(sunday.getDate() - 7);
  return sunday;
}

/**
 * When a due weekday falls due in the week starting at `cycleBoundary`
 * (Sunday 5 PM): at its due time when one is set, otherwise
 * Monday–Saturday at end of day and Sunday at the 5 PM reset.
 */
function dueInstant(weekday: number, time: string | null, cycleBoundary: Date): Date {
  const due = new Date(cycleBoundary);
  due.setDate(due.getDate() + (weekday === 0 ? 7 : weekday));
  if (time !== null) {
    const [hour = 0, minute = 0] = time.split(":").map(Number);
    due.setHours(hour, minute, 0, 0);
  } else if (weekday !== 0) {
    due.setHours(23, 59, 59, 999);
  }
  return due;
}

/** True when something was checked after its due day/time in that week. */
function wasDoneOverdue(
  checkedAt: string | null,
  weekday: number | null,
  time: string | null,
): boolean {
  if (!checkedAt || weekday === null) return false;
  const checked = new Date(checkedAt);
  if (Number.isNaN(checked.getTime())) return false;
  const cycle = mostRecentResetBoundary(checked);
  return checked.getTime() > dueInstant(weekday, time, cycle).getTime();
}

type ResetResult = { clearedTasks: number; clearedSteps: number; overdueCount: number };

const byPosition = <T extends { position: number; createdAt: string; id: number }>(
  a: T,
  b: T,
) => a.position - b.position || a.createdAt.localeCompare(b.createdAt) || a.id - b.id;

/**
 * Unchecks every done task and checklist step, keeping the tasks. When
 * `log` is set, what was checked (and whether it was done overdue) is
 * recorded under a weekly reset dated `resetAt`.
 */
function performReset(
  store: Store,
  options: { log: boolean; resetAt: Date },
): ResetResult {
  const defaults = categoryDefaults(store);
  const entries: Omit<StoredCheckEntry, "id">[] = [];
  let clearedTasks = 0;
  let clearedSteps = 0;
  for (const task of [...store.tasks].sort(byPosition)) {
    const dueWeekday = effectiveDueWeekday(task, defaults);
    const dueTime = effectiveDueTime(task, defaults);
    if (task.status === "done") {
      clearedTasks += 1;
      entries.push({
        kind: "task",
        taskTitle: task.title,
        itemTitle: task.title,
        dueWeekday,
        dueTime,
        overdue: wasDoneOverdue(task.completedAt, dueWeekday, dueTime),
        checkedAt: task.completedAt,
      });
    }
    for (const sub of [...task.subtasks].sort(byPosition).filter((s) => s.done)) {
      clearedSteps += 1;
      entries.push({
        kind: "step",
        taskTitle: task.title,
        itemTitle: sub.title,
        dueWeekday,
        dueTime,
        overdue: wasDoneOverdue(sub.checkedAt, dueWeekday, dueTime),
        checkedAt: sub.checkedAt,
      });
    }
  }
  const overdueCount = entries.filter((e) => e.overdue).length;

  if (options.log) {
    store.resets.push({
      id: store.nextIds.reset++,
      resetAt: options.resetAt.toISOString(),
      checkedCount: entries.length,
      overdueCount,
      entries: entries.map((e) => ({ id: store.nextIds.entry++, ...e })),
    });
  }

  const now = new Date().toISOString();
  for (const task of store.tasks) {
    if (task.status === "done") {
      task.status = "todo";
      task.completedAt = null;
      task.updatedAt = now;
    }
    for (const sub of task.subtasks) {
      if (sub.done) {
        sub.done = false;
        sub.checkedAt = null;
      }
    }
  }
  return { clearedTasks, clearedSteps, overdueCount };
}

/**
 * Runs the Sunday 5 PM reset if a boundary has passed since the last one.
 * The first call only records the baseline, so existing checks survive
 * until the next Sunday.
 */
function ensureWeeklyReset(store: Store): { reset: boolean } & ResetResult {
  const boundary = mostRecentResetBoundary(new Date());
  const lastRaw = store.settings.lastWeeklyResetAt;
  const last = lastRaw ? new Date(lastRaw) : null;
  if (!last || Number.isNaN(last.getTime())) {
    store.settings.lastWeeklyResetAt = boundary.toISOString();
    return { reset: false, clearedTasks: 0, clearedSteps: 0, overdueCount: 0 };
  }
  if (boundary.getTime() <= last.getTime()) {
    return { reset: false, clearedTasks: 0, clearedSteps: 0, overdueCount: 0 };
  }
  const result = performReset(store, { log: true, resetAt: boundary });
  store.settings.lastWeeklyResetAt = boundary.toISOString();
  return { reset: true, ...result };
}

/** Consume any pending Sunday boundary (after a manual/forced reset). */
function consumeBoundary(store: Store) {
  const boundary = mostRecentResetBoundary(new Date());
  const lastRaw = store.settings.lastWeeklyResetAt;
  const last = lastRaw ? new Date(lastRaw) : null;
  if (!last || Number.isNaN(last.getTime()) || boundary.getTime() > last.getTime()) {
    store.settings.lastWeeklyResetAt = boundary.toISOString();
  }
}

function findTask(store: Store, id: number): StoredTask {
  const task = store.tasks.find((t) => t.id === id);
  if (!task) throw new Error("That task no longer exists.");
  return task;
}

function findCategory(store: Store, id: number): StoredCategory {
  const category = store.categories.find((c) => c.id === id);
  if (!category) throw new Error("That category no longer exists.");
  return category;
}

// ---- the actions (same surface as the Muse server actions) ----

export const api = {
  async listTasks(args: { timezone?: string }) {
    const store = load();
    if (args?.timezone) store.settings.timezone = args.timezone;
    ensureWeeklyReset(store);
    save(store);
    const defaults = categoryDefaults(store);
    return {
      tasks: [...store.tasks].sort(byPosition).map((t) => ({
        id: t.id,
        title: t.title,
        notes: t.notes,
        category: t.category,
        priority: t.priority,
        status: t.status,
        dueWeekday: effectiveDueWeekday(t, defaults),
        dueIsCustom: t.dueIsCustom,
        dueTime: effectiveDueTime(t, defaults),
        dueTimeIsCustom: t.dueTimeIsCustom,
        createdAt: t.createdAt,
        completedAt: t.completedAt,
        subtasks: [...t.subtasks]
          .sort(byPosition)
          .map((s) => ({ id: s.id, title: s.title, done: s.done })),
      })),
    };
  },

  async addTask(args: {
    title: string;
    notes?: string;
    category?: string;
    priority?: Priority;
    dueWeekday?: number | null;
    dueIsCustom?: boolean;
    dueTime?: string | null;
    dueTimeIsCustom?: boolean;
  }) {
    const store = load();
    const title = cleanTitle(args.title, "Give the task a title.", 200);
    const notes = cleanNotes(args.notes ?? "");
    const category = cleanCategorySlug(args.category ?? "");
    const priority = cleanPriority(args.priority ?? "normal");
    assertCategoryExists(store, category);
    const categoryDefault = categoryDefaults(store).get(category);
    const due = resolveDueWrite(
      cleanDueWeekday(args.dueWeekday ?? null),
      args.dueIsCustom,
      categoryDefault?.weekday ?? null,
    );
    const dueTimeWrite = resolveDueWrite(
      cleanDueTime(args.dueTime ?? null),
      args.dueTimeIsCustom,
      categoryDefault?.time ?? null,
    );
    const now = new Date().toISOString();
    const position = store.tasks.reduce((max, t) => Math.max(max, t.position), -1) + 1;
    const task: StoredTask = {
      id: store.nextIds.task++,
      title,
      notes,
      category,
      priority,
      status: "todo",
      dueWeekday: due.value,
      dueIsCustom: due.isCustom,
      dueTime: dueTimeWrite.value,
      dueTimeIsCustom: dueTimeWrite.isCustom,
      position,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      subtasks: [],
    };
    store.tasks.push(task);
    save(store);
    return { id: task.id };
  },

  async updateTask(args: {
    id: number;
    title: string;
    notes: string;
    category: string;
    priority: Priority;
    status: Status;
    dueWeekday: number | null;
    dueIsCustom?: boolean;
    dueTime?: string | null;
    dueTimeIsCustom?: boolean;
  }) {
    const store = load();
    const title = cleanTitle(args.title, "Give the task a title.", 200);
    const notes = cleanNotes(args.notes);
    const category = cleanCategorySlug(args.category);
    const priority = cleanPriority(args.priority);
    const status = cleanStatus(args.status);
    assertCategoryExists(store, category);
    const categoryDefault = categoryDefaults(store).get(category);
    const due = resolveDueWrite(
      cleanDueWeekday(args.dueWeekday),
      args.dueIsCustom,
      categoryDefault?.weekday ?? null,
    );
    const dueTimeWrite = resolveDueWrite(
      cleanDueTime(args.dueTime ?? null),
      args.dueTimeIsCustom,
      categoryDefault?.time ?? null,
    );
    const task = findTask(store, args.id);
    task.title = title;
    task.notes = notes;
    task.category = category;
    task.priority = priority;
    task.status = status;
    task.dueWeekday = due.value;
    task.dueIsCustom = due.isCustom;
    task.dueTime = dueTimeWrite.value;
    task.dueTimeIsCustom = dueTimeWrite.isCustom;
    task.updatedAt = new Date().toISOString();
    task.completedAt =
      status === "done" ? (task.completedAt ?? new Date().toISOString()) : null;
    save(store);
    return { ok: true };
  },

  async setStatus(args: { id: number; status: Status }) {
    const store = load();
    const status = cleanStatus(args.status);
    const task = findTask(store, args.id);
    task.status = status;
    task.updatedAt = new Date().toISOString();
    task.completedAt =
      status === "done" ? (task.completedAt ?? new Date().toISOString()) : null;
    save(store);
    return { ok: true };
  },

  async setDueDay(args: { id: number; dueWeekday: number | null; dueIsCustom?: boolean }) {
    const store = load();
    const task = findTask(store, args.id);
    // Without an explicit flag this is a direct pick, so it is custom
    // even when it matches (or clears) the category default.
    const due = resolveDueWrite(
      cleanDueWeekday(args.dueWeekday),
      args.dueIsCustom ?? true,
      null,
    );
    task.dueWeekday = due.value;
    task.dueIsCustom = due.isCustom;
    task.updatedAt = new Date().toISOString();
    save(store);
    return { ok: true };
  },

  async setDueTime(args: { id: number; dueTime: string | null; dueTimeIsCustom?: boolean }) {
    const store = load();
    const task = findTask(store, args.id);
    const due = resolveDueWrite(
      cleanDueTime(args.dueTime),
      args.dueTimeIsCustom ?? true,
      null,
    );
    task.dueTime = due.value;
    task.dueTimeIsCustom = due.isCustom;
    task.updatedAt = new Date().toISOString();
    save(store);
    return { ok: true };
  },

  async reorderTasks(args: { ids: number[] }) {
    const store = load();
    const ids = [...new Set(args.ids)].slice(0, 1000);
    ids.forEach((id, index) => {
      const task = store.tasks.find((t) => t.id === id);
      if (task) task.position = index;
    });
    save(store);
    return { ok: true };
  },

  async reorderSubtasks(args: { taskId: number; ids: number[] }) {
    const store = load();
    const task = store.tasks.find((t) => t.id === args.taskId);
    if (task) {
      const ids = [...new Set(args.ids)].slice(0, 1000);
      ids.forEach((id, index) => {
        const sub = task.subtasks.find((s) => s.id === id);
        if (sub) sub.position = index;
      });
      save(store);
    }
    return { ok: true };
  },

  async deleteTask(args: { id: number }) {
    const store = load();
    store.tasks = store.tasks.filter((t) => t.id !== args.id);
    save(store);
    return { ok: true };
  },

  async resetChecks(_args: Record<string, never>) {
    const store = load();
    const result = performReset(store, { log: false, resetAt: new Date() });
    // Consume any pending Sunday boundary so the automatic reset does
    // not later log an empty week for checks this reset already cleared.
    consumeBoundary(store);
    save(store);
    return { clearedTasks: result.clearedTasks, clearedSteps: result.clearedSteps };
  },

  async weeklyReset(args: { force?: boolean }) {
    const store = load();
    if (!args?.force) {
      const result = ensureWeeklyReset(store);
      save(store);
      return result;
    }
    const result = performReset(store, { log: true, resetAt: new Date() });
    consumeBoundary(store);
    save(store);
    return { reset: true, ...result };
  },

  async getCheckLog(_args: Record<string, never>) {
    const store = load();
    const resets = [...store.resets]
      .sort((a, b) => b.resetAt.localeCompare(a.resetAt) || b.id - a.id)
      .slice(0, 26)
      .map((r) => ({
        id: r.id,
        resetAt: r.resetAt,
        checkedCount: r.checkedCount,
        overdueCount: r.overdueCount,
        entries: [...r.entries]
          .sort((a, b) => a.id - b.id)
          .map((e) => ({
            id: e.id,
            kind: e.kind,
            taskTitle: e.taskTitle,
            itemTitle: e.itemTitle,
            dueWeekday: e.dueWeekday,
            dueTime: e.dueTime,
            overdue: e.overdue,
            checkedAt: e.checkedAt,
          })),
      }));
    return { resets };
  },

  async addSubtask(args: { taskId: number; title: string }) {
    const store = load();
    const title = cleanTitle(args.title, "Write the checklist step first.", 200);
    const task = findTask(store, args.taskId);
    const position =
      task.subtasks.reduce((max, s) => Math.max(max, s.position), -1) + 1;
    const sub: StoredSubtask = {
      id: store.nextIds.subtask++,
      title,
      done: false,
      position,
      createdAt: new Date().toISOString(),
      checkedAt: null,
    };
    task.subtasks.push(sub);
    save(store);
    return { id: sub.id };
  },

  async setSubtaskDone(args: { id: number; done: boolean }) {
    const store = load();
    for (const task of store.tasks) {
      const sub = task.subtasks.find((s) => s.id === args.id);
      if (sub) {
        sub.done = args.done;
        sub.checkedAt = args.done
          ? (sub.checkedAt ?? new Date().toISOString())
          : null;
        break;
      }
    }
    save(store);
    return { ok: true };
  },

  async deleteSubtask(args: { id: number }) {
    const store = load();
    for (const task of store.tasks) {
      task.subtasks = task.subtasks.filter((s) => s.id !== args.id);
    }
    save(store);
    return { ok: true };
  },

  async getConfig(_args: Record<string, never>) {
    const store = load();
    const theme = store.settings.theme;
    const validTheme =
      theme &&
      HEX.test(theme.accent) &&
      HEX.test(theme.background) &&
      HEX.test(theme.surface) &&
      HEX.test(theme.text)
        ? theme
        : null;
    return {
      categories: [...store.categories].sort(byPosition).map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        color: c.color,
        defaultDueWeekday: c.defaultDueWeekday,
        defaultDueTime: c.defaultDueTime,
      })),
      theme: validTheme,
    };
  },

  async addCategory(args: {
    name: string;
    color?: string;
    defaultDueWeekday?: number | null;
    defaultDueTime?: string | null;
  }) {
    const store = load();
    const name = cleanTitle(args.name, "Name the category first.", 40);
    const color = cleanHex(args.color ?? "#527a52");
    const defaultDueWeekday = cleanDueWeekday(args.defaultDueWeekday ?? null);
    const defaultDueTime = cleanDueTime(args.defaultDueTime ?? null);
    if (store.categories.some((c) => c.name.toLowerCase() === name.toLowerCase()))
      throw new Error("That category already exists.");
    const takenSlugs = new Set(store.categories.map((c) => c.slug));
    let slug = slugify(name);
    if (takenSlugs.has(slug)) {
      let n = 2;
      while (takenSlugs.has(`${slug}-${n}`)) n += 1;
      slug = `${slug}-${n}`;
    }
    const position =
      store.categories.reduce((max, c) => Math.max(max, c.position), -1) + 1;
    const category: StoredCategory = {
      id: store.nextIds.category++,
      name,
      slug,
      color,
      defaultDueWeekday,
      defaultDueTime,
      position,
      createdAt: new Date().toISOString(),
    };
    store.categories.push(category);
    save(store);
    return { id: category.id, slug };
  },

  async updateCategory(args: { id: number; name: string; color: string }) {
    const store = load();
    const name = cleanTitle(args.name, "Name the category first.", 40);
    const color = cleanHex(args.color);
    const category = findCategory(store, args.id);
    if (
      store.categories.some(
        (c) => c.id !== args.id && c.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw new Error("That category already exists.");
    category.name = name;
    category.color = color;
    save(store);
    return { ok: true };
  },

  async setCategoryDefaultDueDay(args: {
    id: number;
    defaultDueWeekday: number | null;
  }) {
    const store = load();
    const category = findCategory(store, args.id);
    category.defaultDueWeekday = cleanDueWeekday(args.defaultDueWeekday);
    save(store);
    return { ok: true };
  },

  async setCategoryDefaultDueTime(args: {
    id: number;
    defaultDueTime: string | null;
  }) {
    const store = load();
    const category = findCategory(store, args.id);
    category.defaultDueTime = cleanDueTime(args.defaultDueTime);
    save(store);
    return { ok: true };
  },

  async applyCategoryDefaultToTasks(args: { id: number }) {
    const store = load();
    const category = findCategory(store, args.id);
    let updatedTasks = 0;
    const now = new Date().toISOString();
    for (const task of store.tasks) {
      if (task.category !== category.slug) continue;
      task.dueWeekday = null;
      task.dueIsCustom = false;
      task.dueTime = null;
      task.dueTimeIsCustom = false;
      task.updatedAt = now;
      updatedTasks += 1;
    }
    save(store);
    return { ok: true, updatedTasks };
  },

  async deleteCategory(args: { id: number }) {
    const store = load();
    const category = findCategory(store, args.id);
    let movedTasks = 0;
    const now = new Date().toISOString();
    for (const task of store.tasks) {
      if (task.category !== category.slug) continue;
      task.category = "";
      task.updatedAt = now;
      movedTasks += 1;
    }
    store.categories = store.categories.filter((c) => c.id !== args.id);
    save(store);
    return { ok: true, movedTasks };
  },

  async updateTheme(args: { theme: ThemeColors | null }) {
    const store = load();
    if (args.theme === null) {
      store.settings.theme = null;
    } else {
      store.settings.theme = {
        accent: cleanHex(args.theme.accent),
        background: cleanHex(args.theme.background),
        surface: cleanHex(args.theme.surface),
        text: cleanHex(args.theme.text),
      };
    }
    save(store);
    return { ok: true };
  },
};

export type ApiResponse<A, K extends keyof A> =
  A[K] extends (...args: never[]) => unknown ? Awaited<ReturnType<A[K]>> : never;

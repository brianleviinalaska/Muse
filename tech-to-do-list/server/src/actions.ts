import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";

// A user-created category slug, or "" for no category. There are no
// preset categories; existence is checked in the handlers.
const category = z.string().trim().max(80);
const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Pick a color like #38bdf8.");
const themeShape = z.object({
  accent: hexColor,
  background: hexColor,
  surface: hexColor,
  text: hexColor,
});

async function assertCategoryExists(ctx: Ctx, slug: string) {
  if (slug === "") return;
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select({ id: schema.categories.id })
    .from(schema.categories)
    .where(eq(schema.categories.slug, slug));
  if (!rows[0]) throw new Error("That category no longer exists. Pick another one.");
}

type CategoryDefault = {
  weekday: number | null;
  time: string | null;
};

/** Default due day and time per category slug, for resolving inheritance. */
async function categoryDefaults(
  ctx: Ctx,
): Promise<Map<string, CategoryDefault>> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select({
      slug: schema.categories.slug,
      defaultDueWeekday: schema.categories.defaultDueWeekday,
      defaultDueTime: schema.categories.defaultDueTime,
    })
    .from(schema.categories);
  return new Map(
    rows.map((r) => [
      r.slug,
      { weekday: r.defaultDueWeekday, time: r.defaultDueTime },
    ]),
  );
}

/**
 * A task's effective due day: its own override when dueIsCustom is set,
 * otherwise its category's default due day.
 */
function effectiveDueWeekday(
  task: { category: string; dueWeekday: number | null; dueIsCustom: boolean },
  defaults: Map<string, CategoryDefault>,
): number | null {
  return task.dueIsCustom
    ? task.dueWeekday
    : (defaults.get(task.category)?.weekday ?? null);
}

/**
 * A task's effective due time ("HH:MM"): its own override when
 * dueTimeIsCustom is set, otherwise its category's default due time.
 */
function effectiveDueTime(
  task: { category: string; dueTime: string | null; dueTimeIsCustom: boolean },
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
  const custom =
    isCustom ?? (value !== null && value !== categoryDefault);
  return { value: custom ? value : null, isCustom: custom };
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "category";
}
const priority = z.enum(["low", "normal", "high"]);
const status = z.enum(["todo", "doing", "blocked", "done"]);
// Weekly due day: 0 = Sunday … 6 = Saturday, null = no due day.
const dueWeekday = z.number().int().min(0).max(6).nullable();
// Weekly due time on the due day, "HH:MM" 24-hour, null = no due time.
const dueTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time like 15:00.")
  .nullable();

// Checks reset every Sunday at 5:00 PM in the user's timezone. The client
// reports its timezone when listing tasks; this is only a fallback before
// that first report (the user is on Alaska time).
const DEFAULT_TIMEZONE = "America/Anchorage";
const RESET_HOUR = 17;

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

async function getSetting(ctx: Ctx, key: string): Promise<string | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, key));
  return rows[0]?.value ?? null;
}

async function setSetting(ctx: Ctx, key: string, value: string) {
  const db = ctx.db<typeof schema>();
  const existing = await getSetting(ctx, key);
  if (existing === null) {
    await db.insert(schema.settings).values({ key, value });
  } else if (existing !== value) {
    await db
      .update(schema.settings)
      .set({ value })
      .where(eq(schema.settings.key, key));
  }
}

/** The timezone resets follow: the client's latest report, else the stored one. */
async function resolveTimezone(ctx: Ctx, supplied?: string): Promise<string> {
  if (supplied && isValidTimezone(supplied)) {
    await setSetting(ctx, "timezone", supplied);
    return supplied;
  }
  const stored = await getSetting(ctx, "timezone");
  return stored && isValidTimezone(stored) ? stored : DEFAULT_TIMEZONE;
}

function localDateParts(
  date: Date,
  tz: string,
): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { year: get("year"), month: get("month"), day: get("day") };
}

function timezoneOffsetMs(date: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant of a wall-clock time in a timezone. */
function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  tz: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset = timezoneOffsetMs(new Date(guess), tz);
  let utc = guess - offset;
  const recheck = timezoneOffsetMs(new Date(utc), tz);
  if (recheck !== offset) utc = guess - recheck;
  return new Date(utc);
}

function addDays(
  parts: { year: number; month: number; day: number },
  days: number,
): { year: number; month: number; day: number } {
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

/** Most recent Sunday 5:00 PM (in tz) at or before `now` — the week boundary. */
function mostRecentResetBoundary(now: Date, tz: string): Date {
  const parts = localDateParts(now, tz);
  const weekday = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day),
  ).getUTCDay();
  let sunday = addDays(parts, -weekday);
  let boundary = zonedToUtc(
    sunday.year,
    sunday.month,
    sunday.day,
    RESET_HOUR,
    0,
    0,
    tz,
  );
  if (boundary.getTime() > now.getTime()) {
    sunday = addDays(sunday, -7);
    boundary = zonedToUtc(
      sunday.year,
      sunday.month,
      sunday.day,
      RESET_HOUR,
      0,
      0,
      tz,
    );
  }
  return boundary;
}

/**
 * When a due weekday falls due in the week starting at `cycleBoundary`
 * (Sunday 5 PM): at its due time when one is set, otherwise
 * Monday–Saturday at end of day and Sunday at the 5 PM reset.
 */
function dueInstant(
  weekday: number,
  time: string | null,
  cycleBoundary: Date,
  tz: string,
): Date {
  const sunday = localDateParts(cycleBoundary, tz);
  const date = addDays(sunday, weekday === 0 ? 7 : weekday);
  if (time !== null) {
    const [hour = 0, minute = 0] = time.split(":").map(Number);
    return zonedToUtc(date.year, date.month, date.day, hour, minute, 0, tz);
  }
  return weekday === 0
    ? zonedToUtc(date.year, date.month, date.day, RESET_HOUR, 0, 0, tz)
    : zonedToUtc(date.year, date.month, date.day, 23, 59, 59, tz);
}

/** True when something was checked after its due day/time in that week. */
function wasDoneOverdue(
  checkedAt: Date | null,
  weekday: number | null,
  time: string | null,
  tz: string,
): boolean {
  if (!checkedAt || weekday === null) return false;
  const cycle = mostRecentResetBoundary(checkedAt, tz);
  return checkedAt.getTime() > dueInstant(weekday, time, cycle, tz).getTime();
}

type ResetResult = {
  clearedTasks: number;
  clearedSteps: number;
  overdueCount: number;
};

/**
 * Unchecks every done task and checklist step, keeping the tasks. When
 * `log` is set, what was checked (and whether it was done overdue) is
 * recorded under a weekly reset dated `resetAt`.
 */
async function performReset(
  ctx: Ctx,
  options: { log: boolean; resetAt: Date; tz: string },
): Promise<ResetResult> {
  const db = ctx.db<typeof schema>();
  const taskRows = await db
    .select()
    .from(schema.tasks)
    .orderBy(asc(schema.tasks.position), asc(schema.tasks.id));
  const subRows = await db
    .select()
    .from(schema.subtasks)
    .orderBy(asc(schema.subtasks.position), asc(schema.subtasks.id));
  const defaults = await categoryDefaults(ctx);

  const entries: {
    kind: "task" | "step";
    taskTitle: string;
    itemTitle: string;
    dueWeekday: number | null;
    dueTime: string | null;
    overdue: boolean;
    checkedAt: Date | null;
  }[] = [];
  let clearedTasks = 0;
  let clearedSteps = 0;
  for (const task of taskRows) {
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
        overdue: wasDoneOverdue(task.completedAt, dueWeekday, dueTime, options.tz),
        checkedAt: task.completedAt,
      });
    }
    for (const sub of subRows.filter((s) => s.taskId === task.id && s.done)) {
      clearedSteps += 1;
      entries.push({
        kind: "step",
        taskTitle: task.title,
        itemTitle: sub.title,
        dueWeekday,
        dueTime,
        overdue: wasDoneOverdue(sub.checkedAt, dueWeekday, dueTime, options.tz),
        checkedAt: sub.checkedAt,
      });
    }
  }
  const overdueCount = entries.filter((e) => e.overdue).length;

  if (options.log) {
    const inserted = await db
      .insert(schema.weeklyResets)
      .values({
        resetAt: options.resetAt,
        checkedCount: entries.length,
        overdueCount,
      })
      .returning({ id: schema.weeklyResets.id });
    const resetId = inserted[0]?.id;
    if (resetId === undefined) throw new Error("Could not log the weekly reset.");
    for (const entry of entries) {
      await db.insert(schema.checkLog).values({ resetId, ...entry });
    }
  }

  await db
    .update(schema.tasks)
    .set({ status: "todo", completedAt: null, updatedAt: new Date() })
    .where(eq(schema.tasks.status, "done"));
  await db
    .update(schema.subtasks)
    .set({ done: false, checkedAt: null })
    .where(eq(schema.subtasks.done, true));
  ctx.invalidateQueries();
  return { clearedTasks, clearedSteps, overdueCount };
}

/**
 * Runs the Sunday 5 PM reset if a boundary has passed since the last one.
 * The first call only records the baseline, so existing checks survive
 * until the next Sunday.
 */
async function ensureWeeklyReset(
  ctx: Ctx,
  tz: string,
): Promise<{ reset: boolean } & ResetResult> {
  const boundary = mostRecentResetBoundary(new Date(), tz);
  const lastRaw = await getSetting(ctx, "last_weekly_reset_at");
  const last = lastRaw ? new Date(lastRaw) : null;
  if (!last || Number.isNaN(last.getTime())) {
    await setSetting(ctx, "last_weekly_reset_at", boundary.toISOString());
    return { reset: false, clearedTasks: 0, clearedSteps: 0, overdueCount: 0 };
  }
  if (boundary.getTime() <= last.getTime()) {
    return { reset: false, clearedTasks: 0, clearedSteps: 0, overdueCount: 0 };
  }
  const result = await performReset(ctx, { log: true, resetAt: boundary, tz });
  await setSetting(ctx, "last_weekly_reset_at", boundary.toISOString());
  return { reset: true, ...result };
}

const subtaskShape = z.object({
  id: z.number(),
  title: z.string(),
  done: z.boolean(),
});

const taskShape = z.object({
  id: z.number(),
  title: z.string(),
  notes: z.string(),
  category,
  priority,
  status,
  // Effective due day: the task's override, or its category default.
  dueWeekday: z.number().nullable(),
  // False when dueWeekday is inherited from the category default.
  dueIsCustom: z.boolean(),
  // Effective due time "HH:MM": the task's override, or its category default.
  dueTime: z.string().nullable(),
  // False when dueTime is inherited from the category default.
  dueTimeIsCustom: z.boolean(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
  subtasks: z.array(subtaskShape),
});

export const Actions = {
  listTasks: defineAction({
    description:
      "Lists all tech to-do tasks with their checklist items and effective weekly due day (0=Sunday…6=Saturday) and due time (HH:MM), each inherited from the category default unless its custom flag is set. Pass the viewer's IANA timezone so the Sunday 5 PM check reset follows local time; a passed reset is applied and logged first.",
    request: z.object({ timezone: z.string().max(64).optional() }),
    response: z.object({ tasks: z.array(taskShape) }),
    async handler(ctx, args) {
      const tz = await resolveTimezone(ctx, args.timezone);
      await ensureWeeklyReset(ctx, tz);
      const db = ctx.db<typeof schema>();
      const taskRows = await db
        .select()
        .from(schema.tasks)
        .orderBy(
          asc(schema.tasks.position),
          asc(schema.tasks.createdAt),
          asc(schema.tasks.id),
        );
      const subRows = await db
        .select()
        .from(schema.subtasks)
        .orderBy(
          asc(schema.subtasks.position),
          asc(schema.subtasks.createdAt),
          asc(schema.subtasks.id),
        );
      const defaults = await categoryDefaults(ctx);
      return {
        tasks: taskRows.map((t) => ({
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
          createdAt: t.createdAt.toISOString(),
          completedAt: t.completedAt ? t.completedAt.toISOString() : null,
          subtasks: subRows
            .filter((s) => s.taskId === t.id)
            .map((s) => ({ id: s.id, title: s.title, done: s.done })),
        })),
      };
    },
  }),

  addTask: defineAction({
    description:
      "Adds a tech to-do task with category (empty string for none), priority, and notes. By default it inherits its category's default due day and due time; pass dueWeekday (0=Sunday…6=Saturday) with dueIsCustom true and/or dueTime (HH:MM) with dueTimeIsCustom true to override either one, or a custom flag with a null value for no due day/time.",
    request: z.object({
      title: z.string().trim().min(1, "Give the task a title.").max(200),
      notes: z.string().trim().max(2000).default(""),
      category: category.default(""),
      priority: priority.default("normal"),
      dueWeekday: dueWeekday.default(null),
      dueIsCustom: z.boolean().optional(),
      dueTime: dueTime.default(null),
      dueTimeIsCustom: z.boolean().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      await assertCategoryExists(ctx, args.category);
      const defaults = await categoryDefaults(ctx);
      const categoryDefault = defaults.get(args.category);
      const due = resolveDueWrite(
        args.dueWeekday,
        args.dueIsCustom,
        categoryDefault?.weekday ?? null,
      );
      const dueTimeWrite = resolveDueWrite(
        args.dueTime,
        args.dueTimeIsCustom,
        categoryDefault?.time ?? null,
      );
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const last = await db
        .select({ position: schema.tasks.position })
        .from(schema.tasks)
        .orderBy(desc(schema.tasks.position))
        .limit(1);
      const result = await db
        .insert(schema.tasks)
        .values({
          title: args.title,
          notes: args.notes,
          category: args.category,
          priority: args.priority,
          dueWeekday: due.value,
          dueIsCustom: due.isCustom,
          dueTime: dueTimeWrite.value,
          dueTimeIsCustom: dueTimeWrite.isCustom,
          position: (last[0]?.position ?? -1) + 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.tasks.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not add that task. Try again.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateTask: defineAction({
    description:
      "Updates a task's title, notes, category (empty string for none), priority, status, weekly due day, or due time. With dueIsCustom false the task inherits its category's default due day and with dueTimeIsCustom false its default due time; true makes dueWeekday (0=Sunday…6=Saturday, or null) / dueTime (HH:MM, or null) the task's own override.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1, "Give the task a title.").max(200),
      notes: z.string().trim().max(2000),
      category,
      priority,
      status,
      dueWeekday,
      dueIsCustom: z.boolean().optional(),
      dueTime: dueTime.default(null),
      dueTimeIsCustom: z.boolean().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await assertCategoryExists(ctx, args.category);
      const defaults = await categoryDefaults(ctx);
      const categoryDefault = defaults.get(args.category);
      const due = resolveDueWrite(
        args.dueWeekday,
        args.dueIsCustom,
        categoryDefault?.weekday ?? null,
      );
      const dueTimeWrite = resolveDueWrite(
        args.dueTime,
        args.dueTimeIsCustom,
        categoryDefault?.time ?? null,
      );
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.id));
      const row = existing[0];
      if (!row) throw new Error("That task no longer exists.");
      await db
        .update(schema.tasks)
        .set({
          title: args.title,
          notes: args.notes,
          category: args.category,
          priority: args.priority,
          status: args.status,
          dueWeekday: due.value,
          dueIsCustom: due.isCustom,
          dueTime: dueTimeWrite.value,
          dueTimeIsCustom: dueTimeWrite.isCustom,
          updatedAt: new Date(),
          completedAt:
            args.status === "done"
              ? (row.completedAt ?? new Date())
              : null,
        })
        .where(eq(schema.tasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setStatus: defineAction({
    description: "Moves a task to todo, doing, blocked, or done.",
    request: z.object({ id: z.number().int().positive(), status }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.id));
      const row = existing[0];
      if (!row) throw new Error("That task no longer exists.");
      await db
        .update(schema.tasks)
        .set({
          status: args.status,
          updatedAt: new Date(),
          completedAt:
            args.status === "done" ? (row.completedAt ?? new Date()) : null,
        })
        .where(eq(schema.tasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setDueDay: defineAction({
    description:
      "Sets a task's own weekly due day override (0=Sunday…6=Saturday, null for no due day), or with dueIsCustom false makes it inherit its category's default due day again.",
    request: z.object({
      id: z.number().int().positive(),
      dueWeekday,
      dueIsCustom: z.boolean().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.id));
      const row = existing[0];
      if (!row) throw new Error("That task no longer exists.");
      // Without an explicit flag this is a direct pick, so it is custom
      // even when it matches (or clears) the category default.
      const due = resolveDueWrite(
        args.dueWeekday,
        args.dueIsCustom ?? true,
        null,
      );
      await db
        .update(schema.tasks)
        .set({ dueWeekday: due.value, dueIsCustom: due.isCustom, updatedAt: new Date() })
        .where(eq(schema.tasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setDueTime: defineAction({
    description:
      "Sets a task's own weekly due time override (HH:MM on its due day, null for no due time), or with dueTimeIsCustom false makes it inherit its category's default due time again.",
    request: z.object({
      id: z.number().int().positive(),
      dueTime,
      dueTimeIsCustom: z.boolean().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.id));
      const row = existing[0];
      if (!row) throw new Error("That task no longer exists.");
      // Without an explicit flag this is a direct pick, so it is custom
      // even when it matches (or clears) the category default.
      const due = resolveDueWrite(
        args.dueTime,
        args.dueTimeIsCustom ?? true,
        null,
      );
      await db
        .update(schema.tasks)
        .set({
          dueTime: due.value,
          dueTimeIsCustom: due.isCustom,
          updatedAt: new Date(),
        })
        .where(eq(schema.tasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reorderTasks: defineAction({
    description: "Saves the manual drag order of tasks, given as task ids top to bottom.",
    request: z.object({
      ids: z.array(z.number().int().positive()).max(1000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const ids = [...new Set(args.ids)];
      for (const [index, id] of ids.entries()) {
        await db
          .update(schema.tasks)
          .set({ position: index })
          .where(eq(schema.tasks.id, id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reorderSubtasks: defineAction({
    description:
      "Saves the manual drag order of a task's checklist steps, given as step ids top to bottom.",
    request: z.object({
      taskId: z.number().int().positive(),
      ids: z.array(z.number().int().positive()).max(1000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const ids = [...new Set(args.ids)];
      for (const [index, id] of ids.entries()) {
        await db
          .update(schema.subtasks)
          .set({ position: index })
          .where(
            and(eq(schema.subtasks.id, id), eq(schema.subtasks.taskId, args.taskId)),
          );
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteTask: defineAction({
    description: "Deletes a task and its checklist items.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.subtasks)
        .where(eq(schema.subtasks.taskId, args.id));
      await db.delete(schema.tasks).where(eq(schema.tasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resetChecks: defineAction({
    description:
      "Manually unchecks every done task and checklist step, keeping the tasks. Unlike the Sunday 5 PM reset, this is not logged.",
    request: z.object({}),
    response: z.object({
      clearedTasks: z.number(),
      clearedSteps: z.number(),
    }),
    async handler(ctx) {
      const tz = await resolveTimezone(ctx);
      const result = await performReset(ctx, {
        log: false,
        resetAt: new Date(),
        tz,
      });
      // Consume any pending Sunday boundary so the automatic reset does
      // not later log an empty week for checks this reset already cleared.
      const boundary = mostRecentResetBoundary(new Date(), tz);
      const lastRaw = await getSetting(ctx, "last_weekly_reset_at");
      const last = lastRaw ? new Date(lastRaw) : null;
      if (!last || Number.isNaN(last.getTime()) || boundary.getTime() > last.getTime()) {
        await setSetting(ctx, "last_weekly_reset_at", boundary.toISOString());
      }
      return {
        clearedTasks: result.clearedTasks,
        clearedSteps: result.clearedSteps,
      };
    },
  }),

  weeklyReset: defineAction({
    description:
      "Runs the Sunday 5 PM check reset if one is due: unchecks done tasks and checklist steps, keeps the tasks, and logs what was checked and whether it was done overdue. With force, runs and logs a reset immediately.",
    request: z.object({ force: z.boolean().default(false) }),
    response: z.object({
      reset: z.boolean(),
      clearedTasks: z.number(),
      clearedSteps: z.number(),
      overdueCount: z.number(),
    }),
    async handler(ctx, args) {
      const tz = await resolveTimezone(ctx);
      if (!args.force) return ensureWeeklyReset(ctx, tz);
      const result = await performReset(ctx, {
        log: true,
        resetAt: new Date(),
        tz,
      });
      const boundary = mostRecentResetBoundary(new Date(), tz);
      const lastRaw = await getSetting(ctx, "last_weekly_reset_at");
      const last = lastRaw ? new Date(lastRaw) : null;
      if (!last || Number.isNaN(last.getTime()) || boundary.getTime() > last.getTime()) {
        await setSetting(ctx, "last_weekly_reset_at", boundary.toISOString());
      }
      return { reset: true, ...result };
    },
  }),

  getCheckLog: defineAction({
    description:
      "Returns the weekly check log: each Sunday reset with what was checked that week and whether it was done overdue.",
    request: z.object({}),
    response: z.object({
      resets: z.array(
        z.object({
          id: z.number(),
          resetAt: z.string(),
          checkedCount: z.number(),
          overdueCount: z.number(),
          entries: z.array(
            z.object({
              id: z.number(),
              kind: z.enum(["task", "step"]),
              taskTitle: z.string(),
              itemTitle: z.string(),
              dueWeekday: z.number().nullable(),
              dueTime: z.string().nullable(),
              overdue: z.boolean(),
              checkedAt: z.string().nullable(),
            }),
          ),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const resetRows = await db
        .select()
        .from(schema.weeklyResets)
        .orderBy(desc(schema.weeklyResets.resetAt), desc(schema.weeklyResets.id))
        .limit(26);
      const ids = resetRows.map((r) => r.id);
      const entryRows =
        ids.length > 0
          ? await db
              .select()
              .from(schema.checkLog)
              .where(inArray(schema.checkLog.resetId, ids))
              .orderBy(asc(schema.checkLog.id))
          : [];
      return {
        resets: resetRows.map((r) => ({
          id: r.id,
          resetAt: r.resetAt.toISOString(),
          checkedCount: r.checkedCount,
          overdueCount: r.overdueCount,
          entries: entryRows
            .filter((e) => e.resetId === r.id)
            .map((e) => ({
              id: e.id,
              kind: e.kind,
              taskTitle: e.taskTitle,
              itemTitle: e.itemTitle,
              dueWeekday: e.dueWeekday,
              dueTime: e.dueTime,
              overdue: e.overdue,
              checkedAt: e.checkedAt ? e.checkedAt.toISOString() : null,
            })),
        })),
      };
    },
  }),

  addSubtask: defineAction({
    description: "Adds a checklist item to a task.",
    request: z.object({
      taskId: z.number().int().positive(),
      title: z.string().trim().min(1, "Write the checklist step first.").max(200),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const parent = await db
        .select({ id: schema.tasks.id })
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId));
      if (!parent[0]) throw new Error("That task no longer exists.");
      const last = await db
        .select({ position: schema.subtasks.position })
        .from(schema.subtasks)
        .where(eq(schema.subtasks.taskId, args.taskId))
        .orderBy(desc(schema.subtasks.position))
        .limit(1);
      const result = await db
        .insert(schema.subtasks)
        .values({
          taskId: args.taskId,
          title: args.title,
          position: (last[0]?.position ?? -1) + 1,
        })
        .returning({ id: schema.subtasks.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not add that step. Try again.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  setSubtaskDone: defineAction({
    description: "Checks or unchecks a checklist item on a task.",
    request: z.object({ id: z.number().int().positive(), done: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.subtasks)
        .where(eq(schema.subtasks.id, args.id));
      const row = existing[0];
      await db
        .update(schema.subtasks)
        .set({
          done: args.done,
          checkedAt: args.done ? (row?.checkedAt ?? new Date()) : null,
        })
        .where(eq(schema.subtasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteSubtask: defineAction({
    description: "Removes a checklist item from a task.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.subtasks)
        .where(eq(schema.subtasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
  getConfig: defineAction({
    description:
      "Returns the user's categories (each with its default due day, 0=Sunday…6=Saturday or null, and default due time, HH:MM or null) and saved theme colors.",
    request: z.object({}),
    response: z.object({
      categories: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          slug: z.string(),
          color: z.string(),
          defaultDueWeekday: z.number().nullable(),
          defaultDueTime: z.string().nullable(),
        }),
      ),
      theme: themeShape.nullable(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.categories)
        .orderBy(
          asc(schema.categories.position),
          asc(schema.categories.createdAt),
          asc(schema.categories.id),
        );
      const themeRows = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, "theme"));
      let theme: z.infer<typeof themeShape> | null = null;
      const raw = themeRows[0]?.value;
      if (raw) {
        try {
          const parsed = themeShape.safeParse(JSON.parse(raw));
          if (parsed.success) theme = parsed.data;
        } catch {
          theme = null;
        }
      }
      return {
        categories: rows.map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          color: r.color,
          defaultDueWeekday: r.defaultDueWeekday,
          defaultDueTime: r.defaultDueTime,
        })),
        theme,
      };
    },
  }),

  addCategory: defineAction({
    description:
      "Adds a task category with a name, color, and optional default due day (0=Sunday…6=Saturday) and default due time (HH:MM) that its tasks inherit.",
    request: z.object({
      name: z.string().trim().min(1, "Name the category first.").max(40),
      color: hexColor.default("#527a52"),
      defaultDueWeekday: dueWeekday.default(null),
      defaultDueTime: dueTime.default(null),
    }),
    response: z.object({ id: z.number(), slug: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.categories);
      const nameTaken = existing.some(
        (c) => c.name.toLowerCase() === args.name.toLowerCase(),
      );
      if (nameTaken) throw new Error("That category already exists.");
      const takenSlugs = new Set(existing.map((c) => c.slug));
      let slug = slugify(args.name);
      if (takenSlugs.has(slug)) {
        let n = 2;
        while (takenSlugs.has(`${slug}-${n}`)) n += 1;
        slug = `${slug}-${n}`;
      }
      const last = existing.reduce((max, c) => Math.max(max, c.position), -1);
      const result = await db
        .insert(schema.categories)
        .values({
          name: args.name,
          slug,
          color: args.color,
          defaultDueWeekday: args.defaultDueWeekday,
          defaultDueTime: args.defaultDueTime,
          position: last + 1,
        })
        .returning({ id: schema.categories.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Could not add that category. Try again.");
      ctx.invalidateQueries();
      return { id: inserted.id, slug };
    },
  }),

  updateCategory: defineAction({
    description: "Renames a category or changes its color.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1, "Name the category first.").max(40),
      color: hexColor,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.categories);
      if (!existing.some((c) => c.id === args.id))
        throw new Error("That category no longer exists.");
      const nameTaken = existing.some(
        (c) => c.id !== args.id && c.name.toLowerCase() === args.name.toLowerCase(),
      );
      if (nameTaken) throw new Error("That category already exists.");
      await db
        .update(schema.categories)
        .set({ name: args.name, color: args.color })
        .where(eq(schema.categories.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setCategoryDefaultDueDay: defineAction({
    description:
      "Sets or clears (null) a category's default due day (0=Sunday…6=Saturday); tasks in it that use the default follow immediately.",
    request: z.object({
      id: z.number().int().positive(),
      defaultDueWeekday: dueWeekday,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({ id: schema.categories.id })
        .from(schema.categories)
        .where(eq(schema.categories.id, args.id));
      if (!rows[0]) throw new Error("That category no longer exists.");
      await db
        .update(schema.categories)
        .set({ defaultDueWeekday: args.defaultDueWeekday })
        .where(eq(schema.categories.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setCategoryDefaultDueTime: defineAction({
    description:
      "Sets or clears (null) a category's default due time (HH:MM on the due day); tasks in it that use the default follow immediately.",
    request: z.object({
      id: z.number().int().positive(),
      defaultDueTime: dueTime,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({ id: schema.categories.id })
        .from(schema.categories)
        .where(eq(schema.categories.id, args.id));
      if (!rows[0]) throw new Error("That category no longer exists.");
      await db
        .update(schema.categories)
        .set({ defaultDueTime: args.defaultDueTime })
        .where(eq(schema.categories.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  applyCategoryDefaultToTasks: defineAction({
    description:
      "Resets every task in a category to the category's default due day and due time, clearing any per-task due day or due time overrides.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), updatedTasks: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.categories)
        .where(eq(schema.categories.id, args.id));
      const row = rows[0];
      if (!row) throw new Error("That category no longer exists.");
      const affected = await db
        .select({ id: schema.tasks.id })
        .from(schema.tasks)
        .where(eq(schema.tasks.category, row.slug));
      if (affected.length > 0) {
        await db
          .update(schema.tasks)
          .set({
            dueWeekday: null,
            dueIsCustom: false,
            dueTime: null,
            dueTimeIsCustom: false,
            updatedAt: new Date(),
          })
          .where(eq(schema.tasks.category, row.slug));
      }
      ctx.invalidateQueries();
      return { ok: true, updatedTasks: affected.length };
    },
  }),

  deleteCategory: defineAction({
    description:
      "Deletes a category; tasks in it are left with no category.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), movedTasks: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.categories)
        .where(eq(schema.categories.id, args.id));
      const row = rows[0];
      if (!row) throw new Error("That category no longer exists.");
      const affected = await db
        .select({ id: schema.tasks.id })
        .from(schema.tasks)
        .where(eq(schema.tasks.category, row.slug));
      if (affected.length > 0) {
        await db
          .update(schema.tasks)
          .set({ category: "", updatedAt: new Date() })
          .where(eq(schema.tasks.category, row.slug));
      }
      await db.delete(schema.categories).where(eq(schema.categories.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, movedTasks: affected.length };
    },
  }),

  updateTheme: defineAction({
    description:
      "Saves the main theme colors (accent, background, card, text), or clears them with null to follow the system light/dark theme.",
    request: z.object({ theme: themeShape.nullable() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.theme === null) {
        await db.delete(schema.settings).where(eq(schema.settings.key, "theme"));
      } else {
        const value = JSON.stringify(args.theme);
        const existing = await db
          .select()
          .from(schema.settings)
          .where(eq(schema.settings.key, "theme"));
        if (existing[0]) {
          await db
            .update(schema.settings)
            .set({ value })
            .where(eq(schema.settings.key, "theme"));
        } else {
          await db.insert(schema.settings).values({ key: "theme", value });
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;

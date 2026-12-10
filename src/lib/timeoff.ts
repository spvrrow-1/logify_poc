// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { Prisma, type User } from "@prisma/client";
import { prisma } from "./db";
import { getBavarianHolidays } from "./holidays";
import { EDITABLE_MONTH_WINDOW } from "./timesheet-rules";
import {
  TimeOffError, allowanceValue, balanceForYear, berlinToday, calendarDates,
  leaveKind, overlapError, planSync, workingDates, yearValue,
  type LeaveKind, type SyncRow, type SyncSource,
} from "./timeoff-rules";

type Database = Prisma.TransactionClient;
export type TimeOffUser = Pick<User, "id" | "role" | "firstName" | "lastName" | "timeOffSyncEnabled">;

// The user row is the lock shared by leave, sync, settings and timesheet edits.
// Serializable transactions plus bounded deadlock retry protect overlap checks
// and prevent a lock/edit racing a synchronizer from overwriting user changes.
export async function withEmployeeTransaction<T>(userId: string, run: (tx: Database) => Promise<T>): Promise<T> {
  return withEmployeesTransaction([userId], run);
}

export async function withEmployeesTransaction<T>(userIds: string[], run: (tx: Database) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        for (const userId of [...new Set(userIds)].sort()) {
          await tx.user.update({ where: { id: userId }, data: { timeOffRevision: { increment: 1 } }, select: { id: true } });
        }
        return run(tx);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 20_000 });
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== "P2034" || attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
    }
  }
}

async function audit(tx: Database, actor: TimeOffUser, action: string, summary: string, subjectUserId = actor.id) {
  await tx.auditLog.create({ data: {
    actorUserId: actor.id, actorName: actor.firstName + " " + actor.lastName,
    action, summary: summary.slice(0, 1000), subjectUserId,
  } });
}

export async function previewTimeOff(start: unknown, end: unknown) {
  const dates = calendarDates(start, end);
  const years = [...new Set(dates.map((date) => Number(date.slice(0, 4))))];
  const holidays = (await Promise.all(years.map((year) => getBavarianHolidays(year, true))).catch(() => {
    throw new TimeOffError("Public holidays are unavailable. Try again before recording time off; no days were saved.", 503);
  })).flat();
  const days = workingDates(dates, new Set(holidays.map((holiday) => holiday.date)));
  if (!days.length) throw new TimeOffError("This range has no working days. Choose a weekday that is not a public holiday.");
  return { days, count: days.length };
}

async function countEmployeeDates(userId: string, start: unknown, end: unknown, id?: string) {
  const dates = calendarDates(start, end);
  const existing = id ? await prisma.timeOffEntry.findFirst({ where: { id, userId, deletedAt: null }, include: { days: true } }) : null;
  if (id && !existing) throw new TimeOffError("Time off entry not found.", 404);
  // Note/kind-only edits keep the stored calendar even if the holiday service
  // is offline or has changed since this vacation was first recorded.
  const days = existing && existing.startDate === dates[0] && existing.endDate === dates[dates.length - 1]
    ? existing.days.map((day) => day.date)
    : (await previewTimeOff(start, end)).days;
  return { dates, days };
}

async function assertNoOverlap(db: Database, userId: string, days: string[], id?: string) {
  const overlap = await db.timeOffDay.findFirst({ where: {
    userId, date: { in: days }, ...(id ? { entryId: { not: id } } : {}),
  }, orderBy: { date: "asc" } });
  if (overlap) throw overlapError(overlap.date);
}

export async function previewEmployeeTimeOff(userId: string, start: unknown, end: unknown, id?: string) {
  const { days } = await countEmployeeDates(userId, start, end, id);
  await assertNoOverlap(prisma, userId, days, id);
  return { count: days.length };
}

async function syncPlan(db: Database, userId: string, allowClosed = false) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true, timeOffSyncEnabled: true } });
  const [days, sheets] = await Promise.all([
    db.timeOffDay.findMany({ where: { userId, entry: { deletedAt: null } }, include: { entry: { select: { kind: true } } } }),
    db.timesheet.findMany({ where: { userId }, include: { client: { select: { name: true } }, entries: { include: { timeOffSync: true } } } }),
  ]);
  const months = [...new Set(sheets.map((sheet) => sheet.year * 12 + sheet.month))].sort((a, b) => b - a);
  const sources = new Map<string, SyncSource>(days.map((day) => [day.date, { entryId: day.entryId, kind: day.entry.kind as LeaveKind }]));
  const rows: SyncRow[] = sheets.flatMap((sheet) => sheet.entries.map((entry) => ({
    id: entry.id, date: entry.date, hours: entry.hours, category: entry.category, projectOptionId: entry.projectOptionId,
    timesheetId: sheet.id, month: sheet.month, year: sheet.year, client: sheet.client.name,
    locked: Boolean(sheet.lockedAt),
    editable: !sheet.lockedAt && (allowClosed || user.role === "admin" || months.indexOf(sheet.year * 12 + sheet.month) < EDITABLE_MONTH_WINDOW),
    snapshot: entry.timeOffSync,
  })));
  return planSync(rows, sources, user.timeOffSyncEnabled);
}

export async function synchronizeTimeOff(tx: Database, userId: string, allowClosed = false) {
  const plan = await syncPlan(tx, userId, allowClosed);
  for (const action of plan.actions) {
    if (action.type === "apply") {
      await tx.timeOffSync.upsert({
        where: { dayEntryId: action.row.id },
        create: {
          dayEntryId: action.row.id, sourceEntryId: action.source.entryId,
          originalHours: action.row.hours, originalCategory: action.row.category,
          originalProjectOptionId: action.row.projectOptionId,
          appliedCategory: action.category,
        },
        update: { sourceEntryId: action.source.entryId, appliedCategory: action.category },
      });
      await tx.dayEntry.update({ where: { id: action.row.id }, data: { hours: 0, category: action.category, projectOptionId: null } });
    } else {
      await tx.dayEntry.update({ where: { id: action.row.id }, data: {
        hours: action.snapshot.originalHours, category: action.snapshot.originalCategory,
        projectOptionId: action.snapshot.originalProjectOptionId,
      } });
      await tx.timeOffSync.delete({ where: { dayEntryId: action.row.id } });
    }
  }
  return { ...plan.report, syncedDays: plan.report.syncedDays + plan.actions.filter((action) => action.type === "apply").length,
    pendingChanges: 0, changedDays: plan.actions.length };
}

export async function assertNotTimeOffManaged(tx: Database, userId: string, timesheetId: string, dates: string[]) {
  const settings = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { timeOffSyncEnabled: true } });
  if (!settings.timeOffSyncEnabled) return;
  const managed = await tx.timeOffDay.findFirst({ where: { userId, date: { in: dates }, entry: { deletedAt: null } } });
  const snapshot = await tx.timeOffSync.findFirst({ where: { dayEntry: { timesheetId, date: { in: dates } } } });
  if (managed || snapshot) throw new TimeOffError("This date is managed by Timeoff. Change the vacation entry there, or turn off automatic sync in Settings.", 409);
}

function versionValue(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw new TimeOffError("Reload this entry before saving.", 409);
  return value;
}

export async function saveTimeOff(actor: TimeOffUser, input: Record<string, unknown>, id?: string) {
  const kind = leaveKind(input.kind);
  if (input.note !== undefined && typeof input.note !== "string") throw new TimeOffError("The note must be text.");
  const note = String(input.note ?? "").trim();
  if (note.length > 500) throw new TimeOffError("Keep the note to 500 characters.");
  const expected = id ? versionValue(input.version) : undefined;
  const { dates, days: counted } = await countEmployeeDates(actor.id, input.startDate, input.endDate, id);

  return withEmployeeTransaction(actor.id, async (tx) => {
    if (id) {
      const current = await tx.timeOffEntry.findFirst({ where: { id, userId: actor.id, deletedAt: null } });
      if (!current) throw new TimeOffError("Time off entry not found.", 404);
      if (current.version !== expected) throw new TimeOffError("This entry changed in another window. Reload before saving.", 409);
    }
    await assertNoOverlap(tx, actor.id, counted, id);
    const data = { startDate: dates[0], endDate: dates[dates.length - 1], kind, note: note || null };
    const entry = id
      ? await tx.timeOffEntry.update({ where: { id }, data: { ...data, version: { increment: 1 } } })
      : await tx.timeOffEntry.create({ data: { ...data, userId: actor.id } });
    if (id) await tx.timeOffDay.deleteMany({ where: { entryId: id } });
    await tx.timeOffDay.createMany({ data: counted.map((date) => ({ entryId: entry.id, userId: actor.id, date })) });
    const sync = await synchronizeTimeOff(tx, actor.id);
    await audit(tx, actor, id ? "timeoff.edit" : "timeoff.record",
      (id ? "Updated " : "Recorded ") + kind + " time off, " + data.startDate + " to " + data.endDate + ", " + counted.length + " working days");
    return { id: entry.id, version: entry.version, sync };
  });
}

export async function removeTimeOff(actor: TimeOffUser, id: string, version: unknown) {
  const expected = versionValue(version);
  return withEmployeeTransaction(actor.id, async (tx) => {
    const entry = await tx.timeOffEntry.findFirst({ where: { id, userId: actor.id, deletedAt: null } });
    if (!entry) throw new TimeOffError("Time off entry not found.", 404);
    if (entry.version !== expected) throw new TimeOffError("This entry changed in another window. Reload before removing it.", 409);
    await tx.timeOffDay.deleteMany({ where: { entryId: id } });
    await tx.timeOffEntry.update({ where: { id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    const sync = await synchronizeTimeOff(tx, actor.id);
    await audit(tx, actor, "timeoff.remove", "Removed " + entry.kind + " time off, " + entry.startDate + " to " + entry.endDate);
    return { sync };
  });
}

export async function setTimeOffSync(actor: TimeOffUser, enabled: unknown) {
  if (typeof enabled !== "boolean") throw new TimeOffError("Choose whether automatic sync is on or off.");
  return withEmployeeTransaction(actor.id, async (tx) => {
    await tx.user.update({ where: { id: actor.id }, data: { timeOffSyncEnabled: enabled } });
    const sync = await synchronizeTimeOff(tx, actor.id);
    await audit(tx, actor, "timeoff.sync_setting", "Turned automatic time off sync " + (enabled ? "on" : "off"));
    return { enabled, sync };
  });
}

export async function retryTimeOffSync(actor: TimeOffUser) {
  return withEmployeeTransaction(actor.id, async (tx) => ({ sync: await synchronizeTimeOff(tx, actor.id) }));
}

// Explicit admin repair respects locks but may correct historical months.
// It changes timesheets only; employee vacation records stay employee-owned.
export async function retryEmployeeTimeOffSync(actor: TimeOffUser, userId: string) {
  if (actor.role !== "admin") throw new TimeOffError("Only an admin can sync another employee's timesheets.", 403);
  return withEmployeeTransaction(userId, async (tx) => {
    const sync = await synchronizeTimeOff(tx, userId, true);
    await audit(tx, actor, "timeoff.admin_sync", "Synchronized " + sync.changedDays + " vacation dates in editable timesheets", userId);
    return { sync };
  });
}

export async function saveAllowance(actor: TimeOffUser, userId: string, input: Record<string, unknown>) {
  if (actor.role !== "admin") throw new TimeOffError("Only an admin can manage annual allowances.", 403);
  const year = yearValue(input.year), days = allowanceValue(input.days);
  const expected = input.version;
  if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 0) throw new TimeOffError("Reload the allowance before saving.", 409);
  return withEmployeeTransaction(userId, async (tx) => {
    const current = await tx.timeOffAllowance.findUnique({ where: { userId_year: { userId, year } } });
    if ((current?.version ?? 0) !== expected) throw new TimeOffError("This allowance changed in another window. Reload before saving.", 409);
    const saved = await tx.timeOffAllowance.upsert({
      where: { userId_year: { userId, year } },
      create: { userId, year, days },
      update: { days, version: { increment: 1 } },
    });
    await audit(tx, actor, "timeoff.allowance",
      "Set the " + year + " paid time off allowance from " + (current ? String(current.days) : "not set") + " to " + days + " days", userId);
    return { days: Number(saved.days), version: saved.version };
  });
}

export async function getPersonalTimeOff(userId: string, selectedYear: unknown) {
  const year = yearValue(selectedYear);
  const [entries, allowance, plan] = await Promise.all([
    prisma.timeOffEntry.findMany({
      where: { userId, deletedAt: null, days: { some: { date: { gte: year + "-01-01", lte: year + "-12-31" } } } },
      include: { days: { orderBy: { date: "asc" } } }, orderBy: { startDate: "desc" },
    }),
    prisma.timeOffAllowance.findUnique({ where: { userId_year: { userId, year } } }),
    syncPlan(prisma, userId),
  ]);
  return {
    year,
    balance: balanceForYear(entries.flatMap((entry) => entry.days.map((day) => ({ date: day.date, kind: entry.kind as LeaveKind }))),
      year, allowance ? Number(allowance.days) : null, berlinToday()),
    entries: entries.map((entry) => ({
      id: entry.id, startDate: entry.startDate, endDate: entry.endDate, kind: entry.kind as LeaveKind,
      note: entry.note ?? "", version: entry.version, days: entry.days.length,
      daysThisYear: entry.days.filter((day) => day.date.startsWith(year + "-")).length,
    })),
    sync: plan.report,
  };
}

export async function getTeamTimeOff(selectedYear: unknown) {
  const year = yearValue(selectedYear);
  const people = await prisma.user.findMany({
    where: { OR: [
      { status: "approved" },
      { timeOffAllowances: { some: { year } } },
      { timeOffEntries: { some: { deletedAt: null, days: { some: { date: { gte: year + "-01-01", lte: year + "-12-31" } } } } } },
    ] },
    select: {
      id: true, firstName: true, lastName: true, status: true, timeOffSyncEnabled: true,
      timeOffAllowances: { where: { year } },
      timeOffEntries: {
        where: { deletedAt: null },
        select: { kind: true, days: { where: { date: { gte: year + "-01-01", lte: year + "-12-31" } }, select: { date: true } } },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return { year, people: people.map((person) => {
    const allowance = person.timeOffAllowances[0];
    return {
      id: person.id, name: person.firstName + " " + person.lastName, status: person.status,
      syncEnabled: person.timeOffSyncEnabled, allowanceVersion: allowance?.version ?? 0,
      balance: balanceForYear(person.timeOffEntries.flatMap((entry) => entry.days.map((day) => ({ date: day.date, kind: entry.kind as LeaveKind }))),
        year, allowance ? Number(allowance.days) : null, berlinToday()),
    };
  }) };
}

export type PersonalTimeOff = Awaited<ReturnType<typeof getPersonalTimeOff>>;
export type TeamTimeOff = Awaited<ReturnType<typeof getTeamTimeOff>>;

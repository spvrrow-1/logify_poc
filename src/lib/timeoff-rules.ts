// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
/** Full-day tracking rules. Pure functions keep calendar and budget tests independent of SQL. */
export type LeaveKind = "paid" | "unpaid";

export class TimeOffError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function dateOnly(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TimeOffError("Choose a valid date.");
  const date = new Date(value + "T12:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value ||
      Number(value.slice(0, 4)) < 2000 || Number(value.slice(0, 4)) > 2100) {
    throw new TimeOffError("Choose a valid date between 2000 and 2100.");
  }
  return value;
}

export function calendarDates(start: unknown, end: unknown): string[] {
  const from = dateOnly(start), to = dateOnly(end);
  if (from > to) throw new TimeOffError("The end date must be on or after the start date.");
  const dates: string[] = [];
  const cursor = new Date(from + "T12:00:00Z");
  while (cursor.toISOString().slice(0, 10) <= to) {
    dates.push(cursor.toISOString().slice(0, 10));
    if (dates.length > 366) throw new TimeOffError("Record up to 366 calendar days at a time.");
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function workingDates(dates: string[], holidays: Set<string>): string[] {
  return dates.filter((date) => {
    const weekday = new Date(date + "T12:00:00Z").getUTCDay();
    return weekday !== 0 && weekday !== 6 && !holidays.has(date);
  });
}

export function leaveKind(value: unknown): LeaveKind {
  if (value !== "paid" && value !== "unpaid") throw new TimeOffError("Choose paid or unpaid time off.");
  return value;
}

export function yearValue(value: unknown): number {
  const year = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new TimeOffError("Choose a year between 2000 and 2100.");
  return year;
}

export function allowanceValue(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 366 ||
      Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) {
    throw new TimeOffError("Enter an allowance from 0 to 366 days, with at most two decimal places.");
  }
  return value;
}

export function berlinToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const read = (type: string) => parts.find((part) => part.type === type)!.value;
  return read("year") + "-" + read("month") + "-" + read("day");
}

export interface Balance {
  allowance: number | null;
  paidTaken: number;
  paidPlanned: number;
  unpaidTaken: number;
  unpaidPlanned: number;
  remaining: number | null;
}

export function balanceForYear(days: { date: string; kind: LeaveKind }[], year: number, allowance: number | null, today: string): Balance {
  const result: Balance = { allowance, paidTaken: 0, paidPlanned: 0, unpaidTaken: 0, unpaidPlanned: 0, remaining: null };
  // The database enforces one employee/date. Also avoid double charging if a
  // caller accidentally repeats a date in an aggregated result or preview.
  const unique = new Map<string, LeaveKind>();
  for (const day of days) {
    if (!unique.has(day.date) || day.kind === "paid") unique.set(day.date, day.kind);
  }
  for (const [date, kind] of unique) {
    const day = { date, kind };
    if (!day.date.startsWith(String(year) + "-")) continue;
    const taken = day.date <= today;
    if (day.kind === "paid") {
      if (taken) result.paidTaken++;
      else result.paidPlanned++;
    } else if (taken) result.unpaidTaken++;
    else result.unpaidPlanned++;
  }
  if (allowance !== null) result.remaining = Math.round((allowance - result.paidTaken - result.paidPlanned) * 100) / 100;
  return result;
}

export function overlapError(date: string): TimeOffError {
  return new TimeOffError("You already have time off on " + date + ". Edit that entry or choose different dates.", 409);
}

export interface SyncSource { entryId: string; kind: LeaveKind }
export function isTimeOffDay(entry: { category: string; timeOffManaged?: boolean }): boolean {
  return Boolean(entry.timeOffManaged) || entry.category === "timeoff" || entry.category === "unpaid_timeoff";
}

export interface SyncSnapshot { sourceEntryId: string; originalHours: number; originalCategory: string; originalProjectOptionId: string | null; appliedCategory: string }
export interface SyncRow {
  id: string; date: string; hours: number; category: string; projectOptionId: string | null;
  editable: boolean; timesheetId: string; client: string;
  month: number; year: number; locked: boolean;
  snapshot: SyncSnapshot | null;
}
export interface SyncIssue { timesheetId: string; client: string; month: number; year: number; reason: string }
export type SyncAction =
  | { type: "apply"; row: SyncRow; source: SyncSource; category: string }
  | { type: "restore"; row: SyncRow; snapshot: SyncSnapshot };
export interface SyncReport { enabled: boolean; syncedDays: number; waitingDays: number; pendingChanges: number; issues: SyncIssue[] }

export function planSync(rows: SyncRow[], sources: Map<string, SyncSource>, enabled: boolean) {
  const actions: SyncAction[] = [], issues: SyncIssue[] = [];
  const issueKeys = new Set<string>();
  let syncedDays = 0;
  function issue(row: SyncRow, reason: string) {
    const key = row.timesheetId + ":" + reason;
    if (!issueKeys.has(key)) {
      issueKeys.add(key);
      issues.push({ timesheetId: row.timesheetId, client: row.client, month: row.month, year: row.year, reason });
    }
  }
  for (const row of rows) {
    const source = enabled ? sources.get(row.date) : undefined;
    const snapshot = row.snapshot;
    if (!source && !snapshot) continue;
    const category = source?.kind === "unpaid" ? "unpaid_timeoff" : "timeoff";
    if (source && snapshot && snapshot.sourceEntryId === source.entryId &&
        snapshot.appliedCategory === category && row.hours === 0 && row.category === category && row.projectOptionId === null) {
      syncedDays++;
      continue;
    }
    if (!row.editable) {
      issue(row, row.locked ? "Locked timesheet: unlock it to sync." : "Closed timesheet: an admin must handle this correction.");
      continue;
    }
    // A change outside the synchronizer must never be silently overwritten.
    if (snapshot && (row.hours !== 0 || row.category !== snapshot.appliedCategory || row.projectOptionId !== null)) {
      issue(row, "Hours, category or project changed after syncing. Review this date before retrying.");
      continue;
    }
    if (source) actions.push({ type: "apply", row, source, category });
    else if (snapshot) actions.push({ type: "restore", row, snapshot });
  }
  const representedDates = new Set(rows.map((row) => row.date));
  const report: SyncReport = {
    enabled, syncedDays,
    waitingDays: enabled ? [...sources.keys()].filter((date) => !representedDates.has(date)).length : 0,
    pendingChanges: actions.length, issues,
  };
  return { actions, report };
}

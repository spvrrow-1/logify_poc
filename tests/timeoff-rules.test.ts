// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { describe, expect, it } from "vitest";
import { allowanceValue, balanceForYear, berlinToday, calendarDates, dateOnly, planSync, workingDates, type SyncRow, type SyncSource } from "../src/lib/timeoff-rules";

describe("vacation calendar and annual balances", () => {
  it.each(["2026-02-29", "2026-04-31", "2026-13-01", "2026-00-01", "2026-2-01", "", "1999-12-31"])("rejects invalid date %s", (date) => expect(() => dateOnly(date)).toThrow());
  it("handles leap days without local timezone shifts", () => expect(calendarDates("2028-02-28", "2028-03-01")).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]));
  it("rejects reversed and excessive ranges", () => {
    expect(() => calendarDates("2026-12-31", "2026-01-01")).toThrow();
    expect(() => calendarDates("2026-01-01", "2027-01-02")).toThrow();
  });
  it("excludes weekends and public holidays", () => expect(workingDates(calendarDates("2026-12-24", "2027-01-04"), new Set(["2026-12-25", "2026-12-26", "2027-01-01"]))).toEqual(["2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04"]));
  it("assigns cross-year entries by actual day, separating unpaid leave", () => {
    const days = [{ date: "2026-12-31", kind: "paid" as const }, { date: "2027-01-04", kind: "paid" as const }, { date: "2026-09-17", kind: "unpaid" as const }];
    expect(balanceForYear(days, 2026, 25, "2026-09-16")).toMatchObject({ paidPlanned: 1, unpaidPlanned: 1, remaining: 24 });
    expect(balanceForYear(days, 2027, 30, "2027-02-01")).toMatchObject({ paidTaken: 1, remaining: 29 });
  });
  it("distinguishes unset from zero allowance and permits visible over-budget tracking", () => {
    const days = [{ date: "2026-01-02", kind: "paid" as const }];
    expect(balanceForYear(days, 2026, null, "2026-09-16").remaining).toBeNull();
    expect(balanceForYear(days, 2026, 0, "2026-09-16").remaining).toBe(-1);
  });
  it("never charges the same date twice when aggregate input repeats a day", () => {
    const days = [{ date: "2026-09-16", kind: "paid" as const }, { date: "2026-09-16", kind: "paid" as const }, { date: "2026-09-16", kind: "unpaid" as const }];
    expect(balanceForYear(days, 2026, 30, "2026-09-16")).toMatchObject({ paidTaken: 1, unpaidTaken: 0, remaining: 29 });
  });
  it.each([null, "", "30", NaN, Infinity, -1, 367, 1.234])("rejects invalid allowance %s", (days) => expect(() => allowanceValue(days)).toThrow());
  it("accepts decimal allowances without converting them into full days", () => expect(allowanceValue(27.5)).toBe(27.5));
  it("uses Berlin's calendar date near UTC midnight", () => expect(berlinToday(new Date("2026-09-16T23:30:00Z"))).toBe("2026-09-17"));
});

const row = (extra: Partial<SyncRow> = {}): SyncRow => ({
  id: "day-1", date: "2026-09-16", hours: 8, category: "none", projectOptionId: null, editable: true,
  timesheetId: "sheet-1", client: "Client A", month: 9, year: 2026, locked: false, snapshot: null, ...extra,
});
const sources = new Map<string, SyncSource>([["2026-09-16", { entryId: "leave-1", kind: "paid" }]]);
const synced = () => row({ hours: 0, category: "timeoff", snapshot: { sourceEntryId: "leave-1", originalHours: 7.5, originalCategory: "other", originalProjectOptionId: "original-project", appliedCategory: "timeoff" } });
describe("reversible synchronization", () => {
  it("marks all client sheets without duplicating person-level leave dates", () => {
    const plan = planSync([row(), row({ id: "day-2", timesheetId: "sheet-2" })], sources, true);
    expect(plan.actions).toHaveLength(2);
    expect(plan.report.waitingDays).toBe(0);
    expect(sources.size).toBe(1);
  });
  it("does not rewrite already-synced rows", () => {
    const plan = planSync([synced()], sources, true);
    expect(plan.actions).toEqual([]); expect(plan.report.syncedDays).toBe(1);
  });
  it("changes paid to unpaid without replacing the original snapshot", () => {
    const plan = planSync([synced()], new Map([["2026-09-16", { entryId: "leave-1", kind: "unpaid" }]]), true);
    expect(plan.actions[0]).toMatchObject({ type: "apply", category: "unpaid_timeoff", row: { snapshot: { originalHours: 7.5 } } });
  });
  it.each([true, false])("restores exact pre-sync values after cancellation or disabling, enabled=%s", (enabled) => {
    const action = planSync([synced()], enabled ? new Map() : sources, enabled).actions[0];
    expect(action).toMatchObject({ type: "restore", snapshot: { originalHours: 7.5, originalCategory: "other" } });
  });
  it("leaves locked and closed sheets untouched and reports both", () => {
    const plan = planSync([row({ editable: false, locked: true }), row({ id: "day-2", timesheetId: "sheet-2", editable: false })], sources, true);
    expect(plan.actions).toHaveLength(0); expect(plan.report.issues).toHaveLength(2);
  });
  it("preserves external edits rather than restoring stale snapshots", () => {
    const changed = synced(); changed.hours = 4;
    const plan = planSync([changed], new Map(), true);
    expect(plan.actions).toHaveLength(0); expect(plan.report.issues[0].reason).toContain("changed");
  });
  it("preserves external project changes and reports the conflict", () => {
    const changed = synced(); changed.projectOptionId = "external-project";
    const plan = planSync([changed], new Map(), true);
    expect(plan.actions).toHaveLength(0); expect(plan.report.issues[0].reason).toContain("project changed");
  });
  it("leaves future dates queued until matching sheets exist", () => expect(planSync([], sources, true).report.waitingDays).toBe(1));
  it("does nothing when disabled and no previous snapshots exist", () => expect(planSync([row()], sources, false).actions).toEqual([]));
  it("restores an old date and applies a moved vacation day", () => {
    const plan = planSync([synced(), row({ id: "new-day", date: "2026-09-17" })], new Map([["2026-09-17", { entryId: "leave-1", kind: "paid" }]]), true);
    expect(plan.actions.map((action) => action.type)).toEqual(["restore", "apply"]);
  });
});

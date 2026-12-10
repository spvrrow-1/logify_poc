// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ db: {} as Record<string, any>, holidays: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.db }));
vi.mock("@/lib/holidays", () => ({ getBavarianHolidays: h.holidays, getHolidayMap: async () => new Map() }));
import { assertNotTimeOffManaged, previewEmployeeTimeOff, removeTimeOff, retryEmployeeTimeOffSync, saveAllowance, saveTimeOff, setTimeOffSync, synchronizeTimeOff, withEmployeeTransaction } from "@/lib/timeoff";
import { createTimesheet } from "@/lib/timesheets";

let state: any;
let tx: any;
const actor: any = { id: "employee", role: "developer", firstName: "Test", lastName: "Employee", timeOffSyncEnabled: true };
function day(date: string, id = date) { return { id, date, hours: 8, category: "none", projectOptionId: "default-project", timeOffSync: null }; }
function sheet(entries: any[], id = "sheet") { return { id, userId: actor.id, year: 2026, month: 9, lockedAt: null, client: { name: "Test client" }, entries }; }
beforeEach(() => {
  state = { enabled: true, entries: [], days: [], sheets: [sheet([day("2026-09-16"), day("2026-09-17")])], snapshots: {}, allowance: null, audits: [] };
  h.holidays.mockResolvedValue([]);
  const findEntry = (id: string) => state.entries.find((entry: any) => entry.id === id);
  tx = {
    user: {
      update: vi.fn(async (args: any) => { if (args.data.timeOffSyncEnabled !== undefined) state.enabled = args.data.timeOffSyncEnabled; return actor; }),
      findUniqueOrThrow: vi.fn(async () => ({ ...actor, timeOffSyncEnabled: state.enabled })),
    },
    timeOffEntry: {
      findFirst: vi.fn(async ({ where, include }: any) => {
        const entry = state.entries.find((e: any) => e.id === where.id && e.userId === where.userId && !e.deletedAt);
        return entry ? { ...entry, ...(include ? { days: state.days.filter((day: any) => day.entryId === entry.id) } : {}) } : null;
      }),
      create: vi.fn(async ({ data }: any) => { const entry = { ...data, id: "leave-" + (state.entries.length + 1), version: 1 }; state.entries.push(entry); return entry; }),
      update: vi.fn(async ({ where, data }: any) => {
        const entry = findEntry(where.id);
        Object.assign(entry, { ...data, version: entry.version + (data.version?.increment ?? 0) }); return entry;
      }),
    },
    timeOffDay: {
      findFirst: vi.fn(async ({ where }: any) => state.days.find((day: any) => day.userId === where.userId && where.date.in.includes(day.date) && day.entryId !== where.entryId?.not) ?? null),
      findMany: vi.fn(async () => state.days.filter((day: any) => !findEntry(day.entryId).deletedAt).map((day: any) => ({ ...day, entry: { kind: findEntry(day.entryId).kind } }))),
      createMany: vi.fn(async ({ data }: any) => { state.days.push(...data); }),
      deleteMany: vi.fn(async ({ where }: any) => { state.days = state.days.filter((day: any) => day.entryId !== where.entryId); }),
    },
    timesheet: {
      create: vi.fn(async ({ data }: any) => {
        const created = { ...data, id: "created-sheet", lockedAt: null, client: { name: "Test client" }, entries: data.entries.create.map((entry: any) => ({ ...entry, id: "new-" + entry.date })) };
        state.sheets.push(created); return created;
      }),
      findMany: vi.fn(async () => state.sheets.map((sheet: any) => ({ ...sheet, entries: sheet.entries.map((entry: any) => ({ ...entry, timeOffSync: state.snapshots[entry.id] ?? null })) }))),
    },
    dayEntry: { update: vi.fn(async ({ where, data }: any) => {
      const entry = state.sheets.flatMap((sheet: any) => sheet.entries).find((entry: any) => entry.id === where.id);
      Object.assign(entry, data); return entry;
    }) },
    timeOffSync: {
      upsert: vi.fn(async ({ where, create, update }: any) => { state.snapshots[where.dayEntryId] = state.snapshots[where.dayEntryId] ? { ...state.snapshots[where.dayEntryId], ...update } : create; }),
      delete: vi.fn(async ({ where }: any) => { delete state.snapshots[where.dayEntryId]; }),
      findFirst: vi.fn(async () => Object.values(state.snapshots)[0] ?? null),
    },
    timeOffAllowance: {
      findUnique: vi.fn(async () => state.allowance),
      upsert: vi.fn(async ({ create, update }: any) => {
        state.allowance = state.allowance ? { ...state.allowance, days: update.days, version: state.allowance.version + 1 } : { ...create, version: 1 };
        return state.allowance;
      }),
    },
    auditLog: { create: vi.fn(async ({ data }: any) => { state.audits.push(data); }) },
  };
  Object.assign(h.db, tx, {
    $transaction: vi.fn(async (run: any) => {
      const before = structuredClone(state);
      try { return await run(tx); } catch (error) { state = before; throw error; }
    }),
  });
});
const input = { startDate: "2026-09-16", endDate: "2026-09-17", kind: "paid", note: "" };

describe("tracking service with isolated transactional adapter", () => {
  it("records immediately, synchronizes both days and writes audit history", async () => {
    await saveTimeOff(actor, input);
    expect(state.days).toHaveLength(2);
    expect(state.entries[0]).not.toHaveProperty("status");
    expect(state.sheets[0].entries.map((e: any) => [e.hours, e.category])).toEqual([[0, "timeoff"], [0, "timeoff"]]);
    expect(state.audits[0].action).toBe("timeoff.record");
    expect(state.sheets[0].entries.map((e: any) => e.projectOptionId)).toEqual([null, null]);
  });
  it("changes paid to unpaid and restores originals when removed", async () => {
    const entry = await saveTimeOff(actor, input);
    const edited = await saveTimeOff(actor, { ...input, kind: "unpaid", version: entry.version }, entry.id);
    expect(state.sheets[0].entries[0].category).toBe("unpaid_timeoff");
    expect(state.snapshots["2026-09-16"].originalHours).toBe(8);
    await removeTimeOff(actor, entry.id, edited.version);
    expect(state.days).toHaveLength(0);
    expect(state.entries[0].deletedAt).toBeInstanceOf(Date);
    expect(state.sheets[0].entries.map((e: any) => e.hours)).toEqual([8, 8]);
    expect(state.sheets[0].entries.map((e: any) => e.projectOptionId)).toEqual(["default-project", "default-project"]);
    expect(Object.keys(state.snapshots)).toHaveLength(0);
  });
  it("rejects overlap and stale edits without changing saved state", async () => {
    const entry = await saveTimeOff(actor, input);
    await expect(saveTimeOff(actor, input)).rejects.toMatchObject({ status: 409 });
    await expect(saveTimeOff(actor, { ...input, kind: "unpaid", version: 999 }, entry.id)).rejects.toMatchObject({ status: 409 });
    expect(state.entries).toHaveLength(1); expect(state.entries[0].kind).toBe("paid");
  });
  it.each([
    { startDate: "2026-09-16", endDate: "2026-09-16", kind: "paid" },
    { startDate: "2026-09-16", endDate: "2026-09-16", kind: "unpaid" },
    { startDate: "2026-09-15", endDate: "2026-09-16", kind: "paid" },
    { startDate: "2026-09-17", endDate: "2026-09-18", kind: "paid" },
    { startDate: "2026-09-14", endDate: "2026-09-18", kind: "paid" },
  ])("rejects every overlapping range without charging the allowance again: %j", async (duplicate) => {
    await saveTimeOff(actor, input);
    const before = structuredClone(state);
    await expect(saveTimeOff(actor, duplicate)).rejects.toMatchObject({ status: 409 });
    expect(state).toEqual(before);
  });
  it("blocks overlaps in date previews, excluding only the employee's own edited entry", async () => {
    const entry = await saveTimeOff(actor, input);
    await expect(previewEmployeeTimeOff(actor.id, input.startDate, input.endDate)).rejects.toMatchObject({ status: 409 });
    await expect(previewEmployeeTimeOff(actor.id, input.startDate, input.endDate, entry.id)).resolves.toEqual({ count: 2 });
    await expect(previewEmployeeTimeOff("other", input.startDate, input.endDate, entry.id)).rejects.toMatchObject({ status: 404 });
    await expect(previewEmployeeTimeOff("other", input.startDate, input.endDate)).resolves.toEqual({ count: 2 });
  });
  it("keeps saved dates available for note edits even when the holiday service is offline", async () => {
    const entry = await saveTimeOff(actor, input);
    h.holidays.mockRejectedValue(new Error("Offline"));
    await expect(previewEmployeeTimeOff(actor.id, input.startDate, input.endDate, entry.id)).resolves.toEqual({ count: 2 });
    await expect(saveTimeOff(actor, { ...input, note: "Changed note", version: entry.version }, entry.id)).resolves.toMatchObject({ version: 2 });
  });
  it("blocks moving one saved entry onto another and keeps both records intact", async () => {
    const first = await saveTimeOff(actor, { ...input, endDate: input.startDate });
    const second = await saveTimeOff(actor, { ...input, startDate: input.endDate });
    const before = structuredClone(state);
    await expect(saveTimeOff(actor, { ...input, version: second.version }, second.id)).rejects.toMatchObject({ status: 409 });
    expect(state).toEqual(before);
    await saveTimeOff(actor, { ...input, endDate: input.startDate, version: first.version }, first.id);
    expect(state.days).toHaveLength(2);
  });
  it("allows recording a date again after its previous entry was removed", async () => {
    const entry = await saveTimeOff(actor, input);
    await removeTimeOff(actor, entry.id, entry.version);
    await saveTimeOff(actor, input);
    expect(state.days).toHaveLength(2);
    expect(state.entries.filter((entry: any) => !entry.deletedAt)).toHaveLength(1);
  });
  it("rolls back the entire entry if the database duplicate-date constraint fires", async () => {
    tx.timeOffDay.createMany.mockRejectedValue({ code: "P2002" });
    await expect(saveTimeOff(actor, input)).rejects.toMatchObject({ code: "P2002" });
    expect(state.days).toHaveLength(0); expect(state.entries).toHaveLength(0); expect(state.audits).toHaveLength(0);
  });
  it("rechecks overlaps after a concurrent transaction must be retried", async () => {
    await saveTimeOff(actor, input);
    h.db.$transaction.mockRejectedValueOnce({ code: "P2034" });
    await expect(saveTimeOff(actor, input)).rejects.toMatchObject({ status: 409 });
    expect(state.entries).toHaveLength(1); expect(state.days).toHaveLength(2);
  });
  it("cannot edit or remove another employee's record, even as admin", async () => {
    const entry = await saveTimeOff(actor, input);
    const other = { ...actor, id: "other", role: "admin" };
    await expect(saveTimeOff(other, { ...input, version: entry.version }, entry.id)).rejects.toMatchObject({ status: 404 });
    await expect(removeTimeOff(other, entry.id, entry.version)).rejects.toMatchObject({ status: 404 });
  });
  it("rolls back the ledger if synchronization or audit persistence fails", async () => {
    tx.auditLog.create.mockRejectedValue(new Error("Storage unavailable"));
    await expect(saveTimeOff(actor, input)).rejects.toThrow("Storage unavailable");
    expect(state.entries).toHaveLength(0); expect(state.days).toHaveLength(0);
    expect(state.sheets[0].entries[0].hours).toBe(8);
  });
  it("restores on disabling sync and reapplies on enabling", async () => {
    await saveTimeOff(actor, input);
    await setTimeOffSync(actor, false);
    expect(state.enabled).toBe(false); expect(state.sheets[0].entries[0].hours).toBe(8);
    expect(state.entries).toHaveLength(1);
    await setTimeOffSync(actor, true);
    expect(state.sheets[0].entries[0].hours).toBe(0);
  });
  it("keeps locked sheets intact while retaining recorded vacation", async () => {
    state.sheets[0].lockedAt = new Date();
    const result = await saveTimeOff(actor, input);
    expect(state.days).toHaveLength(2); expect(state.sheets[0].entries[0].hours).toBe(8);
    expect(result.sync.issues).toHaveLength(1);
  });
  it("allows an explicit admin repair of closed months while respecting locked sheets", async () => {
    state.sheets.push({ ...sheet([], "later-1"), month: 10 }, { ...sheet([], "later-2"), month: 11 });
    const result = await saveTimeOff(actor, input);
    expect(result.sync.issues[0].reason).toContain("Closed");
    await expect(retryEmployeeTimeOffSync(actor, actor.id)).rejects.toMatchObject({ status: 403 });
    state.sheets[0].lockedAt = new Date();
    await retryEmployeeTimeOffSync({ ...actor, role: "admin" }, actor.id);
    expect(state.sheets[0].entries[0].hours).toBe(8);
    state.sheets[0].lockedAt = null;
    await retryEmployeeTimeOffSync({ ...actor, role: "admin" }, actor.id);
    expect(state.sheets[0].entries[0]).toMatchObject({ hours: 0, category: "timeoff", projectOptionId: null });
    expect(state.audits.at(-1).action).toBe("timeoff.admin_sync");
  });
  it("queues future time off and applies it when a matching sheet is created", async () => {
    state.sheets = [];
    const result = await saveTimeOff(actor, input);
    expect(result.sync.waitingDays).toBe(2);
    state.sheets.push(sheet([day("2026-09-16")]));
    await withEmployeeTransaction(actor.id, (transaction) => synchronizeTimeOff(transaction, actor.id));
    expect(state.sheets[0].entries[0].category).toBe("timeoff");
  });
  it.each(["paid", "unpaid"])("Fill every day with this project skips existing %s leave when creating a sheet", async (kind) => {
    state.sheets = [];
    await saveTimeOff(actor, { ...input, kind });
    await createTimesheet({ userId: actor.id, clientId: "client", month: 9, year: 2026,
      showProjectColumn: true, showCommentColumn: false, showProjectBreakdown: false, defaultProjectOptionId: "chosen-project" });
    const days = state.sheets[0].entries;
    expect(days.find((entry: any) => entry.date === "2026-09-16")).toMatchObject({ hours: 0, projectOptionId: null, category: kind === "paid" ? "timeoff" : "unpaid_timeoff" });
    expect(days.find((entry: any) => entry.date === "2026-09-18")).toMatchObject({ hours: 8, projectOptionId: "chosen-project", category: "none" });
    expect(days.find((entry: any) => entry.date === "2026-09-19")).toMatchObject({ hours: 0, projectOptionId: null });
  });
  it("keeps the separate tracking mode when creating a sheet with sync off", async () => {
    state.sheets = []; state.enabled = false;
    await saveTimeOff(actor, input);
    await createTimesheet({ userId: actor.id, clientId: "client", month: 9, year: 2026,
      showProjectColumn: true, showCommentColumn: false, showProjectBreakdown: false, defaultProjectOptionId: "chosen-project" });
    expect(state.sheets[0].entries.find((entry: any) => entry.date === "2026-09-16")).toMatchObject({ hours: 8, projectOptionId: "chosen-project", category: "none" });
  });
  it("blocks day edits managed by timeoff, permits them when disabled", async () => {
    await saveTimeOff(actor, input);
    await expect(assertNotTimeOffManaged(tx, actor.id, "sheet", ["2026-09-16"])).rejects.toMatchObject({ status: 409 });
    await setTimeOffSync(actor, false);
    await expect(assertNotTimeOffManaged(tx, actor.id, "sheet", ["2026-09-16"])).resolves.toBeUndefined();
  });
  it("fails clearly when holidays are unavailable without recording anything", async () => {
    h.holidays.mockRejectedValue(new Error("Offline"));
    await expect(saveTimeOff(actor, input)).rejects.toMatchObject({ status: 503 });
    expect(state.entries).toHaveLength(0);
  });
  it("refuses weekend-only leave", async () => {
    await expect(saveTimeOff(actor, { ...input, startDate: "2026-09-19", endDate: "2026-09-20" })).rejects.toThrow("no working days");
  });
  it("restricts allowances to admins and checks version before updating", async () => {
    await expect(saveAllowance(actor, actor.id, { year: 2026, days: 30, version: 0 })).rejects.toMatchObject({ status: 403 });
    const admin = { ...actor, role: "admin" };
    await saveAllowance(admin, actor.id, { year: 2026, days: 30, version: 0 });
    await expect(saveAllowance(admin, actor.id, { year: 2026, days: 20, version: 0 })).rejects.toMatchObject({ status: 409 });
    expect(state.allowance.days).toBe(30);
  });
  it("keeps previous snapshots when an externally changed entry needs review", async () => {
    const entry = await saveTimeOff(actor, input);
    state.sheets[0].entries[0].hours = 4;
    const result = await removeTimeOff(actor, entry.id, entry.version);
    expect(state.sheets[0].entries[0].hours).toBe(4);
    expect(result.sync.issues).toHaveLength(1);
    expect(state.snapshots["2026-09-16"].originalHours).toBe(8);
  });
});

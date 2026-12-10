// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: {} as Record<string, any>, editable: vi.fn(), guard: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.db }));
vi.mock("@/lib/auth", () => ({ requireApprovedUser: h.auth, AuthError: class extends Error {} }));
vi.mock("@/lib/audit", () => ({ isForeignEdit: () => false, recordAudit: vi.fn() }));
vi.mock("@/lib/timesheets", () => ({ canEditTimesheet: h.editable, CATEGORIES: ["none", "timeoff", "unpaid_timeoff", "holiday", "other"] }));
vi.mock("@/lib/timeoff", () => ({ assertNotTimeOffManaged: h.guard, withEmployeeTransaction: async (_id: string, run: any) => run(h.db) }));
import { PATCH as bulk } from "@/app/api/timesheets/[id]/entries/bulk/route";
import { PATCH as single } from "@/app/api/timesheets/[id]/entries/route";
import { TimeOffError } from "@/lib/timeoff-rules";

let rows: any[];
const context = { params: Promise.resolve({ id: "sheet" }) };
const request = (body: unknown) => new Request("http://localhost/api/timesheets/sheet/entries", { method: "PATCH", body: JSON.stringify(body) });
beforeEach(() => {
  vi.resetAllMocks(); h.auth.mockResolvedValue({ id: "employee" }); h.editable.mockResolvedValue(true);
  rows = [
    { id: "1", date: "2026-09-16", hours: 0, category: "timeoff", projectOptionId: null, comment: null, timeOffSync: {} },
    { id: "2", date: "2026-09-17", hours: 0, category: "unpaid_timeoff", projectOptionId: null, comment: null, timeOffSync: {} },
    { id: "3", date: "2026-09-18", hours: 8, category: "none", projectOptionId: null, comment: null, timeOffSync: null },
  ];
  const sheet = { id: "sheet", userId: "employee", lockedAt: null };
  Object.assign(h.db, {
    timesheet: { findUnique: vi.fn(async () => sheet), findUniqueOrThrow: vi.fn(async () => sheet) },
    user: { findUniqueOrThrow: vi.fn(async () => ({ timeOffSyncEnabled: true })) },
    projectOption: { findMany: vi.fn(async () => [{ id: "project" }]), findFirst: vi.fn(async () => ({ id: "project" })) },
    timeOffDay: { findMany: vi.fn(async () => []) },
    dayEntry: {
      findMany: vi.fn(async () => rows), findUnique: vi.fn(async () => rows[0]), findUniqueOrThrow: vi.fn(async () => rows[0]),
      updateMany: vi.fn(async ({ where, data }: any) => Object.assign(rows.find((row) => row.date === where.date), data)),
      update: vi.fn(async ({ where, data }: any) => Object.assign(rows.find((row) => row.id === where.id), data)),
    },
  });
});

describe("automatic timesheet fills protect time off on the server", () => {
  it.each([{ projectOptionId: "project" }, { hours: 8 }, { category: "none", hours: 8, projectOptionId: "project" }])("fills working days while skipping both leave types: %j", async (patch) => {
    const res = await bulk(request({ entries: rows.map((row) => ({ date: row.date, ...patch })) }), context);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ updated: 1, skippedDates: ["2026-09-16", "2026-09-17"] });
    expect(rows.slice(0, 2).map((row) => [row.hours, row.category, row.projectOptionId])).toEqual([[0, "timeoff", null], [0, "unpaid_timeoff", null]]);
    expect(rows[2]).toMatchObject(patch);
  });
  it("also skips manual leave categories without a sync snapshot", async () => {
    rows[0].timeOffSync = null; rows[1].timeOffSync = null;
    const response = await bulk(request({ entries: rows.map((row) => ({ date: row.date, projectOptionId: "project" })) }), context);
    expect((await response.json()).updated).toBe(1);
  });
  it("protects newly recorded leave even before a snapshot/category reaches the browser", async () => {
    h.db.timeOffDay.findMany.mockResolvedValue([{ date: "2026-09-18" }]);
    const response = await bulk(request({ entries: [{ date: "2026-09-18", projectOptionId: "project" }] }), context);
    expect(await response.json()).toMatchObject({ updated: 0, entries: [{ date: "2026-09-18", timeOffManaged: true, projectOptionId: null }] });
    expect(h.db.dayEntry.updateMany).not.toHaveBeenCalled();
  });
  it("undo also cannot overwrite synchronized leave", async () => {
    const response = await bulk(request({ intent: "undo", entries: [{ date: rows[0].date, category: "none", hours: 8, projectOptionId: "project" }] }), context);
    expect((await response.json()).updated).toBe(0);
  });
  it("rechecks locks inside the transaction", async () => {
    h.editable.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await bulk(request({ entries: [{ date: rows[2].date, hours: 4 }] }), context)).status).toBe(403);
    expect(h.db.dayEntry.updateMany).not.toHaveBeenCalled();
  });
  it("blocks single project edits as well as hours/category edits", async () => {
    h.guard.mockRejectedValue(new TimeOffError("Managed by Timeoff", 409));
    expect((await single(request({ date: rows[0].date, projectOptionId: "project" }), context)).status).toBe(409);
    expect(h.guard).toHaveBeenCalledWith(h.db, "employee", "sheet", [rows[0].date]);
    expect(h.db.dayEntry.update).not.toHaveBeenCalled();
  });
});

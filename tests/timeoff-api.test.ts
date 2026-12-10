// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  approved: vi.fn(), admin: vi.fn(), save: vi.fn(), remove: vi.fn(), allowance: vi.fn(),
  personal: vi.fn(), team: vi.fn(), preview: vi.fn(), settings: vi.fn(), retry: vi.fn(), repair: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  requireApprovedUser: mocks.approved, requireAdmin: mocks.admin,
  AuthError: class AuthError extends Error { constructor(public status: number) { super("Denied"); } },
}));
vi.mock("@/lib/timeoff", () => ({
  saveTimeOff: mocks.save, removeTimeOff: mocks.remove, saveAllowance: mocks.allowance,
  getPersonalTimeOff: mocks.personal, getTeamTimeOff: mocks.team, previewEmployeeTimeOff: mocks.preview,
  setTimeOffSync: mocks.settings, retryTimeOffSync: mocks.retry, retryEmployeeTimeOffSync: mocks.repair,
}));
import { AuthError } from "@/lib/auth";
import { POST, GET } from "@/app/api/timeoff/route";
import { PATCH, DELETE } from "@/app/api/timeoff/[id]/route";
import { PATCH as allowancePatch, GET as employeeRead } from "@/app/api/admin/timeoff/[id]/route";
import { GET as teamRead } from "@/app/api/admin/timeoff/route";
import { PATCH as settingsPatch } from "@/app/api/timeoff/settings/route";
import { POST as repair } from "@/app/api/admin/timeoff/[id]/sync/route";
import { GET as previewRead } from "@/app/api/timeoff/preview/route";
import { TimeOffError } from "@/lib/timeoff-rules";

const actor = { id: "employee-1", role: "developer" };
const body = { startDate: "2026-09-16", endDate: "2026-09-18", kind: "paid", userId: "someone-else" };
const req = (method: string, data: unknown) => new Request("http://localhost/api/timeoff", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
const ctx = { params: Promise.resolve({ id: "record-1" }) };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.approved.mockResolvedValue(actor); mocks.admin.mockRejectedValue(new AuthError(403));
  mocks.save.mockResolvedValue({ id: "saved" }); mocks.remove.mockResolvedValue({});
  mocks.personal.mockResolvedValue({ year: 2026 }); mocks.settings.mockResolvedValue({});
});

describe("Timeoff API permissions", () => {
  it("takes identity from the signed-in user, never a posted employee id", async () => {
    expect((await POST(req("POST", body))).status).toBe(201);
    expect(mocks.save).toHaveBeenCalledWith(actor, body);
  });
  it("scopes editing and removal to the authenticated actor", async () => {
    await PATCH(req("PATCH", body), ctx); await DELETE(req("DELETE", { version: 2 }), ctx);
    expect(mocks.save).toHaveBeenCalledWith(actor, body, "record-1");
    expect(mocks.remove).toHaveBeenCalledWith(actor, "record-1", 2);
  });
  it.each([401, 403])("rejects unauthenticated/unapproved access (%s) before reads or writes", async (status) => {
    mocks.approved.mockRejectedValue(new AuthError(status));
    expect((await GET(new Request("http://localhost/api/timeoff?year=2026"))).status).toBe(status);
    expect((await POST(req("POST", body))).status).toBe(status);
    expect(mocks.personal).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
  });
  it("blocks employee access to team data, another employee's details and allowances", async () => {
    expect((await teamRead(new Request("http://localhost/api/admin/timeoff"))).status).toBe(403);
    expect((await employeeRead(new Request("http://localhost/api/admin/timeoff/other"), ctx)).status).toBe(403);
    expect((await allowancePatch(req("PATCH", { days: 30, year: 2026, version: 0 }), ctx)).status).toBe(403);
    expect(mocks.allowance).not.toHaveBeenCalled(); expect(mocks.team).not.toHaveBeenCalled();
  });
  it("lets admins update an explicit annual allowance", async () => {
    const admin = { id: "admin", role: "admin" }; mocks.admin.mockResolvedValue(admin); mocks.allowance.mockResolvedValue({ days: 30 });
    const data = { days: 30, year: 2026, version: 0 };
    expect((await allowancePatch(req("PATCH", data), ctx)).status).toBe(200);
    expect(mocks.allowance).toHaveBeenCalledWith(admin, "record-1", data);
  });
  it("limits the sync setting to the authenticated account", async () => {
    await settingsPatch(req("PATCH", { enabled: false, userId: "other" }));
    expect(mocks.settings).toHaveBeenCalledWith(actor, false);
  });
  it("scopes overlap previews to the signed-in user and returns a conflict", async () => {
    mocks.preview.mockRejectedValue(new TimeOffError("You already have time off on this day.", 409));
    const response = await previewRead(new Request("http://localhost/api/timeoff/preview?startDate=2026-09-16&endDate=2026-09-16&entryId=own-entry&userId=someone-else"));
    expect(response.status).toBe(409);
    expect(mocks.preview).toHaveBeenCalledWith(actor.id, "2026-09-16", "2026-09-16", "own-entry");
  });
  it("requires admin access for historical timesheet repair", async () => {
    expect((await repair(req("POST", {}), ctx)).status).toBe(403);
    expect(mocks.repair).not.toHaveBeenCalled();
    const admin = { id: "admin", role: "admin" };
    mocks.admin.mockResolvedValue(admin); mocks.repair.mockResolvedValue({ sync: {} });
    expect((await repair(req("POST", {}), ctx)).status).toBe(200);
    expect(mocks.repair).toHaveBeenCalledWith(admin, "record-1");
  });
  it.each([[], null, "invalid"])("rejects malformed form bodies", async (data) => {
    expect((await POST(req("POST", data))).status).toBe(400);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

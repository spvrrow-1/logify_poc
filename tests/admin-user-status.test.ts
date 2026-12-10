// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  admin: vi.fn(),
  revoke: vi.fn(),
  audit: vi.fn(),
  user: { findUnique: vi.fn(), update: vi.fn(), count: vi.fn() },
}));
vi.mock("@/lib/auth", () => ({
  requireAdmin: h.admin,
  revokeUserSessions: h.revoke,
  AuthError: class AuthError extends Error {
    constructor(public status: number) {
      super("Denied");
    }
  },
}));
vi.mock("@/lib/db", () => ({ prisma: { user: h.user } }));
vi.mock("@/lib/audit", () => ({ recordAudit: h.audit }));

import { AuthError } from "@/lib/auth";
import { PATCH } from "@/app/api/admin/users/[id]/route";

const ctx = { params: Promise.resolve({ id: "target" }) };
const patch = (body: unknown) =>
  PATCH(new Request("http://localhost/api/admin/users/target", { method: "PATCH", body: JSON.stringify(body) }), ctx);

beforeEach(() => {
  vi.resetAllMocks();
  h.admin.mockResolvedValue({ id: "admin", firstName: "Erika", lastName: "Mustermann" });
  h.user.count.mockResolvedValue(1);
});

const STATUSES = ["pending", "approved", "rejected"];

describe("status changes end the person's sessions when access is taken away", () => {
  it.each(STATUSES.flatMap((from) => STATUSES.map((to) => [from, to])))("%s -> %s", async (from, to) => {
    h.user.findUnique.mockResolvedValue({ id: "target", firstName: "Max", lastName: "Mustermann", role: "developer", status: from });
    const res = await patch({ status: to });
    expect(res.status).toBe(200);
    const shouldRevoke = from !== to && to !== "approved";
    if (shouldRevoke) expect(h.revoke).toHaveBeenCalledWith("target");
    else expect(h.revoke).not.toHaveBeenCalled();
  });

  it("a rename alone keeps the sessions", async () => {
    h.user.findUnique.mockResolvedValue({ id: "target", firstName: "Max", lastName: "Mustermann", role: "developer", status: "approved" });
    await patch({ firstName: "Maximilian" });
    expect(h.revoke).not.toHaveBeenCalled();
  });

  it("a refused change keeps the sessions", async () => {
    h.user.findUnique.mockResolvedValue({ id: "target", firstName: "E", lastName: "M", role: "admin", status: "approved" });
    h.user.count.mockResolvedValue(0);
    expect((await patch({ status: "rejected" })).status).toBe(409);
    expect(h.revoke).not.toHaveBeenCalled();
  });

  it("a role change through the API is still refused", async () => {
    h.user.findUnique.mockResolvedValue({ id: "target", role: "developer", status: "approved" });
    expect((await patch({ role: "admin" })).status).toBe(409);
    expect(h.user.update).not.toHaveBeenCalled();
  });

  it.each(["superadmin", "", 1, null])("an invalid status %j is refused", async (status) => {
    h.user.findUnique.mockResolvedValue({ id: "target", role: "developer", status: "approved" });
    expect((await patch({ status })).status).toBe(400);
    expect(h.revoke).not.toHaveBeenCalled();
  });

  it("non-admins cannot change anything", async () => {
    h.admin.mockRejectedValue(new AuthError(403));
    expect((await patch({ status: "rejected" })).status).toBe(403);
    expect(h.user.update).not.toHaveBeenCalled();
    expect(h.revoke).not.toHaveBeenCalled();
  });
});

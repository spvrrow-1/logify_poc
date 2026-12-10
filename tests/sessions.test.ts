// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  set: vi.fn(),
  session: { create: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.jar.has(name) ? { value: h.jar.get(name) } : undefined),
    set: (name: string, value: string, opts: unknown) => {
      h.jar.set(name, value);
      h.set(name, value, opts);
    },
    delete: (name: string) => h.jar.delete(name),
  }),
}));
vi.mock("@/lib/db", () => ({ prisma: { session: h.session } }));

import {
  AuthError,
  createSession,
  destroySession,
  getCurrentUser,
  requireAdmin,
  requireApprovedUser,
  revokeUserSessions,
  SESSION_COOKIE,
  SESSION_HOURS,
} from "@/lib/auth";

const HOUR = 60 * 60 * 1000;
const user = (extra: Record<string, unknown> = {}) => ({
  id: "u1", email: "a@example.com", role: "developer", status: "approved", nameConfirmed: true, ...extra,
});

function signedIn(u: Record<string, unknown>, expiresAt = new Date(Date.now() + HOUR)) {
  h.jar.set(SESSION_COOKIE, "t".repeat(64));
  h.session.findUnique.mockResolvedValue({ token: "t".repeat(64), userId: u.id, expiresAt, user: u });
}

beforeEach(() => {
  h.jar.clear();
  vi.resetAllMocks();
  h.session.deleteMany.mockResolvedValue({ count: 0 });
});
afterEach(() => vi.unstubAllEnvs());

describe("session length", () => {
  it("is one working day", () => {
    expect(SESSION_HOURS).toBe(12);
  });

  it("createSession stores a random 64-hex token that expires in 12 hours", async () => {
    const before = Date.now();
    await createSession("u1");
    const { data } = h.session.create.mock.calls[0][0];
    expect(data.userId).toBe("u1");
    expect(data.token).toMatch(/^[0-9a-f]{64}$/);
    const ms = data.expiresAt.getTime() - before;
    expect(ms).toBeGreaterThanOrEqual(12 * HOUR - 50);
    expect(ms).toBeLessThanOrEqual(12 * HOUR + 1000);
  });

  it("tokens do not repeat", async () => {
    for (let i = 0; i < 200; i++) await createSession("u1");
    const tokens = new Set(h.session.create.mock.calls.map((c) => c[0].data.token));
    expect(tokens.size).toBe(200);
  });

  it.each([
    ["outside the demo", "false", true],
    ["in the demo", "true", false],
  ])("cookie is httpOnly, SameSite=Lax and Secure %s", async (_name, demo, secure) => {
    vi.stubEnv("DEMO_MODE", demo);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("AZURE_AD_TENANT_ID", "");
    await createSession("u1");
    const [name, , opts] = h.set.mock.calls[0];
    expect(name).toBe(SESSION_COOKIE);
    expect(opts).toMatchObject({ httpOnly: true, sameSite: "lax", secure, path: "/" });
    expect(opts.expires).toEqual(h.session.create.mock.calls[0][0].data.expiresAt);
  });
});

describe("getCurrentUser", () => {
  it("returns null without a cookie and asks the database nothing", async () => {
    expect(await getCurrentUser()).toBeNull();
    expect(h.session.findUnique).not.toHaveBeenCalled();
  });

  it("returns null for an unknown token", async () => {
    h.jar.set(SESSION_COOKIE, "nope");
    h.session.findUnique.mockResolvedValue(null);
    expect(await getCurrentUser()).toBeNull();
  });

  it("returns the user of a valid session", async () => {
    signedIn(user());
    expect(await getCurrentUser()).toMatchObject({ id: "u1" });
    expect(h.session.deleteMany).not.toHaveBeenCalled();
  });

  it.each([0, 1, 1000, HOUR, 24 * HOUR, 30 * 24 * HOUR])("treats a session that expired %i ms ago as gone and deletes it", async (ago) => {
    signedIn(user(), new Date(Date.now() - ago));
    expect(await getCurrentUser()).toBeNull();
    expect(h.session.deleteMany).toHaveBeenCalledWith({ where: { token: "t".repeat(64) } });
  });

  it("expired sessions never yield a user (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 400 * 24 * 3600 }), async (secondsAgo) => {
        signedIn(user(), new Date(Date.now() - secondsAgo * 1000));
        expect(await getCurrentUser()).toBeNull();
      }),
      { numRuns: 100 }
    );
  });
});

describe("role and status are read from the database on every request", () => {
  it.each([
    ["pending", 403],
    ["rejected", 403],
    ["anything-else", 403],
  ])("status %s -> %i", async (status, code) => {
    signedIn(user({ status }));
    await expect(requireApprovedUser()).rejects.toMatchObject({ status: code });
  });

  it("an unconfirmed name -> 403", async () => {
    signedIn(user({ nameConfirmed: false }));
    await expect(requireApprovedUser()).rejects.toMatchObject({ status: 403 });
  });

  it("no session -> 401", async () => {
    await expect(requireApprovedUser()).rejects.toBeInstanceOf(AuthError);
    await expect(requireApprovedUser()).rejects.toMatchObject({ status: 401 });
  });

  it.each([
    ["admin", true],
    ["developer", false],
    ["Admin", false],
    ["", false],
  ])("requireAdmin with role %j -> allowed %s", async (role, allowed) => {
    signedIn(user({ role }));
    if (allowed) await expect(requireAdmin()).resolves.toMatchObject({ role });
    else await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
  });

  it("a demotion in the database applies to the very next request", async () => {
    signedIn(user({ role: "admin" }));
    await expect(requireAdmin()).resolves.toBeTruthy();
    signedIn(user({ role: "developer" }));
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
  });

  it("a deactivation in the database applies to the very next request", async () => {
    signedIn(user());
    await expect(requireApprovedUser()).resolves.toBeTruthy();
    signedIn(user({ status: "rejected" }));
    await expect(requireApprovedUser()).rejects.toMatchObject({ status: 403 });
  });

  it("each request reads the session row again", async () => {
    signedIn(user());
    await requireApprovedUser();
    await requireApprovedUser();
    await requireAdmin().catch(() => {});
    expect(h.session.findUnique).toHaveBeenCalledTimes(3);
  });
});

describe("ending sessions", () => {
  it("revokeUserSessions deletes every session of the user", async () => {
    h.session.deleteMany.mockResolvedValue({ count: 3 });
    expect(await revokeUserSessions("u1")).toBe(3);
    expect(h.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
  });

  it("destroySession deletes the row and the cookie", async () => {
    h.jar.set(SESSION_COOKIE, "abc");
    await destroySession();
    expect(h.session.deleteMany).toHaveBeenCalledWith({ where: { token: "abc" } });
    expect(h.jar.has(SESSION_COOKIE)).toBe(false);
  });

  it("destroySession without a cookie does nothing", async () => {
    await destroySession();
    expect(h.session.deleteMany).not.toHaveBeenCalled();
  });
});

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  set: vi.fn(),
  db: {} as Record<string, any>,
  createSession: vi.fn(),
  revoke: vi.fn(),
  audit: vi.fn(),
  keys: null as any,
  remoteCalls: [] as string[],
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.jar.has(name) ? { value: h.jar.get(name) } : undefined),
    set: (name: string, value: string, opts: unknown) => h.set(name, value, opts),
    delete: (name: string) => h.jar.delete(name),
  }),
}));
vi.mock("@/lib/db", () => ({ prisma: h.db }));
vi.mock("@/lib/auth", () => ({ createSession: h.createSession, revokeUserSessions: h.revoke }));
vi.mock("@/lib/audit", () => ({ recordAudit: h.audit }));
vi.mock("jose", async (original) => {
  const real = await original<typeof import("jose")>();
  return {
    ...real,
    createRemoteJWKSet: (url: URL) => {
      h.remoteCalls.push(url.toString());
      return (...args: Parameters<ReturnType<typeof real.createLocalJWKSet>>) => h.keys(...args);
    },
  };
});

import { GET as start } from "@/app/api/auth/microsoft/route";
import { GET as callback } from "@/app/api/auth/microsoft/callback/route";
import { OAUTH_COOKIE } from "@/lib/entra";
import { entraIssuer } from "@/lib/idToken";

const TENANT = "11111111-2222-3333-4444-555555555555";
const CLIENT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const ADMIN_GROUP = "0d0d0d0d-0000-0000-0000-000000000001";
const BASE = "http://localhost:3000";

let privateKey: CryptoKey;
let foreignKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  foreignKey = (await generateKeyPair("RS256", { extractable: true })).privateKey;
  privateKey = pair.privateKey;
  const pub: JWK = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" };
  h.keys = createLocalJWKSet({ keys: [pub] });
});

const now = () => Math.floor(Date.now() / 1000);
function claims(extra: Record<string, unknown> = {}) {
  return {
    iss: entraIssuer(TENANT), aud: CLIENT, tid: TENANT, nonce: "nonce-1", iat: now(), exp: now() + 3600,
    email: "Max.Mustermann@Example.com", given_name: "Max", family_name: "Mustermann", ...extra,
  };
}
const sign = (c: Record<string, unknown>, key = privateKey) =>
  new SignJWT(c as never).setProtectedHeader({ alg: "RS256", kid: "k1" }).sign(key);

let fetchMock: ReturnType<typeof vi.fn>;
function tokenResponse(idToken: unknown, ok = true) {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ id_token: idToken }), { status: ok ? 200 : 400, headers: { "content-type": "application/json" } })
  );
}

function entraEnv() {
  vi.stubEnv("AZURE_AD_TENANT_ID", TENANT);
  vi.stubEnv("AZURE_AD_CLIENT_ID", CLIENT);
  vi.stubEnv("AZURE_AD_CLIENT_SECRET", "secret-value");
  vi.stubEnv("AZURE_AD_ADMIN_GROUP_ID", ADMIN_GROUP);
  vi.stubEnv("AZURE_AD_REDIRECT_URI", "");
}

function saveOauthCookie(value: Record<string, unknown> | string = { state: "state-1", verifier: "verifier-1", nonce: "nonce-1" }) {
  h.jar.set(OAUTH_COOKIE, typeof value === "string" ? value : JSON.stringify(value));
}

const cb = (query = "code=code-1&state=state-1") => callback(new Request(`${BASE}/api/auth/microsoft/callback?${query}`));
const location = (res: Response) => new URL(res.headers.get("location")!).pathname + new URL(res.headers.get("location")!).search;

beforeEach(() => {
  h.jar.clear();
  h.remoteCalls.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  h.createSession.mockReset();
  h.revoke.mockReset();
  h.audit.mockReset();
  Object.assign(h.db, {
    user: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => ({ id: "new-user", ...data })),
      update: vi.fn(async ({ where, data }: any) => ({ id: where.id, firstName: "Max", lastName: "Mustermann", ...data })),
    },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("sign-in start", () => {
  it("sends a nonce and PKCE challenge and stores both in the cookie", async () => {
    entraEnv();
    const res = await start(new Request(`${BASE}/api/auth/microsoft`));
    const url = new URL(res.headers.get("location")!);
    expect(url.origin).toBe("https://login.microsoftonline.com");
    const nonce = url.searchParams.get("nonce");
    expect(nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const [name, value, opts] = h.set.mock.calls.at(-1)!;
    expect(name).toBe(OAUTH_COOKIE);
    const saved = JSON.parse(value);
    expect(saved.nonce).toBe(nonce);
    expect(saved.state).toBe(url.searchParams.get("state"));
    expect(opts).toMatchObject({ httpOnly: true, sameSite: "lax", maxAge: 600 });
  });

  it("uses a new nonce for every attempt", async () => {
    entraEnv();
    const a = new URL((await start(new Request(`${BASE}/api/auth/microsoft`))).headers.get("location")!).searchParams.get("nonce");
    const b = new URL((await start(new Request(`${BASE}/api/auth/microsoft`))).headers.get("location")!).searchParams.get("nonce");
    expect(a).not.toBe(b);
  });

  it("does nothing external without Entra configuration (demo)", async () => {
    vi.stubEnv("AZURE_AD_TENANT_ID", "");
    const res = await start(new Request(`${BASE}/api/auth/microsoft`));
    expect(location(res)).toBe("/login?error=sso-not-configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("callback without Entra configuration (demo mode)", () => {
  it("redirects with sso-not-configured and makes no network call at all", async () => {
    vi.stubEnv("AZURE_AD_TENANT_ID", "");
    vi.stubEnv("AZURE_AD_CLIENT_ID", "");
    vi.stubEnv("AZURE_AD_CLIENT_SECRET", "");
    vi.stubEnv("DEMO_MODE", "true");
    saveOauthCookie();
    const res = await cb();
    expect(location(res)).toBe("/login?error=sso-not-configured");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(h.remoteCalls).toEqual([]);
    expect(h.createSession).not.toHaveBeenCalled();
  });
});

describe("callback with a valid, signed ID token", () => {
  beforeEach(() => entraEnv());

  it("creates a pending account and a session", async () => {
    saveOauthCookie();
    tokenResponse(await sign(claims()));
    const res = await cb();
    expect(location(res)).toBe("/");
    expect(h.db.user.create).toHaveBeenCalledWith({
      data: { email: "max.mustermann@example.com", firstName: "Max", lastName: "Mustermann", role: "developer", status: "pending" },
    });
    expect(h.createSession).toHaveBeenCalledWith("new-user");
    expect(h.revoke).not.toHaveBeenCalled();
  });

  it("fetches the keys of the configured tenant only", async () => {
    saveOauthCookie();
    tokenResponse(await sign(claims()));
    await cb();
    expect(h.remoteCalls.every((u) => u === `https://login.microsoftonline.com/${TENANT}/discovery/v2.0/keys`)).toBe(true);
  });

  it("makes a member of the admin group an approved admin", async () => {
    saveOauthCookie();
    tokenResponse(await sign(claims({ groups: [ADMIN_GROUP.toUpperCase()] })));
    await cb();
    expect(h.db.user.create.mock.calls[0][0].data).toMatchObject({ role: "admin", status: "approved" });
  });

  it.each([
    ["developer", "admin", [ADMIN_GROUP]],
    ["admin", "developer", []],
  ])("ends the old sessions when the role changes from %s to %s", async (before, after, groups) => {
    h.db.user.findUnique.mockResolvedValue({ id: "u1", email: "max.mustermann@example.com", role: before, status: "approved", firstName: "Max", lastName: "Mustermann" });
    saveOauthCookie();
    tokenResponse(await sign(claims({ groups })));
    await cb();
    expect(h.db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: expect.objectContaining({ role: after }) });
    expect(h.revoke).toHaveBeenCalledWith("u1");
    expect(h.revoke.mock.invocationCallOrder[0]).toBeLessThan(h.createSession.mock.invocationCallOrder[0]);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "user.role_sync" }));
  });

  it("keeps other sessions when the role is unchanged", async () => {
    h.db.user.findUnique.mockResolvedValue({ id: "u1", email: "max.mustermann@example.com", role: "developer", status: "approved" });
    saveOauthCookie();
    tokenResponse(await sign(claims()));
    await cb();
    expect(h.revoke).not.toHaveBeenCalled();
    expect(h.db.user.update).not.toHaveBeenCalled();
    expect(h.createSession).toHaveBeenCalledWith("u1");
  });

  it("sends the PKCE verifier to the token endpoint", async () => {
    saveOauthCookie();
    tokenResponse(await sign(claims()));
    await cb();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`);
    expect(new URLSearchParams(init.body).get("code_verifier")).toBe("verifier-1");
  });
});

describe("callback refuses", () => {
  beforeEach(() => entraEnv());

  const failCases: [string, () => Promise<void>, string?][] = [
    ["a missing OAuth cookie", async () => {}],
    ["a cookie that is not JSON", async () => saveOauthCookie("{not json")],
    ["a cookie without verifier", async () => saveOauthCookie({ state: "state-1", nonce: "nonce-1" })],
    ["a cookie without nonce (older sign-in)", async () => saveOauthCookie({ state: "state-1", verifier: "v" })],
    ["a state mismatch", async () => saveOauthCookie({ state: "other", verifier: "v", nonce: "nonce-1" })],
  ];

  it.each(failCases)("%s, before contacting Microsoft", async (_name, setup) => {
    await setup();
    tokenResponse(await sign(claims()));
    const res = await cb();
    expect(location(res)).toBe("/login?error=sso");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(h.createSession).not.toHaveBeenCalled();
  });

  it.each(["", "code=c", "state=state-1", "code=&state=state-1"])("an incomplete callback query %j", async (query) => {
    saveOauthCookie();
    expect(location(await cb(query))).toBe("/login?error=sso");
    expect(h.createSession).not.toHaveBeenCalled();
  });

  it("a failed token exchange", async () => {
    saveOauthCookie();
    fetchMock.mockResolvedValue(new Response("bad", { status: 400 }));
    expect(location(await cb())).toBe("/login?error=sso");
    expect(h.createSession).not.toHaveBeenCalled();
  });

  it("a token response that is not JSON", async () => {
    saveOauthCookie();
    fetchMock.mockResolvedValue(new Response("<html>", { status: 200 }));
    expect(location(await cb())).toBe("/login?error=sso");
  });

  it.each([null, 42, {}, ["a"]])("a token response with id_token %j", async (value) => {
    saveOauthCookie();
    tokenResponse(value);
    expect(location(await cb())).toBe("/login?error=sso");
    expect(h.createSession).not.toHaveBeenCalled();
  });

  const tokenCases: [string, () => Promise<string>][] = [
    ["a token signed with another key", () => sign(claims(), foreignKey)],
    ["a token for another app", () => sign(claims({ aud: "other-app" }))],
    ["a token from another tenant", () => sign(claims({ tid: "99999999-8888-7777-6666-555555555555" }))],
    ["a token from another issuer", () => sign(claims({ iss: "https://evil.example/v2.0" }))],
    ["an expired token", () => sign(claims({ exp: now() - 3600 }))],
    ["a token with another nonce", () => sign(claims({ nonce: "replayed" }))],
    ["a token without nonce", async () => { const c: Record<string, unknown> = claims(); delete c.nonce; return sign(c); }],
    ["an unsigned token", async () => {
      const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
      return `${enc({ alg: "none" })}.${enc(claims({ groups: [ADMIN_GROUP] }))}.`;
    }],
    ["a forged admin claim", async () => {
      const [head, , sig] = (await sign(claims())).split(".");
      return `${head}.${Buffer.from(JSON.stringify(claims({ groups: [ADMIN_GROUP] }))).toString("base64url")}.${sig}`;
    }],
  ];

  it.each(tokenCases)("%s", async (_name, make) => {
    saveOauthCookie();
    tokenResponse(await make());
    const res = await cb();
    expect(location(res)).toBe("/login?error=sso");
    expect(h.db.user.findUnique).not.toHaveBeenCalled();
    expect(h.db.user.create).not.toHaveBeenCalled();
    expect(h.createSession).not.toHaveBeenCalled();
  });

  it("a valid token without an e-mail address", async () => {
    saveOauthCookie();
    const c: Record<string, unknown> = claims();
    delete c.email;
    tokenResponse(await sign(c));
    expect(location(await cb())).toBe("/login?error=sso");
  });

  it("always clears the OAuth cookie", async () => {
    saveOauthCookie();
    tokenResponse(await sign(claims({ aud: "x" })));
    await cb();
    expect(h.jar.has(OAUTH_COOKIE)).toBe(false);
  });
});

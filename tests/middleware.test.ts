// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { config, middleware } from "@/middleware";
import { RATE_LIMITS, resetRateLimits } from "@/lib/rateLimit";
import { PAGES, READ_ENDPOINTS, WRITE_ENDPOINTS } from "./helpers/routes";

const BASE = "http://127.0.0.1:3000";
const SAME = { origin: BASE };

function request(method: string, path: string, headers: Record<string, string> = {}, cookie?: string) {
  const h = new Headers({ host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1", ...headers });
  if (cookie) h.set("cookie", `logify_session=${cookie}`);
  return new NextRequest(BASE + path, { method, headers: h });
}

const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";

beforeEach(() => resetRateLimits());

describe("CSRF check on every write endpoint", () => {
  const bad: [string, Record<string, string>][] = [
    ["foreign Origin", { origin: "https://evil.example" }],
    ["cross-site fetch", { "sec-fetch-site": "cross-site" }],
    ["no browser headers", {}],
    ["Origin null", { origin: "null" }],
  ];

  it.each(WRITE_ENDPOINTS.flatMap(([m, p]) => bad.map(([name, h]) => [m, p, name, h] as const)))(
    "%s %s refuses %s with 403",
    async (method, path, _name, headers) => {
      const res = middleware(request(method, path, headers));
      expect(res.status).toBe(403);
      expect(passed(res)).toBe(false);
      expect(await res.json()).toEqual({ error: "Cross-site request refused." });
    }
  );

  it.each(WRITE_ENDPOINTS)("%s %s passes a same-origin request", (method, path) => {
    expect(passed(middleware(request(method, path, SAME, "tok")))).toBe(true);
    expect(passed(middleware(request(method, path, { "sec-fetch-site": "same-origin" }, "tok")))).toBe(true);
  });

  it.each(READ_ENDPOINTS)("GET %s is not subject to the CSRF check", (path) => {
    expect(passed(middleware(request("GET", path, { "sec-fetch-site": "cross-site" })))).toBe(true);
  });

  it.each(PAGES)("page %s loads from a cross-site link", (path) => {
    expect(passed(middleware(request("GET", path, { "sec-fetch-site": "cross-site" })))).toBe(true);
  });
});

describe("rate limits", () => {
  it("sign-in: per IP, then 429 with Retry-After", async () => {
    const { limit } = RATE_LIMITS.auth;
    for (let i = 0; i < limit; i++) expect(passed(middleware(request("POST", "/api/auth/demo", SAME)))).toBe(true);
    const res = middleware(request("POST", "/api/auth/demo", SAME));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(res.headers.get("ratelimit-limit")).toBe(String(limit));
    expect((await res.json()).error).toMatch(/Too many requests/);
    // Another client IP is unaffected.
    expect(passed(middleware(request("POST", "/api/auth/demo", { ...SAME, "x-forwarded-for": "10.0.0.9" })))).toBe(true);
  });

  it("sign-in start and callback share the sign-in budget", () => {
    const { limit } = RATE_LIMITS.auth;
    for (let i = 0; i < limit; i++) middleware(request("GET", i % 2 ? "/api/auth/microsoft" : "/api/auth/microsoft/callback"));
    expect(middleware(request("GET", "/api/auth/microsoft")).status).toBe(429);
  });

  it("PDF export: per session", () => {
    const { limit } = RATE_LIMITS.pdf;
    for (let i = 0; i < limit; i++) expect(passed(middleware(request("GET", "/api/timesheets/s1/pdf", {}, "alice")))).toBe(true);
    expect(middleware(request("GET", "/api/timesheets/s1/pdf", {}, "alice")).status).toBe(429);
    expect(middleware(request("POST", "/api/admin/merge", SAME, "alice")).status).toBe(429);
    expect(passed(middleware(request("GET", "/api/timesheets/s1/pdf", {}, "bob")))).toBe(true);
  });

  it("writes: per session, shared across write endpoints", () => {
    const { limit } = RATE_LIMITS.write;
    const writes = WRITE_ENDPOINTS.filter(([, p]) => p !== "/api/auth/demo" && p !== "/api/admin/merge");
    for (let i = 0; i < limit; i++) {
      const [m, p] = writes[i % writes.length];
      expect(passed(middleware(request(m, p, SAME, "alice")))).toBe(true);
    }
    expect(middleware(request("PATCH", "/api/timesheets/s1/entries", SAME, "alice")).status).toBe(429);
    expect(passed(middleware(request("PATCH", "/api/timesheets/s1/entries", SAME, "bob")))).toBe(true);
  });

  it("a refused cross-site write does not use up the budget", () => {
    for (let i = 0; i < RATE_LIMITS.write.limit + 10; i++) middleware(request("POST", "/api/timesheets", { origin: "https://evil.example" }, "alice"));
    expect(passed(middleware(request("POST", "/api/timesheets", SAME, "alice")))).toBe(true);
  });

  it.each(PAGES)("page %s is never rate limited", (path) => {
    for (let i = 0; i < 50; i++) middleware(request("GET", path, {}, "alice"));
    expect(passed(middleware(request("GET", path, {}, "alice")))).toBe(true);
  });
});

describe("Content Security Policy", () => {
  it.each([...PAGES, ...READ_ENDPOINTS])("GET %s gets a policy with a fresh nonce", (path) => {
    const a = middleware(request("GET", path));
    const b = middleware(request("GET", path));
    const csp = a.headers.get("content-security-policy")!;
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(b.headers.get("content-security-policy")).not.toBe(csp);
    // Passed on to the page renderer, which puts the nonce on its scripts.
    expect(a.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(a.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
  });

  it("is not added to refused requests, which are JSON", () => {
    const res = middleware(request("POST", "/api/timesheets", { origin: "https://evil.example" }));
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
  });
});

describe("config", () => {
  it("runs in the Node.js runtime, so the counters live in the server process", () => {
    expect(config.runtime).toBe("nodejs");
  });

  const matcher = new RegExp("^" + config.matcher[0] + "$");
  it.each(["/", "/login", "/api/timesheets", "/api/timesheets/s1/pdf", "/admin/merge", "/icon.svg", "/favicon.ico"])("matches %s", (path) => {
    expect(matcher.test(path)).toBe(true);
  });
  it.each(["/_next/static/chunks/main.js", "/_next/image"])("skips %s", (path) => {
    expect(matcher.test(path)).toBe(false);
  });
});

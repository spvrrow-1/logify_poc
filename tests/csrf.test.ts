// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allowedHosts, checkCsrf, isUnsafeMethod } from "@/lib/csrf";

const HOST = "127.0.0.1:3000";

function req(method: string, headers: Record<string, string> = {}) {
  return { method, headers: new Headers({ host: HOST, ...headers }) };
}

const UNSAFE = ["POST", "PUT", "PATCH", "DELETE"];
const SAFE = ["GET", "HEAD", "OPTIONS"];

afterEach(() => vi.unstubAllEnvs());

describe("isUnsafeMethod", () => {
  it.each([...UNSAFE, ...UNSAFE.map((m) => m.toLowerCase())])("%s changes state", (m) => {
    expect(isUnsafeMethod(m)).toBe(true);
  });
  it.each([...SAFE, "TRACE", "CONNECT", "get"])("%s does not", (m) => {
    expect(isUnsafeMethod(m)).toBe(false);
  });
});

describe("safe methods are never blocked", () => {
  const headerSets: Record<string, string>[] = [
    {},
    { origin: "https://evil.example" },
    { "sec-fetch-site": "cross-site" },
    { origin: "null" },
    { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
  ];
  it.each(SAFE.flatMap((m) => headerSets.map((h) => [m, h] as const)))("%s with %j", (method, headers) => {
    expect(checkCsrf(req(method, headers)).ok).toBe(true);
  });
});

describe("writes from the app's own pages pass", () => {
  const accepted: [string, Record<string, string>][] = [
    ["matching Origin", { origin: `http://${HOST}` }],
    ["matching Origin over https", { origin: `https://${HOST}` }],
    ["matching Origin, upper case", { origin: `HTTP://${HOST.toUpperCase()}` }],
    ["matching Origin with trailing slash", { origin: `http://${HOST}/` }],
    ["Sec-Fetch-Site same-origin only", { "sec-fetch-site": "same-origin" }],
    ["Sec-Fetch-Site same-origin and Origin", { "sec-fetch-site": "same-origin", origin: `http://${HOST}` }],
    ["Sec-Fetch-Site in upper case", { "sec-fetch-site": "SAME-ORIGIN" }],
    ["Origin matching X-Forwarded-Host", { origin: "https://logify.example.com", "x-forwarded-host": "logify.example.com" }],
    ["X-Forwarded-Host with a list", { origin: "https://logify.example.com", "x-forwarded-host": "logify.example.com, internal:3000" }],
  ];
  it.each(UNSAFE.flatMap((m) => accepted.map(([name, h]) => [m, name, h] as const)))("%s: %s", (method, _name, headers) => {
    expect(checkCsrf(req(method, headers))).toEqual({ ok: true });
  });
});

describe("cross-site writes are refused", () => {
  const refused: [string, Record<string, string>][] = [
    ["no Origin and no Sec-Fetch-Site", {}],
    ["Origin of another site", { origin: "https://evil.example" }],
    ["Origin with another port", { origin: "http://127.0.0.1:4000" }],
    ["Origin with another host, same port", { origin: "http://localhost:3000" }],
    ["Origin on a subdomain", { origin: "http://sub.127.0.0.1:3000" }],
    ["Origin as prefix trick", { origin: "http://127.0.0.1:3000.evil.example" }],
    ["Origin with credentials trick", { origin: "http://127.0.0.1:3000@evil.example" }],
    ["Origin null", { origin: "null" }],
    ["Origin garbage", { origin: "not a url" }],
    ["Origin file:", { origin: "file://" }],
    ["Origin data:", { origin: "data:text/html,hi" }],
    ["Origin javascript:", { origin: "javascript:alert(1)" }],
    ["Origin chrome-extension", { origin: "chrome-extension://abcdef" }],
    ["Sec-Fetch-Site cross-site", { "sec-fetch-site": "cross-site" }],
    ["Sec-Fetch-Site same-site", { "sec-fetch-site": "same-site" }],
    ["Sec-Fetch-Site none", { "sec-fetch-site": "none" }],
    ["Sec-Fetch-Site unknown value", { "sec-fetch-site": "whatever" }],
    ["cross-site even with a matching Origin", { "sec-fetch-site": "cross-site", origin: `http://${HOST}` }],
    ["same-site even with a matching Origin", { "sec-fetch-site": "same-site", origin: `http://${HOST}` }],
    ["same-origin claim but foreign Origin", { "sec-fetch-site": "same-origin", origin: "https://evil.example" }],
    ["Referer alone is not enough", { referer: `http://${HOST}/timesheets` }],
    ["forged X-Forwarded-Host does not match", { origin: "https://evil.example", "x-forwarded-host": "logify.example.com" }],
  ];
  it.each(UNSAFE.flatMap((m) => refused.map(([name, h]) => [m, name, h] as const)))("%s: %s", (method, _name, headers) => {
    const result = checkCsrf(req(method, headers));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
  });
});

describe("allowedHosts", () => {
  it("contains the Host header", () => {
    expect([...allowedHosts(new Headers({ host: "a.example:8080" }))]).toEqual(["a.example:8080"]);
  });
  it("adds the first X-Forwarded-Host entry", () => {
    const hosts = allowedHosts(new Headers({ host: "0.0.0.0:3000", "x-forwarded-host": "Logify.Example.com, other" }));
    expect(hosts.has("logify.example.com")).toBe(true);
    expect(hosts.has("other")).toBe(false);
  });
  it("adds the host of the registered redirect URI", () => {
    vi.stubEnv("AZURE_AD_REDIRECT_URI", "https://logify.example.com/api/auth/microsoft/callback");
    expect(allowedHosts(new Headers({ host: "0.0.0.0:3000" })).has("logify.example.com")).toBe(true);
  });
  it("ignores a malformed redirect URI", () => {
    vi.stubEnv("AZURE_AD_REDIRECT_URI", "::not a url::");
    expect([...allowedHosts(new Headers({ host: "a" }))]).toEqual(["a"]);
  });
  it("is empty without any host information", () => {
    vi.stubEnv("AZURE_AD_REDIRECT_URI", "");
    expect(allowedHosts(new Headers()).size).toBe(0);
  });
  it("lets a write through behind a proxy when the Origin matches the redirect URI", () => {
    vi.stubEnv("AZURE_AD_REDIRECT_URI", "https://logify.example.com/api/auth/microsoft/callback");
    const r = { method: "POST", headers: new Headers({ host: "0.0.0.0:3000", origin: "https://logify.example.com" }) };
    expect(checkCsrf(r).ok).toBe(true);
  });
});

describe("properties", () => {
  const hostArb = fc.domain();
  const methodArb = fc.constantFrom(...UNSAFE);

  it("an Origin whose host differs from every allowed host is always refused", () => {
    fc.assert(
      fc.property(methodArb, hostArb, hostArb, fc.constantFrom("http", "https"), (method, own, other, scheme) => {
        fc.pre(own.toLowerCase() !== other.toLowerCase());
        const r = { method, headers: new Headers({ host: own, origin: `${scheme}://${other}` }) };
        expect(checkCsrf(r).ok).toBe(false);
      }),
      { numRuns: 300 }
    );
  });

  it("an Origin with the app's own host is always accepted", () => {
    fc.assert(
      fc.property(methodArb, hostArb, fc.integer({ min: 1, max: 65535 }), fc.constantFrom("http", "https"), (method, host, port, scheme) => {
        const authority = `${host}:${port}`;
        const defaultPort = (scheme === "http" && port === 80) || (scheme === "https" && port === 443);
        fc.pre(!defaultPort);
        const r = { method, headers: new Headers({ host: authority, origin: `${scheme}://${authority}` }) };
        expect(checkCsrf(r).ok).toBe(true);
      }),
      { numRuns: 300 }
    );
  });

  it("any Sec-Fetch-Site other than same-origin refuses a write", () => {
    fc.assert(
      fc.property(methodArb, fc.string({ minLength: 1 }).filter((s) => s.trim().length > 0 && s.trim().toLowerCase() !== "same-origin" && /^[\x21-\x7e ]*$/.test(s)), (method, site) => {
        expect(checkCsrf(req(method, { "sec-fetch-site": site, origin: `http://${HOST}` })).ok).toBe(false);
      }),
      { numRuns: 300 }
    );
  });

  it("safe methods pass whatever the headers say", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SAFE), fc.webUrl(), fc.constantFrom("cross-site", "same-site", "none", "same-origin"), (method, origin, site) => {
        expect(checkCsrf(req(method, { origin, "sec-fetch-site": site })).ok).toBe(true);
      }),
      { numRuns: 200 }
    );
  });
});

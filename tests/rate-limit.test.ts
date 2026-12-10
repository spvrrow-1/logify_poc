// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import {
  bucketFor,
  clientIp,
  clientKey,
  RATE_LIMITS,
  RateLimiter,
  rateLimit,
  resetRateLimits,
} from "@/lib/rateLimit";
import { PAGES, READ_ENDPOINTS, WRITE_ENDPOINTS } from "./helpers/routes";

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("RateLimiter", () => {
  it.each(Array.from({ length: 30 }, (_, i) => i + 1))("allows exactly %i hits per window", (limit) => {
    const c = clock();
    const limiter = new RateLimiter(limit, 60_000, c.now);
    for (let i = 1; i <= limit; i++) {
      const r = limiter.hit("k");
      expect(r.allowed).toBe(true);
      expect(r.remaining).toBe(limit - i);
    }
    const over = limiter.hit("k");
    expect(over.allowed).toBe(false);
    expect(over.remaining).toBe(0);
  });

  it.each([1, 999, 30_000, 59_999])("still blocks %i ms into the window", (ms) => {
    const c = clock();
    const limiter = new RateLimiter(2, 60_000, c.now);
    limiter.hit("k");
    limiter.hit("k");
    c.advance(ms);
    expect(limiter.hit("k").allowed).toBe(false);
  });

  it.each([60_000, 60_001, 120_000, 3_600_000])("starts a new window after %i ms", (ms) => {
    const c = clock();
    const limiter = new RateLimiter(2, 60_000, c.now);
    limiter.hit("k");
    limiter.hit("k");
    limiter.hit("k");
    c.advance(ms);
    expect(limiter.hit("k")).toMatchObject({ allowed: true, remaining: 1 });
  });

  it.each([
    [0, 60],
    [1, 60],
    [1_000, 59],
    [30_500, 30],
    [59_000, 1],
    [59_999, 1],
  ])("reports the time left after %i ms as %i s", (ms, seconds) => {
    const c = clock();
    const limiter = new RateLimiter(1, 60_000, c.now);
    limiter.hit("k");
    c.advance(ms);
    expect(limiter.hit("k").resetSeconds).toBe(seconds);
  });

  it("keeps keys apart", () => {
    const limiter = new RateLimiter(1, 60_000, clock().now);
    expect(limiter.hit("a").allowed).toBe(true);
    expect(limiter.hit("a").allowed).toBe(false);
    expect(limiter.hit("b").allowed).toBe(true);
  });

  it("caps the number of tracked keys and evicts expired ones first", () => {
    const c = clock();
    const limiter = new RateLimiter(1, 1_000, c.now, 3);
    limiter.hit("a");
    limiter.hit("b");
    c.advance(2_000);
    limiter.hit("c");
    limiter.hit("d");
    expect(limiter.size).toBeLessThanOrEqual(3);
    expect(limiter.hit("c").allowed).toBe(false);
  });

  it("drops the oldest keys when every window is still open", () => {
    const limiter = new RateLimiter(1, 60_000, clock().now, 2);
    limiter.hit("a");
    limiter.hit("b");
    limiter.hit("c");
    expect(limiter.size).toBe(2);
    expect(limiter.hit("c").allowed).toBe(false);
  });

  it("reset clears every counter", () => {
    const limiter = new RateLimiter(1, 60_000, clock().now);
    limiter.hit("a");
    limiter.reset();
    expect(limiter.size).toBe(0);
    expect(limiter.hit("a").allowed).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects limit %s", (limit) => {
    expect(() => new RateLimiter(limit, 1000)).toThrow();
  });

  it.each([0, -5, Number.NaN])("rejects window %s", (windowMs) => {
    expect(() => new RateLimiter(1, windowMs)).toThrow();
  });

  it("never allows more than the limit inside one window (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 50 }),
        fc.array(fc.tuple(fc.constantFrom("a", "b", "c"), fc.integer({ min: 0, max: 5_000 })), { maxLength: 300 }),
        (limit, hits) => {
          const c = clock();
          const limiter = new RateLimiter(limit, 10_000, c.now);
          const allowedPerWindow = new Map<string, number>();
          const windowStart = new Map<string, number>();
          for (const [key, gap] of hits) {
            c.advance(gap);
            const start = windowStart.get(key);
            if (start === undefined || c.now() >= start + 10_000) {
              windowStart.set(key, c.now());
              allowedPerWindow.set(key, 0);
            }
            if (limiter.hit(key).allowed) allowedPerWindow.set(key, allowedPerWindow.get(key)! + 1);
            expect(allowedPerWindow.get(key)!).toBeLessThanOrEqual(limit);
          }
        }
      ),
      { numRuns: 200 }
    );
  });

  it("remaining never goes up within a window and never below zero (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 40 }), fc.integer({ min: 1, max: 100 }), (limit, n) => {
        const limiter = new RateLimiter(limit, 60_000, clock().now);
        let previous = Infinity;
        for (let i = 0; i < n; i++) {
          const r = limiter.hit("k");
          expect(r.remaining).toBeGreaterThanOrEqual(0);
          expect(r.remaining).toBeLessThanOrEqual(previous);
          expect(r.allowed).toBe(i < limit);
          previous = r.remaining;
        }
      }),
      { numRuns: 200 }
    );
  });
});

describe("bucketFor", () => {
  it.each([
    ["POST", "/api/auth/demo"],
    ["GET", "/api/auth/microsoft"],
    ["GET", "/api/auth/microsoft/"],
    ["GET", "/api/auth/microsoft/callback"],
  ])("%s %s counts as sign-in", (method, path) => {
    expect(bucketFor(method, path)).toBe("auth");
  });

  it.each([
    ["GET", "/api/timesheets/s1/pdf"],
    ["GET", "/api/timesheets/cmxgm321k00097d0iv4822qyw/pdf"],
    ["GET", "/api/timesheets/s1/pdf/"],
    ["POST", "/api/admin/merge"],
  ])("%s %s counts as PDF rendering", (method, path) => {
    expect(bucketFor(method, path)).toBe("pdf");
  });

  it.each(WRITE_ENDPOINTS.filter(([, p]) => p !== "/api/auth/demo" && p !== "/api/admin/merge"))("%s %s counts as a write", (method, path) => {
    expect(bucketFor(method, path)).toBe("write");
  });

  it.each(READ_ENDPOINTS.filter((p) => !p.startsWith("/api/auth/") && !p.endsWith("/pdf")))("GET %s is not limited", (path) => {
    expect(bucketFor("GET", path)).toBeNull();
  });

  it.each(PAGES)("page %s is not limited", (path) => {
    expect(bucketFor("GET", path)).toBeNull();
  });

  it.each([
    ["POST", "/login"],
    ["GET", "/api/timesheets/s1/pdfx"],
    ["GET", "/api/timesheets/a/b/pdf"],
    ["GET", "/api/auth/demo/extra"],
    ["GET", "/apix/timesheets"],
  ])("%s %s is not limited", (method, path) => {
    expect(bucketFor(method, path)).toBeNull();
  });
});

describe("clientIp", () => {
  it.each([
    [{ "x-forwarded-for": "203.0.113.7" }, "203.0.113.7"],
    [{ "x-forwarded-for": "1.1.1.1, 203.0.113.7" }, "203.0.113.7"],
    [{ "x-forwarded-for": "spoofed, also-spoofed, 198.51.100.2" }, "198.51.100.2"],
    [{ "x-forwarded-for": "203.0.113.7 , " }, "203.0.113.7"],
    [{ "x-forwarded-for": "::1" }, "::1"],
    [{ "x-forwarded-for": "2001:db8::1, ::ffff:127.0.0.1" }, "::ffff:127.0.0.1"],
    [{ "x-real-ip": "192.0.2.4" }, "192.0.2.4"],
    [{ "x-forwarded-for": "", "x-real-ip": "192.0.2.4" }, "192.0.2.4"],
    [{ "x-forwarded-for": " , ", "x-real-ip": "192.0.2.4" }, "192.0.2.4"],
    [{}, "unknown"],
  ])("%j -> %s", (headers, ip) => {
    expect(clientIp(new Headers(headers as Record<string, string>))).toBe(ip);
  });

  it("a client cannot pick its key by prepending X-Forwarded-For entries (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.ipV4(), { maxLength: 5 }), fc.ipV4(), (forged, real) => {
        const headers = new Headers({ "x-forwarded-for": [...forged, real].join(", ") });
        expect(clientIp(headers)).toBe(real);
      })
    );
  });
});

describe("clientKey", () => {
  const headers = new Headers({ "x-forwarded-for": "203.0.113.7" });
  it("uses the IP for sign-in, even with a session", () => {
    expect(clientKey("auth", headers, "token")).toBe("ip:203.0.113.7");
  });
  it.each(["pdf", "write"] as const)("uses a hash of the session for %s", (bucket) => {
    const key = clientKey(bucket, headers, "a".repeat(64));
    expect(key).toMatch(/^s:[0-9a-f]{32}$/);
    expect(key).not.toContain("a".repeat(64));
  });
  it.each(["pdf", "write"] as const)("falls back to the IP for %s without a session", (bucket) => {
    expect(clientKey(bucket, headers, undefined)).toBe("ip:203.0.113.7");
    expect(clientKey(bucket, headers, "")).toBe("ip:203.0.113.7");
  });
  it("gives different sessions different keys (property)", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), fc.string({ minLength: 1 }), (a, b) => {
        fc.pre(a !== b);
        expect(clientKey("write", headers, a)).not.toBe(clientKey("write", headers, b));
      })
    );
  });
});

describe("shared limiters", () => {
  beforeEach(() => resetRateLimits());

  it.each(Object.entries(RATE_LIMITS))("%s allows its configured limit, then refuses", (bucket, { limit }) => {
    const b = bucket as keyof typeof RATE_LIMITS;
    for (let i = 0; i < limit; i++) expect(rateLimit(b, "same").allowed).toBe(true);
    expect(rateLimit(b, "same").allowed).toBe(false);
    expect(rateLimit(b, "other").allowed).toBe(true);
  });

  it("buckets do not share counters", () => {
    for (let i = 0; i < RATE_LIMITS.pdf.limit; i++) rateLimit("pdf", "k");
    expect(rateLimit("pdf", "k").allowed).toBe(false);
    expect(rateLimit("write", "k").allowed).toBe(true);
    expect(rateLimit("auth", "k").allowed).toBe(true);
  });

  it("limits are sane for the editor and for sign-in", () => {
    expect(RATE_LIMITS.write.limit).toBeGreaterThanOrEqual(120);
    expect(RATE_LIMITS.auth.limit).toBeGreaterThanOrEqual(10);
    expect(RATE_LIMITS.pdf.limit).toBeLessThan(RATE_LIMITS.write.limit);
  });
});

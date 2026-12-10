// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// In-memory rate limiting. Counters live in the memory of one server process:
// they reset on restart and are not shared between instances. That fits a
// single-instance deployment of an internal tool; several instances would
// need a shared store such as Redis.
import { createHash } from "node:crypto";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  // Seconds until the current window ends.
  resetSeconds: number;
}

// Fixed window: at most `limit` hits per key in each window of `windowMs`.
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly now: () => number = Date.now,
    // Upper bound on tracked keys, so a flood of distinct keys cannot grow
    // the map without limit.
    private readonly maxKeys = 10_000
  ) {
    if (!Number.isInteger(limit) || limit < 1) throw new Error("limit must be a positive integer");
    if (!(windowMs > 0)) throw new Error("windowMs must be positive");
  }

  hit(key: string): RateLimitResult {
    const now = this.now();
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      if (!window && this.windows.size >= this.maxKeys) this.evict(now);
      window = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, window);
    }
    window.count += 1;
    const allowed = window.count <= this.limit;
    return {
      allowed,
      limit: this.limit,
      remaining: Math.max(0, this.limit - window.count),
      resetSeconds: Math.max(1, Math.ceil((window.resetAt - now) / 1000)),
    };
  }

  get size(): number {
    return this.windows.size;
  }

  reset(): void {
    this.windows.clear();
  }

  private evict(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
    // Still full: drop the oldest entries (Map keeps insertion order).
    for (const key of this.windows.keys()) {
      if (this.windows.size < this.maxKeys) break;
      this.windows.delete(key);
    }
  }
}

export type RateLimitBucket = "auth" | "pdf" | "write";

// Per minute. Sign-in is counted per client IP, since there is no session yet.
// PDF rendering starts a headless Chrome page and is the most expensive thing
// the app does. Writes allow for fast editing: the timesheet editor saves each
// changed day on its own.
export const RATE_LIMITS: Record<RateLimitBucket, { limit: number; windowMs: number }> = {
  auth: { limit: 30, windowMs: 60_000 },
  pdf: { limit: 20, windowMs: 60_000 },
  write: { limit: 300, windowMs: 60_000 },
};

const AUTH_PATHS = new Set(["/api/auth/demo", "/api/auth/microsoft", "/api/auth/microsoft/callback"]);
const PDF_PATH = /^\/api\/timesheets\/[^/]+\/pdf\/?$/;

export function bucketFor(method: string, pathname: string): RateLimitBucket | null {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  if (AUTH_PATHS.has(path)) return "auth";
  if (PDF_PATH.test(path) || path === "/api/admin/merge") return "pdf";
  if (path.startsWith("/api/") && ["POST", "PUT", "PATCH", "DELETE"].includes(method.toUpperCase())) return "write";
  return null;
}

// The client IP is the last X-Forwarded-For entry: the one added by the
// reverse proxy (or by the Next.js server itself when there is none). Earlier
// entries come from the client and can be made up.
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  const last = forwarded?.split(",").map((part) => part.trim()).filter(Boolean).pop();
  return last || headers.get("x-real-ip")?.trim() || "unknown";
}

// Signed-in requests are counted per session, so colleagues behind one office
// IP do not share a budget. The token is hashed so the counter map never holds
// a usable session token.
export function clientKey(bucket: RateLimitBucket, headers: Headers, sessionToken: string | undefined): string {
  if (bucket !== "auth" && sessionToken) {
    return "s:" + createHash("sha256").update(sessionToken).digest("hex").slice(0, 32);
  }
  return "ip:" + clientIp(headers);
}

const limiters: Record<RateLimitBucket, RateLimiter> = {
  auth: new RateLimiter(RATE_LIMITS.auth.limit, RATE_LIMITS.auth.windowMs),
  pdf: new RateLimiter(RATE_LIMITS.pdf.limit, RATE_LIMITS.pdf.windowMs),
  write: new RateLimiter(RATE_LIMITS.write.limit, RATE_LIMITS.write.windowMs),
};

export function rateLimit(bucket: RateLimitBucket, key: string): RateLimitResult {
  return limiters[bucket].hit(key);
}

export function resetRateLimits(): void {
  for (const limiter of Object.values(limiters)) limiter.reset();
}

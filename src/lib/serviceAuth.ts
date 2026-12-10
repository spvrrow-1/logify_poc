// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { createHash, timingSafeEqual } from "crypto";
import { AuthError } from "./auth";

// Machine callers authenticate with a bearer token, never with the session
// cookie. Keeping the two paths separate is the point: this route reads no
// cookie at all, so a browser cannot be tricked into making an authenticated
// request to it — there is no ambient credential to ride.
const TOKEN_ENV = "PAYROLL_API_TOKEN";

// A short token would be brute-forceable, and a half-configured deployment
// should fail loudly rather than accept a weak secret. 32 characters is the
// floor; the documented way to make one produces 64.
const MIN_TOKEN_LENGTH = 32;

// Digests are compared rather than the raw strings: timingSafeEqual throws on
// length mismatch, and hashing first makes every comparison 32 bytes no matter
// what the caller sent.
function matches(presented: string, expected: string): boolean {
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function requireServiceToken(req: Request): void {
  const expected = process.env[TOKEN_ENV];
  // Unset means the endpoint is off, not open.
  if (!expected || expected.length < MIN_TOKEN_LENGTH) {
    throw new AuthError(503, "This endpoint is not configured.");
  }

  const header = req.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!presented || !matches(presented, expected)) {
    throw new AuthError(401, "Invalid API token.");
  }
}

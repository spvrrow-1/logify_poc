// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Runs before every route: refuses cross-site writes, applies the rate limits
// and sets the per-request Content Security Policy.
import { NextResponse, type NextRequest } from "next/server";
import { checkCsrf } from "@/lib/csrf";
import { bucketFor, clientKey, rateLimit } from "@/lib/rateLimit";
import { buildCsp, createNonce } from "@/lib/csp";
import { SESSION_COOKIE } from "@/lib/session-cookie";

function jsonError(message: string, status: number, headers?: Record<string, string>) {
  return NextResponse.json({ error: message }, { status, headers });
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const csrf = checkCsrf(req);
  if (!csrf.ok) return jsonError("Cross-site request refused.", 403);

  const bucket = bucketFor(req.method, pathname);
  if (bucket) {
    const result = rateLimit(bucket, clientKey(bucket, req.headers, req.cookies.get(SESSION_COOKIE)?.value));
    if (!result.allowed) {
      return jsonError(`Too many requests. Try again in ${result.resetSeconds} seconds.`, 429, {
        "Retry-After": String(result.resetSeconds),
        "RateLimit-Limit": String(result.limit),
        "RateLimit-Remaining": "0",
        "RateLimit-Reset": String(result.resetSeconds),
      });
    }
  }

  const nonce = createNonce();
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image).*)"],
};

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Cross-site request forgery check for every state-changing request.
//
// Browsers mark each request with where it came from: Sec-Fetch-Site in all
// current browsers, and the Origin header on every POST, PUT, PATCH and
// DELETE. Another site can make the browser send the session cookie along,
// but it cannot change these headers. A write is let through only when they
// say it came from this app's own pages. A write without either header is
// refused too: every browser this app supports sends at least one of them.

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase());
}

export type CsrfResult = { ok: true } | { ok: false; reason: string };

interface RequestLike {
  method: string;
  headers: Headers;
}

// Host names (with port) this app is reached under. The Host header is what
// the client connected to; behind a reverse proxy X-Forwarded-Host carries the
// public name. The registered Entra redirect URI names it as well.
export function allowedHosts(headers: Headers): Set<string> {
  const hosts = new Set<string>();
  const add = (value: string | null | undefined) => {
    const host = value?.split(",")[0]?.trim().toLowerCase();
    if (host) hosts.add(host);
  };
  add(headers.get("x-forwarded-host"));
  add(headers.get("host"));
  const redirect = process.env.AZURE_AD_REDIRECT_URI;
  if (redirect) {
    try {
      add(new URL(redirect).host);
    } catch {
      // A malformed value adds nothing.
    }
  }
  return hosts;
}

export function checkCsrf(req: RequestLike): CsrfResult {
  if (!isUnsafeMethod(req.method)) return { ok: true };

  const site = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (site && site !== "same-origin") return { ok: false, reason: `Sec-Fetch-Site is ${site}` };

  const origin = req.headers.get("origin")?.trim();
  if (origin) {
    let host: string;
    try {
      const url = new URL(origin);
      if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "Origin is not http(s)" };
      host = url.host.toLowerCase();
    } catch {
      // Includes the literal "null" sent by sandboxed frames and data: URLs.
      return { ok: false, reason: "Origin is not a URL" };
    }
    if (!allowedHosts(req.headers).has(host)) return { ok: false, reason: "Origin is another site" };
    return { ok: true };
  }

  if (site === "same-origin") return { ok: true };
  return { ok: false, reason: "no Origin or Sec-Fetch-Site header" };
}

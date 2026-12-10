// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Content Security Policy with a fresh nonce per request. Next.js reads the
// nonce from the policy on the incoming request and puts it on its own
// <script> tags, so only scripts the server rendered for this response run.
// 'strict-dynamic' lets those scripts load the app's chunks.
//
// style-src keeps 'unsafe-inline': React renders style="" attributes, which a
// nonce cannot cover.

export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export function buildCsp(nonce: string, dev = process.env.NODE_ENV === "development"): string {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(nonce)) throw new Error("nonce must be base64");
  return [
    "default-src 'self'",
    // The dev server's refresh runtime needs eval; production builds do not.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

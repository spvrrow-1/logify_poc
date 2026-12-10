// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHash, randomBytes } from "crypto";
import { entraEndpoint, entraRedirectUri, getEntraConfig, OAUTH_COOKIE } from "@/lib/entra";

export async function GET(req: Request) {
  const cfg = getEntraConfig();
  if (!cfg) return NextResponse.redirect(new URL("/login?error=sso-not-configured", req.url));

  const state = randomBytes(16).toString("hex");
  const verifier = randomBytes(32).toString("base64url");
  // Echoed back inside the signed ID token, which ties the token to this
  // browser's sign-in attempt.
  const nonce = randomBytes(16).toString("hex");
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  (await cookies()).set(OAUTH_COOKIE, JSON.stringify({ state, verifier, nonce }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: "/",
  });

  const url = new URL(entraEndpoint(cfg.tenantId, "authorize"));
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", entraRedirectUri(req.url));
  url.searchParams.set("scope", "openid profile email");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  return NextResponse.redirect(url);
}

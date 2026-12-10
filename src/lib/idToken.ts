// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Verification of the ID token that Microsoft Entra ID returns from the token
// endpoint. The signature is checked against the tenant's published signing
// keys (JWKS), together with issuer, audience, tenant, expiry and the nonce
// that the sign-in request sent along.
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import type { EntraConfig } from "./entra";

export interface IdTokenClaims extends JWTPayload {
  tid?: string;
  nonce?: string;
  email?: string;
  preferred_username?: string;
  given_name?: string;
  family_name?: string;
  groups?: unknown;
  [key: string]: unknown;
}

export function entraIssuer(tenantId: string): string {
  return `https://login.microsoftonline.com/${tenantId}/v2.0`;
}

export function entraJwksUrl(tenantId: string): string {
  return `https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`;
}

// One key set per tenant, created on first use. jose caches the fetched keys
// and refetches when a token names a key id it has not seen (key rotation).
// Nothing is fetched until a real Entra sign-in reaches the callback, so the
// demo, which has no Entra configuration, never contacts Microsoft.
const keySets = new Map<string, JWTVerifyGetKey>();

function entraKeys(tenantId: string): JWTVerifyGetKey {
  let keys = keySets.get(tenantId);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(entraJwksUrl(tenantId)));
    keySets.set(tenantId, keys);
  }
  return keys;
}

// Allowed clock difference between this server and Microsoft, in seconds.
export const CLOCK_TOLERANCE_SECONDS = 60;

export type IdTokenResult = { ok: true; claims: IdTokenClaims } | { ok: false; reason: string };

export async function verifyIdToken(
  idToken: string,
  cfg: EntraConfig,
  expectedNonce: string,
  keys: JWTVerifyGetKey = entraKeys(cfg.tenantId)
): Promise<IdTokenResult> {
  if (!expectedNonce) return { ok: false, reason: "no nonce to compare" };
  let claims: IdTokenClaims;
  try {
    const result = await jwtVerify<IdTokenClaims>(idToken, keys, {
      issuer: entraIssuer(cfg.tenantId),
      audience: cfg.clientId,
      // Entra signs ID tokens with RS256. Pinning the algorithm rules out
      // "none" and HMAC tokens keyed with the public key.
      algorithms: ["RS256"],
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      requiredClaims: ["exp", "iat", "tid", "nonce"],
    });
    claims = result.payload;
  } catch (err) {
    const code = typeof err === "object" && err && "code" in err ? String((err as { code: unknown }).code) : "invalid";
    return { ok: false, reason: code };
  }
  if (claims.tid !== cfg.tenantId) return { ok: false, reason: "tenant mismatch" };
  if (claims.nonce !== expectedNonce) return { ok: false, reason: "nonce mismatch" };
  return { ok: true, claims };
}

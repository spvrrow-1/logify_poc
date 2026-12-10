// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { fullName, namesFromEmail, normalizeNamePart } from "@/lib/names";
import {
  appBaseUrl,
  entraEndpoint,
  entraRedirectUri,
  getEntraConfig,
  hasGroupsOverage,
  isAdminGroupMember,
  OAUTH_COOKIE,
} from "@/lib/entra";

// Opt-out switch for the approval queue: only the literal "false" turns it off,
// so a missing or malformed value keeps approval required.
function requireAdminApproval(): boolean {
  return process.env.REQUIRE_ADMIN_APPROVAL !== "false";
}

// The only way into Logify. An unknown address from the configured tenant gets
// a pending account and waits in the admin approval queue (unless
// REQUIRE_ADMIN_APPROVAL=false). Admin is not granted here and cannot be
// granted in the app at all: it mirrors membership of the Entra ID security
// group named by AZURE_AD_ADMIN_GROUP_ID, re-read on every single sign-in, so
// a change made in Entra takes effect the next time the person logs in.
export async function GET(req: Request) {
  const base = appBaseUrl(req.url);
  const fail = (code: string) => NextResponse.redirect(new URL(`/login?error=${code}`, base));

  const cfg = getEntraConfig();
  if (!cfg) return fail("sso-not-configured");

  const store = await cookies();
  const rawCookie = store.get(OAUTH_COOKIE)?.value;
  store.delete(OAUTH_COOKIE);

  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!rawCookie || !code || !state) return fail("sso");

  let saved: { state?: string; verifier?: string };
  try {
    saved = JSON.parse(rawCookie);
  } catch {
    return fail("sso");
  }
  if (!saved.verifier || saved.state !== state) return fail("sso");

  const tokenRes = await fetch(entraEndpoint(cfg.tenantId, "token"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: entraRedirectUri(req.url),
      code_verifier: saved.verifier,
    }),
  });
  if (!tokenRes.ok) {
    console.error("Entra token exchange failed:", tokenRes.status, await tokenRes.text());
    return fail("sso");
  }

  const { id_token: idToken } = await tokenRes.json();
  if (typeof idToken !== "string") return fail("sso");

  // The id_token arrives directly from Microsoft's token endpoint over TLS
  // (confidential client), so a signature check adds nothing — basic claim
  // validation suffices.
  let claims: {
    aud?: string;
    tid?: string;
    exp?: number;
    email?: string;
    preferred_username?: string;
    given_name?: string;
    family_name?: string;
    groups?: unknown;
    [key: string]: unknown;
  };
  try {
    claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString());
  } catch {
    return fail("sso");
  }
  if (claims.aud !== cfg.clientId || claims.tid !== cfg.tenantId || (claims.exp ?? 0) * 1000 < Date.now()) {
    return fail("sso");
  }

  const email = String(claims.email ?? claims.preferred_username ?? "").trim().toLowerCase();
  if (!email) return fail("sso");

  // A user in too many groups gets a Graph pointer instead of the claim, which
  // silently reads as "not an admin". Say so in the log rather than leaving
  // somebody to wonder why they were demoted.
  if (hasGroupsOverage(claims)) {
    console.warn(`Entra sent a groups overage pointer for ${email}; admin cannot be resolved from the token.`);
  }
  const isAdmin = isAdminGroupMember(claims.groups);
  const role = isAdmin ? "admin" : "developer";

  let user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    // Claims first, email second — "Max Peter Mustermann" survives as a claim but
    // loses the middle name when derived from max.mustermann@.
    const guess = namesFromEmail(email);
    const firstName = normalizeNamePart(claims.given_name ?? "") || guess.firstName;
    const lastName = normalizeNamePart(claims.family_name ?? "") || guess.lastName;

    // Group membership is vetting enough: an admin skips the approval queue,
    // which also means an empty instance is bootstrapped from Entra rather
    // than by whoever signs in first.
    const status = isAdmin || !requireAdminApproval() ? "approved" : "pending";

    try {
      user = await prisma.user.create({ data: { email, firstName, lastName, role, status } });
    } catch {
      // Concurrent first sign-ins race on the unique email index; the loser
      // just reads the row the winner wrote.
      user = await prisma.user.findUnique({ where: { email } });
    }
    if (!user) return fail("sso");
  } else {
    // Entra is the source of truth, so every sign-in reconciles the stored
    // role with the group. Losing the group only costs the admin rights; the
    // account itself stays approved and keeps its timesheets.
    const data: { role?: string; status?: string } = {};
    if (user.role !== role) data.role = role;
    if (isAdmin && user.status !== "approved") data.status = "approved";

    if (Object.keys(data).length > 0) {
      const before = user;
      user = await prisma.user.update({ where: { id: user.id }, data });
      // The actor is the person signing in: nobody in the app made this
      // happen, and the log needs a name that explains where it came from.
      await recordAudit({
        actor: user,
        action: "user.role_sync",
        summary:
          `Entra ID group sync for ${fullName(user)}: ` +
          [
            data.role ? `role ${before.role} → ${data.role}` : null,
            data.status ? `status ${before.status} → ${data.status}` : null,
          ]
            .filter(Boolean)
            .join(", "),
        subjectUserId: user.id,
      });
    }
  }

  // A pending or rejected user still gets a session: /pending explains where
  // they stand, which beats an error on the login page with no next step.
  await createSession(user.id);
  return NextResponse.redirect(new URL("/", base));
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
// Microsoft Entra ID (Azure AD) SSO configuration. This is the only way into
// the app, so leaving these unset locks everyone out of a deployed instance;
// the login page says so instead of failing silently.

export interface EntraConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}

export function getEntraConfig(): EntraConfig | null {
  const tenantId = process.env.AZURE_AD_TENANT_ID;
  const clientId = process.env.AZURE_AD_CLIENT_ID;
  const clientSecret = process.env.AZURE_AD_CLIENT_SECRET;
  if (!tenantId || !clientId || !clientSecret) return null;
  return { tenantId, clientId, clientSecret };
}

// Behind a reverse proxy the request origin may be http/internal, so
// AZURE_AD_REDIRECT_URI should be set explicitly in production; locally the
// request origin (http://localhost:3000) works without it.
export function entraRedirectUri(requestUrl: string): string {
  return process.env.AZURE_AD_REDIRECT_URI || new URL("/api/auth/microsoft/callback", requestUrl).toString();
}

// Trusted base for redirects back into the app after the OAuth dance. Behind
// the App Service proxy the incoming request URL reflects the container's
// bind address (e.g. 0.0.0.0:3000), so derive the origin from the registered
// redirect URI instead of the request.
export function appBaseUrl(requestUrl: string): string {
  const redirect = process.env.AZURE_AD_REDIRECT_URI;
  return redirect ? new URL(redirect).origin : new URL(requestUrl).origin;
}

export function entraEndpoint(tenantId: string, path: "authorize" | "token"): string {
  return `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/${path}`;
}

export const OAUTH_COOKIE = "logify_ms_oauth";

// Admin rights come from one Entra ID security group, never from the database.
// AZURE_AD_ADMIN_GROUP_ID holds that group's Object ID (a GUID). The app
// registration must be configured to emit it: Token configuration → Add groups
// claim → Security groups, on the ID token. Without that, no `groups` claim
// arrives and nobody is an admin.
export function adminGroupId(): string | null {
  const id = process.env.AZURE_AD_ADMIN_GROUP_ID?.trim();
  return id ? id.toLowerCase() : null;
}

// Fail closed. An unset group id means nobody is an admin, so a half-finished
// deployment cannot hand out admin rights by accident — it locks them away.
export function isAdminGroupMember(groups: unknown): boolean {
  const groupId = adminGroupId();
  if (!groupId || !Array.isArray(groups)) return false;
  return groups.some((g) => typeof g === "string" && g.toLowerCase() === groupId);
}

// Entra drops the `groups` claim and sends a pointer to the Graph API instead
// once a user is in more than ~150 groups. The claim-only design cannot follow
// that pointer, so the sign-in has to be able to say why the person lost admin.
export function hasGroupsOverage(claims: Record<string, unknown>): boolean {
  return !Array.isArray(claims.groups) && Boolean(claims._claim_names || claims._claim_sources);
}

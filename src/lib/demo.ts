// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { getEntraConfig } from "./entra";

// Local demo mode: a one-click sign-in as one of the seeded, fictional accounts,
// so the app can be tried without a Microsoft Entra ID tenant.
//
// All three conditions must hold, so a real deployment cannot end up with it:
//   1. DEMO_MODE is literally "true" (explicit opt-in),
//   2. Entra ID is not configured (a configured tenant always wins),
//   3. the server is not a production build (`next dev` only).
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true" && process.env.NODE_ENV !== "production" && getEntraConfig() === null;
}

// Demo sign-in only works for accounts on this domain, which only the demo seed
// creates. A real account in the same database cannot be taken over through it.
export const DEMO_EMAIL_DOMAIN = "demo.example.com";

export function isDemoAccount(email: string): boolean {
  return email.toLowerCase().endsWith("@" + DEMO_EMAIL_DOMAIN);
}

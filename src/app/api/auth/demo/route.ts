// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { handleApiError, jsonError } from "@/lib/api";
import { isDemoAccount, isDemoMode } from "@/lib/demo";

// Demo-only sign-in: no password, picks one of the seeded demo accounts.
// Answers 404 unless demo mode is on (see src/lib/demo.ts), so the route does
// not exist as far as a real deployment is concerned.
export async function POST(req: Request) {
  if (!isDemoMode()) return jsonError("Not found", 404);
  try {
    // JSON only: a cross-site HTML form cannot send application/json without
    // a CORS preflight, which this route never answers.
    if (!req.headers.get("content-type")?.startsWith("application/json")) {
      return jsonError("Expected a JSON body.", 415);
    }
    const body = await req.json().catch(() => ({}));
    const userId = typeof body?.userId === "string" ? body.userId : "";
    const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
    if (!user || !isDemoAccount(user.email)) return jsonError("Unknown demo account.", 404);

    await createSession(user.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

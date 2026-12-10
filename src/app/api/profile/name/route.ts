// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { normalizeNamePart } from "@/lib/names";
import { handleApiError, jsonError } from "@/lib/api";

// The one place a user may write their own legal name, and only while it is
// still the guess made at sign-up. After that it is admin-only, because the
// name goes on a signed document.
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return jsonError("Unauthorized", 401);
    if (user.status !== "approved") return jsonError("This account is not approved yet.", 403);
    if (user.nameConfirmed) return jsonError("Your name can only be changed by an admin.", 403);

    const body = await req.json();
    const firstName = normalizeNamePart(String(body.firstName ?? ""));
    const lastName = normalizeNamePart(String(body.lastName ?? ""));
    if (!firstName || !lastName) return jsonError("First and last name are required.");

    await prisma.user.update({
      where: { id: user.id },
      data: { firstName, lastName, nameConfirmed: true },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

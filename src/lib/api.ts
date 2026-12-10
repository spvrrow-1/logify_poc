// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { AuthError } from "./auth";
import { TimeOffError } from "./timeoff-rules";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// P2002 is Prisma's unique-constraint violation. Reporting it as 500 tells the
// caller the server broke when in fact the row already exists.
function prismaErrorCode(err: unknown): string | null {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

export function handleApiError(err: unknown) {
  if (err instanceof TimeOffError) return jsonError(err.message, err.status);
  if (err instanceof AuthError) return jsonError(err.message, err.status);
  if (prismaErrorCode(err) === "P2002") return jsonError("That record already exists.", 409);
  console.error(err);
  return jsonError("Internal server error", 500);
}

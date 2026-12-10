// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { TimeOffError } from "./timeoff-rules";
import { handleApiError } from "./api";

export async function timeOffBody(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json();
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new TimeOffError("Send a valid form.");
  return body;
}
export function timeOffApiError(error: unknown) {
  if (error instanceof TimeOffError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof SyntaxError) return NextResponse.json({ error: "Send a valid form." }, { status: 400 });
  const code = (error as { code?: string })?.code;
  if (code === "P2002") return NextResponse.json({ error: "These dates overlap an existing entry. Reload and check your time off." }, { status: 409 });
  if (code === "P2034") return NextResponse.json({ error: "Another edit happened at the same time. Reload and try again." }, { status: 409 });
  if (code === "P2025") return NextResponse.json({ error: "This record no longer exists. Reload before trying again." }, { status: 404 });
  return handleApiError(error);
}

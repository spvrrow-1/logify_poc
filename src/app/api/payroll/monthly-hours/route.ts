// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireServiceToken } from "@/lib/serviceAuth";
import { getActiveMonth } from "@/lib/dates";
import { getPayrollMonth } from "@/lib/payroll";
import { handleApiError, jsonError } from "@/lib/api";

// Read-only export of one month of hours, for payroll. Token-authenticated:
// unlike every other route here it accepts no session cookie, because the
// caller is another application rather than a signed-in person.
export async function GET(req: Request) {
  try {
    requireServiceToken(req);

    const params = new URL(req.url).searchParams;
    // Defaults to the last finished month — the one payroll is about to pay
    // out, and the same month the rest of the app treats as active.
    const active = getActiveMonth();
    const month = params.has("month") ? Number(params.get("month")) : active.month;
    const year = params.has("year") ? Number(params.get("year")) : active.year;

    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return jsonError("month must be a whole number between 1 and 12.");
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return jsonError("year must be a whole number between 2000 and 2100.");
    }

    const people = await getPayrollMonth(month, year);
    return NextResponse.json({
      month,
      year,
      generatedAt: new Date().toISOString(),
      people,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { retryEmployeeTimeOffSync } from "@/lib/timeoff";
import { timeOffApiError } from "@/lib/timeoff-api";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAdmin(), { id } = await params;
    return NextResponse.json(await retryEmployeeTimeOffSync(actor, id));
  } catch (error) { return timeOffApiError(error); }
}

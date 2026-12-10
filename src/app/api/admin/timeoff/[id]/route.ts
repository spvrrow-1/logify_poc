// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getPersonalTimeOff, saveAllowance } from "@/lib/timeoff";
import { berlinToday } from "@/lib/timeoff-rules";
import { timeOffApiError, timeOffBody } from "@/lib/timeoff-api";
type Context = { params: Promise<{ id: string }> };
export async function GET(req: Request, context: Context) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    return NextResponse.json(await getPersonalTimeOff(id, new URL(req.url).searchParams.get("year") ?? berlinToday().slice(0, 4)));
  } catch (error) { return timeOffApiError(error); }
}
export async function PATCH(req: Request, context: Context) {
  try {
    const actor = await requireAdmin(), { id } = await context.params;
    return NextResponse.json(await saveAllowance(actor, id, await timeOffBody(req)));
  } catch (error) { return timeOffApiError(error); }
}

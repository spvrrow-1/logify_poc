// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { getPersonalTimeOff, saveTimeOff } from "@/lib/timeoff";
import { berlinToday } from "@/lib/timeoff-rules";
import { timeOffApiError, timeOffBody } from "@/lib/timeoff-api";
export async function GET(req: Request) {
  try {
    const user = await requireApprovedUser();
    const year = new URL(req.url).searchParams.get("year") ?? berlinToday().slice(0, 4);
    return NextResponse.json(await getPersonalTimeOff(user.id, year));
  } catch (error) { return timeOffApiError(error); }
}
export async function POST(req: Request) {
  try { return NextResponse.json(await saveTimeOff(await requireApprovedUser(), await timeOffBody(req)), { status: 201 }); }
  catch (error) { return timeOffApiError(error); }
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getTeamTimeOff } from "@/lib/timeoff";
import { berlinToday } from "@/lib/timeoff-rules";
import { timeOffApiError } from "@/lib/timeoff-api";
export async function GET(req: Request) {
  try {
    await requireAdmin();
    return NextResponse.json(await getTeamTimeOff(new URL(req.url).searchParams.get("year") ?? berlinToday().slice(0, 4)));
  } catch (error) { return timeOffApiError(error); }
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { previewEmployeeTimeOff } from "@/lib/timeoff";
import { timeOffApiError } from "@/lib/timeoff-api";
export async function GET(req: Request) {
  try {
    const user = await requireApprovedUser();
    const params = new URL(req.url).searchParams;
    const preview = await previewEmployeeTimeOff(user.id, params.get("startDate"), params.get("endDate"), params.get("entryId") || undefined);
    return NextResponse.json({ count: preview.count });
  } catch (error) { return timeOffApiError(error); }
}

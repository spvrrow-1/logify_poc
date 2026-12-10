// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { setTimeOffSync } from "@/lib/timeoff";
import { timeOffApiError, timeOffBody } from "@/lib/timeoff-api";
export async function PATCH(req: Request) {
  try {
    const user = await requireApprovedUser(), body = await timeOffBody(req);
    return NextResponse.json(await setTimeOffSync(user, body.enabled));
  } catch (error) { return timeOffApiError(error); }
}

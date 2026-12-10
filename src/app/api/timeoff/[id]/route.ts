// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { saveTimeOff, removeTimeOff } from "@/lib/timeoff";
import { timeOffApiError, timeOffBody } from "@/lib/timeoff-api";
type Context = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, context: Context) {
  try {
    const user = await requireApprovedUser(), { id } = await context.params;
    return NextResponse.json(await saveTimeOff(user, await timeOffBody(req), id));
  } catch (error) { return timeOffApiError(error); }
}
export async function DELETE(req: Request, context: Context) {
  try {
    const user = await requireApprovedUser(), { id } = await context.params, body = await timeOffBody(req);
    return NextResponse.json(await removeTimeOff(user, id, body.version));
  } catch (error) { return timeOffApiError(error); }
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth";
import { retryTimeOffSync } from "@/lib/timeoff";
import { timeOffApiError } from "@/lib/timeoff-api";
export async function POST() {
  try { return NextResponse.json(await retryTimeOffSync(await requireApprovedUser())); }
  catch (error) { return timeOffApiError(error); }
}

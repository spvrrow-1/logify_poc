// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { handleApiError, jsonError } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { withEmployeesTransaction, synchronizeTimeOff } from "@/lib/timeoff";

// Locks or unlocks a whole month at once. Takes explicit ids rather than a
// year/month pair so the button acts on exactly the rows the admin can see —
// with a filter applied, locking timesheets that are off-screen would be a
// surprise.
export async function PATCH(req: Request) {
  try {
    const admin = await requireAdmin();
    const body = await req.json();

    if (!Array.isArray(body.ids) || body.ids.length === 0) return jsonError("No timesheets selected.");
    if (typeof body.locked !== "boolean") return jsonError("Invalid lock flag.");

    const ids = body.ids.map((id: unknown) => String(id));
    const sheets = await prisma.timesheet.findMany({ where: { id: { in: ids } }, select: { userId: true } });
    const owners = [...new Set(sheets.map((sheet) => sheet.userId))];
    const result = await withEmployeesTransaction(owners, async (tx) => {
      const updated = await tx.timesheet.updateMany({
        where: { id: { in: ids } },
        data: body.locked
          ? { lockedAt: new Date(), lockedByUserId: admin.id }
          : { lockedAt: null, lockedByUserId: null },
      });
      if (!body.locked) for (const owner of owners) await synchronizeTimeOff(tx, owner);
      return updated;
    });

    await recordAudit({
      actor: admin,
      action: body.locked ? "timesheet.lock_many" : "timesheet.unlock_many",
      summary: `${body.locked ? "Locked" : "Unlocked"} ${result.count} timesheet${result.count === 1 ? "" : "s"} at once`,
    });

    return NextResponse.json({ ok: true, updated: result.count });
  } catch (err) {
    return handleApiError(err);
  }
}

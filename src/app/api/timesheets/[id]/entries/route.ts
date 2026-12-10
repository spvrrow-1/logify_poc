// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { canEditTimesheet, CATEGORIES } from "@/lib/timesheets";
import { handleApiError, jsonError } from "@/lib/api";
import { isForeignEdit, recordAudit } from "@/lib/audit";
import { formatGermanDate } from "@/lib/dates";
import { assertNotTimeOffManaged, withEmployeeTransaction } from "@/lib/timeoff";
import { TimeOffError } from "@/lib/timeoff-rules";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireApprovedUser();
    const body = await req.json();

    const ts = await prisma.timesheet.findUnique({ where: { id } });
    if (!ts) return jsonError("Timesheet not found.", 404);
    if (!(await canEditTimesheet(user, ts))) return jsonError("This timesheet is locked.", 403);

    const date = String(body.date ?? "");
    const entry = await prisma.dayEntry.findUnique({ where: { timesheetId_date: { timesheetId: id, date } } });
    if (!entry) return jsonError("Day entry not found.", 404);

    const data: { hours?: number; category?: string; projectOptionId?: string | null; comment?: string | null } = {};
    if (body.hours !== undefined) {
      const hours = Number(body.hours);
      if (!Number.isFinite(hours) || hours < 0 || hours > 24) return jsonError("Hours must be between 0 and 24.");
      data.hours = hours;
    }
    if (body.category !== undefined) {
      if (!CATEGORIES.includes(body.category)) return jsonError("Invalid category.");
      data.category = body.category;
    }
    if (body.projectOptionId !== undefined) {
      if (body.projectOptionId === null) {
        data.projectOptionId = null;
      } else {
        // Verified rather than trusted: the client sends an id it picked from
        // the autocomplete, and a deleted project must not be re-attached.
        const project = await prisma.projectOption.findFirst({
          where: { id: String(body.projectOptionId), deletedAt: null },
          select: { id: true },
        });
        if (!project) return jsonError("Unknown project.");
        data.projectOptionId = project.id;
      }
    }
    if (body.comment !== undefined) data.comment = body.comment === null ? null : String(body.comment).slice(0, 500);

    await withEmployeeTransaction(ts.userId, async (tx) => {
      const currentSheet = await tx.timesheet.findUniqueOrThrow({ where: { id } });
      if (!(await canEditTimesheet(user, currentSheet, tx))) throw new TimeOffError("This timesheet is locked.", 403);
      const current = await tx.dayEntry.findUniqueOrThrow({ where: { id: entry.id } });
      if ((data.hours !== undefined && data.hours !== current.hours) || (data.category !== undefined && data.category !== current.category) ||
          (data.projectOptionId !== undefined && data.projectOptionId !== current.projectOptionId)) {
        await assertNotTimeOffManaged(tx, ts.userId, id, [date]);
      }
      await tx.dayEntry.update({ where: { id: entry.id }, data });
    });

    if (isForeignEdit(user, ts.userId)) {
      const changed: string[] = [];
      if (data.hours !== undefined && data.hours !== entry.hours) {
        changed.push(`hours ${entry.hours} → ${data.hours}`);
      }
      if (data.category !== undefined && data.category !== entry.category) {
        changed.push(`category ${entry.category} → ${data.category}`);
      }
      if (data.projectOptionId !== undefined && data.projectOptionId !== entry.projectOptionId) {
        changed.push("project changed");
      }
      if (data.comment !== undefined && data.comment !== entry.comment) changed.push("comment changed");
      if (changed.length > 0) {
        await recordAudit({
          actor: user,
          action: "entries.edit",
          summary: `Edited ${formatGermanDate(date)}: ${changed.join(", ")}`,
          subjectUserId: ts.userId,
          timesheetId: ts.id,
        });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

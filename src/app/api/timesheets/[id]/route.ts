// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { canEditTimesheet } from "@/lib/timesheets";
import { handleApiError, jsonError } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { monthLabel } from "@/lib/dates";
import { withEmployeeTransaction, synchronizeTimeOff } from "@/lib/timeoff";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireApprovedUser();
    const body = await req.json();

    const ts = await prisma.timesheet.findUnique({ where: { id } });
    if (!ts) return jsonError("Timesheet not found.", 404);

    // Handled before the edit guard on purpose: a locked sheet fails that
    // guard, so unlocking would be impossible if it ran first.
    if (body.locked !== undefined) {
      if (user.role !== "admin") return jsonError("Only an admin can lock a timesheet.", 403);
      if (typeof body.locked !== "boolean") return jsonError("Invalid lock flag.");
      await withEmployeeTransaction(ts.userId, async (tx) => {
        await tx.timesheet.update({
          where: { id },
          data: body.locked
            ? { lockedAt: new Date(), lockedByUserId: user.id }
            : { lockedAt: null, lockedByUserId: null },
        });
        if (!body.locked) await synchronizeTimeOff(tx, ts.userId);
      });
      await recordAudit({
        actor: user,
        action: body.locked ? "timesheet.lock" : "timesheet.unlock",
        summary: `${body.locked ? "Locked" : "Unlocked"} the ${monthLabel(ts)} timesheet`,
        subjectUserId: ts.userId,
        timesheetId: ts.id,
      });
      return NextResponse.json({ ok: true });
    }

    if (!(await canEditTimesheet(user, ts))) return jsonError("This timesheet is locked.", 403);

    const data: {
      showProjectColumn?: boolean;
      showCommentColumn?: boolean;
      showProjectBreakdown?: boolean;
      clientId?: string;
    } = {};
    if (typeof body.showProjectColumn === "boolean") data.showProjectColumn = body.showProjectColumn;
    if (typeof body.showCommentColumn === "boolean") data.showCommentColumn = body.showCommentColumn;
    if (typeof body.showProjectBreakdown === "boolean") data.showProjectBreakdown = body.showProjectBreakdown;

    // The breakdown cannot exist without per-day project data.
    if (!(data.showProjectColumn ?? ts.showProjectColumn)) data.showProjectBreakdown = false;

    if (body.clientId !== undefined) {
      if (user.role !== "admin") return jsonError("Only the admin can change the client of a timesheet.", 403);
      // A timesheet always has a client; there is nothing to clear it to.
      const clientId = body.clientId ? String(body.clientId) : "";
      if (!clientId) return jsonError("Pick a client for this timesheet.");
      const client = await prisma.client.findUnique({ where: { id: clientId } });
      if (!client) return jsonError("Client not found.", 404);
      const conflict = await prisma.timesheet.findFirst({
        where: { userId: ts.userId, clientId, year: ts.year, month: ts.month, NOT: { id: ts.id } },
      });
      if (conflict) return jsonError(`A ${ts.month}/${ts.year} timesheet with this client tag already exists for this person.`, 409);
      data.clientId = clientId;
    }

    await prisma.timesheet.update({ where: { id }, data });

    if (data.clientId !== undefined && data.clientId !== ts.clientId) {
      await recordAudit({
        actor: user,
        action: "timesheet.client",
        summary: `Changed the client on the ${monthLabel(ts)} timesheet`,
        subjectUserId: ts.userId,
        timesheetId: ts.id,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

// Permanent removal of a timesheet and its day entries (cascade). Admins may
// delete any timesheet; a developer may delete their own only while it's
// still in progress (not yet submitted) — once submitted it's a signed
// record and should be corrected, not deleted.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApprovedUser();
    const { id } = await params;
    const ts = await prisma.timesheet.findUnique({ where: { id } });
    if (!ts) return jsonError("Timesheet not found.", 404);

    const isOwner = ts.userId === user.id;
    if (user.role !== "admin") {
      if (!isOwner) return jsonError("Forbidden", 403);
      if (ts.consentChecked) return jsonError("Submitted timesheets can't be deleted — ask an admin if this needs to be removed.", 403);
    }

    await withEmployeeTransaction(ts.userId, async (tx) => {
      await tx.timesheet.delete({ where: { id } });
      await synchronizeTimeOff(tx, ts.userId);
    });
    await recordAudit({
      actor: user,
      action: "timesheet.delete",
      summary: `Deleted the ${monthLabel(ts)} timesheet and all its day entries`,
      subjectUserId: ts.userId,
      // No timesheetId: the row is gone, and pointing at it would dangle.
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

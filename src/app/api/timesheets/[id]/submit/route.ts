// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { canEditTimesheet } from "@/lib/timesheets";
import { monthLabel } from "@/lib/dates";
import { fullName } from "@/lib/names";
import { sendSubmissionNotification } from "@/lib/email";
import { handleApiError, jsonError } from "@/lib/api";
import { recordAudit } from "@/lib/audit";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireApprovedUser();

    const ts = await prisma.timesheet.findUnique({
      where: { id },
      include: { user: true, client: true },
    });
    if (!ts) return jsonError("Timesheet not found.", 404);
    if (ts.userId !== user.id && user.role !== "admin") return jsonError("Forbidden", 403);
    if (!(await canEditTimesheet(user, ts))) return jsonError("This timesheet is locked.", 403);
    if (ts.consentChecked) return NextResponse.json({ ok: true, consentCheckedAt: ts.consentCheckedAt });

    if (!ts.user.signatureImagePath) {
      return jsonError("A signature image is required before submitting. Upload one in the profile settings.", 409);
    }

    const consentCheckedAt = new Date();
    await prisma.timesheet.update({
      where: { id },
      data: { consentChecked: true, consentCheckedAt },
    });

    await recordAudit({
      actor: user,
      action: "timesheet.submit",
      summary:
        user.id === ts.userId
          ? `Submitted the ${monthLabel(ts)} timesheet`
          : `Submitted the ${monthLabel(ts)} timesheet on behalf of ${fullName(ts.user)}`,
      subjectUserId: ts.userId,
      timesheetId: ts.id,
    });

    // Notify the admin about developer submissions; the admin submitting their
    // own sheet doesn't need an email to themselves.
    if (ts.user.role !== "admin") {
      await sendSubmissionNotification({
        developerName: fullName(ts.user),
        monthLabel: monthLabel(ts),
        clientName: ts.client?.name ?? null,
      });
    }

    return NextResponse.json({ ok: true, consentCheckedAt: consentCheckedAt.toISOString() });
  } catch (err) {
    return handleApiError(err);
  }
}

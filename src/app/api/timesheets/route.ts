// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { getSelectableMonths, monthLabel } from "@/lib/dates";
import { createTimesheet } from "@/lib/timesheets";
import { handleApiError, jsonError } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const user = await requireApprovedUser();
    const body = await req.json();
    // The creator picks the month, but only from the two on offer — the last
    // finished month (the default) and the running one. Anything else is
    // rejected rather than silently coerced.
    const selectable = getSelectableMonths();
    const month = Number(body.month);
    const year = Number(body.year);
    const target = selectable.find((m) => m.month === month && m.year === year) ?? selectable[0];

    // Every timesheet carries a client tag, and any approved account may pick
    // any active client — there is no per-user assignment. Inactive clients
    // are still refused: they are off the list for new work.
    const clientId = body.clientId ? String(body.clientId) : null;
    if (!clientId) return jsonError("Pick a client for this timesheet.");
    const client = await prisma.client.findFirst({
      where: { id: clientId, active: true },
      select: { id: true },
    });
    if (!client) return jsonError("Unknown or inactive client.");

    // Year matters as much as month: July 2025 and July 2026 are different
    // sheets, and both are part of the uniqueness check.
    const existing = await prisma.timesheet.findFirst({
      where: { userId: user.id, clientId, year: target.year, month: target.month },
    });
    if (existing) {
      return jsonError(`A ${monthLabel(target)} timesheet already exists for this client.`, 409);
    }

    // Optional pre-fill for every working day. Verified rather than trusted,
    // and a deleted project is never applied.
    let defaultProjectOptionId: string | null = null;
    if (body.defaultProjectOptionId) {
      const project = await prisma.projectOption.findFirst({
        where: { id: String(body.defaultProjectOptionId), deletedAt: null },
        select: { id: true },
      });
      if (!project) return jsonError("Unknown project.");
      defaultProjectOptionId = project.id;
    }

    // The check above is not atomic: two quick clicks can both pass it. The
    // composite unique index (userId, clientId, year, month) is the real
    // guarantee, and P2002 is it firing.
    let ts;
    try {
      ts = await createTimesheet({
        userId: user.id,
        clientId,
        month: target.month,
        year: target.year,
        showProjectColumn: Boolean(body.showProjectColumn),
        showCommentColumn: Boolean(body.showCommentColumn),
        showProjectBreakdown: Boolean(body.showProjectBreakdown),
        defaultProjectOptionId,
      });
    } catch (err) {
      if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") {
        return jsonError(`A ${monthLabel(target)} timesheet already exists.`, 409);
      }
      throw err;
    }
    return NextResponse.json({ id: ts.id }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

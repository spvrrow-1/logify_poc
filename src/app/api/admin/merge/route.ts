// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { generateMergedPdf } from "@/lib/pdf/generate";
import { getActiveMonth, MONTH_ABBR } from "@/lib/dates";
import { handleApiError, jsonError } from "@/lib/api";

export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = await req.json();
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String) : [];
    if (ids.length === 0) return jsonError("Select at least one timesheet.");

    const timesheets = await prisma.timesheet.findMany({
      where: { id: { in: ids } },
      include: { user: true, client: true, entries: true },
    });
    if (timesheets.length !== ids.length) return jsonError("Some selected timesheets no longer exist.", 404);

    // Preserve the admin's selection order.
    const byId = new Map(timesheets.map((ts) => [ts.id, ts]));
    const ordered = ids.map((id) => byId.get(id)!);

    const pdf = await generateMergedPdf(ordered);
    const active = getActiveMonth();

    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="TimesheetsMerged ${MONTH_ABBR[active.month - 1]}.pdf"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

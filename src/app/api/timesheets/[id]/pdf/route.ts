// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { canViewTimesheet } from "@/lib/timesheets";
import { timesheetPdfFilename } from "@/lib/filename";
import { generateTimesheetPdf } from "@/lib/pdf/generate";
import { handleApiError, jsonError } from "@/lib/api";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireApprovedUser();

    const ts = await prisma.timesheet.findUnique({
      where: { id },
      include: { user: true, client: true, entries: true },
    });
    if (!ts || !canViewTimesheet(user, ts)) return jsonError("Timesheet not found.", 404);

    const pdf = await generateTimesheetPdf(ts);
    const filename = timesheetPdfFilename(ts);

    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

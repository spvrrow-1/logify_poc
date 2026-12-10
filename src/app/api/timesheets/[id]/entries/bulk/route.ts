// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { canEditTimesheet, CATEGORIES } from "@/lib/timesheets";
import { handleApiError, jsonError } from "@/lib/api";
import { isForeignEdit, recordAudit } from "@/lib/audit";
import { withEmployeeTransaction } from "@/lib/timeoff";
import { isTimeOffDay, TimeOffError } from "@/lib/timeoff-rules";

interface EntryPatch {
  date: string;
  hours?: number;
  category?: string;
  projectOptionId?: string | null;
}

// One request for a whole bulk edit. Filling 31 days one PATCH at a time would
// be visibly slow and would strobe the save indicator; it also makes undo a
// single round trip rather than 31.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireApprovedUser();
    const body = await req.json();

    const ts = await prisma.timesheet.findUnique({ where: { id } });
    if (!ts) return jsonError("Timesheet not found.", 404);
    if (!(await canEditTimesheet(user, ts))) return jsonError("This timesheet is locked.", 403);

    if (!Array.isArray(body.entries) || body.entries.length === 0) return jsonError("No entries to update.");
    if (body.entries.length > 62) return jsonError("Too many entries in one request.");

    // Every project id referenced is resolved once, rather than per row.
    const projectIds = [
      ...new Set(
        (body.entries as EntryPatch[])
          .map((e) => e.projectOptionId)
          .filter((v): v is string => typeof v === "string" && v.length > 0)
      ),
    ];
    const knownProjects = projectIds.length
      ? (await prisma.projectOption.findMany({ where: { id: { in: projectIds }, deletedAt: null }, select: { id: true } })).map(
          (p) => p.id
        )
      : [];

    const updates: { date: string; data: { hours?: number; category?: string; projectOptionId?: string | null } }[] = [];
    for (const raw of body.entries as EntryPatch[]) {
      const date = String(raw.date ?? "");
      if (!date) return jsonError("Every entry needs a date.");

      const data: { hours?: number; category?: string; projectOptionId?: string | null } = {};
      if (raw.hours !== undefined) {
        const hours = Number(raw.hours);
        if (!Number.isFinite(hours) || hours < 0 || hours > 24) return jsonError("Hours must be between 0 and 24.");
        data.hours = hours;
      }
      if (raw.category !== undefined) {
        if (!CATEGORIES.includes(raw.category as (typeof CATEGORIES)[number])) return jsonError("Invalid category.");
        data.category = raw.category;
      }
      if (raw.projectOptionId !== undefined) {
        if (raw.projectOptionId === null) data.projectOptionId = null;
        else {
          if (!knownProjects.includes(raw.projectOptionId)) return jsonError("Unknown project.");
          data.projectOptionId = raw.projectOptionId;
        }
      }
      if (Object.keys(data).length === 0) continue;

      updates.push({ date, data });
    }

    if (updates.length === 0) return jsonError("Nothing to update.");
    const result = await withEmployeeTransaction(ts.userId, async (tx) => {
      const currentSheet = await tx.timesheet.findUniqueOrThrow({ where: { id } });
      if (!(await canEditTimesheet(user, currentSheet, tx))) throw new TimeOffError("This timesheet is locked.", 403);
      const owner = await tx.user.findUniqueOrThrow({ where: { id: ts.userId }, select: { timeOffSyncEnabled: true } });
      const entries = await tx.dayEntry.findMany({ where: { timesheetId: id }, include: { timeOffSync: true } });
      const leave = owner.timeOffSyncEnabled
        ? await tx.timeOffDay.findMany({ where: { userId: ts.userId, date: { in: updates.map((update) => update.date) }, entry: { deletedAt: null } }, select: { date: true } })
        : [];
      const leaveDates = new Set(leave.map((day) => day.date));
      const current = new Map(entries.map((entry) => [entry.date, {
        date: entry.date, hours: entry.hours, category: entry.category, projectOptionId: entry.projectOptionId,
        comment: entry.comment, timeOffManaged: owner.timeOffSyncEnabled && (Boolean(entry.timeOffSync) || leaveDates.has(entry.date)),
      }]));
      const skippedDates = new Set<string>();
      let updated = 0;
      // Recheck under the employee lock: another window may have recorded
      // vacation since the editor loaded. Fill the remaining days normally.
      for (const update of updates) {
        const entry = current.get(update.date);
        if (!entry) throw new TimeOffError("Day entry not found.", 404);
        if (entry.timeOffManaged || (body.intent !== "undo" && isTimeOffDay(entry))) { skippedDates.add(update.date); continue; }
        await tx.dayEntry.updateMany({ where: { timesheetId: id, date: update.date }, data: update.data });
        Object.assign(entry, update.data);
        updated++;
      }
      return { updated, skippedDates: [...skippedDates], entries: [...new Set(updates.map((update) => update.date))].map((date) => current.get(date)!) };
    });

    if (result.updated > 0 && isForeignEdit(user, ts.userId)) {
      await recordAudit({
        actor: user,
        action: "entries.bulk_edit",
        summary: `Bulk-edited ${result.updated} day${result.updated === 1 ? "" : "s"}`,
        subjectUserId: ts.userId,
        timesheetId: ts.id,
      });
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import type { Timesheet, User } from "@prisma/client";
import { prisma } from "./db";
import { daysInMonth, isoDate, isWeekend } from "./dates";
import { getHolidayMap } from "./holidays";
import type { Prisma } from "@prisma/client";
import { withEmployeeTransaction, synchronizeTimeOff } from "./timeoff";
import { EDITABLE_MONTH_WINDOW } from "./timesheet-rules";
export { EDITABLE_MONTH_WINDOW } from "./timesheet-rules";

export const CATEGORIES = ["none", "holiday", "timeoff", "unpaid_timeoff", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  none: "—",
  holiday: "Holiday",
  timeoff: "Time Off",
  unpaid_timeoff: "Unpaid Time Off",
  other: "Other",
};

// The printed timesheet is a German document, the interface is not.
export const CATEGORY_LABELS_DE: Record<Category, string> = {
  none: "—",
  holiday: "Feiertag",
  timeoff: "Urlaub",
  unpaid_timeoff: "Unbezahlter Urlaub",
  other: "Sonstiges",
};

export async function createTimesheet(params: {
  userId: string;
  clientId: string;
  month: number;
  year: number;
  showProjectColumn: boolean;
  showCommentColumn: boolean;
  showProjectBreakdown: boolean;
  // Optional: pre-fills every working day, because most people spend the whole
  // month on one project and would otherwise type it 22 times.
  defaultProjectOptionId?: string | null;
}): Promise<Timesheet> {
  const { userId, clientId, month, year, showProjectColumn, showCommentColumn } = params;
  const showProjectBreakdown = params.showProjectBreakdown && showProjectColumn;
  const holidays = await getHolidayMap(year);
  const numDays = daysInMonth(year, month);

  const entries = Array.from({ length: numDays }, (_, i) => {
    const date = isoDate(year, month, i + 1);
    const isHoliday = holidays.has(date);
    const working = !isHoliday && !isWeekend(date);
    return {
      date,
      hours: working ? 8 : 0,
      category: isHoliday ? "holiday" : "none",
      projectOptionId: working ? params.defaultProjectOptionId ?? null : null,
    };
  });

  return withEmployeeTransaction(userId, async (tx) => {
    const created = await tx.timesheet.create({
      data: {
        userId,
        clientId,
        month,
        year,
        showProjectColumn,
        showCommentColumn,
        showProjectBreakdown,
        entries: { create: entries },
      },
    });
    await synchronizeTimeOff(tx, userId);
    return created;
  });
}

// How many months back a developer may still edit. Two, so starting the
// running month does not immediately freeze the one they are still filling
// in: with August open, July stays editable and only locks once September
// exists.

// Submission does not lock — corrections stay possible per spec. With multiple
// clients, all sheets of the same month share a slot, since the window counts
// distinct months rather than timesheets.
export async function isEditableByDeveloper(ts: Timesheet, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  const later = await db.timesheet.findMany({
    where: {
      userId: ts.userId,
      OR: [{ year: { gt: ts.year } }, { year: ts.year, month: { gt: ts.month } }],
    },
    select: { year: true, month: true },
  });
  const distinctMonths = new Set(later.map((t) => `${t.year}-${t.month}`));
  return distinctMonths.size < EDITABLE_MONTH_WINDOW;
}

export async function canEditTimesheet(user: User, ts: Timesheet, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  // An admin lock outranks everything, including the admin who set it — the
  // way back in is to unlock, so the freeze is never silently bypassed.
  if (ts.lockedAt) return false;
  if (user.role === "admin") return true;
  if (ts.userId !== user.id) return false;
  return isEditableByDeveloper(ts, db);
}

export function canViewTimesheet(user: User, ts: Timesheet): boolean {
  return user.role === "admin" || ts.userId === user.id;
}

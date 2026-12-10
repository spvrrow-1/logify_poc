// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "./db";
import type { Category } from "./timesheets";

// Payroll needs the split rather than one number: worked time, public holidays
// and paid leave are separate lines on a payslip. These are the app's own
// categories, renamed only where the internal name would be cryptic outside it
// — "none" means time actually worked.
export type PayrollCategory = "worked" | "holiday" | "timeOff" | "unpaidTimeOff" | "other";

const CATEGORY_KEYS: Record<Category, PayrollCategory> = {
  none: "worked",
  holiday: "holiday",
  timeoff: "timeOff",
  unpaid_timeoff: "unpaidTimeOff",
  other: "other",
};

// "missing" is the state payroll most needs: a timesheet listing can only show
// sheets that exist, so somebody who filled in nothing is invisible there.
export type PayrollState = "missing" | "open" | "done";

export interface PayrollTimesheet {
  id: string;
  client: string;
  hours: number;
  submitted: boolean;
  submittedAt: string | null;
  locked: boolean;
}

export interface PayrollPerson {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  state: PayrollState;
  totalHours: number;
  hoursByCategory: Record<PayrollCategory, number>;
  timesheets: PayrollTimesheet[];
}

// Hours are floats, so a month of half-days sums to values like 7.999…. Every
// figure is rounded once, here, so the endpoint and anything downstream agree.
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// Starts from the people rather than the timesheets, the same way the roster
// page does, so an approved account with nothing filled in comes back as
// "missing" instead of being absent from the payload.
export async function getPayrollMonth(month: number, year: number): Promise<PayrollPerson[]> {
  const [people, timesheets] = await Promise.all([
    prisma.user.findMany({
      where: { status: "approved" },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.timesheet.findMany({
      where: { year, month },
      include: {
        client: { select: { name: true } },
        entries: { select: { hours: true, category: true } },
      },
    }),
  ]);

  return people.map((person) => {
    const own = timesheets.filter((t) => t.userId === person.id);
    const byCategory: Record<PayrollCategory, number> = { worked: 0, holiday: 0, timeOff: 0, unpaidTimeOff: 0, other: 0 };
    let total = 0;

    for (const ts of own) {
      for (const entry of ts.entries) {
        total += entry.hours;
        // `category` is a plain string column, so an unrecognised value must
        // still land somewhere — otherwise the split stops matching the total.
        byCategory[CATEGORY_KEYS[entry.category as Category] ?? "other"] += entry.hours;
      }
    }

    return {
      userId: person.id,
      email: person.email,
      firstName: person.firstName,
      lastName: person.lastName,
      role: person.role,
      state: own.length === 0 ? "missing" : own.every((t) => t.consentChecked) ? "done" : "open",
      totalHours: round2(total),
      hoursByCategory: {
        worked: round2(byCategory.worked),
        holiday: round2(byCategory.holiday),
        timeOff: round2(byCategory.timeOff),
        unpaidTimeOff: round2(byCategory.unpaidTimeOff),
        other: round2(byCategory.other),
      },
      timesheets: own.map((ts) => ({
        id: ts.id,
        client: ts.client.name,
        hours: round2(ts.entries.reduce((sum, e) => sum + e.hours, 0)),
        submitted: ts.consentChecked,
        submittedAt: ts.consentCheckedAt?.toISOString() ?? null,
        locked: ts.lockedAt !== null,
      })),
    };
  });
}

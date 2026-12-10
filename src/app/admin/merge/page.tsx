// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import { getActiveMonth, MONTH_ABBR, monthLabel } from "@/lib/dates";
import { fullName } from "@/lib/names";
import AppShell from "@/components/AppShell";
import MergeTool from "@/components/admin/MergeTool";

export default async function AdminMergePage() {
  const user = await requireAdminPageUser();
  const timesheets = await prisma.timesheet.findMany({
    include: { user: true, client: true, entries: { select: { hours: true } } },
    orderBy: [{ year: "desc" }, { month: "desc" }, { user: { lastName: "asc" } }],
  });

  const active = getActiveMonth();

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold tracking-tight">Merge timesheets</h1>
      <p className="mt-1 text-sm text-ink-500">
        Select timesheets in the order they should appear — the merged PDF follows your selection order.
      </p>
      <MergeTool
        defaultFilename={`TimesheetsMerged ${MONTH_ABBR[active.month - 1]}`}
        timesheets={timesheets.map((ts) => ({
          id: ts.id,
          person: fullName(ts.user),
          month: monthLabel(ts),
          client: ts.client.name,
          hours: ts.entries.reduce((s, e) => s + e.hours, 0),
          submitted: ts.consentChecked,
        }))}
      />
    </AppShell>
  );
}

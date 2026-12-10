// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import Link from "next/link";
import { requireApprovedPageUser } from "@/lib/pageAuth";
import { prisma } from "@/lib/db";
import { getActiveMonth, getSelectableMonths, monthLabel } from "@/lib/dates";
import { EDITABLE_MONTH_WINDOW } from "@/lib/timesheets";
import AppShell from "@/components/AppShell";
import NewTimesheetButton from "@/components/NewTimesheetButton";

export default async function TimesheetsPage() {
  const user = await requireApprovedPageUser();

  const active = getActiveMonth();

  const [timesheets, startableClients, projects] = await Promise.all([
    prisma.timesheet.findMany({
      where: { userId: user.id },
      include: { client: true, entries: { select: { hours: true } } },
      orderBy: [{ year: "desc" }, { month: "desc" }, { createdAt: "desc" }],
    }),
    // Nobody is tied to a client: every approved account starts a sheet for
    // whichever active client it likes.
    prisma.client.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.projectOption.findMany({ where: { active: true, deletedAt: null }, orderBy: { name: "asc" } }),
  ]);

  // What is still free per month, worked out here rather than in the dialog:
  // one month may be fully taken while the other isn't. Every timesheet needs
  // a client — there is no untagged variant.
  const monthOptions = getSelectableMonths().map((m) => ({
    month: m.month,
    year: m.year,
    label: monthLabel(m),
    clientIds: startableClients
      .filter((c) => !timesheets.some((t) => t.year === m.year && t.month === m.month && t.clientId === c.id))
      .map((c) => c.id),
  }));

  const canStartAnything = monthOptions.some((m) => m.clientIds.length > 0);

  // Mirrors isEditableByDeveloper: the two most recent distinct months stay
  // open. Comparing month keys, not timesheets, so two clients in one month
  // count once.
  const openMonths = [...new Set(timesheets.map((t) => `${t.year}-${String(t.month).padStart(2, "0")}`))]
    .sort()
    .reverse()
    .slice(0, EDITABLE_MONTH_WINDOW);

  return (
    <AppShell user={user}>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My hours</h1>
          <p className="mt-1 text-sm text-ink-500">
            Active month: <span className="font-medium text-ink-300">{monthLabel(active)}</span>
          </p>
        </div>
        {canStartAnything && (
          <NewTimesheetButton
            clients={startableClients.map((c) => ({ id: c.id, name: c.name }))}
            months={monthOptions}
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
          />
        )}
      </div>

      {/* The only reason left to be unable to start anything: the instance has
          no active client at all. Say so rather than just hiding the button. */}
      {startableClients.length === 0 && (
        <div className="mb-6 rounded-2xl border border-warn-400/30 bg-warn-400/10 px-5 py-4 text-sm text-warn-400">
          There are no active clients yet, so a timesheet cannot be started. Ask an admin to add one.
        </div>
      )}

      {timesheets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-surface-600 bg-surface-900/50 p-12 text-center">
          <p className="text-ink-300">No timesheets yet.</p>
          <p className="mt-1 text-sm text-ink-500">Start your {monthLabel(active)} timesheet to begin logging hours.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {timesheets.map((ts) => {
            const total = ts.entries.reduce((s, e) => s + e.hours, 0);
            const openMonth = openMonths.includes(`${ts.year}-${String(ts.month).padStart(2, "0")}`);
            return (
              <Link
                key={ts.id}
                href={`/timesheets/${ts.id}`}
                className="group rounded-2xl border border-surface-700 bg-surface-900 p-5 transition hover:border-accent-500/50 hover:bg-surface-850"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-semibold">{monthLabel(ts)}</div>
                    <div className="mt-0.5 text-sm text-ink-500">{ts.client.name}</div>
                  </div>
                  {ts.consentChecked ? (
                    <span className="rounded-full bg-success-400/15 px-2.5 py-1 text-[11px] font-semibold text-success-400">
                      Submitted
                    </span>
                  ) : (
                    <span className="rounded-full bg-warn-400/15 px-2.5 py-1 text-[11px] font-semibold text-warn-400">
                      In progress
                    </span>
                  )}
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <div className="text-2xl font-bold tabular-nums">{Number.isInteger(total) ? total : total.toFixed(2)}</div>
                    <div className="text-xs text-ink-500">hours total</div>
                  </div>
                  {/* "Locked" is reserved for an admin lock; a month that has
                      simply moved out of the editable window is "Closed". */}
                  <span className="text-xs text-ink-500">
                    {ts.lockedAt ? "Locked" : openMonth ? "Editable" : "Closed"}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}

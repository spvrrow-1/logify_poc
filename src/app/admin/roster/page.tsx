// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import { getActiveMonth, MONTH_NAMES, monthLabel } from "@/lib/dates";
import { fullName } from "@/lib/names";
import AppShell from "@/components/AppShell";

interface Filters {
  month?: string;
  year?: string;
}

type PersonState = "missing" | "open" | "done";

const STATE_STYLES: Record<PersonState, string> = {
  missing: "bg-danger-400/15 text-danger-400",
  open: "bg-warn-400/15 text-warn-400",
  done: "bg-success-400/15 text-success-400",
};

const STATE_LABELS: Record<PersonState, string> = {
  missing: "Nothing started",
  open: "In progress",
  done: "Submitted",
};

// The timesheet list can only show sheets that exist, so someone who filled in
// nothing is invisible there. This page starts from the people instead, which
// is the only way absence shows up.
//
// Nobody is tied to a client, so there is no per-client expectation to check:
// what is expected of a person is at least one submitted timesheet.
export default async function AdminRosterPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const user = await requireAdminPageUser();
  const filters = await searchParams;
  const active = getActiveMonth();
  const month = Number(filters.month) || active.month;
  const year = Number(filters.year) || active.year;

  const [people, timesheets, years] = await Promise.all([
    prisma.user.findMany({
      where: { status: "approved" },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.timesheet.findMany({
      where: { year, month },
      include: { client: true, entries: { select: { hours: true } } },
    }),
    prisma.timesheet
      .findMany({ select: { year: true }, distinct: ["year"] })
      .then((r) => [...new Set([...r.map((t) => t.year), active.year])].sort((a, b) => b - a)),
  ]);

  const rows = people.map((person) => {
    const own = timesheets.filter((t) => t.userId === person.id);
    const state: PersonState =
      own.length === 0 ? "missing" : own.every((t) => t.consentChecked) ? "done" : "open";
    return {
      person,
      sheets: own,
      state,
      hours: own.reduce((sum, t) => sum + t.entries.reduce((s, e) => s + e.hours, 0), 0),
    };
  });

  const counts = {
    missing: rows.filter((r) => r.state === "missing").length,
    open: rows.filter((r) => r.state === "open").length,
    done: rows.filter((r) => r.state === "done").length,
  };

  const selectCls =
    "rounded-lg border border-surface-600 bg-surface-850 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500";

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold tracking-tight">Who has submitted</h1>
      <p className="mt-1 text-sm text-ink-500">
        Every approved account and what they have for {monthLabel({ month, year })}, including the ones who
        haven&apos;t started.
      </p>

      <form method="get" className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-surface-700 bg-surface-900 px-4 py-3">
        <select name="month" defaultValue={String(month)} className={selectCls}>
          {MONTH_NAMES.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </select>
        <select name="year" defaultValue={String(year)} className={selectCls}>
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <button type="submit" className="rounded-lg bg-surface-700 px-3.5 py-1.5 text-sm font-medium transition hover:bg-surface-600">
          Show
        </button>
        <span className="ml-auto flex flex-wrap gap-2 text-xs">
          {(["missing", "open", "done"] as PersonState[])
            .filter((s) => counts[s] > 0)
            .map((s) => (
              <span key={s} className={`rounded-full px-2.5 py-1 font-semibold ${STATE_STYLES[s]}`}>
                {counts[s]} {STATE_LABELS[s].toLowerCase()}
              </span>
            ))}
        </span>
      </form>

      <div className="mt-5 overflow-x-auto rounded-2xl border border-surface-700 bg-surface-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-700 text-left text-xs uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-4 py-3 font-medium">Timesheets</th>
              <th className="px-4 py-3 text-right font-medium">Hours</th>
              <th className="px-4 py-3 font-medium">State</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-ink-500">Nobody is approved yet.</td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.person.id} className="border-b border-surface-800 last:border-b-0 hover:bg-surface-850">
                <td className="px-4 py-2.5 font-medium">
                  {fullName(row.person)}
                  {row.person.role === "admin" && (
                    <span className="ml-2 rounded-full bg-accent-600/20 px-2 py-0.5 text-[11px] font-semibold text-accent-400">
                      Admin
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  {row.sheets.length === 0 ? (
                    <span className="text-ink-500">—</span>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {row.sheets.map((ts) => (
                        <Link
                          key={ts.id}
                          href={`/timesheets/${ts.id}`}
                          className="rounded-full border border-surface-600 px-2.5 py-1 text-xs transition hover:border-accent-500/60 hover:text-accent-400"
                          title={ts.lockedAt ? "Locked" : ts.consentChecked ? "Submitted" : "In progress"}
                        >
                          {ts.client.name}
                          <span className="ml-1.5 text-ink-500">
                            {ts.lockedAt ? "🔒" : ts.consentChecked ? "✓" : "…"}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-ink-300">
                  {row.sheets.length === 0 ? "—" : Number.isInteger(row.hours) ? row.hours : row.hours.toFixed(2)}
                </td>
                <td className="px-4 py-2.5">
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATE_STYLES[row.state]}`}>
                    {STATE_LABELS[row.state]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}

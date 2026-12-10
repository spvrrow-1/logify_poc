// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import { monthLabel, MONTH_NAMES } from "@/lib/dates";
import { fullName } from "@/lib/names";
import AppShell from "@/components/AppShell";
import TimesheetRowMenu from "@/components/admin/TimesheetRowMenu";
import MonthLockButton from "@/components/admin/MonthLockButton";
import Link from "next/link";
import { Fragment } from "react";

interface Filters {
  developer?: string;
  client?: string;
  month?: string;
  year?: string;
  status?: string;
}

export default async function AdminTimesheetsPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const user = await requireAdminPageUser();
  const filters = await searchParams;

  const where: Record<string, unknown> = {};
  if (filters.developer) where.userId = filters.developer;
  if (filters.client) where.clientId = filters.client;
  if (filters.month) where.month = Number(filters.month);
  if (filters.year) where.year = Number(filters.year);
  if (filters.status === "submitted") where.consentChecked = true;
  if (filters.status === "open") where.consentChecked = false;

  const [timesheets, developers, clients] = await Promise.all([
    prisma.timesheet.findMany({
      where,
      include: { user: true, client: true, entries: { select: { hours: true } } },
      orderBy: [{ year: "desc" }, { month: "desc" }, { user: { lastName: "asc" } }],
    }),
    prisma.user.findMany({ where: { status: "approved" }, orderBy: { lastName: "asc" } }),
    prisma.client.findMany({ orderBy: { name: "asc" } }),
  ]);

  const years = [...new Set(await prisma.timesheet.findMany({ select: { year: true }, distinct: ["year"] }).then((r) => r.map((t) => t.year)))].sort((a, b) => b - a);

  // Grouped by month so an admin can work a month at a time and lock it in one
  // go. The query is already ordered year desc, month desc, so groups come out
  // newest first without a second sort.
  const groups: { key: string; label: string; rows: typeof timesheets }[] = [];
  for (const ts of timesheets) {
    const key = `${ts.year}-${ts.month}`;
    const group = groups.find((g) => g.key === key);
    if (group) group.rows.push(ts);
    else groups.push({ key, label: monthLabel(ts), rows: [ts] });
  }

  // The roster opens on whatever month is filtered here, so the two views stay
  // in step; with no filter it falls back to its own default.
  const rosterQuery: Record<string, string> = {};
  if (filters.month) rosterQuery.month = filters.month;
  if (filters.year) rosterQuery.year = filters.year;

  const selectCls = "rounded-lg border border-surface-600 bg-surface-850 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500";

  return (
    <AppShell user={user}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">All timesheets</h1>
          <p className="mt-1 text-sm text-ink-500">{timesheets.length} timesheet{timesheets.length === 1 ? "" : "s"} matching</p>
        </div>
        {/* The roster is a view of this same data, so it lives here rather
            than in the navigation. */}
        <Link
          href={{ pathname: "/admin/roster", query: rosterQuery }}
          className="rounded-xl border border-surface-600 bg-surface-800 px-4 py-2 text-sm font-medium transition hover:bg-surface-700"
        >
          Who submitted
        </Link>
      </div>

      <form method="get" className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-surface-700 bg-surface-900 px-4 py-3">
        <select name="developer" defaultValue={filters.developer ?? ""} className={selectCls}>
          <option value="">All people</option>
          {developers.map((d) => (
            <option key={d.id} value={d.id}>{d.firstName} {d.lastName}</option>
          ))}
        </select>
        <select name="client" defaultValue={filters.client ?? ""} className={selectCls}>
          <option value="">All clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select name="month" defaultValue={filters.month ?? ""} className={selectCls}>
          <option value="">Any month</option>
          {MONTH_NAMES.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </select>
        <select name="year" defaultValue={filters.year ?? ""} className={selectCls}>
          <option value="">Any year</option>
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <select name="status" defaultValue={filters.status ?? ""} className={selectCls}>
          <option value="">Any status</option>
          <option value="submitted">Submitted</option>
          <option value="open">In progress</option>
        </select>
        <button type="submit" className="rounded-lg bg-surface-700 px-3.5 py-1.5 text-sm font-medium transition hover:bg-surface-600">
          Filter
        </button>
        <Link href="/admin/timesheets" className="text-sm text-ink-500 transition hover:text-ink-300">Reset</Link>
      </form>

      <div className="mt-5 overflow-x-auto rounded-2xl border border-surface-700 bg-surface-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-700 text-left text-xs uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-4 py-3 font-medium">Month</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 text-right font-medium">Hours</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="w-28 px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {timesheets.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-ink-500">No timesheets match these filters.</td>
              </tr>
            )}
            {groups.map((group) => (
              <Fragment key={group.key}>
                <tr className="border-b border-surface-700 bg-surface-850">
                  <td colSpan={6} className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-sm font-semibold">
                        {group.label}
                        <span className="ml-2 font-normal text-ink-500">
                          {group.rows.length} timesheet{group.rows.length === 1 ? "" : "s"}
                          {group.rows.some((t) => t.lockedAt) &&
                            ` · ${group.rows.filter((t) => t.lockedAt).length} locked`}
                        </span>
                      </span>
                      <MonthLockButton
                        ids={group.rows.map((t) => t.id)}
                        allLocked={group.rows.every((t) => t.lockedAt !== null)}
                      />
                    </div>
                  </td>
                </tr>
                {group.rows.map((ts) => {
                  const total = ts.entries.reduce((s, e) => s + e.hours, 0);
                  return (
                <tr key={ts.id} className="border-b border-surface-800 transition-colors last:border-b-0 hover:bg-surface-850">
                  <td className="px-4 py-2.5">
                    <Link href={`/timesheets/${ts.id}`} className="font-medium transition hover:text-accent-400">
                      {fullName(ts.user)}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">{monthLabel(ts)}</td>
                  <td className="px-4 py-2.5">{ts.client.name}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{Number.isInteger(total) ? total : total.toFixed(2)}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ts.consentChecked ? (
                        <span className="rounded-full bg-success-400/15 px-2.5 py-1 text-[11px] font-semibold text-success-400">
                          Submitted {ts.consentCheckedAt?.toLocaleDateString("de-DE")}
                        </span>
                      ) : (
                        <span className="rounded-full bg-warn-400/15 px-2.5 py-1 text-[11px] font-semibold text-warn-400">In progress</span>
                      )}
                      {/* "Locked" means an admin locked it — nothing else. */}
                      {ts.lockedAt && (
                        <span className="rounded-full bg-surface-700 px-2.5 py-1 text-[11px] font-semibold text-ink-100">Locked</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      <a
                        href={`/api/timesheets/${ts.id}/pdf`}
                        title="Download PDF"
                        className="flex h-8 items-center rounded-lg px-2.5 text-xs font-semibold text-ink-300 transition hover:bg-surface-700 hover:text-ink-100"
                      >
                        PDF
                      </a>
                      <TimesheetRowMenu
                        timesheetId={ts.id}
                        currentClientId={ts.clientId}
                        clients={clients.filter((c) => c.active || c.id === ts.clientId).map((c) => ({ id: c.id, name: c.name }))}
                        locked={ts.lockedAt !== null}
                      />
                    </div>
                  </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}

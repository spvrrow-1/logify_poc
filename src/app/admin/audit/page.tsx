// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import { fullName } from "@/lib/names";
import AppShell from "@/components/AppShell";

const PAGE_SIZE = 100;

interface Filters {
  actor?: string;
  subject?: string;
  action?: string;
  page?: string;
}

// Every admin, not only the superadmin: admins are the ones editing, locking
// and deleting, so they are exactly who the log has to hold accountable — and
// a log one person can read is a formality rather than a control.
export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const user = await requireAdminPageUser();
  const filters = await searchParams;
  const page = Math.max(0, Number(filters.page ?? 0) || 0);

  const where: Record<string, unknown> = {};
  if (filters.actor) where.actorUserId = filters.actor;
  if (filters.subject) where.subjectUserId = filters.subject;
  if (filters.action) where.action = { startsWith: filters.action };

  const [entries, total, people] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { at: "desc" },
      take: PAGE_SIZE,
      skip: page * PAGE_SIZE,
    }),
    prisma.auditLog.count({ where }),
    prisma.user.findMany({ orderBy: { lastName: "asc" } }),
  ]);

  const nameById = new Map(people.map((p) => [p.id, fullName(p)]));
  const selectCls =
    "rounded-lg border border-surface-600 bg-surface-850 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500";

  const AREAS = [
    { value: "entries", label: "Hours edits" },
    { value: "timesheet", label: "Timesheets" },
    { value: "user", label: "Access" },
    { value: "project", label: "Projects" },
    { value: "client", label: "Clients" },
  ];

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold tracking-tight">Audit log</h1>
      <p className="mt-1 text-sm text-ink-500">
        Who changed what, and when. Append-only — nothing in the app edits or removes an entry.
      </p>

      <form method="get" className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-surface-700 bg-surface-900 px-4 py-3">
        <select name="actor" defaultValue={filters.actor ?? ""} className={selectCls}>
          <option value="">Anyone acting</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{fullName(p)}</option>
          ))}
        </select>
        <select name="subject" defaultValue={filters.subject ?? ""} className={selectCls}>
          <option value="">Anyone affected</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{fullName(p)}</option>
          ))}
        </select>
        <select name="action" defaultValue={filters.action ?? ""} className={selectCls}>
          <option value="">Any area</option>
          {AREAS.map((a) => (
            <option key={a.value} value={a.value}>{a.label}</option>
          ))}
        </select>
        <button type="submit" className="rounded-lg bg-surface-700 px-3.5 py-1.5 text-sm font-medium transition hover:bg-surface-600">
          Filter
        </button>
        <Link href="/admin/audit" className="text-sm text-ink-500 transition hover:text-ink-300">Reset</Link>
        <span className="ml-auto text-sm text-ink-500">{total} entries</span>
      </form>

      <div className="mt-5 overflow-x-auto rounded-2xl border border-surface-700 bg-surface-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-700 text-left text-xs uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">Who</th>
              <th className="px-4 py-3 font-medium">What</th>
              <th className="px-4 py-3 font-medium">Affected</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-ink-500">Nothing recorded yet.</td>
              </tr>
            )}
            {entries.map((e) => (
              <tr key={e.id} className="border-b border-surface-800 last:border-b-0 hover:bg-surface-850">
                <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-ink-500">
                  {e.at.toLocaleDateString("de-DE")} {e.at.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 font-medium">{e.actorName}</td>
                <td className="px-4 py-2.5">
                  {e.timesheetId ? (
                    <Link href={`/timesheets/${e.timesheetId}`} className="transition hover:text-accent-400">
                      {e.summary}
                    </Link>
                  ) : (
                    e.summary
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-ink-300">
                  {e.subjectUserId ? nameById.get(e.subjectUserId) ?? "—" : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {total > PAGE_SIZE && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-ink-500">
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}
          </span>
          <div className="flex gap-3">
            {page > 0 && (
              <Link href={{ pathname: "/admin/audit", query: { ...filters, page: page - 1 } }} className="text-accent-400 hover:text-accent-500">
                ← Newer
              </Link>
            )}
            {(page + 1) * PAGE_SIZE < total && (
              <Link href={{ pathname: "/admin/audit", query: { ...filters, page: page + 1 } }} className="text-accent-400 hover:text-accent-500">
                Older →
              </Link>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}

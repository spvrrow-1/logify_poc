// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import Link from "next/link";
import type { Balance, SyncReport } from "@/lib/timeoff-rules";
import { buttonSecondaryClass } from "../forms";

export function displayDays(days: number) {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(days);
}
export function displayDate(date: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"));
}
export function YearNavigation({ year, href }: { year: number; href: string }) {
  return <nav aria-label="Choose year" className="flex items-center gap-3">
    {year > 2000 && <Link href={href + "?year=" + (year - 1)} className={buttonSecondaryClass} aria-label="Previous year">←</Link>}
    <span className="min-w-12 text-center font-semibold tabular-nums">{year}</span>
    {year < 2100 && <Link href={href + "?year=" + (year + 1)} className={buttonSecondaryClass} aria-label="Next year">→</Link>}
  </nav>;
}
export function BalanceSummary({ balance, year }: { balance: Balance; year: number }) {
  const paid = balance.paidTaken + balance.paidPlanned, unpaid = balance.unpaidTaken + balance.unpaidPlanned;
  return <section aria-label={year + " vacation balance"} className="mb-7 rounded-2xl border border-surface-700 bg-surface-900 px-5 py-5">
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
      <div><dt className="text-sm text-ink-300">Annual paid allowance</dt><dd className="mt-1 font-semibold tabular-nums">{balance.allowance === null ? "Not set" : displayDays(balance.allowance) + " days"}</dd></div>
      <div><dt className="text-sm text-ink-300">Paid time off</dt><dd className="mt-1 font-semibold tabular-nums">{displayDays(paid)} days</dd><p className="mt-1 text-xs text-ink-300">{balance.paidTaken} taken · {balance.paidPlanned} upcoming</p></div>
      <div><dt className="text-sm text-ink-300">Remaining paid days</dt><dd className={"mt-1 font-semibold tabular-nums " + (balance.remaining !== null && balance.remaining < 0 ? "text-warn-400" : "text-accent-400")}>{balance.remaining === null ? "Allowance needed" : displayDays(balance.remaining) + " days"}</dd><p className="mt-1 text-xs text-ink-300">After all recorded paid leave</p></div>
      <div><dt className="text-sm text-ink-300">Unpaid time off</dt><dd className="mt-1 font-semibold tabular-nums">{displayDays(unpaid)} days</dd><p className="mt-1 text-xs text-ink-300">Does not use the paid allowance</p></div>
    </dl>
    {balance.remaining !== null && balance.remaining < 0 && <p className="mt-4 text-sm text-warn-400">Recorded paid leave exceeds the annual allowance by {displayDays(-balance.remaining)} days.</p>}
    {balance.allowance === null && <p className="mt-4 text-sm text-ink-300">An admin has not entered the allowance for {year}. Time off can still be recorded.</p>}
  </section>;
}
export function SyncStatus({ sync, onRetry, busy = false, personal = true }: { sync: SyncReport; onRetry?: () => void; busy?: boolean; personal?: boolean }) {
  return <section aria-label="Timesheet sync" className="rounded-xl border border-surface-700 px-4 py-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="font-medium">Timesheet sync <span className={sync.enabled ? "text-success-400" : "text-ink-300"}>{sync.enabled ? "on" : "off"}</span></p>
      {personal && <Link href="/settings" className="text-accent-400 hover:underline">Settings</Link>}
    </div>
    <p className="mt-2 text-ink-300">{sync.enabled ? "Vacation days are marked in matching client timesheets with zero work hours." : "New time off stays in this tracker. Timesheet entries can be managed separately."}</p>
    {sync.waitingDays > 0 && <p className="mt-2 text-ink-300">{sync.waitingDays} recorded {sync.waitingDays === 1 ? "date has" : "dates have"} no timesheet yet. They will sync when matching timesheets are created.</p>}
    {sync.issues.length > 0 && <div className="mt-3">
      <p className="font-medium text-warn-400">Some timesheets need attention</p>
      <ul className="mt-2 space-y-2 text-ink-300">{sync.issues.map((issue) => <li key={issue.timesheetId + issue.reason}><Link className="text-accent-400 hover:underline" href={"/timesheets/" + issue.timesheetId}>{issue.client} · {issue.month}/{issue.year}</Link><span className="block">{issue.reason}</span></li>)}</ul>
    </div>}
    {sync.pendingChanges > 0 && <p className="mt-2 text-warn-400">{sync.pendingChanges} timesheet changes are waiting to sync.</p>}
    {onRetry && (sync.issues.length > 0 || sync.pendingChanges > 0) && <button type="button" disabled={busy} onClick={onRetry} className={buttonSecondaryClass + " mt-3"}>{busy ? "Syncing…" : "Retry sync"}</button>}
  </section>;
}

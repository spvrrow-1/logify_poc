// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import Link from "next/link";
import { useState } from "react";
import type { TeamTimeOff } from "@/lib/timeoff";
import { buttonClass, buttonSecondaryClass, inputClass } from "../forms";
import { displayDays, YearNavigation } from "./shared";

export default function TeamTimeOffOverview({ initial }: { initial: TeamTimeOff }) {
  const [data, setData] = useState(initial), [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string | null>(null), [value, setValue] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  async function save(person: TeamTimeOff["people"][number]) {
    if (busy || value.trim() === "") return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/timeoff/" + person.id, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year: data.year, days: Number(value), version: person.allowanceVersion }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save the allowance.");
      setData({ ...data, people: data.people.map((row) => row.id === person.id ? {
        ...row, allowanceVersion: result.version, balance: { ...row.balance, allowance: result.days,
          remaining: Math.round((result.days - row.balance.paidTaken - row.balance.paidPlanned) * 100) / 100 },
      } : row) });
      setEditing(null); setMessage("Annual allowance updated for " + person.name + ".");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save the allowance."); }
    finally { setBusy(false); }
  }
  const people = data.people.filter((person) => person.name.toLowerCase().includes(search.toLowerCase()));
  return <div className="timeoff-surface">
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-2xl font-bold tracking-tight">Team time off</h1><p className="mt-1 text-sm text-ink-300">Compare recorded vacation with each employee’s annual allowance.</p></div>
      <YearNavigation year={data.year} href="/timeoff/team" />
    </div>
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <label className="w-full text-sm text-ink-300 sm:max-w-xs">Find an employee<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} className={inputClass + " mt-2"} placeholder="Search by name" /></label>
      <p className="max-w-lg text-sm text-ink-300">Paid leave uses the allowance. Unpaid leave is tracked separately. Employees maintain their own entries.</p>
    </div>
    {error && <p role="alert" className="mb-4 text-sm text-danger-400">{error}</p>}
    {message && <p role="status" className="mb-4 text-sm text-success-400">{message}</p>}
    {people.length === 0 ? <div className="rounded-2xl border border-dashed border-surface-600 p-8 text-center text-ink-300">{search ? "No employee matches that name." : "No employees to show yet."}</div> :
      <div className="divide-y divide-surface-700 rounded-2xl border border-surface-700 bg-surface-900">
        {people.map((person) => <section key={person.id} aria-label={person.name} className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><Link href={"/timeoff/team/" + person.id + "?year=" + data.year} className="font-semibold text-accent-400 hover:underline">{person.name}</Link><p className="mt-1 text-xs text-ink-300">Timesheet sync {person.syncEnabled ? "on" : "off"}{person.status !== "approved" && " · " + person.status}</p></div>
            <Link href={"/timeoff/team/" + person.id + "?year=" + data.year} className="min-h-10 rounded px-2 py-2 text-sm text-ink-300 hover:underline">View entries →</Link>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-4">
            <div><dt className="text-sm text-ink-300">Annual allowance</dt><dd className="mt-1 font-medium tabular-nums">{person.balance.allowance === null ? "Not set" : displayDays(person.balance.allowance) + " days"}</dd></div>
            <div><dt className="text-sm text-ink-300">Paid recorded</dt><dd className="mt-1 font-medium tabular-nums">{person.balance.paidTaken + person.balance.paidPlanned} days</dd><p className="mt-1 text-xs text-ink-300">{person.balance.paidTaken} taken · {person.balance.paidPlanned} upcoming</p></div>
            <div><dt className="text-sm text-ink-300">Remaining paid</dt><dd className={"mt-1 font-medium tabular-nums " + (person.balance.remaining !== null && person.balance.remaining < 0 ? "text-warn-400" : "")}>{person.balance.remaining === null ? "—" : displayDays(person.balance.remaining) + " days"}</dd></div>
            <div><dt className="text-sm text-ink-300">Unpaid recorded</dt><dd className="mt-1 font-medium tabular-nums">{person.balance.unpaidTaken + person.balance.unpaidPlanned} days</dd></div>
          </dl>
          {editing === person.id ? <form onSubmit={(event) => { event.preventDefault(); save(person); }} className="mt-5 flex flex-wrap items-end gap-3">
            <label className="text-sm text-ink-300">{data.year} paid allowance (days)<input autoFocus required type="number" min="0" max="366" step="0.01" value={value} disabled={busy} onChange={(event) => setValue(event.target.value)} className={inputClass + " mt-2 max-w-48"} /></label>
            <button disabled={busy} className={buttonClass}>{busy ? "Saving…" : "Save allowance"}</button>
            <button type="button" disabled={busy} onClick={() => setEditing(null)} className={buttonSecondaryClass}>Cancel</button>
          </form> : <button type="button" disabled={busy} onClick={() => { setEditing(person.id); setValue(person.balance.allowance === null ? "" : String(person.balance.allowance)); setError(""); }} className="mt-4 min-h-10 rounded px-2 text-sm text-accent-400 hover:underline">{person.balance.allowance === null ? "Set annual allowance" : "Edit allowance"}</button>}
        </section>)}
      </div>}
  </div>;
}

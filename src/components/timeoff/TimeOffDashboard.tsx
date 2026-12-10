// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useEffect, useRef, useState } from "react";
import type { PersonalTimeOff } from "@/lib/timeoff";
import { berlinToday } from "@/lib/timeoff-rules";
import { buttonClass, buttonDangerClass, buttonSecondaryClass, inputClass, selectClass } from "../forms";
import { BalanceSummary, displayDate, SyncStatus, YearNavigation } from "./shared";

async function request(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The change could not be saved. Try again.");
  return result;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
type Entry = PersonalTimeOff["entries"][number];
const emptyForm = () => ({ startDate: berlinToday(), endDate: berlinToday(), kind: "paid", note: "" });

export default function TimeOffDashboard({ initial, employeeName, readOnly = false, employeeId }: {
  initial: PersonalTimeOff; employeeName?: string; readOnly?: boolean; employeeId?: string;
}) {
  const [data, setData] = useState(initial), [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<Entry | null>(null), [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [preview, setPreview] = useState<{ key?: string; count?: number; error?: string; loading?: boolean }>({ loading: true });
  const mutationBusy = useRef(false);
  const previewKey = [form.startDate, form.endDate, editing?.id ?? "", data.entries.map((entry) => entry.id + ":" + entry.version).join(",")].join("|");
  const previewLoading = preview.key !== previewKey || preview.loading;
  const formHeading = useRef<HTMLHeadingElement>(null);
  const base = readOnly ? "/api/admin/timeoff/" + employeeId : "/api/timeoff";
  async function refresh() { setData(await request(base + "?year=" + data.year)); }

  const editingId = editing?.id;
  useEffect(() => {
    if (readOnly) return;
    const controller = new AbortController();
    setPreview({ key: previewKey, loading: true });
    const timer = setTimeout(async () => {
      try {
        const result = await request("/api/timeoff/preview?" + new URLSearchParams({ startDate: form.startDate, endDate: form.endDate, ...(editingId ? { entryId: editingId } : {}) }), { signal: controller.signal });
        if (!controller.signal.aborted) setPreview({ key: previewKey, count: result.count });
      } catch (reason) {
        if (!controller.signal.aborted) setPreview({ key: previewKey, error: reason instanceof Error ? reason.message : "Day count unavailable." });
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [form.startDate, form.endDate, editingId, previewKey, readOnly]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (mutationBusy.current || previewLoading || preview.error) return;
    mutationBusy.current = true;
    setBusy(true); setError(""); setMessage("");
    let saved = false;
    try {
      await request(editing ? "/api/timeoff/" + editing.id : "/api/timeoff", json(editing ? "PATCH" : "POST", { ...form, ...(editing ? { version: editing.version } : {}) }));
      saved = true; setEditing(null); setForm(emptyForm());
      setMessage("Time off recorded. It appears under the calendar year of its dates.");
      await refresh();
    } catch (reason) { setError(saved ? "Your entry was saved. Refresh the page to see the latest balance." : reason instanceof Error ? reason.message : "Could not save time off."); }
    finally { mutationBusy.current = false; setBusy(false); }
  }
  async function remove(entry: Entry) {
    if (mutationBusy.current) return;
    mutationBusy.current = true;
    setBusy(true); setError(""); setMessage("");
    let removed = false;
    try {
      await request("/api/timeoff/" + entry.id, json("DELETE", { version: entry.version }));
      removed = true; setRemoving(null);
      if (editing?.id === entry.id) { setEditing(null); setForm(emptyForm()); }
      setMessage("Time off removed. Eligible timesheet entries were restored.");
      await refresh();
    } catch (reason) { setError(removed ? "The entry was removed. Refresh the page to see the latest balance." : reason instanceof Error ? reason.message : "Could not remove the entry."); }
    finally { mutationBusy.current = false; setBusy(false); }
  }
  async function retrySync() {
    if (mutationBusy.current) return;
    mutationBusy.current = true;
    setBusy(true); setError("");
    try { await request(base + "/sync", { method: "POST" }); await refresh(); setMessage("Sync checked. Any remaining exceptions are shown below."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not sync."); }
    finally { mutationBusy.current = false; setBusy(false); }
  }
  function edit(entry: Entry) {
    setEditing(entry); setRemoving(null); setError(""); setMessage("");
    setForm({ startDate: entry.startDate, endDate: entry.endDate, kind: entry.kind, note: entry.note });
    requestAnimationFrame(() => { formHeading.current?.scrollIntoView({ block: "nearest" }); formHeading.current?.focus(); });
  }

  return <div className="timeoff-surface">
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-2xl font-bold tracking-tight">{employeeName || "My time off"}</h1><p className="mt-1 text-sm text-ink-300">{readOnly ? "Recorded vacation and annual paid-leave balance." : "Keep track of time off agreed in Slack."}</p></div>
      <YearNavigation year={data.year} href={readOnly ? "/timeoff/team/" + employeeId : "/timeoff"} />
    </div>
    <BalanceSummary balance={data.balance} year={data.year} />
    {!readOnly && <a href="#timeoff-form" className={buttonClass + " mb-6 lg:hidden"}>Record time off</a>}
    {message && <p role="status" className="mb-5 text-sm text-success-400">{message}</p>}
    {error && <p role="alert" className="mb-5 rounded-lg border border-danger-400/30 bg-danger-400/10 px-4 py-3 text-sm text-danger-400">{error}</p>}
    <div className={readOnly ? "" : "grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_340px]"}>
      <section aria-label="Recorded time off">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">Recorded time off</h2><span className="text-sm text-ink-300">{data.entries.length} entries</span></div>
        {data.entries.length === 0 ? <div className="rounded-2xl border border-dashed border-surface-600 px-6 py-10 text-center">
          <p className="font-medium">No time off recorded for {data.year}</p><p className="mt-2 text-sm text-ink-300">{readOnly ? "Entries will appear here when this employee records them." : "Add your dates to track paid and unpaid days here."}</p>
        </div> : <ul className="divide-y divide-surface-700 rounded-2xl border border-surface-700 bg-surface-900">
          {data.entries.map((entry) => <li key={entry.id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="font-medium">{displayDate(entry.startDate)}{entry.startDate !== entry.endDate && " – " + displayDate(entry.endDate)}</p>
                <p className="mt-2 text-sm text-ink-300">{entry.days} working {entry.days === 1 ? "day" : "days"}{entry.daysThisYear !== entry.days && " · " + entry.daysThisYear + " in " + data.year}</p></div>
              <span className={"rounded-full px-2.5 py-1 text-xs font-medium " + (entry.kind === "paid" ? "bg-accent-600/20 text-accent-400" : "bg-surface-700 text-ink-300")}>{entry.kind === "paid" ? "Paid" : "Unpaid"}</span>
            </div>
            {entry.note && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink-300">{entry.note}</p>}
            {!readOnly && <div className="mt-4 flex flex-wrap items-center gap-3">
              {removing === entry.id ? <>
                <span className="text-sm text-ink-300">Remove this entry?</span>
                <button disabled={busy} onClick={() => remove(entry)} className={buttonDangerClass}>{busy ? "Removing…" : "Remove entry"}</button>
                <button disabled={busy} onClick={() => setRemoving(null)} className={buttonSecondaryClass}>Keep entry</button>
              </> : <>
                <button type="button" disabled={busy} onClick={() => edit(entry)} className="min-h-10 rounded px-2 text-sm text-accent-400 hover:underline">Edit</button>
                <button type="button" disabled={busy} onClick={() => setRemoving(entry.id)} className="min-h-10 rounded px-2 text-sm text-ink-300 hover:text-danger-400">Remove</button>
              </>}
            </div>}
          </li>)}
        </ul>}
        <div className="mt-6"><SyncStatus sync={data.sync} onRetry={retrySync} busy={busy} personal={!readOnly} /></div>
      </section>
      {!readOnly && <section id="timeoff-form" className="scroll-mt-20 rounded-2xl border border-surface-700 bg-surface-900 p-5">
        <h2 ref={formHeading} tabIndex={-1} className="text-lg font-semibold">{editing ? "Edit time off" : "Record time off"}</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-300">Full working days. Weekends and Bavarian public holidays are excluded.</p>
        <form onSubmit={save} className="mt-5 space-y-4">
          <label className="block text-sm text-ink-300">Type<select className={selectClass + " mt-2"} value={form.kind} disabled={busy} onChange={(event) => setForm({ ...form, kind: event.target.value })}><option value="paid">Paid time off</option><option value="unpaid">Unpaid time off</option></select></label>
          <label className="block text-sm text-ink-300">First day<input required type="date" min="2000-01-01" max="2100-12-31" className={inputClass + " mt-2"} disabled={busy} value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value, endDate: form.endDate < event.target.value ? event.target.value : form.endDate })} /></label>
          <label className="block text-sm text-ink-300">Last day<input required type="date" min={form.startDate || "2000-01-01"} max="2100-12-31" className={inputClass + " mt-2"} disabled={busy} value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} /></label>
          <p aria-live="polite" className={"text-sm " + (!previewLoading && preview.error ? "text-warn-400" : "text-accent-400")}>{previewLoading ? "Checking dates…" : preview.error || (preview.count + " working " + (preview.count === 1 ? "day" : "days"))}</p>
          <label className="block text-sm text-ink-300">Note <span className="text-xs">(optional, visible to admins)</span><textarea maxLength={500} rows={3} className={inputClass + " mt-2 resize-y"} disabled={busy} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
          <button type="submit" disabled={busy || previewLoading || !!preview.error} className={buttonClass + " w-full"}>{busy ? "Saving…" : editing ? "Save changes" : "Record time off"}</button>
          {editing && <button type="button" disabled={busy} className={buttonSecondaryClass + " w-full"} onClick={() => { setEditing(null); setForm(emptyForm()); }}>Cancel edit</button>}
        </form>
      </section>}
    </div>
  </div>;
}

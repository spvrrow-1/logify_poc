// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, buttonSecondaryClass, labelClass, selectClass } from "./forms";

interface MonthOption {
  month: number;
  year: number;
  label: string;
  // Which clients still have no timesheet for this month. Differs per month.
  clientIds: string[];
}

export default function NewTimesheetButton({ clients, months, projects }: {
  clients: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  // Last finished month first — that is the default; the current month is the
  // deliberate exception.
  months: MonthOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [monthKey, setMonthKey] = useState(() => {
    const first = months.find((m) => m.clientIds.length > 0) ?? months[0];
    return `${first.year}-${first.month}`;
  });
  const month = months.find((m) => `${m.year}-${m.month}` === monthKey) ?? months[0];
  const available = clients.filter((c) => month.clientIds.includes(c.id));
  const nothingFree = available.length === 0;

  function defaultClientFor(m: MonthOption): string {
    return clients.find((c) => m.clientIds.includes(c.id))?.id ?? "";
  }

  const [clientId, setClientId] = useState(() => defaultClientFor(month));
  const [showProject, setShowProject] = useState(false);
  const [showComment, setShowComment] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  // Most people book the whole month to one project. Asking once here beats
  // typing it into every working day.
  const [defaultProject, setDefaultProject] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/timesheets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        month: month.month,
        year: month.year,
        clientId,
        showProjectColumn: showProject,
        showCommentColumn: showComment,
        showProjectBreakdown: showBreakdown,
        defaultProjectOptionId: showProject && defaultProject ? defaultProject : null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      router.push(`/timesheets/${data.id}`);
      router.refresh();
    } else {
      setError(data.error ?? "Could not create timesheet.");
      setBusy(false);
    }
  }

  return (
    <>
      <button className={buttonClass} onClick={() => setOpen(true)}>
        + New timesheet
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !busy && setOpen(false)}>
          <div className="fade-up w-full max-w-sm rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold">New timesheet</h2>
            <div className="mt-5 space-y-4">
              <div>
                <label className={labelClass}>Which month?</label>
                <select
                  className={selectClass}
                  value={monthKey}
                  onChange={(e) => {
                    setMonthKey(e.target.value);
                    // The client picked for one month may already be taken in
                    // the other, so the selection resets with the month.
                    const next = months.find((m) => `${m.year}-${m.month}` === e.target.value);
                    if (next) setClientId(defaultClientFor(next));
                  }}
                >
                  {months.map((m, i) => (
                    <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                      {m.label}
                      {i === 0 ? " (last finished month)" : " (running month)"}
                    </option>
                  ))}
                </select>
              </div>
              {/* The picker only earns its place with a real choice to make;
                  a single client is shown as a plain line. */}
              {available.length > 1 ? (
                <div>
                  <label className={labelClass}>Which client is this timesheet for?</label>
                  <select className={selectClass} value={clientId} onChange={(e) => setClientId(e.target.value)}>
                    {available.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              ) : available.length === 1 ? (
                <p className="text-sm text-ink-500">
                  Client: <span className="font-medium text-ink-300">{available[0].name}</span>
                </p>
              ) : (
                <p className="rounded-lg border border-warn-400/30 bg-warn-400/10 px-3 py-2 text-sm text-warn-400">
                  {month.label} already has a timesheet for every client you can log.
                </p>
              )}
              <label className="flex items-center gap-2.5 text-sm text-ink-300">
                <input
                  type="checkbox"
                  checked={showProject}
                  onChange={(e) => {
                    setShowProject(e.target.checked);
                    if (!e.target.checked) setShowBreakdown(false);
                  }}
                  className="h-4 w-4 accent-[var(--color-accent-500)]"
                />
                Include project column
              </label>
              {showProject && projects.length > 0 && (
                <div>
                  <label className={labelClass}>Project for every working day (optional)</label>
                  <select className={selectClass} value={defaultProject} onChange={(e) => setDefaultProject(e.target.value)}>
                    <option value="">Leave empty — I&apos;ll fill it in per day</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-ink-500">
                    Pre-fills working days. Recorded time off is skipped when automatic sync is on.
                  </p>
                </div>
              )}
              <label className="flex items-center gap-2.5 text-sm text-ink-300">
                <input type="checkbox" checked={showComment} onChange={(e) => setShowComment(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent-500)]" />
                Include comment column
              </label>
              <label className={`flex items-center gap-2.5 text-sm ${showProject ? "text-ink-300" : "text-ink-500 opacity-60"}`}>
                <input
                  type="checkbox"
                  checked={showBreakdown}
                  disabled={!showProject}
                  onChange={(e) => setShowBreakdown(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-accent-500)]"
                />
                Include project hours breakdown
              </label>
              {error && <p className="text-sm text-danger-400">{error}</p>}
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button className={buttonSecondaryClass} onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
              <button className={buttonClass} onClick={create} disabled={busy || nothingFree}>
                {busy ? "Creating…" : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

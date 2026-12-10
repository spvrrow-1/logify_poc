// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import type { SyncReport } from "@/lib/timeoff-rules";
import { SyncStatus } from "./shared";

export default function TimeOffSettings({ initial }: { initial: SyncReport }) {
  const [sync, setSync] = useState(initial), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function toggle() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/timeoff/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !sync.enabled }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save the setting.");
      setSync(result.sync);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save the setting."); }
    finally { setBusy(false); }
  }
  return <section className="timeoff-surface rounded-2xl border border-surface-700 bg-surface-900 p-6">
    <h2 className="text-lg font-semibold">Timeoff</h2>
    <div className="mt-5 flex items-start justify-between gap-5">
      <div><p id="sync-label" className="font-medium">Automatically update my timesheets</p>
        <p id="sync-description" className="mt-2 max-w-lg text-sm leading-relaxed text-ink-300">Mark full vacation days as paid or unpaid time off, with zero work hours. This also applies when you create a timesheet for dates already recorded.</p>
      </div>
      <button type="button" role="switch" aria-checked={sync.enabled} aria-labelledby="sync-label" aria-describedby="sync-description" disabled={busy} onClick={toggle}
        className={"relative mt-1 h-11 w-16 shrink-0 rounded-full border-8 border-transparent bg-clip-padding transition disabled:opacity-50 " + (sync.enabled ? "bg-accent-500" : "bg-surface-600")}>
        <span className={"absolute top-0.5 h-[23px] w-[23px] rounded-full bg-white transition-transform motion-reduce:transition-none " + (sync.enabled ? "left-[23px]" : "left-0.5")} />
      </button>
    </div>
    <p className="mt-4 text-sm leading-relaxed text-ink-300">Turning sync off restores the hours, categories and projects previously changed by Timeoff on editable sheets. Your vacation records stay here. Locked or closed sheets are flagged for review.</p>
    <p role="status" className="mt-3 text-sm text-accent-400">{busy ? "Updating setting and timesheets…" : "Automatic sync is " + (sync.enabled ? "on." : "off.")}</p>
    {error && <p role="alert" className="mt-3 text-sm text-danger-400">{error}</p>}
    {(sync.issues.length > 0 || sync.waitingDays > 0) && <div className="mt-5"><SyncStatus sync={sync} personal={false} /></div>}
  </section>;
}

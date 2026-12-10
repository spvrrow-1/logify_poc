// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import { buttonClass, inputClass, labelClass } from "../forms";

interface Row {
  id: string;
  person: string;
  month: string;
  client: string;
  hours: number;
  submitted: boolean;
}

export default function MergeTool({ timesheets, defaultFilename }: { timesheets: Row[]; defaultFilename: string }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [filename, setFilename] = useState(defaultFilename);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle(id: string) {
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  async function merge() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selected }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Merge failed.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${filename.trim().replace(/\.pdf$/i, "") || defaultFilename}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Merge failed.");
    }
    setBusy(false);
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="overflow-x-auto rounded-2xl border border-surface-700 bg-surface-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-700 text-left text-xs uppercase tracking-wide text-ink-500">
              <th className="w-16 px-4 py-3 font-medium">Order</th>
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-4 py-3 font-medium">Month</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 text-right font-medium">Hours</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {timesheets.map((ts) => {
              const pos = selected.indexOf(ts.id);
              return (
                <tr
                  key={ts.id}
                  onClick={() => toggle(ts.id)}
                  className={`cursor-pointer border-b border-surface-800 transition-colors last:border-b-0 ${
                    pos >= 0 ? "bg-accent-600/10" : "hover:bg-surface-850"
                  }`}
                >
                  <td className="px-4 py-2.5">
                    <span className={`flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${
                      pos >= 0 ? "bg-accent-600 text-white" : "border border-surface-600 text-transparent"
                    }`}>
                      {pos >= 0 ? pos + 1 : "·"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-medium">{ts.person}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">{ts.month}</td>
                  <td className="px-4 py-2.5">{ts.client}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{Number.isInteger(ts.hours) ? ts.hours : ts.hours.toFixed(2)}</td>
                  <td className="px-4 py-2.5">
                    {ts.submitted ? (
                      <span className="text-xs font-semibold text-success-400">Submitted</span>
                    ) : (
                      <span className="text-xs font-semibold text-warn-400">In progress</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="h-fit rounded-2xl border border-surface-700 bg-surface-900 p-5 lg:sticky lg:top-20">
        <h2 className="font-semibold">Export</h2>
        <p className="mt-1 text-sm text-ink-500">
          {selected.length === 0 ? "Nothing selected yet." : `${selected.length} timesheet${selected.length === 1 ? "" : "s"} selected.`}
        </p>
        <div className="mt-4">
          <label className={labelClass}>Filename</label>
          <div className="flex items-center gap-1">
            <input className={inputClass} value={filename} onChange={(e) => setFilename(e.target.value)} />
            <span className="text-sm text-ink-500">.pdf</span>
          </div>
        </div>
        {error && <p className="mt-3 text-sm text-danger-400">{error}</p>}
        <button className={`${buttonClass} mt-4 w-full`} disabled={selected.length === 0 || busy} onClick={merge}>
          {busy ? "Generating…" : "Merge & download"}
        </button>
      </div>
    </div>
  );
}

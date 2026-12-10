// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
export interface BreakdownRow {
  name: string;
  hours: number;
  percent: number;
}

// A project as the breakdown tables need it. `active` is not used by the
// breakdowns (only projects with hours appear at all) — it drives the
// autocomplete in the editor.
export interface ProjectRef {
  id: string;
  name: string;
  baNumber: string | null;
  active: boolean;
}

export interface BreakdownEntry {
  hours: number;
  projectOptionId: string | null;
}

// Percentages are shares of the hours that carry a project, not of the
// timesheet total: unassigned hours are not worked-on-a-project time, and
// including them would leave the visible rows adding up to less than 100%.
function percentOf(assignedTotal: number) {
  return (hours: number) => (assignedTotal > 0 ? Math.round((hours / assignedTotal) * 100) : 0);
}

function assignedHours(entries: BreakdownEntry[]): number {
  return entries.reduce((sum, e) => sum + (e.projectOptionId ? e.hours : 0), 0);
}

function sumByProject(entries: BreakdownEntry[]): { byId: Map<string, number> } {
  const byId = new Map<string, number>();
  for (const entry of entries) {
    if (!entry.projectOptionId) continue;
    byId.set(entry.projectOptionId, (byId.get(entry.projectOptionId) ?? 0) + entry.hours);
  }
  return { byId };
}

// One row per project that actually has hours in this timesheet — projects
// nobody booked to are left out rather than padding the table with zeros, and
// hours without a project get no row at all.
export function computeProjectBreakdown(entries: BreakdownEntry[], projects: ProjectRef[]): BreakdownRow[] {
  const percent = percentOf(assignedHours(entries));
  const { byId } = sumByProject(entries);

  return projects
    .map((p) => ({ name: p.name, hours: byId.get(p.id) ?? 0 }))
    .filter((row) => row.hours > 0)
    .map((row) => ({ ...row, percent: percent(row.hours) }));
}

// Same shape, grouped by BA number: projects sharing a BA collapse into one
// row, and everything without a BA number collapses into a single trailing
// row so the column still accounts for 100% of the booked hours.
// Returns [] when no project *with* a BA number has hours — a table whose only
// row is "no BA number" says nothing, so callers leave it out entirely.
export function computeBaBreakdown(
  entries: BreakdownEntry[],
  projects: ProjectRef[],
  // The PDF is a German document and passes its own label.
  noBaLabel = "No BA number"
): BreakdownRow[] {
  const percent = percentOf(assignedHours(entries));
  const { byId } = sumByProject(entries);

  const hoursByBa = new Map<string, number>();
  let withoutBa = 0;
  for (const p of projects) {
    const hours = byId.get(p.id) ?? 0;
    if (hours === 0) continue;
    if (!p.baNumber) {
      withoutBa += hours;
      continue;
    }
    hoursByBa.set(p.baNumber, (hoursByBa.get(p.baNumber) ?? 0) + hours);
  }

  if (hoursByBa.size === 0) return [];

  const rows = [...hoursByBa.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([baNumber, hours]) => ({ name: baNumber, hours, percent: percent(hours) }));

  if (withoutBa > 0) {
    rows.push({ name: noBaLabel, hours: withoutBa, percent: percent(withoutBa) });
  }

  return rows;
}

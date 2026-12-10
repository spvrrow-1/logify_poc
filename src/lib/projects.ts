// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
// Shared normalisation so the admin form and the timesheet's inline "add as a
// new project" flow store identical values.
export function normalizeProjectName(value: unknown): string {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

// BA numbers are free-form on purpose — no pattern is enforced. Empty means
// "this project has no BA number", stored as NULL rather than "".
export function normalizeBaNumber(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed === "" ? null : trimmed;
}

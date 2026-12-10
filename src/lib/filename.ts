// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
// ä->ae, ö->oe, ü->ue, ß->ss (uppercase forms handled before lowercasing),
// spaces -> hyphens, everything else non-alphanumeric stripped.
export function slugify(input: string): string {
  return input
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function timesheetPdfFilename(ts: {
  year: number;
  month: number;
  user: { firstName: string; lastName: string };
  client: { name: string };
}): string {
  const month = String(ts.month).padStart(2, "0");
  return `timesheet-${ts.year}-${month}-${slugify(ts.user.firstName)}-${slugify(ts.user.lastName)}-${slugify(ts.client.name)}.pdf`;
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import type { Client, DayEntry, Timesheet, User } from "@prisma/client";
import { COMPANY } from "../company";
import { computeBaBreakdown, computeProjectBreakdown, type BreakdownRow, type ProjectRef } from "../breakdown";
import { formatGermanDate, germanMonthLabel, germanWeekday, isWeekend } from "../dates";
import { fullName } from "../names";
import { CATEGORY_LABELS_DE, type Category } from "../timesheets";
import { contentTypeForSignature, readStoredFile } from "../storage";

export type TimesheetWithRelations = Timesheet & {
  user: User;
  client: Client;
  entries: DayEntry[];
};

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function formatHours(h: number): string {
  return Number.isInteger(h) ? String(h) : String(h).replace(".", ",");
}

async function signatureDataUri(user: User): Promise<string | null> {
  if (!user.signatureImagePath) return null;
  try {
    const data = await readStoredFile(user.signatureImagePath);
    return `data:${contentTypeForSignature(user.signatureImagePath)};base64,${data.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function renderTimesheetSection(
  ts: TimesheetWithRelations,
  generatedAt: Date,
  projects: ProjectRef[]
): Promise<string> {
  const entries = [...ts.entries].sort((a, b) => a.date.localeCompare(b.date));
  const total = entries.reduce((sum, e) => sum + e.hours, 0);
  const signature = await signatureDataUri(ts.user);
  const dateStr = generatedAt.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

  const cols = 3 + (ts.showProjectColumn ? 1 : 0) + 1 + (ts.showCommentColumn ? 1 : 0);
  const projectNames = new Map(projects.map((p) => [p.id, p.name]));

  const rows = entries
    .map((e) => {
      const weekend = isWeekend(e.date);
      const cells = [
        `<td>${formatGermanDate(e.date)}</td>`,
        `<td>${germanWeekday(e.date)}</td>`,
        `<td class="num">${formatHours(e.hours)}</td>`,
      ];
      if (ts.showProjectColumn) {
        cells.push(`<td>${esc(e.projectOptionId ? projectNames.get(e.projectOptionId) ?? "" : "")}</td>`);
      }
      cells.push(`<td>${e.category !== "none" ? CATEGORY_LABELS_DE[e.category as Category] : ""}</td>`);
      if (ts.showCommentColumn) cells.push(`<td>${esc(e.comment ?? "")}</td>`);
      return `<tr${weekend ? ' class="weekend"' : ""}>${cells.join("")}</tr>`;
    })
    .join("\n");

  return `
  <section class="sheet">
    <header>
      <div class="company">${esc(COMPANY.name)}</div>
      <div class="address">${esc(COMPANY.addressLine)}</div>
    </header>
    <div class="meta">
      <h1>Stundennachweis ${esc(germanMonthLabel(ts))}</h1>
      <div class="meta-right">
        <div><span>Name:</span> ${esc(fullName(ts.user))}</div>
        <div><span>Kunde:</span> ${esc(ts.client.name)}</div>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Datum</th>
          <th>Tag</th>
          <th class="num">Stunden</th>
          ${ts.showProjectColumn ? "<th>Projekt</th>" : ""}
          <th>Bemerkungen</th>
          ${ts.showCommentColumn ? "<th>Kommentar</th>" : ""}
        </tr>
      </thead>
      <tbody>
        ${rows}
        <tr class="summe">
          <td colspan="2">SUMME</td>
          <td class="num">${formatHours(total)}</td>
          <td colspan="${cols - 3}"></td>
        </tr>
      </tbody>
    </table>
    <div class="breakdowns">
      ${ts.showProjectBreakdown && ts.showProjectColumn ? renderBreakdownTables(entries, projects) : ""}
    </div>
    <footer class="sig">
        <div class="sig-name">Name: <strong>${esc(fullName(ts.user))}</strong></div>
        <div class="sig-date">Datum: ${dateStr}</div>
        <div class="sig-line">
          ${signature ? `<img src="${signature}" alt="Unterschrift" />` : '<span class="sig-empty"></span>'}
        </div>
      <div class="sig-caption">Unterschrift</div>
    </footer>
  </section>`;
}

// The BA table sits directly under the project table. Both list only projects
// with hours, so either can come out empty — an empty one is left out rather
// than printed as a lone header row. Same rule as on screen.
function renderBreakdownTables(entries: DayEntry[], projects: ProjectRef[]): string {
  const projectRows = computeProjectBreakdown(entries, projects);
  const baRows = computeBaBreakdown(entries, projects, "Keine BA-Nummer");
  return [
    projectRows.length > 0 ? renderBreakdownTable("Projekte", projectRows) : "",
    baRows.length > 0 ? renderBreakdownTable("BA-Nummer", baRows) : "",
  ].join("\n");
}

function renderBreakdownTable(heading: string, rows: BreakdownRow[]): string {
  const body = rows
    .map(
      (row) => `<tr>
          <td>${esc(row.name)}</td>
          <td class="num">${formatHours(row.hours)}</td>
          <td class="num">${row.percent}%</td>
        </tr>`
    )
    .join("\n");

  return `
    <table class="breakdown">
      <thead>
        <tr>
          <th>${esc(heading)}</th>
          <th class="num">Stunden</th>
          <th class="num">Anteil in %</th>
        </tr>
      </thead>
      <tbody>
        ${body}
      </tbody>
    </table>`;
}

export function wrapDocument(sections: string[]): string {
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8" />
<title>Stundennachweis</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; }
  /* Pin layout to the A4 printable width (210mm - 2 x 14mm margins) so the
     table never overflows the page regardless of the render viewport. */
  body { width: 182mm; font-family: "Segoe UI", Arial, sans-serif; font-size: 9pt; color: #111; }
  /* A4 printable height (297mm - 2 x 14mm margins), minus a hair so a rounding
     difference cannot spill an empty second page. The column layout is what
     lets the bottom row be pushed to the foot of the page. */
  .sheet { page-break-after: always; padding: 0; min-height: 266mm; display: flex; flex-direction: column; }
  .sheet:last-child { page-break-after: auto; }
  header { border-bottom: 2px solid #111; padding-bottom: 5px; margin-bottom: 8px; }
  .company { font-size: 14pt; font-weight: 700; letter-spacing: 0.02em; }
  .address { font-size: 7pt; color: #444; margin-top: 2px; }
  .meta { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 6px; }
  h1 { font-size: 11.5pt; font-weight: 700; }
  .meta-right { font-size: 8pt; text-align: right; }
  .meta-right span { color: #666; }
  table { width: 100%; border-collapse: collapse; }
  /* 1.6px, not 2px: the larger signature block costs vertical space, and the
     31-day worst case with both summary tables has to stay on one sheet. */
  th, td { border: 1px solid #999; padding: 1.6px 6px; text-align: left; }
  th { background: #e8e8e8; font-weight: 600; font-size: 8pt; }
  td.num, th.num { text-align: right; width: 52px; }
  tr.weekend td { background: #f3f3f3; color: #555; }
  tr.summe td { font-weight: 700; background: #e8e8e8; border-top: 2px solid #111; }
  /* The two summary tables sit side by side directly under the day table —
     side by side is what keeps a 31-day month on a single A4 sheet. */
  .breakdowns { display: flex; align-items: flex-start; gap: 5mm; margin-top: 10px; page-break-inside: avoid; }
  table.breakdown { width: auto; page-break-inside: avoid; }
  table.breakdown td.num, table.breakdown th.num { width: 46px; }
  /* Name, date and signature stack in one right-aligned column. margin-top:
     auto is what pins it to the foot of the page while the tables above stay
     where the content ends. */
  footer.sig { min-width: 68mm; text-align: right; margin-top: auto; margin-left: auto; padding-top: 10px; page-break-inside: avoid; }
  .sig-name { font-size: 8.5pt; }
  .sig-date { font-size: 8.5pt; margin-top: 2px; }
  .sig-line { border-bottom: 1px solid #111; display: flex; align-items: flex-end; justify-content: flex-end; height: 72px; margin-top: 8px; padding-bottom: 2px; }
  .sig-line img { max-height: 70px; max-width: 230px; }
  .sig-empty { display: inline-block; width: 190px; height: 70px; }
  .sig-caption { font-size: 7pt; color: #444; margin-top: 2px; }
</style>
</head>
<body>
${sections.join("\n")}
</body>
</html>`;
}

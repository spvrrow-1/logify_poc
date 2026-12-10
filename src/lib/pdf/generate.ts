// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import puppeteer, { type Browser } from "puppeteer";
import { prisma } from "../db";
import { renderTimesheetSection, wrapDocument, type TimesheetWithRelations } from "./template";
import type { ProjectRef } from "../breakdown";

const globalForPdf = globalThis as unknown as { pdfBrowser?: Promise<Browser> };

async function getBrowser(): Promise<Browser> {
  if (!globalForPdf.pdfBrowser) {
    globalForPdf.pdfBrowser = puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    globalForPdf.pdfBrowser.catch(() => {
      globalForPdf.pdfBrowser = undefined;
    });
  }
  const browser = await globalForPdf.pdfBrowser;
  if (!browser.connected) {
    globalForPdf.pdfBrowser = undefined;
    return getBrowser();
  }
  return browser;
}

async function htmlToPdf(html: string): Promise<Buffer> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    // Defense in depth: the template needs no client-side JS, so disable it
    // outright in case any future field is ever interpolated unescaped.
    await page.setJavaScriptEnabled(false);
    await page.setContent(html, { waitUntil: "load" });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    return Buffer.from(pdf);
  } finally {
    await page.close();
  }
}

// Needed for the Projekt column as well as the breakdowns, so this runs
// whenever any section shows projects at all. Projects referenced by the
// entries are included even when deactivated or deleted — otherwise their
// hours would print without a name.
async function projectsFor(timesheets: TimesheetWithRelations[]): Promise<ProjectRef[]> {
  if (!timesheets.some((ts) => ts.showProjectColumn)) return [];
  const referencedIds = [
    ...new Set(
      timesheets.flatMap((ts) => ts.entries.map((e) => e.projectOptionId)).filter((id): id is string => Boolean(id))
    ),
  ];
  const options = await prisma.projectOption.findMany({
    where: { OR: [{ active: true, deletedAt: null }, { id: { in: referencedIds } }] },
    orderBy: { name: "asc" },
  });
  return options.map((o) => ({
    id: o.id,
    name: o.name,
    baNumber: o.baNumber,
    active: o.active && o.deletedAt === null,
  }));
}

export async function generateTimesheetPdf(ts: TimesheetWithRelations): Promise<Buffer> {
  const projects = await projectsFor([ts]);
  const section = await renderTimesheetSection(ts, new Date(), projects);
  return htmlToPdf(wrapDocument([section]));
}

// Merged output is regenerated from the underlying data, one section per
// timesheet, preserving the caller-supplied order.
export async function generateMergedPdf(timesheets: TimesheetWithRelations[]): Promise<Buffer> {
  const now = new Date();
  const projects = await projectsFor(timesheets);
  const sections = await Promise.all(timesheets.map((ts) => renderTimesheetSection(ts, now, projects)));
  return htmlToPdf(wrapDocument(sections));
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "./db";

export interface Holiday {
  date: string; // YYYY-MM-DD
  localName: string;
  name: string;
}

const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function validCalendar(value: unknown, year: number): value is Holiday[] {
  return Array.isArray(value) && value.length > 0 && value.every((holiday) => {
    if (!holiday || typeof holiday.date !== "string" || typeof holiday.localName !== "string" || typeof holiday.name !== "string" ||
        !holiday.date.startsWith(year + "-") || !/^\d{4}-\d{2}-\d{2}$/.test(holiday.date)) return false;
    const date = new Date(holiday.date + "T12:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === holiday.date;
  });
}

// Bavarian public holidays via Nager.Date, cached per year in the database.
// Movable feasts (Ascension, Whit Monday, Corpus Christi) make a hardcoded
// list unmaintainable.
export async function getBavarianHolidays(year: number, requireAvailable = false): Promise<Holiday[]> {
  const cached = await prisma.holidayCache.findUnique({ where: { year } });
  let cachedHolidays: Holiday[] | null = null;
  try {
    const parsed: unknown = cached ? JSON.parse(cached.json) : null;
    if (validCalendar(parsed, year)) cachedHolidays = parsed;
  } catch { /* A damaged cache must be refreshed, never treated as no holidays. */ }
  if (cached && cachedHolidays && Date.now() - cached.fetchedAt.getTime() < CACHE_MAX_AGE_MS) return cachedHolidays;

  try {
    const res = await fetch(`https://date.nager.at/api/v3/publicholidays/${year}/DE`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Nager.Date responded ${res.status}`);
    const all: { date: string; localName: string; name: string; counties: string[] | null; global: boolean }[] =
      await res.json();
    const bavarian: Holiday[] = all
      .filter((h) => h.global || h.counties?.includes("DE-BY"))
      .map((h) => ({ date: h.date, localName: h.localName, name: h.name }));
    if (!validCalendar(bavarian, year)) throw new Error("The public-holiday calendar is empty or invalid.");
    await prisma.holidayCache.upsert({
      where: { year },
      update: { json: JSON.stringify(bavarian), fetchedAt: new Date() },
      create: { year, json: JSON.stringify(bavarian) },
    });
    return bavarian;
  } catch (err) {
    // Fall back to a stale cache rather than failing the page.
    if (cachedHolidays) return cachedHolidays;
    console.error("Holiday fetch failed and no cache available:", err);
    if (requireAvailable) throw new Error("Public holidays are unavailable. Try again before recording time off; no days were saved.");
    return [];
  }
}

export async function getHolidayMap(year: number): Promise<Map<string, Holiday>> {
  const holidays = await getBavarianHolidays(year);
  return new Map(holidays.map((h) => [h.date, h]));
}

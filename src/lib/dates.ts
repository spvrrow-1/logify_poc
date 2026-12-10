// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
export const GERMAN_WEEKDAYS = [
  "Sonntag",
  "Montag",
  "Dienstag",
  "Mittwoch",
  "Donnerstag",
  "Freitag",
  "Samstag",
];

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// The app's interface is English; the printed timesheet is a German document.
export const GERMAN_MONTH_NAMES = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
];

export const MONTH_ABBR = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export interface MonthRef {
  month: number; // 1-12
  year: number;
}

// Timesheets are filled retrospectively, so the "active month" is always the
// last finished one: in August the active month is July, all month long. The
// current month only becomes active once it is over.
export function getActiveMonth(today = new Date()): MonthRef {
  const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return { month: prev.getMonth() + 1, year: prev.getFullYear() };
}

export function getCurrentMonth(today = new Date()): MonthRef {
  return { month: today.getMonth() + 1, year: today.getFullYear() };
}

// The two months a new timesheet may be started for, last finished month
// first — that is the default, and the current month is the exception someone
// picks deliberately.
export function getSelectableMonths(today = new Date()): MonthRef[] {
  return [getActiveMonth(today), getCurrentMonth(today)];
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// Weekday from an ISO date string without Date-object timezone pitfalls.
export function weekdayIndex(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}

// Monday-based weekday, 0 = Monday … 6 = Sunday. Work patterns repeat by
// weekday, so this is the axis that matters for copying a month onto another.
export function mondayIndex(iso: string): number {
  return (weekdayIndex(iso) + 6) % 7;
}

// Which calendar row of the month a date falls in (0-based), counting the way
// a wall calendar does: the first row is the 1st up to the first Sunday.
export function weekOfMonth(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const firstOfMonth = `${y}-${String(m).padStart(2, "0")}-01`;
  return Math.floor((d - 1 + mondayIndex(firstOfMonth)) / 7);
}

// "week:weekday" — the key one month's pattern is copied onto another by.
export function weekSlotKey(iso: string): string {
  return `${weekOfMonth(iso)}:${mondayIndex(iso)}`;
}

export function isWeekend(iso: string): boolean {
  const dow = weekdayIndex(iso);
  return dow === 0 || dow === 6;
}

export function germanWeekday(iso: string): string {
  return GERMAN_WEEKDAYS[weekdayIndex(iso)];
}

export function formatGermanDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

export function monthLabel(ref: MonthRef): string {
  return `${MONTH_NAMES[ref.month - 1]} ${ref.year}`;
}

export function germanMonthLabel(ref: MonthRef): string {
  return `${GERMAN_MONTH_NAMES[ref.month - 1]} ${ref.year}`;
}

// Later month wins; used for the developer locking rule.
export function compareMonths(a: MonthRef, b: MonthRef): number {
  return a.year !== b.year ? a.year - b.year : a.month - b.month;
}

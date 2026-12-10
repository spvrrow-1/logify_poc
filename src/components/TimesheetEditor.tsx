// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { buttonClass, buttonDangerClass, buttonSecondaryClass, selectClass } from "./forms";
import { formatGermanDate, germanWeekday, isWeekend, mondayIndex, weekOfMonth } from "@/lib/dates";
import { computeBaBreakdown, computeProjectBreakdown, type ProjectRef } from "@/lib/breakdown";
import { isTimeOffDay } from "@/lib/timeoff-rules";

interface EntryData {
  date: string;
  hours: number;
  category: string;
  projectOptionId: string | null;
  comment: string | null;
  timeOffManaged?: boolean;
}

interface Props {
  timesheetId: string;
  monthLabel: string;
  clientId: string;
  clientName: string;
  ownerName: string;
  isOwner: boolean;
  isAdmin: boolean;
  canEdit: boolean;
  showProjectColumn: boolean;
  showCommentColumn: boolean;
  showProjectBreakdown: boolean;
  lockedAt: string | null;
  lockedByName: string | null;
  // "week:weekday" → project id, from the owner's previous month. Null when
  // there is no previous sheet to copy from.
  previousMonth: { label: string; projectBySlot: Record<string, string> } | null;
  // Changes to this timesheet made by someone other than its owner.
  history: { at: string; actorName: string; summary: string }[];
  consentChecked: boolean;
  consentCheckedAt: string | null;
  hasSignature: boolean;
  holidays: { date: string; localName: string }[];
  // Active projects plus any inactive or deleted one this timesheet still
  // references, so an old entry keeps rendering its name.
  projects: ProjectRef[];
  clients: { id: string; name: string }[];
  entries: EntryData[];
}

const CATEGORY_OPTIONS = [
  { value: "none", label: "—" },
  { value: "holiday", label: "Holiday" },
  { value: "timeoff", label: "Time Off" },
  { value: "unpaid_timeoff", label: "Unpaid Time Off" },
  { value: "other", label: "Other" },
];

type SaveState = "idle" | "saving" | "saved" | "error";

function formatHours(hours: number): string {
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(2);
}

function BreakdownTable({ heading, rows }: { heading: string; rows: { name: string; hours: number; percent: number }[] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-surface-700 bg-surface-900">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-surface-700 text-left text-xs uppercase tracking-wide text-ink-500">
            <th className="px-4 py-3 font-medium">{heading}</th>
            <th className="px-4 py-3 text-right font-medium">Workhours</th>
            <th className="px-4 py-3 text-right font-medium">Workhours in %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} className={`border-b border-surface-800 last:border-b-0 ${row.hours === 0 ? "text-ink-500" : ""}`}>
              <td className="px-4 py-2">{row.name}</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatHours(row.hours)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{row.percent}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TimesheetEditor(props: Props) {
  const router = useRouter();
  const [entries, setEntries] = useState<Record<string, EntryData>>(() =>
    Object.fromEntries(props.entries.map((e) => [e.date, e]))
  );
  const [showProject, setShowProject] = useState(props.showProjectColumn);
  const [showComment, setShowComment] = useState(props.showCommentColumn);
  const [showBreakdown, setShowBreakdown] = useState(props.showProjectBreakdown && props.showProjectColumn);
  const [options, setOptions] = useState<ProjectRef[]>(props.projects);
  // The project cell is a free-text autocomplete over `options`, so what the
  // user is typing has to live apart from the saved foreign key.
  const [projectText, setProjectText] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      props.entries.map((e) => [e.date, props.projects.find((p) => p.id === e.projectOptionId)?.name ?? ""])
    )
  );
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [consent, setConsent] = useState(props.consentChecked);
  const [consentAt, setConsentAt] = useState(props.consentCheckedAt);
  const [consentDraft, setConsentDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [holidayPrompt, setHolidayPrompt] = useState<{ date: string; localName: string; hours: number } | null>(null);
  const [projectPrompt, setProjectPrompt] = useState<{ date: string; value: string } | null>(null);
  const [deleteDialog, setDeleteDialog] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [lockBusy, setLockBusy] = useState(false);
  // What the user is typing in one hours cell, kept apart from the saved
  // number. Without it "8." normalises to 8 on the keystroke before the
  // decimal and 8.5 becomes impossible to type.
  const [hoursDraft, setHoursDraft] = useState<{ date: string; value: string } | null>(null);
  // Bulk editing: a date selection, plus one level of undo, because a bulk
  // apply can overwrite a month of careful work in a single click.
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [anchorDate, setAnchorDate] = useState<string | null>(null);
  const [bulkProject, setBulkProject] = useState("");
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkHours, setBulkHours] = useState("");
  const [undoState, setUndoState] = useState<{ label: string; entries: EntryData[] } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkNotice, setBulkNotice] = useState("");

  const holidayMap = useMemo(() => new Map(props.holidays.map((h) => [h.date, h.localName])), [props.holidays]);
  const confirmedHolidayHours = useRef<Set<string>>(
    // Hours already saved as non-zero on a holiday were confirmed previously.
    new Set(props.entries.filter((e) => holidayMap.has(e.date) && e.hours > 0).map((e) => e.date))
  );
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingSaves = useRef(0);

  const dates = useMemo(() => props.entries.map((e) => e.date), [props.entries]);
  const total = useMemo(
    () => dates.reduce((sum, d) => sum + (entries[d]?.hours || 0), 0),
    [dates, entries]
  );
  const activeProjects = useMemo(() => options.filter((p) => p.active), [options]);
  const breakdownRows = useMemo(
    () => (showBreakdown ? computeProjectBreakdown(Object.values(entries), options) : []),
    [showBreakdown, entries, options]
  );
  // Empty whenever no project in play carries a BA number — the table is then
  // left out entirely rather than rendered blank.
  const baRows = useMemo(
    () => (showBreakdown ? computeBaBreakdown(Object.values(entries), options) : []),
    [showBreakdown, entries, options]
  );

  // Automatic fills, copies and keyboard navigation skip all non-working days.
  const workingDates = useMemo(
    () => dates.filter((d) => !isWeekend(d) && !holidayMap.has(d) && !isTimeOffDay(entries[d])),
    [dates, holidayMap, entries]
  );
  const expectedHours = workingDates.length * 8;

  const persistEntry = useCallback(
    (entry: EntryData) => {
      pendingSaves.current += 1;
      setSaveState("saving");
      fetch(`/api/timesheets/${props.timesheetId}/entries`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry),
      })
        .then((res) => {
          pendingSaves.current -= 1;
          if (!res.ok) setSaveState("error");
          else if (pendingSaves.current === 0) setSaveState("saved");
        })
        .catch(() => {
          pendingSaves.current -= 1;
          setSaveState("error");
        });
    },
    [props.timesheetId]
  );

  const queueSave = useCallback(
    (date: string, immediate = false) => {
      clearTimeout(timers.current[date]);
      const run = () => {
        setEntries((current) => {
          const entry = current[date];
          // Unconfirmed non-zero hours on a public holiday are held back until
          // the user answers the confirmation dialog.
          if (entry && !(holidayMap.has(date) && entry.hours > 0 && !confirmedHolidayHours.current.has(date))) {
            persistEntry(entry);
          }
          return current;
        });
      };
      if (immediate) run();
      else timers.current[date] = setTimeout(run, 600);
    },
    [holidayMap, persistEntry]
  );

  // One request for the whole edit rather than one per day: 31 PATCHes would
  // be slow, would strobe the save indicator, and would make undo 31 more.
  async function applyBulk(patches: { date: string; patch: Partial<EntryData> }[], label: string, intent = "fill") {
    const protectedDate = (date: string) => entries[date].timeOffManaged || (intent !== "undo" && isTimeOffDay(entries[date]));
    const skippedLocally = patches.filter((p) => protectedDate(p.date)).length;
    patches = patches.filter((p) => !protectedDate(p.date));
    setBulkNotice(skippedLocally ? "Time-off days were left unchanged." : "");
    if (patches.length === 0) return;
    const before = patches.map((p) => entries[p.date]).filter(Boolean);
    function showRows(rows: EntryData[]) {
      setEntries((current) => ({ ...current, ...Object.fromEntries(rows.map((row) => [row.date, row])) }));
      setProjectText((current) => ({ ...current, ...Object.fromEntries(rows.map((row) => [row.date, options.find((option) => option.id === row.projectOptionId)?.name ?? ""])) }));
    }
    showRows(patches.map((p) => ({ ...entries[p.date], ...p.patch })));
    setBulkBusy(true);
    setSaveState("saving");
    try {
      const res = await fetch(`/api/timesheets/${props.timesheetId}/entries/bulk`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent, entries: patches.map((p) => ({ date: p.date, ...p.patch })) }),
      });
      if (!res.ok) throw new Error("The changes could not be saved.");
      const result: { entries: EntryData[]; skippedDates: string[] } = await res.json();
      showRows(result.entries);
      const skipped = new Set(result.skippedDates);
      if (skipped.size || skippedLocally) setBulkNotice("Time-off days were left unchanged.");
      setSaveState("saved");
      const changed = before.filter((entry) => !skipped.has(entry.date));
      setUndoState(changed.length ? { label: skipped.size || skippedLocally ? `${changed.length} days updated` : label, entries: changed } : null);
    } catch {
      setSaveState("error");
      showRows(before);
    } finally {
      setBulkBusy(false);
    }
  }

  async function undoBulk() {
    if (!undoState) return;
    const restore = undoState.entries;
    setUndoState(null);
    await applyBulk(
      restore.map((e) => ({
        date: e.date,
        patch: { hours: e.hours, category: e.category, projectOptionId: e.projectOptionId },
      })),
      "Undone", "undo"
    );
    setUndoState(null);
  }

  function applyToSelection() {
    const patch: Partial<EntryData> = {};
    if (bulkProject) patch.projectOptionId = bulkProject === "__clear__" ? null : bulkProject;
    if (bulkCategory) patch.category = bulkCategory;
    if (bulkHours !== "") {
      const hours = Math.min(24, Math.max(0, Number(bulkHours.replace(",", "."))));
      if (Number.isFinite(hours)) patch.hours = hours;
    }
    if (Object.keys(patch).length === 0) return;

    const targets = [...selection];
    applyBulk(
      targets.map((date) => ({ date, patch })),
      `${targets.length} ${targets.length === 1 ? "day" : "days"} updated`
    );
    setSelection(new Set());
    setBulkProject("");
    setBulkCategory("");
    setBulkHours("");
  }

  // Copies by calendar row + weekday: the 2nd Tuesday of the source month
  // lands on the 2nd Tuesday here.
  //
  // Earlier rows are searched first, so a month with a row the source didn't
  // have — a 5th or 6th row — repeats the source's last week for that weekday.
  // Later rows are the second pass, for the opposite case: this month's first
  // row can hold weekdays the source's first row never did (a month starting
  // on Monday after one starting on Friday), and those days would otherwise be
  // left blank. Checked across every month pair from 2024 to 2030: no working
  // day goes unmapped and no weekday is ever mapped from a different one.
  function slotProject(week: number, dow: number): string | undefined {
    const slots = props.previousMonth?.projectBySlot ?? {};
    for (let w = week; w >= 0; w--) {
      const hit = slots[`${w}:${dow}`];
      if (hit) return hit;
    }
    for (let w = week + 1; w <= 5; w++) {
      const hit = slots[`${w}:${dow}`];
      if (hit) return hit;
    }
    return undefined;
  }

  function copyPreviousMonth() {
    if (!props.previousMonth) return;
    const patches: { date: string; patch: Partial<EntryData> }[] = [];
    for (const date of workingDates) {
      const projectOptionId = slotProject(weekOfMonth(date), mondayIndex(date));
      if (!projectOptionId) continue;
      patches.push({ date, patch: { projectOptionId } });
    }
    if (patches.length === 0) return;
    applyBulk(patches, `${patches.length} days copied from ${props.previousMonth.label}`);
  }

  function updateEntry(date: string, patch: Partial<EntryData>, immediate = false) {
    if (entries[date]?.timeOffManaged && (patch.hours !== undefined || patch.category !== undefined || patch.projectOptionId !== undefined)) return;
    setEntries((current) => ({ ...current, [date]: { ...current[date], ...patch } }));
    queueSave(date, immediate);
  }

  function commitHours(date: string) {
    const entry = entries[date];
    if (!entry) return;
    if (holidayMap.has(date) && entry.hours > 0 && !confirmedHolidayHours.current.has(date)) {
      setHolidayPrompt({ date, localName: holidayMap.get(date)!, hours: entry.hours });
    }
  }

  function resolveHolidayPrompt(confirmed: boolean) {
    if (!holidayPrompt) return;
    const { date } = holidayPrompt;
    setHolidayPrompt(null);
    if (confirmed) {
      confirmedHolidayHours.current.add(date);
      queueSave(date, true);
    } else {
      updateEntry(date, { hours: 0 }, true);
    }
  }

  function onCategoryChange(date: string, category: string) {
    // Holiday / Time Off suggest zero hours; the value stays freely editable.
    const patch: Partial<EntryData> =
      category === "holiday" || category === "timeoff" || category === "unpaid_timeoff" ? { category, hours: 0 } : { category };
    updateEntry(date, patch, true);
  }

  // Checked on every keystroke (not just blur) so "Add as a new project"
  // appears immediately once the typed text doesn't match an existing
  // option — the field is a free-text autocomplete, not a restricted list.
  // The entry itself is only saved once the text resolves to a real project.
  function onProjectInput(date: string, raw: string) {
    setProjectText((cur) => ({ ...cur, [date]: raw }));
    const value = raw.trim();
    if (!value) {
      setProjectPrompt((cur) => (cur?.date === date ? null : cur));
      updateEntry(date, { projectOptionId: null }, true);
      return;
    }
    const match = options.find((o) => o.name.toLowerCase() === value.toLowerCase());
    if (match) {
      setProjectPrompt((cur) => (cur?.date === date ? null : cur));
      updateEntry(date, { projectOptionId: match.id }, true);
    } else {
      setProjectPrompt({ date, value });
    }
  }

  // Leaving the cell on text that matches nothing puts the saved project name
  // back, so the cell never shows something the timesheet doesn't hold.
  function revertProjectText(date: string) {
    setProjectPrompt((cur) => (cur?.date === date ? null : cur));
    setProjectText((cur) => ({
      ...cur,
      [date]: options.find((o) => o.id === entries[date]?.projectOptionId)?.name ?? "",
    }));
  }

  async function addProjectOption(date: string, name: string) {
    setProjectPrompt(null);
    const res = await fetch("/api/project-options", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      revertProjectText(date);
      return;
    }
    const created: { id: string; name: string; baNumber: string | null } = await res.json();
    setOptions((cur) =>
      cur.some((o) => o.id === created.id)
        ? cur
        : [...cur, { id: created.id, name: created.name, baNumber: created.baNumber, active: true }].sort((a, b) =>
            a.name.localeCompare(b.name)
          )
    );
    setProjectText((cur) => ({ ...cur, [date]: created.name }));
    updateEntry(date, { projectOptionId: created.id }, true);
  }

  async function toggleColumn(
    column: "showProjectColumn" | "showCommentColumn" | "showProjectBreakdown",
    value: boolean
  ) {
    const patch: Record<string, boolean> = { [column]: value };
    if (column === "showProjectColumn") {
      setShowProject(value);
      // The breakdown has nothing to compute without per-day project data.
      if (!value && showBreakdown) {
        setShowBreakdown(false);
        patch.showProjectBreakdown = false;
      }
    } else if (column === "showCommentColumn") {
      setShowComment(value);
    } else {
      setShowBreakdown(value);
    }
    await fetch(`/api/timesheets/${props.timesheetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  }

  async function changeClient(clientId: string) {
    const res = await fetch(`/api/timesheets/${props.timesheetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId }),
    });
    if (res.ok) router.refresh();
    else {
      const data = await res.json().catch(() => ({}));
      alert(data.error ?? "Could not change client.");
    }
  }

  async function submit() {
    setSubmitting(true);
    setSubmitError(null);
    const res = await fetch(`/api/timesheets/${props.timesheetId}/submit`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setConsent(true);
      setConsentAt(data.consentCheckedAt);
    } else {
      setSubmitError(data.error ?? "Submission failed.");
    }
    setSubmitting(false);
  }

  async function deleteTimesheet() {
    setDeleteBusy(true);
    setDeleteError(null);
    const res = await fetch(`/api/timesheets/${props.timesheetId}`, { method: "DELETE" });
    if (res.ok) {
      router.push(props.isAdmin && !props.isOwner ? "/admin/timesheets" : "/timesheets");
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setDeleteError(data.error ?? "Could not delete timesheet.");
      setDeleteBusy(false);
    }
  }

  // ---- selection -------------------------------------------------------
  function toggleDate(date: string, shift: boolean) {
    setSelection((cur) => {
      const next = new Set(cur);
      if (shift && anchorDate) {
        const a = dates.indexOf(anchorDate);
        const b = dates.indexOf(date);
        const [lo, hi] = a < b ? [a, b] : [b, a];
        for (let i = lo; i <= hi; i++) next.add(dates[i]);
      } else if (next.has(date)) {
        next.delete(date);
      } else {
        next.add(date);
      }
      return next;
    });
    if (!shift) setAnchorDate(date);
  }

  // ---- keyboard --------------------------------------------------------
  type CellColumn = "hours" | "project" | "comment";

  function focusCell(date: string, column: CellColumn) {
    const el = document.querySelector<HTMLInputElement>(`[data-cell="${column}:${date}"]`);
    el?.focus();
    el?.select?.();
  }

  // Navigation walks working days only; a weekend row (reachable by clicking)
  // falls back to the full list so focus is never stuck.
  function moveFocus(date: string, column: CellColumn, delta: number) {
    const pool = workingDates.includes(date) ? workingDates : dates;
    const target = pool[pool.indexOf(date) + delta];
    if (target) focusCell(target, column);
  }

  // Copies the previous *working* day, not the previous row: on a Monday the
  // row above is Sunday, which is always empty and never what was meant.
  function fillDown(date: string, column: CellColumn) {
    if (isTimeOffDay(entries[date])) return;
    const pool = workingDates.includes(date) ? workingDates : dates;
    const idx = pool.indexOf(date);
    if (idx <= 0) return;
    const above = entries[pool[idx - 1]];
    if (!above) return;
    if (column === "hours") updateEntry(date, { hours: above.hours }, true);
    if (column === "comment") updateEntry(date, { comment: above.comment }, true);
    if (column === "project") {
      updateEntry(date, { projectOptionId: above.projectOptionId }, true);
      setProjectText((cur) => ({
        ...cur,
        [date]: options.find((o) => o.id === above.projectOptionId)?.name ?? "",
      }));
    }
  }

  function onCellKeyDown(e: React.KeyboardEvent<HTMLInputElement>, date: string, column: CellColumn) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
      // Ctrl/Cmd+D is "bookmark" in the browser; this cell owns it instead.
      e.preventDefault();
      fillDown(date, column);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (column === "hours") commitHours(date);
      // Shift+Enter walks back up, the way it does in a spreadsheet.
      moveFocus(date, column, e.shiftKey ? -1 : 1);
      return;
    }
    // The project cell is a datalist autocomplete — ↑/↓ belong to its dropdown,
    // so row navigation there would fight the browser. Enter still moves down.
    if (column !== "project" && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      moveFocus(date, column, e.key === "ArrowDown" ? 1 : -1);
    }
  }

  // A column of numbers copied out of Excel fills downwards from this cell.
  // A single value is left to the browser so ordinary pasting still works.
  function onHoursPaste(e: React.ClipboardEvent<HTMLInputElement>, date: string) {
    const raw = e.clipboardData.getData("text");
    const values = raw.split(/[\r\n\t]+/).map((v) => v.trim()).filter((v) => v !== "");
    if (values.length < 2) return;
    e.preventDefault();
    const pool = workingDates.includes(date) ? workingDates : dates;
    const start = pool.indexOf(date);
    const patches: { date: string; patch: Partial<EntryData> }[] = [];
    values.forEach((value, i) => {
      const target = pool[start + i];
      if (!target) return;
      const hours = Number(value.replace(",", "."));
      if (!Number.isFinite(hours)) return;
      patches.push({ date: target, patch: { hours: Math.min(24, Math.max(0, hours)) } });
    });
    applyBulk(patches, `${patches.length} ${patches.length === 1 ? "day" : "days"} pasted`);
  }

  async function toggleLock(locked: boolean) {
    setLockBusy(true);
    const res = await fetch(`/api/timesheets/${props.timesheetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locked }),
    });
    setLockBusy(false);
    if (res.ok) router.refresh();
    else {
      const data = await res.json().catch(() => ({}));
      alert(data.error ?? "Could not change the lock.");
    }
  }

  const readOnly = !props.canEdit;
  // Admins can delete any timesheet; the owner may only delete their own
  // while it hasn't been submitted yet (a submitted sheet is a signed record).
  const canDelete = props.isAdmin || (props.isOwner && !consent);

  return (
    <div className="fade-up">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 max-sm:flex-col max-sm:items-stretch">
        <div>
          <Link href={props.isAdmin && !props.isOwner ? "/admin/timesheets" : "/timesheets"} className="text-sm text-ink-500 transition hover:text-ink-300">
            ← Back
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            {props.monthLabel} <span className="text-ink-500">·</span>{" "}
            {props.isAdmin && props.clients.length > 0 ? (
              <select
                value={props.clientId}
                onChange={(e) => changeClient(e.target.value)}
                className="rounded-lg border border-transparent bg-transparent text-2xl font-bold text-accent-400 outline-none transition hover:border-surface-600"
                title="Edit client (admin)"
              >
                {props.clients.map((c) => (
                  <option key={c.id} value={c.id} className="bg-surface-900 text-base">{c.name}</option>
                ))}
              </select>
            ) : (
              <span className="text-accent-400">{props.clientName}</span>
            )}
          </h1>
          {!props.isOwner && <p className="mt-0.5 text-sm text-ink-500">{props.ownerName}</p>}
        </div>
        <div className="flex items-center gap-3 max-sm:flex-col max-sm:items-stretch">
          <span className={`text-xs ${saveState === "error" ? "text-danger-400" : "text-ink-500"}`}>
            {saveState === "saving" ? "Saving…" : saveState === "saved" ? "All changes saved" : saveState === "error" ? "Save failed — retry your last change" : ""}
          </span>
          {/* Download and the destructive actions are the reason someone
              opens this page on a phone — they get full-width tap targets. */}
          <a
            href={`/api/timesheets/${props.timesheetId}/pdf`}
            className={`${buttonSecondaryClass} max-sm:w-full max-sm:justify-center max-sm:py-2.5 max-sm:text-center`}
          >
            Download PDF
          </a>
          {props.isAdmin && (
            <button
              onClick={() => toggleLock(!props.lockedAt)}
              disabled={lockBusy}
              className={`${buttonSecondaryClass} max-sm:w-full max-sm:py-2.5`}
            >
              {lockBusy ? "Saving…" : props.lockedAt ? "Unlock timesheet" : "Lock timesheet"}
            </button>
          )}
          {canDelete && (
            <button onClick={() => setDeleteDialog(true)} className={`${buttonDangerClass} max-sm:w-full max-sm:py-2.5`}>
              Delete timesheet
            </button>
          )}
        </div>
      </div>

      {props.lockedAt ? (
        <div className="mb-4 rounded-xl border border-warn-400/30 bg-warn-400/10 px-4 py-3 text-sm text-warn-400">
          Locked by {props.lockedByName ?? "an admin"} on{" "}
          {new Date(props.lockedAt).toLocaleDateString("de-DE")} — nobody can edit it, admins included.
          {props.isAdmin && " Use Unlock timesheet to reopen it."}
        </div>
      ) : (
        readOnly && (
          <div className="mb-4 rounded-xl border border-surface-600 bg-surface-850 px-4 py-3 text-sm text-ink-300">
            This timesheet is closed{props.isOwner ? " — you have two more recent months open" : ""}. Contact the admin for corrections.
          </div>
        )
      )}
      {!props.hasSignature && props.isOwner && (
        <div className="mb-4 rounded-xl border border-warn-400/30 bg-warn-400/10 px-4 py-3 text-sm text-warn-400">
          You haven&apos;t uploaded a signature yet — it&apos;s required before submitting.{" "}
          <Link href="/profile" className="font-semibold underline">Upload it in your profile.</Link>
        </div>
      )}

      {!readOnly && (
        <div className="mb-4 flex flex-wrap gap-6 rounded-xl border border-surface-700 bg-surface-900 px-4 py-3 max-sm:gap-3">
          <label className="flex items-center gap-2.5 text-sm text-ink-300">
            <input type="checkbox" checked={showProject} onChange={(e) => toggleColumn("showProjectColumn", e.target.checked)} className="h-4 w-4 accent-[var(--color-accent-500)]" />
            Include project column
          </label>
          <label className="flex items-center gap-2.5 text-sm text-ink-300">
            <input type="checkbox" checked={showComment} onChange={(e) => toggleColumn("showCommentColumn", e.target.checked)} className="h-4 w-4 accent-[var(--color-accent-500)]" />
            Include comment column
          </label>
          <label className={`flex items-center gap-2.5 text-sm ${showProject ? "text-ink-300" : "text-ink-500 opacity-60"}`}>
            <input
              type="checkbox"
              checked={showBreakdown}
              disabled={!showProject}
              onChange={(e) => toggleColumn("showProjectBreakdown", e.target.checked)}
              className="h-4 w-4 accent-[var(--color-accent-500)]"
            />
            Include project hours breakdown
          </label>
        </div>
      )}

      {!readOnly && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-surface-700 bg-surface-900 px-4 py-3 text-sm max-sm:gap-2">
          <button
            className="font-medium text-accent-400 transition hover:text-accent-500"
            onClick={() => {
              setSelection(new Set(workingDates));
              setAnchorDate(null);
            }}
          >
            Select all working days
          </button>
          {selection.size > 0 && (
            <button className="text-ink-500 transition hover:text-ink-300" onClick={() => setSelection(new Set())}>
              Clear selection
            </button>
          )}
          {showProject && props.previousMonth && (
            <button
              className="font-medium text-accent-400 transition hover:text-accent-500 disabled:opacity-50"
              disabled={bulkBusy}
              onClick={copyPreviousMonth}
              title="Copies by weekday: the 2nd Tuesday of the previous month lands on the 2nd Tuesday of this one"
            >
              Copy projects from {props.previousMonth.label}
            </button>
          )}
          <span className="ml-auto text-xs text-ink-500 max-sm:ml-0 max-sm:w-full">
            {workingDates.length} working days · {expectedHours}h expected ·{" "}
            <span className={total === expectedHours ? "text-ink-300" : "text-warn-400"}>{formatHours(total)}h entered</span>
          </span>
        </div>
      )}

      {/* Appears only with a selection, so the ordinary view stays quiet. */}
      {!readOnly && selection.size > 0 && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-accent-500/40 bg-accent-600/10 px-4 py-3 max-sm:items-stretch">
          <span className="text-sm font-medium text-ink-100">
            {selection.size} {selection.size === 1 ? "day" : "days"} selected
          </span>
          {showProject && (
            <div className="w-56 max-sm:w-full">
              <select className={selectClass} value={bulkProject} onChange={(e) => setBulkProject(e.target.value)}>
                <option value="">Project — leave as is</option>
                {activeProjects.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
                <option value="__clear__">Clear project</option>
              </select>
            </div>
          )}
          <div className="w-40 max-sm:w-full">
            <select className={selectClass} value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)}>
              <option value="">Category — leave as is</option>
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>{c.label === "—" ? "No category" : c.label}</option>
              ))}
            </select>
          </div>
          <input
            className="w-24 rounded-md border border-surface-600 bg-surface-850 px-2 py-1.5 text-right text-sm tabular-nums outline-none transition focus:border-accent-500 max-sm:w-full max-sm:text-left"
            placeholder="Hours"
            inputMode="decimal"
            value={bulkHours}
            onChange={(e) => setBulkHours(e.target.value)}
          />
          <button className={`${buttonClass} max-sm:w-full`} disabled={bulkBusy} onClick={applyToSelection}>
            {bulkBusy ? "Applying…" : "Apply"}
          </button>
        </div>
      )}

      {showProject && (
        <p className="mb-3 text-xs text-ink-500">
          Projekt: start typing to filter existing projects, or enter a name that isn&apos;t on the list yet — you&apos;ll be offered to add it as a new project.
        </p>
      )}
      {!readOnly && (
        <p className="mb-3 text-xs text-ink-500">
          Keyboard: ↑/↓ move between working days, Enter moves down, Shift+Enter moves up, Tab moves across,
          Ctrl/Cmd+D copies the day above. Weekends, holidays and time off are skipped. A column of numbers pasted into
          an hours cell fills downwards.
        </p>
      )}

      {/* Day table left, breakdowns right; they stack below each other only
          once the viewport is too narrow to hold both. */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 overflow-x-auto rounded-2xl border border-surface-700 bg-surface-900 max-sm:border-0 max-sm:bg-transparent">
        <table className="day-table w-full text-sm max-sm:block">
          <thead className="max-sm:hidden">
            <tr className="border-b border-surface-700 text-left text-xs uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3 font-medium">Datum</th>
              <th className="px-4 py-3 font-medium">Tag</th>
              <th className="px-4 py-3 font-medium">Stunden</th>
              <th className="px-4 py-3 font-medium">Bemerkungen</th>
              {showProject && <th className="px-4 py-3 font-medium">Projekt</th>}
              {showComment && <th className="px-4 py-3 font-medium">Kommentar</th>}
            </tr>
          </thead>
          <tbody className="max-sm:block">
            {dates.map((date) => {
              const entry = entries[date];
              const weekend = isWeekend(date);
              const holidayName = holidayMap.get(date);
              return (
                <tr
                  key={date}
                  className={`border-b border-surface-800 transition-colors last:border-b-0 hover:bg-surface-850 max-sm:mb-2 max-sm:block max-sm:rounded-xl max-sm:border max-sm:border-surface-700 max-sm:bg-surface-900 max-sm:p-3 ${
                    weekend ? "bg-surface-950/60 text-ink-500" : ""
                  } ${selection.has(date) ? "bg-accent-600/15" : ""}`}
                >
                  {/* Clicking a date selects the row; shift-click extends from
                      the last one clicked. The whole cell is the target. */}
                  <td
                    className={`whitespace-nowrap px-4 py-1.5 tabular-nums max-sm:block max-sm:px-0 max-sm:text-base max-sm:font-semibold ${readOnly ? "" : "cursor-pointer select-none"}`}
                    onClick={(e) => !readOnly && toggleDate(date, e.shiftKey)}
                    title={readOnly ? undefined : "Click to select this day, shift-click to extend"}
                  >
                    {formatGermanDate(date)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-1.5 max-sm:block max-sm:px-0 max-sm:pt-0 max-sm:text-ink-500">
                    {germanWeekday(date)}
                    {holidayName && (
                      <span className="ml-2 rounded-full bg-accent-600/20 px-2 py-0.5 text-[11px] font-medium text-accent-400" title={holidayName}>
                        {holidayName}
                      </span>
                    )}
                  </td>
                  <td data-label="Stunden" className="px-4 py-1.5 max-sm:block max-sm:px-0 max-sm:pt-2">
                    <input
                      // Deliberately not type="number": the native spinner
                      // owns ↑/↓ and the scroll wheel, both of which this
                      // table needs for navigation and safety.
                      type="text"
                      inputMode="decimal"
                      data-cell={`hours:${date}`}
                      disabled={readOnly || entry.timeOffManaged}
                      value={hoursDraft?.date === date ? hoursDraft.value : entry.hours}
                      onChange={(e) => {
                        const typed = e.target.value;
                        setHoursDraft({ date, value: typed });
                        const raw = typed.replace(",", ".");
                        if (raw === "") {
                          updateEntry(date, { hours: 0 });
                          return;
                        }
                        const parsed = Number(raw);
                        // Half-typed values like "8." are kept on screen but
                        // not saved until they parse.
                        if (!Number.isFinite(parsed)) return;
                        // Hard cap at 24 — a day cannot have more hours than that.
                        updateEntry(date, { hours: Math.min(24, Math.max(0, parsed)) });
                      }}
                      onBlur={() => {
                        setHoursDraft(null);
                        commitHours(date);
                      }}
                      onKeyDown={(e) => onCellKeyDown(e, date, "hours")}
                      onPaste={(e) => onHoursPaste(e, date)}
                      onFocus={(e) => e.target.select()}
                      className={`w-20 rounded-md border bg-surface-850 px-2 py-1 text-right tabular-nums outline-none transition focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 max-sm:w-full max-sm:py-2 max-sm:text-left ${
                        entry.hours > 12
                          ? "border-warn-400/60 focus:border-warn-400 focus:ring-warn-400/30"
                          : "border-surface-600 focus:border-accent-500 focus:ring-accent-500/30"
                      }`}
                      title={entry.hours > 12 ? "More than 12 hours logged for this day." : undefined}
                    />
                    {entry.hours > 12 && (
                      <div className="mt-1 whitespace-nowrap text-[11px] text-warn-400">Over 12h — please confirm</div>
                    )}
                  </td>
                  <td data-label="Bemerkungen" className="px-4 py-1.5 max-sm:block max-sm:px-0 max-sm:pt-2">
                    <select
                      disabled={readOnly || entry.timeOffManaged}
                      value={entry.category}
                      onChange={(e) => onCategoryChange(date, e.target.value)}
                      className="rounded-md border border-surface-600 bg-surface-850 px-2 py-1 text-sm outline-none transition focus:border-accent-500 disabled:cursor-not-allowed disabled:opacity-60 max-sm:w-full max-sm:py-2"
                    >
                      {CATEGORY_OPTIONS.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </select>
                    {entry.timeOffManaged && <Link href={props.isOwner ? "/timeoff" : "/timeoff/team"} className="mt-1 block text-xs text-accent-400 hover:underline">Managed in Timeoff</Link>}
                  </td>
                  {showProject && (
                    <td data-label="Projekt" className="px-4 py-1.5 max-sm:block max-sm:px-0 max-sm:pt-2">
                      <input
                        list="project-options"
                        disabled={readOnly || entry.timeOffManaged}
                        data-cell={`project:${date}`}
                        value={projectText[date] ?? ""}
                        onChange={(e) => onProjectInput(date, e.target.value)}
                        onKeyDown={(e) => onCellKeyDown(e, date, "project")}
                        placeholder="Type or pick a project…"
                        title="Autocomplete — type an existing project or a brand-new one."
                        className="w-44 rounded-md border border-surface-600 bg-surface-850 px-2 py-1 outline-none transition placeholder:text-ink-500/60 focus:border-accent-500 disabled:cursor-not-allowed disabled:opacity-60 max-sm:w-full max-sm:py-2"
                      />
                      {projectPrompt?.date === date && (
                        <div className="mt-1 flex items-center gap-2 text-xs text-ink-300">
                          <span>&ldquo;{projectPrompt.value}&rdquo; isn&apos;t on the list yet.</span>
                          <button onClick={() => addProjectOption(date, projectPrompt.value)} className="font-semibold text-accent-400 hover:text-accent-500">Add as a new project</button>
                          <button onClick={() => revertProjectText(date)} className="text-ink-500 hover:text-ink-300">Dismiss</button>
                        </div>
                      )}
                    </td>
                  )}
                  {showComment && (
                    <td data-label="Kommentar" className="px-4 py-1.5 max-sm:block max-sm:px-0 max-sm:pt-2">
                      <input
                        data-cell={`comment:${date}`}
                        disabled={readOnly}
                        value={entry.comment ?? ""}
                        onChange={(e) => updateEntry(date, { comment: e.target.value || null })}
                        onKeyDown={(e) => onCellKeyDown(e, date, "comment")}
                        placeholder="Comment…"
                        className="w-full min-w-48 rounded-md border border-surface-600 bg-surface-850 px-2 py-1 outline-none transition placeholder:text-ink-500/60 focus:border-accent-500 disabled:cursor-not-allowed disabled:opacity-60"
                      />
                    </td>
                  )}
                </tr>
              );
            })}
            <tr className="bg-surface-850 font-semibold max-sm:flex max-sm:items-center max-sm:justify-between max-sm:rounded-xl max-sm:px-3">
              <td className="px-4 py-3 max-sm:px-0" colSpan={2}>SUMME</td>
              <td className="w-1 px-4 py-3 text-right tabular-nums max-sm:w-auto max-sm:px-0">{formatHours(total)}</td>
              <td className="max-sm:hidden" colSpan={1 + (showProject ? 1 : 0) + (showComment ? 1 : 0)} />
            </tr>
          </tbody>
        </table>
      </div>

      {/* Both tables list only what has hours, so both can legitimately be
          empty — an empty one is left out rather than rendered headers-only. */}
      {/* Both tables list only what has hours, so both can be empty. The
          column still renders in that case: silently showing nothing makes the
          checkbox look broken. The BA table can be empty on its own when no
          project in use carries a BA number. */}
      {showBreakdown && showProject && (
        <div className="w-full space-y-6 lg:w-[26rem] lg:shrink-0">
          {breakdownRows.length > 0 ? (
            <BreakdownTable heading="Projects" rows={breakdownRows} />
          ) : (
            <div className="rounded-2xl border border-dashed border-surface-600 bg-surface-900 px-5 py-6 text-sm text-ink-500">
              <div className="font-medium text-ink-300">Project hours breakdown</div>
              <p className="mt-1">
                Nothing to summarise yet — assign a project to a day in the Projekt column and its hours
                will appear here.
              </p>
            </div>
          )}
          {baRows.length > 0 && <BreakdownTable heading="BA number" rows={baRows} />}
        </div>
      )}
      </div>

      <datalist id="project-options">
        {activeProjects.map((o) => (
          <option key={o.id} value={o.name} />
        ))}
      </datalist>

      <div className="mt-6 rounded-2xl border border-surface-700 bg-surface-900 p-5">
        {consent ? (
          <div className="flex items-center gap-3 text-sm">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-success-400/20 text-success-400">✓</span>
            <div>
              <div className="font-medium text-success-400">Submitted</div>
              <div className="text-ink-500">
                Consent given{consentAt ? ` on ${new Date(consentAt).toLocaleDateString("de-DE")} at ${new Date(consentAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : ""}.
                {props.canEdit && " Corrections remain possible and don't require re-submission."}
              </div>
            </div>
          </div>
        ) : props.isOwner || props.isAdmin ? (
          <div>
            <label className="flex items-start gap-3 text-sm text-ink-300">
              <input
                type="checkbox"
                checked={consentDraft}
                onChange={(e) => setConsentDraft(e.target.checked)}
                disabled={readOnly}
                className="mt-0.5 h-4 w-4 accent-[var(--color-accent-500)]"
              />
              <span>
                I confirm the hours entered above are accurate and I am submitting this as my signed timesheet
                for <strong>{props.monthLabel}</strong>.
              </span>
            </label>
            {submitError && <p className="mt-3 text-sm text-danger-400">{submitError}</p>}
            <button onClick={submit} disabled={!consentDraft || submitting || readOnly} className={`${buttonClass} mt-4`}>
              {submitting ? "Submitting…" : "Submit timesheet"}
            </button>
          </div>
        ) : (
          <p className="text-sm text-ink-500">Not submitted yet.</p>
        )}
      </div>

      {bulkNotice && <p role="status" className="text-sm text-ink-300">{bulkNotice}</p>}
      {undoState && (
        <div className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-4 rounded-xl border border-surface-600 bg-surface-800 px-5 py-3 text-sm shadow-xl">
          <span className="text-ink-300">{undoState.label}</span>
          <button className="font-semibold text-accent-400 transition hover:text-accent-500" onClick={undoBulk}>
            Undo
          </button>
          <button className="text-ink-500 transition hover:text-ink-300" onClick={() => setUndoState(null)}>
            Dismiss
          </button>
        </div>
      )}

      {props.history.length > 0 && (
        <div className="mt-6 rounded-2xl border border-surface-700 bg-surface-900 p-5">
          <h2 className="text-sm font-semibold">Changes by someone else</h2>
          <p className="mt-1 text-xs text-ink-500">
            Edits to this timesheet made by anyone other than {props.isOwner ? "you" : props.ownerName}.
          </p>
          <ul className="mt-3 space-y-2 text-sm">
            {props.history.map((h, i) => (
              <li key={`${h.at}-${i}`} className="flex flex-wrap gap-x-2 text-ink-300">
                <span className="tabular-nums text-ink-500">
                  {new Date(h.at).toLocaleDateString("de-DE")}{" "}
                  {new Date(h.at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
                </span>
                <span className="font-medium text-ink-100">{h.actorName}</span>
                <span>{h.summary}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {holidayPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="fade-up w-full max-w-md rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl">
            <h2 className="text-lg font-semibold">Public holiday</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-300">
              {formatGermanDate(holidayPrompt.date)} is a Bavarian public holiday
              (<span className="text-ink-100">{holidayPrompt.localName}</span>). Are you sure you want to log{" "}
              <strong>{holidayPrompt.hours}</strong> hours on this day?
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button className={buttonSecondaryClass} onClick={() => resolveHolidayPrompt(false)}>
                Cancel — keep 0
              </button>
              <button className={buttonClass} onClick={() => resolveHolidayPrompt(true)}>
                Yes, log hours
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !deleteBusy && setDeleteDialog(false)}>
          <div className="fade-up w-full max-w-sm rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold">Delete timesheet?</h2>
            <p className="mt-2 text-sm text-ink-300">
              This permanently removes {props.monthLabel} and all its day entries. It cannot be undone.
            </p>
            {deleteError && <p className="mt-3 text-sm text-danger-400">{deleteError}</p>}
            <div className="mt-6 flex justify-end gap-3">
              <button className={buttonSecondaryClass} disabled={deleteBusy} onClick={() => setDeleteDialog(false)}>Cancel</button>
              <button className={buttonDangerClass} disabled={deleteBusy} onClick={deleteTimesheet}>
                {deleteBusy ? "Deleting…" : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

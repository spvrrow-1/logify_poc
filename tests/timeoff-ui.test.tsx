// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
import TimesheetEditor from "@/components/TimesheetEditor";
import TimeOffSettings from "@/components/timeoff/TimeOffSettings";
import TimeOffDashboard from "@/components/timeoff/TimeOffDashboard";
import { berlinToday } from "@/lib/timeoff-rules";

const fixtures = [
  { date: "2026-09-14", hours: 8, category: "none", projectOptionId: "original", comment: null, timeOffManaged: false },
  { date: "2026-09-15", hours: 0, category: "timeoff", projectOptionId: null, comment: null, timeOffManaged: true },
  { date: "2026-09-16", hours: 0, category: "unpaid_timeoff", projectOptionId: null, comment: null, timeOffManaged: true },
  { date: "2026-09-17", hours: 8, category: "none", projectOptionId: "original", comment: null, timeOffManaged: false },
];
const props = {
  timesheetId: "sheet", monthLabel: "September 2026", clientId: "client", clientName: "Example", ownerName: "Test Employee",
  isOwner: true, isAdmin: false, canEdit: true, showProjectColumn: true, showCommentColumn: false, showProjectBreakdown: false,
  lockedAt: null, lockedByName: null, consentChecked: false, consentCheckedAt: null, hasSignature: true, holidays: [], history: [], clients: [],
  previousMonth: { label: "August 2026", projectBySlot: { "0:0": "copied", "0:1": "copied", "0:2": "copied", "0:3": "copied" } },
  projects: [{ id: "original", name: "Original project", baNumber: null, active: true }, { id: "copied", name: "Copied project", baNumber: null, active: true }],
  entries: fixtures,
};
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { vi.stubGlobal("React", React); fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const cell = (column: string, date: string) => document.querySelector<HTMLInputElement>(`[data-cell="${column}:${date}"]`)!;

describe("timesheet fill interactions", () => {
  it("copying projects skips paid/unpaid dates and disables their project fields", async () => {
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body);
      return { ok: true, json: async () => ({ skippedDates: [], entries: body.entries.map((patch: any) => ({ ...fixtures.find((entry) => entry.date === patch.date), ...patch })) }) };
    });
    render(<TimesheetEditor {...props} />);
    expect(cell("project", "2026-09-15").disabled).toBe(true);
    expect(cell("hours", "2026-09-16").disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Copy projects from August 2026" }));
    await waitFor(() => expect(cell("project", "2026-09-14").value).toBe("Copied project"));
    const posted = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(posted.entries.map((entry: any) => entry.date)).toEqual(["2026-09-14", "2026-09-17"]);
    expect(cell("project", "2026-09-15").value).toBe("");
    expect(cell("project", "2026-09-16").value).toBe("");
  });
  it("refreshes a date skipped by the server when vacation was recorded in another window", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ skippedDates: ["2026-09-17"], entries: [
      { ...fixtures[0], projectOptionId: "copied" }, { ...fixtures[3], hours: 0, category: "timeoff", projectOptionId: null, timeOffManaged: true },
    ] }) });
    render(<TimesheetEditor {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy projects from August 2026" }));
    await screen.findByText("Time-off days were left unchanged.");
    expect(cell("project", "2026-09-17").value).toBe("");
    expect(cell("project", "2026-09-17").disabled).toBe(true);
    expect(cell("hours", "2026-09-17").value).toBe("0");
  });
  it("restores visible project names and releases the button after a failed bulk save", async () => {
    fetchMock.mockRejectedValue(new Error("Offline"));
    render(<TimesheetEditor {...props} />);
    const copy = screen.getByRole("button", { name: "Copy projects from August 2026" }) as HTMLButtonElement;
    await userEvent.click(copy);
    await waitFor(() => expect(cell("project", "2026-09-14").value).toBe("Original project"));
    expect(copy.disabled).toBe(false);
  });
  it("keeps sync enabled and reports a failed setting change", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "Could not save the setting." }) });
    render(<TimeOffSettings initial={{ enabled: true, syncedDays: 0, waitingDays: 0, pendingChanges: 0, issues: [] }} />);
    await userEvent.click(screen.getByRole("switch", { name: "Automatically update my timesheets" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
  });
});

const personal = () => ({ year: Number(berlinToday().slice(0, 4)),
  balance: { allowance: 30, remaining: 30, paidTaken: 0, paidPlanned: 0, unpaidTaken: 0, unpaidPlanned: 0 },
  entries: [] as any[], sync: { enabled: true, syncedDays: 0, waitingDays: 0, pendingChanges: 0, issues: [] },
});
const reply = (body: unknown, ok = true) => ({ ok, json: async () => body });
describe("vacation date validation in the form", () => {
  it("rechecks after saving and blocks recording the same day twice", async () => {
    let saved = false;
    const initial = personal();
    const entry = { id: "saved", startDate: berlinToday(), endDate: berlinToday(), kind: "paid", note: "", version: 1, days: 1, daysThisYear: 1 };
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).includes("/preview?")) return saved ? reply({ error: "You already have time off on " + berlinToday() }, false) : reply({ count: 1 });
      if (init?.method === "POST") { saved = true; return reply({ id: entry.id }); }
      return reply({ ...initial, entries: [entry], balance: { ...initial.balance, remaining: 29, paidTaken: 1 } });
    });
    render(<TimeOffDashboard initial={initial} />);
    const record = screen.getByRole("button", { name: "Record time off" }) as HTMLButtonElement;
    await waitFor(() => expect(record.disabled).toBe(false));
    await userEvent.dblClick(record);
    await screen.findByText("You already have time off on " + berlinToday());
    expect(record.disabled).toBe(true);
    expect(fetchMock.mock.calls.filter((call) => call[1]?.method === "POST")).toHaveLength(1);
    expect(screen.getByRole("region", { name: initial.year + " vacation balance" }).textContent).toContain("29 days");
  });
  it("allows editing the existing entry without treating its own date as an overlap", async () => {
    const initial = personal();
    initial.entries = [{ id: "existing", startDate: berlinToday(), endDate: berlinToday(), kind: "paid", note: "", version: 1, days: 1, daysThisYear: 1 }];
    fetchMock.mockImplementation(async (url) => String(url).includes("entryId=existing") ? reply({ count: 1 }) : reply({ error: "Already recorded" }, false));
    HTMLElement.prototype.scrollIntoView = vi.fn();
    render(<TimeOffDashboard initial={initial} />);
    await screen.findByText("Already recorded");
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(false));
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes("entryId=existing"))).toBe(true);
  });
  it("ignores late validation results for an older date range", async () => {
    let resolveOld: (value: unknown) => void = () => {};
    fetchMock.mockImplementation((url) => String(url).includes("startDate=" + berlinToday())
      ? new Promise((resolve) => { resolveOld = resolve; })
      : Promise.resolve(reply({ error: "This new date is already recorded." }, false)));
    render(<TimeOffDashboard initial={personal()} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("First day"), { target: { value: "2027-06-07" } });
    expect((screen.getByRole("button", { name: "Record time off" }) as HTMLButtonElement).disabled).toBe(true);
    await screen.findByText("This new date is already recorded.");
    await act(async () => { resolveOld(reply({ count: 1 })); });
    expect(screen.getByText("This new date is already recorded.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Record time off" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

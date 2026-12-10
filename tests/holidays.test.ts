// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ cache: { findUnique: vi.fn(), upsert: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma: { holidayCache: h.cache } }));
import { getBavarianHolidays } from "@/lib/holidays";
const holiday = { date: "2026-01-01", localName: "Neujahr", name: "New Year's Day" };
const network = vi.fn();
beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal("fetch", network); vi.spyOn(console, "error").mockImplementation(() => {}); h.cache.findUnique.mockResolvedValue(null); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it.each([[], [{ ...holiday, date: "2026-02-30", global: true }], [{ ...holiday, date: "2027-01-01", global: true }], {}])("refuses an empty or invalid holiday response before vacation can be charged: %j", async (body) => {
  network.mockResolvedValue({ ok: true, json: async () => body });
  await expect(getBavarianHolidays(2026, true)).rejects.toThrow("unavailable");
  expect(h.cache.upsert).not.toHaveBeenCalled();
});
it.each(["[]", "invalid-json", JSON.stringify([{ ...holiday, date: "2027-01-01" }])])("refreshes an invalid cached calendar instead of accepting it: %s", async (json) => {
  h.cache.findUnique.mockResolvedValue({ json, fetchedAt: new Date() });
  network.mockResolvedValue({ ok: true, json: async () => [{ ...holiday, global: true }] });
  expect(await getBavarianHolidays(2026, true)).toEqual([holiday]);
  expect(network).toHaveBeenCalledTimes(1);
});
it("keeps a valid stale calendar usable when the public service is unavailable", async () => {
  h.cache.findUnique.mockResolvedValue({ json: JSON.stringify([holiday]), fetchedAt: new Date(0) });
  network.mockRejectedValue(new Error("Offline"));
  expect(await getBavarianHolidays(2026, true)).toEqual([holiday]);
});

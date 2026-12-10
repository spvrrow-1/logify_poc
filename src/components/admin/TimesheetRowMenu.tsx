// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { buttonClass, buttonDangerClass, buttonSecondaryClass, labelClass, selectClass } from "../forms";

const MENU_WIDTH = 176;
// Four items now that Lock joined the menu.
const MENU_HEIGHT = 168;

export default function TimesheetRowMenu({ timesheetId, currentClientId, clients, locked }: {
  timesheetId: string;
  currentClientId: string;
  clients: { id: string; name: string }[];
  locked: boolean;
}) {
  const router = useRouter();
  // Fixed positioning keeps the menu out of the table's overflow clipping;
  // it flips upwards when the button sits near the viewport bottom.
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [clientDialog, setClientDialog] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState(false);
  const [clientId, setClientId] = useState(currentClientId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  function toggleMenu(e: React.MouseEvent<HTMLButtonElement>) {
    if (menuPos) {
      setMenuPos(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const flipUp = rect.bottom + MENU_HEIGHT + 8 > window.innerHeight;
    setMenuPos({
      top: flipUp ? rect.top - MENU_HEIGHT - 4 : rect.bottom + 4,
      left: Math.max(8, rect.right - MENU_WIDTH),
    });
  }

  useEffect(() => {
    if (!menuPos) return;
    const closeOnOutside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenuPos(null);
    };
    const close = () => setMenuPos(null);
    document.addEventListener("mousedown", closeOnOutside);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [menuPos]);

  async function saveClient() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/timesheets/${timesheetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId }),
    });
    if (res.ok) {
      setClientDialog(false);
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not change client.");
    }
    setBusy(false);
  }

  async function deleteTimesheet() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/timesheets/${timesheetId}`, { method: "DELETE" });
    if (res.ok) {
      setDeleteDialog(false);
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not delete timesheet.");
    }
    setBusy(false);
  }

  const itemCls = "block w-full px-4 py-2 text-left text-sm text-ink-300 transition hover:bg-surface-700 hover:text-ink-100";

  return (
    <div ref={ref}>
      <button
        onClick={toggleMenu}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 transition hover:bg-surface-700 hover:text-ink-100"
        aria-label="Timesheet actions"
      >
        ⋮
      </button>
      {menuPos && (
        <div
          style={{ position: "fixed", top: menuPos.top, left: menuPos.left, width: MENU_WIDTH }}
          className="z-40 overflow-hidden rounded-xl border border-surface-600 bg-surface-800 py-1 shadow-xl"
        >
          <Link href={`/timesheets/${timesheetId}`} className={itemCls}>Open / edit</Link>
          <button className={itemCls} onClick={() => { setMenuPos(null); setClientDialog(true); }}>
            Edit client
          </button>
          <button
            className={itemCls}
            onClick={async () => {
              setMenuPos(null);
              setBusy(true);
              const res = await fetch(`/api/timesheets/${timesheetId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ locked: !locked }),
              });
              setBusy(false);
              if (res.ok) router.refresh();
              else setError("Could not change the lock.");
            }}
          >
            {locked ? "Unlock" : "Lock"}
          </button>
          <button
            className={`${itemCls} text-danger-400 hover:text-danger-400`}
            onClick={() => { setMenuPos(null); setDeleteDialog(true); }}
          >
            Delete
          </button>
        </div>
      )}
      {deleteDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !busy && setDeleteDialog(false)}>
          <div className="fade-up w-full max-w-sm rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold">Delete timesheet?</h2>
            <p className="mt-2 text-sm text-ink-300">
              This permanently removes the timesheet and all its day entries. It cannot be undone.
            </p>
            {error && <p className="mt-3 text-sm text-danger-400">{error}</p>}
            <div className="mt-6 flex justify-end gap-3">
              <button className={buttonSecondaryClass} disabled={busy} onClick={() => setDeleteDialog(false)}>Cancel</button>
              <button className={buttonDangerClass} disabled={busy} onClick={deleteTimesheet}>
                {busy ? "Deleting…" : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
      {clientDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !busy && setClientDialog(false)}>
          <div className="fade-up w-full max-w-sm rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold">Edit client</h2>
            <p className="mt-1 text-sm text-ink-500">
              Retags this timesheet only — other timesheets by the same developer are unchanged.
            </p>
            <div className="mt-4">
              <label className={labelClass}>Client</label>
              <select className={selectClass} value={clientId} onChange={(e) => setClientId(e.target.value)}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            {error && <p className="mt-3 text-sm text-danger-400">{error}</p>}
            <div className="mt-6 flex justify-end gap-3">
              <button className={buttonSecondaryClass} disabled={busy} onClick={() => setClientDialog(false)}>Cancel</button>
              <button className={buttonClass} disabled={busy} onClick={saveClient}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

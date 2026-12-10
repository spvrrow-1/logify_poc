// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, buttonDangerClass, buttonSecondaryClass, inputClass } from "../forms";

export interface ProjectRow {
  id: string;
  name: string;
  baNumber: string | null;
  active: boolean;
  entryCount: number;
}

export default function ProjectManager({ options }: { options: ProjectRow[] }) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const [newBa, setNewBa] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; baNumber: string } | null>(null);
  const [deleting, setDeleting] = useState<ProjectRow | null>(null);
  const [busy, setBusy] = useState(false);

  async function add() {
    if (!newName.trim()) return;
    setError(null);
    const res = await fetch("/api/project-options", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), baNumber: newBa.trim() || null }),
    });
    if (res.ok) {
      setNewName("");
      setNewBa("");
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not add project.");
    }
  }

  async function patch(id: string, body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/project-options/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (res.ok) {
      router.refresh();
      return true;
    }
    const data = await res.json().catch(() => ({}));
    setError(data.error ?? "Could not update project.");
    return false;
  }

  async function saveEdit() {
    if (!editing || !editing.name.trim()) return;
    const ok = await patch(editing.id, { name: editing.name.trim(), baNumber: editing.baNumber.trim() || null });
    if (ok) setEditing(null);
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/project-options/${deleting.id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) {
      setDeleting(null);
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not delete project.");
    }
  }

  return (
    <div className="mt-6 max-w-3xl space-y-3">
      <div className="flex flex-wrap gap-2">
        <input
          className={`${inputClass} min-w-64 flex-1`}
          placeholder="New project name…"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <input
          className={`${inputClass} w-44`}
          placeholder="BA number (optional)"
          value={newBa}
          onChange={(e) => setNewBa(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <button className={buttonClass} onClick={add} disabled={!newName.trim()}>Add</button>
      </div>
      {error && <p className="text-sm text-danger-400">{error}</p>}

      {options.length === 0 && (
        <p className="rounded-2xl border border-surface-700 bg-surface-900 px-5 py-6 text-center text-sm text-ink-500">
          No projects yet.
        </p>
      )}

      {options.map((o) =>
        editing?.id === o.id ? (
          <div key={o.id} className="rounded-2xl border border-accent-500/40 bg-surface-900 px-5 py-4">
            <div className="flex flex-wrap gap-2">
              <input
                className={`${inputClass} min-w-56 flex-1`}
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && saveEdit()}
              />
              <input
                className={`${inputClass} w-44`}
                placeholder="BA number (optional)"
                value={editing.baNumber}
                onChange={(e) => setEditing({ ...editing, baNumber: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && saveEdit()}
              />
            </div>
            <div className="mt-3 flex justify-end gap-3">
              <button className={buttonSecondaryClass} disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
              <button className={buttonClass} disabled={busy || !editing.name.trim()} onClick={saveEdit}>
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <div
            key={o.id}
            className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-700 bg-surface-900 px-5 py-3 ${o.active ? "" : "opacity-60"}`}
          >
            <span className="font-medium">
              {o.name}
              {o.baNumber ? (
                <span className="ml-2 rounded-full bg-surface-700 px-2 py-0.5 font-mono text-[11px] font-normal text-ink-300">
                  {o.baNumber}
                </span>
              ) : (
                <span className="ml-2 text-[11px] font-normal text-ink-500">no BA number</span>
              )}
              {!o.active && (
                <span className="ml-2 rounded-full bg-surface-700 px-2 py-0.5 text-[11px] font-normal text-ink-500">inactive</span>
              )}
            </span>
            <div className="flex items-center gap-4 text-sm">
              <button
                className="text-ink-300 transition hover:text-ink-100"
                onClick={() => setEditing({ id: o.id, name: o.name, baNumber: o.baNumber ?? "" })}
              >
                Edit
              </button>
              <button
                className={o.active ? "text-warn-400 hover:text-warn-400/80" : "text-success-400 hover:text-success-400/80"}
                onClick={() => patch(o.id, { active: !o.active })}
              >
                {o.active ? "Deactivate" : "Reactivate"}
              </button>
              <button className="text-danger-400 transition hover:text-danger-400/80" onClick={() => setDeleting(o)}>
                Delete
              </button>
            </div>
          </div>
        )
      )}

      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !busy && setDeleting(null)}>
          <div className="fade-up w-full max-w-sm rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold">Delete project?</h2>
            <p className="mt-2 text-sm text-ink-300">
              <strong>{deleting.name}</strong> disappears from this list and from the project autocomplete.
              {deleting.entryCount > 0
                ? ` It stays readable on the ${deleting.entryCount} day ${deleting.entryCount === 1 ? "entry" : "entries"} that already use it.`
                : " No timesheet uses it yet."}
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button className={buttonSecondaryClass} disabled={busy} onClick={() => setDeleting(null)}>Cancel</button>
              <button className={buttonDangerClass} disabled={busy} onClick={confirmDelete}>
                {busy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, inputClass } from "../forms";

interface ClientRow {
  id: string;
  name: string;
  active: boolean;
  timesheets: number;
}

export default function ClientManager({ clients }: { clients: ClientRow[] }) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function call(url: string, method: string, body: unknown) {
    setError(null);
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Request failed.");
      return false;
    }
    router.refresh();
    return true;
  }

  async function addClient() {
    if (!newName.trim()) return;
    if (await call("/api/admin/clients", "POST", { name: newName.trim() })) setNewName("");
  }

  async function rename() {
    if (!editing) return;
    if (await call(`/api/admin/clients/${editing.id}`, "PATCH", { name: editing.name.trim() })) setEditing(null);
  }

  return (
    <div className="mt-6 max-w-2xl space-y-3">
      <div className="flex gap-2">
        <input
          className={inputClass}
          placeholder="New client name…"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addClient()}
        />
        <button className={buttonClass} onClick={addClient} disabled={!newName.trim()}>Add</button>
      </div>
      {error && <p className="text-sm text-danger-400">{error}</p>}
      {clients.map((c) => (
        <div key={c.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-700 bg-surface-900 px-5 py-3.5 ${c.active ? "" : "opacity-60"}`}>
          {editing?.id === c.id ? (
            <input
              className={`${inputClass} max-w-60`}
              value={editing.name}
              autoFocus
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") rename();
                if (e.key === "Escape") setEditing(null);
              }}
            />
          ) : (
            <div>
              <span className="font-semibold">{c.name}</span>
              {!c.active && <span className="ml-2 rounded-full bg-surface-700 px-2 py-0.5 text-[11px] text-ink-500">inactive</span>}
              <div className="text-xs text-ink-500">{c.timesheets} timesheet{c.timesheets === 1 ? "" : "s"}</div>
            </div>
          )}
          <div className="flex gap-3 text-sm">
            {editing?.id === c.id ? (
              <>
                <button className="font-medium text-accent-400 hover:text-accent-500" onClick={rename}>Save</button>
                <button className="text-ink-500 hover:text-ink-300" onClick={() => setEditing(null)}>Cancel</button>
              </>
            ) : (
              <>
                <button className="font-medium text-accent-400 hover:text-accent-500" onClick={() => setEditing({ id: c.id, name: c.name })}>Rename</button>
                <button
                  className={c.active ? "text-danger-400 hover:text-danger-400/80" : "text-success-400 hover:text-success-400/80"}
                  onClick={() => call(`/api/admin/clients/${c.id}`, "PATCH", { active: !c.active })}
                >
                  {c.active ? "Deactivate" : "Reactivate"}
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

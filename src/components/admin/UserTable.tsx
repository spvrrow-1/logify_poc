// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { inputClass, selectClass } from "../forms";
import UserRowMenu, { type UserRowAction } from "./UserRowMenu";

export interface AdminUserRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: string;
  hasSignature: boolean;
  joined: string;
  isNew: boolean;
}

const STATUS_STYLES: Record<string, string> = {
  approved: "bg-success-400/15 text-success-400",
  pending: "bg-warn-400/15 text-warn-400",
  rejected: "bg-danger-400/15 text-danger-400",
};

// One entry per state, so the item always says what it does rather than
// toggling something the admin has to work out first.
const STATUS_ACTIONS: Record<string, { label: string; next: string; danger?: boolean }[]> = {
  pending: [
    { label: "Approve", next: "approved" },
    { label: "Reject", next: "rejected", danger: true },
  ],
  approved: [{ label: "Deactivate", next: "rejected", danger: true }],
  rejected: [{ label: "Reactivate", next: "approved" }],
};

// Everything a row can do lives in the ⋮ menu — one affordance per row rather
// than a shifting set of inline links. The first item is always the way to the
// detail page: the legal name lives there, and clicking the person's name was
// the only route to it.
function actionsFor(u: AdminUserRow, isSelf: boolean): UserRowAction[] {
  const actions: UserRowAction[] = [
    { label: "Edit name", href: `/admin/users/${u.id}` },
  ];
  // Your own row keeps the link but gets no status actions — you cannot lock
  // yourself out. There are no role actions at all: the role comes from the
  // Entra ID group.
  if (isSelf) return actions;

  actions.push(...(STATUS_ACTIONS[u.status] ?? []).map((a) => ({
    label: a.label,
    body: { status: a.next } as Record<string, unknown>,
    danger: a.danger,
  })));
  return actions;
}

export default function UserTable({
  users,
  currentUserId,
}: {
  users: AdminUserRow[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (role !== "all" && u.role !== role) return false;
      if (status !== "all" && u.status !== status) return false;
      if (!q) return true;
      return `${u.firstName} ${u.lastName} ${u.email}`.toLowerCase().includes(q);
    });
  }, [users, query, role, status]);

  async function patchUser(id: string, body: Record<string, unknown>) {
    setBusyId(id);
    setError(null);
    const res = await fetch(`/api/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not update this account.");
    }
    setBusyId(null);
  }


  return (
    <>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <input
          className={`${inputClass} max-w-64`}
          placeholder="Search name or email…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="w-40">
          <select className={selectClass} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="all">All roles</option>
            <option value="admin">Admins</option>
            <option value="developer">Developers</option>
          </select>
        </div>
        <div className="w-44">
          <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <span className="text-sm text-ink-500">
          {visible.length} of {users.length}
        </span>
      </div>

      {error && <p className="mt-3 text-sm text-danger-400">{error}</p>}

      <div className="mt-4 overflow-x-auto rounded-2xl border border-surface-700 bg-surface-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-700 text-left text-xs uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Signature</th>
              <th className="px-4 py-3 font-medium">Joined</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-sm text-ink-500">
                  Nobody matches these filters.
                </td>
              </tr>
            )}
            {visible.map((u) => (
              <tr key={u.id} className="border-b border-surface-800 transition-colors last:border-b-0 hover:bg-surface-850">
                <td className="px-4 py-2.5">
                  <Link href={`/admin/users/${u.id}`} className="font-medium transition hover:text-accent-400">
                    {u.firstName} {u.lastName}
                  </Link>
                  {u.role === "admin" && (
                    <span className="ml-2 rounded-full bg-accent-600/20 px-2 py-0.5 text-[11px] font-semibold text-accent-400">
                      Admin
                    </span>
                  )}
                  {u.isNew && (
                    <span className="ml-2 rounded-full bg-accent-400/15 px-2 py-0.5 text-[11px] font-semibold text-accent-400">New</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-ink-300">{u.email}</td>
                <td className="px-4 py-2.5">
                  {u.hasSignature ? <span className="text-success-400">✓</span> : <span className="text-ink-500">missing</span>}
                </td>
                <td className="px-4 py-2.5 text-ink-300 tabular-nums">{u.joined}</td>
                <td className="px-4 py-2.5">
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLES[u.status] ?? ""}`}>
                    {u.status}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right">
                  <div className="flex justify-end">
                    <UserRowMenu
                      actions={actionsFor(u, u.id === currentUserId)}
                      busy={busyId === u.id}
                      onAction={(body) => patchUser(u.id, body)}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

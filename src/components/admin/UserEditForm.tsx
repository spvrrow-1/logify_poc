// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { buttonClass, inputClass, labelClass, selectClass } from "../forms";

interface Props {
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
    status: string;
    nameConfirmed: boolean;
    joined: string;
    hasSignature: boolean;
  };
}

export default function UserEditForm({ user }: Props) {
  const router = useRouter();
  const [firstName, setFirstName] = useState(user.firstName);
  const [lastName, setLastName] = useState(user.lastName);
  const [status, setStatus] = useState(user.status);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firstName, lastName, status }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setMessage({ text: "Saved.", error: false });
      router.refresh();
    } else {
      // Snap the control back so the form never shows a value the server
      // refused (e.g. deactivating the last admin).
      setStatus(user.status);
      setMessage({ text: data.error ?? "Save failed.", error: true });
    }
    setBusy(false);
  }

  return (
    <div className="fade-up max-w-2xl">
      <Link href="/admin/users" className="text-sm text-ink-500 transition hover:text-ink-300">← People</Link>
      <h1 className="mt-1 text-2xl font-bold tracking-tight">
        {user.firstName} {user.lastName}
        {user.role === "admin" && (
          <span className="ml-3 rounded-full bg-accent-600/20 px-2.5 py-1 align-middle text-xs font-semibold text-accent-400">
            Admin
          </span>
        )}
      </h1>
      <p className="mt-1 text-sm text-ink-500">{user.email}</p>

      <div className="mt-6 space-y-6">
        <div className="rounded-2xl border border-surface-700 bg-surface-900 p-6">
          <h2 className="font-semibold">Legal name</h2>
          <p className="mt-1 text-sm text-ink-500">Printed on every timesheet PDF and used in the signature block.</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>First name</label>
              <input className={inputClass} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </div>
            <div>
              <label className={labelClass}>Last name</label>
              <input className={inputClass} value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-surface-700 bg-surface-900 p-6">
          <h2 className="font-semibold">Access</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {/* Read-only on purpose: the next sign-in overwrites whatever is
                stored here with the Entra ID group membership, so an editable
                control here would only produce a change that reverts. */}
            <div>
              <label className={labelClass}>Role</label>
              <div className={`${selectClass} flex items-center opacity-60`}>
                {user.role === "admin" ? "Admin" : "Developer"}
              </div>
            </div>
            <div>
              <label className={labelClass}>Status</label>
              <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="pending">Pending approval</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected / deactivated</option>
              </select>
            </div>
          </div>
          <p className="mt-3 text-sm text-ink-500">
            Anything other than approved lets the person sign in with Microsoft but shows them
            nothing except a notice. The last approved admin cannot be deactivated.
          </p>
          <p className="mt-3 rounded-lg border border-accent-500/30 bg-accent-600/10 px-3 py-2 text-sm text-accent-400">
            The role is managed in the Entra ID admin security group. Add or remove the person there;
            it takes effect the next time they sign in. Members of that group are approved automatically.
          </p>
          <dl className="mt-4 space-y-2 border-t border-surface-800 pt-4 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-500">First signed in</dt>
              <dd className="text-ink-300">{user.joined}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-500">Name confirmed</dt>
              <dd className="text-ink-300">{user.nameConfirmed ? "yes" : "not yet"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-500">Signature</dt>
              <dd className="text-ink-300">
                {user.hasSignature ? "uploaded ✓" : "not uploaded yet — they upload it in their own profile"}
              </dd>
            </div>
          </dl>
        </div>

        <div className="flex items-center gap-4">
          <button className={buttonClass} disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save changes"}
          </button>
          {message && (
            <span className={`text-sm ${message.error ? "text-danger-400" : "text-success-400"}`}>{message.text}</span>
          )}
        </div>
      </div>
    </div>
  );
}

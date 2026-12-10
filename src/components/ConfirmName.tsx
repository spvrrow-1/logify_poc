// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, inputClass, labelClass } from "./forms";

export default function ConfirmName({ firstName, lastName }: { firstName: string; lastName: string }) {
  const router = useRouter();
  const [first, setFirst] = useState(firstName);
  const [last, setLast] = useState(lastName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/profile/name", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firstName: first, lastName: last }),
    });
    if (res.ok) {
      router.push("/");
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save your name.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm leading-relaxed text-ink-300">
        We guessed your name from your Microsoft account. It is printed on every timesheet PDF and
        used in the signature block, so check the spelling — only an admin can change it afterwards.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelClass} htmlFor="firstName">First name</label>
          <input
            id="firstName"
            className={inputClass}
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            required
            autoComplete="given-name"
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="lastName">Last name</label>
          <input
            id="lastName"
            className={inputClass}
            value={last}
            onChange={(e) => setLast(e.target.value)}
            required
            autoComplete="family-name"
          />
        </div>
      </div>
      {error && <p className="text-sm text-danger-400">{error}</p>}
      <button type="submit" disabled={busy} className={`${buttonClass} w-full`}>
        {busy ? "Saving…" : "Confirm and continue"}
      </button>
    </form>
  );
}

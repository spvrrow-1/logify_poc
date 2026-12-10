// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// One button per month group. It only offers "Unlock" when every timesheet in
// the group is locked; a partially locked month still reads "Lock all", so the
// action always moves the whole month to the same state.
export default function MonthLockButton({ ids, allLocked }: { ids: string[]; allLocked: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/timesheets/lock", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, locked: !allLocked }),
    });
    setBusy(false);
    if (res.ok) router.refresh();
    else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not change the locks.");
    }
  }

  return (
    <span className="flex items-center gap-3">
      {error && <span className="text-xs font-normal text-danger-400">{error}</span>}
      <button
        onClick={toggle}
        disabled={busy}
        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
          allLocked
            ? "bg-surface-700 text-ink-100 hover:bg-surface-600"
            : "bg-warn-400/15 text-warn-400 hover:bg-warn-400/25"
        }`}
      >
        {busy ? "Saving…" : allLocked ? "Unlock all timesheets" : "Lock all timesheets"}
      </button>
    </span>
  );
}

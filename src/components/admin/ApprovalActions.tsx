// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, buttonDangerClass } from "../forms";

export default function ApprovalActions({ userId }: { userId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(status: "approved" | "rejected") {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/users/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      router.refresh();
    } else {
      // Silently refreshing on failure used to make a rejected decision look
      // like it had been applied.
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save that decision.");
    }
    setBusy(false);
  }

  return (
    <div className="flex items-center gap-3">
      {error && <span className="text-sm text-danger-400">{error}</span>}
      <div className="flex gap-2">
        <button className={buttonClass} disabled={busy} onClick={() => decide("approved")}>Approve</button>
        <button className={buttonDangerClass} disabled={busy} onClick={() => decide("rejected")}>Reject</button>
      </div>
    </div>
  );
}

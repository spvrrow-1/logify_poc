// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonSecondaryClass } from "./forms";
export default function LogoutButton({ compact = false, sidebar = false, label = "Sign out" }: { compact?: boolean; sidebar?: boolean; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function logout() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not sign out. Try again.");
      router.push("/login"); router.refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not sign out."); setBusy(false); }
  }
  return <div>
    <button type="button" onClick={logout} disabled={busy}
      className={sidebar ? "flex min-h-12 w-full items-center rounded-lg px-4 py-3 text-sm font-medium text-ink-300 hover:bg-surface-800 disabled:opacity-50" : compact ? "text-sm text-ink-500 transition hover:text-ink-100" : buttonSecondaryClass + " w-full"}>
      {busy ? "Signing out…" : label}
    </button>
    {error && <p role="alert" className="px-4 py-2 text-sm text-danger-400">{error}</p>}
  </div>;
}

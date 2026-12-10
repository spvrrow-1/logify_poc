// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { buttonSecondaryClass } from "@/components/forms";

const SSO_ERRORS: Record<string, string> = {
  "sso-not-configured":
    "Microsoft sign-in isn't configured on this server yet, so nobody can sign in until it is. " +
    "To try the app locally with sample data, run `npm run demo`.",
};

export interface DemoAccount {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
  status: string;
}

export default function LoginOptions({ demoAccounts }: { demoAccounts: DemoAccount[] | null }) {
  const router = useRouter();
  const [ssoError, setSsoError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [demoError, setDemoError] = useState("");

  // Read via window.location instead of useSearchParams to avoid needing a
  // Suspense boundary around the page.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    if (code) setSsoError(SSO_ERRORS[code] ?? "Microsoft sign-in failed. Try again.");
  }, []);

  async function demoSignIn(userId: string) {
    setBusy(userId);
    setDemoError("");
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Demo sign-in failed.");
      router.push("/");
      router.refresh();
    } catch (reason) {
      setDemoError(reason instanceof Error ? reason.message : "Demo sign-in failed.");
      setBusy(null);
    }
  }

  if (demoAccounts) {
    return (
      <div>
        <div role="note" className="mb-5 rounded-lg border border-warn-400/40 bg-warn-400/10 px-4 py-3 text-sm text-warn-400">
          <strong>Demo mode.</strong> Local only, fictional sample data, no password. Microsoft
          sign-in is disabled while demo mode is on.
        </div>
        {demoAccounts.length === 0 ? (
          <p className="text-sm text-ink-300">
            No demo accounts found. Run <code>npm run demo</code> to create the database and sample data.
          </p>
        ) : (
          <ul className="space-y-2">
            {demoAccounts.map((a) => (
              <li key={a.id}>
                <button type="button" disabled={busy !== null} onClick={() => demoSignIn(a.id)}
                  className={`${buttonSecondaryClass} w-full justify-between`}>
                  <span>{a.firstName} {a.lastName}</span>
                  <span className="text-xs text-ink-500">
                    {busy === a.id ? "Signing in…" : a.status === "approved" ? a.role : a.status}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {demoError && <p role="alert" className="mt-4 text-sm text-danger-400">{demoError}</p>}
      </div>
    );
  }

  return (
    <div>
      {ssoError && <p className="mb-4 text-sm text-danger-400">{ssoError}</p>}
      <a href="/api/auth/microsoft" className={`${buttonSecondaryClass} w-full`}>
        <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden="true">
          <rect x="1" y="1" width="9" height="9" fill="#f25022" />
          <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
          <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
          <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
        </svg>
        Sign in with Microsoft
      </a>
      <p className="mt-6 text-center text-sm text-ink-500">
        Use your work account. Signing in for the first time creates your account and puts it in
        the queue for an admin to approve.
      </p>
    </div>
  );
}

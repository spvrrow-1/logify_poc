// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { COMPANY } from "@/lib/company";

// Server component only: it reads COMPANY, which comes from server-side env.
export default function AuthCard({ title, subtitle, children }: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="fade-up w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mb-2 text-3xl font-bold tracking-tight">
            <span className="text-accent-400">Log</span>ify
          </div>
          <div className="text-sm text-ink-500">{COMPANY.name} · Timesheets</div>
        </div>
        <div className="rounded-2xl border border-surface-700 bg-surface-900 p-8 shadow-2xl shadow-black/40">
          <h1 className="mb-1 text-xl font-semibold">{title}</h1>
          {subtitle && <p className="mb-6 text-sm text-ink-500">{subtitle}</p>}
          {!subtitle && <div className="mb-6" />}
          {children}
        </div>
      </div>
    </div>
  );
}

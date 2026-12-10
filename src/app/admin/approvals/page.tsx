// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import AppShell from "@/components/AppShell";
import ApprovalActions from "@/components/admin/ApprovalActions";

export default async function ApprovalsPage() {
  const user = await requireAdminPageUser();
  const pending = await prisma.user.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
  });

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold tracking-tight">Pending approvals</h1>
      <p className="mt-1 text-sm text-ink-500">
        Anyone in the Microsoft tenant can sign in and land here. Approve the ones who should be
        logging hours.
      </p>
      <div className="mt-6 space-y-3">
        {pending.length === 0 && (
          <div className="rounded-2xl border border-dashed border-surface-600 bg-surface-900/50 p-10 text-center text-sm text-ink-500">
            Nothing to approve right now.
          </div>
        )}
        {pending.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-surface-700 bg-surface-900 px-5 py-4">
            <div>
              <div className="font-semibold">
                {u.firstName} {u.lastName}
                {!u.nameConfirmed && (
                  <span className="ml-2 rounded-full bg-surface-700 px-2 py-0.5 text-[11px] font-medium text-ink-500">
                    name unconfirmed
                  </span>
                )}
              </div>
              <div className="text-sm text-ink-500">
                {u.email} · first signed in {u.createdAt.toLocaleDateString("de-DE")}
              </div>
            </div>
            <ApprovalActions userId={u.id} />
          </div>
        ))}
      </div>
    </AppShell>
  );
}

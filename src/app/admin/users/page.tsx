// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import AppShell from "@/components/AppShell";
import UserTable from "@/components/admin/UserTable";
import { NEW_USER_WINDOW_MS } from "@/lib/users";

export default async function AdminUsersPage() {
  const user = await requireAdminPageUser();
  const users = await prisma.user.findMany({
    orderBy: [{ role: "asc" }, { lastName: "asc" }],
  });

  // Pending first — those are the rows that need a decision. Sorting in JS
  // because `orderBy: { status: "asc" }` would sort alphabetically and put
  // approved on top.
  const rank: Record<string, number> = { pending: 0, approved: 1, rejected: 2 };
  users.sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3));

  const newSince = Date.now() - NEW_USER_WINDOW_MS;

  return (
    <AppShell user={user}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">People</h1>
          <p className="mt-1 text-sm text-ink-500">
            Accounts appear here the first time someone signs in with Microsoft.
          </p>
        </div>
        {/* Deliberately a quiet link rather than a tab: the log is something
            you go looking for, and this is the page you are on when the
            question "who changed that" comes up. */}
        <Link href="/admin/audit" className="text-sm text-ink-500 transition hover:text-ink-300">
          Audit log →
        </Link>
      </div>
      <UserTable
        currentUserId={user.id}
        users={users.map((u) => ({
          id: u.id,
          firstName: u.firstName,
          lastName: u.lastName,
          email: u.email,
          role: u.role,
          status: u.status,
          hasSignature: Boolean(u.signatureImagePath),
          joined: u.createdAt.toLocaleDateString("de-DE"),
          isNew: u.createdAt.getTime() >= newSince,
        }))}
      />
    </AppShell>
  );
}

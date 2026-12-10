// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import AppShell from "@/components/AppShell";
import ClientManager from "@/components/admin/ClientManager";

export default async function AdminClientsPage() {
  const user = await requireAdminPageUser();
  const clients = await prisma.client.findMany({
    include: { _count: { select: { timesheets: true } } },
    orderBy: { name: "asc" },
  });

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold tracking-tight">Clients</h1>
      <p className="mt-1 text-sm text-ink-500">Companies developers are billed out to.</p>
      <ClientManager
        clients={clients.map((c) => ({
          id: c.id,
          name: c.name,
          active: c.active,
          timesheets: c._count.timesheets,
        }))}
      />
    </AppShell>
  );
}

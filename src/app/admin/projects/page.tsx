// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import AppShell from "@/components/AppShell";
import ProjectManager from "@/components/admin/ProjectManager";

export default async function AdminProjectsPage() {
  const user = await requireAdminPageUser();
  const options = await prisma.projectOption.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    include: { _count: { select: { entries: true } } },
  });

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold tracking-tight">Project options</h1>
      <p className="mt-1 text-sm text-ink-500">
        Autocomplete suggestions in the project column. A BA number is optional and may be shared by several projects.
        Deactivated and deleted entries keep their label on historical timesheets.
      </p>
      <ProjectManager
        options={options.map((o) => ({
          id: o.id,
          name: o.name,
          baNumber: o.baNumber,
          active: o.active,
          entryCount: o._count.entries,
        }))}
      />
    </AppShell>
  );
}

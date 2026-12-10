// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdminPageUser } from "@/lib/pageAuth";
import AppShell from "@/components/AppShell";
import UserEditForm from "@/components/admin/UserEditForm";

export default async function AdminUserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminPageUser();
  const { id } = await params;

  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) notFound();

  return (
    <AppShell user={admin}>
      <UserEditForm
        user={{
          id: target.id,
          email: target.email,
          firstName: target.firstName,
          lastName: target.lastName,
          role: target.role,
          status: target.status,
          nameConfirmed: target.nameConfirmed,
          joined: target.createdAt.toLocaleDateString("de-DE"),
          hasSignature: Boolean(target.signatureImagePath),
        }}
      />
    </AppShell>
  );
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { requireApprovedPageUser } from "@/lib/pageAuth";
import AppShell from "@/components/AppShell";
import SignatureUpload from "@/components/SignatureUpload";

export default async function ProfilePage() {
  const user = await requireApprovedPageUser();

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold tracking-tight">Profile</h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-surface-700 bg-surface-900 p-6">
          <h2 className="font-semibold">Account</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-500">Name</dt>
              <dd className="font-medium">{user.firstName} {user.lastName}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-500">Email</dt>
              <dd className="font-medium">{user.email}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-500">Role</dt>
              <dd className="font-medium capitalize">{user.role}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-500">Sign-in</dt>
              <dd className="font-medium">Microsoft</dd>
            </div>
          </dl>
          <p className="mt-5 text-xs leading-relaxed text-ink-500">
            Your name is the legal name printed on every timesheet PDF. Only the admin can change it.
          </p>
        </div>
        <SignatureUpload hasSignature={Boolean(user.signatureImagePath)} userId={user.id} />
      </div>
    </AppShell>
  );
}

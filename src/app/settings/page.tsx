// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import AppShell from "@/components/AppShell";
import SignatureUpload from "@/components/SignatureUpload";
import TimeOffSettings from "@/components/timeoff/TimeOffSettings";
import { requireApprovedPageUser } from "@/lib/pageAuth";
import { getPersonalTimeOff } from "@/lib/timeoff";
import { berlinToday } from "@/lib/timeoff-rules";
export default async function SettingsPage() {
  const user = await requireApprovedPageUser();
  const data = await getPersonalTimeOff(user.id, Number(berlinToday().slice(0, 4)));
  return <AppShell user={user}>
    <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
    <p className="mb-7 mt-1 text-sm text-ink-300">Your account and preferences across Logify and Timeoff.</p>
    <TimeOffSettings initial={data.sync} />
    <div className="mt-7 grid gap-6 lg:grid-cols-2">
      <section className="rounded-2xl border border-surface-700 bg-surface-900 p-6">
        <h2 className="font-semibold">Account</h2>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-ink-300">Name</dt><dd>{user.firstName} {user.lastName}</dd></div>
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-ink-300">Email</dt><dd className="break-all">{user.email}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-ink-300">Role</dt><dd className="capitalize">{user.role}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-ink-300">Sign-in</dt><dd>Microsoft</dd></div>
        </dl>
        <p className="mt-5 text-sm text-ink-300">Your name is printed on timesheets. Contact an admin to change it.</p>
      </section>
      <SignatureUpload hasSignature={Boolean(user.signatureImagePath)} userId={user.id} />
    </div>
  </AppShell>;
}

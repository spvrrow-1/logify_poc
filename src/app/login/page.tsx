// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import AuthCard from "@/components/AuthCard";
import { prisma } from "@/lib/db";
import { DEMO_EMAIL_DOMAIN, isDemoMode } from "@/lib/demo";
import LoginOptions from "./LoginOptions";

// Rendered per request: whether demo mode is on is a runtime setting.
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const demoAccounts = isDemoMode()
    ? await prisma.user.findMany({
        where: { email: { endsWith: "@" + DEMO_EMAIL_DOMAIN } },
        orderBy: [{ role: "asc" }, { firstName: "asc" }],
        select: { id: true, firstName: true, lastName: true, role: true, status: true },
      })
    : null;

  return (
    <AuthCard title="Sign in" subtitle="Log your hours, submit your month.">
      <LoginOptions demoAccounts={demoAccounts} />
    </AuthCard>
  );
}

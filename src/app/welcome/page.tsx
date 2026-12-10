// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AuthCard from "@/components/AuthCard";
import ConfirmName from "@/components/ConfirmName";

// Deliberately not behind requireApprovedPageUser — that guard redirects here.
export default async function WelcomePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.status !== "approved") redirect("/pending");
  if (user.nameConfirmed) redirect("/");

  return (
    <AuthCard title="Welcome to Logify" subtitle="One thing before you start.">
      <ConfirmName firstName={user.firstName} lastName={user.lastName} />
    </AuthCard>
  );
}

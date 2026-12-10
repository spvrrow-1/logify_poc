// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AuthCard from "@/components/AuthCard";
import LogoutButton from "@/components/LogoutButton";

export default async function PendingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.status === "approved") redirect("/");

  return (
    <AuthCard title={user.status === "rejected" ? "No access" : "Waiting for approval"}>
      {user.status === "rejected" ? (
        <p className="text-sm leading-relaxed text-ink-300">
          Your account doesn&apos;t have access to Logify. If you think this is a mistake, contact
          an administrator.
        </p>
      ) : (
        <p className="text-sm leading-relaxed text-ink-300">
          Thanks for signing in, {user.firstName}. An administrator needs to approve your account
          before you can start logging hours. Check back later.
        </p>
      )}
      <div className="mt-6">
        <LogoutButton />
      </div>
    </AuthCard>
  );
}

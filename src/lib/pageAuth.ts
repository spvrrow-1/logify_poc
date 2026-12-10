// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { redirect } from "next/navigation";
import type { User } from "@prisma/client";
import { getCurrentUser } from "./auth";

export async function requireApprovedPageUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.status !== "approved") redirect("/pending");
  if (!user.nameConfirmed) redirect("/welcome");
  return user;
}

export async function requireAdminPageUser(): Promise<User> {
  const user = await requireApprovedPageUser();
  if (user.role !== "admin") redirect("/");
  return user;
}

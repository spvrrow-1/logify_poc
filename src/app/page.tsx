// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { redirect } from "next/navigation";
import { requireApprovedPageUser } from "@/lib/pageAuth";

export default async function Home() {
  const user = await requireApprovedPageUser();
  redirect(user.role === "admin" ? "/admin/timesheets" : "/timesheets");
}

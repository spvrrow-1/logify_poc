// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { redirect } from "next/navigation";

export default function AdminIndex() {
  redirect("/admin/timesheets");
}

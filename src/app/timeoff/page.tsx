// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import AppShell from "@/components/AppShell";
import TimeOffDashboard from "@/components/timeoff/TimeOffDashboard";
import { requireApprovedPageUser } from "@/lib/pageAuth";
import { getPersonalTimeOff } from "@/lib/timeoff";
import { berlinToday, yearValue } from "@/lib/timeoff-rules";
export default async function TimeOffPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireApprovedPageUser();
  const year = yearValue((await searchParams).year ?? berlinToday().slice(0, 4));
  return <AppShell user={user}><TimeOffDashboard key={year} initial={await getPersonalTimeOff(user.id, year)} /></AppShell>;
}

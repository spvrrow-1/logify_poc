// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import AppShell from "@/components/AppShell";
import TeamTimeOffOverview from "@/components/timeoff/TeamTimeOffOverview";
import { requireAdminPageUser } from "@/lib/pageAuth";
import { getTeamTimeOff } from "@/lib/timeoff";
import { berlinToday, yearValue } from "@/lib/timeoff-rules";
export default async function TeamTimeOffPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireAdminPageUser();
  const year = yearValue((await searchParams).year ?? berlinToday().slice(0, 4));
  return <AppShell user={user}><TeamTimeOffOverview key={year} initial={await getTeamTimeOff(year)} /></AppShell>;
}

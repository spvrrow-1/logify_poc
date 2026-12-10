// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import Link from "next/link";
import { notFound } from "next/navigation";
import AppShell from "@/components/AppShell";
import TimeOffDashboard from "@/components/timeoff/TimeOffDashboard";
import { requireAdminPageUser } from "@/lib/pageAuth";
import { prisma } from "@/lib/db";
import { getPersonalTimeOff } from "@/lib/timeoff";
import { berlinToday, yearValue } from "@/lib/timeoff-rules";
export default async function EmployeeTimeOffPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ year?: string }> }) {
  const user = await requireAdminPageUser(), { id } = await params;
  const year = yearValue((await searchParams).year ?? berlinToday().slice(0, 4));
  const employee = await prisma.user.findUnique({ where: { id }, select: { firstName: true, lastName: true } });
  if (!employee) notFound();
  return <AppShell user={user}><Link href={"/timeoff/team?year=" + year} className="mb-5 inline-block text-sm text-accent-400 hover:underline">← Team overview</Link><TimeOffDashboard key={id + year} initial={await getPersonalTimeOff(id, year)} employeeName={employee.firstName + " " + employee.lastName} employeeId={id} readOnly /></AppShell>;
}

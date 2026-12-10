// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { notFound } from "next/navigation";
import { requireApprovedPageUser } from "@/lib/pageAuth";
import { prisma } from "@/lib/db";
import { monthLabel, weekSlotKey } from "@/lib/dates";
import { getBavarianHolidays } from "@/lib/holidays";
import { canEditTimesheet, canViewTimesheet } from "@/lib/timesheets";
import { fullName } from "@/lib/names";
import AppShell from "@/components/AppShell";
import TimesheetEditor from "@/components/TimesheetEditor";

export default async function TimesheetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireApprovedPageUser();

  const ts = await prisma.timesheet.findUnique({
    where: { id },
    include: { user: true, client: true, entries: { orderBy: { date: "asc" }, include: { timeOffSync: true } } },
  });
  if (!ts || !canViewTimesheet(user, ts)) notFound();

  // Active projects for the autocomplete, plus whatever this timesheet already
  // references — an entry pointing at a deactivated or deleted project must
  // still render its name and count towards the breakdowns.
  const referencedIds = [...new Set(ts.entries.map((e) => e.projectOptionId).filter((id): id is string => Boolean(id)))];

  // The month before this one, for "copy projects from …". Whichever sheet of
  // that month was touched last wins when the owner has several clients.
  const prevMonth = ts.month === 1 ? { year: ts.year - 1, month: 12 } : { year: ts.year, month: ts.month - 1 };

  const [canEdit, holidays, projectOptions, clients, previous, lockedBy, history] = await Promise.all([
    canEditTimesheet(user, ts),
    getBavarianHolidays(ts.year),
    prisma.projectOption.findMany({
      where: { OR: [{ active: true, deletedAt: null }, { id: { in: referencedIds } }] },
      orderBy: { name: "asc" },
    }),
    user.role === "admin"
      ? prisma.client.findMany({ where: { active: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
    prisma.timesheet.findFirst({
      where: { userId: ts.userId, year: prevMonth.year, month: prevMonth.month },
      orderBy: { updatedAt: "desc" },
      include: { entries: { where: { projectOptionId: { not: null } }, select: { date: true, projectOptionId: true } } },
    }),
    ts.lockedByUserId
      ? prisma.user.findUnique({ where: { id: ts.lockedByUserId }, select: { firstName: true, lastName: true } })
      : Promise.resolve(null),
    // Changes made to this sheet by anyone other than its owner. The person
    // who signed it deserves to see that without having to ask.
    prisma.auditLog.findMany({
      where: { timesheetId: ts.id, NOT: { actorUserId: ts.userId } },
      orderBy: { at: "desc" },
      take: 20,
    }),
  ]);

  // Keyed by calendar row + weekday, not by day-of-month: work patterns repeat
  // weekly, so the 2nd Tuesday of July belongs on the 2nd Tuesday of August,
  // not on 2 August.
  const previousMonth = previous
    ? {
        label: monthLabel(prevMonth),
        projectBySlot: Object.fromEntries(
          previous.entries.map((e) => [weekSlotKey(e.date), e.projectOptionId as string])
        ),
      }
    : null;

  const monthPrefix = `${ts.year}-${String(ts.month).padStart(2, "0")}`;
  const monthHolidays = holidays.filter((h) => h.date.startsWith(monthPrefix));

  return (
    <AppShell user={user}>
      <TimesheetEditor
        timesheetId={ts.id}
        monthLabel={monthLabel(ts)}
        clientId={ts.clientId}
        clientName={ts.client.name}
        ownerName={fullName(ts.user)}
        isOwner={ts.userId === user.id}
        isAdmin={user.role === "admin"}
        canEdit={canEdit}
        showProjectColumn={ts.showProjectColumn}
        showCommentColumn={ts.showCommentColumn}
        showProjectBreakdown={ts.showProjectBreakdown}
        lockedAt={ts.lockedAt?.toISOString() ?? null}
        lockedByName={lockedBy ? fullName(lockedBy) : null}
        previousMonth={previousMonth}
        history={history.map((h) => ({
          at: h.at.toISOString(),
          actorName: h.actorName,
          summary: h.summary,
        }))}
        consentChecked={ts.consentChecked}
        consentCheckedAt={ts.consentCheckedAt?.toISOString() ?? null}
        hasSignature={Boolean(ts.user.signatureImagePath)}
        holidays={monthHolidays.map((h) => ({ date: h.date, localName: h.localName }))}
        projects={projectOptions.map((p) => ({
          id: p.id,
          name: p.name,
          baNumber: p.baNumber,
          // Deleted projects are never offered again, but their hours still
          // belong in the breakdown.
          active: p.active && p.deletedAt === null,
        }))}
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        entries={ts.entries.map((e) => ({
          date: e.date,
          hours: e.hours,
          category: e.category,
          projectOptionId: e.projectOptionId,
          comment: e.comment,
          timeOffManaged: ts.user.timeOffSyncEnabled && Boolean(e.timeOffSync),
        }))}
      />
    </AppShell>
  );
}

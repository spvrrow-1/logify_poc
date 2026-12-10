// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import type { User } from "@prisma/client";
import { prisma } from "./db";
import { fullName } from "./names";

export interface AuditInput {
  actor: User;
  // Machine-readable verb: entries.edit, timesheet.lock, user.role, project.delete…
  action: string;
  // One sentence, carrying the before and after values so the log reads
  // without joining anything.
  summary: string;
  // Whose record this concerns — a developer's own history filters on it.
  subjectUserId?: string | null;
  timesheetId?: string | null;
}

// Best effort by design: a failed log write must never turn a successful edit
// into an error the user sees. It is logged to the server console instead, so
// a broken audit table is noisy rather than silent.
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorUserId: input.actor.id,
        actorName: fullName(input.actor),
        action: input.action,
        summary: input.summary.slice(0, 1000),
        subjectUserId: input.subjectUserId ?? null,
        timesheetId: input.timesheetId ?? null,
      },
    });
  } catch (err) {
    console.error("audit: failed to record", input.action, err);
  }
}

// Only edits to *someone else's* record are worth logging: a person changing
// their own hours is the normal use of the app, and logging it would bury the
// entries that matter in noise.
export function isForeignEdit(actor: User, ownerUserId: string): boolean {
  return actor.id !== ownerUserId;
}

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { handleApiError, jsonError } from "@/lib/api";
import { normalizeBaNumber, normalizeProjectName } from "@/lib/projects";
import { recordAudit } from "@/lib/audit";

// Anyone approved may add a project — the timesheet's project cell offers it
// when the typed name isn't on the list yet. The BA number is optional there.
export async function POST(req: Request) {
  try {
    const user = await requireApprovedUser();
    const body = await req.json();
    const name = normalizeProjectName(body.name);
    if (!name) return jsonError("Project name is required.");
    if (name.length > 200) return jsonError("Project name is too long.");

    const baNumber = normalizeBaNumber(body.baNumber);
    if (baNumber && baNumber.length > 20) return jsonError("BA number is too long.");

    // findFirst, not upsert: `name` is unique only among non-deleted rows.
    const existing = await prisma.projectOption.findFirst({ where: { name, deletedAt: null } });
    const option = existing
      ? await prisma.projectOption.update({
          where: { id: existing.id },
          // Reactivate rather than duplicate, but never overwrite an existing
          // BA number with the blank one this form may carry.
          data: { active: true, baNumber: baNumber ?? existing.baNumber },
        })
      : await prisma.projectOption.create({ data: { name, baNumber, createdByUserId: user.id } });

    if (!existing) {
      await recordAudit({
        actor: user,
        action: "project.create",
        summary: `Added the project ${option.name}${option.baNumber ? ` (${option.baNumber})` : ""}`,
      });
    }

    return NextResponse.json({ id: option.id, name: option.name, baNumber: option.baNumber });
  } catch (err) {
    return handleApiError(err);
  }
}

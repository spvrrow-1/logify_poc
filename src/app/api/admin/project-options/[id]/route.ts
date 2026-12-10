// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { handleApiError, jsonError } from "@/lib/api";
import { normalizeBaNumber, normalizeProjectName } from "@/lib/projects";
import { recordAudit } from "@/lib/audit";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const body = await req.json();

    const option = await prisma.projectOption.findUnique({ where: { id } });
    if (!option || option.deletedAt) return jsonError("Project option not found.", 404);

    const data: { name?: string; baNumber?: string | null; active?: boolean } = {};

    if (body.name !== undefined) {
      const name = normalizeProjectName(body.name);
      if (!name) return jsonError("Project name is required.");
      if (name.length > 200) return jsonError("Project name is too long.");
      if (name.toLowerCase() !== option.name.toLowerCase()) {
        const clash = await prisma.projectOption.findFirst({
          where: { name, deletedAt: null, id: { not: id } },
        });
        if (clash) return jsonError("Another project already uses this name.", 409);
      }
      data.name = name;
    }

    // `null` clears the BA number; leaving the key out keeps it as it was.
    if (body.baNumber !== undefined) {
      const baNumber = normalizeBaNumber(body.baNumber);
      if (baNumber && baNumber.length > 20) return jsonError("BA number is too long.");
      data.baNumber = baNumber;
    }

    if (body.active !== undefined) {
      if (typeof body.active !== "boolean") return jsonError("Invalid active flag.");
      data.active = body.active;
    }

    if (Object.keys(data).length === 0) return jsonError("Nothing to update.");

    // Renaming needs no follow-up: day entries reference the row by id.
    await prisma.projectOption.update({ where: { id }, data });

    const changes: string[] = [];
    if (data.name !== undefined && data.name !== option.name) changes.push(`name "${option.name}" → "${data.name}"`);
    if (data.baNumber !== undefined && data.baNumber !== option.baNumber) {
      changes.push(`BA number ${option.baNumber ?? "none"} → ${data.baNumber ?? "none"}`);
    }
    if (data.active !== undefined && data.active !== option.active) {
      changes.push(data.active ? "reactivated" : "deactivated");
    }
    if (changes.length > 0) {
      await recordAudit({ actor: admin, action: "project.update", summary: `Project ${option.name}: ${changes.join(", ")}` });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

// Soft delete. The row stays so timesheets that used the project keep showing
// its name; it disappears from the admin list and the autocomplete.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;

    const option = await prisma.projectOption.findUnique({ where: { id } });
    if (!option || option.deletedAt) return jsonError("Project option not found.", 404);

    await prisma.projectOption.update({ where: { id }, data: { deletedAt: new Date(), active: false } });
    await recordAudit({ actor: admin, action: "project.delete", summary: `Deleted the project ${option.name}` });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

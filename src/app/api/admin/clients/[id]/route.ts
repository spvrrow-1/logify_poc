// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { handleApiError, jsonError } from "@/lib/api";
import { recordAudit } from "@/lib/audit";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const body = await req.json();

    const client = await prisma.client.findUnique({ where: { id } });
    if (!client) return jsonError("Client not found.", 404);

    const data: { name?: string; active?: boolean } = {};
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) return jsonError("Client name cannot be empty.");
      const dup = await prisma.client.findFirst({ where: { name, NOT: { id } } });
      if (dup) return jsonError("A client with this name already exists.", 409);
      data.name = name;
    }
    if (typeof body.active === "boolean") data.active = body.active;

    await prisma.client.update({ where: { id }, data });

    const changes: string[] = [];
    if (data.name !== undefined && data.name !== client.name) changes.push(`name "${client.name}" → "${data.name}"`);
    if (data.active !== undefined && data.active !== client.active) changes.push(data.active ? "reactivated" : "deactivated");
    if (changes.length > 0) {
      await recordAudit({ actor: admin, action: "client.update", summary: `Client ${client.name}: ${changes.join(", ")}` });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

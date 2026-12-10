// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { handleApiError, jsonError } from "@/lib/api";
import { recordAudit } from "@/lib/audit";

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin();
    const body = await req.json();
    const name = String(body.name ?? "").trim();
    if (!name) return jsonError("Client name is required.");

    const existing = await prisma.client.findUnique({ where: { name } });
    if (existing) return jsonError("A client with this name already exists.", 409);

    const client = await prisma.client.create({ data: { name } });
    await recordAudit({ actor: admin, action: "client.create", summary: `Added the client ${client.name}` });
    return NextResponse.json({ id: client.id }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

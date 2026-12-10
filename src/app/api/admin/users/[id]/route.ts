// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin, revokeUserSessions } from "@/lib/auth";
import { normalizeNamePart } from "@/lib/names";
import { handleApiError, jsonError } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { fullName } from "@/lib/names";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAdmin();
    const { id } = await params;
    const body = await req.json();

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) return jsonError("User not found.", 404);

    // The role mirrors an Entra ID security group and is rewritten on every
    // sign-in, so accepting it here would only produce a change that silently
    // reverts. Refusing it says why.
    if (body.role !== undefined) {
      return jsonError("The role is managed by the Entra ID admin group — change the group membership instead.", 409);
    }

    const data: { firstName?: string; lastName?: string; status?: string } = {};
    if (body.firstName !== undefined) {
      const v = normalizeNamePart(String(body.firstName));
      if (!v) return jsonError("First name cannot be empty.");
      data.firstName = v;
    }
    if (body.lastName !== undefined) {
      const v = normalizeNamePart(String(body.lastName));
      if (!v) return jsonError("Last name cannot be empty.");
      data.lastName = v;
    }
    if (body.status !== undefined) {
      if (!["pending", "approved", "rejected"].includes(body.status)) return jsonError("Invalid status.");
      data.status = body.status;
    }

    const changesStatus = data.status !== undefined && data.status !== target.status;

    // Deactivating the last approved admin would leave nobody able to work the
    // approval queue until an Entra group member signs in again.
    if (changesStatus && target.role === "admin" && target.status === "approved" && data.status !== "approved") {
      const otherAdmins = await prisma.user.count({
        where: { role: "admin", status: "approved", id: { not: id } },
      });
      if (otherAdmins === 0) {
        return jsonError("This is the last approved admin — an Entra group member has to sign in first.", 409);
      }
    }

    await prisma.user.update({ where: { id }, data });

    // A deactivated or re-queued account loses its open sessions right away.
    if (changesStatus && data.status !== "approved") await revokeUserSessions(id);

    if (changesStatus) {
      await recordAudit({
        actor,
        action: "user.status",
        summary: `Changed ${fullName(target)}'s status: ${target.status} → ${data.status}`,
        subjectUserId: target.id,
      });
    }
    if (data.firstName !== undefined || data.lastName !== undefined) {
      const before = fullName(target);
      const after = `${data.firstName ?? target.firstName} ${data.lastName ?? target.lastName}`;
      if (before !== after) {
        await recordAudit({
          actor,
          action: "user.name",
          summary: `Renamed ${before} to ${after}`,
          subjectUserId: target.id,
        });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

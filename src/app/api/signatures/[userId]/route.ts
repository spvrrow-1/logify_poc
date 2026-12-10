// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { contentTypeForSignature, readStoredFile } from "@/lib/storage";
import { handleApiError, jsonError } from "@/lib/api";

export async function GET(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  try {
    const { userId } = await params;
    const viewer = await requireApprovedUser();
    if (viewer.id !== userId && viewer.role !== "admin") return jsonError("Forbidden", 403);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user?.signatureImagePath) return jsonError("No signature uploaded.", 404);

    let data;
    try {
      data = await readStoredFile(user.signatureImagePath);
    } catch {
      // The blob is gone (e.g. deleted directly in Azure Storage, outside the
      // app) but the DB still points at it. Self-heal so "hasSignature"
      // reflects reality instead of the app repeatedly claiming a signature
      // exists that can never be fetched.
      await prisma.user.update({ where: { id: userId }, data: { signatureImagePath: null } });
      return jsonError("No signature uploaded.", 404);
    }
    const contentType = contentTypeForSignature(user.signatureImagePath);
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    };
    // Legacy signatures uploaded before SVG support was removed could still
    // contain script; force a download instead of an inline/top-level render
    // so the browser never executes it as a same-origin document.
    if (contentType === "image/svg+xml") {
      headers["Content-Disposition"] = "attachment; filename=\"signature.svg\"";
    }
    return new Response(new Uint8Array(data), { headers });
  } catch (err) {
    return handleApiError(err);
  }
}

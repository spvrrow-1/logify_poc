// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { deleteStoredFile, saveSignature } from "@/lib/storage";
import { handleApiError, jsonError } from "@/lib/api";

// SVG is intentionally not accepted: an uploaded SVG is served back with
// Content-Type: image/svg+xml, and browsers execute <script>/on* handlers
// inside an SVG opened as a top-level document, which would let a user's
// signature file run script in another viewer's (e.g. an admin's) session.
const ALLOWED: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
};

const MAX_SIZE = 2 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const user = await requireApprovedUser();
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return jsonError("No file uploaded.");

    const ext = ALLOWED[file.type];
    if (!ext) return jsonError("Only PNG or JPG images are allowed.", 415);
    if (file.size > MAX_SIZE) return jsonError("Signature image must be under 2 MB.", 413);

    const path = await saveSignature(user.id, ext, Buffer.from(await file.arrayBuffer()));
    await prisma.user.update({ where: { id: user.id }, data: { signatureImagePath: path } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  try {
    const user = await requireApprovedUser();
    if (user.signatureImagePath) {
      await deleteStoredFile(user.signatureImagePath);
      await prisma.user.update({ where: { id: user.id }, data: { signatureImagePath: null } });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

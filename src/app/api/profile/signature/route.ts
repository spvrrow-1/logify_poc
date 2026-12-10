// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireApprovedUser } from "@/lib/auth";
import { deleteStoredFile, saveSignature } from "@/lib/storage";
import { handleApiError, jsonError } from "@/lib/api";
import { sniffSignatureImage } from "@/lib/imageType";

// Only PNG and JPEG are accepted, recognised by the file's first bytes. The
// MIME type and file name come from the client and are ignored. SVG in
// particular is refused: an uploaded SVG served back as image/svg+xml can run
// <script> when opened as a top-level document, in another viewer's (e.g. an
// admin's) session.
const MAX_SIZE = 2 * 1024 * 1024;
// Room for the multipart boundaries and headers around the file itself.
const MAX_BODY = MAX_SIZE + 64 * 1024;

export async function POST(req: Request) {
  try {
    const user = await requireApprovedUser();
    // Refuse an oversized body before reading it into memory.
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) {
      return jsonError("Signature image must be under 2 MB.", 413);
    }
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return jsonError("No file uploaded.");
    if (file.size > MAX_SIZE) return jsonError("Signature image must be under 2 MB.", 413);

    const data = Buffer.from(await file.arrayBuffer());
    const type = sniffSignatureImage(data);
    if (!type) return jsonError("Only PNG or JPG images are allowed.", 415);

    const path = await saveSignature(user.id, type.ext, data);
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

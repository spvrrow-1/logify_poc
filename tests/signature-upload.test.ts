// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tinyJpeg, tinyPng } from "./helpers/images";

const h = vi.hoisted(() => ({ auth: vi.fn(), save: vi.fn(), remove: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireApprovedUser: h.auth,
  AuthError: class AuthError extends Error {
    constructor(public status: number) {
      super("Denied");
    }
  },
}));
vi.mock("@/lib/storage", () => ({ saveSignature: h.save, deleteStoredFile: h.remove }));
vi.mock("@/lib/db", () => ({ prisma: { user: { update: h.update } } }));

import { AuthError } from "@/lib/auth";
import { DELETE, POST } from "@/app/api/profile/signature/route";

const MB = 1024 * 1024;

function upload(data: Uint8Array | string, type: string, name = "signature.png") {
  const form = new FormData();
  form.append("file", new File([data as BlobPart], name, { type }));
  return new Request("http://localhost/api/profile/signature", { method: "POST", body: form });
}

beforeEach(() => {
  vi.resetAllMocks();
  h.auth.mockResolvedValue({ id: "u1", signatureImagePath: null });
  h.save.mockImplementation(async (id: string, ext: string) => `signatures/${id}.${ext}`);
});

describe("accepted uploads are typed by content", () => {
  const png = tinyPng();
  const jpg = tinyJpeg();
  const cases: [string, Buffer, string, string, "png" | "jpg"][] = [
    ["PNG as image/png", png, "image/png", "a.png", "png"],
    ["PNG as application/octet-stream", png, "application/octet-stream", "a.bin", "png"],
    ["PNG with no MIME type", png, "", "a", "png"],
    ["PNG labelled as JPEG", png, "image/jpeg", "a.jpg", "png"],
    ["PNG labelled as SVG", png, "image/svg+xml", "a.svg", "png"],
    ["JPEG as image/jpeg", jpg, "image/jpeg", "a.jpg", "jpg"],
    ["JPEG labelled as PNG", jpg, "image/png", "a.png", "jpg"],
    ["JPEG as text/plain", jpg, "text/plain", "a.txt", "jpg"],
    ["JPEG named .html", jpg, "text/html", "a.html", "jpg"],
  ];

  it.each(cases)("%s is stored as %s", async (_name, data, type, file, ext) => {
    const res = await POST(upload(data, type, file));
    expect(res.status).toBe(200);
    expect(h.save).toHaveBeenCalledWith("u1", ext, expect.any(Buffer));
    expect(Buffer.compare(h.save.mock.calls[0][2], data)).toBe(0);
    expect(h.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { signatureImagePath: `signatures/u1.${ext}` } });
  });
});

describe("refused uploads", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>';
  const cases: [string, Uint8Array | string, string][] = [
    ["SVG labelled as PNG", svg, "image/png"],
    ["SVG labelled as JPEG", svg, "image/jpeg"],
    ["SVG as SVG", svg, "image/svg+xml"],
    ["HTML labelled as PNG", "<html><script>alert(1)</script></html>", "image/png"],
    ["GIF labelled as PNG", "GIF89a\x01\x00\x01\x00", "image/png"],
    ["WebP labelled as JPEG", "RIFF\x00\x00\x00\x00WEBPVP8 ", "image/jpeg"],
    ["PDF labelled as JPEG", "%PDF-1.7", "image/jpeg"],
    ["empty file labelled as PNG", "", "image/png"],
    ["text labelled as PNG", "just text", "image/png"],
    ["truncated PNG", tinyPng().subarray(0, 20), "image/png"],
  ];

  it.each(cases)("%s -> 415, nothing stored", async (_name, data, type) => {
    const res = await POST(upload(data, type));
    expect(res.status).toBe(415);
    expect((await res.json()).error).toBe("Only PNG or JPG images are allowed.");
    expect(h.save).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
  });

  it("a file over 2 MB -> 413", async () => {
    const big = Buffer.concat([tinyPng(), Buffer.alloc(2 * MB)]);
    expect((await POST(upload(big, "image/png"))).status).toBe(413);
    expect(h.save).not.toHaveBeenCalled();
  });

  it("a body announced as too large is refused before it is read", async () => {
    const req = upload(tinyPng(), "image/png");
    const headers = new Headers(req.headers);
    headers.set("content-length", String(10 * MB));
    const formData = vi.fn();
    const fake = { headers, formData } as unknown as Request;
    expect((await POST(fake)).status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
  });

  it("exactly 2 MB is still accepted", async () => {
    const png = tinyPng();
    const data = Buffer.concat([png, Buffer.alloc(2 * MB - png.length)]);
    expect((await POST(upload(data, "image/png"))).status).toBe(200);
  });

  it("a form without a file -> 400", async () => {
    const form = new FormData();
    form.append("other", "x");
    const res = await POST(new Request("http://localhost/api/profile/signature", { method: "POST", body: form }));
    expect(res.status).toBe(400);
  });

  it("a file sent as a plain string field -> 400", async () => {
    const form = new FormData();
    form.append("file", "not a file");
    expect((await POST(new Request("http://localhost/x", { method: "POST", body: form }))).status).toBe(400);
  });

  it("a body that is not multipart -> 400 instead of 500", async () => {
    const res = await POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(res.status).toBe(400);
  });

  it.each([401, 403])("without an approved session (%i) nothing is read or stored", async (status) => {
    h.auth.mockRejectedValue(new AuthError(status));
    expect((await POST(upload(tinyPng(), "image/png"))).status).toBe(status);
    expect(h.save).not.toHaveBeenCalled();
  });
});

describe("DELETE", () => {
  it("removes the stored file and clears the path", async () => {
    h.auth.mockResolvedValue({ id: "u1", signatureImagePath: "signatures/u1.png" });
    expect((await DELETE()).status).toBe(200);
    expect(h.remove).toHaveBeenCalledWith("signatures/u1.png");
    expect(h.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { signatureImagePath: null } });
  });

  it("is a no-op without a signature", async () => {
    expect((await DELETE()).status).toBe(200);
    expect(h.remove).not.toHaveBeenCalled();
  });
});

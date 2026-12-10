// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Signature uploads are identified by their first bytes, not by the MIME type
// or file name the browser sends, both of which the client chooses freely.

export interface SignatureImageType {
  ext: "png" | "jpg";
  contentType: "image/png" | "image/jpeg";
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// Every PNG starts with the 8-byte signature followed by the IHDR chunk:
// 4 bytes length, then the ASCII type "IHDR" at offset 12.
const PNG_IHDR = [0x49, 0x48, 0x44, 0x52];
const PNG_MIN_LENGTH = 8 + 8 + 13 + 4; // signature, chunk header, IHDR data, CRC

// JPEG: start-of-image marker FF D8, followed by the next marker's FF.
const JPEG_SOI = [0xff, 0xd8, 0xff];
const JPEG_MIN_LENGTH = 4;

function startsWith(data: Uint8Array, bytes: number[], offset = 0): boolean {
  if (data.length < offset + bytes.length) return false;
  return bytes.every((b, i) => data[offset + i] === b);
}

export function sniffSignatureImage(data: Uint8Array): SignatureImageType | null {
  if (data.length >= PNG_MIN_LENGTH && startsWith(data, PNG_SIGNATURE) && startsWith(data, PNG_IHDR, 12)) {
    return { ext: "png", contentType: "image/png" };
  }
  if (data.length >= JPEG_MIN_LENGTH && startsWith(data, JPEG_SOI)) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  return null;
}

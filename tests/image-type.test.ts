// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sniffSignatureImage } from "@/lib/imageType";
import { chunk, tinyJpeg, tinyPng } from "./helpers/images";

const PNG = tinyPng();

describe("recognises real images", () => {
  it.each([
    [1, 1],
    [2, 2],
    [10, 3],
    [64, 32],
    [200, 80],
  ])("PNG %ix%i", (w, h) => {
    expect(sniffSignatureImage(tinyPng(w, h))).toEqual({ ext: "png", contentType: "image/png" });
  });

  it.each([0xe0, 0xe1, 0xe2, 0xe8, 0xed, 0xee, 0xdb, 0xc0, 0xc2, 0xc4, 0xfe])("JPEG with marker 0x%s after SOI", (marker) => {
    expect(sniffSignatureImage(tinyJpeg(marker))).toEqual({ ext: "jpg", contentType: "image/jpeg" });
  });

  it("works on a Uint8Array as well as a Buffer", () => {
    expect(sniffSignatureImage(new Uint8Array(PNG))?.ext).toBe("png");
  });

  it("ignores trailing bytes after the image", () => {
    expect(sniffSignatureImage(Buffer.concat([PNG, Buffer.from("trailing")]))?.ext).toBe("png");
  });
});

describe("refuses everything else", () => {
  const enc = (s: string) => Buffer.from(s, "utf8");
  const others: [string, Buffer][] = [
    ["empty file", Buffer.alloc(0)],
    ["SVG", enc('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ["SVG with XML prolog", enc('<?xml version="1.0"?><svg/>')],
    ["SVG with BOM", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), enc("<svg/>")])],
    ["HTML", enc("<!doctype html><html><script>alert(1)</script></html>")],
    ["HTML with leading spaces", enc("   <html>")],
    ["JavaScript", enc("alert(document.cookie)")],
    ["JSON", enc('{"a":1}')],
    ["plain text", enc("hello")],
    ["text that names PNG", enc("PNG image")],
    ["GIF87a", enc("GIF87a\x01\x00\x01\x00")],
    ["GIF89a", enc("GIF89a\x01\x00\x01\x00")],
    ["WebP", Buffer.concat([enc("RIFF"), Buffer.alloc(4), enc("WEBPVP8 ")])],
    ["BMP", Buffer.concat([enc("BM"), Buffer.alloc(30)])],
    ["TIFF little endian", Buffer.from([0x49, 0x49, 0x2a, 0x00, 0, 0, 0, 0])],
    ["TIFF big endian", Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 0])],
    ["ICO", Buffer.from([0, 0, 1, 0, 1, 0, 16, 16])],
    ["PDF", enc("%PDF-1.7\n%âãÏÓ")],
    ["ZIP", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])],
    ["GZIP", Buffer.from([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0])],
    ["ELF binary", Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0])],
    ["Windows executable", Buffer.concat([enc("MZ"), Buffer.alloc(60)])],
    ["HEIC", Buffer.concat([Buffer.from([0, 0, 0, 0x18]), enc("ftypheic")])],
    ["AVIF", Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), enc("ftypavif")])],
    ["JPEG 2000", Buffer.from([0, 0, 0, 0x0c, 0x6a, 0x50, 0x20, 0x20, 0x0d, 0x0a, 0x87, 0x0a])],
    ["JPEG SOI without a following marker", Buffer.from([0xff, 0xd8, 0x00, 0xe0, 0, 0])],
    ["only the JPEG SOI", Buffer.from([0xff, 0xd8])],
    ["three JPEG bytes", Buffer.from([0xff, 0xd8, 0xff])],
    ["JPEG end marker only", Buffer.from([0xff, 0xd9, 0xff, 0xd9])],
    ["PNG signature only", PNG.subarray(0, 8)],
    ["PNG signature with another first chunk", Buffer.concat([PNG.subarray(0, 8), chunk("tEXt", Buffer.alloc(13))])],
    ["PNG with a lower-case ihdr", Buffer.concat([PNG.subarray(0, 12), enc("ihdr"), PNG.subarray(16)])],
    ["PNG with a broken signature byte", Buffer.concat([Buffer.from([0x88]), PNG.subarray(1)])],
    ["PNG with CRLF converted to LF", Buffer.concat([PNG.subarray(0, 4), Buffer.from([0x0a, 0x1a, 0x0a]), PNG.subarray(8)])],
    ["SVG disguised behind a PNG-like text", enc("\u0089PNG\r\n\u001a\n<svg/>")],
    ["MNG", Buffer.concat([Buffer.from([0x8a, 0x4d, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(30)])],
    ["JNG", Buffer.concat([Buffer.from([0x8b, 0x4a, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(30)])],
  ];

  it.each(others)("%s", (_name, data) => {
    expect(sniffSignatureImage(data)).toBeNull();
  });

  it.each(Array.from({ length: 33 }, (_, i) => i))("a PNG cut to %i bytes", (n) => {
    expect(sniffSignatureImage(PNG.subarray(0, n))).toBeNull();
  });

  it.each([0, 1, 2, 3])("a JPEG cut to %i bytes", (n) => {
    expect(sniffSignatureImage(tinyJpeg().subarray(0, n))).toBeNull();
  });
});

describe("properties", () => {
  it("random bytes that do not start like PNG or JPEG are refused", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 512 }), (bytes) => {
        const pngLike = bytes[0] === 0x89 && bytes[1] === 0x50;
        const jpegLike = bytes[0] === 0xff && bytes[1] === 0xd8;
        fc.pre(!pngLike && !jpegLike);
        expect(sniffSignatureImage(bytes)).toBeNull();
      }),
      { numRuns: 1000 }
    );
  });

  it("whatever follows a PNG header, the result is PNG", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 256 }), (tail) => {
        expect(sniffSignatureImage(Buffer.concat([PNG.subarray(0, 33), tail]))?.ext).toBe("png");
      }),
      { numRuns: 300 }
    );
  });

  it("whatever follows a JPEG start, the result is JPEG", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 255 }), fc.uint8Array({ maxLength: 256 }), (marker, tail) => {
        expect(sniffSignatureImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, marker]), tail]))?.ext).toBe("jpg");
      }),
      { numRuns: 300 }
    );
  });

  it("any text without the binary headers is refused", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (text) => {
        expect(sniffSignatureImage(Buffer.from(text, "utf8"))).toBeNull();
      }),
      { numRuns: 500 }
    );
  });

  it("changing any byte of the PNG header makes it unrecognised", () => {
    const relevant = [0, 1, 2, 3, 4, 5, 6, 7, 12, 13, 14, 15];
    fc.assert(
      fc.property(fc.constantFrom(...relevant), fc.integer({ min: 0, max: 255 }), (index, value) => {
        fc.pre(PNG[index] !== value);
        const copy = Buffer.from(PNG);
        copy[index] = value;
        const result = sniffSignatureImage(copy);
        // Turning the first bytes into FF D8 FF would make it a JPEG header,
        // which a single changed byte cannot do.
        expect(result).toBeNull();
      }),
      { numRuns: 500 }
    );
  });
});

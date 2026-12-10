// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildCsp, createNonce } from "@/lib/csp";

function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp.split(";").map((part) => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name, values];
    })
  );
}

describe("createNonce", () => {
  it("is 16 random bytes in base64", () => {
    const nonce = createNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(Buffer.from(nonce, "base64")).toHaveLength(16);
  });

  it("does not repeat over 5000 calls", () => {
    const seen = new Set(Array.from({ length: 5000 }, () => createNonce()));
    expect(seen.size).toBe(5000);
  });
});

describe("buildCsp", () => {
  const nonce = "AAAAAAAAAAAAAAAAAAAAAA==";

  it.each([true, false])("script-src has the nonce and no 'unsafe-inline' (dev=%s)", (dev) => {
    const scriptSrc = directives(buildCsp(nonce, dev)).get("script-src")!;
    expect(scriptSrc).toContain(`'nonce-${nonce}'`);
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
  });

  it("allows eval only for the dev server", () => {
    expect(directives(buildCsp(nonce, true)).get("script-src")).toContain("'unsafe-eval'");
    expect(directives(buildCsp(nonce, false)).get("script-src")).not.toContain("'unsafe-eval'");
  });

  it.each([
    ["default-src", ["'self'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
    ["connect-src", ["'self'"]],
    ["img-src", ["'self'", "data:", "blob:"]],
    ["font-src", ["'self'", "data:"]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
  ])("%s is %j", (name, values) => {
    for (const dev of [true, false]) expect(directives(buildCsp(nonce, dev)).get(name)).toEqual(values);
  });

  it("follows NODE_ENV by default", () => {
    const expected = process.env.NODE_ENV === "development";
    expect(buildCsp(nonce).includes("'unsafe-eval'")).toBe(expected);
  });

  it.each(["", "abc def", "abc'; script-src *", "<script>", "a\nb", "nonce;", "é"])("refuses a nonce that could break out: %j", (bad) => {
    expect(() => buildCsp(bad)).toThrow();
  });

  it("puts any base64 nonce in verbatim (property)", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 1, maxLength: 64 }), fc.boolean(), (bytes, dev) => {
        const n = Buffer.from(bytes).toString("base64");
        const csp = buildCsp(n, dev);
        expect(csp).toContain(`'nonce-${n}'`);
        expect(csp.split(";")).toHaveLength(10);
      })
    );
  });

  it("works with fresh nonces (property)", () => {
    fc.assert(
      fc.property(fc.constant(null), () => {
        const n = createNonce();
        expect(buildCsp(n, false)).toContain(`'nonce-${n}'`);
      }),
      { numRuns: 200 }
    );
  });
});

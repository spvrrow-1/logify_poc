// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { READ_ENDPOINTS, WRITE_ENDPOINTS } from "./helpers/routes";

const API = join(__dirname, "..", "src", "app", "api");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

// "/api/timesheets/[id]/pdf" matches "/api/timesheets/s1/pdf".
function pattern(file: string): RegExp {
  const parts = relative(API, file).split(sep).slice(0, -1);
  const source = parts.map((p) => (p.startsWith("[") ? "[^/]+" : p.replace(/[.*+?^${}()|\\]/g, "\\$&"))).join("/");
  return new RegExp(`^/api/${source}$`);
}

const handlers = routeFiles(API).flatMap((file) => {
  const src = readFileSync(file, "utf8");
  return [...src.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => ({ file, method: m[1], re: pattern(file) }));
});

describe("endpoint inventory used by the security tests", () => {
  it("finds the route handlers", () => {
    expect(handlers.length).toBeGreaterThan(30);
  });

  it.each(handlers.filter((h) => h.method !== "GET").map((h) => [h.method, relative(API, h.file)]))(
    "%s %s is listed as a write endpoint",
    (method, file) => {
      const h = handlers.find((x) => x.method === method && relative(API, x.file) === file)!;
      expect(WRITE_ENDPOINTS.some(([m, path]) => m === method && h.re.test(path))).toBe(true);
    }
  );

  it.each(handlers.filter((h) => h.method === "GET").map((h) => [relative(API, h.file)]))("GET %s is listed as a read endpoint", (file) => {
    const h = handlers.find((x) => x.method === "GET" && relative(API, x.file) === file)!;
    expect(READ_ENDPOINTS.some((path) => h.re.test(path))).toBe(true);
  });

  it.each(WRITE_ENDPOINTS)("listed write endpoint %s %s exists", (method, path) => {
    expect(handlers.some((h) => h.method === method && h.re.test(path))).toBe(true);
  });
});

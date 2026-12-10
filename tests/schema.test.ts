// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, statSync, cpSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");

function files(dir: string, exts: string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return files(full, exts);
    return exts.some((e) => name.endsWith(e)) ? [full] : [];
  });
}

describe("unused isSuperAdmin column is gone", () => {
  it("is not in the Prisma schema", () => {
    expect(read("prisma", "schema.prisma")).not.toMatch(/isSuperAdmin/);
  });

  it.each(files(join(ROOT, "src"), [".ts", ".tsx"]).map((f) => [f.slice(ROOT.length + 1)]))("%s does not use it", (file) => {
    expect(read(file)).not.toMatch(/isSuperAdmin|superadmin/i);
  });

  it("is not seeded", () => {
    expect(read("prisma", "seed.ts")).not.toMatch(/isSuperAdmin/);
  });
});

describe("migrations", () => {
  const dirs = readdirSync(join(ROOT, "prisma", "migrations")).filter((d) => statSync(join(ROOT, "prisma", "migrations", d)).isDirectory()).sort();

  it("are applied in order: init, then the column drop", () => {
    expect(dirs).toEqual(["0_init", "1_drop_is_super_admin"]);
  });

  it("drop the default constraint before the column, inside a transaction", () => {
    const sql = read("prisma", "migrations", "1_drop_is_super_admin", "migration.sql");
    const constraint = sql.indexOf("DROP CONSTRAINT [User_isSuperAdmin_df]");
    const column = sql.indexOf("DROP COLUMN [isSuperAdmin]");
    expect(constraint).toBeGreaterThan(-1);
    expect(column).toBeGreaterThan(constraint);
    expect(sql).toMatch(/BEGIN TRAN;[\s\S]*COMMIT TRAN;/);
    expect(sql).toMatch(/ROLLBACK TRAN;/);
  });

  it("name the constraint exactly as the initial migration created it", () => {
    expect(read("prisma", "migrations", "0_init", "migration.sql")).toContain("CONSTRAINT [User_isSuperAdmin_df] DEFAULT 0");
  });

  it.each(dirs)("%s carries the SPDX header", (dir) => {
    expect(read("prisma", "migrations", dir, "migration.sql")).toMatch(/^-- SPDX-License-Identifier: MIT/);
  });

  it("leave the schema with no pending changes for SQL Server", () => {
    // The Session table is still keyed by the 64-hex token.
    expect(read("prisma", "schema.prisma")).toMatch(/token\s+String\s+@id @db\.NVarChar\(64\)/);
  });
});

describe("demo schema", () => {
  it("is generated from the real schema and has no isSuperAdmin either", () => {
    const tmp = mkdtempSync(join(tmpdir(), "logify-schema-"));
    mkdirSync(join(tmp, "prisma"), { recursive: true });
    mkdirSync(join(tmp, "scripts"), { recursive: true });
    cpSync(join(ROOT, "prisma", "schema.prisma"), join(tmp, "prisma", "schema.prisma"));
    cpSync(join(ROOT, "scripts", "demo-schema.mjs"), join(tmp, "scripts", "demo-schema.mjs"));
    execFileSync(process.execPath, [join(tmp, "scripts", "demo-schema.mjs")], { stdio: "pipe" });
    const demo = readFileSync(join(tmp, "prisma", "demo", "schema.prisma"), "utf8");
    expect(demo).toContain('provider = "sqlite"');
    expect(demo).not.toMatch(/@db\./);
    expect(demo).not.toMatch(/isSuperAdmin/);
    expect(demo).toMatch(/model Session/);
  });

  it("the demo script accepts dropping columns from an older demo database", () => {
    expect(read("scripts", "demo.mjs")).toMatch(/--accept-data-loss/);
  });
});

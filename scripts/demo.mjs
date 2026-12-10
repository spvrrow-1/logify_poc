// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// `npm run demo`: local demo with SQLite and fictional sample data.
//
//   1. builds prisma/demo/schema.prisma (SQLite copy of the real schema)
//   2. creates/updates prisma/demo/demo.db and generates the Prisma client for it
//   3. seeds sample clients, projects, demo accounts, timesheets and time off
//   4. starts `next dev` on 127.0.0.1:3000 only, with DEMO_MODE=true
//
// The Prisma client in node_modules is the SQLite one afterwards. `npm run dev`
// and `npm run build` regenerate the SQL Server client first.
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...process.env, DEMO_MODE: "true" };
const shell = process.platform === "win32";

function run(cmd, args) {
  const result = spawnSync(cmd, args, { cwd: root, env, stdio: "inherit", shell });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (process.argv.includes("--reset")) {
  rmSync(join(root, "prisma", "demo"), { recursive: true, force: true });
  rmSync(join(root, "storage"), { recursive: true, force: true });
  console.log("demo: removed the demo database and local signature files.");
  process.exit(0);
}

if (env.AZURE_AD_TENANT_ID && env.AZURE_AD_CLIENT_ID && env.AZURE_AD_CLIENT_SECRET) {
  console.warn("demo: Entra ID variables are set in this shell, so the demo login stays disabled.");
}

const schema = "prisma/demo/schema.prisma";
run("node", ["scripts/demo-schema.mjs"]);
// --accept-data-loss: a schema change may drop a column from an older demo
// database. The demo only holds the fictional seed data.
run("npx", ["prisma", "db", "push", "--schema", schema, "--skip-generate", "--accept-data-loss"]);
run("npx", ["prisma", "generate", "--schema", schema]);
run("npx", ["tsx", "prisma/seed.ts"]);
run("npx", ["next", "dev", "--hostname", "127.0.0.1", "--port", process.env.PORT || "3000"]);

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { deflateSync, crc32 } from "node:zlib";
import { prisma } from "../src/lib/db";
import { createTimesheet } from "../src/lib/timesheets";
import { saveTimeOff } from "../src/lib/timeoff";
import { saveSignature } from "../src/lib/storage";
import { getActiveMonth, getCurrentMonth, isoDate, isWeekend } from "../src/lib/dates";
import { DEMO_EMAIL_DOMAIN } from "../src/lib/demo";

// Everything here is fictional. Clients and projects are seeded in every mode
// (an admin can rename or delete them). Accounts and sample timesheets are only
// created when DEMO_MODE=true, i.e. by `npm run demo`; a real deployment gets
// its accounts from the Entra ID sign-in and has no default credential.
const CLIENTS = ["Acme Logistics AG", "Globex Retail GmbH", "Initech Insurance SE"];

// [baNumber, name]. BA numbers are optional and not unique: BA-1003 covers two.
const PROJECT_OPTIONS: [string | null, string][] = [
  ["BA-1001", "Fleet Tracking API"],
  ["BA-1002", "Warehouse Dashboard"],
  ["BA-1003", "Checkout Redesign"],
  ["BA-1003", "Loyalty App"],
  ["BA-1004", "Claims Portal"],
  [null, "Internal Tooling"],
];

const DEMO_USERS = [
  { key: "admin", firstName: "Erika", lastName: "Mustermann", role: "admin", status: "approved" },
  { key: "dev1", firstName: "Max", lastName: "Mustermann", role: "developer", status: "approved" },
  { key: "dev2", firstName: "Jane", lastName: "Doe", role: "developer", status: "approved" },
  { key: "pending", firstName: "John", lastName: "Doe", role: "developer", status: "pending" },
] as const;

function demoEmail(firstName: string, lastName: string): string {
  return `${firstName}.${lastName}@${DEMO_EMAIL_DOMAIN}`.toLowerCase();
}

// A small PNG "signature" (a dark squiggle on transparent background), built
// by hand so the demo needs no image file. Submitting requires a signature.
function demoSignaturePng(seed: number): Buffer {
  const width = 240, height = 80;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  const plot = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const px = Math.round(x) + dx, py = Math.round(y) + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = py * (width * 4 + 1) + 1 + px * 4;
      raw[i] = 20; raw[i + 1] = 30; raw[i + 2] = 90; raw[i + 3] = 255;
    }
  };
  for (let x = 20; x < 220; x += 0.25) {
    plot(x, 40 + 18 * Math.sin(x / (9 + seed)) * Math.cos(x / 31));
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function seedReferenceData() {
  for (const name of CLIENTS) {
    await prisma.client.upsert({ where: { name }, update: {}, create: { name } });
  }
  // Not an upsert: `name` is only unique among non-deleted rows (a filtered
  // index on SQL Server), which Prisma cannot express as a unique input.
  for (const [baNumber, name] of PROJECT_OPTIONS) {
    const existing = await prisma.projectOption.findFirst({ where: { name, deletedAt: null } });
    if (!existing) await prisma.projectOption.create({ data: { name, baNumber } });
  }
}

async function seedDemoData() {
  const existing = await prisma.user.count({ where: { email: { endsWith: "@" + DEMO_EMAIL_DOMAIN } } });
  if (existing > 0) {
    console.log(`Demo accounts already exist (${existing}); sample data left as it is. Run \`npm run demo:reset\` to start over.`);
    return;
  }

  const users: Record<string, Awaited<ReturnType<typeof prisma.user.create>>> = {};
  for (const [i, u] of DEMO_USERS.entries()) {
    const user = await prisma.user.create({
      data: {
        email: demoEmail(u.firstName, u.lastName),
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        status: u.status,
        nameConfirmed: u.status === "approved",
      },
    });
    if (u.status === "approved") {
      const path = await saveSignature(user.id, "png", demoSignaturePng(i));
      users[u.key] = await prisma.user.update({ where: { id: user.id }, data: { signatureImagePath: path } });
    } else {
      users[u.key] = user;
    }
  }

  const year = getCurrentMonth().year;
  for (const key of ["admin", "dev1", "dev2"]) {
    await prisma.timeOffAllowance.create({ data: { userId: users[key].id, year, days: 30 } });
  }

  const client = async (name: string) => (await prisma.client.findUniqueOrThrow({ where: { name } })).id;
  const project = async (name: string) => (await prisma.projectOption.findFirstOrThrow({ where: { name, deletedAt: null } })).id;
  const active = getActiveMonth();
  const before = getActiveMonth(new Date(active.year, active.month - 1, 15));

  // Max: two Acme months. The older one is locked by the admin, the active one
  // is split across two projects and submitted.
  const older = await createTimesheet({
    userId: users.dev1.id, clientId: await client("Acme Logistics AG"), ...before,
    showProjectColumn: true, showCommentColumn: false, showProjectBreakdown: true,
    defaultProjectOptionId: await project("Fleet Tracking API"),
  });
  await prisma.timesheet.update({
    where: { id: older.id },
    data: { consentChecked: true, consentCheckedAt: new Date(), lockedAt: new Date(), lockedByUserId: users.admin.id },
  });

  const current = await createTimesheet({
    userId: users.dev1.id, clientId: await client("Acme Logistics AG"), ...active,
    showProjectColumn: true, showCommentColumn: true, showProjectBreakdown: true,
    defaultProjectOptionId: await project("Fleet Tracking API"),
  });
  const dashboard = await project("Warehouse Dashboard");
  for (let day = 1; day <= 10; day++) {
    const date = isoDate(active.year, active.month, day);
    if (isWeekend(date)) continue;
    await prisma.dayEntry.updateMany({
      where: { timesheetId: current.id, date, category: "none" },
      data: { projectOptionId: dashboard, comment: day === 1 ? "Kick-off with the client" : null },
    });
  }
  await prisma.timesheet.update({ where: { id: current.id }, data: { consentChecked: true, consentCheckedAt: new Date() } });

  // Jane: one Globex sheet, not submitted yet, and two days of paid leave in
  // the same month, so the time off sync is visible on the sheet.
  await createTimesheet({
    userId: users.dev2.id, clientId: await client("Globex Retail GmbH"), ...active,
    showProjectColumn: true, showCommentColumn: false, showProjectBreakdown: false,
    defaultProjectOptionId: await project("Checkout Redesign"),
  });
  const workdays: string[] = [];
  for (let day = 8; day <= 28 && workdays.length < 2; day++) {
    const date = isoDate(active.year, active.month, day);
    if (!isWeekend(date)) workdays.push(date); else workdays.length = 0;
  }
  // Recording time off needs the public-holiday calendar (Nager.Date). Offline,
  // the rest of the demo still works; time off can be added in the app later.
  const tryTimeOff = async (run: () => Promise<unknown>) => {
    try { await run(); } catch (err) { console.warn("Skipped sample time off:", err instanceof Error ? err.message : err); }
  };
  await tryTimeOff(() => saveTimeOff(users.dev2, { kind: "paid", startDate: workdays[0], endDate: workdays[1], note: "Short trip" }));
  // A future entry for Max, which applies once that month's sheet exists.
  {
    const next = new Date(active.year, active.month + 1, 1); // the month after the current one
    const start = new Date(next);
    while (start.getDay() !== 1) start.setDate(start.getDate() + 1); // first Monday
    const end = new Date(start); end.setDate(start.getDate() + 4);
    const iso = (d: Date) => isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    await tryTimeOff(() => saveTimeOff(users.dev1, { kind: "paid", startDate: iso(start), endDate: iso(end), note: "Time off" }));
  }

  console.log(`Demo data created: ${DEMO_USERS.length} fictional accounts on @${DEMO_EMAIL_DOMAIN}, sample timesheets and time off.`);
}

async function main() {
  await seedReferenceData();
  console.log(`Seeded ${CLIENTS.length} sample clients and ${PROJECT_OPTIONS.length} sample projects.`);
  if (process.env.DEMO_MODE === "true") {
    await seedDemoData();
  } else {
    const users = await prisma.user.count();
    console.log(
      users === 0
        ? "No accounts yet. Accounts are created by the Microsoft sign-in; members of the admin group become admins."
        : `${users} account(s) already exist.`
    );
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Every state-changing API endpoint, with a concrete path. Kept in one list so
// the CSRF and rate-limit tests cover each of them; tests/routes-inventory
// checks the list against the route files on disk.
export const WRITE_ENDPOINTS: [method: string, path: string][] = [
  ["PATCH", "/api/admin/clients/c1"],
  ["POST", "/api/admin/clients"],
  ["POST", "/api/admin/merge"],
  ["PATCH", "/api/admin/project-options/p1"],
  ["DELETE", "/api/admin/project-options/p1"],
  ["PATCH", "/api/admin/timeoff/u1"],
  ["POST", "/api/admin/timeoff/u1/sync"],
  ["PATCH", "/api/admin/timesheets/lock"],
  ["PATCH", "/api/admin/users/u1"],
  ["POST", "/api/auth/demo"],
  ["POST", "/api/auth/logout"],
  ["POST", "/api/profile/name"],
  ["POST", "/api/profile/signature"],
  ["DELETE", "/api/profile/signature"],
  ["POST", "/api/project-options"],
  ["PATCH", "/api/timeoff/t1"],
  ["DELETE", "/api/timeoff/t1"],
  ["POST", "/api/timeoff"],
  ["PATCH", "/api/timeoff/settings"],
  ["POST", "/api/timeoff/sync"],
  ["PATCH", "/api/timesheets/s1/entries/bulk"],
  ["PATCH", "/api/timesheets/s1/entries"],
  ["PATCH", "/api/timesheets/s1"],
  ["DELETE", "/api/timesheets/s1"],
  ["POST", "/api/timesheets/s1/submit"],
  ["POST", "/api/timesheets"],
];

export const READ_ENDPOINTS: string[] = [
  "/api/admin/timeoff/u1",
  "/api/admin/timeoff",
  "/api/auth/microsoft/callback",
  "/api/auth/microsoft",
  "/api/payroll/monthly-hours",
  "/api/signatures/u1",
  "/api/timeoff/preview",
  "/api/timeoff",
  "/api/timesheets/s1/pdf",
];

export const PAGES: string[] = [
  "/",
  "/login",
  "/pending",
  "/welcome",
  "/profile",
  "/settings",
  "/timesheets",
  "/timesheets/s1",
  "/timeoff",
  "/timeoff/team",
  "/timeoff/team/u1",
  "/admin",
  "/admin/approvals",
  "/admin/audit",
  "/admin/clients",
  "/admin/merge",
  "/admin/projects",
  "/admin/roster",
  "/admin/timesheets",
  "/admin/users",
  "/admin/users/u1",
];

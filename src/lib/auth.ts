// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { cookies } from "next/headers";
import { cache } from "react";
import { randomBytes } from "crypto";
import type { User } from "@prisma/client";
import { prisma } from "./db";
import { isDemoMode } from "./demo";

const SESSION_COOKIE = "logify_session";
const SESSION_DAYS = 30;

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.session.create({ data: { token, userId, expiresAt } });
  // Secure outside the local demo. Most browsers exempt localhost anyway, but
  // not all of them do, and the demo only ever listens on 127.0.0.1.
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: !isDemoMode(),
    expires: expiresAt,
    path: "/",
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { token } });
    store.delete(SESSION_COOKIE);
  }
}

export const getCurrentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { token },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return session.user;
});

// 401 means "no valid session", 403 means "signed in but not allowed through".
// Collapsing the two would tell a user awaiting approval to sign in again,
// which they can do all day without it helping.
export async function requireApprovedUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError(401);
  if (user.status === "pending") throw new AuthError(403, "This account is waiting for approval.");
  if (user.status !== "approved") throw new AuthError(403, "This account has no access.");
  if (!user.nameConfirmed) throw new AuthError(403, "Confirm your name before using Logify.");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireApprovedUser();
  if (user.role !== "admin") throw new AuthError(403);
  return user;
}

export class AuthError extends Error {
  status: number;
  constructor(status = 401, message?: string) {
    super(message ?? (status === 403 ? "Forbidden" : "Unauthorized"));
    this.status = status;
  }
}

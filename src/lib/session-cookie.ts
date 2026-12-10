// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Kept apart from auth.ts so the middleware can read the cookie name without
// loading the database client.
export const SESSION_COOKIE = "logify_session";

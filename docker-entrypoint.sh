#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Luca Knaak
# Portions Copyright (c) 2026 Deep Network GmbH
# Applies pending Prisma migrations, then starts the Next.js server.
# Safe to re-run: `migrate deploy` only applies migrations not yet recorded in
# the _prisma_migrations table, and never prompts or drops data.
set -e

if [ -z "$DATABASE_URL" ]; then
  echo "entrypoint: DATABASE_URL is not set — refusing to start." >&2
  exit 1
fi

echo "entrypoint: applying database migrations..."
node /app/migrator/node_modules/prisma/build/index.js migrate deploy \
  --schema /app/prisma/schema.prisma

echo "entrypoint: migrations up to date, starting server."
exec node server.js

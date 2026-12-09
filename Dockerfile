# ---- build stage ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Chromium comes from apt in the runtime stage; skip Puppeteer's own download.
ENV PUPPETEER_SKIP_DOWNLOAD=1

# bookworm-slim ships libssl3 but not the openssl binary, so Prisma's OS
# detection cannot read the SSL version and `native` silently degrades to
# debian-openssl-1.1.x — an engine that then fails to load at runtime.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate

COPY . .
RUN npm run test && npm run build

# Self-contained Prisma CLI for the runtime migration step. It has to be its own
# npm install rather than a copy of node_modules/prisma: npm hoists the CLI's
# transitive deps (effect, c12, deepmerge-ts, empathic and ~20 more, pulled in by
# @prisma/config) to the top level of node_modules, so copying only prisma/ and
# @prisma/ leaves them behind and the CLI dies with MODULE_NOT_FOUND.
# Version is read from the installed CLI so it can never drift from @prisma/client.
#
# The trailing `version` + `ls` are assertions, not diagnostics: `npm install`
# exits 0 even when the engine download fails, which would ship an image that
# only discovers the missing schema-engine at container boot. This fails the
# build instead.
RUN mkdir -p /migrator \
    && cd /migrator \
    && npm init -y > /dev/null \
    && npm install --omit=dev --no-audit --no-fund \
       "prisma@$(node -p "require('/app/node_modules/prisma/package.json').version")" \
    && node /migrator/node_modules/prisma/build/index.js version > /dev/null \
    && ls /migrator/node_modules/@prisma/engines/schema-engine-* > /dev/null

# ---- runtime stage ----
FROM node:22-bookworm-slim AS runner
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       chromium fonts-liberation fonts-dejavu-core ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/prisma ./prisma

# Prisma CLI + schema engine, kept in a separate tree so they can't shadow the
# @prisma/client that Next.js bundled into the standalone output. Used only by
# the entrypoint to run `migrate deploy` on boot.
COPY --from=builder --chown=node:node /migrator /app/migrator

COPY --chown=node:node docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

# Writable dir for signature uploads (mount a volume or use Blob Storage in prod).
RUN mkdir -p /app/storage && chown node:node /app/storage

USER node
EXPOSE 3000
ENTRYPOINT ["/app/docker-entrypoint.sh"]

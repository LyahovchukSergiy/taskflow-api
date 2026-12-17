# syntax=docker/dockerfile:1

# ---------- build: all dependencies, generated Prisma client, compiled dist/ ----------
FROM node:24-alpine AS build
WORKDIR /app

# Only what `npm ci` needs: the lockfile for exact versions, the schema and config
# for postinstall (prisma generate). Copied before the sources, so this layer stays
# cached while only src/ changes.
COPY package.json package-lock.json prisma7.config.ts ./
COPY prisma ./prisma
RUN npm ci

COPY . .
RUN npm run build

# ---------- prune: drop devDependencies without running install scripts ----------
FROM build AS prune
# --omit=optional too: prisma and typescript are optional peers of @prisma/client
# ("devOptional" in the lockfile), so --omit=dev alone keeps them in the image.
RUN npm prune --omit=dev --omit=optional

# ---------- runtime: only what `node dist/main.js` needs ----------
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=prune --chown=node:node /app/package.json ./
COPY --from=prune --chown=node:node /app/node_modules ./node_modules
COPY --from=prune --chown=node:node /app/dist ./dist

# The official image ships an unprivileged `node` user; never run the app as root.
USER node
EXPOSE 3000

# busybox wget is part of Alpine; /health is @Public(), no token needed.
# Every probe is a logged request: probe every 2s while starting (fast `--wait`),
# then every 30s once healthy (~120 log lines per hour instead of 360).
# Shell form, so ${PORT} is read at run time: compose uses 3000, Render sets 10000.
# Render decides health by its own probe of healthCheckPath (render.yaml);
# its docs never mention this instruction, so it serves docker compose.
HEALTHCHECK --interval=30s --start-interval=2s --start-period=30s --timeout=3s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/health" || exit 1

CMD ["node", "dist/main.js"]

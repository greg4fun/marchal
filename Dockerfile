# marshal — single-image local control plane (Node + SQLite, no Cloudflare).
#
# Stage 1 builds the React SPA; stage 2 runs the self-host server which serves
# both the API and the built SPA on one port.

# ── Stage 1: build the web UI ──────────────────────────────
FROM node:24-slim AS web
WORKDIR /app/apps/web
COPY apps/web/package*.json ./
RUN npm install --no-audit --no-fund --loglevel=error
COPY apps/web/ ./
# vite build only (skip the CF-typed tsc step — types are erased at runtime).
RUN npx vite build

# ── Stage 2: runtime ───────────────────────────────────────
FROM node:24-slim
WORKDIR /app
# Pull the built SPA first: this COPY --from=web makes the runtime stage wait
# for the (heavy) web build to finish, so the two npm installs don't run in
# parallel and OOM.
COPY --from=web /app/apps/web/dist ./apps/web/dist
# Server deps (hono, @hono/node-server, tsx, mcp sdk).
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund --loglevel=error
# App source + migrations + the self-host server.
COPY . .

ENV PORT=8787
ENV MARSHAL_DB=/data/marshal.db
ENV MARSHAL_SANDBOX=worktree
EXPOSE 8787
VOLUME ["/data"]

CMD ["npx", "tsx", "packages/selfhost/src/server.ts"]

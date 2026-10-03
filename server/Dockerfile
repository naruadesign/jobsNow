# syntax=docker/dockerfile:1
# Build context is the jobsNow folder (see docker-compose.yml), so the scanner in agent/ is shared with the Mac tool.

# 1) Build the React app
FROM node:22-bookworm-slim AS web
WORKDIR /src/web
COPY server/web/package.json server/web/package-lock.json ./
RUN npm ci
COPY server/web/ ./
RUN npm run build

# 2) API dependencies
FROM node:22-bookworm-slim AS api-deps
WORKDIR /src/api
COPY server/api/package.json server/api/package-lock.json ./
RUN npm ci --omit=dev

# 3) Runtime: Node API + Python 3 for the scanner
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning \
    PORT=3000 DATA_DIR=/data WEB_DIST=/app/web SCANNER_DIR=/app/scanner
WORKDIR /app/api
COPY --from=api-deps /src/api/node_modules ./node_modules
COPY server/api/package.json ./
COPY server/api/src ./src
COPY --from=web /src/web/dist /app/web
COPY --chmod=0755 agent/scan.py agent/companies.json /app/scanner/
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=1m --timeout=5s --start-period=60s --start-interval=3s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "src/index.js"]

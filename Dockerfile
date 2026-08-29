FROM node:22-alpine AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig*.json vite.config.ts ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    PUBLIC_DIR=/app/public \
    SITES_CONFIG_PATH=/app/config/sites.json \
    MONITOR_INTERVAL_MS=30000
WORKDIR /app
COPY --from=build /build/dist ./public
COPY server ./server
COPY --chown=node:node config ./config
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
CMD ["node", "server/server.mjs"]

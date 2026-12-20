# ---- Build stage: install, compile, and extract one app ----
FROM node:24-slim AS build
ARG APP
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
# "..." builds the app plus every workspace package it depends on
RUN pnpm --filter "@app/${APP}..." run build
# Copies the app, its compiled workspace packages and production deps only
RUN pnpm --filter "@app/${APP}" deploy --legacy --prod /out

# ---- Runtime stage: small image with only what is needed ----
FROM node:24-slim
# Use server.js for API apps and main.js for workers
ARG ENTRY=server.js
ENV ENTRY=${ENTRY}
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out .
USER node
# "exec" lets Node receive SIGTERM directly, so graceful shutdown works
CMD ["sh", "-c", "exec node dist/${ENTRY}"]
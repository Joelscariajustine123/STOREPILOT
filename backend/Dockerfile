# syntax=docker/dockerfile:1.7
# StorePilot backend - multi-stage build (Node.js 22 LTS)

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S storepilot && adduser -S storepilot -G storepilot
COPY --from=build --chown=storepilot:storepilot /app/node_modules ./node_modules
COPY --from=build --chown=storepilot:storepilot /app/dist ./dist
COPY --chown=storepilot:storepilot package.json ./
USER storepilot
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health >/dev/null || exit 1
CMD ["node", "dist/server.js"]

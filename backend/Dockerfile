# syntax=docker/dockerfile:1.7
# StorePilot backend - multi-stage build (Node.js 22 LTS)

# Full dependency install (dev included) and Prisma client generation.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
# Install scripts are required: argon2 and Prisma ship native or generated code.
RUN npm ci && npx prisma generate

# Compile TypeScript and strip dev dependencies (keeps the generated Prisma client).
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# One-off migration job: run before the new API version starts.
#   docker compose run --rm migrate
FROM deps AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

# Minimal runtime image.
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Tesseract reads supplier invoice photos (OCR). Not yet verified on this image; see docs/deployment.md.
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-eng \
 && addgroup -S storepilot && adduser -S storepilot -G storepilot
COPY --from=build --chown=storepilot:storepilot /app/node_modules ./node_modules
COPY --from=build --chown=storepilot:storepilot /app/dist ./dist
COPY --chown=storepilot:storepilot package.json ./
USER storepilot
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health >/dev/null || exit 1
CMD ["node", "dist/server.js"]

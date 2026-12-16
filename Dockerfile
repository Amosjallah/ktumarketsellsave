# syntax=docker/dockerfile:1
# Doctor Barns Tech standard Dockerfile for Next.js on Coolify (fast deploys).
# Needs `output: "standalone"` in next.config. Template: ~/Documents/Websites/_templates/nextjs-coolify
#
# Why it is fast:
#  - npm and Next.js build caches persist between deploys (BuildKit cache mounts)
#  - the final image holds only Next's standalone server, not the whole node_modules folder
#  - files are copied in with --chown (never `chown -R`, which rewrites every file into a new layer)
# Coolify injects ARG lines for build-time variables (NEXT_PUBLIC_* etc.) itself.
#
# Node 20 matches "engines" in package.json and what production ran before this file existed.

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
# The "postinstall" script runs patch-package, so the patches must be there during install.
COPY patches ./patches
# --include=dev: Coolify passes NODE_ENV=production to the build, which would otherwise skip
# the build tools (typescript, tailwindcss, patch-package) and fail the build.
RUN --mount=type=cache,id=npm,target=/root/.npm,sharing=locked \
    npm ci --include=dev --no-audit --no-fund

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The Next.js cache id is per app (Coolify's resource uuid), so apps never share a cache.
ARG COOLIFY_RESOURCE_UUID=local
RUN --mount=type=cache,id=next-${COOLIFY_RESOURCE_UUID},target=/app/.next/cache,sharing=locked \
    npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# A font for the text watermark on product photos (lib/watermark/render.ts asks for DejaVu Sans).
# FFmpeg shrinks uploaded product videos before they are stored (lib/video-compress.ts).
RUN apk add --no-cache fontconfig ttf-dejavu ffmpeg \
    && addgroup -S app && adduser -S app -G app && chown app:app /app
COPY --from=builder --chown=app:app /app/public ./public
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
# Watermarked photos and resized images are cached here at runtime; the app user must own it.
RUN mkdir -p .next/cache && chown app:app .next/cache
USER app
EXPOSE 3000
CMD ["node", "server.js"]

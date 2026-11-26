# Stage 1: Build staging frontend, verify targeted security tests, bundle backend
FROM node:22-bookworm-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
# Patched picomatch tarball referenced by package.json (see vendor/README.md); it must exist before `npm ci`.
COPY vendor ./vendor
RUN npm ci

COPY . .

# Explicit build-time target; no embedded production credentials or Firebase defaults.
ARG VITE_VQC_ENVIRONMENT=""
ARG VITE_FIREBASE_API_KEY=""
ARG VITE_FIREBASE_AUTH_DOMAIN=""
ARG VITE_FIREBASE_PROJECT_ID=""
ARG VITE_FIREBASE_STORAGE_BUCKET=""
ARG VITE_FIREBASE_APP_ID=""

ENV VITE_VQC_ENVIRONMENT=${VITE_VQC_ENVIRONMENT}
ENV VITE_FIREBASE_API_KEY=${VITE_FIREBASE_API_KEY}
ENV VITE_FIREBASE_AUTH_DOMAIN=${VITE_FIREBASE_AUTH_DOMAIN}
ENV VITE_FIREBASE_PROJECT_ID=${VITE_FIREBASE_PROJECT_ID}
ENV VITE_FIREBASE_STORAGE_BUCKET=${VITE_FIREBASE_STORAGE_BUCKET}
ENV VITE_FIREBASE_APP_ID=${VITE_FIREBASE_APP_ID}

# The complete npm test / Python / browser / security verification is an
# obligatory GitHub CI gate on the SAME source SHA, checked before submission.
# Repeating it during docker build exhausted the 1200s staging Cloud Build cap.
# Fail closed on staging Web identity and TypeScript, then run a bounded set of
# critical offline isolation/auth/media/deployment tests in the image builder.
# Only the short test subprocess drops PUBLIC Vite variables; the actual
# frontend bundle retains the verified staging Firebase configuration.
RUN ./node_modules/.bin/tsx scripts/validate-staging-build.ts \
    && npm run lint \
    && env -u VITE_VQC_ENVIRONMENT \
           -u VITE_FIREBASE_API_KEY \
           -u VITE_FIREBASE_AUTH_DOMAIN \
           -u VITE_FIREBASE_PROJECT_ID \
           -u VITE_FIREBASE_STORAGE_BUCKET \
           -u VITE_FIREBASE_APP_ID \
           timeout 180s ./node_modules/.bin/tsx --test --test-concurrency=1 \
             tests/vqc-staging-isolation.test.ts \
             tests/vqc-cloudbuild-target.test.cjs \
             tests/vqc-p0-private-media-error-redaction.test.ts \
             tests/vqc-p0-auth-query-error-sanitization.test.ts \
             tests/vqc-p06-staging-build-only.test.ts \
             tests/vqc-p06-docker-staging-unit-env.test.ts \
    && npm run build

# Stage 2: Production Runtime with Real FFmpeg & FFprobe
FROM node:22-bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json ./
COPY vendor ./vendor
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.js ./server.js

# Create non-root user for security
RUN groupadd -r vqc && useradd -r -g vqc -m vqc && chown -R vqc:vqc /app
USER vqc

EXPOSE 8080

CMD ["node", "server.js"]

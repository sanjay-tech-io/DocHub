# Build from the repository root:
#   docker build -f backend/Dockerfile -t docstore-backend .

FROM node:26-trixie-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Package manifests only, so dependency layers are cached between code changes.
FROM base AS manifests
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

FROM manifests AS build
RUN npm ci --ignore-scripts --include-workspace-root \
      --workspace @docstore/shared --workspace @docstore/backend \
  && npm rebuild prisma @prisma/engines
COPY shared shared
COPY backend backend
RUN npm run build:shared \
  && npm run db:generate \
  && npm run build -w @docstore/backend

FROM manifests AS prod-deps
RUN npm ci --ignore-scripts --omit=dev \
      --workspace @docstore/shared --workspace @docstore/backend \
  && npm rebuild prisma @prisma/engines

FROM base AS runtime
# LibreOffice converts Office files to PDF for previews. The fonts cover the common
# Microsoft font substitutes and most scripts, including Indic ones. The "-nogui" packages are
# Writer, Calc, Impress and Draw (for .odg) without the desktop parts. poppler-utils provides
# pdftoppm; the app renders with pdf.js and does not call it today.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    libreoffice-writer-nogui libreoffice-calc-nogui \
    libreoffice-impress-nogui libreoffice-draw-nogui \
    fonts-dejavu-core fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea \
    fonts-noto-core poppler-utils tini \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
ENV DATABASE_CA_PATH=backend/certs/supabase-ca.crt
COPY --from=prod-deps /app ./
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/backend/dist backend/dist
COPY backend/prisma backend/prisma
COPY backend/prisma.config.ts backend/
# Public CA certificate used to verify the Supabase database connection (never disabled).
COPY backend/certs backend/certs
COPY backend/scripts/measure-lo-memory.mjs backend/scripts/
USER node
EXPOSE 3000
# Liveness only (no database). Render uses its own healthCheckPath and ignores this.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# tini reaps the processes LibreOffice leaves behind and forwards SIGTERM to Node.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "backend/dist/server.js"]

# syntax=docker/dockerfile:1
# Derleme: tüm workspace kurulur, API ve shared derlenir, yalnızca üretim bağımlılıkları ayrılır.
FROM node:24-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @jobtrack/api...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @jobtrack/api... build \
 && pnpm --filter @jobtrack/api deploy --prod --legacy /out \
 && mkdir -p /logs

# Çalıştırma: distroless, kabuk yok, root olmayan kullanıcı (A02, A03).
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:675c532423b908f9e56f9d60a4e62309b63cd2a3175acb90a46b96f7ee68e121
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /out/package.json ./
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
COPY --from=build /out/migrations ./migrations
# ADR-0014: günlük kayıt dosyaları (birim bağlanır); kök dosya sistemi salt okunurdur.
COPY --from=build --chown=nonroot:nonroot /logs /var/log/jobtrack
EXPOSE 3000
# Taban imaj zaten root olmayan kullanıcıyla gelir; açıkça yazılır (A02).
USER nonroot
CMD ["dist/server.js"]

# Triaina CMS — image pour Railway (ou tout hébergement Docker).
# La base SQLite vit sur un volume Railway monté sur /data (DATABASE_URL=file:/data/cms.db).
FROM node:22-slim

# git : dépôts de démonstration de la pré-production (PREPROD_PASSWORD).
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*

ENV NEXT_TELEMETRY_DISABLED=1 \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app

# Dépendances d'abord (mises en cache tant que le lockfile ne change pas).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
# L'adresse publique sert au build (en-tête HSTS) : Railway passe ses variables en arguments de build.
ARG APP_URL
ARG RAILWAY_PUBLIC_DOMAIN
ENV NEXT_DIST_DIR=.next
RUN pnpm build

ENV NODE_ENV=production
EXPOSE 3000
# Au démarrage : réglages par défaut, migrations, comptes, puis serveur sur $PORT (voir scripts/start.mjs).
CMD ["node", "scripts/start.mjs"]

FROM node:22-bookworm-slim AS base

ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

FROM base AS deps

COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV DATABASE_URL="mysql://build:build@127.0.0.1:3306/pos_warphi" \
    BETTER_AUTH_SECRET="build-only-secret-never-use-at-runtime-0123456789"

RUN npm run build

FROM base AS migrator

COPY --from=deps /app/node_modules ./node_modules
COPY prisma ./prisma
COPY prisma7.config.ts ./

CMD ["npx", "prisma", "migrate", "deploy"]

FROM base AS seed

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV DATABASE_URL="mysql://build:build@127.0.0.1:3306/pos_warphi"

RUN npm run db:generate

CMD ["npm", "run", "db:seed"]

FROM base AS runner

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

RUN mkdir -p /app/public/uploads/products \
    && chown -R nextjs:nodejs /app/public/uploads

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]

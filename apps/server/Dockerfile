FROM oven/bun:1.2-alpine AS base
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/server/package.json ./apps/server/
COPY packages/api/package.json ./packages/api/
COPY packages/db/package.json ./packages/db/
COPY packages/config/package.json ./packages/config/

RUN bun add -g pnpm@11.13.1 && pnpm install --frozen-lockfile --filter server...

COPY apps/server ./apps/server
COPY packages/api ./packages/api
COPY packages/db ./packages/db
COPY packages/config ./packages/config
COPY tsconfig.json turbo.json ./

RUN pnpm --filter server build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["bun", "run", "apps/server/dist/index.mjs"]

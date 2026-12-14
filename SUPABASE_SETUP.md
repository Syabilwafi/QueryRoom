# Supabase Production Setup Guide

This workspace supports **Supabase PostgreSQL** as the production database and provides two ways to host the backend API:

- **Option A — Supabase Edge Functions (`supabase/functions/api`)**: Hosts the REST API directly on Supabase (`https://<project-ref>.supabase.co/functions/v1/api`).
- **Option B — Express + tRPC Server (`apps/server`)**: Hosts both REST (`/api/*`) and tRPC (`/trpc/*`) via Docker/Bun (e.g. Railway, Render, Fly.io, Cloud Run) connected to Supabase PostgreSQL.

---

## 1. Push Schema & Seed Supabase PostgreSQL

Make sure `apps/server/.env` contains your Supabase connection string (`DATABASE_URL`).

```bash
# Push Drizzle schema to Supabase PostgreSQL
pnpm run db:push

# Seed all 9,312 Campus Festival rows (track, venue, student, event, registration, attendance)
pnpm run db:seed
```

Alternatively, you can run [supabase/migrations/20261214000000_init_campus_festival.sql](./supabase/migrations/20261214000000_init_campus_festival.sql) directly in the Supabase **SQL Editor**, then run `pnpm run db:seed`.

> **Pooler note**: For Supabase Session Pooler (`:5432`) or Transaction Pooler (`:6543`), SSL is automatically enabled in [packages/db/src/index.ts](./packages/db/src/index.ts).

---

## 2. Option A: Host the Backend API in Supabase Edge Functions

1. Install and log in to the Supabase CLI:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   ```

2. Set Edge Function secrets (use your Supabase Postgres pooler URL and allowed frontend origin):
   ```bash
   npx supabase secrets set \
     SUPABASE_DB_URL="postgresql://postgres.<project-ref>:<db-password>@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres" \
     CORS_ORIGIN="https://your-frontend-domain.com"
   ```

3. Deploy the `api` Edge Function (`verify_jwt = false` is configured in `supabase/config.toml`):
   ```bash
   npx supabase functions deploy api --no-verify-jwt
   ```

4. Verify the live endpoint:
   ```bash
   curl https://<your-project-ref>.supabase.co/functions/v1/api/health
   ```

5. Point `apps/web` to your Edge Function URL in production:
   ```env
   NEXT_PUBLIC_SERVER_URL=https://<your-project-ref>.supabase.co/functions/v1/api
   ```

---

## 3. Option B: Host `apps/server` (Express + tRPC) with Supabase PostgreSQL

If you also want tRPC (`/trpc/*`) in production, deploy `apps/server` using [apps/server/Dockerfile](./apps/server/Dockerfile):

```bash
docker build -f apps/server/Dockerfile -t campus-festival-server .
docker run -p 3000:3000 \
  -e NODE_ENV=production \
  -e CORS_ORIGIN="https://your-frontend-domain.com" \
  -e DATABASE_URL="postgresql://postgres.<project-ref>:<db-password>@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres" \
  campus-festival-server
```

Then configure `apps/web` with:
```env
NEXT_PUBLIC_SERVER_URL=https://your-server-domain.com
```

---

## API Endpoints Reference

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Database connectivity check |
| `GET` | `/api/database/tables` | Table metadata and live row counts |
| `GET` | `/api/database/tables/:table?page=1&pageSize=12` | Paginated table rows |
| `GET` | `/api/problems?topic=-1&level=0&search=&page=1` | Filterable problem bank |
| `GET` | `/api/problems/:id` | Single problem details |
| `POST` | `/api/problems/:id/check` | Execute & verify SQL against reference answer (rolled-back sandbox) |
| `POST` | `/api/sql/execute` | Execute terminal SQL / `\dt` / `\d` (rolled-back sandbox) |
| `GET` | `/api/progress/:workspaceId` | Load synced problem progress, drafts, and notes |
| `PUT` | `/api/progress/:workspaceId` | Save problem progress, drafts, and notes |
| `ALL` | `/trpc/*` | tRPC endpoint (available on `apps/server`) |

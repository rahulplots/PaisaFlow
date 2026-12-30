# PaisaFlow — Database Setup & Migration Guide

## 1. Prerequisites
- Node.js `v20+` (verified on `v24.15.0`) and `npm` (`11.12.1`)
- A Supabase project (hosted via [supabase.com](https://supabase.com) or local Docker via `npx supabase`)

## 2. Environment Configuration
1. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
2. Fill in your Supabase project credentials:
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
   ```
   > **Security Rule:** Never place your Supabase `service_role` key in `.env.local` or any `VITE_*` variable.

## 3. Applying Migrations

### Option A: Supabase CLI (`npx supabase`)
```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

### Option B: Supabase SQL Editor (Manual Ordered Execution)
Run the files in `supabase/migrations/` in exact numeric order inside the Supabase Dashboard SQL Editor:
1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_rls_and_storage.sql`
3. `supabase/migrations/0003_financial_rpcs_and_views.sql`
4. `supabase/migrations/0004_authenticated_grants.sql`
5. `supabase/migrations/0005_account_reset_and_delete.sql`

## 4. Verification Checklist
- Confirm all 23 tables and `account_balances_v` exist in `public` schema.
- Confirm RLS is enabled on all 23 tables under Authentication → Policies.
- Confirm private Storage bucket `receipts` exists under Storage.
- Create a test user via `/signup` and confirm `profiles`, `user_preferences`, `dashboard_preferences`, and starter `categories` are auto-created by `on_auth_user_created`.

## 5. Backup & Recovery Notes
- Enable Point-in-Time Recovery (PITR) or daily automated backups on your Supabase project.
- Never run destructive `DROP` or `TRUNCATE` commands against production tables; add forward-only numbered migrations in `supabase/migrations/`.

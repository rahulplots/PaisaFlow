# PaisaFlow — Security, Privacy & Recovery Architecture

## 1. Authentication & Session Protection
- **Supabase Auth:** Email/password authentication with password reset flow (`/login`, `/signup`, `/reset-password`).
- **Protected Routes:** All financial routes (`/dashboard`, `/transactions`, `/accounts`, `/earnings`, `/payouts`, `/legacy-carry`, `/liabilities`, `/budgets`, `/savings`, `/forecast`, `/calendar`, `/reports`, `/settings`, `/onboarding`) are wrapped by `ProtectedRoute` (`src/components/auth/ProtectedRoute.tsx`).
- **No Sensitive Banking Credentials:** PaisaFlow never collects, transmits, or stores bank passwords, UPI PINs, card PINs, or OTPs.

## 2. Database Row Level Security (RLS) & Access Control
- **Strict User Ownership:** RLS is enabled on all **23** PostgreSQL tables (`supabase/migrations/0002_rls_and_storage.sql`). Every policy scopes access to `auth.uid() = user_id` (or `auth.uid() = id` on `profiles`).
- **Security Invoker View:** `account_balances_v` is declared `WITH (security_invoker = true)`, ensuring derived account balances obey caller RLS.
- **Private Receipt Storage:** The `receipts` Storage bucket is private and restricts read/write/delete paths to `${auth.uid()}/...`.
- **No Frontend Service Role Keys:** `VITE_SUPABASE_ANON_KEY` is the only client key used; `tests/schema.test.ts` asserts `service_role` never appears in `src/`.

## 3. Financial Integrity & Auditability
- **Append-Only Audit Trail:** `audit_logs` permits `SELECT` and `INSERT` only in RLS (no `UPDATE` or `DELETE`).
- **No Hard Deletion of Posted Ledger History:** `transactions`, `payout_records`, `legacy_carries`, `legacy_adjustments`, and `liability_payments` disallow `DELETE` in RLS. Corrections use `void_transaction` (with mandatory `void_reason` and atomic reversal of linked repayments/payouts/transfers) or `adjust_legacy_carry`.
- **Atomic RPCs (`0003_financial_rpcs_and_views.sql` & `0005_account_reset_and_delete.sql`):** `create_transaction_entry`, `create_internal_transfer`, `record_debt_repayment`, `adjust_legacy_carry`, `record_payout_and_reconcile`, `void_transaction`, `reset_user_financial_data`, and `delete_own_user_account` run as `SECURITY DEFINER` with locked `search_path`, verify `auth.uid()`, acquire `FOR UPDATE` row locks on ledger mutations, enforce typed confirmation (`FRESH START` / `DELETE ACCOUNT`) for workspace reset or permanent self-deletion, and enforce client `idempotency_key` deduplication.
- **Integer Paise Precision:** All monetary columns use PostgreSQL `bigint` paise and JS `Number.isSafeInteger` / `BigInt` utilities (`src/domain/finance/money.ts`).
- **Input Validation:** Client-side Zod schemas (`src/domain/validation/financeSchemas.ts`) paired with PostgreSQL `CHECK` constraints.

## 4. Backup & Recovery Strategy
- **User-Initiated Export:** Users can download a full JSON archive of all financial tables from **Settings → Data Management & Backup**, or export filtered PDF/Excel/CSV statements from **Reports Centre (`/reports`)**.
- **Infrastructure Backups:** Configure automated daily snapshots / Point-in-Time Recovery (PITR) on Supabase; maintain forward-only numbered SQL migrations in `supabase/migrations/`.

## 5. Verification Status
- **Verified Locally:** Schema/RLS static tests, `service_role` absence check, integer-paise & idempotency tests, Zod validation tests, and UI component tests pass via `npm test`.
- **Pending Live Environment:** Multi-session PostgreSQL concurrency and cross-user JWT RLS integration tests require `.env.local` connected to a live Supabase instance.

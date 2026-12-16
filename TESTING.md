# PaisaFlow — Testing Strategy & Results

## Test Layers
1. **Schema & Security Structural Tests (`tests/schema.test.ts`):** Verifies all 23 tables, integer `bigint` paise columns, RLS enablement, append-only `audit_logs` policies, `void`/`transactions` `DELETE` protection, atomic RPC definitions, and zero `service_role` references in `src/`.
2. **Auth & Route Guard Tests (`tests/auth-routes.test.tsx`):** Verifies unauthenticated redirects from protected routes and public auth route rendering.
3. **Financial Calculation Engine & Validation Tests (`tests/financial-engine.test.ts`, `tests/validation.test.ts`, `tests/concurrency-and-rls.test.ts`):** Covers Mandatory Tests 1–14 (Legacy Carry isolation, expenses, partial repayments, expected vs. actual salary, internal transfers, write-offs, duplicate prevention, report reconciliation, timezone/date boundaries, paise precision, simulated concurrency, and RLS policy structure).
4. **Interactive UI & Module Tests:**
   - Dashboard (`tests/dashboard.test.tsx`)
   - Core Modules (`tests/modules.test.tsx`)
   - Reports Centre & Exporters (`tests/reports.test.ts`, `tests/reports-ui.test.tsx` — CSV, ExcelJS `.xlsx` formulas, jsPDF output)
   - Forecast & Financial Intelligence (`tests/forecast.test.tsx`)
   - Calendar & Automation (`tests/calendar.test.tsx`)

## Latest Local Verification Scope
- **Type Check (`npm run lint` / `tsc --noEmit`):** Verified clean (`0` errors).
- **Production Bundle (`npm run build`):** Verified clean (`dist/`).
- **Automated Suite (`npm test`):** **11 test files, 54 tests** covering domain calculations, schema/RLS invariants, export generators, and mocked UI interactions.
- **Pending Live Integration Scope:** Live Supabase authentication, Storage `receipts` upload, real multi-session PostgreSQL concurrency, cross-user JWT RLS queries, and end-to-end Playwright browser runs remain pending `.env.local` connection to a live Supabase project.

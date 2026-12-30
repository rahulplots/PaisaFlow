# PaisaFlow — Development Log

## Phase 0 — Architecture Proposal
- **Date:** 2026-12-01
- **Status:** Approved
- **Summary:** Inspected empty workspace (`0` files), verified Node `v24.15.0` / npm `11.12.1`, and designed complete relational schema (23 tables), integer-paise financial engine, Legacy Carry isolation, BigBasket payout reconciliation, report generation pipeline, and RLS policies.

## Phase 1 — Architecture & Database Foundation
- **Date:** 2026-12-01
- **Status:** Implemented (Pending User Review)
- **Completed:**
  - Initialized Git repository, Vite + React + TypeScript + Tailwind CSS project scaffold.
  - Authored `0001_initial_schema.sql` (23 tables, constraints, indexes, triggers).
  - Authored `0002_rls_and_storage.sql` (RLS on all 23 tables, append-only `audit_logs`, private `receipts` bucket).
  - Authored `0003_financial_rpcs_and_views.sql` (`account_balances_v`, `handle_new_user`, and 6 atomic financial RPCs).
  - Implemented Supabase client, `AuthContext`, `ProtectedRoute`, `/login`, `/signup`, `/reset-password`, `/onboarding`, and `AppShell` navigation for all 13 routes.
  - Created repository documentation (`PRODUCT_SPEC.md`, `FINANCIAL_RULES.md`, `DATABASE_SCHEMA.md`, `DATABASE_SETUP.md`, `TESTING.md`, `REPORTING.md`).
- **Key Decisions:**
  - All monetary fields use PostgreSQL `bigint` paise; no mutable `current_balance` column on `accounts`.
  - Soft-voiding (`status = 'voided'`) replaces hard deletion for posted ledger entries.
  - `daily_earnings` never posts into `transactions`, eliminating double-counting on payout receipt.
- **Pending:**
  - Phase 3–8: Dashboard, Financial Modules, Reports, Forecasting, Calendar/Automation, Final QA.

## Phase 2 — Financial Engine
- **Date:** 2026-12-02
- **Status:** Implemented & Tested
- **Completed:**
  - Created pure integer-paise calculation engine in `src/domain/finance/`:
    - `money.ts` (`parseInrToPaise`, `formatInr`, `addPaise`, `subtractPaise`, `bpsOfPaise` using `BigInt` HALF_UP rounding).
    - `dates.ts` (timezone-safe `YYYY-MM-DD` normalization and week/month/year boundary helpers).
    - `ledger.ts` (`computeAccountBalance`, `computeTotalActualCashPaise`, `buildInternalTransferLegs`, `summarizePeriodLedger`).
    - `legacyCarry.ts` (`computeLegacyCarrySummary`, `computeActiveCommitmentsPaise`, `computeFinancialPosition`, `simulateDebtRepayment`, `applyLegacyAdjustment`).
    - `payouts.ts` (`computePeriodExpectedPayout`, `computePayoutReconciliation` across all 3 configurable TDS bases).
    - `reconciliation.ts` (`buildReconciledReportDataset`, `computeStatementDiscrepancyPaise`).
    - `forecast.ts` (`computeCashFlowForecast` with shortage detection and runway estimation).
  - Created Zod validation schemas in `src/domain/validation/financeSchemas.ts`.
  - Created Supabase RPC & query service in `src/services/supabase/financeService.ts` with automatic UUID `idempotency_key` generation.
  - Authored `tests/financial-engine.test.ts`, `tests/validation.test.ts`, and `tests/concurrency-and-rls.test.ts` covering Mandatory Tests 1–14.

## Phase 3 — Main Application & Dashboard
- **Date:** 2026-12-02
- **Status:** Implemented & Tested
- **Completed:**
  - Installed `recharts` and built theme/accent/density customization in `src/contexts/PreferencesContext.tsx` (persisted in `user_preferences` & `dashboard_preferences`).
  - Built accessible `ToastProvider`, `Modal`, and `EmptyState` primitives.
  - Built `QuickAddTransactionModal` (`Shift+N` shortcut + global header/mobile CTA) wired to `createTransaction` & `createInternalTransfer` RPCs.
  - Built interactive `DashboardPage` with timeframe switcher (Daily, Weekly, Monthly, Yearly, Custom), four-pillar balance cards with calculation explanation modals, Recharts visualizations (Income vs Expenses, Daily Spending Trend, Weekly Earnings, Category Spending, Expected vs Actual Payout), drill-down ledger modal, and persisted widget customization (`DashboardCustomizeModal`).
  - Built `SettingsPage` for appearance, TDS defaults, week start day, category creation, and optional alert preferences.
  - Added `tests/dashboard.test.tsx` verifying 4-pillar isolation, formula explanation, Quick Add, and Customize modals.

## Phase 4 — Financial Modules
- **Date:** 2026-12-06
- **Status:** Implemented & Tested
- **Completed:**
  - Added `ConfirmDialog` and extended DB TypeScript interfaces + `src/services/supabase/modulesService.ts`.
  - Implemented `TransactionsPage` (`/transactions`: search, filters, sorting, pagination, metadata edit, duplicate, safe voiding with reason & confirmation, receipt upload/view, audit log viewer, filtered CSV export).
  - Implemented `AccountsPage` (`/accounts`: account CRUD, archive/restore, derived ledger breakdown, internal transfer, statement reconciliation with discrepancy tracking).
  - Implemented `EarningsPage` (`/earnings`: daily order earnings, incentives, deductions, non-cash accrual clarity) & `PayoutsPage` (`/payouts`: weekly salary periods, TDS rules, atomic payout reconciliation).
  - Implemented `LegacyCarryPage` (`/legacy-carry`: isolated historical carry, repayments, non-cash adjustments/write-offs, commitment scheduling, audit logs) & `LiabilitiesPage` (`/liabilities`: EMI/loan tracking, active Safe-to-Spend commitments).
  - Implemented `BudgetsPage` (`/budgets`: weekly/monthly/custom limits, category allocations, threshold alerts) & `SavingsPage` (`/savings`: goals, contributions, explicit Safe-to-Spend reserve toggle).
  - Added `tests/modules.test.tsx` covering Legacy Carry isolation, Payout TDS reconciliation, and Budget threshold warnings.

## Phase 5 — Reports Centre & Export System
- **Date:** 2026-12-15
- **Status:** Implemented & Tested
- **Completed:**
  - Installed `jspdf`, `jspdf-autotable`, and `exceljs`.
  - Built paginated Supabase report query layer in `src/services/supabase/reportsService.ts`.
  - Built pure reconciled multi-module report generator in `src/domain/finance/reports.ts` covering all 15 report types, strict posted-only totals, Legacy Carry isolation, and optional non-guaranteed 14-day forecasts.
  - Implemented `csvExporter.ts` (RFC 4180 UTF-8), `excelExporter.ts` (multi-sheet `.xlsx` with `₹#,##0.00` formatting and `SUM` formulas), and `pdfExporter.ts` (branded PaisaFlow PDF with Actual vs Estimate classifications and optional vector charts).
  - Implemented interactive `ReportsPage` (`/reports`) with custom filters, category chips, live Recharts preview, tabbed tables, and repeat PDF/Excel/CSV downloads.
  - Added `tests/reports.test.ts` and `tests/reports-ui.test.tsx` (all 9 test files / 46 tests passing).
- **Pending:**
  - Phase 7–8: Calendar & Automation (`/calendar`), `SECURITY.md`, live Supabase verification, and final QA.

## Phase 6 — Financial Intelligence & Forecast
- **Date:** 2026-12-15
- **Status:** Implemented & Tested
- **Completed:**
  - Added `RecurringRuleRow` typing in `src/types/database.ts` and `fetchRecurringRules` / `fetchAllReminders` in `src/services/supabase/modulesService.ts`.
  - Expanded `src/domain/finance/forecast.ts` with `expandRecurringOccurrences`, `buildCashFlowProjectionTimeline` (7/14/30-day horizons, expected payouts, active commitments, non-duplicated EMIs, recurring rules, shortage/depletion detection, and Legacy Carry exclusion), and `computeFinancialIntelligence` (30d/7d daily spend, weekly earnings average, savings rate, payment pressure, and 30d category trends).
  - Implemented interactive `ForecastPage` (`/forecast`) with horizon tabs, Recharts projection curve with shortage/threshold reference lines, What-If scenario toggles & simulated legacy repayment, and day-by-day event schedule.
  - Added `tests/forecast.test.tsx` (all 10 test files / 50 tests passing).

## Phase 7 — Calendar & Automation
- **Date:** 2026-12-16
- **Status:** Implemented & Tested
- **Completed:**
  - Added `reminderSchema` and `recurringRuleSchema` in `src/domain/validation/financeSchemas.ts`.
  - Built `src/domain/finance/calendar.ts` (`advanceRecurringDate`, `buildFinancialCalendarEvents`, and `evaluateAutomationAlerts` driven by persisted user alert settings).
  - Added Supabase CRUD & execution services (`createReminder`, `updateReminder`, `updateReminderStatus`, `createRecurringRule`, `toggleRecurringRuleActive`, `deleteRecurringRule`, `executeRecurringRuleNow` with deterministic idempotency keys) in `src/services/supabase/modulesService.ts`.
  - Implemented `CalendarPage` (`/calendar`) with interactive monthly grid, day/month agenda filtering, reminder completion/snooze/edit/cancel, recurring rule management with user-controlled **Post Now** execution, and live automation alerts; removed unused `ModuleShell` import from `src/App.tsx`.
  - Added `tests/calendar.test.tsx` (all 11 test files / 54 tests passing).
- **Pending:**
  - Live Supabase connection (`.env.local`), multi-session PostgreSQL concurrency/JWT RLS verification, and Vercel deployment.

## Phase 8 — Security Audit, Backup Export & Final QA
- **Date:** 2026-12-16
- **Status:** Implemented & Locally Verified
- **Completed:**
  - Added **Data Management & Backup** full JSON archive export in `src/pages/SettingsPage.tsx` (powered by paginated `fetchReportDatabaseSource()`).
  - Authored `SECURITY.md` documenting Auth, RLS on all 23 tables, private `receipts` bucket, `SECURITY DEFINER` RPC locks, forbidden credential rules, and backup/recovery workflow.
  - Updated `TESTING.md` with complete 11-file test matrix and live-environment verification scope.
  - Audited `src/` for `localStorage`, `service_role`, and sensitive credential keywords (`0` matches).
  - Verified clean `npm run lint`, `npm run build`, and `npm test`.

## v1.1 UI Polish — Midnight Navy, Deep Teal & Mint Aqua Redesign
- **Date:** 2026-12-17
- **Status:** Implemented & Locally Verified
- **Completed:**
  - Updated global dark/light color tokens in `src/index.css` and `src/contexts/PreferencesContext.tsx` to Midnight Navy (`#021048`), Deep Teal (`#085C5E`), Seafoam Teal (`#2AA198`), and Mint Aqua (`#88F5E3`).
  - Created custom vector fintech icons & brand illustrations (`PaisaFlowLogo`, `HeroWalletIllustration`, `SparklineAccent`, `MiniBarsAccent`, `AmberWaveAccent`) in `src/components/ui/FintechIcons.tsx`.
  - Upgraded `AppShell.tsx` (branded header/drawer, floating centered `+` mobile quick-action FAB, profile shortcut), `DashboardPage.tsx` (hero banner, pill timeframe switcher, icon-badged 4-pillar cards with privacy eye-toggle, `"Plan smart. Spend better."` insight strip), `DashboardCharts.tsx`, `LoginPage.tsx`, and `SignupPage.tsx`.
  - Verified `npm run lint`, `npm test` (`11` test files, `54` tests), and `npm run build`.

## v1.2 UI Consistency — Institutional Microcopy, Today's Date & Unified Page Headers
- **Date:** 2026-12-17
- **Status:** Implemented & Locally Verified
- **Completed:**
  - Replaced unhighlighted slogan copy in `AppShell.tsx` and `LoginPage.tsx` with institutional fintech status (`Ledger Synced` pill) and operational subtitle (`Real-time cash ledger, payout tracking, and isolated debt control.`).
  - Added `formatTodayDisplay` in `src/domain/finance/dates.ts` (`en-IN`, user timezone `Asia/Kolkata`) and displayed today's formatted date in the `AppShell` header and unified page headers.
  - Created shared `PageHeader` component (`src/components/ui/PageHeader.tsx`) with Midnight Navy → Deep Teal gradient, icon badge, today's date badge, and responsive action slot, and rolled it out across all 13 pages (`DashboardPage`, `TransactionsPage`, `AccountsPage`, `EarningsPage`, `PayoutsPage`, `LegacyCarryPage`, `LiabilitiesPage`, `BudgetsPage`, `SavingsPage`, `ForecastPage`, `CalendarPage`, `ReportsPage`, `SettingsPage`).
  - Added `overflow-x-hidden` on `html, body` (`src/index.css`) and outer `AppShell` flex wrapper (`min-w-0` on `<main>`) to eliminate mobile horizontal scroll overflow.
  - Verified `npm run lint` (`tsc --noEmit`), `npm test` (`11` test files, `54` tests), and `npm run build`.

## v1.3 Self-Service Fresh Start Reset & Account Deletion
- **Date:** 2026-12-30
- **Status:** Implemented & Locally Verified
- **Completed:**
  - Authored `supabase/migrations/0005_account_reset_and_delete.sql` with FK-safe `_purge_user_financial_records` (revoked from `PUBLIC`/`anon`/`authenticated`), `reset_user_financial_data('FRESH START')` (wipes all user financial data, re-seeds starter categories, resets onboarding flag), and `delete_own_user_account('DELETE ACCOUNT')` (wipes all user tables + `auth.users`).
  - Added `deleteEmptyAccount`, `resetUserFinancialData`, and `deleteOwnUserAccount` (with receipt storage cleanup) in `src/services/supabase/modulesService.ts`.
  - Added **Fresh Start & Account Deletion** Danger Zone with typed-phrase confirmation and JSON backup prompt in `src/pages/SettingsPage.tsx`, and unused account deletion in `src/pages/AccountsPage.tsx`.
  - Updated `tests/schema.test.ts`, `DATABASE_SETUP.md`, `SECURITY.md`, and added `tests/account-reset.test.tsx`.

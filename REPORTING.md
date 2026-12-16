# PaisaFlow — Reporting & Export Specification

*(Phase 5 implemented & verified via `tests/reports.test.ts` and `tests/reports-ui.test.tsx`.)*

## Implemented Architecture
- **Database-First Query Layer (`src/services/supabase/reportsService.ts`):** Uses deterministic 1,000-row range pagination across `transactions`, `daily_earnings`, `legacy_adjustments`, `liability_payments`, and `savings_contributions` so reports never truncate silently.
- **Reconciliation Engine (`src/domain/finance/reports.ts`):** `buildGeneratedReport` aggregates posted ledger items, isolates voided entries for optional audit display, computes reconciled category sums, and keeps Legacy Carry and 14-day forecasts strictly separate from Actual Cash Balance.
- **Exporters (`src/services/reports/`):**
  - `pdfExporter.ts` (`jspdf` + `jspdf-autotable`): Branded PaisaFlow layout, Actual vs Estimated/Historical badges, optional vector bar charts, reconciled tables, and timestamp.
  - `excelExporter.ts` (`exceljs`): Multi-sheet `.xlsx` (`Summary`, `Income`, `Expenses`, `Transactions`, `Category Analysis`, `Salary & Payouts`, `Legacy & Liabilities`, `Budgets & Savings`) with `₹#,##0.00` formatting and `SUM(...)` formulas.
  - `csvExporter.ts`: UTF-8 with BOM, RFC 4180 quoting, `YYYY-MM-DD` dates, flat headers, zero merged cells.
- **UI (`src/pages/ReportsPage.tsx`):** Interactive filters (15 report types, date presets/range, account, transaction type, categories, payment status, notes/charts/legacy/forecast toggles), live Recharts preview, reconciliation status badge, and repeat downloads.

## Supported Report Types (15)
1. Daily Financial Report
2. Weekly Financial Report
3. Monthly Financial Report
4. Yearly Financial Report
5. Income Report
6. Expense Report
7. Category-wise Expense Report
8. Weekly Salary Report
9. Expected vs Actual Payout Report
10. Legacy Carry Report
11. Liability and Repayment Report
12. Budget Performance Report
13. Savings Report
14. Cash Flow Report
15. Complete Financial Statement

## Core Reporting Guarantees
- **Database-First:** Reports query complete filtered rows directly from Supabase PostgreSQL—never truncated frontend table state.
- **Posted-Only Totals:** Voided transactions (`status = 'voided'`) are excluded from posted financial sums.
- **Actual vs. Estimated Separation:** Actual cash transactions and forecasted/estimated payouts are rendered in distinct sections with clear labels.
- **Supported Formats:** PDF (`jspdf`), Excel (`.xlsx` via `exceljs` with formulas and INR formatting), and UTF-8 CSV (RFC 4180, `YYYY-MM-DD`, no merged cells).

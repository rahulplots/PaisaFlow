# PaisaFlow — Database Schema Reference

**Engine:** Supabase PostgreSQL 15+  
**Migrations:** `supabase/migrations/0001_initial_schema.sql`, `0002_rls_and_storage.sql`, `0003_financial_rpcs_and_views.sql`

## Table Inventory (23 Tables + 1 View)

1. `profiles` — User display name, `INR` currency, `en-IN` locale, `Asia/Kolkata` timezone, onboarding status.
2. `user_preferences` — Theme, accent color, density, week start day, TDS defaults (`default_tds_bps`, `default_tds_basis`), reminder toggles.
3. `dashboard_preferences` — Layout preset and ordered JSONB widget configuration.
4. `accounts` — Bank/cash/wallet accounts with `opening_balance_paise` and `opening_balance_date`.
5. `categories` — Income, expense, repayment, and transfer categories.
6. `transactions` — Posted cash ledger (`amount_paise > 0`, `direction`, `status = posted | voided`, `transfer_group_id`, `idempotency_key`).
7. `account_reconciliations` — Ledger vs. bank statement balance verification log.
8. `attachments` — Receipt storage metadata referencing private `receipts` bucket.
9. `salary_periods` — Weekly gig-work payout periods with configurable TDS basis & rate.
10. `daily_earnings` — Non-cash daily order earnings, incentives, and deductions.
11. `payout_records` — Actual bank payouts linked 1:1 to a posted `transactions` row (`transaction_id UNIQUE`).
12. `legacy_carries` — Historical debts isolated from actual cash balance (`is_provisional`, `outstanding_paise`).
13. `legacy_adjustments` — Reason-required non-cash adjustments and write-offs.
14. `liabilities` — Active structured debts (Bike EMI, personal loans, bills).
15. `liability_payments` — 1:1 repayment link between a posted debit `transaction_id` and either `liability_id` or `legacy_carry_id`.
16. `commitments` — Active cash reservations subtracted from Actual Cash Balance for Safe-to-Spend.
17. `budgets` — Weekly/monthly/custom envelope budgets with alert threshold %.
18. `budget_categories` — Per-category spending allocations within a budget.
19. `savings_goals` — Targeted savings goals with optional `reserve_from_safe_to_spend` flag.
20. `savings_contributions` — Deposit/withdrawal/allocation history per savings goal.
21. `recurring_rules` — Recurring transaction and reminder templates.
22. `reminders` — Financial calendar events and due-date reminders.
23. `audit_logs` — Append-only audit log (`SELECT` + `INSERT` RLS only; no `UPDATE`/`DELETE`).
- View: `account_balances_v` (`WITH (security_invoker = true)`) — Computes real-time `current_balance_paise` per account.

## Atomic Database RPCs (`0003_financial_rpcs_and_views.sql`)
- `create_transaction_entry(...)`
- `create_internal_transfer(...)`
- `record_debt_repayment(...)`
- `adjust_legacy_carry(...)`
- `record_payout_and_reconcile(...)`
- `void_transaction(...)`

## Row Level Security (RLS)
- Enabled on all 23 tables and `storage.objects` (`receipts` bucket).
- Every record is scoped strictly to `auth.uid() = user_id` (`auth.uid() = id` on `profiles`).
- `transactions`, `payout_records`, `legacy_carries`, `legacy_adjustments`, `liability_payments`, and `audit_logs` disallow `DELETE` in RLS to preserve financial audit history.

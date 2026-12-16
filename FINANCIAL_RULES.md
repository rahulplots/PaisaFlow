# PaisaFlow — Financial Rules & Formulas

All monetary computations are executed in **integer paise** (`100 paise = ₹1.00`) to prevent IEEE-754 floating-point drift.

## 1. Four-Concept Liquidity Model (Legacy Carry Architecture)

| Concept | Formula / Source | Rules |
| :--- | :--- | :--- |
| **Actual Cash Balance** | `SUM(accounts.opening_balance_paise + posted_credits - posted_debits)` | Only `transactions` with `status = 'posted'` and `txn_date >= opening_balance_date` affect this balance. |
| **Legacy Carry** | `SUM(legacy_carries.outstanding_paise)` where `status = 'active'` | Historical debt is tracked independently. Never auto-deducted from Actual Cash Balance. |
| **Active Commitments** | `SUM(max(0, planned_amount_paise - fulfilled_amount_paise))` for `is_active = true AND status = 'active'` (+ savings goals with `reserve_from_safe_to_spend = true`) | Only user-activated obligations reduce Safe-to-Spend. |
| **Safe-to-Spend** | `Actual Cash Balance - Active Commitments` | Legacy Carry influences Safe-to-Spend only when the user creates an active repayment commitment. |

## 2. Debt Repayment & Write-Off Rules
- **Cash Repayment (`record_debt_repayment`):** Atomically creates **one** `transactions` row (`txn_type = 'repayment', direction = 'debit'`), **one** `liability_payments` row, decrements `outstanding_paise`, optionally fulfills linked `commitments`, and writes an `audit_logs` record.
- **Confirmed Write-Off / Adjustment (`adjust_legacy_carry`):** Atomically inserts into `legacy_adjustments` (requiring non-empty `reason`), updates `legacy_carries.outstanding_paise`, and logs to `audit_logs`. Never creates a cash transaction.
- **Duplicate Prevention:** Enforced via client-generated `idempotency_key` unique constraints and `SELECT ... FOR UPDATE` row locks.

## 3. Internal Transfers
- `create_internal_transfer` creates two linked rows (`transfer_out` debit on source, `transfer_in` credit on destination) sharing `transfer_group_id`.
- Total cash across all user accounts remains strictly invariant.

## 4. BigBasket / Gig-Work Salary & Payout Reconciliation
- **Daily Earnings (`daily_earnings`):** Accruals/estimates only. Never posted to `transactions`.
- **Expected Net Payout:**
  - `Gross = SUM(order_earnings_paise + other_earnings_paise)`
  - `Incentives = SUM(incentives_paise)`
  - `Other Deductions = fixed_deduction_paise + SUM(daily.deductions_paise)`
  - `TDS Base`:
    - `gross_plus_incentives`: `Gross + Incentives`
    - `gross_only`: `Gross`
    - `net_after_deductions`: `max(0, Gross + Incentives - Other Deductions)`
  - `TDS = round_half_up(TDS Base * tds_rate_bps / 10000)` (default `100 bps = 1.00%`, configurable)
  - `Expected Net Payout = max(0, Gross + Incentives - TDS - Other Deductions)`
- **Actual Payout Receipt (`record_payout_and_reconcile`):** Creates **one** `income` transaction + **one** `payout_records` row (`transaction_id UNIQUE`) and updates `salary_periods.status` (`partially_received`, `received`, or `reconciled`).

## 5. Voiding Rules
- Posted financial entries are never hard-deleted.
- `void_transaction` marks `status = 'voided'` with mandatory `void_reason`, reverses linked `liability_payments`, `payout_records`, or paired `transfer_group_id` leg atomically, and records an immutable `audit_logs` entry.

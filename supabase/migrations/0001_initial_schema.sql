-- PaisaFlow Migration 0001: Initial Relational Schema
-- Monetary convention: All money values are stored as BIGINT in paise (100 paise = ₹1.00).
-- Time convention: Financial calendar dates use DATE in user's local timezone; audit timestamps use TIMESTAMPTZ.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Shared trigger function to maintain updated_at timestamps
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. profiles
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'PaisaFlow User',
  currency_code text NOT NULL DEFAULT 'INR' CHECK (currency_code = 'INR'),
  locale text NOT NULL DEFAULT 'en-IN',
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.profiles IS 'User profile metadata and regional settings linked 1:1 with auth.users.';

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. user_preferences
CREATE TABLE public.user_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme text NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light', 'system')),
  accent_color text NOT NULL DEFAULT 'emerald' CHECK (accent_color IN ('emerald', 'teal', 'blue', 'amber', 'violet')),
  density text NOT NULL DEFAULT 'comfortable' CHECK (density IN ('comfortable', 'compact')),
  week_start_day text NOT NULL DEFAULT 'monday' CHECK (week_start_day IN ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')),
  default_date_range text NOT NULL DEFAULT 'this_week' CHECK (default_date_range IN ('today', 'this_week', 'this_month', 'last_30_days', 'this_year')),
  currency_format text NOT NULL DEFAULT 'indian_grouped' CHECK (currency_format IN ('indian_grouped', 'standard')),
  show_paise boolean NOT NULL DEFAULT true,
  default_tds_bps integer NOT NULL DEFAULT 100 CHECK (default_tds_bps >= 0 AND default_tds_bps <= 5000),
  default_tds_basis text NOT NULL DEFAULT 'gross_plus_incentives' CHECK (default_tds_basis IN ('gross_plus_incentives', 'gross_only', 'net_after_deductions')),
  reminder_settings jsonb NOT NULL DEFAULT '{"daily_log": false, "weekly_summary": false, "payment_due": true, "payout_expected": true, "budget_threshold": true, "low_balance": true, "low_balance_threshold_paise": 50000}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.user_preferences IS 'User customization for appearance, locale formatting, TDS calculation defaults, and optional reminders.';

CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. dashboard_preferences
CREATE TABLE public.dashboard_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  layout_preset text NOT NULL DEFAULT 'standard' CHECK (layout_preset IN ('standard', 'compact', 'cashflow_focus')),
  widgets jsonb NOT NULL DEFAULT '[
    {"id": "actual_balance", "visible": true, "order": 1, "chartType": "stat"},
    {"id": "safe_to_spend", "visible": true, "order": 2, "chartType": "stat"},
    {"id": "active_commitments", "visible": true, "order": 3, "chartType": "stat"},
    {"id": "legacy_outstanding", "visible": true, "order": 4, "chartType": "stat"},
    {"id": "income_vs_expense", "visible": true, "order": 5, "chartType": "bar"},
    {"id": "weekly_earnings", "visible": true, "order": 6, "chartType": "area"},
    {"id": "category_spending", "visible": true, "order": 7, "chartType": "donut"},
    {"id": "upcoming_payments", "visible": true, "order": 8, "chartType": "list"},
    {"id": "savings_progress", "visible": true, "order": 9, "chartType": "progress"}
  ]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.dashboard_preferences IS 'Persisted dashboard widget visibility, order, layout preset, and chart type settings.';

CREATE TRIGGER trg_dashboard_preferences_updated_at
  BEFORE UPDATE ON public.dashboard_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. accounts
CREATE TABLE public.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  account_type text NOT NULL DEFAULT 'bank' CHECK (account_type IN ('bank', 'cash', 'wallet', 'upi_linked')),
  institution_name text,
  account_number_last4 text CHECK (account_number_last4 IS NULL OR account_number_last4 ~ '^[0-9]{4}$'),
  opening_balance_paise bigint NOT NULL DEFAULT 0,
  opening_balance_date date NOT NULL DEFAULT CURRENT_DATE,
  is_default boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_accounts_user_name ON public.accounts (user_id, lower(name));
CREATE INDEX idx_accounts_user_archived ON public.accounts (user_id, is_archived);

COMMENT ON TABLE public.accounts IS 'Bank, cash, or wallet accounts. Actual balances are derived from opening_balance_paise + posted ledger entries.';

CREATE TRIGGER trg_accounts_updated_at
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. categories
CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  kind text NOT NULL CHECK (kind IN ('income', 'expense', 'repayment', 'transfer')),
  color_hex text NOT NULL DEFAULT '#10b981' CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  icon text NOT NULL DEFAULT 'tag',
  is_system boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_categories_user_name_kind ON public.categories (user_id, lower(name), kind);
CREATE INDEX idx_categories_user_kind ON public.categories (user_id, kind, is_archived);

COMMENT ON TABLE public.categories IS 'User-customizable income, expense, repayment, and transfer categories.';

CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. transactions (Posted Cash Ledger)
CREATE TABLE public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  txn_type text NOT NULL CHECK (txn_type IN ('income', 'expense', 'repayment', 'transfer_out', 'transfer_in', 'adjustment')),
  direction text NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  txn_date date NOT NULL DEFAULT CURRENT_DATE,
  description text NOT NULL DEFAULT '',
  notes text,
  payment_method text NOT NULL DEFAULT 'upi' CHECK (payment_method IN ('upi', 'bank_transfer', 'cash', 'debit_card', 'auto_debit', 'other')),
  reference_number text,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
  void_reason text,
  voided_at timestamptz,
  reverses_txn_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  transfer_group_id uuid,
  source_type text NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'payout_reconciliation', 'liability_repayment', 'legacy_repayment', 'savings_transfer', 'recurring', 'reconciliation', 'adjustment')),
  source_id uuid,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_transactions_direction_type CHECK (
    (txn_type IN ('income', 'transfer_in') AND direction = 'credit') OR
    (txn_type IN ('expense', 'repayment', 'transfer_out') AND direction = 'debit') OR
    (txn_type = 'adjustment')
  ),
  CONSTRAINT chk_transactions_void_metadata CHECK (
    (status = 'posted' AND voided_at IS NULL) OR
    (status = 'voided' AND voided_at IS NOT NULL AND void_reason IS NOT NULL AND length(trim(void_reason)) > 0)
  )
);

CREATE UNIQUE INDEX uq_transactions_user_idempotency ON public.transactions (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_transactions_user_date_status ON public.transactions (user_id, txn_date DESC, status);
CREATE INDEX idx_transactions_user_account_status ON public.transactions (user_id, account_id, status);
CREATE INDEX idx_transactions_user_category ON public.transactions (user_id, category_id);
CREATE INDEX idx_transactions_transfer_group ON public.transactions (transfer_group_id) WHERE transfer_group_id IS NOT NULL;

COMMENT ON TABLE public.transactions IS 'Actual posted cash ledger. Only status = posted rows affect Actual Cash Balance.';

CREATE TRIGGER trg_transactions_updated_at
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. account_reconciliations
CREATE TABLE public.account_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  reconciled_date date NOT NULL DEFAULT CURRENT_DATE,
  ledger_balance_paise bigint NOT NULL,
  statement_balance_paise bigint NOT NULL,
  discrepancy_paise bigint NOT NULL,
  adjustment_txn_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_reconciliations_user_account ON public.account_reconciliations (user_id, account_id, reconciled_date DESC);

COMMENT ON TABLE public.account_reconciliations IS 'Audit record comparing computed ledger balance against actual bank statement balance.';

-- 8. attachments
CREATE TABLE public.attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_attachments_transaction ON public.attachments (user_id, transaction_id);

COMMENT ON TABLE public.attachments IS 'Receipt and document attachment metadata stored in private Supabase Storage.';

-- 9. salary_periods
CREATE TABLE public.salary_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform_name text NOT NULL DEFAULT 'BigBasket' CHECK (length(trim(platform_name)) > 0),
  period_start date NOT NULL,
  period_end date NOT NULL,
  expected_payout_date date NOT NULL,
  tds_rate_bps integer NOT NULL DEFAULT 100 CHECK (tds_rate_bps >= 0 AND tds_rate_bps <= 5000),
  tds_basis text NOT NULL DEFAULT 'gross_plus_incentives' CHECK (tds_basis IN ('gross_plus_incentives', 'gross_only', 'net_after_deductions')),
  fixed_deduction_paise bigint NOT NULL DEFAULT 0 CHECK (fixed_deduction_paise >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'expected', 'partially_received', 'received', 'reconciled')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_salary_period_dates CHECK (period_end >= period_start)
);

CREATE UNIQUE INDEX uq_salary_periods_user_range ON public.salary_periods (user_id, platform_name, period_start, period_end);
CREATE INDEX idx_salary_periods_user_status ON public.salary_periods (user_id, status, expected_payout_date DESC);

COMMENT ON TABLE public.salary_periods IS 'Weekly gig-work payout cycles. Expected amounts do not affect Actual Cash Balance until reconciled via payout_records.';

CREATE TRIGGER trg_salary_periods_updated_at
  BEFORE UPDATE ON public.salary_periods
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 10. daily_earnings
CREATE TABLE public.daily_earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  salary_period_id uuid NOT NULL REFERENCES public.salary_periods(id) ON DELETE CASCADE,
  earning_date date NOT NULL,
  order_count integer NOT NULL DEFAULT 0 CHECK (order_count >= 0),
  order_earnings_paise bigint NOT NULL DEFAULT 0 CHECK (order_earnings_paise >= 0),
  incentives_paise bigint NOT NULL DEFAULT 0 CHECK (incentives_paise >= 0),
  other_earnings_paise bigint NOT NULL DEFAULT 0 CHECK (other_earnings_paise >= 0),
  deductions_paise bigint NOT NULL DEFAULT 0 CHECK (deductions_paise >= 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_daily_earnings_user_period_date ON public.daily_earnings (user_id, salary_period_id, earning_date);
CREATE INDEX idx_daily_earnings_user_date ON public.daily_earnings (user_id, earning_date DESC);

COMMENT ON TABLE public.daily_earnings IS 'Estimated daily gig-work earnings logged prior to bank settlement.';

CREATE TRIGGER trg_daily_earnings_updated_at
  BEFORE UPDATE ON public.daily_earnings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 11. payout_records
CREATE TABLE public.payout_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  salary_period_id uuid NOT NULL REFERENCES public.salary_periods(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE RESTRICT,
  received_date date NOT NULL,
  gross_received_paise bigint NOT NULL DEFAULT 0 CHECK (gross_received_paise >= 0),
  tds_withheld_paise bigint NOT NULL DEFAULT 0 CHECK (tds_withheld_paise >= 0),
  other_deductions_paise bigint NOT NULL DEFAULT 0 CHECK (other_deductions_paise >= 0),
  net_received_paise bigint NOT NULL CHECK (net_received_paise > 0),
  reference_number text,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
  idempotency_key text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_payout_records_user_idempotency ON public.payout_records (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_payout_records_period ON public.payout_records (user_id, salary_period_id, status);

COMMENT ON TABLE public.payout_records IS 'Actual received bank payouts reconciled against salary_periods and linked 1:1 to a posted income transaction.';

-- 12. legacy_carries
CREATE TABLE public.legacy_carries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  creditor_name text,
  category text NOT NULL DEFAULT 'historical_debt' CHECK (category IN ('historical_debt', 'pending_bill', 'personal_obligation', 'other')),
  initial_amount_paise bigint NOT NULL CHECK (initial_amount_paise > 0),
  outstanding_paise bigint NOT NULL CHECK (outstanding_paise >= 0),
  is_provisional boolean NOT NULL DEFAULT true,
  is_included_in_planning boolean NOT NULL DEFAULT false,
  incurred_before_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'written_off')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_legacy_carries_user_status ON public.legacy_carries (user_id, status);

COMMENT ON TABLE public.legacy_carries IS 'Historical debts/obligations tracked separately from Actual Cash Balance.';

CREATE TRIGGER trg_legacy_carries_updated_at
  BEFORE UPDATE ON public.legacy_carries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 13. legacy_adjustments
CREATE TABLE public.legacy_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  legacy_carry_id uuid NOT NULL REFERENCES public.legacy_carries(id) ON DELETE RESTRICT,
  adjustment_type text NOT NULL CHECK (adjustment_type IN ('increase', 'decrease', 'write_off', 'reclassification')),
  delta_paise bigint NOT NULL CHECK (delta_paise <> 0),
  previous_outstanding_paise bigint NOT NULL CHECK (previous_outstanding_paise >= 0),
  new_outstanding_paise bigint NOT NULL CHECK (new_outstanding_paise >= 0),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  confirmed_by_user boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_legacy_adjustments_carry ON public.legacy_adjustments (user_id, legacy_carry_id, created_at DESC);

COMMENT ON TABLE public.legacy_adjustments IS 'Audited non-cash adjustments and write-offs to legacy_carries. Never alters Actual Cash Balance.';

-- 14. liabilities
CREATE TABLE public.liabilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  category text NOT NULL DEFAULT 'emi' CHECK (category IN ('emi', 'personal_loan', 'credit_due', 'bill', 'other')),
  lender_name text,
  principal_paise bigint NOT NULL CHECK (principal_paise > 0),
  outstanding_paise bigint NOT NULL CHECK (outstanding_paise >= 0),
  emi_amount_paise bigint CHECK (emi_amount_paise IS NULL OR emi_amount_paise > 0),
  due_date date,
  priority integer NOT NULL DEFAULT 1 CHECK (priority >= 1),
  is_active_for_planning boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'written_off', 'paused')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_liabilities_user_status ON public.liabilities (user_id, status, due_date);

COMMENT ON TABLE public.liabilities IS 'Structured active debts, bike EMIs, and personal borrowings.';

CREATE TRIGGER trg_liabilities_updated_at
  BEFORE UPDATE ON public.liabilities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 15. liability_payments
CREATE TABLE public.liability_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('liability', 'legacy_carry')),
  liability_id uuid REFERENCES public.liabilities(id) ON DELETE RESTRICT,
  legacy_carry_id uuid REFERENCES public.legacy_carries(id) ON DELETE RESTRICT,
  transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
  idempotency_key text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_liability_payment_target CHECK (
    (target_type = 'liability' AND liability_id IS NOT NULL AND legacy_carry_id IS NULL) OR
    (target_type = 'legacy_carry' AND legacy_carry_id IS NOT NULL AND liability_id IS NULL)
  )
);

CREATE UNIQUE INDEX uq_liability_payments_user_idempotency ON public.liability_payments (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_liability_payments_targets ON public.liability_payments (user_id, target_type, status, payment_date DESC);

COMMENT ON TABLE public.liability_payments IS 'Single repayment link between one posted cash transaction and either a liability or legacy_carry.';

-- 16. commitments
CREATE TABLE public.commitments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  commitment_type text NOT NULL CHECK (commitment_type IN ('emi', 'legacy_repayment', 'liability_repayment', 'upcoming_bill', 'custom')),
  linked_liability_id uuid REFERENCES public.liabilities(id) ON DELETE SET NULL,
  linked_legacy_carry_id uuid REFERENCES public.legacy_carries(id) ON DELETE SET NULL,
  planned_amount_paise bigint NOT NULL CHECK (planned_amount_paise > 0),
  fulfilled_amount_paise bigint NOT NULL DEFAULT 0 CHECK (fulfilled_amount_paise >= 0),
  due_date date,
  is_active boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'fulfilled', 'cancelled')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_commitments_user_active ON public.commitments (user_id, is_active, status, due_date);

COMMENT ON TABLE public.commitments IS 'Explicitly reserved future obligations subtracted from Actual Cash Balance to compute Safe-to-Spend.';

CREATE TRIGGER trg_commitments_updated_at
  BEFORE UPDATE ON public.commitments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 17. budgets
CREATE TABLE public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  period_type text NOT NULL CHECK (period_type IN ('weekly', 'monthly', 'custom_envelope')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  total_limit_paise bigint NOT NULL CHECK (total_limit_paise > 0),
  alert_threshold_pct integer NOT NULL DEFAULT 80 CHECK (alert_threshold_pct >= 1 AND alert_threshold_pct <= 100),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_budget_dates CHECK (end_date >= start_date)
);

CREATE INDEX idx_budgets_user_active ON public.budgets (user_id, is_active, start_date, end_date);

COMMENT ON TABLE public.budgets IS 'Weekly, monthly, and custom envelope spending budgets.';

CREATE TRIGGER trg_budgets_updated_at
  BEFORE UPDATE ON public.budgets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 18. budget_categories
CREATE TABLE public.budget_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  budget_id uuid NOT NULL REFERENCES public.budgets(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  allocated_paise bigint NOT NULL DEFAULT 0 CHECK (allocated_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_budget_categories_pair ON public.budget_categories (budget_id, category_id);

COMMENT ON TABLE public.budget_categories IS 'Category-level spending limits inside a budget.';

CREATE TRIGGER trg_budget_categories_updated_at
  BEFORE UPDATE ON public.budget_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 19. savings_goals
CREATE TABLE public.savings_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  goal_type text NOT NULL DEFAULT 'emergency_fund' CHECK (goal_type IN ('emergency_fund', 'bike_maintenance', 'debt_buffer', 'general')),
  target_amount_paise bigint NOT NULL CHECK (target_amount_paise > 0),
  current_amount_paise bigint NOT NULL DEFAULT 0 CHECK (current_amount_paise >= 0),
  target_date date,
  linked_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  reserve_from_safe_to_spend boolean NOT NULL DEFAULT false,
  priority integer NOT NULL DEFAULT 1 CHECK (priority >= 1),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_savings_goals_user_status ON public.savings_goals (user_id, status);

COMMENT ON TABLE public.savings_goals IS 'Targeted savings goals and emergency fund tracking.';

CREATE TRIGGER trg_savings_goals_updated_at
  BEFORE UPDATE ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 20. savings_contributions
CREATE TABLE public.savings_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  savings_goal_id uuid NOT NULL REFERENCES public.savings_goals(id) ON DELETE CASCADE,
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  contribution_type text NOT NULL DEFAULT 'allocation' CHECK (contribution_type IN ('deposit', 'withdrawal', 'allocation')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  contribution_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_savings_contributions_goal ON public.savings_contributions (user_id, savings_goal_id, contribution_date DESC);

COMMENT ON TABLE public.savings_contributions IS 'Individual deposits, withdrawals, or ledger allocations for savings_goals.';

-- 21. recurring_rules
CREATE TABLE public.recurring_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  txn_type text NOT NULL CHECK (txn_type IN ('income', 'expense', 'repayment')),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  frequency text NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
  interval_count integer NOT NULL DEFAULT 1 CHECK (interval_count > 0),
  next_run_date date NOT NULL,
  end_date date,
  auto_create_reminder boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_recurring_rules_user_active ON public.recurring_rules (user_id, is_active, next_run_date);

COMMENT ON TABLE public.recurring_rules IS 'User-configured recurring financial transaction and reminder templates.';

CREATE TRIGGER trg_recurring_rules_updated_at
  BEFORE UPDATE ON public.recurring_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 22. reminders
CREATE TABLE public.reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  reminder_type text NOT NULL DEFAULT 'custom' CHECK (reminder_type IN ('emi_due', 'repayment_due', 'payout_expected', 'budget_review', 'recurring_expense', 'daily_log', 'custom')),
  due_at timestamptz NOT NULL,
  amount_paise bigint CHECK (amount_paise IS NULL OR amount_paise >= 0),
  linked_entity_type text,
  linked_entity_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled', 'snoozed')),
  completed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_reminders_user_due_status ON public.reminders (user_id, status, due_at);

COMMENT ON TABLE public.reminders IS 'Calendar financial events, EMI alerts, payout checks, and custom reminders.';

CREATE TRIGGER trg_reminders_updated_at
  BEFORE UPDATE ON public.reminders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 23. audit_logs
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entity_table text NOT NULL,
  entity_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create', 'update', 'void', 'reverse', 'reconcile', 'write_off', 'adjust', 'delete')),
  before_state jsonb,
  after_state jsonb,
  reason text,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_user_entity ON public.audit_logs (user_id, entity_table, entity_id, created_at DESC);

COMMENT ON TABLE public.audit_logs IS 'Append-only audit trail for financial mutations, adjustments, voids, and reconciliations.';

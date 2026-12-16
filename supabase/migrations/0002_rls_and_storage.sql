-- PaisaFlow Migration 0002: Row Level Security (RLS) & Private Receipt Storage
-- Ensures strict per-user isolation across all 23 tables and Storage objects.

-- Enable RLS on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_earnings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legacy_carries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legacy_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liability_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commitments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. profiles (keyed by id = auth.uid())
CREATE POLICY profiles_select_own ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY profiles_insert_own ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- 2. user_preferences
CREATE POLICY user_preferences_select_own ON public.user_preferences FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY user_preferences_insert_own ON public.user_preferences FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY user_preferences_update_own ON public.user_preferences FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 3. dashboard_preferences
CREATE POLICY dashboard_preferences_select_own ON public.dashboard_preferences FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY dashboard_preferences_insert_own ON public.dashboard_preferences FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY dashboard_preferences_update_own ON public.dashboard_preferences FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 4. accounts
CREATE POLICY accounts_all_own ON public.accounts FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 5. categories
CREATE POLICY categories_all_own ON public.categories FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 6. transactions (No DELETE policy: posted ledger entries must be voided, never hard-deleted)
CREATE POLICY transactions_select_own ON public.transactions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY transactions_insert_own ON public.transactions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY transactions_update_own ON public.transactions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 7. account_reconciliations (append + read)
CREATE POLICY account_reconciliations_select_own ON public.account_reconciliations FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY account_reconciliations_insert_own ON public.account_reconciliations FOR INSERT WITH CHECK (auth.uid() = user_id);

-- 8. attachments
CREATE POLICY attachments_all_own ON public.attachments FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 9. salary_periods
CREATE POLICY salary_periods_all_own ON public.salary_periods FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 10. daily_earnings
CREATE POLICY daily_earnings_all_own ON public.daily_earnings FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 11. payout_records (No DELETE policy: preserve reconciliation history)
CREATE POLICY payout_records_select_own ON public.payout_records FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY payout_records_insert_own ON public.payout_records FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY payout_records_update_own ON public.payout_records FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 12. legacy_carries (No DELETE policy: historical debts must be settled or explicitly written off with audit record)
CREATE POLICY legacy_carries_select_own ON public.legacy_carries FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY legacy_carries_insert_own ON public.legacy_carries FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY legacy_carries_update_own ON public.legacy_carries FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 13. legacy_adjustments (Append-only)
CREATE POLICY legacy_adjustments_select_own ON public.legacy_adjustments FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY legacy_adjustments_insert_own ON public.legacy_adjustments FOR INSERT WITH CHECK (auth.uid() = user_id);

-- 14. liabilities
CREATE POLICY liabilities_select_own ON public.liabilities FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY liabilities_insert_own ON public.liabilities FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY liabilities_update_own ON public.liabilities FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 15. liability_payments (No DELETE policy: preserve repayment audit)
CREATE POLICY liability_payments_select_own ON public.liability_payments FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY liability_payments_insert_own ON public.liability_payments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY liability_payments_update_own ON public.liability_payments FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 16. commitments
CREATE POLICY commitments_all_own ON public.commitments FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 17. budgets
CREATE POLICY budgets_all_own ON public.budgets FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 18. budget_categories
CREATE POLICY budget_categories_all_own ON public.budget_categories FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 19. savings_goals
CREATE POLICY savings_goals_all_own ON public.savings_goals FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 20. savings_contributions
CREATE POLICY savings_contributions_all_own ON public.savings_contributions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 21. recurring_rules
CREATE POLICY recurring_rules_all_own ON public.recurring_rules FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 22. reminders
CREATE POLICY reminders_all_own ON public.reminders FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 23. audit_logs (Strictly append-only: SELECT and INSERT only; never UPDATE or DELETE)
CREATE POLICY audit_logs_select_own ON public.audit_logs FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY audit_logs_insert_own ON public.audit_logs FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Private Storage bucket for receipts & attachments
INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY receipts_select_own ON storage.objects
  FOR SELECT USING (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY receipts_insert_own ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY receipts_update_own ON storage.objects
  FOR UPDATE USING (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY receipts_delete_own ON storage.objects
  FOR DELETE USING (bucket_id = 'receipts' AND (storage.foldername(name))[1] = auth.uid()::text);

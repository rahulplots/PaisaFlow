-- PaisaFlow Migration 0005: Workspace Fresh-Start Reset & Self-Service Account Deletion
-- Enables a logged-in user to either:
--   1. Reset all financial data for a clean Fresh Start (keeping login & preferences)
--   2. Permanently delete their own PaisaFlow account (auth.users + all 23 tables)
-- Both functions execute atomically in strict FK-safe order to respect ON DELETE RESTRICT constraints.

CREATE OR REPLACE FUNCTION public._purge_user_financial_records(
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Delete dependent records in strict FK-safe order before parent ledger/account tables
  DELETE FROM public.attachments WHERE user_id = p_user_id;
  DELETE FROM public.account_reconciliations WHERE user_id = p_user_id;
  DELETE FROM public.liability_payments WHERE user_id = p_user_id;
  DELETE FROM public.legacy_adjustments WHERE user_id = p_user_id;
  DELETE FROM public.payout_records WHERE user_id = p_user_id;
  DELETE FROM public.savings_contributions WHERE user_id = p_user_id;
  DELETE FROM public.budget_categories WHERE user_id = p_user_id;
  DELETE FROM public.commitments WHERE user_id = p_user_id;
  DELETE FROM public.daily_earnings WHERE user_id = p_user_id;
  DELETE FROM public.recurring_rules WHERE user_id = p_user_id;
  DELETE FROM public.reminders WHERE user_id = p_user_id;
  DELETE FROM public.transactions WHERE user_id = p_user_id;
  DELETE FROM public.salary_periods WHERE user_id = p_user_id;
  DELETE FROM public.legacy_carries WHERE user_id = p_user_id;
  DELETE FROM public.liabilities WHERE user_id = p_user_id;
  DELETE FROM public.budgets WHERE user_id = p_user_id;
  DELETE FROM public.savings_goals WHERE user_id = p_user_id;
  DELETE FROM public.accounts WHERE user_id = p_user_id;
  DELETE FROM public.categories WHERE user_id = p_user_id;
  DELETE FROM public.audit_logs WHERE user_id = p_user_id;
END;
$$;

-- Never allow direct RPC invocation of internal purge helper
REVOKE ALL ON FUNCTION public._purge_user_financial_records(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.reset_user_financial_data(
  p_confirmation text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_confirmation IS DISTINCT FROM 'FRESH START' THEN
    RAISE EXCEPTION 'Confirmation text must match FRESH START';
  END IF;

  PERFORM public._purge_user_financial_records(v_user_id);

  -- Re-seed default starter categories for immediate Fresh Start onboarding
  INSERT INTO public.categories (user_id, name, kind, color_hex, icon, is_system, sort_order)
  VALUES
    (v_user_id, 'Weekly Payout', 'income', '#10b981', 'wallet', true, 1),
    (v_user_id, 'Delivery Incentives', 'income', '#14b8a6', 'award', true, 2),
    (v_user_id, 'Other Income', 'income', '#22c55e', 'plus-circle', true, 3),
    (v_user_id, 'Fuel', 'expense', '#f59e0b', 'fuel', true, 10),
    (v_user_id, 'Bike Maintenance', 'expense', '#ef4444', 'wrench', true, 11),
    (v_user_id, 'Food & Tea', 'expense', '#f97316', 'utensils', true, 12),
    (v_user_id, 'Mobile & Data', 'expense', '#3b82f6', 'smartphone', true, 13),
    (v_user_id, 'Groceries & Essentials', 'expense', '#8b5cf6', 'shopping-bag', true, 14),
    (v_user_id, 'Bills & Utilities', 'expense', '#ec4899', 'receipt', true, 15),
    (v_user_id, 'Personal & Misc', 'expense', '#64748b', 'tag', true, 16),
    (v_user_id, 'Debt Repayment', 'repayment', '#06b6d4', 'landmark', true, 20),
    (v_user_id, 'EMI Payment', 'repayment', '#0ea5e9', 'calendar-clock', true, 21),
    (v_user_id, 'Internal Transfer', 'transfer', '#94a3b8', 'arrow-left-right', true, 30)
  ON CONFLICT DO NOTHING;

  -- Return user to onboarding wizard cleanly
  UPDATE public.profiles
  SET onboarding_completed = false
  WHERE id = v_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_own_user_account(
  p_confirmation text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_confirmation IS DISTINCT FROM 'DELETE ACCOUNT' THEN
    RAISE EXCEPTION 'Confirmation text must match DELETE ACCOUNT';
  END IF;

  PERFORM public._purge_user_financial_records(v_user_id);

  DELETE FROM public.dashboard_preferences WHERE user_id = v_user_id;
  DELETE FROM public.user_preferences WHERE user_id = v_user_id;
  DELETE FROM public.profiles WHERE id = v_user_id;

  -- Delete the Supabase Auth user record permanently
  DELETE FROM auth.users WHERE id = v_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.reset_user_financial_data(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_own_user_account(text) TO authenticated;

NOTIFY pgrst, 'reload schema';

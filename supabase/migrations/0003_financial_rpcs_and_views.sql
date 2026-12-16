-- PaisaFlow Migration 0003: Views, Onboarding Seed Trigger & Atomic Financial RPCs

-- 1. Derived Account Balances View (respects RLS via security_invoker)
CREATE OR REPLACE VIEW public.account_balances_v
WITH (security_invoker = true) AS
SELECT
  a.id AS account_id,
  a.user_id,
  a.name,
  a.account_type,
  a.opening_balance_paise,
  a.opening_balance_date,
  a.is_default,
  a.is_archived,
  COALESCE(SUM(CASE WHEN t.status = 'posted' AND t.direction = 'credit' THEN t.amount_paise ELSE 0 END), 0)::bigint AS posted_credits_paise,
  COALESCE(SUM(CASE WHEN t.status = 'posted' AND t.direction = 'debit' THEN t.amount_paise ELSE 0 END), 0)::bigint AS posted_debits_paise,
  (
    a.opening_balance_paise
    + COALESCE(SUM(CASE WHEN t.status = 'posted' AND t.direction = 'credit' THEN t.amount_paise ELSE 0 END), 0)
    - COALESCE(SUM(CASE WHEN t.status = 'posted' AND t.direction = 'debit' THEN t.amount_paise ELSE 0 END), 0)
  )::bigint AS current_balance_paise
FROM public.accounts a
LEFT JOIN public.transactions t
  ON t.account_id = a.id
  AND t.user_id = a.user_id
  AND t.txn_date >= a.opening_balance_date
GROUP BY a.id;

-- 2. Automatic User Bootstrap Trigger (creates profile, preferences, and starter categories ONLY—never fake balances/transactions)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''), split_part(NEW.email, '@', 1), 'PaisaFlow User'))
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.dashboard_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  -- Starter categories (non-financial taxonomy only; fully editable by user)
  INSERT INTO public.categories (user_id, name, kind, color_hex, icon, is_system, sort_order)
  VALUES
    (NEW.id, 'Weekly Payout', 'income', '#10b981', 'wallet', true, 1),
    (NEW.id, 'Delivery Incentives', 'income', '#14b8a6', 'award', true, 2),
    (NEW.id, 'Other Income', 'income', '#22c55e', 'plus-circle', true, 3),
    (NEW.id, 'Fuel', 'expense', '#f59e0b', 'fuel', true, 10),
    (NEW.id, 'Bike Maintenance', 'expense', '#ef4444', 'wrench', true, 11),
    (NEW.id, 'Food & Tea', 'expense', '#f97316', 'utensils', true, 12),
    (NEW.id, 'Mobile & Data', 'expense', '#3b82f6', 'smartphone', true, 13),
    (NEW.id, 'Groceries & Essentials', 'expense', '#8b5cf6', 'shopping-bag', true, 14),
    (NEW.id, 'Bills & Utilities', 'expense', '#ec4899', 'receipt', true, 15),
    (NEW.id, 'Personal & Misc', 'expense', '#64748b', 'tag', true, 16),
    (NEW.id, 'Debt Repayment', 'repayment', '#06b6d4', 'landmark', true, 20),
    (NEW.id, 'EMI Payment', 'repayment', '#0ea5e9', 'calendar-clock', true, 21),
    (NEW.id, 'Internal Transfer', 'transfer', '#94a3b8', 'arrow-left-right', true, 30)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3. Atomic RPC: Create Posted Transaction with Idempotency & Audit Log
CREATE OR REPLACE FUNCTION public.create_transaction_entry(
  p_account_id uuid,
  p_category_id uuid,
  p_txn_type text,
  p_direction text,
  p_amount_paise bigint,
  p_txn_date date,
  p_description text,
  p_notes text DEFAULT NULL,
  p_payment_method text DEFAULT 'upi',
  p_reference_number text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_existing public.transactions;
  v_created public.transactions;
  v_account_owner uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero paise';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.transactions
    WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT user_id INTO v_account_owner
  FROM public.accounts
  WHERE id = p_account_id
  FOR UPDATE;

  IF NOT FOUND OR v_account_owner <> v_user_id THEN
    RAISE EXCEPTION 'Account not found or access denied';
  END IF;

  INSERT INTO public.transactions (
    user_id, account_id, category_id, txn_type, direction, amount_paise,
    txn_date, description, notes, payment_method, reference_number,
    status, source_type, idempotency_key
  )
  VALUES (
    v_user_id, p_account_id, p_category_id, p_txn_type, p_direction, p_amount_paise,
    COALESCE(p_txn_date, CURRENT_DATE), COALESCE(p_description, ''), p_notes,
    COALESCE(p_payment_method, 'upi'), p_reference_number,
    'posted', 'manual', p_idempotency_key
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (user_id, entity_table, entity_id, action, after_state, request_id)
  VALUES (v_user_id, 'transactions', v_created.id, 'create', to_jsonb(v_created), p_idempotency_key);

  RETURN v_created;
END;
$$;

-- 4. Atomic RPC: Internal Transfer Between User Accounts (Cash Total Invariant)
CREATE OR REPLACE FUNCTION public.create_internal_transfer(
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount_paise bigint,
  p_txn_date date,
  p_description text DEFAULT 'Internal Transfer',
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_group_id uuid := gen_random_uuid();
  v_existing_group uuid;
  v_first_lock uuid;
  v_second_lock uuid;
  v_from_owner uuid;
  v_to_owner uuid;
  v_transfer_cat_id uuid;
  v_out_txn public.transactions;
  v_in_txn public.transactions;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_from_account_id = p_to_account_id THEN
    RAISE EXCEPTION 'Source and destination accounts must differ';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Transfer amount must be greater than zero paise';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT transfer_group_id INTO v_existing_group
    FROM public.transactions
    WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key || ':out';
    IF FOUND AND v_existing_group IS NOT NULL THEN
      RETURN v_existing_group;
    END IF;
  END IF;

  -- Deterministic lock ordering prevents deadlocks under concurrent transfers
  v_first_lock := LEAST(p_from_account_id, p_to_account_id);
  v_second_lock := GREATEST(p_from_account_id, p_to_account_id);
  PERFORM 1 FROM public.accounts WHERE id = v_first_lock FOR UPDATE;
  PERFORM 1 FROM public.accounts WHERE id = v_second_lock FOR UPDATE;

  SELECT user_id INTO v_from_owner FROM public.accounts WHERE id = p_from_account_id;
  SELECT user_id INTO v_to_owner FROM public.accounts WHERE id = p_to_account_id;

  IF v_from_owner IS DISTINCT FROM v_user_id OR v_to_owner IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'One or both accounts do not belong to current user';
  END IF;

  SELECT id INTO v_transfer_cat_id
  FROM public.categories
  WHERE user_id = v_user_id AND kind = 'transfer'
  ORDER BY sort_order ASC
  LIMIT 1;

  INSERT INTO public.transactions (
    user_id, account_id, category_id, txn_type, direction, amount_paise,
    txn_date, description, notes, payment_method, status,
    transfer_group_id, source_type, idempotency_key
  )
  VALUES (
    v_user_id, p_from_account_id, v_transfer_cat_id, 'transfer_out', 'debit', p_amount_paise,
    COALESCE(p_txn_date, CURRENT_DATE), COALESCE(p_description, 'Internal Transfer'), p_notes, 'bank_transfer', 'posted',
    v_group_id, 'manual', CASE WHEN p_idempotency_key IS NOT NULL THEN p_idempotency_key || ':out' ELSE NULL END
  )
  RETURNING * INTO v_out_txn;

  INSERT INTO public.transactions (
    user_id, account_id, category_id, txn_type, direction, amount_paise,
    txn_date, description, notes, payment_method, status,
    transfer_group_id, source_type, idempotency_key
  )
  VALUES (
    v_user_id, p_to_account_id, v_transfer_cat_id, 'transfer_in', 'credit', p_amount_paise,
    COALESCE(p_txn_date, CURRENT_DATE), COALESCE(p_description, 'Internal Transfer'), p_notes, 'bank_transfer', 'posted',
    v_group_id, 'manual', CASE WHEN p_idempotency_key IS NOT NULL THEN p_idempotency_key || ':in' ELSE NULL END
  )
  RETURNING * INTO v_in_txn;

  INSERT INTO public.audit_logs (user_id, entity_table, entity_id, action, after_state, request_id)
  VALUES (
    v_user_id, 'transactions', v_out_txn.id, 'create',
    jsonb_build_object('transfer_group_id', v_group_id, 'out_txn_id', v_out_txn.id, 'in_txn_id', v_in_txn.id, 'amount_paise', p_amount_paise),
    p_idempotency_key
  );

  RETURN v_group_id;
END;
$$;

-- 5. Atomic RPC: Debt / Legacy Carry Repayment (Single linked transaction + outstanding decrement)
CREATE OR REPLACE FUNCTION public.record_debt_repayment(
  p_target_type text,
  p_target_id uuid,
  p_account_id uuid,
  p_amount_paise bigint,
  p_payment_date date,
  p_commitment_id uuid DEFAULT NULL,
  p_payment_method text DEFAULT 'upi',
  p_reference_number text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.liability_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_existing public.liability_payments;
  v_payment public.liability_payments;
  v_txn public.transactions;
  v_account_owner uuid;
  v_outstanding bigint;
  v_title text;
  v_new_outstanding bigint;
  v_repay_cat_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_target_type NOT IN ('liability', 'legacy_carry') THEN
    RAISE EXCEPTION 'Invalid repayment target type: %', p_target_type;
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Repayment amount must be positive';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.liability_payments
    WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT user_id INTO v_account_owner FROM public.accounts WHERE id = p_account_id FOR UPDATE;
  IF v_account_owner IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Account not found or access denied';
  END IF;

  IF p_target_type = 'legacy_carry' THEN
    SELECT outstanding_paise, title INTO v_outstanding, v_title
    FROM public.legacy_carries
    WHERE id = p_target_id AND user_id = v_user_id
    FOR UPDATE;
  ELSE
    SELECT outstanding_paise, title INTO v_outstanding, v_title
    FROM public.liabilities
    WHERE id = p_target_id AND user_id = v_user_id
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target debt record not found';
  END IF;

  IF p_amount_paise > v_outstanding THEN
    RAISE EXCEPTION 'Repayment (% paise) exceeds remaining outstanding (% paise)', p_amount_paise, v_outstanding;
  END IF;

  SELECT id INTO v_repay_cat_id
  FROM public.categories
  WHERE user_id = v_user_id AND kind = 'repayment'
  ORDER BY sort_order ASC
  LIMIT 1;

  INSERT INTO public.transactions (
    user_id, account_id, category_id, txn_type, direction, amount_paise,
    txn_date, description, notes, payment_method, reference_number, status,
    source_type, source_id, idempotency_key
  )
  VALUES (
    v_user_id, p_account_id, v_repay_cat_id, 'repayment', 'debit', p_amount_paise,
    COALESCE(p_payment_date, CURRENT_DATE),
    'Repayment: ' || v_title,
    p_notes,
    COALESCE(p_payment_method, 'upi'),
    p_reference_number,
    'posted',
    CASE WHEN p_target_type = 'legacy_carry' THEN 'legacy_repayment' ELSE 'liability_repayment' END,
    p_target_id,
    CASE WHEN p_idempotency_key IS NOT NULL THEN 'repay_txn:' || p_idempotency_key ELSE NULL END
  )
  RETURNING * INTO v_txn;

  INSERT INTO public.liability_payments (
    user_id, target_type,
    liability_id, legacy_carry_id,
    transaction_id, account_id, amount_paise, payment_date,
    status, idempotency_key, notes
  )
  VALUES (
    v_user_id, p_target_type,
    CASE WHEN p_target_type = 'liability' THEN p_target_id ELSE NULL END,
    CASE WHEN p_target_type = 'legacy_carry' THEN p_target_id ELSE NULL END,
    v_txn.id, p_account_id, p_amount_paise, COALESCE(p_payment_date, CURRENT_DATE),
    'posted', p_idempotency_key, p_notes
  )
  RETURNING * INTO v_payment;

  v_new_outstanding := v_outstanding - p_amount_paise;

  IF p_target_type = 'legacy_carry' THEN
    UPDATE public.legacy_carries
    SET outstanding_paise = v_new_outstanding,
        status = CASE WHEN v_new_outstanding = 0 THEN 'settled' ELSE 'active' END
    WHERE id = p_target_id;
  ELSE
    UPDATE public.liabilities
    SET outstanding_paise = v_new_outstanding,
        status = CASE WHEN v_new_outstanding = 0 THEN 'settled' ELSE 'active' END
    WHERE id = p_target_id;
  END IF;

  IF p_commitment_id IS NOT NULL THEN
    UPDATE public.commitments
    SET fulfilled_amount_paise = fulfilled_amount_paise + p_amount_paise,
        status = CASE WHEN fulfilled_amount_paise + p_amount_paise >= planned_amount_paise THEN 'fulfilled' ELSE status END,
        is_active = CASE WHEN fulfilled_amount_paise + p_amount_paise >= planned_amount_paise THEN false ELSE is_active END
    WHERE id = p_commitment_id AND user_id = v_user_id;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_table, entity_id, action, before_state, after_state, reason, request_id)
  VALUES (
    v_user_id,
    CASE WHEN p_target_type = 'legacy_carry' THEN 'legacy_carries' ELSE 'liabilities' END,
    p_target_id,
    'create',
    jsonb_build_object('outstanding_paise', v_outstanding),
    jsonb_build_object('outstanding_paise', v_new_outstanding, 'payment_id', v_payment.id, 'transaction_id', v_txn.id),
    COALESCE(p_notes, 'Debt repayment posted'),
    p_idempotency_key
  );

  RETURN v_payment;
END;
$$;

-- 6. Atomic RPC: Non-Cash Legacy Carry Adjustment / Confirmed Write-Off
CREATE OR REPLACE FUNCTION public.adjust_legacy_carry(
  p_legacy_carry_id uuid,
  p_adjustment_type text,
  p_delta_paise bigint,
  p_reason text
)
RETURNS public.legacy_adjustments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_carry public.legacy_carries;
  v_new_outstanding bigint;
  v_adj public.legacy_adjustments;
  v_new_status text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A non-empty reason is required for every legacy carry adjustment';
  END IF;

  IF p_delta_paise IS NULL OR p_delta_paise = 0 THEN
    RAISE EXCEPTION 'Adjustment delta cannot be zero';
  END IF;

  SELECT * INTO v_carry
  FROM public.legacy_carries
  WHERE id = p_legacy_carry_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Legacy carry record not found';
  END IF;

  v_new_outstanding := v_carry.outstanding_paise + p_delta_paise;
  IF v_new_outstanding < 0 THEN
    RAISE EXCEPTION 'Adjustment would result in negative legacy outstanding';
  END IF;

  v_new_status := CASE
    WHEN p_adjustment_type = 'write_off' AND v_new_outstanding = 0 THEN 'written_off'
    WHEN v_new_outstanding = 0 THEN 'settled'
    ELSE 'active'
  END;

  INSERT INTO public.legacy_adjustments (
    user_id, legacy_carry_id, adjustment_type, delta_paise,
    previous_outstanding_paise, new_outstanding_paise, reason, confirmed_by_user
  )
  VALUES (
    v_user_id, p_legacy_carry_id, p_adjustment_type, p_delta_paise,
    v_carry.outstanding_paise, v_new_outstanding, trim(p_reason), true
  )
  RETURNING * INTO v_adj;

  UPDATE public.legacy_carries
  SET outstanding_paise = v_new_outstanding,
      status = v_new_status
  WHERE id = p_legacy_carry_id;

  INSERT INTO public.audit_logs (user_id, entity_table, entity_id, action, before_state, after_state, reason)
  VALUES (
    v_user_id, 'legacy_carries', p_legacy_carry_id,
    CASE WHEN p_adjustment_type = 'write_off' THEN 'write_off' ELSE 'adjust' END,
    jsonb_build_object('outstanding_paise', v_carry.outstanding_paise, 'status', v_carry.status),
    jsonb_build_object('outstanding_paise', v_new_outstanding, 'status', v_new_status, 'adjustment_id', v_adj.id),
    trim(p_reason)
  );

  RETURN v_adj;
END;
$$;

-- 7. Atomic RPC: Record Actual Payout & Reconcile Salary Period
CREATE OR REPLACE FUNCTION public.record_payout_and_reconcile(
  p_salary_period_id uuid,
  p_account_id uuid,
  p_received_date date,
  p_gross_received_paise bigint,
  p_tds_withheld_paise bigint,
  p_other_deductions_paise bigint,
  p_net_received_paise bigint,
  p_mark_reconciled boolean DEFAULT false,
  p_reference_number text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.payout_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_existing public.payout_records;
  v_period public.salary_periods;
  v_account_owner uuid;
  v_payout_cat_id uuid;
  v_txn public.transactions;
  v_payout public.payout_records;
  v_total_received bigint;
  v_expected_gross bigint;
  v_expected_incentives bigint;
  v_expected_other_ded bigint;
  v_tds_base bigint;
  v_expected_tds bigint;
  v_expected_net bigint;
  v_new_status text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_net_received_paise IS NULL OR p_net_received_paise <= 0 THEN
    RAISE EXCEPTION 'Net received payout must be positive';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.payout_records
    WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT * INTO v_period FROM public.salary_periods WHERE id = p_salary_period_id AND user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Salary period not found';
  END IF;

  SELECT user_id INTO v_account_owner FROM public.accounts WHERE id = p_account_id FOR UPDATE;
  IF v_account_owner IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Account not found or access denied';
  END IF;

  SELECT id INTO v_payout_cat_id
  FROM public.categories
  WHERE user_id = v_user_id AND kind = 'income'
  ORDER BY sort_order ASC
  LIMIT 1;

  INSERT INTO public.transactions (
    user_id, account_id, category_id, txn_type, direction, amount_paise,
    txn_date, description, notes, payment_method, reference_number, status,
    source_type, source_id, idempotency_key
  )
  VALUES (
    v_user_id, p_account_id, v_payout_cat_id, 'income', 'credit', p_net_received_paise,
    COALESCE(p_received_date, CURRENT_DATE),
    v_period.platform_name || ' Payout (' || v_period.period_start::text || ' to ' || v_period.period_end::text || ')',
    p_notes,
    'bank_transfer',
    p_reference_number,
    'posted',
    'payout_reconciliation',
    p_salary_period_id,
    CASE WHEN p_idempotency_key IS NOT NULL THEN 'payout_txn:' || p_idempotency_key ELSE NULL END
  )
  RETURNING * INTO v_txn;

  INSERT INTO public.payout_records (
    user_id, salary_period_id, account_id, transaction_id, received_date,
    gross_received_paise, tds_withheld_paise, other_deductions_paise, net_received_paise,
    reference_number, status, idempotency_key, notes
  )
  VALUES (
    v_user_id, p_salary_period_id, p_account_id, v_txn.id, COALESCE(p_received_date, CURRENT_DATE),
    GREATEST(0, COALESCE(p_gross_received_paise, 0)),
    GREATEST(0, COALESCE(p_tds_withheld_paise, 0)),
    GREATEST(0, COALESCE(p_other_deductions_paise, 0)),
    p_net_received_paise,
    p_reference_number,
    'posted',
    p_idempotency_key,
    p_notes
  )
  RETURNING * INTO v_payout;

  -- Compute expected net from daily_earnings for status transition
  SELECT
    COALESCE(SUM(order_earnings_paise + other_earnings_paise), 0),
    COALESCE(SUM(incentives_paise), 0),
    COALESCE(SUM(deductions_paise), 0)
  INTO v_expected_gross, v_expected_incentives, v_expected_other_ded
  FROM public.daily_earnings
  WHERE salary_period_id = p_salary_period_id AND user_id = v_user_id;

  v_expected_other_ded := v_expected_other_ded + v_period.fixed_deduction_paise;
  v_tds_base := CASE v_period.tds_basis
    WHEN 'gross_only' THEN v_expected_gross
    WHEN 'net_after_deductions' THEN GREATEST(0, v_expected_gross + v_expected_incentives - v_expected_other_ded)
    ELSE v_expected_gross + v_expected_incentives
  END;
  v_expected_tds := (v_tds_base * v_period.tds_rate_bps + 5000) / 10000;
  v_expected_net := GREATEST(0, v_expected_gross + v_expected_incentives - v_expected_tds - v_expected_other_ded);

  SELECT COALESCE(SUM(net_received_paise), 0)
  INTO v_total_received
  FROM public.payout_records
  WHERE salary_period_id = p_salary_period_id AND user_id = v_user_id AND status = 'posted';

  v_new_status := CASE
    WHEN p_mark_reconciled THEN 'reconciled'
    WHEN v_expected_net > 0 AND v_total_received < v_expected_net THEN 'partially_received'
    ELSE 'received'
  END;

  UPDATE public.salary_periods SET status = v_new_status WHERE id = p_salary_period_id;

  INSERT INTO public.audit_logs (user_id, entity_table, entity_id, action, after_state, reason, request_id)
  VALUES (
    v_user_id, 'salary_periods', p_salary_period_id, 'reconcile',
    jsonb_build_object('payout_record_id', v_payout.id, 'transaction_id', v_txn.id, 'net_received_paise', p_net_received_paise, 'status', v_new_status),
    COALESCE(p_notes, 'Payout reconciled'),
    p_idempotency_key
  );

  RETURN v_payout;
END;
$$;

-- 8. Atomic RPC: Void Transaction (Safely reverses linked repayments, payouts, or transfer pairs)
CREATE OR REPLACE FUNCTION public.void_transaction(
  p_transaction_id uuid,
  p_reason text
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_txn public.transactions;
  v_linked_payment public.liability_payments;
  v_linked_payout public.payout_records;
  v_voided public.transactions;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Void reason is required';
  END IF;

  SELECT * INTO v_txn
  FROM public.transactions
  WHERE id = p_transaction_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  IF v_txn.status = 'voided' THEN
    RAISE EXCEPTION 'Transaction is already voided';
  END IF;

  -- If internal transfer, void both legs together
  IF v_txn.transfer_group_id IS NOT NULL THEN
    UPDATE public.transactions
    SET status = 'voided', void_reason = trim(p_reason), voided_at = now()
    WHERE transfer_group_id = v_txn.transfer_group_id AND user_id = v_user_id AND status = 'posted';

    SELECT * INTO v_voided FROM public.transactions WHERE id = p_transaction_id;

    INSERT INTO public.audit_logs (user_id, entity_table, entity_id, action, before_state, after_state, reason)
    VALUES (v_user_id, 'transactions', p_transaction_id, 'void', to_jsonb(v_txn), to_jsonb(v_voided), trim(p_reason));

    RETURN v_voided;
  END IF;

  -- Reverse linked debt repayment if present
  SELECT * INTO v_linked_payment
  FROM public.liability_payments
  WHERE transaction_id = p_transaction_id AND user_id = v_user_id AND status = 'posted'
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.liability_payments SET status = 'voided' WHERE id = v_linked_payment.id;
    IF v_linked_payment.target_type = 'legacy_carry' THEN
      UPDATE public.legacy_carries
      SET outstanding_paise = outstanding_paise + v_linked_payment.amount_paise,
          status = 'active'
      WHERE id = v_linked_payment.legacy_carry_id;
    ELSE
      UPDATE public.liabilities
      SET outstanding_paise = outstanding_paise + v_linked_payment.amount_paise,
          status = 'active'
      WHERE id = v_linked_payment.liability_id;
    END IF;
  END IF;

  -- Reverse linked payout record if present
  SELECT * INTO v_linked_payout
  FROM public.payout_records
  WHERE transaction_id = p_transaction_id AND user_id = v_user_id AND status = 'posted'
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.payout_records SET status = 'voided' WHERE id = v_linked_payout.id;
    UPDATE public.salary_periods
    SET status = CASE
      WHEN EXISTS (SELECT 1 FROM public.payout_records pr WHERE pr.salary_period_id = v_linked_payout.salary_period_id AND pr.status = 'posted')
      THEN 'partially_received'
      ELSE 'expected'
    END
    WHERE id = v_linked_payout.salary_period_id;
  END IF;

  UPDATE public.transactions
  SET status = 'voided', void_reason = trim(p_reason), voided_at = now()
  WHERE id = p_transaction_id
  RETURNING * INTO v_voided;

  INSERT INTO public.audit_logs (user_id, entity_table, entity_id, action, before_state, after_state, reason)
  VALUES (v_user_id, 'transactions', p_transaction_id, 'void', to_jsonb(v_txn), to_jsonb(v_voided), trim(p_reason));

  RETURN v_voided;
END;
$$;

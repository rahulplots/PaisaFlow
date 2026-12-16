-- PaisaFlow Migration 0004: Least-Privilege Role Grants for Supabase `authenticated` Role
-- Ensures PostgreSQL grants table, view, and RPC privileges to logged-in users while
-- preserving RLS enforcement (auth.uid() scoping and no-DELETE audit protections).

GRANT USAGE ON SCHEMA public TO authenticated;

-- 1. Profile & preference tables (SELECT, INSERT, UPDATE)
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.user_preferences TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.dashboard_preferences TO authenticated;

-- 2. Immutable / void-only financial ledger & debt tables (no DELETE)
GRANT SELECT, INSERT, UPDATE ON public.transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.payout_records TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.legacy_carries TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.liabilities TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.liability_payments TO authenticated;

-- 3. Strictly append-only audit & reconciliation tables (SELECT, INSERT only)
GRANT SELECT, INSERT ON public.account_reconciliations TO authenticated;
GRANT SELECT, INSERT ON public.legacy_adjustments TO authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

-- 4. User-managed configuration & planning tables (SELECT, INSERT, UPDATE, DELETE)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.attachments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.salary_periods TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_earnings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commitments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budgets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.savings_goals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.savings_contributions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recurring_rules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reminders TO authenticated;

-- 5. Derived balance view
GRANT SELECT ON public.account_balances_v TO authenticated;

-- 6. Atomic financial RPC functions
GRANT EXECUTE ON FUNCTION public.create_transaction_entry(uuid, uuid, text, text, bigint, date, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_internal_transfer(uuid, uuid, bigint, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_debt_repayment(text, uuid, uuid, bigint, date, uuid, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_legacy_carry(uuid, text, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_payout_and_reconcile(uuid, uuid, date, bigint, bigint, bigint, bigint, boolean, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_transaction(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

import { requireSupabaseClient } from '@/services/supabase/client';
import {
  createTransactionSchema,
  debtRepaymentSchema,
  internalTransferSchema,
  legacyAdjustmentSchema,
  payoutReconcileSchema,
  voidTransactionSchema,
} from '@/domain/validation/financeSchemas';
import type {
  AccountBalanceViewRow,
  CategoryRow,
  CommitmentRow,
  DailyEarningRow,
  LegacyCarryRow,
  LiabilityRow,
  PayoutRecordRow,
  SalaryPeriodRow,
  TransactionRow,
} from '@/types/database';

function ensureIdempotencyKey(provided?: string): string {
  if (provided && provided.trim().length >= 8) return provided.trim();
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pf-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Fetches derived account balances directly from the RLS-protected PostgreSQL view.
 */
export async function fetchAccountBalances(): Promise<AccountBalanceViewRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('account_balances_v')
    .select('*')
    .order('is_default', { ascending: false })
    .order('name', { ascending: true });

  if (error) throw error;
  return (data ?? []) as AccountBalanceViewRow[];
}

export async function fetchTransactions(params?: {
  startDate?: string;
  endDate?: string;
  accountId?: string;
  includeVoided?: boolean;
}): Promise<TransactionRow[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('transactions')
    .select('*')
    .order('txn_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (params?.startDate) query = query.gte('txn_date', params.startDate);
  if (params?.endDate) query = query.lte('txn_date', params.endDate);
  if (params?.accountId) query = query.eq('account_id', params.accountId);
  if (!params?.includeVoided) query = query.eq('status', 'posted');

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as TransactionRow[];
}

export async function fetchCategories(): Promise<CategoryRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('categories')
    .select('*')
    .eq('is_archived', false)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data ?? []) as CategoryRow[];
}

export async function fetchLegacyCarries(): Promise<LegacyCarryRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('legacy_carries')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as LegacyCarryRow[];
}

export async function fetchLiabilities(): Promise<LiabilityRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('liabilities')
    .select('*')
    .order('priority', { ascending: true })
    .order('due_date', { ascending: true });
  if (error) throw error;
  return (data ?? []) as LiabilityRow[];
}

export async function fetchActiveCommitments(): Promise<CommitmentRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('commitments')
    .select('*')
    .eq('is_active', true)
    .eq('status', 'active')
    .order('due_date', { ascending: true });
  if (error) throw error;
  return (data ?? []) as CommitmentRow[];
}

export async function fetchSalaryPeriods(): Promise<SalaryPeriodRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('salary_periods')
    .select('*')
    .order('period_start', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SalaryPeriodRow[];
}

export async function fetchDailyEarnings(salaryPeriodId?: string): Promise<DailyEarningRow[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('daily_earnings')
    .select('*')
    .order('earning_date', { ascending: false });

  if (salaryPeriodId) query = query.eq('salary_period_id', salaryPeriodId);

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as DailyEarningRow[];
}

export async function fetchPayoutRecords(salaryPeriodId?: string): Promise<PayoutRecordRow[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('payout_records')
    .select('*')
    .order('received_date', { ascending: false });

  if (salaryPeriodId) query = query.eq('salary_period_id', salaryPeriodId);

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as PayoutRecordRow[];
}

/**
 * Posts a validated transaction via the atomic PostgreSQL RPC `create_transaction_entry`.
 */
export async function createTransaction(input: unknown): Promise<TransactionRow> {
  const parsed = createTransactionSchema.parse(input);
  const client = requireSupabaseClient();
  const idempotencyKey = ensureIdempotencyKey(parsed.idempotencyKey);

  const { data, error } = await client.rpc('create_transaction_entry', {
    p_account_id: parsed.accountId,
    p_category_id: parsed.categoryId,
    p_txn_type: parsed.txnType,
    p_direction: parsed.direction,
    p_amount_paise: parsed.amountPaise,
    p_txn_date: parsed.txnDate,
    p_description: parsed.description,
    p_notes: parsed.notes ?? null,
    p_payment_method: parsed.paymentMethod,
    p_reference_number: parsed.referenceNumber ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) throw error;
  return data as TransactionRow;
}

/**
 * Atomically transfers cash between two user-owned accounts.
 */
export async function createInternalTransfer(input: unknown): Promise<string> {
  const parsed = internalTransferSchema.parse(input);
  const client = requireSupabaseClient();
  const idempotencyKey = ensureIdempotencyKey(parsed.idempotencyKey);

  const { data, error } = await client.rpc('create_internal_transfer', {
    p_from_account_id: parsed.fromAccountId,
    p_to_account_id: parsed.toAccountId,
    p_amount_paise: parsed.amountPaise,
    p_txn_date: parsed.txnDate,
    p_description: parsed.description,
    p_notes: parsed.notes ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) throw error;
  return data as string;
}

/**
 * Safely voids a posted transaction and reverses linked repayments, payouts, or paired transfers.
 */
export async function voidTransaction(input: unknown): Promise<TransactionRow> {
  const parsed = voidTransactionSchema.parse(input);
  const client = requireSupabaseClient();

  const { data, error } = await client.rpc('void_transaction', {
    p_transaction_id: parsed.transactionId,
    p_reason: parsed.reason,
  });

  if (error) throw error;
  return data as TransactionRow;
}

/**
 * Atomically records a single repayment connecting bank debit and debt reduction.
 */
export async function recordDebtRepayment(input: unknown) {
  const parsed = debtRepaymentSchema.parse(input);
  const client = requireSupabaseClient();
  const idempotencyKey = ensureIdempotencyKey(parsed.idempotencyKey);

  const { data, error } = await client.rpc('record_debt_repayment', {
    p_target_type: parsed.targetType,
    p_target_id: parsed.targetId,
    p_account_id: parsed.accountId,
    p_amount_paise: parsed.amountPaise,
    p_payment_date: parsed.paymentDate,
    p_commitment_id: parsed.commitmentId ?? null,
    p_payment_method: parsed.paymentMethod,
    p_reference_number: parsed.referenceNumber ?? null,
    p_notes: parsed.notes ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) throw error;
  return data;
}

/**
 * Atomically records a non-cash adjustment or confirmed write-off to a Legacy Carry item.
 */
export async function adjustLegacyCarry(input: unknown) {
  const parsed = legacyAdjustmentSchema.parse(input);
  const client = requireSupabaseClient();

  const { data, error } = await client.rpc('adjust_legacy_carry', {
    p_legacy_carry_id: parsed.legacyCarryId,
    p_adjustment_type: parsed.adjustmentType,
    p_delta_paise: parsed.deltaPaise,
    p_reason: parsed.reason,
  });

  if (error) throw error;
  return data;
}

/**
 * Atomically posts an actual bank payout and reconciles it against a weekly salary period.
 */
export async function recordPayoutAndReconcile(input: unknown): Promise<PayoutRecordRow> {
  const parsed = payoutReconcileSchema.parse(input);
  const client = requireSupabaseClient();
  const idempotencyKey = ensureIdempotencyKey(parsed.idempotencyKey);

  const { data, error } = await client.rpc('record_payout_and_reconcile', {
    p_salary_period_id: parsed.salaryPeriodId,
    p_account_id: parsed.accountId,
    p_received_date: parsed.receivedDate,
    p_gross_received_paise: parsed.grossReceivedPaise,
    p_tds_withheld_paise: parsed.tdsWithheldPaise,
    p_other_deductions_paise: parsed.otherDeductionsPaise,
    p_net_received_paise: parsed.netReceivedPaise,
    p_mark_reconciled: parsed.markReconciled,
    p_reference_number: parsed.referenceNumber ?? null,
    p_notes: parsed.notes ?? null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) throw error;
  return data as PayoutRecordRow;
}

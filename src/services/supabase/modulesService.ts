import { requireSupabaseClient } from '@/services/supabase/client';
import { advanceRecurringDate, addDaysToIsoDate } from '@/domain/finance';
import {
  accountSchema,
  budgetSchema,
  dailyEarningSchema,
  recurringRuleSchema,
  reminderSchema,
  salaryPeriodSchema,
  savingsGoalSchema,
} from '@/domain/validation/financeSchemas';
import { createTransaction } from '@/services/supabase/financeService';
import type {
  AccountReconciliationRow,
  AccountRow,
  AttachmentRow,
  AuditLogRow,
  BudgetCategoryRow,
  BudgetRow,
  CommitmentRow,
  DailyEarningRow,
  LegacyAdjustmentRow,
  LegacyCategory,
  LegacyCarryRow,
  LiabilityCategory,
  LiabilityPaymentRow,
  LiabilityRow,
  RecurringRuleRow,
  ReminderRow,
  SalaryPeriodRow,
  SavingsContributionRow,
  SavingsGoalRow,
  TransactionRow,
} from '@/types/database';

/* -------------------- TRANSACTIONS & ATTACHMENTS -------------------- */

export async function updateTransactionMetadata(input: {
  id: string;
  userId: string;
  description: string;
  categoryId: string | null;
  notes: string | null;
  referenceNumber: string | null;
}): Promise<TransactionRow> {
  const client = requireSupabaseClient();
  const { data: before } = await client
    .from('transactions')
    .select('*')
    .eq('id', input.id)
    .single<TransactionRow>();

  const { data, error } = await client
    .from('transactions')
    .update({
      description: input.description.trim(),
      category_id: input.categoryId,
      notes: input.notes?.trim() || null,
      reference_number: input.referenceNumber?.trim() || null,
    })
    .eq('id', input.id)
    .eq('user_id', input.userId)
    .select('*')
    .single<TransactionRow>();

  if (error) throw error;

  await client.from('audit_logs').insert({
    user_id: input.userId,
    entity_table: 'transactions',
    entity_id: input.id,
    action: 'update',
    before_state: before ?? null,
    after_state: data,
    reason: 'Updated transaction metadata',
  });

  return data;
}

export async function fetchTransactionAuditLogs(transactionId?: string): Promise<AuditLogRow[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (transactionId) {
    query = query.eq('entity_id', transactionId);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AuditLogRow[];
}

export async function fetchAttachments(transactionId: string): Promise<AttachmentRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('attachments')
    .select('*')
    .eq('transaction_id', transactionId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as AttachmentRow[];
}

export async function uploadTransactionReceipt(input: {
  userId: string;
  transactionId: string;
  file: File;
}): Promise<AttachmentRow> {
  const client = requireSupabaseClient();
  const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${input.userId}/${input.transactionId}/${Date.now()}_${safeName}`;

  const { error: uploadError } = await client.storage
    .from('receipts')
    .upload(storagePath, input.file, { upsert: false });
  if (uploadError) throw uploadError;

  const { data, error } = await client
    .from('attachments')
    .insert({
      user_id: input.userId,
      transaction_id: input.transactionId,
      storage_path: storagePath,
      file_name: input.file.name,
      mime_type: input.file.type || 'application/octet-stream',
      file_size_bytes: Math.max(1, input.file.size),
    })
    .select('*')
    .single<AttachmentRow>();

  if (error) throw error;
  return data;
}

export async function getReceiptSignedUrl(storagePath: string): Promise<string> {
  const client = requireSupabaseClient();
  const { data, error } = await client.storage.from('receipts').createSignedUrl(storagePath, 120);
  if (error) throw error;
  return data.signedUrl;
}

/* -------------------- ACCOUNTS & RECONCILIATIONS -------------------- */

export async function createAccount(userId: string, input: unknown): Promise<AccountRow> {
  const parsed = accountSchema.parse(input);
  const client = requireSupabaseClient();

  if (parsed.isDefault) {
    await client.from('accounts').update({ is_default: false }).eq('user_id', userId);
  }

  const { data, error } = await client
    .from('accounts')
    .insert({
      user_id: userId,
      name: parsed.name,
      account_type: parsed.accountType,
      institution_name: parsed.institutionName ?? null,
      account_number_last4: parsed.accountNumberLast4 ?? null,
      opening_balance_paise: parsed.openingBalancePaise,
      opening_balance_date: parsed.openingBalanceDate,
      is_default: parsed.isDefault,
    })
    .select('*')
    .single<AccountRow>();

  if (error) throw error;
  return data;
}

export async function updateAccount(
  userId: string,
  accountId: string,
  patch: Partial<{
    name: string;
    institutionName: string | null;
    accountNumberLast4: string | null;
    openingBalancePaise: number;
    openingBalanceDate: string;
    isDefault: boolean;
    isArchived: boolean;
  }>
): Promise<AccountRow> {
  const client = requireSupabaseClient();
  if (patch.isDefault) {
    await client.from('accounts').update({ is_default: false }).eq('user_id', userId);
  }

  const updatePayload: Record<string, unknown> = {};
  if (patch.name !== undefined) updatePayload.name = patch.name.trim();
  if (patch.institutionName !== undefined) updatePayload.institution_name = patch.institutionName;
  if (patch.accountNumberLast4 !== undefined) updatePayload.account_number_last4 = patch.accountNumberLast4;
  if (patch.openingBalancePaise !== undefined) updatePayload.opening_balance_paise = patch.openingBalancePaise;
  if (patch.openingBalanceDate !== undefined) updatePayload.opening_balance_date = patch.openingBalanceDate;
  if (patch.isDefault !== undefined) updatePayload.is_default = patch.isDefault;
  if (patch.isArchived !== undefined) updatePayload.is_archived = patch.isArchived;

  const { data, error } = await client
    .from('accounts')
    .update(updatePayload)
    .eq('id', accountId)
    .eq('user_id', userId)
    .select('*')
    .single<AccountRow>();
  if (error) throw error;
  return data;
}

export async function fetchAccountReconciliations(): Promise<AccountReconciliationRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('account_reconciliations')
    .select('*')
    .order('reconciled_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as AccountReconciliationRow[];
}

export async function recordAccountReconciliation(input: {
  userId: string;
  accountId: string;
  reconciledDate: string;
  ledgerBalancePaise: number;
  statementBalancePaise: number;
  postAdjustment: boolean;
  notes?: string;
}): Promise<AccountReconciliationRow> {
  const client = requireSupabaseClient();
  const discrepancy = input.statementBalancePaise - input.ledgerBalancePaise;
  let adjustmentTxnId: string | null = null;

  if (input.postAdjustment && discrepancy !== 0) {
    const txn = await createTransaction({
      accountId: input.accountId,
      categoryId: null,
      txnType: 'adjustment',
      direction: discrepancy > 0 ? 'credit' : 'debit',
      amountPaise: Math.abs(discrepancy),
      txnDate: input.reconciledDate,
      description: 'Account Statement Reconciliation Adjustment',
      paymentMethod: 'other',
      notes: input.notes?.trim() || 'Discrepancy reconciled against bank statement',
    });
    adjustmentTxnId = txn.id;
  }

  const { data, error } = await client
    .from('account_reconciliations')
    .insert({
      user_id: input.userId,
      account_id: input.accountId,
      reconciled_date: input.reconciledDate,
      ledger_balance_paise: input.ledgerBalancePaise,
      statement_balance_paise: input.statementBalancePaise,
      discrepancy_paise: discrepancy,
      adjustment_txn_id: adjustmentTxnId,
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single<AccountReconciliationRow>();

  if (error) throw error;
  return data;
}

/* -------------------- EARNINGS & SALARY PERIODS -------------------- */

export async function createSalaryPeriod(userId: string, input: unknown): Promise<SalaryPeriodRow> {
  const parsed = salaryPeriodSchema.parse(input);
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('salary_periods')
    .insert({
      user_id: userId,
      platform_name: parsed.platformName,
      period_start: parsed.periodStart,
      period_end: parsed.periodEnd,
      expected_payout_date: parsed.expectedPayoutDate,
      tds_rate_bps: parsed.tdsRateBps,
      tds_basis: parsed.tdsBasis,
      fixed_deduction_paise: parsed.fixedDeductionPaise,
      status: 'expected',
      notes: parsed.notes ?? null,
    })
    .select('*')
    .single<SalaryPeriodRow>();
  if (error) throw error;
  return data;
}

export async function updateSalaryPeriod(
  userId: string,
  periodId: string,
  patch: Partial<{
    tdsRateBps: number;
    tdsBasis: SalaryPeriodRow['tds_basis'];
    fixedDeductionPaise: number;
    expectedPayoutDate: string;
    status: SalaryPeriodRow['status'];
    notes: string | null;
  }>
): Promise<SalaryPeriodRow> {
  const client = requireSupabaseClient();
  const payload: Record<string, unknown> = {};
  if (patch.tdsRateBps !== undefined) payload.tds_rate_bps = patch.tdsRateBps;
  if (patch.tdsBasis !== undefined) payload.tds_basis = patch.tdsBasis;
  if (patch.fixedDeductionPaise !== undefined) payload.fixed_deduction_paise = patch.fixedDeductionPaise;
  if (patch.expectedPayoutDate !== undefined) payload.expected_payout_date = patch.expectedPayoutDate;
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.notes !== undefined) payload.notes = patch.notes;

  const { data, error } = await client
    .from('salary_periods')
    .update(payload)
    .eq('id', periodId)
    .eq('user_id', userId)
    .select('*')
    .single<SalaryPeriodRow>();
  if (error) throw error;
  return data;
}

export async function upsertDailyEarning(userId: string, input: unknown): Promise<DailyEarningRow> {
  const parsed = dailyEarningSchema.parse(input);
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('daily_earnings')
    .upsert(
      {
        user_id: userId,
        salary_period_id: parsed.salaryPeriodId,
        earning_date: parsed.earningDate,
        order_count: parsed.orderCount,
        order_earnings_paise: parsed.orderEarningsPaise,
        incentives_paise: parsed.incentivesPaise,
        other_earnings_paise: parsed.otherEarningsPaise,
        deductions_paise: parsed.deductionsPaise,
        notes: parsed.notes ?? null,
      },
      { onConflict: 'user_id,salary_period_id,earning_date' }
    )
    .select('*')
    .single<DailyEarningRow>();
  if (error) throw error;
  return data;
}

export async function deleteDailyEarning(userId: string, id: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client
    .from('daily_earnings')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
}

/* -------------------- LEGACY CARRY, LIABILITIES & COMMITMENTS -------------------- */

export async function createLegacyCarry(input: {
  userId: string;
  title: string;
  creditorName?: string | null;
  category: LegacyCategory;
  initialAmountPaise: number;
  isProvisional: boolean;
  incurredBeforeDate: string;
  notes?: string | null;
}): Promise<LegacyCarryRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('legacy_carries')
    .insert({
      user_id: input.userId,
      title: input.title.trim(),
      creditor_name: input.creditorName?.trim() || null,
      category: input.category,
      initial_amount_paise: input.initialAmountPaise,
      outstanding_paise: input.initialAmountPaise,
      is_provisional: input.isProvisional,
      is_included_in_planning: false,
      incurred_before_date: input.incurredBeforeDate,
      status: 'active',
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single<LegacyCarryRow>();
  if (error) throw error;
  return data;
}

export async function fetchLegacyAdjustments(): Promise<LegacyAdjustmentRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('legacy_adjustments')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as LegacyAdjustmentRow[];
}

export async function fetchLiabilityPayments(): Promise<LiabilityPaymentRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('liability_payments')
    .select('*')
    .order('payment_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as LiabilityPaymentRow[];
}

export async function createLiability(input: {
  userId: string;
  title: string;
  category: LiabilityCategory;
  lenderName?: string | null;
  principalPaise: number;
  outstandingPaise: number;
  emiAmountPaise?: number | null;
  dueDate?: string | null;
  priority?: number;
  notes?: string | null;
}): Promise<LiabilityRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('liabilities')
    .insert({
      user_id: input.userId,
      title: input.title.trim(),
      category: input.category,
      lender_name: input.lenderName?.trim() || null,
      principal_paise: input.principalPaise,
      outstanding_paise: input.outstandingPaise,
      emi_amount_paise: input.emiAmountPaise ?? null,
      due_date: input.dueDate || null,
      priority: input.priority ?? 1,
      is_active_for_planning: true,
      status: input.outstandingPaise === 0 ? 'settled' : 'active',
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single<LiabilityRow>();
  if (error) throw error;
  return data;
}

export async function fetchAllCommitments(): Promise<CommitmentRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('commitments')
    .select('*')
    .order('is_active', { ascending: false })
    .order('due_date', { ascending: true });
  if (error) throw error;
  return (data ?? []) as CommitmentRow[];
}

export async function createCommitment(input: {
  userId: string;
  title: string;
  commitmentType: CommitmentRow['commitment_type'];
  linkedLiabilityId?: string | null;
  linkedLegacyCarryId?: string | null;
  plannedAmountPaise: number;
  dueDate?: string | null;
  notes?: string | null;
}): Promise<CommitmentRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('commitments')
    .insert({
      user_id: input.userId,
      title: input.title.trim(),
      commitment_type: input.commitmentType,
      linked_liability_id: input.linkedLiabilityId ?? null,
      linked_legacy_carry_id: input.linkedLegacyCarryId ?? null,
      planned_amount_paise: input.plannedAmountPaise,
      due_date: input.dueDate || null,
      is_active: true,
      status: 'active',
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single<CommitmentRow>();
  if (error) throw error;
  return data;
}

export async function toggleCommitmentActive(
  userId: string,
  commitmentId: string,
  isActive: boolean
): Promise<CommitmentRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('commitments')
    .update({ is_active: isActive })
    .eq('id', commitmentId)
    .eq('user_id', userId)
    .select('*')
    .single<CommitmentRow>();
  if (error) throw error;
  return data;
}

export async function cancelCommitment(userId: string, commitmentId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client
    .from('commitments')
    .update({ is_active: false, status: 'cancelled' })
    .eq('id', commitmentId)
    .eq('user_id', userId);
  if (error) throw error;
}

/* -------------------- BUDGETS & SAVINGS -------------------- */

export async function fetchBudgets(): Promise<BudgetRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('budgets')
    .select('*')
    .order('start_date', { ascending: false });
  if (error) throw error;
  return (data ?? []) as BudgetRow[];
}

export async function fetchBudgetCategories(): Promise<BudgetCategoryRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.from('budget_categories').select('*');
  if (error) throw error;
  return (data ?? []) as BudgetCategoryRow[];
}

export async function createBudgetWithAllocations(input: {
  userId: string;
  budget: unknown;
  allocations: Array<{ categoryId: string; allocatedPaise: number }>;
}): Promise<BudgetRow> {
  const parsed = budgetSchema.parse(input.budget);
  const client = requireSupabaseClient();

  const { data: created, error } = await client
    .from('budgets')
    .insert({
      user_id: input.userId,
      name: parsed.name,
      period_type: parsed.periodType,
      start_date: parsed.startDate,
      end_date: parsed.endDate,
      total_limit_paise: parsed.totalLimitPaise,
      alert_threshold_pct: parsed.alertThresholdPct,
      is_active: true,
    })
    .select('*')
    .single<BudgetRow>();

  if (error) throw error;

  const nonZero = input.allocations.filter((a) => a.allocatedPaise > 0);
  if (nonZero.length > 0) {
    const { error: catErr } = await client.from('budget_categories').insert(
      nonZero.map((a) => ({
        user_id: input.userId,
        budget_id: created.id,
        category_id: a.categoryId,
        allocated_paise: a.allocatedPaise,
      }))
    );
    if (catErr) throw catErr;
  }

  return created;
}

export async function deleteBudget(userId: string, budgetId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client.from('budgets').delete().eq('id', budgetId).eq('user_id', userId);
  if (error) throw error;
}

export async function fetchSavingsContributions(): Promise<SavingsContributionRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('savings_contributions')
    .select('*')
    .order('contribution_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SavingsContributionRow[];
}

export async function createSavingsGoal(userId: string, input: unknown): Promise<SavingsGoalRow> {
  const parsed = savingsGoalSchema.parse(input);
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('savings_goals')
    .insert({
      user_id: userId,
      name: parsed.name,
      goal_type: parsed.goalType,
      target_amount_paise: parsed.targetAmountPaise,
      current_amount_paise: 0,
      target_date: parsed.targetDate ?? null,
      linked_account_id: parsed.linkedAccountId ?? null,
      reserve_from_safe_to_spend: parsed.reserveFromSafeToSpend,
      priority: parsed.priority,
      status: 'active',
    })
    .select('*')
    .single<SavingsGoalRow>();
  if (error) throw error;
  return data;
}

export async function toggleSavingsReserve(
  userId: string,
  goalId: string,
  reserveFromSafeToSpend: boolean
): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client
    .from('savings_goals')
    .update({ reserve_from_safe_to_spend: reserveFromSafeToSpend })
    .eq('id', goalId)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function recordSavingsContribution(input: {
  userId: string;
  goal: SavingsGoalRow;
  contributionType: 'deposit' | 'withdrawal' | 'allocation';
  amountPaise: number;
  contributionDate: string;
  notes?: string;
}): Promise<void> {
  const client = requireSupabaseClient();
  const delta =
    input.contributionType === 'withdrawal' ? -input.amountPaise : input.amountPaise;
  const nextAmount = input.goal.current_amount_paise + delta;
  if (nextAmount < 0) {
    throw new Error('Withdrawal exceeds current goal savings balance.');
  }

  const { error: contribErr } = await client.from('savings_contributions').insert({
    user_id: input.userId,
    savings_goal_id: input.goal.id,
    contribution_type: input.contributionType,
    amount_paise: input.amountPaise,
    contribution_date: input.contributionDate,
    notes: input.notes?.trim() || null,
  });
  if (contribErr) throw contribErr;

  const nextStatus =
    nextAmount >= input.goal.target_amount_paise ? 'completed' : 'active';

  const { error: goalErr } = await client
    .from('savings_goals')
    .update({ current_amount_paise: nextAmount, status: nextStatus })
    .eq('id', input.goal.id)
    .eq('user_id', input.userId);
  if (goalErr) throw goalErr;
}

/* -------------------- RECURRING RULES & REMINDERS -------------------- */

export async function fetchRecurringRules(): Promise<RecurringRuleRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('recurring_rules')
    .select('*')
    .order('next_run_date', { ascending: true });
  if (error) throw error;
  return (data ?? []) as RecurringRuleRow[];
}

export async function fetchAllReminders(): Promise<ReminderRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('reminders')
    .select('*')
    .order('due_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ReminderRow[];
}

export async function createReminder(userId: string, input: unknown): Promise<ReminderRow> {
  const parsed = reminderSchema.parse(input);
  const client = requireSupabaseClient();
  const dueAtIso = `${parsed.dueDate}T${parsed.dueTime}:00+05:30`;

  const { data, error } = await client
    .from('reminders')
    .insert({
      user_id: userId,
      title: parsed.title,
      reminder_type: parsed.reminderType,
      due_at: dueAtIso,
      amount_paise: parsed.amountPaise ?? null,
      status: 'pending',
      notes: parsed.notes?.trim() || null,
    })
    .select('*')
    .single<ReminderRow>();
  if (error) throw error;
  return data;
}

export async function updateReminder(
  userId: string,
  reminderId: string,
  input: unknown
): Promise<ReminderRow> {
  const parsed = reminderSchema.parse(input);
  const client = requireSupabaseClient();
  const dueAtIso = `${parsed.dueDate}T${parsed.dueTime}:00+05:30`;

  const { data, error } = await client
    .from('reminders')
    .update({
      title: parsed.title,
      reminder_type: parsed.reminderType,
      due_at: dueAtIso,
      amount_paise: parsed.amountPaise ?? null,
      notes: parsed.notes?.trim() || null,
    })
    .eq('id', reminderId)
    .eq('user_id', userId)
    .select('*')
    .single<ReminderRow>();
  if (error) throw error;
  return data;
}

export async function updateReminderStatus(
  userId: string,
  reminderId: string,
  status: ReminderRow['status'],
  snoozeDays = 0
): Promise<ReminderRow> {
  const client = requireSupabaseClient();
  const patch: Partial<ReminderRow> = {
    status,
    completed_at: status === 'completed' ? new Date().toISOString() : null,
  };

  if (status === 'snoozed' && snoozeDays > 0) {
    const { data: existing } = await client
      .from('reminders')
      .select('due_at')
      .eq('id', reminderId)
      .eq('user_id', userId)
      .single<{ due_at: string }>();
    if (existing) {
      const nextDate = addDaysToIsoDate(existing.due_at.slice(0, 10), snoozeDays);
      patch.due_at = `${nextDate}T09:00:00+05:30`;
      patch.status = 'pending';
    }
  }

  const { data, error } = await client
    .from('reminders')
    .update(patch)
    .eq('id', reminderId)
    .eq('user_id', userId)
    .select('*')
    .single<ReminderRow>();
  if (error) throw error;
  return data;
}

export async function createRecurringRule(
  userId: string,
  input: unknown
): Promise<RecurringRuleRow> {
  const parsed = recurringRuleSchema.parse(input);
  const client = requireSupabaseClient();

  const { data, error } = await client
    .from('recurring_rules')
    .insert({
      user_id: userId,
      title: parsed.title,
      txn_type: parsed.txnType,
      account_id: parsed.accountId,
      category_id: parsed.categoryId ?? null,
      amount_paise: parsed.amountPaise,
      frequency: parsed.frequency,
      interval_count: parsed.intervalCount,
      next_run_date: parsed.nextRunDate,
      end_date: parsed.endDate ?? null,
      auto_create_reminder: parsed.autoCreateReminder,
      is_active: true,
    })
    .select('*')
    .single<RecurringRuleRow>();
  if (error) throw error;

  if (parsed.autoCreateReminder) {
    await client.from('reminders').insert({
      user_id: userId,
      title: `Recurring: ${parsed.title}`,
      reminder_type: 'recurring_expense',
      due_at: `${parsed.nextRunDate}T09:00:00+05:30`,
      amount_paise: parsed.amountPaise,
      linked_entity_type: 'recurring_rules',
      linked_entity_id: data.id,
      status: 'pending',
    });
  }

  return data;
}

export async function toggleRecurringRuleActive(
  userId: string,
  ruleId: string,
  isActive: boolean
): Promise<RecurringRuleRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('recurring_rules')
    .update({ is_active: isActive })
    .eq('id', ruleId)
    .eq('user_id', userId)
    .select('*')
    .single<RecurringRuleRow>();
  if (error) throw error;
  return data;
}

export async function deleteRecurringRule(userId: string, ruleId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client
    .from('recurring_rules')
    .delete()
    .eq('id', ruleId)
    .eq('user_id', userId);
  if (error) throw error;
}

/**
 * Executes a recurring rule into the posted cash ledger once for its current `next_run_date`
 * using a deterministic idempotency key, then advances `next_run_date`.
 */
export async function executeRecurringRuleNow(
  userId: string,
  rule: RecurringRuleRow
): Promise<void> {
  const client = requireSupabaseClient();
  const direction = rule.txn_type === 'income' ? 'credit' : 'debit';

  await createTransaction({
    accountId: rule.account_id,
    categoryId: rule.category_id,
    txnType: rule.txn_type,
    direction,
    amountPaise: rule.amount_paise,
    txnDate: rule.next_run_date,
    description: rule.title,
    notes: `Posted from recurring rule (${rule.frequency})`,
    paymentMethod: 'auto_debit',
    idempotencyKey: `recurring-${rule.id}-${rule.next_run_date}`,
  });

  const nextRunDate = advanceRecurringDate(
    rule.next_run_date,
    rule.frequency,
    rule.interval_count
  );
  const stillActive = !rule.end_date || nextRunDate <= rule.end_date;

  const { error } = await client
    .from('recurring_rules')
    .update({ next_run_date: nextRunDate, is_active: stillActive })
    .eq('id', rule.id)
    .eq('user_id', userId);
  if (error) throw error;
}

/* -------------------- ACCOUNT CLEANUP, RESET & DELETION -------------------- */

/**
 * Deletes an unused bank/cash/wallet account only if it has zero ledger transactions,
 * recurring rules, or reconciliation history. Accounts with history must be archived.
 */
export async function deleteEmptyAccount(userId: string, accountId: string): Promise<void> {
  const client = requireSupabaseClient();

  const [txnCountRes, ruleCountRes, recCountRes] = await Promise.all([
    client
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('account_id', accountId),
    client
      .from('recurring_rules')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('account_id', accountId),
    client
      .from('account_reconciliations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('account_id', accountId),
  ]);

  if (txnCountRes.error) throw txnCountRes.error;
  if (ruleCountRes.error) throw ruleCountRes.error;
  if (recCountRes.error) throw recCountRes.error;

  const linkedTotal =
    (txnCountRes.count ?? 0) + (ruleCountRes.count ?? 0) + (recCountRes.count ?? 0);

  if (linkedTotal > 0) {
    throw new Error(
      'This account has ledger transactions, recurring rules, or reconciliations. Archive it instead, or use Fresh Start in Settings to reset everything.'
    );
  }

  const { data: before } = await client
    .from('accounts')
    .select('*')
    .eq('id', accountId)
    .eq('user_id', userId)
    .maybeSingle<AccountRow>();

  const { error } = await client
    .from('accounts')
    .delete()
    .eq('id', accountId)
    .eq('user_id', userId);
  if (error) throw error;

  await client.from('audit_logs').insert({
    user_id: userId,
    entity_table: 'accounts',
    entity_id: accountId,
    action: 'delete',
    before_state: before ?? null,
    reason: 'Deleted unused account with zero ledger activity',
  });
}

async function cleanupUserReceiptStorage(userId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { data } = await client
    .from('attachments')
    .select('storage_path')
    .eq('user_id', userId);

  const paths = (data ?? [])
    .map((row) => (row as { storage_path?: string }).storage_path)
    .filter((p): p is string => Boolean(p));

  for (let i = 0; i < paths.length; i += 50) {
    await client.storage.from('receipts').remove(paths.slice(i, i + 50));
  }
}

/**
 * Atomically resets all financial records for the current user while keeping their login
 * credentials intact, returning them to a clean onboarding Fresh Start.
 */
export async function resetUserFinancialData(
  userId: string,
  confirmationText: string
): Promise<void> {
  if (confirmationText.trim() !== 'FRESH START') {
    throw new Error('Type FRESH START to confirm resetting all financial data.');
  }
  const client = requireSupabaseClient();
  await cleanupUserReceiptStorage(userId);
  const { error } = await client.rpc('reset_user_financial_data', {
    p_confirmation: confirmationText.trim(),
  });
  if (error) throw error;
}

/**
 * Permanently deletes the current user's PaisaFlow account (auth.users + all data).
 */
export async function deleteOwnUserAccount(
  userId: string,
  confirmationText: string
): Promise<void> {
  if (confirmationText.trim() !== 'DELETE ACCOUNT') {
    throw new Error('Type DELETE ACCOUNT to confirm permanent account deletion.');
  }
  const client = requireSupabaseClient();
  await cleanupUserReceiptStorage(userId);
  const { error } = await client.rpc('delete_own_user_account', {
    p_confirmation: confirmationText.trim(),
  });
  if (error) throw error;
}

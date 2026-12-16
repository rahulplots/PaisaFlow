import type { ReportDatabaseSource } from '@/domain/finance';
import { requireSupabaseClient } from '@/services/supabase/client';
import type {
  AccountBalanceViewRow,
  BudgetCategoryRow,
  BudgetRow,
  CategoryRow,
  CommitmentRow,
  DailyEarningRow,
  LegacyAdjustmentRow,
  LegacyCarryRow,
  LiabilityPaymentRow,
  LiabilityRow,
  PayoutRecordRow,
  SalaryPeriodRow,
  SavingsContributionRow,
  SavingsGoalRow,
  TransactionRow,
} from '@/types/database';

const PAGE_BATCH_SIZE = 1000;

/**
 * Fetches all rows from a Supabase table using deterministic range pagination
 * so reports never silently truncate at PostgREST's 1000-row default limit.
 */
async function fetchAllPaginated<T>(
  fetchBatch: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>
): Promise<T[]> {
  const results: T[] = [];
  let from = 0;

  while (true) {
    const to = from + PAGE_BATCH_SIZE - 1;
    const { data, error } = await fetchBatch(from, to);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    results.push(...batch);
    if (batch.length < PAGE_BATCH_SIZE) break;
    from += PAGE_BATCH_SIZE;
  }

  return results;
}

/**
 * Fetches complete, non-truncated database records from Supabase PostgreSQL
 * for generating reconciled PaisaFlow reports.
 */
export async function fetchReportDatabaseSource(): Promise<ReportDatabaseSource> {
  const client = requireSupabaseClient();

  const [
    accountsRes,
    categoriesRes,
    transactions,
    salaryPeriodsRes,
    dailyEarnings,
    payoutRecordsRes,
    legacyCarriesRes,
    legacyAdjustments,
    liabilitiesRes,
    liabilityPayments,
    commitmentsRes,
    budgetsRes,
    budgetCategoriesRes,
    savingsGoalsRes,
    savingsContributions,
  ] = await Promise.all([
    client.from('account_balances_v').select('*').order('is_default', { ascending: false }),
    client.from('categories').select('*').order('sort_order', { ascending: true }),
    fetchAllPaginated<TransactionRow>((from, to) =>
      client
        .from('transactions')
        .select('*')
        .order('txn_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(from, to)
    ),
    client.from('salary_periods').select('*').order('period_start', { ascending: false }),
    fetchAllPaginated<DailyEarningRow>((from, to) =>
      client
        .from('daily_earnings')
        .select('*')
        .order('earning_date', { ascending: false })
        .range(from, to)
    ),
    client.from('payout_records').select('*').order('received_date', { ascending: false }),
    client.from('legacy_carries').select('*').order('created_at', { ascending: false }),
    fetchAllPaginated<LegacyAdjustmentRow>((from, to) =>
      client
        .from('legacy_adjustments')
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, to)
    ),
    client.from('liabilities').select('*').order('priority', { ascending: true }),
    fetchAllPaginated<LiabilityPaymentRow>((from, to) =>
      client
        .from('liability_payments')
        .select('*')
        .order('payment_date', { ascending: false })
        .range(from, to)
    ),
    client.from('commitments').select('*').order('due_date', { ascending: true }),
    client.from('budgets').select('*').order('start_date', { ascending: false }),
    client.from('budget_categories').select('*'),
    client.from('savings_goals').select('*').order('priority', { ascending: true }),
    fetchAllPaginated<SavingsContributionRow>((from, to) =>
      client
        .from('savings_contributions')
        .select('*')
        .order('contribution_date', { ascending: false })
        .range(from, to)
    ),
  ]);

  if (accountsRes.error) throw accountsRes.error;
  if (categoriesRes.error) throw categoriesRes.error;
  if (salaryPeriodsRes.error) throw salaryPeriodsRes.error;
  if (payoutRecordsRes.error) throw payoutRecordsRes.error;
  if (legacyCarriesRes.error) throw legacyCarriesRes.error;
  if (liabilitiesRes.error) throw liabilitiesRes.error;
  if (commitmentsRes.error) throw commitmentsRes.error;
  if (budgetsRes.error) throw budgetsRes.error;
  if (budgetCategoriesRes.error) throw budgetCategoriesRes.error;
  if (savingsGoalsRes.error) throw savingsGoalsRes.error;

  return {
    accounts: (accountsRes.data ?? []) as AccountBalanceViewRow[],
    categories: (categoriesRes.data ?? []) as CategoryRow[],
    transactions,
    salaryPeriods: (salaryPeriodsRes.data ?? []) as SalaryPeriodRow[],
    dailyEarnings,
    payoutRecords: (payoutRecordsRes.data ?? []) as PayoutRecordRow[],
    legacyCarries: (legacyCarriesRes.data ?? []) as LegacyCarryRow[],
    legacyAdjustments,
    liabilities: (liabilitiesRes.data ?? []) as LiabilityRow[],
    liabilityPayments,
    commitments: (commitmentsRes.data ?? []) as CommitmentRow[],
    budgets: (budgetsRes.data ?? []) as BudgetRow[],
    budgetCategories: (budgetCategoriesRes.data ?? []) as BudgetCategoryRow[],
    savingsGoals: (savingsGoalsRes.data ?? []) as SavingsGoalRow[],
    savingsContributions,
  };
}

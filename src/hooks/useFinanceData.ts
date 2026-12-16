import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { requireSupabaseClient } from '@/services/supabase/client';
import {
  fetchAccountBalances,
  fetchActiveCommitments,
  fetchCategories,
  fetchDailyEarnings,
  fetchLegacyCarries,
  fetchLiabilities,
  fetchPayoutRecords,
  fetchSalaryPeriods,
  fetchTransactions,
} from '@/services/supabase/financeService';
import type { ReminderRow, SavingsGoalRow } from '@/types/database';

export const FINANCE_QUERY_KEYS = {
  all: ['finance'] as const,
  accounts: ['finance', 'accounts'] as const,
  transactions: ['finance', 'transactions'] as const,
  categories: ['finance', 'categories'] as const,
  legacyCarries: ['finance', 'legacy_carries'] as const,
  liabilities: ['finance', 'liabilities'] as const,
  commitments: ['finance', 'commitments'] as const,
  salaryPeriods: ['finance', 'salary_periods'] as const,
  dailyEarnings: ['finance', 'daily_earnings'] as const,
  payoutRecords: ['finance', 'payout_records'] as const,
  savingsGoals: ['finance', 'savings_goals'] as const,
  reminders: ['finance', 'reminders'] as const,
};

export function useInvalidateFinanceQueries() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: FINANCE_QUERY_KEYS.all });
}

export function useDashboardData() {
  const { user } = useAuth();
  const enabled = Boolean(user);

  const accountsQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.accounts,
    queryFn: fetchAccountBalances,
    enabled,
  });

  const transactionsQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.transactions,
    queryFn: () => fetchTransactions({ includeVoided: false }),
    enabled,
  });

  const categoriesQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.categories,
    queryFn: fetchCategories,
    enabled,
  });

  const legacyCarriesQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.legacyCarries,
    queryFn: fetchLegacyCarries,
    enabled,
  });

  const liabilitiesQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.liabilities,
    queryFn: fetchLiabilities,
    enabled,
  });

  const commitmentsQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.commitments,
    queryFn: fetchActiveCommitments,
    enabled,
  });

  const salaryPeriodsQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.salaryPeriods,
    queryFn: fetchSalaryPeriods,
    enabled,
  });

  const dailyEarningsQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.dailyEarnings,
    queryFn: () => fetchDailyEarnings(),
    enabled,
  });

  const payoutRecordsQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.payoutRecords,
    queryFn: () => fetchPayoutRecords(),
    enabled,
  });

  const savingsGoalsQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.savingsGoals,
    queryFn: async () => {
      const client = requireSupabaseClient();
      const { data, error } = await client
        .from('savings_goals')
        .select('*')
        .order('priority', { ascending: true });
      if (error) throw error;
      return (data ?? []) as SavingsGoalRow[];
    },
    enabled,
  });

  const remindersQuery = useQuery({
    queryKey: FINANCE_QUERY_KEYS.reminders,
    queryFn: async () => {
      const client = requireSupabaseClient();
      const { data, error } = await client
        .from('reminders')
        .select('*')
        .eq('status', 'pending')
        .order('due_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ReminderRow[];
    },
    enabled,
  });

  const isLoading =
    accountsQuery.isLoading ||
    transactionsQuery.isLoading ||
    categoriesQuery.isLoading ||
    legacyCarriesQuery.isLoading ||
    commitmentsQuery.isLoading;

  const error =
    accountsQuery.error ||
    transactionsQuery.error ||
    categoriesQuery.error ||
    legacyCarriesQuery.error ||
    commitmentsQuery.error;

  return {
    accounts: accountsQuery.data ?? [],
    transactions: transactionsQuery.data ?? [],
    categories: categoriesQuery.data ?? [],
    legacyCarries: legacyCarriesQuery.data ?? [],
    liabilities: liabilitiesQuery.data ?? [],
    commitments: commitmentsQuery.data ?? [],
    salaryPeriods: salaryPeriodsQuery.data ?? [],
    dailyEarnings: dailyEarningsQuery.data ?? [],
    payoutRecords: payoutRecordsQuery.data ?? [],
    savingsGoals: savingsGoalsQuery.data ?? [],
    reminders: remindersQuery.data ?? [],
    isLoading,
    error,
    refetchAll: async () => {
      await Promise.all([
        accountsQuery.refetch(),
        transactionsQuery.refetch(),
        categoriesQuery.refetch(),
        legacyCarriesQuery.refetch(),
        liabilitiesQuery.refetch(),
        commitmentsQuery.refetch(),
        salaryPeriodsQuery.refetch(),
        dailyEarningsQuery.refetch(),
        payoutRecordsQuery.refetch(),
        savingsGoalsQuery.refetch(),
        remindersQuery.refetch(),
      ]);
    },
  };
}

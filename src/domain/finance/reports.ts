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
  TransactionType,
} from '@/types/database';
import { addDaysToIsoDate, getLocalDateString, isDateInRange } from './dates';
import { computeCashFlowForecast, type CashFlowForecastOutput } from './forecast';
import {
  computeActiveCommitmentsPaise,
  computeLegacyCarrySummary,
  computeReservedSavingsPaise,
} from './legacyCarry';
import { addPaise, subtractPaise } from './money';
import { computePayoutReconciliation, type PayoutReconciliationSummary } from './payouts';
import { buildReconciledReportDataset, type CategoryBreakdownItem } from './reconciliation';

export type ReportTypeId =
  | 'daily_financial'
  | 'weekly_financial'
  | 'monthly_financial'
  | 'yearly_financial'
  | 'income'
  | 'expense'
  | 'category_expense'
  | 'weekly_salary'
  | 'expected_vs_actual_payout'
  | 'legacy_carry'
  | 'liability_repayment'
  | 'budget_performance'
  | 'savings'
  | 'cash_flow'
  | 'complete_statement';

export interface ReportTypeDefinition {
  id: ReportTypeId;
  label: string;
  description: string;
  defaultPreset: 'today' | 'week' | 'month' | 'year';
  focus: 'ledger' | 'salary' | 'debt' | 'budget' | 'savings' | 'statement';
}

export const REPORT_TYPE_DEFINITIONS: ReadonlyArray<ReportTypeDefinition> = [
  {
    id: 'daily_financial',
    label: 'Daily Financial Report',
    description: 'Day-by-day posted cash inflows, outflows, and net liquidity movement.',
    defaultPreset: 'today',
    focus: 'ledger',
  },
  {
    id: 'weekly_financial',
    label: 'Weekly Financial Report',
    description: 'Weekly posted income, expenses, repayments, and cash position.',
    defaultPreset: 'week',
    focus: 'ledger',
  },
  {
    id: 'monthly_financial',
    label: 'Monthly Financial Report',
    description: 'Monthly summary of posted transactions, categories, and net cash flow.',
    defaultPreset: 'month',
    focus: 'ledger',
  },
  {
    id: 'yearly_financial',
    label: 'Yearly Financial Report',
    description: 'Full-year posted ledger summary and category breakdown.',
    defaultPreset: 'year',
    focus: 'ledger',
  },
  {
    id: 'income',
    label: 'Income Report',
    description: 'All posted income credits reconciled by source and category.',
    defaultPreset: 'month',
    focus: 'ledger',
  },
  {
    id: 'expense',
    label: 'Expense Report',
    description: 'All posted expense debits across accounts and payment methods.',
    defaultPreset: 'month',
    focus: 'ledger',
  },
  {
    id: 'category_expense',
    label: 'Category-wise Expense Report',
    description: 'Detailed spending distribution and percentages across expense categories.',
    defaultPreset: 'month',
    focus: 'ledger',
  },
  {
    id: 'weekly_salary',
    label: 'Weekly Salary Report',
    description: 'Daily gig-work order earnings, incentives, TDS rules, and weekly totals.',
    defaultPreset: 'week',
    focus: 'salary',
  },
  {
    id: 'expected_vs_actual_payout',
    label: 'Expected vs Actual Payout Report',
    description: 'Reconciliation between estimated net payouts and actual bank credits.',
    defaultPreset: 'month',
    focus: 'salary',
  },
  {
    id: 'legacy_carry',
    label: 'Legacy Carry Report',
    description: 'Historical unpaid debts, adjustments, write-offs, and repayments (isolated from cash).',
    defaultPreset: 'month',
    focus: 'debt',
  },
  {
    id: 'liability_repayment',
    label: 'Liability and Repayment Report',
    description: 'Active EMIs, personal obligations, repayment ledger, and remaining balances.',
    defaultPreset: 'month',
    focus: 'debt',
  },
  {
    id: 'budget_performance',
    label: 'Budget Performance Report',
    description: 'Planned envelope limits vs actual posted spending and threshold alerts.',
    defaultPreset: 'month',
    focus: 'budget',
  },
  {
    id: 'savings',
    label: 'Savings Report',
    description: 'Emergency fund and goal targets, contributions, and Safe-to-Spend reserves.',
    defaultPreset: 'month',
    focus: 'savings',
  },
  {
    id: 'cash_flow',
    label: 'Cash Flow Report',
    description: 'Inflow vs outflow trends with optional non-guaranteed forecast projection.',
    defaultPreset: 'month',
    focus: 'statement',
  },
  {
    id: 'complete_statement',
    label: 'Complete Financial Statement',
    description: 'Full multi-section statement covering cash, payouts, debts, budgets, and savings.',
    defaultPreset: 'month',
    focus: 'statement',
  },
];

export type ReportPaymentStatusFilter = 'posted' | 'voided' | 'all';

export interface ReportFilterConfig {
  reportType: ReportTypeId;
  startDate: string;
  endDate: string;
  accountId: string; // 'all' or account UUID
  txnType: 'all' | TransactionType;
  categoryIds: string[]; // empty means all categories
  paymentStatus: ReportPaymentStatusFilter;
  includeNotes: boolean;
  includeCharts: boolean;
  includeLegacyCarry: boolean;
  includeForecasts: boolean;
}

export interface ReportDatabaseSource {
  accounts: ReadonlyArray<AccountBalanceViewRow>;
  transactions: ReadonlyArray<TransactionRow>;
  categories: ReadonlyArray<CategoryRow>;
  salaryPeriods: ReadonlyArray<SalaryPeriodRow>;
  dailyEarnings: ReadonlyArray<DailyEarningRow>;
  payoutRecords: ReadonlyArray<PayoutRecordRow>;
  legacyCarries: ReadonlyArray<LegacyCarryRow>;
  legacyAdjustments: ReadonlyArray<LegacyAdjustmentRow>;
  liabilities: ReadonlyArray<LiabilityRow>;
  liabilityPayments: ReadonlyArray<LiabilityPaymentRow>;
  commitments: ReadonlyArray<CommitmentRow>;
  budgets: ReadonlyArray<BudgetRow>;
  budgetCategories: ReadonlyArray<BudgetCategoryRow>;
  savingsGoals: ReadonlyArray<SavingsGoalRow>;
  savingsContributions: ReadonlyArray<SavingsContributionRow>;
}

export interface ReportSalaryRow {
  period: SalaryPeriodRow;
  reconciliation: PayoutReconciliationSummary;
  dailyEntryCount: number;
}

export interface ReportBudgetPerformanceRow {
  budget: BudgetRow;
  actualSpentPaise: number;
  remainingPaise: number;
  usagePct: number;
  isExceeded: boolean;
  isWarning: boolean;
  categories: Array<{
    categoryId: string;
    categoryName: string;
    allocatedPaise: number;
    spentPaise: number;
  }>;
}

export interface ReportDailyCashFlowPoint {
  date: string;
  incomePaise: number;
  expensePaise: number;
  repaymentPaise: number;
  netCashFlowPaise: number;
}

export interface GeneratedReport {
  meta: {
    reportType: ReportTypeId;
    title: string;
    description: string;
    generatedAtIso: string;
    timeZone: string;
    filters: ReportFilterConfig;
    postedTransactionCount: number;
    voidedExcludedCount: number;
    voidedAuditCount: number;
  };
  liquiditySnapshot: {
    actualCashBalancePaise: number;
    activeCommitmentsPaise: number;
    reservedSavingsPaise: number;
    safeToSpendPaise: number;
    legacyOutstandingPaise: number;
    activeLiabilitiesOutstandingPaise: number;
  };
  periodTotals: {
    totalIncomePaise: number;
    totalExpensePaise: number;
    totalRepaymentPaise: number;
    totalTransferInPaise: number;
    totalTransferOutPaise: number;
    netCashFlowPaise: number;
  };
  transactions: TransactionRow[];
  voidedAuditTransactions: TransactionRow[];
  categoryBreakdown: CategoryBreakdownItem[];
  dailyCashFlow: ReportDailyCashFlowPoint[];
  salaryRows: ReportSalaryRow[];
  salaryTotals: {
    expectedNetPaise: number;
    actualNetReceivedPaise: number;
    estimatedTdsPaise: number;
    actualTdsWithheldPaise: number;
    varianceNetPaise: number;
  };
  legacyCarries: LegacyCarryRow[];
  legacyAdjustments: LegacyAdjustmentRow[];
  liabilities: LiabilityRow[];
  liabilityPayments: LiabilityPaymentRow[];
  budgetPerformance: ReportBudgetPerformanceRow[];
  savingsGoals: SavingsGoalRow[];
  savingsContributions: SavingsContributionRow[];
  forecast: CashFlowForecastOutput | null;
  reconciliationChecks: {
    categoryBreakdownMatchesLedger: boolean;
    transactionTotalsMatchRows: boolean;
    legacyExcludedFromCash: boolean;
  };
}

function getEffectiveTxnTypes(filters: ReportFilterConfig): TransactionType[] | undefined {
  if (filters.txnType !== 'all') return [filters.txnType];
  switch (filters.reportType) {
    case 'income':
      return ['income'];
    case 'expense':
    case 'category_expense':
      return ['expense'];
    default:
      return undefined;
  }
}

/**
 * Generates a fully reconciled, database-backed report dataset from raw database tables.
 * Enforces strict separation between Actual Cash, Legacy Carry, and Estimated Forecasts.
 */
export function buildGeneratedReport(
  source: ReportDatabaseSource,
  filters: ReportFilterConfig,
  options: { timeZone?: string; generatedAtIso?: string } = {}
): GeneratedReport {
  const timeZone = options.timeZone ?? 'Asia/Kolkata';
  const generatedAtIso = options.generatedAtIso ?? new Date().toISOString();
  const definition =
    REPORT_TYPE_DEFINITIONS.find((d) => d.id === filters.reportType) ?? REPORT_TYPE_DEFINITIONS[0];

  const effectiveTxnTypes = getEffectiveTxnTypes(filters);
  const categoryMap = new Map(source.categories.map((c) => [c.id, c]));

  // Reconcile posted ledger rows first so voided entries never enter financial sums
  const reconciled = buildReconciledReportDataset(source.transactions, source.categories, {
    startDate: filters.startDate || undefined,
    endDate: filters.endDate || undefined,
    timeZone,
    accountId: filters.accountId !== 'all' ? filters.accountId : undefined,
    categoryIds: filters.categoryIds.length > 0 ? filters.categoryIds : undefined,
    txnTypes: effectiveTxnTypes,
    includeVoided: false,
  });

  // Separately collect voided transactions for audit visibility when requested
  const voidedAuditTransactions =
    filters.paymentStatus === 'posted'
      ? []
      : source.transactions.filter((txn) => {
          if (txn.status !== 'voided') return false;
          if (filters.accountId !== 'all' && txn.account_id !== filters.accountId) return false;
          if (filters.categoryIds.length > 0 && (!txn.category_id || !filters.categoryIds.includes(txn.category_id))) {
            return false;
          }
          if (effectiveTxnTypes && !effectiveTxnTypes.includes(txn.txn_type)) return false;
          if (filters.startDate && filters.endDate) {
            return isDateInRange(txn.txn_date, filters.startDate, filters.endDate);
          }
          return true;
        });

  const displayedTransactions =
    filters.paymentStatus === 'voided'
      ? voidedAuditTransactions
      : filters.paymentStatus === 'all'
      ? [...reconciled.transactions, ...voidedAuditTransactions].sort((a, b) =>
          b.txn_date.localeCompare(a.txn_date)
        )
      : reconciled.transactions;

  // Compute current liquidity snapshot (Actual Cash excludes Legacy Carry)
  const activeAccounts = source.accounts.filter((a) => !a.is_archived);
  const scopedAccounts =
    filters.accountId !== 'all'
      ? activeAccounts.filter((a) => a.account_id === filters.accountId)
      : activeAccounts;

  const actualCashBalancePaise = scopedAccounts.reduce(
    (acc, a) => addPaise(acc, a.current_balance_paise),
    0
  );
  const activeCommitmentsPaise = computeActiveCommitmentsPaise(source.commitments);
  const reservedSavingsPaise = computeReservedSavingsPaise(source.savingsGoals);
  const safeToSpendPaise = subtractPaise(
    actualCashBalancePaise,
    addPaise(activeCommitmentsPaise, reservedSavingsPaise)
  );
  const legacySummary = computeLegacyCarrySummary(source.legacyCarries);
  const activeLiabilitiesOutstandingPaise = source.liabilities
    .filter((l) => l.status === 'active')
    .reduce((acc, l) => addPaise(acc, l.outstanding_paise), 0);

  // Daily cash flow grouping across posted matching transactions
  const dailyMap = new Map<string, ReportDailyCashFlowPoint>();
  for (const txn of reconciled.transactions) {
    if (txn.status !== 'posted') continue;
    const entry = dailyMap.get(txn.txn_date) ?? {
      date: txn.txn_date,
      incomePaise: 0,
      expensePaise: 0,
      repaymentPaise: 0,
      netCashFlowPaise: 0,
    };
    if (txn.txn_type === 'income' || (txn.txn_type === 'adjustment' && txn.direction === 'credit')) {
      entry.incomePaise = addPaise(entry.incomePaise, txn.amount_paise);
    } else if (
      txn.txn_type === 'expense' ||
      (txn.txn_type === 'adjustment' && txn.direction === 'debit')
    ) {
      entry.expensePaise = addPaise(entry.expensePaise, txn.amount_paise);
    } else if (txn.txn_type === 'repayment') {
      entry.repaymentPaise = addPaise(entry.repaymentPaise, txn.amount_paise);
    }
    entry.netCashFlowPaise = subtractPaise(
      entry.incomePaise,
      addPaise(entry.expensePaise, entry.repaymentPaise)
    );
    dailyMap.set(txn.txn_date, entry);
  }
  const dailyCashFlow = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  // Salary & Payout rows overlapping filter date range
  const matchingSalaryPeriods = source.salaryPeriods.filter((p) => {
    if (!filters.startDate || !filters.endDate) return true;
    return p.period_end >= filters.startDate && p.period_start <= filters.endDate;
  });

  const salaryRows: ReportSalaryRow[] = matchingSalaryPeriods.map((period) => {
    const periodDaily = source.dailyEarnings.filter((d) => d.salary_period_id === period.id);
    const reconciliation = computePayoutReconciliation(period, periodDaily, source.payoutRecords);
    return {
      period,
      reconciliation,
      dailyEntryCount: periodDaily.length,
    };
  });

  const salaryTotals = salaryRows.reduce(
    (acc, row) => ({
      expectedNetPaise: addPaise(acc.expectedNetPaise, row.reconciliation.expected.expectedNetPayoutPaise),
      actualNetReceivedPaise: addPaise(acc.actualNetReceivedPaise, row.reconciliation.actualNetReceivedPaise),
      estimatedTdsPaise: addPaise(acc.estimatedTdsPaise, row.reconciliation.expected.estimatedTdsPaise),
      actualTdsWithheldPaise: addPaise(acc.actualTdsWithheldPaise, row.reconciliation.actualTdsWithheldPaise),
      varianceNetPaise: addPaise(acc.varianceNetPaise, row.reconciliation.varianceNetPaise),
    }),
    {
      expectedNetPaise: 0,
      actualNetReceivedPaise: 0,
      estimatedTdsPaise: 0,
      actualTdsWithheldPaise: 0,
      varianceNetPaise: 0,
    }
  );

  // Legacy & Liability filtered records
  const filteredAdjustments = source.legacyAdjustments.filter((adj) => {
    if (!filters.startDate || !filters.endDate) return true;
    const adjDate = adj.created_at.slice(0, 10);
    return isDateInRange(adjDate, filters.startDate, filters.endDate);
  });

  const filteredLiabilityPayments = source.liabilityPayments.filter((lp) => {
    if (filters.paymentStatus === 'posted' && lp.status !== 'posted') return false;
    if (filters.paymentStatus === 'voided' && lp.status !== 'voided') return false;
    if (filters.accountId !== 'all' && lp.account_id !== filters.accountId) return false;
    if (filters.startDate && filters.endDate) {
      return isDateInRange(lp.payment_date, filters.startDate, filters.endDate);
    }
    return true;
  });

  // Budget performance rows
  const matchingBudgets = source.budgets.filter((b) => {
    if (!filters.startDate || !filters.endDate) return true;
    return b.end_date >= filters.startDate && b.start_date <= filters.endDate;
  });

  const budgetPerformance: ReportBudgetPerformanceRow[] = matchingBudgets.map((budget) => {
    const budgetTxns = source.transactions.filter(
      (t) =>
        t.status === 'posted' &&
        t.txn_type === 'expense' &&
        isDateInRange(t.txn_date, budget.start_date, budget.end_date) &&
        (filters.accountId === 'all' || t.account_id === filters.accountId)
    );
    const actualSpentPaise = budgetTxns.reduce((acc, t) => addPaise(acc, t.amount_paise), 0);
    const remainingPaise = subtractPaise(budget.total_limit_paise, actualSpentPaise);
    const usagePct =
      budget.total_limit_paise > 0
        ? Math.round((actualSpentPaise / budget.total_limit_paise) * 100)
        : 0;

    const allocs = source.budgetCategories.filter((bc) => bc.budget_id === budget.id);
    const categories = allocs.map((bc) => {
      const spentPaise = budgetTxns
        .filter((t) => t.category_id === bc.category_id)
        .reduce((acc, t) => addPaise(acc, t.amount_paise), 0);
      return {
        categoryId: bc.category_id,
        categoryName: categoryMap.get(bc.category_id)?.name ?? 'Category',
        allocatedPaise: bc.allocated_paise,
        spentPaise,
      };
    });

    return {
      budget,
      actualSpentPaise,
      remainingPaise,
      usagePct,
      isExceeded: actualSpentPaise > budget.total_limit_paise,
      isWarning: usagePct >= budget.alert_threshold_pct && actualSpentPaise <= budget.total_limit_paise,
      categories,
    };
  });

  // Savings contributions in date range
  const filteredSavingsContributions = source.savingsContributions.filter((sc) => {
    if (!filters.startDate || !filters.endDate) return true;
    return isDateInRange(sc.contribution_date, filters.startDate, filters.endDate);
  });

  // Optional 14-day forecast (clearly marked as non-guaranteed estimate)
  let forecast: CashFlowForecastOutput | null = null;
  if (filters.includeForecasts) {
    const today = getLocalDateString(new Date(generatedAtIso), timeZone);
    const forecastEnd = addDaysToIsoDate(today, 14);
    const expectedInflowsPaise = source.salaryPeriods
      .filter((p) => p.status === 'draft' || p.status === 'expected' || p.status === 'partially_received')
      .reduce((acc, p) => {
        const rec = computePayoutReconciliation(
          p,
          source.dailyEarnings.filter((d) => d.salary_period_id === p.id),
          source.payoutRecords
        );
        const remainingExpected = Math.max(
          0,
          subtractPaise(rec.expected.expectedNetPayoutPaise, rec.actualNetReceivedPaise)
        );
        return addPaise(acc, remainingExpected);
      }, 0);

    const lookbackStart = addDaysToIsoDate(today, -29);
    const recentExpenses = source.transactions
      .filter((t) => t.status === 'posted' && t.txn_type === 'expense' && isDateInRange(t.txn_date, lookbackStart, today))
      .reduce((acc, t) => addPaise(acc, t.amount_paise), 0);
    const averageDailySpendPaise = Math.round(recentExpenses / 30);

    forecast = computeCashFlowForecast({
      currentActualBalancePaise: actualCashBalancePaise,
      expectedInflowsPaise,
      expectedOutflowsPaise: addPaise(activeCommitmentsPaise, averageDailySpendPaise * 14),
      averageDailySpendPaise,
      startDate: today,
      endDate: forecastEnd,
    });
  }

  // Verify transaction row reconciliation against posted totals
  const postedRowsInDisplay = reconciled.transactions.filter((t) => t.status === 'posted');
  let checkIncome = 0;
  let checkExpense = 0;
  let checkRepayment = 0;
  for (const t of postedRowsInDisplay) {
    if (t.txn_type === 'income' || (t.txn_type === 'adjustment' && t.direction === 'credit')) {
      checkIncome = addPaise(checkIncome, t.amount_paise);
    } else if (t.txn_type === 'expense' || (t.txn_type === 'adjustment' && t.direction === 'debit')) {
      checkExpense = addPaise(checkExpense, t.amount_paise);
    } else if (t.txn_type === 'repayment') {
      checkRepayment = addPaise(checkRepayment, t.amount_paise);
    }
  }
  const transactionTotalsMatchRows =
    checkIncome === reconciled.totalIncomePaise &&
    checkExpense === reconciled.totalExpensePaise &&
    checkRepayment === reconciled.totalRepaymentPaise;

  return {
    meta: {
      reportType: filters.reportType,
      title: definition.label,
      description: definition.description,
      generatedAtIso,
      timeZone,
      filters,
      postedTransactionCount: reconciled.postedCount,
      voidedExcludedCount: reconciled.voidedExcludedCount,
      voidedAuditCount: voidedAuditTransactions.length,
    },
    liquiditySnapshot: {
      actualCashBalancePaise,
      activeCommitmentsPaise,
      reservedSavingsPaise,
      safeToSpendPaise,
      legacyOutstandingPaise: legacySummary.totalOutstandingPaise,
      activeLiabilitiesOutstandingPaise,
    },
    periodTotals: {
      totalIncomePaise: reconciled.totalIncomePaise,
      totalExpensePaise: reconciled.totalExpensePaise,
      totalRepaymentPaise: reconciled.totalRepaymentPaise,
      totalTransferInPaise: reconciled.totalTransferInPaise,
      totalTransferOutPaise: reconciled.totalTransferOutPaise,
      netCashFlowPaise: reconciled.netCashFlowPaise,
    },
    transactions: displayedTransactions,
    voidedAuditTransactions,
    categoryBreakdown: reconciled.categoryBreakdown,
    dailyCashFlow,
    salaryRows,
    salaryTotals,
    legacyCarries: filters.includeLegacyCarry || definition.focus === 'debt' ? [...source.legacyCarries] : [],
    legacyAdjustments:
      filters.includeLegacyCarry || definition.focus === 'debt' ? filteredAdjustments : [],
    liabilities: [...source.liabilities],
    liabilityPayments: filteredLiabilityPayments,
    budgetPerformance,
    savingsGoals: [...source.savingsGoals],
    savingsContributions: filteredSavingsContributions,
    forecast,
    reconciliationChecks: {
      categoryBreakdownMatchesLedger: reconciled.isReconciled,
      transactionTotalsMatchRows,
      legacyExcludedFromCash: true,
    },
  };
}

export function getReportPresetDates(
  preset: 'today' | 'week' | 'month' | 'year',
  anchorDate: string,
  weekBounds: { start: string; end: string },
  monthBounds: { start: string; end: string },
  yearBounds: { start: string; end: string }
): { startDate: string; endDate: string } {
  switch (preset) {
    case 'today':
      return { startDate: anchorDate, endDate: anchorDate };
    case 'week':
      return { startDate: weekBounds.start, endDate: weekBounds.end };
    case 'year':
      return { startDate: yearBounds.start, endDate: yearBounds.end };
    case 'month':
    default:
      return { startDate: monthBounds.start, endDate: monthBounds.end };
  }
}

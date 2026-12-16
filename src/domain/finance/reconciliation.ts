import type { CategoryRow, TransactionRow } from '@/types/database';
import { summarizePeriodLedger, type LedgerFilterOptions } from './ledger';
import { addPaise, assertSafePaise, subtractPaise } from './money';

export interface CategoryBreakdownItem {
  categoryId: string | null;
  categoryName: string;
  kind: 'income' | 'expense' | 'repayment' | 'other';
  totalPaise: number;
  transactionCount: number;
}

export interface ReconciledReportDataset {
  filters: LedgerFilterOptions;
  totalIncomePaise: number;
  totalExpensePaise: number;
  totalRepaymentPaise: number;
  totalTransferOutPaise: number;
  totalTransferInPaise: number;
  netCashFlowPaise: number;
  postedCount: number;
  voidedExcludedCount: number;
  transactions: TransactionRow[];
  categoryBreakdown: CategoryBreakdownItem[];
  isReconciled: boolean;
}

/**
 * Produces a database-reconciled report dataset from ledger rows and category definitions.
 * Guarantees that category breakdown sums match exact posted income, expense, and repayment totals.
 */
export function buildReconciledReportDataset(
  transactions: ReadonlyArray<TransactionRow>,
  categories: ReadonlyArray<Pick<CategoryRow, 'id' | 'name' | 'kind'>>,
  filters: LedgerFilterOptions = {}
): ReconciledReportDataset {
  const summary = summarizePeriodLedger(transactions, filters);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const buckets = new Map<string, CategoryBreakdownItem>();

  for (const txn of summary.matchingTransactions) {
    if (txn.status !== 'posted') continue;
    if (txn.txn_type === 'transfer_in' || txn.txn_type === 'transfer_out') continue;

    const category = txn.category_id ? categoryMap.get(txn.category_id) : undefined;
    const kind: CategoryBreakdownItem['kind'] =
      txn.txn_type === 'income' || (txn.txn_type === 'adjustment' && txn.direction === 'credit')
        ? 'income'
        : txn.txn_type === 'repayment'
        ? 'repayment'
        : 'expense';

    const key = `${kind}:${txn.category_id ?? 'uncategorized'}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.totalPaise = addPaise(existing.totalPaise, txn.amount_paise);
      existing.transactionCount += 1;
    } else {
      buckets.set(key, {
        categoryId: txn.category_id,
        categoryName: category?.name ?? 'Uncategorized',
        kind,
        totalPaise: txn.amount_paise,
        transactionCount: 1,
      });
    }
  }

  const categoryBreakdown = Array.from(buckets.values()).sort((a, b) => b.totalPaise - a.totalPaise);

  const sumCatIncome = categoryBreakdown
    .filter((b) => b.kind === 'income')
    .reduce((acc, b) => addPaise(acc, b.totalPaise), 0);
  const sumCatExpense = categoryBreakdown
    .filter((b) => b.kind === 'expense')
    .reduce((acc, b) => addPaise(acc, b.totalPaise), 0);
  const sumCatRepayment = categoryBreakdown
    .filter((b) => b.kind === 'repayment')
    .reduce((acc, b) => addPaise(acc, b.totalPaise), 0);

  const isReconciled =
    sumCatIncome === summary.totalIncomePaise &&
    sumCatExpense === summary.totalExpensePaise &&
    sumCatRepayment === summary.totalRepaymentPaise;

  return {
    filters,
    totalIncomePaise: summary.totalIncomePaise,
    totalExpensePaise: summary.totalExpensePaise,
    totalRepaymentPaise: summary.totalRepaymentPaise,
    totalTransferOutPaise: summary.totalTransferOutPaise,
    totalTransferInPaise: summary.totalTransferInPaise,
    netCashFlowPaise: summary.netCashFlowPaise,
    postedCount: summary.postedCount,
    voidedExcludedCount: summary.voidedExcludedCount,
    transactions: summary.matchingTransactions,
    categoryBreakdown,
    isReconciled,
  };
}

/**
 * Computes discrepancy between computed ledger balance and bank statement balance.
 * Positive discrepancy means bank statement has more than ledger; negative means less.
 */
export function computeStatementDiscrepancyPaise(
  ledgerBalancePaise: number,
  statementBalancePaise: number
): number {
  assertSafePaise(ledgerBalancePaise, 'ledgerBalancePaise');
  assertSafePaise(statementBalancePaise, 'statementBalancePaise');
  return subtractPaise(statementBalancePaise, ledgerBalancePaise);
}

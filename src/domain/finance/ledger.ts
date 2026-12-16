import type { AccountRow, TransactionRow } from '@/types/database';
import { addPaise, assertSafePaise, subtractPaise } from './money';
import { isDateInRange, normalizeDateInTimezone } from './dates';

export interface AccountBalanceSummary {
  accountId: string;
  accountName: string;
  openingBalancePaise: number;
  postedCreditsPaise: number;
  postedDebitsPaise: number;
  currentBalancePaise: number;
}

export interface LedgerFilterOptions {
  startDate?: string;
  endDate?: string;
  timeZone?: string;
  accountId?: string;
  categoryIds?: string[];
  txnTypes?: TransactionRow['txn_type'][];
  includeVoided?: boolean;
}

export interface PeriodLedgerSummary {
  totalIncomePaise: number;
  totalExpensePaise: number;
  totalRepaymentPaise: number;
  totalTransferOutPaise: number;
  totalTransferInPaise: number;
  netCashFlowPaise: number;
  postedCount: number;
  voidedExcludedCount: number;
  matchingTransactions: TransactionRow[];
}

/**
 * Computes an individual account's cash balance from its opening balance and posted ledger transactions.
 *
 * Formula:
 *   Actual Balance = Opening Balance + Posted Credits - Posted Debits
 * Only `status === 'posted'` transactions on or after `opening_balance_date` are included.
 * Historical legacy carry and expected payouts never enter this calculation.
 */
export function computeAccountBalance(
  account: Pick<AccountRow, 'id' | 'name' | 'opening_balance_paise' | 'opening_balance_date'>,
  transactions: ReadonlyArray<
    Pick<TransactionRow, 'account_id' | 'status' | 'direction' | 'amount_paise' | 'txn_date'>
  >
): AccountBalanceSummary {
  assertSafePaise(account.opening_balance_paise, 'opening_balance_paise');

  let postedCreditsPaise = 0;
  let postedDebitsPaise = 0;

  for (const txn of transactions) {
    if (txn.account_id !== account.id) continue;
    if (txn.status !== 'posted') continue;
    if (txn.txn_date < account.opening_balance_date) continue;

    assertSafePaise(txn.amount_paise, 'txn.amount_paise');
    if (txn.amount_paise <= 0) {
      throw new Error('Posted transaction amount must be positive.');
    }

    if (txn.direction === 'credit') {
      postedCreditsPaise = addPaise(postedCreditsPaise, txn.amount_paise);
    } else {
      postedDebitsPaise = addPaise(postedDebitsPaise, txn.amount_paise);
    }
  }

  const currentBalancePaise = subtractPaise(
    addPaise(account.opening_balance_paise, postedCreditsPaise),
    postedDebitsPaise
  );

  return {
    accountId: account.id,
    accountName: account.name,
    openingBalancePaise: account.opening_balance_paise,
    postedCreditsPaise,
    postedDebitsPaise,
    currentBalancePaise,
  };
}

/**
 * Computes total Actual Cash Balance across all active (non-archived) user accounts.
 *
 * @param accounts - User accounts.
 * @param transactions - Posted and voided ledger rows.
 * @param includeArchived - Optional flag to include archived accounts (default false).
 * @returns Total cash balance in integer paise.
 */
export function computeTotalActualCashPaise(
  accounts: ReadonlyArray<
    Pick<AccountRow, 'id' | 'name' | 'opening_balance_paise' | 'opening_balance_date' | 'is_archived'>
  >,
  transactions: ReadonlyArray<
    Pick<TransactionRow, 'account_id' | 'status' | 'direction' | 'amount_paise' | 'txn_date'>
  >,
  includeArchived = false
): number {
  let total = 0;
  for (const account of accounts) {
    if (!includeArchived && account.is_archived) continue;
    const summary = computeAccountBalance(account, transactions);
    total = addPaise(total, summary.currentBalancePaise);
  }
  return total;
}

/**
 * Validates and constructs paired ledger legs for an internal transfer between two user accounts.
 * Guarantees total cash across both accounts remains invariant.
 */
export function buildInternalTransferLegs(input: {
  userId: string;
  fromAccountId: string;
  toAccountId: string;
  amountPaise: number;
  txnDate: string;
  description?: string;
  notes?: string | null;
  transferGroupId: string;
  idempotencyKey?: string;
}): [Omit<TransactionRow, 'id' | 'created_at' | 'updated_at'>, Omit<TransactionRow, 'id' | 'created_at' | 'updated_at'>] {
  if (input.fromAccountId === input.toAccountId) {
    throw new Error('Source and destination accounts must be different for an internal transfer.');
  }
  assertSafePaise(input.amountPaise, 'transfer amount');
  if (input.amountPaise <= 0) {
    throw new Error('Transfer amount must be greater than zero paise.');
  }

  const baseDesc = input.description?.trim() || 'Internal Transfer';

  const outLeg: Omit<TransactionRow, 'id' | 'created_at' | 'updated_at'> = {
    user_id: input.userId,
    account_id: input.fromAccountId,
    category_id: null,
    txn_type: 'transfer_out',
    direction: 'debit',
    amount_paise: input.amountPaise,
    txn_date: input.txnDate,
    description: baseDesc,
    notes: input.notes ?? null,
    payment_method: 'bank_transfer',
    reference_number: null,
    status: 'posted',
    void_reason: null,
    voided_at: null,
    reverses_txn_id: null,
    transfer_group_id: input.transferGroupId,
    source_type: 'manual',
    source_id: null,
    idempotency_key: input.idempotencyKey ? `${input.idempotencyKey}:out` : null,
  };

  const inLeg: Omit<TransactionRow, 'id' | 'created_at' | 'updated_at'> = {
    ...outLeg,
    account_id: input.toAccountId,
    txn_type: 'transfer_in',
    direction: 'credit',
    idempotency_key: input.idempotencyKey ? `${input.idempotencyKey}:in` : null,
  };

  return [outLeg, inLeg];
}

/**
 * Filters transactions strictly by user parameters and computes reconciled period totals.
 *
 * Rules:
 * - Voided transactions are never included in posted financial totals.
 * - Internal transfers (`transfer_in`, `transfer_out`) are tracked separately and excluded from
 *   income/expense totals so moving cash between user accounts does not inflate income or spending.
 */
export function summarizePeriodLedger(
  transactions: ReadonlyArray<TransactionRow>,
  filters: LedgerFilterOptions = {}
): PeriodLedgerSummary {
  const timeZone = filters.timeZone ?? 'Asia/Kolkata';

  let totalIncomePaise = 0;
  let totalExpensePaise = 0;
  let totalRepaymentPaise = 0;
  let totalTransferOutPaise = 0;
  let totalTransferInPaise = 0;
  let postedCount = 0;
  let voidedExcludedCount = 0;
  const matchingTransactions: TransactionRow[] = [];

  for (const txn of transactions) {
    if (filters.accountId && txn.account_id !== filters.accountId) continue;
    if (filters.categoryIds && filters.categoryIds.length > 0) {
      if (!txn.category_id || !filters.categoryIds.includes(txn.category_id)) continue;
    }
    if (filters.txnTypes && filters.txnTypes.length > 0) {
      if (!filters.txnTypes.includes(txn.txn_type)) continue;
    }

    const effectiveDate = normalizeDateInTimezone(txn.txn_date, timeZone);
    if (filters.startDate && filters.endDate) {
      if (!isDateInRange(effectiveDate, filters.startDate, filters.endDate)) continue;
    } else if (filters.startDate && effectiveDate < filters.startDate) {
      continue;
    } else if (filters.endDate && effectiveDate > filters.endDate) {
      continue;
    }

    if (txn.status === 'voided') {
      voidedExcludedCount += 1;
      if (filters.includeVoided) {
        matchingTransactions.push(txn);
      }
      continue;
    }

    assertSafePaise(txn.amount_paise, 'txn.amount_paise');
    postedCount += 1;
    matchingTransactions.push(txn);

    switch (txn.txn_type) {
      case 'income':
        totalIncomePaise = addPaise(totalIncomePaise, txn.amount_paise);
        break;
      case 'expense':
        totalExpensePaise = addPaise(totalExpensePaise, txn.amount_paise);
        break;
      case 'repayment':
        totalRepaymentPaise = addPaise(totalRepaymentPaise, txn.amount_paise);
        break;
      case 'transfer_out':
        totalTransferOutPaise = addPaise(totalTransferOutPaise, txn.amount_paise);
        break;
      case 'transfer_in':
        totalTransferInPaise = addPaise(totalTransferInPaise, txn.amount_paise);
        break;
      case 'adjustment':
        if (txn.direction === 'credit') {
          totalIncomePaise = addPaise(totalIncomePaise, txn.amount_paise);
        } else {
          totalExpensePaise = addPaise(totalExpensePaise, txn.amount_paise);
        }
        break;
    }
  }

  const netCashFlowPaise = subtractPaise(
    addPaise(totalIncomePaise, totalTransferInPaise),
    addPaise(totalExpensePaise, totalRepaymentPaise, totalTransferOutPaise)
  );

  return {
    totalIncomePaise,
    totalExpensePaise,
    totalRepaymentPaise,
    totalTransferOutPaise,
    totalTransferInPaise,
    netCashFlowPaise,
    postedCount,
    voidedExcludedCount,
    matchingTransactions,
  };
}

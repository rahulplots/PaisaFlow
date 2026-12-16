import type {
  AccountRow,
  CommitmentRow,
  LegacyAdjustmentType,
  LegacyCarryRow,
  LiabilityRow,
  TransactionRow,
} from '@/types/database';
import { computeTotalActualCashPaise } from './ledger';
import { addPaise, assertSafePaise, subtractPaise } from './money';

export interface SavingsGoalReservationInput {
  status: 'active' | 'completed' | 'paused';
  current_amount_paise: number;
  reserve_from_safe_to_spend: boolean;
}

export interface LegacyCarrySummary {
  totalInitialPaise: number;
  totalOutstandingPaise: number;
  activeCount: number;
  settledCount: number;
  writtenOffCount: number;
}

export interface FinancialPositionSummary {
  actualCashBalancePaise: number;
  activeCommitmentsPaise: number;
  reservedSavingsPaise: number;
  safeToSpendPaise: number;
  legacyOutstandingPaise: number;
  activeLiabilitiesOutstandingPaise: number;
}

/**
 * Aggregates historical Legacy Carry balances without touching Actual Cash Balance.
 */
export function computeLegacyCarrySummary(
  legacyCarries: ReadonlyArray<
    Pick<LegacyCarryRow, 'initial_amount_paise' | 'outstanding_paise' | 'status'>
  >
): LegacyCarrySummary {
  let totalInitialPaise = 0;
  let totalOutstandingPaise = 0;
  let activeCount = 0;
  let settledCount = 0;
  let writtenOffCount = 0;

  for (const item of legacyCarries) {
    assertSafePaise(item.initial_amount_paise, 'legacy.initial_amount_paise');
    assertSafePaise(item.outstanding_paise, 'legacy.outstanding_paise');

    totalInitialPaise = addPaise(totalInitialPaise, item.initial_amount_paise);

    if (item.status === 'active') {
      activeCount += 1;
      totalOutstandingPaise = addPaise(totalOutstandingPaise, item.outstanding_paise);
    } else if (item.status === 'settled') {
      settledCount += 1;
    } else if (item.status === 'written_off') {
      writtenOffCount += 1;
    }
  }

  return {
    totalInitialPaise,
    totalOutstandingPaise,
    activeCount,
    settledCount,
    writtenOffCount,
  };
}

/**
 * Calculates total active reserved obligations that reduce Safe-to-Spend.
 *
 * Formula:
 *   Active Commitments = SUM(max(0, planned_amount_paise - fulfilled_amount_paise))
 *   where is_active === true and status === 'active'.
 */
export function computeActiveCommitmentsPaise(
  commitments: ReadonlyArray<
    Pick<CommitmentRow, 'planned_amount_paise' | 'fulfilled_amount_paise' | 'is_active' | 'status'>
  >
): number {
  let reserved = 0;
  for (const c of commitments) {
    if (!c.is_active || c.status !== 'active') continue;
    assertSafePaise(c.planned_amount_paise, 'commitment.planned_amount_paise');
    assertSafePaise(c.fulfilled_amount_paise, 'commitment.fulfilled_amount_paise');
    const remaining = Math.max(0, subtractPaise(c.planned_amount_paise, c.fulfilled_amount_paise));
    reserved = addPaise(reserved, remaining);
  }
  return reserved;
}

/**
 * Calculates savings amounts explicitly marked by the user to be reserved out of Safe-to-Spend.
 */
export function computeReservedSavingsPaise(
  savingsGoals: ReadonlyArray<SavingsGoalReservationInput>
): number {
  let reserved = 0;
  for (const goal of savingsGoals) {
    if (goal.status !== 'active' || !goal.reserve_from_safe_to_spend) continue;
    assertSafePaise(goal.current_amount_paise, 'savingsGoal.current_amount_paise');
    reserved = addPaise(reserved, goal.current_amount_paise);
  }
  return reserved;
}

/**
 * Computes the complete four-pillar PaisaFlow Financial Position:
 * 1. Actual Cash Balance (never reduced by Legacy Carry)
 * 2. Active Commitments (+ explicitly reserved savings)
 * 3. Safe-to-Spend = Actual Cash Balance - Active Reserved Amounts
 * 4. Legacy Outstanding (strictly isolated historical obligations)
 */
export function computeFinancialPosition(input: {
  accounts: ReadonlyArray<
    Pick<AccountRow, 'id' | 'name' | 'opening_balance_paise' | 'opening_balance_date' | 'is_archived'>
  >;
  transactions: ReadonlyArray<
    Pick<TransactionRow, 'account_id' | 'status' | 'direction' | 'amount_paise' | 'txn_date'>
  >;
  legacyCarries: ReadonlyArray<
    Pick<LegacyCarryRow, 'initial_amount_paise' | 'outstanding_paise' | 'status'>
  >;
  commitments: ReadonlyArray<
    Pick<CommitmentRow, 'planned_amount_paise' | 'fulfilled_amount_paise' | 'is_active' | 'status'>
  >;
  liabilities?: ReadonlyArray<Pick<LiabilityRow, 'outstanding_paise' | 'status'>>;
  savingsGoals?: ReadonlyArray<SavingsGoalReservationInput>;
}): FinancialPositionSummary {
  const actualCashBalancePaise = computeTotalActualCashPaise(input.accounts, input.transactions);
  const activeCommitmentsPaise = computeActiveCommitmentsPaise(input.commitments);
  const reservedSavingsPaise = computeReservedSavingsPaise(input.savingsGoals ?? []);
  const totalReserved = addPaise(activeCommitmentsPaise, reservedSavingsPaise);
  const safeToSpendPaise = subtractPaise(actualCashBalancePaise, totalReserved);
  const legacySummary = computeLegacyCarrySummary(input.legacyCarries);

  let activeLiabilitiesOutstandingPaise = 0;
  for (const liability of input.liabilities ?? []) {
    if (liability.status === 'active' || liability.status === 'paused') {
      assertSafePaise(liability.outstanding_paise, 'liability.outstanding_paise');
      activeLiabilitiesOutstandingPaise = addPaise(
        activeLiabilitiesOutstandingPaise,
        liability.outstanding_paise
      );
    }
  }

  return {
    actualCashBalancePaise,
    activeCommitmentsPaise,
    reservedSavingsPaise,
    safeToSpendPaise,
    legacyOutstandingPaise: legacySummary.totalOutstandingPaise,
    activeLiabilitiesOutstandingPaise,
  };
}

export interface DebtRepaymentSimulationInput {
  accountBalancePaise: number;
  debtOutstandingPaise: number;
  amountPaise: number;
  idempotencyKey?: string;
  processedIdempotencyKeys?: ReadonlySet<string>;
}

export interface DebtRepaymentSimulationResult {
  deduplicated: boolean;
  nextAccountBalancePaise: number;
  nextDebtOutstandingPaise: number;
  nextDebtStatus: 'active' | 'settled';
}

/**
 * Pure business-rule verifier for debt/legacy repayments.
 * Enforces single-deduction, overpayment protection, and duplicate submission prevention.
 */
export function simulateDebtRepayment(
  input: DebtRepaymentSimulationInput
): DebtRepaymentSimulationResult {
  assertSafePaise(input.accountBalancePaise, 'accountBalancePaise');
  assertSafePaise(input.debtOutstandingPaise, 'debtOutstandingPaise');
  assertSafePaise(input.amountPaise, 'amountPaise');

  if (input.amountPaise <= 0) {
    throw new Error('Repayment amount must be greater than zero paise.');
  }

  if (input.idempotencyKey && input.processedIdempotencyKeys?.has(input.idempotencyKey)) {
    return {
      deduplicated: true,
      nextAccountBalancePaise: input.accountBalancePaise,
      nextDebtOutstandingPaise: input.debtOutstandingPaise,
      nextDebtStatus: input.debtOutstandingPaise === 0 ? 'settled' : 'active',
    };
  }

  if (input.amountPaise > input.debtOutstandingPaise) {
    throw new Error(
      `Repayment (${input.amountPaise} paise) exceeds remaining outstanding (${input.debtOutstandingPaise} paise).`
    );
  }

  const nextAccountBalancePaise = subtractPaise(input.accountBalancePaise, input.amountPaise);
  const nextDebtOutstandingPaise = subtractPaise(input.debtOutstandingPaise, input.amountPaise);

  return {
    deduplicated: false,
    nextAccountBalancePaise,
    nextDebtOutstandingPaise,
    nextDebtStatus: nextDebtOutstandingPaise === 0 ? 'settled' : 'active',
  };
}

export interface LegacyAdjustmentResult {
  previousOutstandingPaise: number;
  newOutstandingPaise: number;
  nextStatus: 'active' | 'settled' | 'written_off';
  actualCashDeltaPaise: 0;
}

/**
 * Pure business-rule verifier for non-cash Legacy Carry adjustments and confirmed write-offs.
 * Guarantees a mandatory reason, non-negative resulting debt, and zero impact on Actual Cash Balance.
 */
export function applyLegacyAdjustment(input: {
  currentOutstandingPaise: number;
  adjustmentType: LegacyAdjustmentType;
  deltaPaise: number;
  reason: string;
  confirmedByUser: boolean;
}): LegacyAdjustmentResult {
  assertSafePaise(input.currentOutstandingPaise, 'currentOutstandingPaise');
  assertSafePaise(input.deltaPaise, 'deltaPaise');

  if (!input.confirmedByUser) {
    throw new Error('Legacy carry adjustments and write-offs require explicit user confirmation.');
  }
  if (!input.reason || input.reason.trim().length === 0) {
    throw new Error('Every legacy carry adjustment must include an audit reason.');
  }
  if (input.deltaPaise === 0) {
    throw new Error('Adjustment delta cannot be zero.');
  }
  if (input.adjustmentType === 'write_off' && input.deltaPaise > 0) {
    throw new Error('Write-off adjustment delta must be negative.');
  }
  if (input.adjustmentType === 'increase' && input.deltaPaise < 0) {
    throw new Error('Increase adjustment delta must be positive.');
  }

  const newOutstandingPaise = addPaise(input.currentOutstandingPaise, input.deltaPaise);
  if (newOutstandingPaise < 0) {
    throw new Error('Legacy adjustment cannot reduce outstanding debt below zero.');
  }

  const nextStatus =
    input.adjustmentType === 'write_off' && newOutstandingPaise === 0
      ? 'written_off'
      : newOutstandingPaise === 0
      ? 'settled'
      : 'active';

  return {
    previousOutstandingPaise: input.currentOutstandingPaise,
    newOutstandingPaise,
    nextStatus,
    actualCashDeltaPaise: 0,
  };
}

import { describe, expect, it } from 'vitest';
import {
  addPaise,
  applyLegacyAdjustment,
  bpsOfPaise,
  buildInternalTransferLegs,
  buildReconciledReportDataset,
  computeAccountBalance,
  computeCashFlowForecast,
  computeFinancialPosition,
  computePeriodExpectedPayout,
  computePayoutReconciliation,
  computeTotalActualCashPaise,
  formatInr,
  getMonthBounds,
  getWeekBounds,
  normalizeDateInTimezone,
  parseInrToPaise,
  simulateDebtRepayment,
  subtractPaise,
} from '@/domain/finance';
import type {
  AccountRow,
  CategoryRow,
  CommitmentRow,
  DailyEarningRow,
  LegacyCarryRow,
  PayoutRecordRow,
  SalaryPeriodRow,
  TransactionRow,
} from '@/types/database';

const USER_ID = '00000000-0000-0000-0000-000000000001';
const BANK_ID = '11111111-1111-1111-1111-111111111111';
const CASH_ID = '22222222-2222-2222-2222-222222222222';
const CAT_EXPENSE_ID = '33333333-3333-3333-3333-333333333333';
const CAT_INCOME_ID = '44444444-4444-4444-4444-444444444444';

function makeAccount(overrides: Partial<AccountRow> = {}): AccountRow {
  return {
    id: BANK_ID,
    user_id: USER_ID,
    name: 'Primary Bank',
    account_type: 'bank',
    institution_name: 'SBI',
    account_number_last4: '1234',
    opening_balance_paise: 150_000, // ₹1,500.00
    opening_balance_date: '2026-12-01',
    is_default: true,
    is_archived: false,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function makeTxn(overrides: Partial<TransactionRow> = {}): TransactionRow {
  return {
    id: 'txn-1',
    user_id: USER_ID,
    account_id: BANK_ID,
    category_id: CAT_EXPENSE_ID,
    txn_type: 'expense',
    direction: 'debit',
    amount_paise: 10_000, // ₹100.00
    txn_date: '2026-12-01',
    description: 'Fuel',
    notes: null,
    payment_method: 'upi',
    reference_number: null,
    status: 'posted',
    void_reason: null,
    voided_at: null,
    reverses_txn_id: null,
    transfer_group_id: null,
    source_type: 'manual',
    source_id: null,
    idempotency_key: null,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...overrides,
  };
}

function makeLegacy(overrides: Partial<LegacyCarryRow> = {}): LegacyCarryRow {
  return {
    id: 'legacy-1',
    user_id: USER_ID,
    title: 'Initial Provisional Legacy Carry',
    creditor_name: null,
    category: 'historical_debt',
    initial_amount_paise: 70_000, // ₹700.00
    outstanding_paise: 70_000,
    is_provisional: true,
    is_included_in_planning: false,
    incurred_before_date: '2026-11-30',
    status: 'active',
    notes: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

describe('PaisaFlow Financial Engine — Mandatory Test Suite (Tests 1–12)', () => {
  it('Test 1: Legacy debt exclusion — Bank ₹1,500 + Legacy ₹700 keeps Bank Balance = ₹1,500', () => {
    const accounts = [makeAccount({ opening_balance_paise: 150_000 })];
    const legacyCarries = [makeLegacy({ outstanding_paise: 70_000 })];

    const position = computeFinancialPosition({
      accounts,
      transactions: [],
      legacyCarries,
      commitments: [],
    });

    expect(position.actualCashBalancePaise).toBe(150_000);
    expect(position.legacyOutstandingPaise).toBe(70_000);
    expect(position.safeToSpendPaise).toBe(150_000);
  });

  it('Test 2: New expense — Bank ₹1,500 minus Expense ₹100 equals ₹1,400', () => {
    const account = makeAccount({ opening_balance_paise: 150_000 });
    const expense = makeTxn({ txn_type: 'expense', direction: 'debit', amount_paise: 10_000 });

    const balance = computeAccountBalance(account, [expense]);
    expect(balance.currentBalancePaise).toBe(140_000);
  });

  it('Test 3: Partial repayment — Bank ₹1,400, Legacy ₹700, Repayment ₹200 -> Bank ₹1,200 & Legacy ₹500', () => {
    const account = makeAccount({ opening_balance_paise: 140_000 });
    const sim = simulateDebtRepayment({
      accountBalancePaise: 140_000,
      debtOutstandingPaise: 70_000,
      amountPaise: 20_000,
      idempotencyKey: 'repay-200-key',
    });

    expect(sim.nextAccountBalancePaise).toBe(120_000);
    expect(sim.nextDebtOutstandingPaise).toBe(50_000);
    expect(sim.nextDebtStatus).toBe('active');

    // Also verify ledger integration with single repayment transaction
    const repaymentTxn = makeTxn({
      id: 'txn-repay-1',
      txn_type: 'repayment',
      direction: 'debit',
      amount_paise: 20_000,
      source_type: 'legacy_repayment',
    });
    const position = computeFinancialPosition({
      accounts: [account],
      transactions: [repaymentTxn],
      legacyCarries: [makeLegacy({ outstanding_paise: sim.nextDebtOutstandingPaise })],
      commitments: [],
    });
    expect(position.actualCashBalancePaise).toBe(120_000);
    expect(position.legacyOutstandingPaise).toBe(50_000);
  });

  it('Test 4: Expected salary — Expected payout ₹2,000 leaves Actual Bank Balance unchanged', () => {
    const accounts = [makeAccount({ opening_balance_paise: 150_000 })];
    const period: SalaryPeriodRow = {
      id: 'period-1',
      user_id: USER_ID,
      platform_name: 'BigBasket',
      period_start: '2026-11-23',
      period_end: '2026-11-29',
      expected_payout_date: '2026-12-02',
      tds_rate_bps: 0,
      tds_basis: 'gross_plus_incentives',
      fixed_deduction_paise: 0,
      status: 'expected',
      notes: null,
      created_at: '2026-11-23T00:00:00Z',
      updated_at: '2026-11-23T00:00:00Z',
    };
    const daily: DailyEarningRow[] = [
      {
        id: 'de-1',
        user_id: USER_ID,
        salary_period_id: 'period-1',
        earning_date: '2026-11-24',
        order_count: 18,
        order_earnings_paise: 180_000,
        incentives_paise: 20_000,
        other_earnings_paise: 0,
        deductions_paise: 0,
        notes: null,
        created_at: '2026-11-24T20:00:00Z',
        updated_at: '2026-11-24T20:00:00Z',
      },
    ];

    const expected = computePeriodExpectedPayout(period, daily);
    expect(expected.expectedNetPayoutPaise).toBe(200_000); // ₹2,000.00
    expect(expected.actualCashImpactPaise).toBe(0);
    expect(computeTotalActualCashPaise(accounts, [])).toBe(150_000);
  });

  it('Test 5: Actual salary received — Posted payout ₹2,000 increases bank balance by ₹2,000 exactly once', () => {
    const accounts = [makeAccount({ opening_balance_paise: 150_000 })];
    const period: SalaryPeriodRow = {
      id: 'period-1',
      user_id: USER_ID,
      platform_name: 'BigBasket',
      period_start: '2026-11-23',
      period_end: '2026-11-29',
      expected_payout_date: '2026-12-02',
      tds_rate_bps: 100, // 1%
      tds_basis: 'gross_plus_incentives',
      fixed_deduction_paise: 0,
      status: 'expected',
      notes: null,
      created_at: '2026-11-23T00:00:00Z',
      updated_at: '2026-11-23T00:00:00Z',
    };
    const payoutTxn = makeTxn({
      id: 'txn-payout-1',
      txn_type: 'income',
      direction: 'credit',
      amount_paise: 200_000,
      source_type: 'payout_reconciliation',
      source_id: period.id,
    });
    const payoutRecord: PayoutRecordRow = {
      id: 'pr-1',
      user_id: USER_ID,
      salary_period_id: period.id,
      account_id: BANK_ID,
      transaction_id: payoutTxn.id,
      received_date: '2026-12-02',
      gross_received_paise: 200_000,
      tds_withheld_paise: 0,
      other_deductions_paise: 0,
      net_received_paise: 200_000,
      reference_number: 'UTR12345',
      status: 'posted',
      idempotency_key: 'pr-key-1',
      notes: null,
      created_at: '2026-12-02T10:00:00Z',
    };

    const recon = computePayoutReconciliation(period, [], [payoutRecord]);
    expect(recon.actualNetReceivedPaise).toBe(200_000);
    expect(recon.recommendedStatus).toBe('received');
    expect(computeTotalActualCashPaise(accounts, [payoutTxn])).toBe(350_000);
  });

  it('Test 6: Internal transfer — ₹500 transfer between two accounts keeps total cash unchanged', () => {
    const accounts = [
      makeAccount({ id: BANK_ID, name: 'Bank', opening_balance_paise: 150_000 }),
      makeAccount({ id: CASH_ID, name: 'Cash Wallet', account_type: 'cash', opening_balance_paise: 30_000 }),
    ];
    const [outLeg, inLeg] = buildInternalTransferLegs({
      userId: USER_ID,
      fromAccountId: BANK_ID,
      toAccountId: CASH_ID,
      amountPaise: 50_000, // ₹500
      txnDate: '2026-12-01',
      transferGroupId: 'tg-1',
    });

    const txns: TransactionRow[] = [
      { ...outLeg, id: 't-out', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' },
      { ...inLeg, id: 't-in', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' },
    ];

    expect(computeAccountBalance(accounts[0], txns).currentBalancePaise).toBe(100_000);
    expect(computeAccountBalance(accounts[1], txns).currentBalancePaise).toBe(80_000);
    expect(computeTotalActualCashPaise(accounts, txns)).toBe(180_000);
  });

  it('Test 7: Legacy write-off — Writing off ₹100 reduces Legacy Outstanding by ₹100 and leaves Bank unchanged', () => {
    const accounts = [makeAccount({ opening_balance_paise: 150_000 })];
    const adj = applyLegacyAdjustment({
      currentOutstandingPaise: 70_000,
      adjustmentType: 'write_off',
      deltaPaise: -10_000,
      reason: 'Creditor waived ₹100 upon settlement review',
      confirmedByUser: true,
    });

    expect(adj.newOutstandingPaise).toBe(60_000);
    expect(adj.actualCashDeltaPaise).toBe(0);
    expect(computeTotalActualCashPaise(accounts, [])).toBe(150_000);
  });

  it('Test 8: New legacy obligation — Adding ₹300 to Legacy leaves Actual Bank Balance unchanged', () => {
    const accounts = [makeAccount({ opening_balance_paise: 150_000 })];
    const adj = applyLegacyAdjustment({
      currentOutstandingPaise: 70_000,
      adjustmentType: 'increase',
      deltaPaise: 30_000,
      reason: 'Remembered ₹300 pending petrol shop credit',
      confirmedByUser: true,
    });

    expect(adj.newOutstandingPaise).toBe(100_000);
    expect(adj.actualCashDeltaPaise).toBe(0);
    expect(computeTotalActualCashPaise(accounts, [])).toBe(150_000);
  });

  it('Test 9: Duplicate repayment prevention — Same idempotency key never double-deducts bank or debt', () => {
    const processed = new Set<string>();
    const first = simulateDebtRepayment({
      accountBalancePaise: 140_000,
      debtOutstandingPaise: 70_000,
      amountPaise: 20_000,
      idempotencyKey: 'idem-repay-001',
      processedIdempotencyKeys: processed,
    });
    expect(first.deduplicated).toBe(false);
    expect(first.nextAccountBalancePaise).toBe(120_000);
    expect(first.nextDebtOutstandingPaise).toBe(50_000);

    processed.add('idem-repay-001');

    const duplicate = simulateDebtRepayment({
      accountBalancePaise: first.nextAccountBalancePaise,
      debtOutstandingPaise: first.nextDebtOutstandingPaise,
      amountPaise: 20_000,
      idempotencyKey: 'idem-repay-001',
      processedIdempotencyKeys: processed,
    });
    expect(duplicate.deduplicated).toBe(true);
    expect(duplicate.nextAccountBalancePaise).toBe(120_000);
    expect(duplicate.nextDebtOutstandingPaise).toBe(50_000);
  });

  it('Test 10: Report reconciliation — Report totals match underlying posted records and exclude voided/out-of-filter rows', () => {
    const categories: Pick<CategoryRow, 'id' | 'name' | 'kind'>[] = [
      { id: CAT_INCOME_ID, name: 'Weekly Payout', kind: 'income' },
      { id: CAT_EXPENSE_ID, name: 'Fuel', kind: 'expense' },
    ];
    const txns: TransactionRow[] = [
      makeTxn({ id: 't1', txn_type: 'income', direction: 'credit', category_id: CAT_INCOME_ID, amount_paise: 200_000, txn_date: '2026-12-01' }),
      makeTxn({ id: 't2', txn_type: 'expense', direction: 'debit', category_id: CAT_EXPENSE_ID, amount_paise: 25_000, txn_date: '2026-12-02' }),
      makeTxn({ id: 't3', txn_type: 'expense', direction: 'debit', category_id: CAT_EXPENSE_ID, amount_paise: 99_900, txn_date: '2026-12-02', status: 'voided', void_reason: 'Duplicate entry', voided_at: '2026-12-02T11:00:00Z' }),
      makeTxn({ id: 't4', txn_type: 'expense', direction: 'debit', category_id: CAT_EXPENSE_ID, amount_paise: 15_000, txn_date: '2026-11-30' }),
    ];

    const report = buildReconciledReportDataset(txns, categories, {
      startDate: '2026-12-01',
      endDate: '2026-12-02',
      timeZone: 'Asia/Kolkata',
    });

    expect(report.isReconciled).toBe(true);
    expect(report.postedCount).toBe(2);
    expect(report.voidedExcludedCount).toBe(1);
    expect(report.totalIncomePaise).toBe(200_000);
    expect(report.totalExpensePaise).toBe(25_000);
    expect(report.netCashFlowPaise).toBe(175_000);
  });

  it('Test 11: Date boundaries & timezone — IST midnight timestamps map to exact local calendar dates', () => {
    // 2026-12-01T18:45:00Z is 2026-12-02 00:15 IST!
    expect(normalizeDateInTimezone('2026-12-01T18:45:00Z', 'Asia/Kolkata')).toBe('2026-12-02');
    // 2026-12-01T18:15:00Z is 2026-12-01 23:45 IST!
    expect(normalizeDateInTimezone('2026-12-01T18:15:00Z', 'Asia/Kolkata')).toBe('2026-12-01');

    const week = getWeekBounds('2026-12-02', 'monday');
    expect(week).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(getMonthBounds('2026-02-15')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });

  it('Test 12: Decimal precision — Repeated paise additions/subtractions have zero float error (0.1 + 0.2 === 0.3)', () => {
    const p1 = parseInrToPaise('0.10');
    const p2 = parseInrToPaise('0.20');
    const p3 = parseInrToPaise('19.99');
    expect(addPaise(p1, p2)).toBe(30);
    expect(formatInr(addPaise(p1, p2))).toBe('₹0.30');

    let running = 0;
    for (let i = 0; i < 1000; i += 1) {
      running = addPaise(running, p3);
    }
    for (let i = 0; i < 1000; i += 1) {
      running = subtractPaise(running, p1);
    }
    expect(running).toBe(1_989_000);
    expect(formatInr(running)).toBe('₹19,890.00');
  });
});

describe('Additional Financial Engine Edge Cases', () => {
  it('computes Safe-to-Spend accurately when active commitments & reserved savings exist', () => {
    const accounts = [makeAccount({ opening_balance_paise: 250_000 })]; // ₹2,500
    const commitments: CommitmentRow[] = [
      {
        id: 'c1',
        user_id: USER_ID,
        title: 'Bike EMI',
        commitment_type: 'emi',
        linked_liability_id: 'l1',
        linked_legacy_carry_id: null,
        planned_amount_paise: 100_000, // ₹1,000
        fulfilled_amount_paise: 25_000, // ₹250 paid
        due_date: '2026-12-05',
        is_active: true,
        status: 'active',
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];
    const pos = computeFinancialPosition({
      accounts,
      transactions: [],
      legacyCarries: [makeLegacy({ outstanding_paise: 70_000 })],
      commitments,
      savingsGoals: [
        { status: 'active', current_amount_paise: 20_000, reserve_from_safe_to_spend: true },
        { status: 'active', current_amount_paise: 50_000, reserve_from_safe_to_spend: false },
      ],
    });

    expect(pos.actualCashBalancePaise).toBe(250_000);
    expect(pos.activeCommitmentsPaise).toBe(75_000);
    expect(pos.reservedSavingsPaise).toBe(20_000);
    expect(pos.safeToSpendPaise).toBe(155_000); // ₹1,550.00
    expect(pos.legacyOutstandingPaise).toBe(70_000);
  });

  it('supports all configurable TDS calculation bases with HALF_UP integer rounding', () => {
    expect(bpsOfPaise(10_050, 100)).toBe(101); // 100.50 * 1% = 1.005 -> 1.01
    const basePeriod: SalaryPeriodRow = {
      id: 'p-tds',
      user_id: USER_ID,
      platform_name: 'BigBasket',
      period_start: '2026-12-01',
      period_end: '2026-12-07',
      expected_payout_date: '2026-12-09',
      tds_rate_bps: 100, // 1%
      tds_basis: 'gross_only',
      fixed_deduction_paise: 5_000, // ₹50
      status: 'expected',
      notes: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    };
    const daily: DailyEarningRow[] = [
      {
        id: 'd1',
        user_id: USER_ID,
        salary_period_id: 'p-tds',
        earning_date: '2026-12-01',
        order_count: 10,
        order_earnings_paise: 100_000, // ₹1,000
        incentives_paise: 50_000, // ₹500
        other_earnings_paise: 0,
        deductions_paise: 10_000, // ₹100
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];

    const grossOnly = computePeriodExpectedPayout(basePeriod, daily);
    expect(grossOnly.estimatedTdsPaise).toBe(1_000); // 1% of 100,000

    const netAfterDed = computePeriodExpectedPayout(
      { ...basePeriod, tds_basis: 'net_after_deductions' },
      daily
    );
    expect(netAfterDed.estimatedTdsPaise).toBe(1_350); // 1% of (150,000 - 15,000)
  });

  it('computes cash-flow forecast and detects projected cash shortage', () => {
    const forecast = computeCashFlowForecast({
      currentActualBalancePaise: 50_000, // ₹500
      expectedInflowsPaise: 100_000, // ₹1,000
      expectedOutflowsPaise: 200_000, // ₹2,000
      averageDailySpendPaise: 25_000, // ₹250/day
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });

    expect(forecast.projectedEndingBalancePaise).toBe(-50_000);
    expect(forecast.hasProjectedShortage).toBe(true);
    expect(forecast.projectedShortagePaise).toBe(50_000);
    expect(forecast.estimatedRunwayDays).toBe(2);
  });
});

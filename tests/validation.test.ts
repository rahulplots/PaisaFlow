import { describe, expect, it } from 'vitest';
import {
  createTransactionSchema,
  debtRepaymentSchema,
  internalTransferSchema,
  legacyAdjustmentSchema,
  salaryPeriodSchema,
  voidTransactionSchema,
} from '@/domain/validation/financeSchemas';

const ACC_1 = '11111111-1111-4111-8111-111111111111';
const ACC_2 = '22222222-2222-4222-8222-222222222222';
const DEBT_1 = '33333333-3333-4333-8333-333333333333';

describe('Financial Input Validation Schemas (Zod)', () => {
  it('rejects zero, negative, or fractional-paise transaction amounts', () => {
    expect(
      createTransactionSchema.safeParse({
        accountId: ACC_1,
        categoryId: null,
        txnType: 'expense',
        direction: 'debit',
        amountPaise: 0,
        txnDate: '2026-12-01',
        description: 'Tea',
      }).success
    ).toBe(false);

    expect(
      createTransactionSchema.safeParse({
        accountId: ACC_1,
        categoryId: null,
        txnType: 'expense',
        direction: 'debit',
        amountPaise: 12.5,
        txnDate: '2026-12-01',
        description: 'Tea',
      }).success
    ).toBe(false);
  });

  it('rejects mismatched transaction type and direction', () => {
    const res = createTransactionSchema.safeParse({
      accountId: ACC_1,
      categoryId: null,
      txnType: 'income',
      direction: 'debit',
      amountPaise: 1000,
      txnDate: '2026-12-01',
      description: 'Payout',
    });
    expect(res.success).toBe(false);
  });

  it('rejects internal transfers to the same account', () => {
    const res = internalTransferSchema.safeParse({
      fromAccountId: ACC_1,
      toAccountId: ACC_1,
      amountPaise: 50_000,
      txnDate: '2026-12-01',
      description: 'Self transfer',
    });
    expect(res.success).toBe(false);
  });

  it('requires non-empty audit reasons for voiding and legacy carry adjustments', () => {
    expect(
      voidTransactionSchema.safeParse({
        transactionId: ACC_1,
        reason: ' ',
      }).success
    ).toBe(false);

    expect(
      legacyAdjustmentSchema.safeParse({
        legacyCarryId: DEBT_1,
        adjustmentType: 'write_off',
        deltaPaise: -10_000,
        reason: 'Waived',
        confirmedByUser: false,
      }).success
    ).toBe(false);

    expect(
      legacyAdjustmentSchema.safeParse({
        legacyCarryId: DEBT_1,
        adjustmentType: 'write_off',
        deltaPaise: 10_000,
        reason: 'Waived by creditor',
        confirmedByUser: true,
      }).success
    ).toBe(false);
  });

  it('rejects invalid calendar dates and reversed salary period bounds', () => {
    expect(
      debtRepaymentSchema.safeParse({
        targetType: 'legacy_carry',
        targetId: DEBT_1,
        accountId: ACC_1,
        amountPaise: 20_000,
        paymentDate: '2026-02-30',
      }).success
    ).toBe(false);

    expect(
      salaryPeriodSchema.safeParse({
        platformName: 'BigBasket',
        periodStart: '2026-12-08',
        periodEnd: '2026-12-01',
        expectedPayoutDate: '2026-12-10',
      }).success
    ).toBe(false);
  });

  it('accepts valid transfer, repayment, and legacy adjustment payloads', () => {
    expect(
      internalTransferSchema.safeParse({
        fromAccountId: ACC_1,
        toAccountId: ACC_2,
        amountPaise: 50_000,
        txnDate: '2026-12-01',
      }).success
    ).toBe(true);

    expect(
      legacyAdjustmentSchema.safeParse({
        legacyCarryId: DEBT_1,
        adjustmentType: 'write_off',
        deltaPaise: -10_000,
        reason: 'Creditor settled and waived remaining ₹100',
        confirmedByUser: true,
      }).success
    ).toBe(true);
  });
});

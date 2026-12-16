import { z } from 'zod';
import { isValidIsoDate, parseInrToPaise } from '@/domain/finance';

const isoDateSchema = z
  .string()
  .refine(isValidIsoDate, { message: 'Date must be a valid YYYY-MM-DD calendar date.' });

const positivePaiseSchema = z
  .number()
  .int('Amount must be an integer number of paise.')
  .positive('Amount must be greater than zero.');

const nonNegativePaiseSchema = z
  .number()
  .int('Amount must be an integer number of paise.')
  .min(0, 'Amount cannot be negative.');

/**
 * Helper Zod transform for INR string inputs -> integer paise (positive only).
 */
export const inrStringToPositivePaiseSchema = z
  .union([z.string(), z.number()])
  .transform((val, ctx) => {
    try {
      const paise = parseInrToPaise(val, { allowNegative: false, allowZero: false });
      return paise;
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : 'Invalid INR amount.',
      });
      return z.NEVER;
    }
  });

export const createTransactionSchema = z
  .object({
    accountId: z.string().uuid('Select a valid account.'),
    categoryId: z.string().uuid('Select a valid category.').nullable(),
    txnType: z.enum(['income', 'expense', 'adjustment']),
    direction: z.enum(['credit', 'debit']),
    amountPaise: positivePaiseSchema,
    txnDate: isoDateSchema,
    description: z.string().trim().min(1, 'Description is required.').max(200),
    notes: z.string().trim().max(1000).nullable().optional(),
    paymentMethod: z
      .enum(['upi', 'bank_transfer', 'cash', 'debit_card', 'auto_debit', 'other'])
      .default('upi'),
    referenceNumber: z.string().trim().max(100).nullable().optional(),
    idempotencyKey: z.string().min(8).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.txnType === 'income' && val.direction !== 'credit') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Income transactions must have credit direction.',
        path: ['direction'],
      });
    }
    if (val.txnType === 'expense' && val.direction !== 'debit') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Expense transactions must have debit direction.',
        path: ['direction'],
      });
    }
  });

export const internalTransferSchema = z
  .object({
    fromAccountId: z.string().uuid('Select a source account.'),
    toAccountId: z.string().uuid('Select a destination account.'),
    amountPaise: positivePaiseSchema,
    txnDate: isoDateSchema,
    description: z.string().trim().min(1).max(200).default('Internal Transfer'),
    notes: z.string().trim().max(1000).nullable().optional(),
    idempotencyKey: z.string().min(8).optional(),
  })
  .refine((val) => val.fromAccountId !== val.toAccountId, {
    message: 'Source and destination accounts must be different.',
    path: ['toAccountId'],
  });

export const voidTransactionSchema = z.object({
  transactionId: z.string().uuid(),
  reason: z.string().trim().min(3, 'Provide a clear reason (at least 3 characters) to void a transaction.').max(500),
});

export const debtRepaymentSchema = z.object({
  targetType: z.enum(['liability', 'legacy_carry']),
  targetId: z.string().uuid('Select a valid debt record.'),
  accountId: z.string().uuid('Select a payment account.'),
  amountPaise: positivePaiseSchema,
  paymentDate: isoDateSchema,
  commitmentId: z.string().uuid().nullable().optional(),
  paymentMethod: z
    .enum(['upi', 'bank_transfer', 'cash', 'debit_card', 'auto_debit', 'other'])
    .default('upi'),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  idempotencyKey: z.string().min(8).optional(),
});

export const legacyAdjustmentSchema = z
  .object({
    legacyCarryId: z.string().uuid(),
    adjustmentType: z.enum(['increase', 'decrease', 'write_off', 'reclassification']),
    deltaPaise: z.number().int().refine((n) => n !== 0, 'Adjustment delta cannot be zero.'),
    reason: z.string().trim().min(3, 'Audit reason is required (at least 3 characters).').max(500),
    confirmedByUser: z.literal(true, {
      errorMap: () => ({ message: 'Explicit confirmation is required for legacy carry adjustments.' }),
    }),
  })
  .superRefine((val, ctx) => {
    if (val.adjustmentType === 'write_off' && val.deltaPaise > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Write-off adjustment must reduce outstanding debt (negative delta).',
        path: ['deltaPaise'],
      });
    }
    if (val.adjustmentType === 'increase' && val.deltaPaise < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Increase adjustment must have a positive delta.',
        path: ['deltaPaise'],
      });
    }
  });

export const salaryPeriodSchema = z
  .object({
    platformName: z.string().trim().min(1).max(100).default('BigBasket'),
    periodStart: isoDateSchema,
    periodEnd: isoDateSchema,
    expectedPayoutDate: isoDateSchema,
    tdsRateBps: z.number().int().min(0).max(5000).default(100),
    tdsBasis: z
      .enum(['gross_plus_incentives', 'gross_only', 'net_after_deductions'])
      .default('gross_plus_incentives'),
    fixedDeductionPaise: nonNegativePaiseSchema.default(0),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .refine((val) => val.periodEnd >= val.periodStart, {
    message: 'Period end date must be on or after start date.',
    path: ['periodEnd'],
  });

export const dailyEarningSchema = z.object({
  salaryPeriodId: z.string().uuid(),
  earningDate: isoDateSchema,
  orderCount: z.number().int().min(0).max(500).default(0),
  orderEarningsPaise: nonNegativePaiseSchema,
  incentivesPaise: nonNegativePaiseSchema.default(0),
  otherEarningsPaise: nonNegativePaiseSchema.default(0),
  deductionsPaise: nonNegativePaiseSchema.default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const payoutReconcileSchema = z.object({
  salaryPeriodId: z.string().uuid(),
  accountId: z.string().uuid(),
  receivedDate: isoDateSchema,
  grossReceivedPaise: nonNegativePaiseSchema,
  tdsWithheldPaise: nonNegativePaiseSchema.default(0),
  otherDeductionsPaise: nonNegativePaiseSchema.default(0),
  netReceivedPaise: positivePaiseSchema,
  markReconciled: z.boolean().default(false),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  idempotencyKey: z.string().min(8).optional(),
});

export const accountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required.').max(100),
  accountType: z.enum(['bank', 'cash', 'wallet', 'upi_linked']).default('bank'),
  institutionName: z.string().trim().max(100).nullable().optional(),
  accountNumberLast4: z
    .string()
    .regex(/^[0-9]{4}$/, 'Enter exactly 4 digits.')
    .nullable()
    .optional(),
  openingBalancePaise: z.number().int('Opening balance must be integer paise.'),
  openingBalanceDate: isoDateSchema,
  isDefault: z.boolean().default(false),
});

export const budgetSchema = z
  .object({
    name: z.string().trim().min(1, 'Budget name is required.').max(100),
    periodType: z.enum(['weekly', 'monthly', 'custom_envelope']),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    totalLimitPaise: positivePaiseSchema,
    alertThresholdPct: z.number().int().min(1).max(100).default(80),
  })
  .refine((val) => val.endDate >= val.startDate, {
    message: 'Budget end date must be on or after start date.',
    path: ['endDate'],
  });

export const savingsGoalSchema = z.object({
  name: z.string().trim().min(1, 'Goal name is required.').max(100),
  goalType: z.enum(['emergency_fund', 'bike_maintenance', 'debt_buffer', 'general']),
  targetAmountPaise: positivePaiseSchema,
  targetDate: isoDateSchema.nullable().optional(),
  linkedAccountId: z.string().uuid().nullable().optional(),
  reserveFromSafeToSpend: z.boolean().default(false),
  priority: z.number().int().min(1).default(1),
});

export const reminderSchema = z.object({
  title: z.string().trim().min(1, 'Reminder title is required.').max(140),
  reminderType: z
    .enum([
      'emi_due',
      'repayment_due',
      'payout_expected',
      'budget_review',
      'recurring_expense',
      'daily_log',
      'custom',
    ])
    .default('custom'),
  dueDate: isoDateSchema,
  dueTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, 'Use HH:MM time format.')
    .default('09:00'),
  amountPaise: nonNegativePaiseSchema.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const recurringRuleSchema = z.object({
  title: z.string().trim().min(1, 'Rule title is required.').max(120),
  txnType: z.enum(['income', 'expense', 'repayment']),
  accountId: z.string().uuid('Select a valid account.'),
  categoryId: z.string().uuid().nullable().optional(),
  amountPaise: positivePaiseSchema,
  frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  intervalCount: z.number().int().min(1).max(365).default(1),
  nextRunDate: isoDateSchema,
  endDate: isoDateSchema.nullable().optional(),
  autoCreateReminder: z.boolean().default(true),
});

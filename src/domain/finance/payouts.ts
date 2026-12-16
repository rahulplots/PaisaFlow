import type {
  DailyEarningRow,
  PayoutRecordRow,
  SalaryPeriodRow,
  SalaryPeriodStatus,
} from '@/types/database';
import { addPaise, assertSafePaise, bpsOfPaise, subtractPaise } from './money';

export interface ExpectedPayoutBreakdown {
  salaryPeriodId: string;
  totalOrders: number;
  orderEarningsPaise: number;
  otherEarningsPaise: number;
  grossEarningsPaise: number;
  incentivesPaise: number;
  dailyDeductionsPaise: number;
  fixedDeductionPaise: number;
  totalOtherDeductionsPaise: number;
  tdsBasePaise: number;
  estimatedTdsPaise: number;
  expectedNetPayoutPaise: number;
  /** Explicit guarantee: expected payout never changes Actual Cash Balance */
  actualCashImpactPaise: 0;
}

export interface PayoutReconciliationSummary {
  expected: ExpectedPayoutBreakdown;
  actualGrossReceivedPaise: number;
  actualTdsWithheldPaise: number;
  actualOtherDeductionsPaise: number;
  actualNetReceivedPaise: number;
  varianceNetPaise: number;
  recommendedStatus: SalaryPeriodStatus;
  postedPayoutCount: number;
}

/**
 * Calculates expected weekly salary/payout from daily gig-work entries and configurable TDS rules.
 *
 * Formula:
 *   Gross Earnings = SUM(order_earnings + other_earnings)
 *   Incentives = SUM(incentives)
 *   Other Deductions = fixed_deduction + SUM(daily.deductions)
 *   Estimated TDS = bpsOfPaise(tdsBase, period.tds_rate_bps)
 *   Expected Net Payout = max(0, Gross Earnings + Incentives - Estimated TDS - Other Deductions)
 *
 * Important: Expected payout is an accrual estimate, not actual cash in the bank.
 */
export function computePeriodExpectedPayout(
  period: Pick<
    SalaryPeriodRow,
    'id' | 'tds_rate_bps' | 'tds_basis' | 'fixed_deduction_paise'
  >,
  dailyEarnings: ReadonlyArray<
    Pick<
      DailyEarningRow,
      | 'salary_period_id'
      | 'order_count'
      | 'order_earnings_paise'
      | 'incentives_paise'
      | 'other_earnings_paise'
      | 'deductions_paise'
    >
  >
): ExpectedPayoutBreakdown {
  assertSafePaise(period.fixed_deduction_paise, 'fixed_deduction_paise');

  let totalOrders = 0;
  let orderEarningsPaise = 0;
  let incentivesPaise = 0;
  let otherEarningsPaise = 0;
  let dailyDeductionsPaise = 0;

  for (const row of dailyEarnings) {
    if (row.salary_period_id !== period.id) continue;
    totalOrders += row.order_count;
    orderEarningsPaise = addPaise(orderEarningsPaise, row.order_earnings_paise);
    incentivesPaise = addPaise(incentivesPaise, row.incentives_paise);
    otherEarningsPaise = addPaise(otherEarningsPaise, row.other_earnings_paise);
    dailyDeductionsPaise = addPaise(dailyDeductionsPaise, row.deductions_paise);
  }

  const grossEarningsPaise = addPaise(orderEarningsPaise, otherEarningsPaise);
  const totalOtherDeductionsPaise = addPaise(period.fixed_deduction_paise, dailyDeductionsPaise);
  const totalGrossAndIncentives = addPaise(grossEarningsPaise, incentivesPaise);

  let tdsBasePaise: number;
  switch (period.tds_basis) {
    case 'gross_only':
      tdsBasePaise = grossEarningsPaise;
      break;
    case 'net_after_deductions':
      tdsBasePaise = Math.max(0, subtractPaise(totalGrossAndIncentives, totalOtherDeductionsPaise));
      break;
    case 'gross_plus_incentives':
    default:
      tdsBasePaise = totalGrossAndIncentives;
      break;
  }

  const estimatedTdsPaise = bpsOfPaise(tdsBasePaise, period.tds_rate_bps);
  const totalDeductions = addPaise(estimatedTdsPaise, totalOtherDeductionsPaise);
  const expectedNetPayoutPaise = Math.max(0, subtractPaise(totalGrossAndIncentives, totalDeductions));

  return {
    salaryPeriodId: period.id,
    totalOrders,
    orderEarningsPaise,
    otherEarningsPaise,
    grossEarningsPaise,
    incentivesPaise,
    dailyDeductionsPaise,
    fixedDeductionPaise: period.fixed_deduction_paise,
    totalOtherDeductionsPaise,
    tdsBasePaise,
    estimatedTdsPaise,
    expectedNetPayoutPaise,
    actualCashImpactPaise: 0,
  };
}

/**
 * Reconciles expected weekly earnings against actual received bank payout records.
 * Voided payout records are excluded.
 */
export function computePayoutReconciliation(
  period: Pick<
    SalaryPeriodRow,
    'id' | 'tds_rate_bps' | 'tds_basis' | 'fixed_deduction_paise' | 'status'
  >,
  dailyEarnings: ReadonlyArray<
    Pick<
      DailyEarningRow,
      | 'salary_period_id'
      | 'order_count'
      | 'order_earnings_paise'
      | 'incentives_paise'
      | 'other_earnings_paise'
      | 'deductions_paise'
    >
  >,
  payoutRecords: ReadonlyArray<
    Pick<
      PayoutRecordRow,
      | 'salary_period_id'
      | 'status'
      | 'gross_received_paise'
      | 'tds_withheld_paise'
      | 'other_deductions_paise'
      | 'net_received_paise'
    >
  >,
  markReconciled = false
): PayoutReconciliationSummary {
  const expected = computePeriodExpectedPayout(period, dailyEarnings);

  let actualGrossReceivedPaise = 0;
  let actualTdsWithheldPaise = 0;
  let actualOtherDeductionsPaise = 0;
  let actualNetReceivedPaise = 0;
  let postedPayoutCount = 0;

  for (const record of payoutRecords) {
    if (record.salary_period_id !== period.id || record.status !== 'posted') continue;
    postedPayoutCount += 1;
    actualGrossReceivedPaise = addPaise(actualGrossReceivedPaise, record.gross_received_paise);
    actualTdsWithheldPaise = addPaise(actualTdsWithheldPaise, record.tds_withheld_paise);
    actualOtherDeductionsPaise = addPaise(actualOtherDeductionsPaise, record.other_deductions_paise);
    actualNetReceivedPaise = addPaise(actualNetReceivedPaise, record.net_received_paise);
  }

  const varianceNetPaise = subtractPaise(actualNetReceivedPaise, expected.expectedNetPayoutPaise);

  let recommendedStatus: SalaryPeriodStatus;
  if (postedPayoutCount === 0) {
    recommendedStatus = expected.expectedNetPayoutPaise > 0 ? 'expected' : period.status;
  } else if (markReconciled || period.status === 'reconciled') {
    recommendedStatus = 'reconciled';
  } else if (expected.expectedNetPayoutPaise > 0 && actualNetReceivedPaise < expected.expectedNetPayoutPaise) {
    recommendedStatus = 'partially_received';
  } else {
    recommendedStatus = 'received';
  }

  return {
    expected,
    actualGrossReceivedPaise,
    actualTdsWithheldPaise,
    actualOtherDeductionsPaise,
    actualNetReceivedPaise,
    varianceNetPaise,
    recommendedStatus,
    postedPayoutCount,
  };
}

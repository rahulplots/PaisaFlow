import type {
  CategoryRow,
  CommitmentRow,
  DailyEarningRow,
  LegacyCarryRow,
  LiabilityRow,
  PayoutRecordRow,
  RecurringRuleRow,
  SalaryPeriodRow,
  TransactionRow,
} from '@/types/database';
import { addDaysToIsoDate, getMonthBounds, isDateInRange } from './dates';
import { addPaise, assertSafePaise, subtractPaise } from './money';
import { computePayoutReconciliation } from './payouts';

export interface CashFlowForecastInput {
  /** Real current actual cash balance in paise */
  currentActualBalancePaise: number;
  /** User-estimated or expected inflows (e.g., pending BigBasket net payout) */
  expectedInflowsPaise: number;
  /** Expected outflows (active commitments, upcoming EMIs, planned expenses) */
  expectedOutflowsPaise: number;
  /** Historical average daily spending in paise for runway calculation */
  averageDailySpendPaise: number;
  /** Forecast date window metadata for full transparency */
  startDate: string;
  endDate: string;
}

export interface CashFlowForecastOutput {
  currentActualBalancePaise: number;
  expectedInflowsPaise: number;
  expectedOutflowsPaise: number;
  projectedEndingBalancePaise: number;
  projectedShortagePaise: number;
  hasProjectedShortage: boolean;
  estimatedRunwayDays: number | null;
  assumptions: {
    startDate: string;
    endDate: string;
    averageDailySpendPaise: number;
    note: string;
  };
}

/**
 * Pure cash-flow forecast calculator.
 *
 * Formula:
 *   Projected Balance = Current Actual Balance + Expected Inflows - Expected Outflows
 * Clearly preserves separation between Actual current cash and Estimated inflows/outflows.
 */
export function computeCashFlowForecast(input: CashFlowForecastInput): CashFlowForecastOutput {
  assertSafePaise(input.currentActualBalancePaise, 'currentActualBalancePaise');
  assertSafePaise(input.expectedInflowsPaise, 'expectedInflowsPaise');
  assertSafePaise(input.expectedOutflowsPaise, 'expectedOutflowsPaise');
  assertSafePaise(input.averageDailySpendPaise, 'averageDailySpendPaise');

  if (input.expectedInflowsPaise < 0 || input.expectedOutflowsPaise < 0 || input.averageDailySpendPaise < 0) {
    throw new Error('Forecast inflows, outflows, and daily spend cannot be negative.');
  }

  const projectedEndingBalancePaise = subtractPaise(
    addPaise(input.currentActualBalancePaise, input.expectedInflowsPaise),
    input.expectedOutflowsPaise
  );

  const hasProjectedShortage = projectedEndingBalancePaise < 0;
  const projectedShortagePaise = hasProjectedShortage ? Math.abs(projectedEndingBalancePaise) : 0;

  const estimatedRunwayDays =
    input.averageDailySpendPaise > 0
      ? Math.max(0, Math.floor(input.currentActualBalancePaise / input.averageDailySpendPaise))
      : null;

  return {
    currentActualBalancePaise: input.currentActualBalancePaise,
    expectedInflowsPaise: input.expectedInflowsPaise,
    expectedOutflowsPaise: input.expectedOutflowsPaise,
    projectedEndingBalancePaise,
    projectedShortagePaise,
    hasProjectedShortage,
    estimatedRunwayDays,
    assumptions: {
      startDate: input.startDate,
      endDate: input.endDate,
      averageDailySpendPaise: input.averageDailySpendPaise,
      note: 'Expected inflows are non-guaranteed estimates until reconciled as posted bank income.',
    },
  };
}

export interface RecurringOccurrence {
  ruleId: string;
  title: string;
  txnType: RecurringRuleRow['txn_type'];
  amountPaise: number;
  date: string;
}

/**
 * Expands active recurring rules into concrete YYYY-MM-DD occurrences within [startDate, endDate].
 */
export function expandRecurringOccurrences(
  rules: ReadonlyArray<RecurringRuleRow>,
  startDate: string,
  endDate: string
): RecurringOccurrence[] {
  const occurrences: RecurringOccurrence[] = [];

  for (const rule of rules) {
    if (!rule.is_active) continue;
    assertSafePaise(rule.amount_paise, 'rule.amount_paise');

    const effectiveEnd = rule.end_date && rule.end_date < endDate ? rule.end_date : endDate;
    if (rule.next_run_date > effectiveEnd) continue;

    let cursor = rule.next_run_date;
    let guard = 0;

    while (cursor <= effectiveEnd && guard < 400) {
      guard += 1;
      if (cursor >= startDate) {
        occurrences.push({
          ruleId: rule.id,
          title: rule.title,
          txnType: rule.txn_type,
          amountPaise: rule.amount_paise,
          date: cursor,
        });
      }

      const step = Math.max(1, rule.interval_count);
      if (rule.frequency === 'daily') {
        cursor = addDaysToIsoDate(cursor, step);
      } else if (rule.frequency === 'weekly') {
        cursor = addDaysToIsoDate(cursor, step * 7);
      } else if (rule.frequency === 'monthly') {
        const [y, m, d] = cursor.split('-').map(Number);
        const targetMonthIndex = m - 1 + step;
        const nextY = y + Math.floor(targetMonthIndex / 12);
        const nextM = (targetMonthIndex % 12) + 1;
        const maxDay = new Date(Date.UTC(nextY, nextM, 0)).getUTCDate();
        cursor = `${String(nextY).padStart(4, '0')}-${String(nextM).padStart(2, '0')}-${String(
          Math.min(d, maxDay)
        ).padStart(2, '0')}`;
      } else {
        const [y, m, d] = cursor.split('-').map(Number);
        const nextY = y + step;
        const maxDay = new Date(Date.UTC(nextY, m, 0)).getUTCDate();
        cursor = `${String(nextY).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(
          Math.min(d, maxDay)
        ).padStart(2, '0')}`;
      }
    }
  }

  return occurrences.sort((a, b) => a.date.localeCompare(b.date));
}

export interface TimelineProjectionPoint {
  date: string;
  dayIndex: number;
  expectedInflowPaise: number;
  scheduledOutflowPaise: number;
  estimatedSpendPaise: number;
  projectedBalancePaise: number;
  events: Array<{ label: string; kind: 'inflow_estimate' | 'scheduled_outflow' | 'daily_burn' | 'simulation'; amountPaise: number }>;
}

export interface CashFlowTimelineResult {
  horizonDays: 7 | 14 | 30;
  startDate: string;
  endDate: string;
  actualCashBalancePaise: number;
  reservedSavingsPaise: number;
  legacyCarryExcludedPaise: number;
  totalExpectedInflowsPaise: number;
  totalScheduledOutflowsPaise: number;
  totalEstimatedDailySpendPaise: number;
  projectedEndingBalancePaise: number;
  lowestProjectedBalancePaise: number;
  lowestProjectedBalanceDate: string;
  firstShortageDate: string | null;
  firstLowBalanceDate: string | null;
  estimatedDepletionDate: string | null;
  unscheduledCommitmentsPaise: number;
  overdueExpectedPayoutsPaise: number;
  points: TimelineProjectionPoint[];
  assumptions: {
    includeExpectedPayouts: boolean;
    includeDailyBurnEstimate: boolean;
    includeRecurringRules: boolean;
    averageDailySpendPaise: number;
    lowBalanceThresholdPaise: number;
    simulatedExtraRepaymentPaise: number;
    note: string;
  };
}

/**
 * Generates a day-by-day 7-, 14-, or 30-day cash flow projection.
 *
 * Financial Rules:
 * - Actual Cash Balance is the immutable starting anchor.
 * - Expected weekly payouts are non-guaranteed estimates until reconciled.
 * - Historical Legacy Carry is strictly excluded unless explicitly scheduled via an active
 *   commitment or simulated in a what-if scenario.
 */
export function buildCashFlowProjectionTimeline(input: {
  todayDate: string;
  horizonDays: 7 | 14 | 30;
  actualCashBalancePaise: number;
  reservedSavingsPaise?: number;
  salaryPeriods: ReadonlyArray<SalaryPeriodRow>;
  dailyEarnings: ReadonlyArray<DailyEarningRow>;
  payoutRecords: ReadonlyArray<PayoutRecordRow>;
  commitments: ReadonlyArray<CommitmentRow>;
  liabilities: ReadonlyArray<LiabilityRow>;
  legacyCarries: ReadonlyArray<LegacyCarryRow>;
  recurringRules: ReadonlyArray<RecurringRuleRow>;
  averageDailySpendPaise: number;
  lowBalanceThresholdPaise?: number;
  includeExpectedPayouts?: boolean;
  includeDailyBurnEstimate?: boolean;
  includeRecurringRules?: boolean;
  simulatedExtraRepaymentPaise?: number;
}): CashFlowTimelineResult {
  assertSafePaise(input.actualCashBalancePaise, 'actualCashBalancePaise');
  assertSafePaise(input.averageDailySpendPaise, 'averageDailySpendPaise');

  const reservedSavingsPaise = input.reservedSavingsPaise ?? 0;
  const lowBalanceThresholdPaise = input.lowBalanceThresholdPaise ?? 50_000; // ₹500 default
  const includeExpectedPayouts = input.includeExpectedPayouts ?? true;
  const includeDailyBurnEstimate = input.includeDailyBurnEstimate ?? true;
  const includeRecurringRules = input.includeRecurringRules ?? true;
  const simulatedExtraRepaymentPaise = input.simulatedExtraRepaymentPaise ?? 0;

  const startDate = input.todayDate;
  const endDate = addDaysToIsoDate(startDate, input.horizonDays);

  const legacyCarryExcludedPaise = input.legacyCarries
    .filter((l) => l.status === 'active')
    .reduce((acc, l) => addPaise(acc, l.outstanding_paise), 0);

  // Day map for events
  const eventMap = new Map<
    string,
    Array<{
      label: string;
      kind: 'inflow_estimate' | 'scheduled_outflow' | 'daily_burn' | 'simulation';
      amountPaise: number;
    }>
  >();

  const pushEvent = (
    date: string,
    ev: {
      label: string;
      kind: 'inflow_estimate' | 'scheduled_outflow' | 'daily_burn' | 'simulation';
      amountPaise: number;
    }
  ) => {
    const list = eventMap.get(date) ?? [];
    list.push(ev);
    eventMap.set(date, list);
  };

  // 1. Expected pending payouts (non-guaranteed)
  let overdueExpectedPayoutsPaise = 0;
  if (includeExpectedPayouts) {
    for (const period of input.salaryPeriods) {
      if (period.status === 'received' || period.status === 'reconciled') continue;
      const rec = computePayoutReconciliation(period, input.dailyEarnings, input.payoutRecords);
      const pendingNet = Math.max(
        0,
        subtractPaise(rec.expected.expectedNetPayoutPaise, rec.actualNetReceivedPaise)
      );
      if (pendingNet <= 0) continue;

      if (period.expected_payout_date < startDate) {
        overdueExpectedPayoutsPaise = addPaise(overdueExpectedPayoutsPaise, pendingNet);
      } else if (period.expected_payout_date <= endDate) {
        pushEvent(period.expected_payout_date, {
          label: `${period.platform_name} Expected Payout (Est.)`,
          kind: 'inflow_estimate',
          amountPaise: pendingNet,
        });
      }
    }
  }

  // 2. Active commitments (scheduled due dates vs immediate unscheduled reservations)
  let unscheduledCommitmentsPaise = 0;
  const committedLiabilityIds = new Set<string>();

  for (const c of input.commitments) {
    if (!c.is_active || c.status !== 'active') continue;
    if (c.linked_liability_id) committedLiabilityIds.add(c.linked_liability_id);

    const remaining = Math.max(0, subtractPaise(c.planned_amount_paise, c.fulfilled_amount_paise));
    if (remaining <= 0) continue;

    if (!c.due_date || c.due_date <= startDate) {
      unscheduledCommitmentsPaise = addPaise(unscheduledCommitmentsPaise, remaining);
      pushEvent(startDate, {
        label: `Active Commitment: ${c.title}`,
        kind: 'scheduled_outflow',
        amountPaise: remaining,
      });
    } else if (c.due_date <= endDate) {
      pushEvent(c.due_date, {
        label: `Commitment Due: ${c.title}`,
        kind: 'scheduled_outflow',
        amountPaise: remaining,
      });
    }
  }

  // 3. Active liabilities with due dates not already represented by a commitment
  for (const liab of input.liabilities) {
    if (liab.status !== 'active' || !liab.is_active_for_planning) continue;
    if (committedLiabilityIds.has(liab.id)) continue;
    if (!liab.due_date || !isDateInRange(liab.due_date, startDate, endDate)) continue;
    const dueAmt = Math.min(liab.outstanding_paise, liab.emi_amount_paise ?? liab.outstanding_paise);
    if (dueAmt <= 0) continue;
    pushEvent(liab.due_date, {
      label: `Liability / EMI: ${liab.title}`,
      kind: 'scheduled_outflow',
      amountPaise: dueAmt,
    });
  }

  // 4. Recurring rules inside window
  if (includeRecurringRules) {
    const occs = expandRecurringOccurrences(input.recurringRules, startDate, endDate);
    for (const occ of occs) {
      pushEvent(occ.date, {
        label: `Recurring: ${occ.title}`,
        kind: occ.txnType === 'income' ? 'inflow_estimate' : 'scheduled_outflow',
        amountPaise: occ.amountPaise,
      });
    }
  }

  // 5. Optional what-if extra legacy repayment simulation on Day 0
  if (simulatedExtraRepaymentPaise > 0) {
    pushEvent(startDate, {
      label: 'Simulated Legacy Repayment (What-If)',
      kind: 'simulation',
      amountPaise: simulatedExtraRepaymentPaise,
    });
  }

  // Walk day by day
  let runningBalance = subtractPaise(input.actualCashBalancePaise, reservedSavingsPaise);
  let totalExpectedInflowsPaise = 0;
  let totalScheduledOutflowsPaise = 0;
  let totalEstimatedDailySpendPaise = 0;

  let lowestProjectedBalancePaise = runningBalance;
  let lowestProjectedBalanceDate = startDate;
  let firstShortageDate: string | null = null;
  let firstLowBalanceDate: string | null = null;
  let estimatedDepletionDate: string | null = null;

  const points: TimelineProjectionPoint[] = [];

  for (let dayIndex = 0; dayIndex <= input.horizonDays; dayIndex++) {
    const date = addDaysToIsoDate(startDate, dayIndex);
    const dayEvents = [...(eventMap.get(date) ?? [])];

    let expectedInflowPaise = 0;
    let scheduledOutflowPaise = 0;
    for (const ev of dayEvents) {
      if (ev.kind === 'inflow_estimate') {
        expectedInflowPaise = addPaise(expectedInflowPaise, ev.amountPaise);
      } else {
        scheduledOutflowPaise = addPaise(scheduledOutflowPaise, ev.amountPaise);
      }
    }

    const estimatedSpendPaise =
      dayIndex > 0 && includeDailyBurnEstimate ? input.averageDailySpendPaise : 0;
    if (estimatedSpendPaise > 0) {
      dayEvents.push({
        label: 'Estimated Daily Variable Spend',
        kind: 'daily_burn',
        amountPaise: estimatedSpendPaise,
      });
    }

    runningBalance = subtractPaise(
      addPaise(runningBalance, expectedInflowPaise),
      addPaise(scheduledOutflowPaise, estimatedSpendPaise)
    );

    totalExpectedInflowsPaise = addPaise(totalExpectedInflowsPaise, expectedInflowPaise);
    totalScheduledOutflowsPaise = addPaise(totalScheduledOutflowsPaise, scheduledOutflowPaise);
    totalEstimatedDailySpendPaise = addPaise(totalEstimatedDailySpendPaise, estimatedSpendPaise);

    if (runningBalance < lowestProjectedBalancePaise) {
      lowestProjectedBalancePaise = runningBalance;
      lowestProjectedBalanceDate = date;
    }
    if (runningBalance < 0 && firstShortageDate === null) {
      firstShortageDate = date;
    }
    if (runningBalance <= 0 && estimatedDepletionDate === null) {
      estimatedDepletionDate = date;
    }
    if (runningBalance < lowBalanceThresholdPaise && firstLowBalanceDate === null) {
      firstLowBalanceDate = date;
    }

    points.push({
      date,
      dayIndex,
      expectedInflowPaise,
      scheduledOutflowPaise,
      estimatedSpendPaise,
      projectedBalancePaise: runningBalance,
      events: dayEvents,
    });
  }

  return {
    horizonDays: input.horizonDays,
    startDate,
    endDate,
    actualCashBalancePaise: input.actualCashBalancePaise,
    reservedSavingsPaise,
    legacyCarryExcludedPaise,
    totalExpectedInflowsPaise,
    totalScheduledOutflowsPaise,
    totalEstimatedDailySpendPaise,
    projectedEndingBalancePaise: runningBalance,
    lowestProjectedBalancePaise,
    lowestProjectedBalanceDate,
    firstShortageDate,
    firstLowBalanceDate,
    estimatedDepletionDate,
    unscheduledCommitmentsPaise,
    overdueExpectedPayoutsPaise,
    points,
    assumptions: {
      includeExpectedPayouts,
      includeDailyBurnEstimate,
      includeRecurringRules,
      averageDailySpendPaise: input.averageDailySpendPaise,
      lowBalanceThresholdPaise,
      simulatedExtraRepaymentPaise,
      note: 'Actual Cash Balance is unchanged. Expected payouts and daily burn are non-guaranteed projections; Legacy Carry is excluded unless actively committed or simulated.',
    },
  };
}

export interface CategoryTrendItem {
  categoryId: string | null;
  categoryName: string;
  current30dPaise: number;
  previous30dPaise: number;
  deltaPaise: number;
  deltaPct: number | null;
  sharePct: number;
}

export interface FinancialIntelligenceSummary {
  averageDailySpend30dPaise: number;
  averageDailySpend7dPaise: number;
  averageWeeklyEarningsPaise: number;
  currentMonthIncomePaise: number;
  currentMonthExpensePaise: number;
  currentMonthRepaymentPaise: number;
  currentMonthSavingsRatePct: number | null;
  previousMonthIncomePaise: number;
  previousMonthExpensePaise: number;
  incomeTrendPct: number | null;
  expenseTrendPct: number | null;
  upcomingPressure7dPaise: number;
  upcomingPressure14dPaise: number;
  upcomingPressure30dPaise: number;
  categoryTrends: CategoryTrendItem[];
}

/**
 * Computes historical financial intelligence metrics from posted ledger transactions,
 * weekly earnings/payouts, commitments, and liabilities.
 */
export function computeFinancialIntelligence(input: {
  todayDate: string;
  transactions: ReadonlyArray<TransactionRow>;
  categories: ReadonlyArray<Pick<CategoryRow, 'id' | 'name'>>;
  dailyEarnings: ReadonlyArray<DailyEarningRow>;
  salaryPeriods: ReadonlyArray<SalaryPeriodRow>;
  commitments: ReadonlyArray<CommitmentRow>;
  liabilities: ReadonlyArray<LiabilityRow>;
  recurringRules: ReadonlyArray<RecurringRuleRow>;
}): FinancialIntelligenceSummary {
  const { todayDate } = input;
  const start30d = addDaysToIsoDate(todayDate, -29);
  const prev30dStart = addDaysToIsoDate(todayDate, -59);
  const prev30dEnd = addDaysToIsoDate(todayDate, -30);
  const start7d = addDaysToIsoDate(todayDate, -6);

  const curMonth = getMonthBounds(todayDate);
  const prevMonthAnchor = addDaysToIsoDate(curMonth.start, -1);
  const prevMonth = getMonthBounds(prevMonthAnchor);

  const categoryMap = new Map(input.categories.map((c) => [c.id, c.name]));

  let spend30d = 0;
  let spend7d = 0;
  let currentMonthIncomePaise = 0;
  let currentMonthExpensePaise = 0;
  let currentMonthRepaymentPaise = 0;
  let previousMonthIncomePaise = 0;
  let previousMonthExpensePaise = 0;

  const catCurr30 = new Map<string, number>();
  const catPrev30 = new Map<string, number>();

  for (const t of input.transactions) {
    if (t.status !== 'posted') continue;

    if (t.txn_type === 'expense') {
      if (isDateInRange(t.txn_date, start30d, todayDate)) {
        spend30d = addPaise(spend30d, t.amount_paise);
        const key = t.category_id ?? 'uncategorized';
        catCurr30.set(key, addPaise(catCurr30.get(key) ?? 0, t.amount_paise));
      } else if (isDateInRange(t.txn_date, prev30dStart, prev30dEnd)) {
        const key = t.category_id ?? 'uncategorized';
        catPrev30.set(key, addPaise(catPrev30.get(key) ?? 0, t.amount_paise));
      }

      if (isDateInRange(t.txn_date, start7d, todayDate)) {
        spend7d = addPaise(spend7d, t.amount_paise);
      }
      if (isDateInRange(t.txn_date, curMonth.start, curMonth.end)) {
        currentMonthExpensePaise = addPaise(currentMonthExpensePaise, t.amount_paise);
      } else if (isDateInRange(t.txn_date, prevMonth.start, prevMonth.end)) {
        previousMonthExpensePaise = addPaise(previousMonthExpensePaise, t.amount_paise);
      }
    } else if (t.txn_type === 'income') {
      if (isDateInRange(t.txn_date, curMonth.start, curMonth.end)) {
        currentMonthIncomePaise = addPaise(currentMonthIncomePaise, t.amount_paise);
      } else if (isDateInRange(t.txn_date, prevMonth.start, prevMonth.end)) {
        previousMonthIncomePaise = addPaise(previousMonthIncomePaise, t.amount_paise);
      }
    } else if (t.txn_type === 'repayment') {
      if (isDateInRange(t.txn_date, curMonth.start, curMonth.end)) {
        currentMonthRepaymentPaise = addPaise(currentMonthRepaymentPaise, t.amount_paise);
      }
    }
  }

  const averageDailySpend30dPaise = Math.round(spend30d / 30);
  const averageDailySpend7dPaise = Math.round(spend7d / 7);

  // Average weekly earnings across salary periods with logged daily earnings
  const periodTotals: number[] = [];
  for (const period of input.salaryPeriods) {
    const earnings = input.dailyEarnings.filter((d) => d.salary_period_id === period.id);
    if (earnings.length === 0) continue;
    const sum = earnings.reduce(
      (acc, d) => addPaise(acc, d.order_earnings_paise, d.incentives_paise, d.other_earnings_paise),
      0
    );
    if (sum > 0) periodTotals.push(sum);
  }
  const averageWeeklyEarningsPaise =
    periodTotals.length > 0
      ? Math.round(periodTotals.reduce((acc, v) => addPaise(acc, v), 0) / periodTotals.length)
      : 0;

  const currentMonthNet = subtractPaise(
    currentMonthIncomePaise,
    addPaise(currentMonthExpensePaise, currentMonthRepaymentPaise)
  );
  const currentMonthSavingsRatePct =
    currentMonthIncomePaise > 0
      ? Math.round((currentMonthNet / currentMonthIncomePaise) * 100)
      : null;

  const incomeTrendPct =
    previousMonthIncomePaise > 0
      ? Math.round(((currentMonthIncomePaise - previousMonthIncomePaise) / previousMonthIncomePaise) * 100)
      : null;
  const expenseTrendPct =
    previousMonthExpensePaise > 0
      ? Math.round(((currentMonthExpensePaise - previousMonthExpensePaise) / previousMonthExpensePaise) * 100)
      : null;

  // Upcoming payment pressure helper
  const computePressure = (days: number) => {
    const end = addDaysToIsoDate(todayDate, days);
    let total = 0;
    const committedLiabIds = new Set<string>();
    for (const c of input.commitments) {
      if (!c.is_active || c.status !== 'active') continue;
      if (c.linked_liability_id) committedLiabIds.add(c.linked_liability_id);
      const rem = Math.max(0, subtractPaise(c.planned_amount_paise, c.fulfilled_amount_paise));
      if (!c.due_date || c.due_date <= end) {
        total = addPaise(total, rem);
      }
    }
    for (const l of input.liabilities) {
      if (l.status !== 'active' || !l.is_active_for_planning || committedLiabIds.has(l.id)) continue;
      if (l.due_date && isDateInRange(l.due_date, todayDate, end)) {
        total = addPaise(total, Math.min(l.outstanding_paise, l.emi_amount_paise ?? l.outstanding_paise));
      }
    }
    for (const occ of expandRecurringOccurrences(input.recurringRules, todayDate, end)) {
      if (occ.txnType !== 'income') {
        total = addPaise(total, occ.amountPaise);
      }
    }
    return total;
  };

  // Expense category trends (current 30d vs prior 30d)
  const allCatKeys = new Set([...catCurr30.keys(), ...catPrev30.keys()]);
  const categoryTrends: CategoryTrendItem[] = Array.from(allCatKeys)
    .map((key) => {
      const curr = catCurr30.get(key) ?? 0;
      const prev = catPrev30.get(key) ?? 0;
      const delta = subtractPaise(curr, prev);
      const deltaPct = prev > 0 ? Math.round((delta / prev) * 100) : null;
      const sharePct = spend30d > 0 ? Math.round((curr / spend30d) * 100) : 0;
      return {
        categoryId: key === 'uncategorized' ? null : key,
        categoryName: key === 'uncategorized' ? 'Uncategorized' : categoryMap.get(key) ?? 'Category',
        current30dPaise: curr,
        previous30dPaise: prev,
        deltaPaise: delta,
        deltaPct,
        sharePct,
      };
    })
    .sort((a, b) => b.current30dPaise - a.current30dPaise);

  return {
    averageDailySpend30dPaise,
    averageDailySpend7dPaise,
    averageWeeklyEarningsPaise,
    currentMonthIncomePaise,
    currentMonthExpensePaise,
    currentMonthRepaymentPaise,
    currentMonthSavingsRatePct,
    previousMonthIncomePaise,
    previousMonthExpensePaise,
    incomeTrendPct,
    expenseTrendPct,
    upcomingPressure7dPaise: computePressure(7),
    upcomingPressure14dPaise: computePressure(14),
    upcomingPressure30dPaise: computePressure(30),
    categoryTrends,
  };
}


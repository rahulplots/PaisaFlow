import type {
  BudgetRow,
  CommitmentRow,
  DailyEarningRow,
  LiabilityRow,
  PayoutRecordRow,
  RecurringRuleRow,
  ReminderRow,
  SalaryPeriodRow,
  TransactionRow,
} from '@/types/database';
import { addDaysToIsoDate, isDateInRange } from './dates';
import { expandRecurringOccurrences } from './forecast';
import { addPaise, subtractPaise } from './money';
import { computePayoutReconciliation } from './payouts';

export type CalendarEventKind =
  | 'reminder'
  | 'emi_due'
  | 'commitment_due'
  | 'payout_expected'
  | 'recurring_rule';

export interface CalendarEventItem {
  id: string;
  date: string;
  title: string;
  kind: CalendarEventKind;
  amountPaise: number | null;
  status: string;
  isEstimate: boolean;
  sourceId: string;
  notes?: string | null;
}

/**
 * Advances a YYYY-MM-DD recurring run date by one interval according to frequency.
 */
export function advanceRecurringDate(
  currentDate: string,
  frequency: RecurringRuleRow['frequency'],
  intervalCount = 1
): string {
  const step = Math.max(1, intervalCount);
  if (frequency === 'daily') {
    return addDaysToIsoDate(currentDate, step);
  }
  if (frequency === 'weekly') {
    return addDaysToIsoDate(currentDate, step * 7);
  }
  const [y, m, d] = currentDate.split('-').map(Number);
  if (frequency === 'monthly') {
    const targetMonthIndex = m - 1 + step;
    const nextY = y + Math.floor(targetMonthIndex / 12);
    const nextM = (targetMonthIndex % 12) + 1;
    const maxDay = new Date(Date.UTC(nextY, nextM, 0)).getUTCDate();
    return `${String(nextY).padStart(4, '0')}-${String(nextM).padStart(2, '0')}-${String(
      Math.min(d, maxDay)
    ).padStart(2, '0')}`;
  }
  const nextY = y + step;
  const maxDay = new Date(Date.UTC(nextY, m, 0)).getUTCDate();
  return `${String(nextY).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(
    Math.min(d, maxDay)
  ).padStart(2, '0')}`;
}

/**
 * Aggregates user reminders, EMIs, commitments, expected payouts, and active recurring rules
 * into unified calendar items for [startDate, endDate].
 */
export function buildFinancialCalendarEvents(input: {
  startDate: string;
  endDate: string;
  reminders: ReadonlyArray<ReminderRow>;
  liabilities: ReadonlyArray<LiabilityRow>;
  commitments: ReadonlyArray<CommitmentRow>;
  salaryPeriods: ReadonlyArray<SalaryPeriodRow>;
  dailyEarnings: ReadonlyArray<DailyEarningRow>;
  payoutRecords: ReadonlyArray<PayoutRecordRow>;
  recurringRules: ReadonlyArray<RecurringRuleRow>;
  timeZone?: string;
}): CalendarEventItem[] {
  const items: CalendarEventItem[] = [];
  const committedLiabIds = new Set<string>();

  for (const r of input.reminders) {
    const dateStr = r.due_at.slice(0, 10);
    if (!isDateInRange(dateStr, input.startDate, input.endDate)) continue;
    items.push({
      id: `rem-${r.id}`,
      date: dateStr,
      title: r.title,
      kind: 'reminder',
      amountPaise: r.amount_paise,
      status: r.status,
      isEstimate: r.reminder_type === 'payout_expected',
      sourceId: r.id,
      notes: r.notes,
    });
  }

  for (const c of input.commitments) {
    if (!c.is_active || c.status !== 'active' || !c.due_date) continue;
    if (c.linked_liability_id) committedLiabIds.add(c.linked_liability_id);
    if (!isDateInRange(c.due_date, input.startDate, input.endDate)) continue;
    const rem = Math.max(0, subtractPaise(c.planned_amount_paise, c.fulfilled_amount_paise));
    items.push({
      id: `com-${c.id}`,
      date: c.due_date,
      title: c.title,
      kind: 'commitment_due',
      amountPaise: rem,
      status: c.status,
      isEstimate: false,
      sourceId: c.id,
      notes: c.notes,
    });
  }

  for (const l of input.liabilities) {
    if (l.status !== 'active' || !l.due_date || committedLiabIds.has(l.id)) continue;
    if (!isDateInRange(l.due_date, input.startDate, input.endDate)) continue;
    items.push({
      id: `liab-${l.id}`,
      date: l.due_date,
      title: `${l.title} (EMI / Due)`,
      kind: 'emi_due',
      amountPaise: l.emi_amount_paise ?? l.outstanding_paise,
      status: l.status,
      isEstimate: false,
      sourceId: l.id,
      notes: l.notes,
    });
  }

  for (const p of input.salaryPeriods) {
    if (p.status === 'received' || p.status === 'reconciled') continue;
    if (!isDateInRange(p.expected_payout_date, input.startDate, input.endDate)) continue;
    const rec = computePayoutReconciliation(p, input.dailyEarnings, input.payoutRecords);
    const pending = Math.max(
      0,
      subtractPaise(rec.expected.expectedNetPayoutPaise, rec.actualNetReceivedPaise)
    );
    items.push({
      id: `pay-${p.id}`,
      date: p.expected_payout_date,
      title: `${p.platform_name} Expected Payout (Est.)`,
      kind: 'payout_expected',
      amountPaise: pending > 0 ? pending : null,
      status: p.status,
      isEstimate: true,
      sourceId: p.id,
      notes: p.notes,
    });
  }

  const occs = expandRecurringOccurrences(input.recurringRules, input.startDate, input.endDate);
  for (const occ of occs) {
    items.push({
      id: `rec-${occ.ruleId}-${occ.date}`,
      date: occ.date,
      title: `${occ.title} (Recurring ${occ.txnType})`,
      kind: 'recurring_rule',
      amountPaise: occ.amountPaise,
      status: 'scheduled',
      isEstimate: false,
      sourceId: occ.ruleId,
      notes: null,
    });
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

export interface AutomationAlert {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  description: string;
  actionRoute: string;
}

/**
 * Evaluates optional user-controlled automation alerts from persisted settings & live DB data.
 */
export function evaluateAutomationAlerts(input: {
  todayDate: string;
  actualCashBalancePaise: number;
  transactions: ReadonlyArray<TransactionRow>;
  commitments: ReadonlyArray<CommitmentRow>;
  salaryPeriods: ReadonlyArray<SalaryPeriodRow>;
  budgets: ReadonlyArray<BudgetRow>;
  settings: {
    daily_log: boolean;
    weekly_summary: boolean;
    payment_due: boolean;
    payout_expected: boolean;
    budget_threshold: boolean;
    low_balance: boolean;
    low_balance_threshold_paise: number;
  };
}): AutomationAlert[] {
  const alerts: AutomationAlert[] = [];
  const { settings, todayDate } = input;

  if (settings.low_balance && input.actualCashBalancePaise < settings.low_balance_threshold_paise) {
    alerts.push({
      id: 'alert-low-balance',
      severity: input.actualCashBalancePaise < 0 ? 'critical' : 'warning',
      title: 'Low Actual Cash Balance Alert',
      description: 'Your current bank/cash balance is below your configured alert threshold.',
      actionRoute: '/forecast',
    });
  }

  if (settings.daily_log) {
    const loggedToday = input.transactions.some(
      (t) => t.status === 'posted' && t.txn_date === todayDate
    );
    if (!loggedToday) {
      alerts.push({
        id: 'alert-daily-log',
        severity: 'info',
        title: 'Daily Transaction Check-In',
        description: 'No posted cash transactions logged today yet. Keep your ledger up to date.',
        actionRoute: '/transactions',
      });
    }
  }

  if (settings.payment_due) {
    const soonEnd = addDaysToIsoDate(todayDate, 3);
    const dueSoon = input.commitments.filter(
      (c) => c.is_active && c.status === 'active' && c.due_date && c.due_date <= soonEnd
    );
    if (dueSoon.length > 0) {
      alerts.push({
        id: 'alert-payment-due',
        severity: 'warning',
        title: `${dueSoon.length} Payment Commitment(s) Due Within 3 Days`,
        description: dueSoon.map((c) => c.title).join(', '),
        actionRoute: '/liabilities',
      });
    }
  }

  if (settings.payout_expected) {
    const pendingPayouts = input.salaryPeriods.filter(
      (p) =>
        (p.status === 'expected' || p.status === 'partially_received') &&
        p.expected_payout_date <= addDaysToIsoDate(todayDate, 2)
    );
    if (pendingPayouts.length > 0) {
      alerts.push({
        id: 'alert-payout-expected',
        severity: 'info',
        title: 'Weekly Payout Check Due',
        description: `${pendingPayouts.length} expected payout period(s) ready to verify or reconcile.`,
        actionRoute: '/payouts',
      });
    }
  }

  if (settings.budget_threshold) {
    for (const b of input.budgets) {
      if (!b.is_active || !isDateInRange(todayDate, b.start_date, b.end_date)) continue;
      const spent = input.transactions
        .filter(
          (t) =>
            t.status === 'posted' &&
            t.txn_type === 'expense' &&
            isDateInRange(t.txn_date, b.start_date, b.end_date)
        )
        .reduce((acc, t) => addPaise(acc, t.amount_paise), 0);
      const pct = b.total_limit_paise > 0 ? Math.round((spent / b.total_limit_paise) * 100) : 0;
      if (pct >= b.alert_threshold_pct) {
        alerts.push({
          id: `alert-budget-${b.id}`,
          severity: pct >= 100 ? 'critical' : 'warning',
          title: `Budget Alert: ${b.name} (${pct}% used)`,
          description: `Reached or exceeded your ${b.alert_threshold_pct}% threshold.`,
          actionRoute: '/budgets',
        });
      }
    }
  }

  return alerts;
}

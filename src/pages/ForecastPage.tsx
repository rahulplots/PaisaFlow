import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  Info,
  ShieldCheck,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import {
  addPaise,
  buildCashFlowProjectionTimeline,
  computeFinancialIntelligence,
  computeReservedSavingsPaise,
  formatInr,
  getLocalDateString,
  paiseToInrNumber,
  parseInrToPaise,
} from '@/domain/finance';
import { useDashboardData } from '@/hooks/useFinanceData';
import { fetchRecurringRules } from '@/services/supabase/modulesService';

export function ForecastPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const data = useDashboardData();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;

  const [horizonDays, setHorizonDays] = useState<7 | 14 | 30>(14);
  const [includeExpectedPayouts, setIncludeExpectedPayouts] = useState(true);
  const [includeDailyBurnEstimate, setIncludeDailyBurnEstimate] = useState(true);
  const [includeRecurringRules, setIncludeRecurringRules] = useState(true);
  const [thresholdInr, setThresholdInr] = useState('500');
  const [simRepayInr, setSimRepayInr] = useState('0');
  const [showAllDays, setShowAllDays] = useState(false);

  const recurringQuery = useQuery({
    queryKey: ['finance', 'recurring_rules'],
    queryFn: fetchRecurringRules,
    enabled: Boolean(user),
  });

  const activeAccounts = useMemo(
    () => data.accounts.filter((a) => !a.is_archived),
    [data.accounts]
  );

  const actualCashBalancePaise = useMemo(
    () => activeAccounts.reduce((acc, a) => addPaise(acc, a.current_balance_paise), 0),
    [activeAccounts]
  );

  const reservedSavingsPaise = useMemo(
    () => computeReservedSavingsPaise(data.savingsGoals),
    [data.savingsGoals]
  );

  const intelligence = useMemo(
    () =>
      computeFinancialIntelligence({
        todayDate,
        transactions: data.transactions,
        categories: data.categories,
        dailyEarnings: data.dailyEarnings,
        salaryPeriods: data.salaryPeriods,
        commitments: data.commitments,
        liabilities: data.liabilities,
        recurringRules: recurringQuery.data ?? [],
      }),
    [
      todayDate,
      data.transactions,
      data.categories,
      data.dailyEarnings,
      data.salaryPeriods,
      data.commitments,
      data.liabilities,
      recurringQuery.data,
    ]
  );

  const lowBalanceThresholdPaise = useMemo(() => {
    try {
      return parseInrToPaise(thresholdInr || '0', { allowNegative: false, allowZero: true });
    } catch {
      return 50_000;
    }
  }, [thresholdInr]);

  const simulatedExtraRepaymentPaise = useMemo(() => {
    try {
      return parseInrToPaise(simRepayInr || '0', { allowNegative: false, allowZero: true });
    } catch {
      return 0;
    }
  }, [simRepayInr]);

  const timeline = useMemo(
    () =>
      buildCashFlowProjectionTimeline({
        todayDate,
        horizonDays,
        actualCashBalancePaise,
        reservedSavingsPaise,
        salaryPeriods: data.salaryPeriods,
        dailyEarnings: data.dailyEarnings,
        payoutRecords: data.payoutRecords,
        commitments: data.commitments,
        liabilities: data.liabilities,
        legacyCarries: data.legacyCarries,
        recurringRules: recurringQuery.data ?? [],
        averageDailySpendPaise: intelligence.averageDailySpend30dPaise,
        lowBalanceThresholdPaise,
        includeExpectedPayouts,
        includeDailyBurnEstimate,
        includeRecurringRules,
        simulatedExtraRepaymentPaise,
      }),
    [
      todayDate,
      horizonDays,
      actualCashBalancePaise,
      reservedSavingsPaise,
      data.salaryPeriods,
      data.dailyEarnings,
      data.payoutRecords,
      data.commitments,
      data.liabilities,
      data.legacyCarries,
      recurringQuery.data,
      intelligence.averageDailySpend30dPaise,
      lowBalanceThresholdPaise,
      includeExpectedPayouts,
      includeDailyBurnEstimate,
      includeRecurringRules,
      simulatedExtraRepaymentPaise,
    ]
  );

  const chartData = useMemo(
    () =>
      timeline.points.map((pt) => ({
        date: pt.date.slice(5),
        fullDate: pt.date,
        ProjectedBalance: paiseToInrNumber(pt.projectedBalancePaise),
        InflowEstimate: paiseToInrNumber(pt.expectedInflowPaise),
        Outflow: paiseToInrNumber(pt.scheduledOutflowPaise + pt.estimatedSpendPaise),
      })),
    [timeline.points]
  );

  const visiblePoints = useMemo(
    () =>
      showAllDays
        ? timeline.points
        : timeline.points.filter((p) => p.dayIndex === 0 || p.events.some((e) => e.kind !== 'daily_burn') || p.dayIndex === horizonDays),
    [timeline.points, showAllDays, horizonDays]
  );

  return (
    <div className="space-y-6">
      {/* Header & Horizon Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Financial Intelligence & Forecast</h1>
          <p className="text-sm text-muted-foreground">
            Runway estimates, cash-flow projections, burn-rate analytics, and shortage alerts.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-border bg-card p-1">
          {([7, 14, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setHorizonDays(days)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                horizonDays === days
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {days}-Day Forecast
            </button>
          ))}
        </div>
      </div>

      {/* Actual vs Forecast Separation Notice */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-xs">
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 text-primary shrink-0" />
          <span>
            <strong>Actual vs Estimate Separation:</strong> Projected balances are non-guaranteed simulations starting from your{' '}
            <strong>Actual Cash Balance ({formatInr(actualCashBalancePaise, { showPaise })})</strong>. Historical Legacy Carry (
            <strong>{formatInr(timeline.legacyCarryExcludedPaise, { showPaise })}</strong>) is excluded unless actively committed or simulated below.
          </span>
        </div>
      </div>

      {/* Shortage / Low Balance Alert */}
      {(timeline.firstShortageDate || timeline.firstLowBalanceDate) && (
        <div
          className={`flex items-start gap-3 rounded-xl border p-4 text-xs ${
            timeline.firstShortageDate
              ? 'border-destructive/50 bg-destructive/10 text-destructive'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-500'
          }`}
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-sm">
              {timeline.firstShortageDate
                ? `Projected Cash Shortage on ${timeline.firstShortageDate}`
                : `Low-Balance Warning on ${timeline.firstLowBalanceDate}`}
            </p>
            <p>
              Lowest projected balance in the next {horizonDays} days is{' '}
              <strong>{formatInr(timeline.lowestProjectedBalancePaise, { showPaise })}</strong> on{' '}
              <strong>{timeline.lowestProjectedBalanceDate}</strong>.
              {timeline.estimatedDepletionDate &&
                ` Estimated depletion date: ${timeline.estimatedDepletionDate}.`}
            </p>
          </div>
        </div>
      )}

      {/* Primary Forecast & Intelligence Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Actual Cash Balance</span>
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500">
              ACTUAL
            </span>
          </div>
          <p className="mt-1 text-xl font-semibold">
            {formatInr(actualCashBalancePaise, { showPaise })}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Reserved Savings: {formatInr(reservedSavingsPaise, { showPaise })}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{horizonDays}-Day Projected End</span>
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500">
              ESTIMATE
            </span>
          </div>
          <p
            className={`mt-1 text-xl font-semibold ${
              timeline.projectedEndingBalancePaise < 0 ? 'text-destructive' : ''
            }`}
          >
            {formatInr(timeline.projectedEndingBalancePaise, { showPaise })}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            +{formatInr(timeline.totalExpectedInflowsPaise, { showPaise })} in / -
            {formatInr(
              timeline.totalScheduledOutflowsPaise + timeline.totalEstimatedDailySpendPaise,
              { showPaise }
            )}{' '}
            out
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Avg Daily Spend (30d)</span>
            <TrendingDown className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-1 text-xl font-semibold">
            {formatInr(intelligence.averageDailySpend30dPaise, { showPaise })}/day
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            7d avg: {formatInr(intelligence.averageDailySpend7dPaise, { showPaise })}/day
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Avg Weekly Earnings</span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-1 text-xl font-semibold">
            {formatInr(intelligence.averageWeeklyEarningsPaise, { showPaise })}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Month Savings Rate:{' '}
            {intelligence.currentMonthSavingsRatePct !== null
              ? `${intelligence.currentMonthSavingsRatePct}%`
              : 'N/A'}
          </p>
        </div>
      </div>

      {/* Scenario Controls + Projection Chart */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Forecast Assumptions & What-If</h2>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Include Expected Payouts (Est.)</span>
              <input
                type="checkbox"
                checked={includeExpectedPayouts}
                onChange={(e) => setIncludeExpectedPayouts(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Include Avg Daily Spend Burn</span>
              <input
                type="checkbox"
                checked={includeDailyBurnEstimate}
                onChange={(e) => setIncludeDailyBurnEstimate(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Include Active Recurring Rules</span>
              <input
                type="checkbox"
                checked={includeRecurringRules}
                onChange={(e) => setIncludeRecurringRules(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>
          </div>

          <div className="space-y-3 pt-2 border-t border-border">
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">Low-Balance Alert Threshold (₹)</span>
              <input
                aria-label="Low-Balance Threshold"
                type="number"
                min="0"
                step="50"
                value={thresholdInr}
                onChange={(e) => setThresholdInr(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">
                Simulate Optional Legacy Repayment (₹)
              </span>
              <input
                aria-label="Simulate Legacy Repayment"
                type="number"
                min="0"
                step="50"
                value={simRepayInr}
                onChange={(e) => setSimRepayInr(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm"
              />
              <span className="text-[11px] text-muted-foreground">
                Simulates impact on cash without editing real balances.
              </span>
            </label>
          </div>

          <div className="rounded-lg bg-muted/40 p-3 text-[11px] text-muted-foreground space-y-1">
            <p className="font-medium text-foreground flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Window: {timeline.startDate} → {timeline.endDate}
            </p>
            <p>{timeline.assumptions.note}</p>
            {timeline.overdueExpectedPayoutsPaise > 0 && (
              <p className="text-amber-500">
                Note: {formatInr(timeline.overdueExpectedPayoutsPaise, { showPaise })} in past-due expected payouts is not assumed in future dates.
              </p>
            )}
          </div>
        </section>

        <section className="lg:col-span-2 rounded-xl border border-border bg-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Projected Cash Balance Curve ({horizonDays} Days)</h2>
              <p className="text-xs text-muted-foreground">
                Includes active commitments, scheduled EMIs, and selected estimate assumptions.
              </p>
            </div>
            <span className="text-xs text-muted-foreground">
              Lowest: {formatInr(timeline.lowestProjectedBalancePaise, { showPaise })}
            </span>
          </div>

          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <ReferenceLine y={0} stroke="#ef4444" strokeDasharray="3 3" />
                {lowBalanceThresholdPaise > 0 && (
                  <ReferenceLine
                    y={paiseToInrNumber(lowBalanceThresholdPaise)}
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                  />
                )}
                <Area
                  type="monotone"
                  dataKey="ProjectedBalance"
                  name="Projected Balance (₹)"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Payment Pressure & Monthly Trends */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Upcoming Payment Pressure & Monthly Trends</h2>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-[11px] text-muted-foreground">Next 7 Days</p>
              <p className="mt-1 text-sm font-semibold">
                {formatInr(intelligence.upcomingPressure7dPaise, { showPaise })}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-[11px] text-muted-foreground">Next 14 Days</p>
              <p className="mt-1 text-sm font-semibold">
                {formatInr(intelligence.upcomingPressure14dPaise, { showPaise })}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-[11px] text-muted-foreground">Next 30 Days</p>
              <p className="mt-1 text-sm font-semibold">
                {formatInr(intelligence.upcomingPressure30dPaise, { showPaise })}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-border">
            <div className="space-y-1">
              <p className="text-muted-foreground">This Month Income vs Prior</p>
              <p className="text-sm font-semibold flex items-center gap-1">
                {formatInr(intelligence.currentMonthIncomePaise, { showPaise })}
                {intelligence.incomeTrendPct !== null && (
                  <span
                    className={`inline-flex items-center text-[11px] ${
                      intelligence.incomeTrendPct >= 0 ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  >
                    {intelligence.incomeTrendPct >= 0 ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3" />
                    )}
                    {intelligence.incomeTrendPct}%
                  </span>
                )}
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-muted-foreground">This Month Expenses vs Prior</p>
              <p className="text-sm font-semibold flex items-center gap-1">
                {formatInr(intelligence.currentMonthExpensePaise, { showPaise })}
                {intelligence.expenseTrendPct !== null && (
                  <span
                    className={`inline-flex items-center text-[11px] ${
                      intelligence.expenseTrendPct <= 0 ? 'text-emerald-500' : 'text-destructive'
                    }`}
                  >
                    {intelligence.expenseTrendPct > 0 ? '+' : ''}
                    {intelligence.expenseTrendPct}%
                  </span>
                )}
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Expense Category Trends (Last 30d vs Prior 30d)</h2>
          {intelligence.categoryTrends.length === 0 ? (
            <EmptyState
              icon={<TrendingDown className="h-5 w-5" />}
              title="No expense trend data yet"
              description="Record posted expenses to compare 30-day category velocity."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2">Category</th>
                    <th className="py-2 text-right">Last 30d</th>
                    <th className="py-2 text-right">Share</th>
                    <th className="py-2 text-right">Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {intelligence.categoryTrends.slice(0, 6).map((c) => (
                    <tr key={c.categoryId ?? 'uncat'}>
                      <td className="py-2 font-medium">{c.categoryName}</td>
                      <td className="py-2 text-right">{formatInr(c.current30dPaise, { showPaise })}</td>
                      <td className="py-2 text-right text-muted-foreground">{c.sharePct}%</td>
                      <td className="py-2 text-right">
                        {c.deltaPct !== null
                          ? `${c.deltaPct > 0 ? '+' : ''}${c.deltaPct}%`
                          : formatInr(c.deltaPaise, { showPaise, signDisplay: 'always' })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Day-by-Day Timeline */}
      <section className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Projection Event Schedule</h2>
          <button
            type="button"
            onClick={() => setShowAllDays((v) => !v)}
            className="text-xs font-medium text-primary hover:underline"
          >
            {showAllDays ? 'Show Key Event Days Only' : `Show All ${horizonDays + 1} Days`}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Projected Events</th>
                <th className="px-4 py-2.5 text-right">Inflows (Est.)</th>
                <th className="px-4 py-2.5 text-right">Outflows</th>
                <th className="px-4 py-2.5 text-right">Projected Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visiblePoints.map((pt) => (
                <tr key={pt.date} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5 whitespace-nowrap font-medium">{pt.date}</td>
                  <td className="px-4 py-2.5">
                    {pt.events.length === 0 ? (
                      <span className="text-muted-foreground">Baseline</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {pt.events.map((ev, idx) => (
                          <span
                            key={`${pt.date}-${idx}`}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              ev.kind === 'inflow_estimate'
                                ? 'bg-emerald-500/15 text-emerald-500'
                                : ev.kind === 'simulation'
                                ? 'bg-blue-500/15 text-blue-500'
                                : ev.kind === 'scheduled_outflow'
                                ? 'bg-amber-500/15 text-amber-500'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {ev.label} ({formatInr(ev.amountPaise, { showPaise })})
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right text-emerald-500">
                    {pt.expectedInflowPaise > 0
                      ? `+${formatInr(pt.expectedInflowPaise, { showPaise })}`
                      : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right text-amber-500">
                    {pt.scheduledOutflowPaise + pt.estimatedSpendPaise > 0
                      ? `-${formatInr(pt.scheduledOutflowPaise + pt.estimatedSpendPaise, { showPaise })}`
                      : '—'}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-semibold ${
                      pt.projectedBalancePaise < 0
                        ? 'text-destructive'
                        : pt.projectedBalancePaise < lowBalanceThresholdPaise
                        ? 'text-amber-500'
                        : ''
                    }`}
                  >
                    {formatInr(pt.projectedBalancePaise, { showPaise })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

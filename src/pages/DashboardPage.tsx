import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  History,
  Info,
  Landmark,
  Lightbulb,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  CategorySpendingChart,
  DailySpendingTrendChart,
  ExpectedVsActualPayoutChart,
  IncomeVsExpenseChart,
  WeeklyEarningsChart,
  type DailySeriesPoint,
  type EarningsSeriesPoint,
  type PayoutComparisonPoint,
} from '@/components/dashboard/DashboardCharts';
import { DashboardCustomizeModal } from '@/components/dashboard/DashboardCustomizeModal';
import { LedgerDrilldownModal } from '@/components/dashboard/LedgerDrilldownModal';
import { QuickAddTransactionModal } from '@/components/transactions/QuickAddTransactionModal';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  AmberWaveAccent,
  HeroWalletIllustration,
  MiniBarsAccent,
  SparklineAccent,
} from '@/components/ui/FintechIcons';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import { getErrorMessage } from '@/lib/errors';
import {
  addDaysToIsoDate,
  addPaise,
  buildReconciledReportDataset,
  computeActiveCommitmentsPaise,
  computeCashFlowForecast,
  computeLegacyCarrySummary,
  computePayoutReconciliation,
  computeReservedSavingsPaise,
  formatInr,
  getLocalDateString,
  getMonthBounds,
  getWeekBounds,
  getYearBounds,
  paiseToInrNumber,
  subtractPaise,
  summarizePeriodLedger,
} from '@/domain/finance';
import { useDashboardData } from '@/hooks/useFinanceData';
import type { TransactionRow } from '@/types/database';

type RangePreset = 'today' | 'this_week' | 'this_month' | 'this_year' | 'custom';

export function DashboardPage() {
  const { profile } = useAuth();
  const { preferences, dashboardLayout, updateDashboardLayout } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;
  const currencyFormat = preferences.currencyFormat;

  const [rangePreset, setRangePreset] = useState<RangePreset>(() => {
    if (preferences.defaultDateRange === 'last_30_days') return 'custom';
    return preferences.defaultDateRange;
  });
  const [customStart, setCustomStart] = useState(() => addDaysToIsoDate(todayDate, -29));
  const [customEnd, setCustomEnd] = useState(todayDate);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [hideBalances, setHideBalances] = useState(false);
  const [formulaModal, setFormulaModal] = useState<'actual' | 'safe' | 'legacy' | null>(null);
  const [drilldown, setDrilldown] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    transactions: TransactionRow[];
  }>({ open: false, title: '', subtitle: '', transactions: [] });

  const activeRange = useMemo(() => {
    switch (rangePreset) {
      case 'today':
        return { startDate: todayDate, endDate: todayDate, label: 'Today' };
      case 'this_week': {
        const bounds = getWeekBounds(todayDate, preferences.weekStartDay);
        return { startDate: bounds.start, endDate: bounds.end, label: 'This Week' };
      }
      case 'this_month': {
        const bounds = getMonthBounds(todayDate);
        return { startDate: bounds.start, endDate: bounds.end, label: 'This Month' };
      }
      case 'this_year': {
        const bounds = getYearBounds(todayDate);
        return { startDate: bounds.start, endDate: bounds.end, label: 'This Year' };
      }
      case 'custom':
      default:
        return {
          startDate: customStart <= customEnd ? customStart : customEnd,
          endDate: customEnd >= customStart ? customEnd : customStart,
          label: `${customStart} to ${customEnd}`,
        };
    }
  }, [rangePreset, todayDate, preferences.weekStartDay, customStart, customEnd]);

  // Derived balances directly from account_balances_v
  const activeAccounts = useMemo(
    () => data.accounts.filter((a) => !a.is_archived),
    [data.accounts]
  );

  const actualCashBalancePaise = useMemo(
    () => activeAccounts.reduce((acc, a) => addPaise(acc, a.current_balance_paise), 0),
    [activeAccounts]
  );

  const openingCashTotalPaise = useMemo(
    () => activeAccounts.reduce((acc, a) => addPaise(acc, a.opening_balance_paise), 0),
    [activeAccounts]
  );

  const postedCreditsTotalPaise = useMemo(
    () => activeAccounts.reduce((acc, a) => addPaise(acc, a.posted_credits_paise), 0),
    [activeAccounts]
  );

  const postedDebitsTotalPaise = useMemo(
    () => activeAccounts.reduce((acc, a) => addPaise(acc, a.posted_debits_paise), 0),
    [activeAccounts]
  );

  const activeCommitmentsPaise = useMemo(
    () => computeActiveCommitmentsPaise(data.commitments),
    [data.commitments]
  );

  const reservedSavingsPaise = useMemo(
    () => computeReservedSavingsPaise(data.savingsGoals),
    [data.savingsGoals]
  );

  const safeToSpendPaise = useMemo(
    () =>
      subtractPaise(
        actualCashBalancePaise,
        addPaise(activeCommitmentsPaise, reservedSavingsPaise)
      ),
    [actualCashBalancePaise, activeCommitmentsPaise, reservedSavingsPaise]
  );

  const legacySummary = useMemo(
    () => computeLegacyCarrySummary(data.legacyCarries),
    [data.legacyCarries]
  );

  const todaySummary = useMemo(
    () =>
      summarizePeriodLedger(data.transactions, {
        startDate: todayDate,
        endDate: todayDate,
        timeZone,
      }),
    [data.transactions, todayDate, timeZone]
  );

  const periodReport = useMemo(
    () =>
      buildReconciledReportDataset(data.transactions, data.categories, {
        startDate: activeRange.startDate,
        endDate: activeRange.endDate,
        timeZone,
      }),
    [data.transactions, data.categories, activeRange, timeZone]
  );

  // Expected pending payout across non-reconciled salary periods
  const expectedPayoutSummary = useMemo(() => {
    let expectedPendingPaise = 0;
    const comparison: PayoutComparisonPoint[] = [];

    for (const period of data.salaryPeriods.slice(0, 6)) {
      const recon = computePayoutReconciliation(period, data.dailyEarnings, data.payoutRecords);
      if (period.status === 'draft' || period.status === 'expected' || period.status === 'partially_received') {
        const remaining = Math.max(
          0,
          subtractPaise(recon.expected.expectedNetPayoutPaise, recon.actualNetReceivedPaise)
        );
        expectedPendingPaise = addPaise(expectedPendingPaise, remaining);
      }
      comparison.push({
        periodLabel: `${period.period_start.slice(5)}..${period.period_end.slice(5)}`,
        expectedInr: paiseToInrNumber(recon.expected.expectedNetPayoutPaise),
        actualInr: paiseToInrNumber(recon.actualNetReceivedPaise),
      });
    }

    return {
      expectedPendingPaise,
      comparison: comparison.reverse(),
    };
  }, [data.salaryPeriods, data.dailyEarnings, data.payoutRecords]);

  // Daily income vs expense series for charts
  const dailySeries = useMemo<DailySeriesPoint[]>(() => {
    const map = new Map<string, { incomePaise: number; expensePaise: number }>();
    for (const txn of periodReport.transactions) {
      if (txn.txn_type === 'transfer_in' || txn.txn_type === 'transfer_out') continue;
      const entry = map.get(txn.txn_date) ?? { incomePaise: 0, expensePaise: 0 };
      if (txn.direction === 'credit') {
        entry.incomePaise = addPaise(entry.incomePaise, txn.amount_paise);
      } else {
        entry.expensePaise = addPaise(entry.expensePaise, txn.amount_paise);
      }
      map.set(txn.txn_date, entry);
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, val]) => ({
        date,
        label: date.slice(5),
        incomePaise: val.incomePaise,
        expensePaise: val.expensePaise,
        incomeInr: paiseToInrNumber(val.incomePaise),
        expenseInr: paiseToInrNumber(val.expensePaise),
      }));
  }, [periodReport.transactions]);

  // Daily earnings chart series
  const earningsSeries = useMemo<EarningsSeriesPoint[]>(() => {
    return [...data.dailyEarnings]
      .filter((e) => e.earning_date >= activeRange.startDate && e.earning_date <= activeRange.endDate)
      .sort((a, b) => a.earning_date.localeCompare(b.earning_date))
      .map((e) => {
        const orderPaise = addPaise(e.order_earnings_paise, e.other_earnings_paise);
        const total = addPaise(orderPaise, e.incentives_paise);
        return {
          date: e.earning_date,
          label: e.earning_date.slice(5),
          orderEarningsInr: paiseToInrNumber(orderPaise),
          incentivesInr: paiseToInrNumber(e.incentives_paise),
          totalInr: paiseToInrNumber(total),
        };
      });
  }, [data.dailyEarnings, activeRange]);

  // Runway & Health Calculation
  const healthMetrics = useMemo(() => {
    const startMs = Date.parse(activeRange.startDate);
    const endMs = Date.parse(activeRange.endDate);
    const daysInWindow = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
    const totalOutflow = addPaise(periodReport.totalExpensePaise, periodReport.totalRepaymentPaise);
    const avgDailySpend = Math.round(totalOutflow / daysInWindow);
    const forecast = computeCashFlowForecast({
      currentActualBalancePaise: actualCashBalancePaise,
      expectedInflowsPaise: expectedPayoutSummary.expectedPendingPaise,
      expectedOutflowsPaise: addPaise(activeCommitmentsPaise, totalOutflow),
      averageDailySpendPaise: avgDailySpend,
      startDate: activeRange.startDate,
      endDate: activeRange.endDate,
    });
    return { avgDailySpend, forecast };
  }, [
    activeRange,
    periodReport.totalExpensePaise,
    periodReport.totalRepaymentPaise,
    actualCashBalancePaise,
    expectedPayoutSummary.expectedPendingPaise,
    activeCommitmentsPaise,
  ]);

  // Real contextual alerts (zero fake alerts)
  const alerts = useMemo(() => {
    const items: Array<{ tone: 'warning' | 'info'; text: string; actionTo: string; actionLabel: string }> = [];

    if (activeAccounts.length === 0) {
      items.push({
        tone: 'warning',
        text: 'No active bank or cash accounts configured yet. Set up your starting baseline to track live balances.',
        actionTo: '/onboarding',
        actionLabel: 'Run Setup',
      });
    } else {
      if (safeToSpendPaise < 0) {
        items.push({
          tone: 'warning',
          text: `Safe-to-Spend is negative (${formatInr(safeToSpendPaise, { showPaise })}). Active commitments exceed actual cash balance.`,
          actionTo: '/liabilities',
          actionLabel: 'Review Commitments',
        });
      } else if (
        preferences.reminderSettings.low_balance &&
        actualCashBalancePaise <= preferences.reminderSettings.low_balance_threshold_paise
      ) {
        items.push({
          tone: 'warning',
          text: `Actual Cash Balance (${formatInr(actualCashBalancePaise, { showPaise })}) is at or below your configured low-balance alert threshold.`,
          actionTo: '/forecast',
          actionLabel: 'Inspect Runway',
        });
      }
    }

    if (expectedPayoutSummary.expectedPendingPaise > 0) {
      items.push({
        tone: 'info',
        text: `Estimated ${formatInr(expectedPayoutSummary.expectedPendingPaise, { showPaise })} in expected gig-work payout is pending bank settlement (not yet counted in cash balance).`,
        actionTo: '/payouts',
        actionLabel: 'Reconcile Payouts',
      });
    }

    if (legacySummary.totalOutstandingPaise > 0 && activeCommitmentsPaise === 0) {
      items.push({
        tone: 'info',
        text: `Legacy Carry of ${formatInr(legacySummary.totalOutstandingPaise, { showPaise })} is tracked separately and currently does not reduce Safe-to-Spend.`,
        actionTo: '/legacy-carry',
        actionLabel: 'Manage Legacy Carry',
      });
    }

    return items;
  }, [
    activeAccounts.length,
    safeToSpendPaise,
    actualCashBalancePaise,
    preferences.reminderSettings,
    expectedPayoutSummary.expectedPendingPaise,
    legacySummary.totalOutstandingPaise,
    activeCommitmentsPaise,
    showPaise,
  ]);

  const orderedWidgets = useMemo(
    () =>
      [...dashboardLayout.widgets]
        .filter((w) => w.visible)
        .sort((a, b) => a.order - b.order),
    [dashboardLayout.widgets]
  );

  const isWidgetVisible = (id: string) => orderedWidgets.some((w) => w.id === id);
  const getWidgetChartType = (id: string): 'bar' | 'area' | 'line' => {
    const found = orderedWidgets.find((w) => w.id === id);
    if (found?.chartType === 'area' || found?.chartType === 'line') return found.chartType;
    return 'bar';
  };

  const openDateDrilldown = (date: string) => {
    const txns = periodReport.transactions.filter((t) => t.txn_date === date);
    setDrilldown({
      open: true,
      title: `Transactions on ${date}`,
      subtitle: 'Filtered from chart selection',
      transactions: txns,
    });
  };

  const openCategoryDrilldown = (categoryId: string | null, categoryName: string) => {
    const txns = periodReport.transactions.filter(
      (t) => t.category_id === categoryId && t.direction === 'debit'
    );
    setDrilldown({
      open: true,
      title: `${categoryName} Expenses`,
      subtitle: `${activeRange.startDate} to ${activeRange.endDate}`,
      transactions: txns,
    });
  };

  const densityPad = preferences.density === 'compact' ? 'p-3.5' : 'p-5';

  if (data.error) {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm">
        <p className="font-semibold text-red-300">Unable to load dashboard financial data</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {getErrorMessage(data.error, 'Unexpected database query error.')}
        </p>
        <button
          type="button"
          onClick={() => void data.refetchAll()}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hero Header Card */}
      <section className="relative overflow-hidden rounded-2xl border border-[#2AA198]/35 bg-gradient-to-br from-[#021048] via-[#052954] to-[#085C5E]/90 p-5 text-white shadow-lg shadow-[#021048]/40">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#88F5E3]/30 bg-[#085C5E]/60 text-[#88F5E3]">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">Financial Dashboard</h1>
              <p className="mt-0.5 text-xs text-[#88F5E3]/80">
                Live database position • Range:{' '}
                <span className="font-semibold text-white">{activeRange.startDate}</span> to{' '}
                <span className="font-semibold text-white">{activeRange.endDate}</span>
              </p>
            </div>
          </div>

          <div className="hidden sm:block shrink-0">
            <HeroWalletIllustration className="h-20 w-28 drop-shadow-md" />
          </div>
        </div>
      </section>

      {/* Timeframe Pills & Action Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {/* Date Range Switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'today', label: 'Daily', icon: CalendarDays },
                { id: 'this_week', label: 'Weekly', icon: BarChart3 },
                { id: 'this_month', label: 'Monthly', icon: Calendar },
                { id: 'this_year', label: 'Yearly', icon: TrendingUp },
                { id: 'custom', label: 'Custom', icon: SlidersHorizontal },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setRangePreset(id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  rangePreset === id
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25 font-semibold'
                    : 'border-border bg-card/80 text-muted-foreground hover:border-[#2AA198]/50 hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {rangePreset === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-full border border-input bg-card px-3 py-1 text-xs"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-full border border-input bg-card px-3 py-1 text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-semibold hover:border-[#2AA198]/60 hover:bg-muted/70"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#2AA198]" />
            Customize
          </button>

          <button
            type="button"
            onClick={() => setQuickAddOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm shadow-primary/25 hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            Quick Add
          </button>
        </div>
      </div>

      {/* Contextual Alerts */}
      {alerts.length > 0 && (
        <div className="space-y-2">
          {alerts.map((alert, idx) => (
            <div
              key={idx}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                alert.tone === 'warning'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-border bg-card text-foreground'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {alert.tone === 'warning' ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                ) : (
                  <Info className="h-4 w-4 shrink-0 text-primary" />
                )}
                <span>{alert.text}</span>
              </div>
              <Link to={alert.actionTo} className="font-semibold text-primary hover:underline">
                {alert.actionLabel} →
              </Link>
            </div>
          ))}
        </div>
      )}

      {/* Loading Skeleton */}
      {data.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-xl border border-border bg-card" />
          ))}
        </div>
      ) : (
        <>
          {/* Core 4-Pillar Financial Position Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {isWidgetVisible('actual_balance') && (
              <div
                onClick={() =>
                  setDrilldown({
                    open: true,
                    title: 'Actual Bank & Cash Ledger',
                    subtitle: 'Posted transactions affecting real liquidity',
                    transactions: data.transactions,
                  })
                }
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setDrilldown({
                      open: true,
                      title: 'Actual Bank & Cash Ledger',
                      subtitle: 'Posted transactions affecting real liquidity',
                      transactions: data.transactions,
                    });
                  }
                }}
                className={`group relative cursor-pointer overflow-hidden rounded-2xl border border-[#2AA198]/45 bg-gradient-to-br from-[#085C5E]/55 via-card to-card ${densityPad} shadow-md transition hover:border-[#88F5E3]/70`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#88F5E3]/40 bg-[#085C5E]/60 text-[#88F5E3] shadow-inner">
                      <Wallet className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-muted-foreground">Actual Cash Balance</span>
                        <button
                          type="button"
                          aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
                          onClick={(e) => {
                            e.stopPropagation();
                            setHideBalances((v) => !v);
                          }}
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                        >
                          {hideBalances ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight">
                        {hideBalances
                          ? '₹••••••'
                          : formatInr(actualCashBalancePaise, { showPaise, format: currencyFormat })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Explain Actual Cash Balance calculation"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFormulaModal('actual');
                      }}
                      className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background/50 text-muted-foreground group-hover:text-foreground">
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>

                <div className="mt-2 flex items-end justify-between gap-2">
                  <p className="text-[11px] text-muted-foreground">
                    Across {activeAccounts.length} active account(s) • Click for ledger
                  </p>
                  <SparklineAccent color="#88F5E3" />
                </div>
              </div>
            )}

            {isWidgetVisible('safe_to_spend') && (
              <div
                onClick={() =>
                  setDrilldown({
                    open: true,
                    title: 'Transactions Behind Safe-to-Spend',
                    subtitle: `Actual Cash minus ${formatInr(addPaise(activeCommitmentsPaise, reservedSavingsPaise), { showPaise })} reserved`,
                    transactions: data.transactions,
                  })
                }
                role="button"
                tabIndex={0}
                className={`group relative cursor-pointer overflow-hidden rounded-2xl border border-sky-400/35 bg-gradient-to-br from-[#021048] via-[#072B6B]/65 to-card ${densityPad} shadow-md transition hover:border-sky-300/60`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-sky-400/40 bg-sky-500/20 text-sky-300 shadow-inner">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-muted-foreground">Safe-to-Spend</span>
                      <p
                        className={`mt-1 text-2xl font-bold tabular-nums tracking-tight ${
                          safeToSpendPaise < 0 ? 'text-red-400' : 'text-[#88F5E3]'
                        }`}
                      >
                        {hideBalances
                          ? '₹••••••'
                          : formatInr(safeToSpendPaise, { showPaise, format: currencyFormat })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Explain Safe-to-Spend calculation"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFormulaModal('safe');
                      }}
                      className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background/50 text-muted-foreground group-hover:text-foreground">
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>

                <div className="mt-2 flex items-end justify-between gap-2">
                  <p className="text-[11px] text-muted-foreground">
                    Cash minus active commitments & reserved savings
                  </p>
                  <MiniBarsAccent color="#38BDF8" />
                </div>
              </div>
            )}

            {isWidgetVisible('active_commitments') && (
              <Link
                to="/liabilities"
                className={`group relative block overflow-hidden rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/20 via-card to-card ${densityPad} shadow-md transition hover:border-amber-400/65`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/20 text-amber-300 shadow-inner">
                      <CalendarPlus className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-muted-foreground">Active Commitments</span>
                      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight">
                        {hideBalances
                          ? '₹••••••'
                          : formatInr(activeCommitmentsPaise, { showPaise, format: currencyFormat })}
                      </p>
                    </div>
                  </div>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background/50 text-muted-foreground group-hover:text-foreground">
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>

                <div className="mt-2 flex items-end justify-between gap-2">
                  <p className="text-[11px] text-muted-foreground">
                    {data.commitments.length} active reservation(s) reducing Safe-to-Spend
                  </p>
                  <AmberWaveAccent />
                </div>
              </Link>
            )}

            {isWidgetVisible('legacy_outstanding') && (
              <div
                onClick={() => setFormulaModal('legacy')}
                role="button"
                tabIndex={0}
                className={`group relative cursor-pointer overflow-hidden rounded-2xl border border-[#2AA198]/35 bg-gradient-to-br from-[#021048] via-[#085C5E]/35 to-card ${densityPad} shadow-md transition hover:border-[#88F5E3]/60`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-cyan-400/40 bg-cyan-500/15 text-cyan-300 shadow-inner">
                      <History className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-muted-foreground">Legacy Outstanding</span>
                      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight">
                        {hideBalances
                          ? '₹••••••'
                          : formatInr(legacySummary.totalOutstandingPaise, { showPaise, format: currencyFormat })}
                      </p>
                    </div>
                  </div>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background/50 text-muted-foreground group-hover:text-foreground">
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>

                <div className="mt-2 flex items-end justify-between gap-2">
                  <p className="text-[11px] text-muted-foreground">
                    Historical carry • Isolated from Bank Balance
                  </p>
                  <SparklineAccent color="#2AA198" />
                </div>
              </div>
            )}
          </div>

          {/* Insight Strip */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#2AA198]/35 bg-gradient-to-r from-[#085C5E]/40 via-card to-[#021048]/80 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-amber-300">
                <Lightbulb className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-semibold">Plan smart. Spend better.</p>
                <p className="text-[11px] text-muted-foreground">
                  Track daily expenses separately from legacy obligations to keep cash clarity.
                </p>
              </div>
            </div>
            <Link
              to="/savings"
              aria-label="Savings Goals"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#88F5E3]/30 bg-background/40 text-[#88F5E3] hover:bg-primary/15"
            >
              <Target className="h-4 w-4" />
            </Link>
          </div>

          {/* Secondary Metric Strip: Today, Period, Expected Payout, Health */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className={`rounded-xl border border-border bg-card ${densityPad} space-y-1`}>
              <span className="text-xs text-muted-foreground">Today ({todayDate})</span>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <ArrowDownLeft className="h-3.5 w-3.5" />
                  In: <strong className="tabular-nums">{formatInr(todaySummary.totalIncomePaise, { showPaise })}</strong>
                </span>
                <span className="inline-flex items-center gap-1 text-red-400">
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  Out: <strong className="tabular-nums">{formatInr(addPaise(todaySummary.totalExpensePaise, todaySummary.totalRepaymentPaise), { showPaise })}</strong>
                </span>
              </div>
            </div>

            <div className={`rounded-xl border border-border bg-card ${densityPad} space-y-1`}>
              <span className="text-xs text-muted-foreground">{activeRange.label} Summary</span>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-emerald-400 tabular-nums font-semibold">
                  +{formatInr(periodReport.totalIncomePaise, { showPaise })}
                </span>
                <span className="text-red-400 tabular-nums font-semibold">
                  -{formatInr(addPaise(periodReport.totalExpensePaise, periodReport.totalRepaymentPaise), { showPaise })}
                </span>
              </div>
            </div>

            <Link
              to="/payouts"
              className={`block rounded-xl border border-border bg-card ${densityPad} space-y-1 hover:border-primary/50`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Expected Payout (Est.)</span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">Not Cash</span>
              </div>
              <p className="text-lg font-semibold tabular-nums">
                {formatInr(expectedPayoutSummary.expectedPendingPaise, { showPaise })}
              </p>
            </Link>

            <Link
              to="/forecast"
              className={`block rounded-xl border border-border bg-card ${densityPad} space-y-1 hover:border-primary/50`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Cash Runway Indicator</span>
                <ShieldCheck className="h-4 w-4 text-primary" />
              </div>
              <p className="text-lg font-semibold tabular-nums">
                {healthMetrics.forecast.estimatedRunwayDays !== null
                  ? `~${healthMetrics.forecast.estimatedRunwayDays} day(s)`
                  : 'No spend avg yet'}
              </p>
            </Link>
          </div>

          {/* Interactive Charts & Modules Grid (Ordered by user's dashboardLayout) */}
          <div
            className={`grid gap-6 ${
              dashboardLayout.layoutPreset === 'compact' ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
            }`}
          >
            {orderedWidgets.map((widget) => {
              if (
                widget.id === 'actual_balance' ||
                widget.id === 'safe_to_spend' ||
                widget.id === 'active_commitments' ||
                widget.id === 'legacy_outstanding'
              ) {
                return null;
              }

              if (widget.id === 'income_vs_expense') {
                return (
                  <section key={widget.id} className="rounded-xl border border-border bg-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold">Income vs Expenses</h2>
                        <p className="text-[11px] text-muted-foreground">Click any bar/point to inspect day transactions</p>
                      </div>
                      <span className="text-[11px] text-muted-foreground">{activeRange.label}</span>
                    </div>
                    <IncomeVsExpenseChart
                      data={dailySeries}
                      chartType={getWidgetChartType('income_vs_expense')}
                      showPaise={showPaise}
                      onSelectDate={openDateDrilldown}
                    />
                  </section>
                );
              }

              if (widget.id === 'daily_spending') {
                return (
                  <section key={widget.id} className="rounded-xl border border-border bg-card p-5 space-y-3">
                    <div>
                      <h2 className="text-sm font-semibold">Daily Spending Trend</h2>
                      <p className="text-[11px] text-muted-foreground">Posted cash outflow trajectory</p>
                    </div>
                    <DailySpendingTrendChart
                      data={dailySeries}
                      showPaise={showPaise}
                      onSelectDate={openDateDrilldown}
                    />
                  </section>
                );
              }

              if (widget.id === 'weekly_earnings') {
                return (
                  <section key={widget.id} className="rounded-xl border border-border bg-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold">Gig-Work Daily Earnings</h2>
                        <p className="text-[11px] text-muted-foreground">Order earnings + incentives logged (accrual)</p>
                      </div>
                      <Link to="/earnings" className="text-xs font-medium text-primary hover:underline">
                        Log Earnings →
                      </Link>
                    </div>
                    <WeeklyEarningsChart data={earningsSeries} showPaise={showPaise} />
                  </section>
                );
              }

              if (widget.id === 'category_spending') {
                return (
                  <section key={widget.id} className="rounded-xl border border-border bg-card p-5 space-y-3">
                    <div>
                      <h2 className="text-sm font-semibold">Category-wise Spending</h2>
                      <p className="text-[11px] text-muted-foreground">Click a slice or category row to filter transactions</p>
                    </div>
                    <CategorySpendingChart
                      items={periodReport.categoryBreakdown}
                      showPaise={showPaise}
                      onSelectCategory={openCategoryDrilldown}
                    />
                  </section>
                );
              }

              if (widget.id === 'payout_comparison') {
                return (
                  <section key={widget.id} className="rounded-xl border border-border bg-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold">Expected vs Actual Payout</h2>
                        <p className="text-[11px] text-muted-foreground">Estimated net payout vs bank-reconciled income</p>
                      </div>
                      <Link to="/payouts" className="text-xs font-medium text-primary hover:underline">
                        Payouts →
                      </Link>
                    </div>
                    <ExpectedVsActualPayoutChart data={expectedPayoutSummary.comparison} showPaise={showPaise} />
                  </section>
                );
              }

              if (widget.id === 'debt_progress') {
                return (
                  <section key={widget.id} className="rounded-xl border border-border bg-card p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold">Debt & Legacy Repayment Progress</h2>
                      <Link to="/legacy-carry" className="text-xs font-medium text-primary hover:underline">
                        Manage →
                      </Link>
                    </div>
                    {data.legacyCarries.length === 0 && data.liabilities.length === 0 ? (
                      <EmptyState
                        icon={<Landmark className="h-5 w-5" />}
                        title="No debts or legacy carry entries"
                        description="Historical obligations and Bike EMIs will track repayment progress here."
                      />
                    ) : (
                      <div className="space-y-3">
                        {data.legacyCarries.map((item) => {
                          const paid = Math.max(0, item.initial_amount_paise - item.outstanding_paise);
                          const pct = Math.min(100, Math.round((paid / item.initial_amount_paise) * 100));
                          return (
                            <div key={item.id} className="space-y-1.5 rounded-lg border border-border p-3">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium">{item.title}</span>
                                <span className="tabular-nums text-muted-foreground">
                                  {formatInr(item.outstanding_paise, { showPaise })} left
                                </span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                <div className="h-full bg-cyan-500 transition-all" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                        {data.liabilities.map((item) => {
                          const paid = Math.max(0, item.principal_paise - item.outstanding_paise);
                          const pct = Math.min(100, Math.round((paid / item.principal_paise) * 100));
                          return (
                            <div key={item.id} className="space-y-1.5 rounded-lg border border-border p-3">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium">{item.title}</span>
                                <span className="tabular-nums text-muted-foreground">
                                  {formatInr(item.outstanding_paise, { showPaise })} left
                                </span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              }

              if (widget.id === 'savings_progress') {
                return (
                  <section key={widget.id} className="rounded-xl border border-border bg-card p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold">Savings Goals Progress</h2>
                      <Link to="/savings" className="text-xs font-medium text-primary hover:underline">
                        Savings →
                      </Link>
                    </div>
                    {data.savingsGoals.length === 0 ? (
                      <EmptyState
                        icon={<Wallet className="h-5 w-5" />}
                        title="No savings goals yet"
                        description="Create an emergency fund or bike maintenance goal in Savings."
                      />
                    ) : (
                      <div className="space-y-3">
                        {data.savingsGoals.map((goal) => {
                          const pct = Math.min(
                            100,
                            Math.round((goal.current_amount_paise / goal.target_amount_paise) * 100)
                          );
                          return (
                            <div key={goal.id} className="space-y-1.5 rounded-lg border border-border p-3">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium">{goal.name}</span>
                                <span className="tabular-nums text-muted-foreground">
                                  {formatInr(goal.current_amount_paise, { showPaise })} /{' '}
                                  {formatInr(goal.target_amount_paise, { showPaise })}
                                </span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              }

              if (widget.id === 'upcoming_payments') {
                return (
                  <section key={widget.id} className="rounded-xl border border-border bg-card p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold">Upcoming Commitments & Reminders</h2>
                      <Link to="/calendar" className="text-xs font-medium text-primary hover:underline">
                        Calendar →
                      </Link>
                    </div>
                    {data.commitments.length === 0 && data.reminders.length === 0 ? (
                      <EmptyState
                        icon={<CalendarClock className="h-5 w-5" />}
                        title="No upcoming payments scheduled"
                        description="Activate EMI commitments or add reminders to avoid late surprises."
                      />
                    ) : (
                      <div className="space-y-2">
                        {data.commitments.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-medium">{c.title}</p>
                              <p className="text-[11px] text-muted-foreground">
                                Commitment {c.due_date ? `• Due ${c.due_date}` : ''}
                              </p>
                            </div>
                            <span className="font-semibold tabular-nums text-amber-400">
                              {formatInr(Math.max(0, c.planned_amount_paise - c.fulfilled_amount_paise), {
                                showPaise,
                              })}
                            </span>
                          </div>
                        ))}
                        {data.reminders.slice(0, 5).map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-medium">{r.title}</p>
                              <p className="text-[11px] text-muted-foreground">
                                Reminder • {r.due_at.slice(0, 10)}
                              </p>
                            </div>
                            {r.amount_paise !== null && (
                              <span className="font-semibold tabular-nums">
                                {formatInr(r.amount_paise, { showPaise })}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              }

              return null;
            })}
          </div>
        </>
      )}

      {/* Calculation Explanation Modal */}
      <Modal
        open={formulaModal !== null}
        onClose={() => setFormulaModal(null)}
        title={
          formulaModal === 'actual'
            ? 'How Actual Cash Balance is Calculated'
            : formulaModal === 'safe'
            ? 'How Safe-to-Spend is Calculated'
            : 'How Legacy Carry Works'
        }
      >
        {formulaModal === 'actual' && (
          <div className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              Actual Cash Balance reflects only real money in your bank/cash accounts based on posted ledger entries:
            </p>
            <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span>Opening Balances</span>
                <span>{formatInr(openingCashTotalPaise, { showPaise })}</span>
              </div>
              <div className="flex justify-between text-emerald-400">
                <span>+ Posted Credits</span>
                <span>+{formatInr(postedCreditsTotalPaise, { showPaise })}</span>
              </div>
              <div className="flex justify-between text-red-400">
                <span>- Posted Debits</span>
                <span>-{formatInr(postedDebitsTotalPaise, { showPaise })}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-1.5 font-semibold">
                <span>= Actual Cash Balance</span>
                <span>{formatInr(actualCashBalancePaise, { showPaise })}</span>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Historical Legacy Carry and unreceived Expected Payouts are excluded by design.
            </p>
          </div>
        )}

        {formulaModal === 'safe' && (
          <div className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              Safe-to-Spend tells you how much liquidity can safely be spent without jeopardizing active commitments:
            </p>
            <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span>Actual Cash Balance</span>
                <span>{formatInr(actualCashBalancePaise, { showPaise })}</span>
              </div>
              <div className="flex justify-between text-amber-400">
                <span>- Active Commitments</span>
                <span>-{formatInr(activeCommitmentsPaise, { showPaise })}</span>
              </div>
              <div className="flex justify-between text-cyan-400">
                <span>- Reserved Savings Goals</span>
                <span>-{formatInr(reservedSavingsPaise, { showPaise })}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-1.5 font-semibold">
                <span>= Safe-to-Spend</span>
                <span>{formatInr(safeToSpendPaise, { showPaise })}</span>
              </div>
            </div>
          </div>
        )}

        {formulaModal === 'legacy' && (
          <div className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              Legacy Carry represents previous unpaid obligations ({formatInr(legacySummary.totalOutstandingPaise, { showPaise })} currently outstanding). It does <strong>not</strong> auto-deduct from your bank balance.
            </p>
            <p className="text-muted-foreground">
              When you repay towards Legacy Carry, one linked repayment transaction decreases your bank balance and Legacy Outstanding equally.
            </p>
            <div className="pt-1">
              <Link
                to="/legacy-carry"
                onClick={() => setFormulaModal(null)}
                className="font-medium text-primary hover:underline"
              >
                Open Legacy Carry Manager →
              </Link>
            </div>
          </div>
        )}
      </Modal>

      <QuickAddTransactionModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        accounts={data.accounts}
        categories={data.categories}
      />

      <DashboardCustomizeModal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        layout={dashboardLayout}
        onSave={async (next) => {
          await updateDashboardLayout(next);
          pushToast({
            variant: 'success',
            title: 'Dashboard layout saved',
            description: 'Widget visibility and order updated in database.',
          });
        }}
      />

      <LedgerDrilldownModal
        open={drilldown.open}
        onClose={() => setDrilldown((prev) => ({ ...prev, open: false }))}
        title={drilldown.title}
        subtitle={drilldown.subtitle}
        transactions={drilldown.transactions}
        categories={data.categories}
        showPaise={showPaise}
      />
    </div>
  );
}

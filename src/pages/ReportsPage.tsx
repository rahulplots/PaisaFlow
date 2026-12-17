import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  RefreshCw,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import { getErrorMessage } from '@/lib/errors';
import {
  buildGeneratedReport,
  formatInr,
  getLocalDateString,
  getMonthBounds,
  getReportPresetDates,
  getWeekBounds,
  getYearBounds,
  paiseToInrNumber,
  REPORT_TYPE_DEFINITIONS,
  type ReportFilterConfig,
  type ReportPaymentStatusFilter,
  type ReportTypeId,
} from '@/domain/finance';
import {
  generateReportCsv,
  generateReportExcelBuffer,
  generateReportPdfBlob,
  triggerBrowserDownload,
} from '@/services/reports';
import { fetchReportDatabaseSource } from '@/services/supabase/reportsService';
import type { TransactionType } from '@/types/database';

const TXN_PAGE_SIZE = 25;

export function ReportsPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const weekBounds = getWeekBounds(todayDate, preferences.weekStartDay);
  const monthBounds = getMonthBounds(todayDate);
  const yearBounds = getYearBounds(todayDate);
  const showPaise = preferences.showPaise;

  const [reportType, setReportType] = useState<ReportTypeId>('monthly_financial');
  const [startDate, setStartDate] = useState(monthBounds.start);
  const [endDate, setEndDate] = useState(monthBounds.end);
  const [accountId, setAccountId] = useState('all');
  const [txnType, setTxnType] = useState<'all' | TransactionType>('all');
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [paymentStatus, setPaymentStatus] = useState<ReportPaymentStatusFilter>('posted');
  const [includeNotes, setIncludeNotes] = useState(true);
  const [includeCharts, setIncludeCharts] = useState(true);
  const [includeLegacyCarry, setIncludeLegacyCarry] = useState(true);
  const [includeForecasts, setIncludeForecasts] = useState(false);

  const [activeTab, setActiveTab] = useState<
    'overview' | 'transactions' | 'categories' | 'salary' | 'debt' | 'planning'
  >('overview');
  const [txnPage, setTxnPage] = useState(1);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'excel' | 'csv' | null>(null);

  const sourceQuery = useQuery({
    queryKey: ['finance', 'reports_source', user?.id],
    queryFn: fetchReportDatabaseSource,
    enabled: Boolean(user),
  });

  const handleReportTypeChange = (nextType: ReportTypeId) => {
    setReportType(nextType);
    setTxnPage(1);
    const def = REPORT_TYPE_DEFINITIONS.find((d) => d.id === nextType);
    if (def) {
      const dates = getReportPresetDates(
        def.defaultPreset,
        todayDate,
        weekBounds,
        monthBounds,
        yearBounds
      );
      setStartDate(dates.startDate);
      setEndDate(dates.endDate);
      if (def.focus === 'salary') setActiveTab('salary');
      else if (def.focus === 'debt') setActiveTab('debt');
      else if (def.focus === 'budget' || def.focus === 'savings') setActiveTab('planning');
      else setActiveTab('overview');
    }
  };

  const toggleCategory = (catId: string) => {
    setTxnPage(1);
    setCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const filters: ReportFilterConfig = useMemo(
    () => ({
      reportType,
      startDate,
      endDate,
      accountId,
      txnType,
      categoryIds,
      paymentStatus,
      includeNotes,
      includeCharts,
      includeLegacyCarry,
      includeForecasts,
    }),
    [
      reportType,
      startDate,
      endDate,
      accountId,
      txnType,
      categoryIds,
      paymentStatus,
      includeNotes,
      includeCharts,
      includeLegacyCarry,
      includeForecasts,
    ]
  );

  const dateRangeInvalid = Boolean(startDate && endDate && startDate > endDate);

  const report = useMemo(() => {
    if (!sourceQuery.data || dateRangeInvalid) return null;
    return buildGeneratedReport(sourceQuery.data, filters, { timeZone });
  }, [sourceQuery.data, dateRangeInvalid, filters, timeZone]);

  const accountMap = useMemo(
    () => new Map((sourceQuery.data?.accounts ?? []).map((a) => [a.account_id, a.name])),
    [sourceQuery.data?.accounts]
  );
  const categoryMap = useMemo(
    () => new Map((sourceQuery.data?.categories ?? []).map((c) => [c.id, c.name])),
    [sourceQuery.data?.categories]
  );

  const totalTxnPages = Math.max(1, Math.ceil((report?.transactions.length ?? 0) / TXN_PAGE_SIZE));
  const pagedTransactions = useMemo(() => {
    if (!report) return [];
    const safePage = Math.min(txnPage, totalTxnPages);
    const start = (safePage - 1) * TXN_PAGE_SIZE;
    return report.transactions.slice(start, start + TXN_PAGE_SIZE);
  }, [report, txnPage, totalTxnPages]);

  const fileSlug = `${reportType}-${startDate || 'all'}-to-${endDate || 'all'}`;

  const handleExport = async (format: 'pdf' | 'excel' | 'csv') => {
    if (!report || !sourceQuery.data) return;
    setExportingFormat(format);
    try {
      const ctx = {
        accounts: sourceQuery.data.accounts,
        categories: sourceQuery.data.categories,
        showPaise,
      };
      if (format === 'csv') {
        const csv = generateReportCsv(report, ctx);
        triggerBrowserDownload(
          new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
          `paisaflow-${fileSlug}.csv`
        );
      } else if (format === 'excel') {
        const buffer = await generateReportExcelBuffer(report, ctx);
        triggerBrowserDownload(
          new Blob([buffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
          `paisaflow-${fileSlug}.xlsx`
        );
      } else {
        const pdfBlob = generateReportPdfBlob(report, ctx);
        triggerBrowserDownload(pdfBlob, `paisaflow-${fileSlug}.pdf`);
      }
      pushToast({
        variant: 'success',
        title: `${format.toUpperCase()} report downloaded`,
        description: `${report.meta.title} (${report.meta.postedTransactionCount} posted records)`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: `Failed to generate ${format.toUpperCase()} report`,
        description: err instanceof Error ? err.message : 'Unknown export error.',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FileSpreadsheet}
        title="Reports Centre"
        subtitle="Database-reconciled financial statements, preview, and instant PDF, Excel, or CSV exports."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void sourceQuery.refetch()}
              disabled={sourceQuery.isFetching}
              className="inline-flex items-center gap-2 rounded-full border border-[#88F5E3]/30 bg-[#021048]/60 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#021048]/90 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#88F5E3] ${sourceQuery.isFetching ? 'animate-spin' : ''}`} />
              Refresh DB Data
            </button>

            <button
              type="button"
              onClick={() => void handleExport('pdf')}
              disabled={!report || exportingFormat !== null}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              {exportingFormat === 'pdf' ? 'Building PDF...' : 'Download PDF'}
            </button>

            <button
              type="button"
              onClick={() => void handleExport('excel')}
              disabled={!report || exportingFormat !== null}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#88F5E3]/30 bg-[#021048]/60 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#021048]/90 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#88F5E3]" />
              {exportingFormat === 'excel' ? 'Building Excel...' : 'Download Excel'}
            </button>

            <button
              type="button"
              onClick={() => void handleExport('csv')}
              disabled={!report || exportingFormat !== null}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#88F5E3]/30 bg-[#021048]/60 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#021048]/90 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-[#88F5E3]" />
              {exportingFormat === 'csv' ? 'Building CSV...' : 'Download CSV'}
            </button>
          </div>
        }
      />

      {/* Filters Panel */}
      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Custom Report Filters</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { label: 'Today', preset: 'today' },
                { label: 'This Week', preset: 'week' },
                { label: 'This Month', preset: 'month' },
                { label: 'This Year', preset: 'year' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.preset}
                type="button"
                onClick={() => {
                  const dates = getReportPresetDates(
                    btn.preset,
                    todayDate,
                    weekBounds,
                    monthBounds,
                    yearBounds
                  );
                  setStartDate(dates.startDate);
                  setEndDate(dates.endDate);
                  setTxnPage(1);
                }}
                className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted"
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="space-y-1 lg:col-span-2">
            <span className="text-xs font-medium text-muted-foreground">Report Type (15)</span>
            <select
              aria-label="Report Type"
              value={reportType}
              onChange={(e) => handleReportTypeChange(e.target.value as ReportTypeId)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              {REPORT_TYPE_DEFINITIONS.map((def) => (
                <option key={def.id} value={def.id}>
                  {def.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Start Date</span>
            <input
              aria-label="Start Date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setTxnPage(1);
              }}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">End Date</span>
            <input
              aria-label="End Date"
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setTxnPage(1);
              }}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Account</span>
            <select
              aria-label="Account Filter"
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                setTxnPage(1);
              }}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="all">All Accounts</option>
              {(sourceQuery.data?.accounts ?? []).map((acc) => (
                <option key={acc.account_id} value={acc.account_id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Transaction Type</span>
            <select
              aria-label="Transaction Type Filter"
              value={txnType}
              onChange={(e) => {
                setTxnType(e.target.value as 'all' | TransactionType);
                setTxnPage(1);
              }}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="all">All Types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
              <option value="repayment">Debt Repayment</option>
              <option value="transfer_out">Transfer Out</option>
              <option value="transfer_in">Transfer In</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 items-center">
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Payment Status</span>
            <select
              aria-label="Payment Status Filter"
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value as ReportPaymentStatusFilter);
                setTxnPage(1);
              }}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="posted">Posted Only (Reconciled)</option>
              <option value="all">Posted + Voided (Audit)</option>
              <option value="voided">Voided Only (Audit)</option>
            </select>
          </label>

          <div className="lg:col-span-5 flex flex-wrap gap-4 pt-3 sm:pt-4">
            {[
              { label: 'Include Notes', checked: includeNotes, set: setIncludeNotes },
              { label: 'Include Charts', checked: includeCharts, set: setIncludeCharts },
              { label: 'Include Legacy Carry (Isolated)', checked: includeLegacyCarry, set: setIncludeLegacyCarry },
              { label: 'Include 14-Day Forecast (Estimate)', checked: includeForecasts, set: setIncludeForecasts },
            ].map((toggle) => (
              <label key={toggle.label} className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={toggle.checked}
                  onChange={(e) => toggle.set(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                <span>{toggle.label}</span>
              </label>
            ))}
          </div>
        </div>

        {(sourceQuery.data?.categories.length ?? 0) > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Categories ({categoryIds.length === 0 ? 'All Selected' : `${categoryIds.length} selected`})
              </span>
              {categoryIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCategoryIds([])}
                  className="text-xs text-primary hover:underline"
                >
                  Clear category filter
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {sourceQuery.data?.categories.map((cat) => {
                const selected = categoryIds.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    className={`rounded-full border px-2.5 py-1 text-xs transition ${
                      selected
                        ? 'border-primary bg-primary/15 text-primary font-medium'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Error / Loading / Invalid Date Range */}
      {dateRangeInvalid && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Start Date cannot be later than End Date. Adjust the date range to preview.</span>
        </div>
      )}

      {sourceQuery.isError && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {getErrorMessage(sourceQuery.error, 'Failed to load database records for reporting.')}
          </span>
        </div>
      )}

      {sourceQuery.isLoading && (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading reconciled financial records from database...
        </div>
      )}

      {/* Report Preview */}
      {report && (
        <div className="space-y-6">
          {/* Reconciliation Verification Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-xs">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
              <div>
                <span className="font-semibold text-foreground">{report.meta.title}</span>
                <span className="text-muted-foreground"> — {report.meta.description}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1 text-emerald-500 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {report.reconciliationChecks.categoryBreakdownMatchesLedger &&
                report.reconciliationChecks.transactionTotalsMatchRows
                  ? 'Reconciled with DB Ledger'
                  : 'Reconciliation Mismatch'}
              </span>
              <span className="text-muted-foreground">
                {report.meta.postedTransactionCount} posted • {report.meta.voidedExcludedCount} voided excluded
              </span>
            </div>
          </div>

          {/* 4-Pillar + Period KPI Summary */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Actual Cash Balance (Bank/Cash)</p>
              <p className="mt-1 text-xl font-semibold">
                {formatInr(report.liquiditySnapshot.actualCashBalancePaise, { showPaise })}
              </p>
              <p className="mt-1 text-[11px] text-emerald-500">
                Safe-to-Spend: {formatInr(report.liquiditySnapshot.safeToSpendPaise, { showPaise })}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Period Posted Income</p>
              <p className="mt-1 text-xl font-semibold text-emerald-500">
                {formatInr(report.periodTotals.totalIncomePaise, { showPaise })}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Transfers In: {formatInr(report.periodTotals.totalTransferInPaise, { showPaise })}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Period Posted Outflows</p>
              <p className="mt-1 text-xl font-semibold text-amber-500">
                {formatInr(report.periodTotals.totalExpensePaise + report.periodTotals.totalRepaymentPaise, { showPaise })}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Expenses: {formatInr(report.periodTotals.totalExpensePaise, { showPaise })} • Repaid:{' '}
                {formatInr(report.periodTotals.totalRepaymentPaise, { showPaise })}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">
                {includeLegacyCarry ? 'Legacy Carry (Isolated Non-Cash)' : 'Net Period Cash Flow'}
              </p>
              <p className="mt-1 text-xl font-semibold">
                {includeLegacyCarry
                  ? formatInr(report.liquiditySnapshot.legacyOutstandingPaise, { showPaise })
                  : formatInr(report.periodTotals.netCashFlowPaise, { showPaise })}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {includeLegacyCarry
                  ? 'Never auto-deducted from bank balance'
                  : `Active Liabilities: ${formatInr(report.liquiditySnapshot.activeLiabilitiesOutstandingPaise, { showPaise })}`}
              </p>
            </div>
          </div>

          {/* Forecast Banner if enabled */}
          {report.forecast && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-amber-500">
                  14-Day Forecast Preview (Non-Guaranteed Estimate: {report.forecast.assumptions.startDate} to{' '}
                  {report.forecast.assumptions.endDate})
                </span>
                <span className="text-sm font-semibold">
                  Projected Ending Balance: {formatInr(report.forecast.projectedEndingBalancePaise, { showPaise })}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Expected Inflows: {formatInr(report.forecast.expectedInflowsPaise, { showPaise })} • Expected Outflows:{' '}
                {formatInr(report.forecast.expectedOutflowsPaise, { showPaise })} • Runway:{' '}
                {report.forecast.estimatedRunwayDays !== null
                  ? `${report.forecast.estimatedRunwayDays} days`
                  : 'N/A (no 30d expense average)'}
              </p>
            </div>
          )}

          {/* Optional Charts */}
          {includeCharts && (report.dailyCashFlow.length > 0 || report.categoryBreakdown.length > 0) && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <h3 className="text-sm font-semibold">Daily Posted Cash Flow</h3>
                {report.dailyCashFlow.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-8 text-center">No cash flow data in range.</p>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={report.dailyCashFlow.map((d) => ({
                          date: d.date.slice(5),
                          Income: paiseToInrNumber(d.incomePaise),
                          Expense: paiseToInrNumber(d.expensePaise),
                          Repayment: paiseToInrNumber(d.repaymentPaise),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Expense" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Repayment" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <h3 className="text-sm font-semibold">Category Distribution</h3>
                {report.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-8 text-center">No categorized activity in range.</p>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        layout="vertical"
                        data={report.categoryBreakdown.slice(0, 8).map((c) => ({
                          name: c.categoryName,
                          Amount: paiseToInrNumber(c.totalPaise),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                        <XAxis type="number" tick={{ fontSize: 11 }} />
                        <YAxis dataKey="name" type="category" width={120} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="Amount" fill="#3b82f6" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Section Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-border pb-2">
            {(
              [
                { id: 'overview', label: `Overview & Ledger (${report.transactions.length})` },
                { id: 'categories', label: `Categories (${report.categoryBreakdown.length})` },
                { id: 'salary', label: `Salary & Payouts (${report.salaryRows.length})` },
                { id: 'debt', label: `Legacy & Liabilities (${report.legacyCarries.length + report.liabilities.length})` },
                { id: 'planning', label: `Budgets & Savings (${report.budgetPerformance.length + report.savingsGoals.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  activeTab === tab.id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab Content */}
          {(activeTab === 'overview' || activeTab === 'transactions') && (
            <section className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div className="flex items-center gap-2">
                  <Table2 className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-semibold">Filtered Transactions Preview</h3>
                </div>
                <span className="text-xs text-muted-foreground">
                  Showing {pagedTransactions.length} of {report.transactions.length} rows
                </span>
              </div>

              {report.transactions.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<Table2 className="h-5 w-5" />}
                    title="No matching transactions"
                    description="Adjust the date range, account, or category filters to view transactions."
                  />
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Date</th>
                          <th className="px-4 py-2.5 font-medium">Status</th>
                          <th className="px-4 py-2.5 font-medium">Type</th>
                          <th className="px-4 py-2.5 font-medium">Account</th>
                          <th className="px-4 py-2.5 font-medium">Category</th>
                          <th className="px-4 py-2.5 font-medium">Description</th>
                          {includeNotes && <th className="px-4 py-2.5 font-medium">Notes</th>}
                          <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {pagedTransactions.map((t) => (
                          <tr key={t.id} className="hover:bg-muted/30">
                            <td className="px-4 py-2.5 whitespace-nowrap">{t.txn_date}</td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  t.status === 'posted'
                                    ? 'bg-emerald-500/15 text-emerald-500'
                                    : 'bg-destructive/15 text-destructive'
                                }`}
                              >
                                {t.status}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 capitalize">{t.txn_type.replace('_', ' ')}</td>
                            <td className="px-4 py-2.5">{accountMap.get(t.account_id) ?? 'Account'}</td>
                            <td className="px-4 py-2.5">
                              {t.category_id ? categoryMap.get(t.category_id) ?? 'Uncategorized' : 'Uncategorized'}
                            </td>
                            <td className="px-4 py-2.5 font-medium">{t.description}</td>
                            {includeNotes && (
                              <td className="px-4 py-2.5 text-muted-foreground">{t.notes ?? '—'}</td>
                            )}
                            <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">
                              {formatInr(t.amount_paise, { showPaise })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {totalTxnPages > 1 && (
                    <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setTxnPage((p) => Math.max(1, p - 1))}
                        disabled={txnPage <= 1}
                        className="rounded border border-border px-2.5 py-1 disabled:opacity-50"
                      >
                        Previous
                      </button>
                      <span>
                        Page {txnPage} of {totalTxnPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTxnPage((p) => Math.min(totalTxnPages, p + 1))}
                        disabled={txnPage >= totalTxnPages}
                        className="rounded border border-border px-2.5 py-1 disabled:opacity-50"
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {activeTab === 'categories' && (
            <section className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold">Reconciled Category Breakdown</h3>
              </div>
              {report.categoryBreakdown.length === 0 ? (
                <div className="p-6 text-xs text-muted-foreground text-center">No categorized transactions.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5">Category</th>
                        <th className="px-4 py-2.5">Kind</th>
                        <th className="px-4 py-2.5 text-right">Transactions</th>
                        <th className="px-4 py-2.5 text-right">Total Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {report.categoryBreakdown.map((c) => (
                        <tr key={`${c.kind}-${c.categoryId ?? 'none'}`}>
                          <td className="px-4 py-2.5 font-medium">{c.categoryName}</td>
                          <td className="px-4 py-2.5 capitalize">{c.kind}</td>
                          <td className="px-4 py-2.5 text-right">{c.transactionCount}</td>
                          <td className="px-4 py-2.5 text-right font-semibold">
                            {formatInr(c.totalPaise, { showPaise })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === 'salary' && (
            <section className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold">Weekly Salary & Payout Reconciliation</h3>
                <span className="text-xs text-muted-foreground">
                  Expected: {formatInr(report.salaryTotals.expectedNetPaise, { showPaise })} • Actual:{' '}
                  {formatInr(report.salaryTotals.actualNetReceivedPaise, { showPaise })}
                </span>
              </div>
              {report.salaryRows.length === 0 ? (
                <div className="p-6 text-xs text-muted-foreground text-center">
                  No salary periods overlapping this date range.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5">Platform & Period</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Gross + Inc</th>
                        <th className="px-4 py-2.5 text-right">Est. TDS</th>
                        <th className="px-4 py-2.5 text-right">Expected Net (Est.)</th>
                        <th className="px-4 py-2.5 text-right">Actual Net</th>
                        <th className="px-4 py-2.5 text-right">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {report.salaryRows.map((row) => (
                        <tr key={row.period.id}>
                          <td className="px-4 py-2.5 font-medium">
                            {row.period.platform_name} ({row.period.period_start} → {row.period.period_end})
                          </td>
                          <td className="px-4 py-2.5 capitalize">{row.reconciliation.recommendedStatus.replace('_', ' ')}</td>
                          <td className="px-4 py-2.5 text-right">
                            {formatInr(
                              row.reconciliation.expected.grossEarningsPaise +
                                row.reconciliation.expected.incentivesPaise,
                              { showPaise }
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {formatInr(row.reconciliation.expected.estimatedTdsPaise, { showPaise })}
                          </td>
                          <td className="px-4 py-2.5 text-right text-amber-500 font-medium">
                            {formatInr(row.reconciliation.expected.expectedNetPayoutPaise, { showPaise })}
                          </td>
                          <td className="px-4 py-2.5 text-right text-emerald-500 font-semibold">
                            {formatInr(row.reconciliation.actualNetReceivedPaise, { showPaise })}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {formatInr(row.reconciliation.varianceNetPaise, { showPaise, signDisplay: 'always' })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === 'debt' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="border-b border-border px-4 py-3">
                  <h3 className="text-sm font-semibold">Legacy Carry Obligations (Isolated)</h3>
                </div>
                {report.legacyCarries.length === 0 ? (
                  <div className="p-6 text-xs text-muted-foreground text-center">
                    No legacy carry records included.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2">Title</th>
                          <th className="px-4 py-2">Status</th>
                          <th className="px-4 py-2 text-right">Initial</th>
                          <th className="px-4 py-2 text-right">Outstanding</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {report.legacyCarries.map((item) => (
                          <tr key={item.id}>
                            <td className="px-4 py-2 font-medium">{item.title}</td>
                            <td className="px-4 py-2 capitalize">{item.status}</td>
                            <td className="px-4 py-2 text-right">{formatInr(item.initial_amount_paise, { showPaise })}</td>
                            <td className="px-4 py-2 text-right font-semibold">
                              {formatInr(item.outstanding_paise, { showPaise })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="border-b border-border px-4 py-3">
                  <h3 className="text-sm font-semibold">Active Liabilities & EMIs</h3>
                </div>
                {report.liabilities.length === 0 ? (
                  <div className="p-6 text-xs text-muted-foreground text-center">No liabilities recorded.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2">Title</th>
                          <th className="px-4 py-2">Status</th>
                          <th className="px-4 py-2 text-right">EMI</th>
                          <th className="px-4 py-2 text-right">Outstanding</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {report.liabilities.map((item) => (
                          <tr key={item.id}>
                            <td className="px-4 py-2 font-medium">{item.title}</td>
                            <td className="px-4 py-2 capitalize">{item.status}</td>
                            <td className="px-4 py-2 text-right">
                              {item.emi_amount_paise ? formatInr(item.emi_amount_paise, { showPaise }) : '—'}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold">
                              {formatInr(item.outstanding_paise, { showPaise })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === 'planning' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="border-b border-border px-4 py-3">
                  <h3 className="text-sm font-semibold">Budget Performance</h3>
                </div>
                {report.budgetPerformance.length === 0 ? (
                  <div className="p-6 text-xs text-muted-foreground text-center">No overlapping budgets.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2">Budget</th>
                          <th className="px-4 py-2 text-right">Limit</th>
                          <th className="px-4 py-2 text-right">Spent</th>
                          <th className="px-4 py-2 text-right">Usage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {report.budgetPerformance.map((b) => (
                          <tr key={b.budget.id}>
                            <td className="px-4 py-2 font-medium">{b.budget.name}</td>
                            <td className="px-4 py-2 text-right">
                              {formatInr(b.budget.total_limit_paise, { showPaise })}
                            </td>
                            <td className="px-4 py-2 text-right">
                              {formatInr(b.actualSpentPaise, { showPaise })}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold">{b.usagePct}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="border-b border-border px-4 py-3">
                  <h3 className="text-sm font-semibold">Savings Goals</h3>
                </div>
                {report.savingsGoals.length === 0 ? (
                  <div className="p-6 text-xs text-muted-foreground text-center">No savings goals created.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2">Goal</th>
                          <th className="px-4 py-2 text-right">Target</th>
                          <th className="px-4 py-2 text-right">Saved</th>
                          <th className="px-4 py-2 text-right">Reserved</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {report.savingsGoals.map((g) => (
                          <tr key={g.id}>
                            <td className="px-4 py-2 font-medium">{g.name}</td>
                            <td className="px-4 py-2 text-right">{formatInr(g.target_amount_paise, { showPaise })}</td>
                            <td className="px-4 py-2 text-right font-semibold">
                              {formatInr(g.current_amount_paise, { showPaise })}
                            </td>
                            <td className="px-4 py-2 text-right">
                              {g.reserve_from_safe_to_spend ? 'Yes' : 'No'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

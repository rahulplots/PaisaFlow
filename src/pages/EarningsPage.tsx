import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Briefcase, Info, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import { getErrorMessage } from '@/lib/errors';
import {
  addDaysToIsoDate,
  addPaise,
  computePeriodExpectedPayout,
  formatInr,
  getLocalDateString,
  getWeekBounds,
  parseInrToPaise,
  subtractPaise,
} from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import {
  createSalaryPeriod,
  deleteDailyEarning,
  upsertDailyEarning,
} from '@/services/supabase/modulesService';
import type { DailyEarningRow } from '@/types/database';

export function EarningsPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;

  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('');
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [earningDate, setEarningDate] = useState(todayDate);
  const [orderCount, setOrderCount] = useState('0');
  const [orderEarningsInr, setOrderEarningsInr] = useState('');
  const [incentivesInr, setIncentivesInr] = useState('0');
  const [otherInr, setOtherInr] = useState('0');
  const [deductionsInr, setDeductionsInr] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DailyEarningRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!selectedPeriodId && data.salaryPeriods.length > 0) {
      setSelectedPeriodId(data.salaryPeriods[0].id);
    }
  }, [data.salaryPeriods, selectedPeriodId]);

  const selectedPeriod = useMemo(
    () => data.salaryPeriods.find((p) => p.id === selectedPeriodId) ?? null,
    [data.salaryPeriods, selectedPeriodId]
  );

  const periodEntries = useMemo(
    () =>
      data.dailyEarnings
        .filter((e) => !selectedPeriodId || e.salary_period_id === selectedPeriodId)
        .sort((a, b) => b.earning_date.localeCompare(a.earning_date)),
    [data.dailyEarnings, selectedPeriodId]
  );

  const expectedBreakdown = useMemo(() => {
    if (!selectedPeriod) return null;
    return computePeriodExpectedPayout(selectedPeriod, data.dailyEarnings);
  }, [selectedPeriod, data.dailyEarnings]);

  const handleQuickCreateCurrentWeekPeriod = async () => {
    if (!user) return;
    const bounds = getWeekBounds(todayDate, preferences.weekStartDay);
    const expectedPayoutDate = addDaysToIsoDate(bounds.end, 2);
    try {
      const created = await createSalaryPeriod(user.id, {
        platformName: 'BigBasket',
        periodStart: bounds.start,
        periodEnd: bounds.end,
        expectedPayoutDate,
        tdsRateBps: preferences.defaultTdsBps,
        tdsBasis: preferences.defaultTdsBasis,
        fixedDeductionPaise: 0,
      });
      await invalidateFinance();
      setSelectedPeriodId(created.id);
      pushToast({
        variant: 'success',
        title: 'Current week period created',
        description: `${bounds.start} to ${bounds.end}`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Could not create period',
        description: getErrorMessage(err, 'Check if this period already exists.'),
      });
    }
  };

  const openEditOrNew = (existing?: DailyEarningRow) => {
    if (existing) {
      setEarningDate(existing.earning_date);
      setOrderCount(String(existing.order_count));
      setOrderEarningsInr(String(existing.order_earnings_paise / 100));
      setIncentivesInr(String(existing.incentives_paise / 100));
      setOtherInr(String(existing.other_earnings_paise / 100));
      setDeductionsInr(String(existing.deductions_paise / 100));
      setNotes(existing.notes ?? '');
    } else {
      setEarningDate(todayDate);
      setOrderCount('0');
      setOrderEarningsInr('');
      setIncentivesInr('0');
      setOtherInr('0');
      setDeductionsInr('0');
      setNotes('');
    }
    setEntryModalOpen(true);
  };

  const handleSaveEntry = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !selectedPeriodId) return;

    let orderEarningsPaise: number;
    let incentivesPaise: number;
    let otherEarningsPaise: number;
    let deductionsPaise: number;

    try {
      orderEarningsPaise = parseInrToPaise(orderEarningsInr || '0', { allowNegative: false, allowZero: true });
      incentivesPaise = parseInrToPaise(incentivesInr || '0', { allowNegative: false, allowZero: true });
      otherEarningsPaise = parseInrToPaise(otherInr || '0', { allowNegative: false, allowZero: true });
      deductionsPaise = parseInrToPaise(deductionsInr || '0', { allowNegative: false, allowZero: true });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid INR amount',
        description: err instanceof Error ? err.message : 'Check your numeric inputs.',
      });
      return;
    }

    setSaving(true);
    try {
      await upsertDailyEarning(user.id, {
        salaryPeriodId: selectedPeriodId,
        earningDate,
        orderCount: Math.max(0, Math.round(Number(orderCount) || 0)),
        orderEarningsPaise,
        incentivesPaise,
        otherEarningsPaise,
        deductionsPaise,
        notes: notes.trim() || null,
      });
      await invalidateFinance();
      setEntryModalOpen(false);
      pushToast({ variant: 'success', title: 'Daily earnings saved', description: `${earningDate} logged.` });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to save earnings',
        description: getErrorMessage(err, 'Unexpected error.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!user || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDailyEarning(user.id, deleteTarget.id);
      await invalidateFinance();
      setDeleteTarget(null);
      pushToast({ variant: 'info', title: 'Daily earning entry deleted' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unable to delete entry.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Briefcase}
        title="Daily Gig Earnings"
        subtitle="Track daily BigBasket orders, incentives, and deductions by weekly payout cycle."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data.salaryPeriods.length > 0 && (
              <select
                aria-label="Select salary period"
                value={selectedPeriodId}
                onChange={(e) => setSelectedPeriodId(e.target.value)}
                className="rounded-full border border-[#88F5E3]/30 bg-[#021048]/80 px-3 py-1.5 text-xs text-white"
              >
                {data.salaryPeriods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.platform_name}: {p.period_start} to {p.period_end} ({p.status})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => void handleQuickCreateCurrentWeekPeriod()}
              className="rounded-full border border-[#88F5E3]/30 bg-[#021048]/60 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#021048]/90"
            >
              + Current Week Period
            </button>
            <button
              type="button"
              disabled={!selectedPeriodId}
              onClick={() => openEditOrNew()}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Daily Earnings
            </button>
          </div>
        }
      />

      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <Info className="h-4 w-4 shrink-0 text-primary" />
        <span>
          Daily earnings are <strong>estimated accruals only</strong> and do not increase your Actual Bank Balance until reconciled as an actual payout in <strong>Payouts</strong>.
        </span>
      </div>

      {expectedBreakdown && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Orders</p>
            <p className="mt-1 text-xl font-bold tabular-nums">{expectedBreakdown.totalOrders}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Gross Earnings</p>
            <p className="mt-1 text-xl font-bold tabular-nums">
              {formatInr(expectedBreakdown.grossEarningsPaise, { showPaise })}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Incentives</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-cyan-400">
              +{formatInr(expectedBreakdown.incentivesPaise, { showPaise })}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">
              Est. TDS + Deductions ({(selectedPeriod!.tds_rate_bps / 100).toFixed(1)}%)
            </p>
            <p className="mt-1 text-xl font-bold tabular-nums text-amber-400">
              -{formatInr(addPaise(expectedBreakdown.estimatedTdsPaise, expectedBreakdown.totalOtherDeductionsPaise), { showPaise })}
            </p>
          </div>
          <div className="rounded-xl border border-primary/40 bg-primary/10 p-4">
            <p className="text-xs text-primary font-medium">Estimated Net Payout</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-emerald-400">
              {formatInr(expectedBreakdown.expectedNetPayoutPaise, { showPaise })}
            </p>
          </div>
        </div>
      )}

      {!selectedPeriod ? (
        <EmptyState
          icon={<Briefcase className="h-5 w-5" />}
          title="No weekly salary period selected"
          description="Create your current week salary period to start logging daily BigBasket order earnings and incentives."
          action={
            <button
              type="button"
              onClick={() => void handleQuickCreateCurrentWeekPeriod()}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
            >
              Create Current Week Period
            </button>
          }
        />
      ) : periodEntries.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-5 w-5" />}
          title="No daily entries logged for this period"
          description="Click Log Daily Earnings to record today's orders, incentives, and deductions."
          action={
            <button
              type="button"
              onClick={() => openEditOrNew()}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
            >
              + Log Daily Earnings
            </button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium text-right">Orders</th>
                <th className="px-4 py-3 font-medium text-right">Order Pay</th>
                <th className="px-4 py-3 font-medium text-right">Incentives</th>
                <th className="px-4 py-3 font-medium text-right">Other</th>
                <th className="px-4 py-3 font-medium text-right">Deductions</th>
                <th className="px-4 py-3 font-medium text-right">Day Net</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {periodEntries.map((row) => {
                const gross = addPaise(row.order_earnings_paise, row.incentives_paise, row.other_earnings_paise);
                const dayNet = subtractPaise(gross, row.deductions_paise);
                return (
                  <tr key={row.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-medium tabular-nums">
                      <div>{row.earning_date}</div>
                      {row.notes && <div className="text-[11px] text-muted-foreground">{row.notes}</div>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.order_count}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatInr(row.order_earnings_paise, { showPaise })}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-cyan-400">
                      +{formatInr(row.incentives_paise, { showPaise })}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatInr(row.other_earnings_paise, { showPaise })}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-amber-400">
                      -{formatInr(row.deductions_paise, { showPaise })}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-400">
                      {formatInr(dayNet, { showPaise })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditOrNew(row)}
                          className="text-primary hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          title="Delete entry"
                          onClick={() => setDeleteTarget(row)}
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Log Daily Earnings Modal */}
      <Modal
        open={entryModalOpen}
        onClose={() => setEntryModalOpen(false)}
        title="Log Daily Gig Earnings"
        description="Entries for the same date within a salary period update cleanly."
      >
        <form onSubmit={handleSaveEntry} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Date *</label>
              <input
                type="date"
                required
                value={earningDate}
                onChange={(e) => setEarningDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Orders Completed</label>
              <input
                type="number"
                min="0"
                value={orderCount}
                onChange={(e) => setOrderCount(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Order Earnings (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={orderEarningsInr}
                onChange={(e) => setOrderEarningsInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Incentives (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={incentivesInr}
                onChange={(e) => setIncentivesInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Other Earnings / Tips (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={otherInr}
                onChange={(e) => setOtherInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Daily Deductions / Penalties (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={deductionsInr}
                onChange={(e) => setDeductionsInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Notes (Optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Rain surge bonus"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEntryModalOpen(false)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
            >
              {saving ? 'Saving...' : 'Save Daily Entry'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteEntry}
        destructive
        loading={deleting}
        title="Delete Daily Earning Entry"
        description={`Remove the daily earnings entry for ${deleteTarget?.earning_date}? This updates expected payout estimates only.`}
        confirmLabel="Delete Entry"
      />
    </div>
  );
}

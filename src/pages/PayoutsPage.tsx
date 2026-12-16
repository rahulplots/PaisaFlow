import { useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Plus, Wallet } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import {
  addDaysToIsoDate,
  computePayoutReconciliation,
  formatInr,
  getLocalDateString,
  getWeekBounds,
  parseInrToPaise,
} from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import { recordPayoutAndReconcile } from '@/services/supabase/financeService';
import { createSalaryPeriod } from '@/services/supabase/modulesService';
import type { SalaryPeriodRow, TdsBasis } from '@/types/database';

const STATUS_BADGE: Record<SalaryPeriodRow['status'], string> = {
  draft: 'bg-muted text-muted-foreground',
  expected: 'bg-amber-500/15 text-amber-300',
  partially_received: 'bg-cyan-500/15 text-cyan-300',
  received: 'bg-emerald-500/15 text-emerald-300',
  reconciled: 'bg-primary/20 text-primary',
};

export function PayoutsPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;
  const activeAccounts = useMemo(() => data.accounts.filter((a) => !a.is_archived), [data.accounts]);

  const [periodModalOpen, setPeriodModalOpen] = useState(false);
  const defaultWeek = getWeekBounds(todayDate, preferences.weekStartDay);
  const [platformName, setPlatformName] = useState('BigBasket');
  const [periodStart, setPeriodStart] = useState(defaultWeek.start);
  const [periodEnd, setPeriodEnd] = useState(defaultWeek.end);
  const [expectedPayoutDate, setExpectedPayoutDate] = useState(addDaysToIsoDate(defaultWeek.end, 2));
  const [tdsPct, setTdsPct] = useState(String(preferences.defaultTdsBps / 100));
  const [tdsBasis, setTdsBasis] = useState<TdsBasis>(preferences.defaultTdsBasis);
  const [fixedDedInr, setFixedDedInr] = useState('0');
  const [creatingPeriod, setCreatingPeriod] = useState(false);

  const [reconcilePeriod, setReconcilePeriod] = useState<SalaryPeriodRow | null>(null);
  const [accountId, setAccountId] = useState('');
  const [receivedDate, setReceivedDate] = useState(todayDate);
  const [grossRecInr, setGrossRecInr] = useState('');
  const [tdsRecInr, setTdsRecInr] = useState('0');
  const [otherDedRecInr, setOtherDedRecInr] = useState('0');
  const [netRecInr, setNetRecInr] = useState('');
  const [markReconciled, setMarkReconciled] = useState(true);
  const [refNumber, setRefNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [reconciling, setReconciling] = useState(false);

  const openReconcileModal = (period: SalaryPeriodRow) => {
    const recon = computePayoutReconciliation(period, data.dailyEarnings, data.payoutRecords);
    const defaultAcc = activeAccounts.find((a) => a.is_default)?.account_id ?? activeAccounts[0]?.account_id ?? '';
    setReconcilePeriod(period);
    setAccountId(defaultAcc);
    setReceivedDate(todayDate);
    setGrossRecInr(String((recon.expected.grossEarningsPaise + recon.expected.incentivesPaise) / 100));
    setTdsRecInr(String(recon.expected.estimatedTdsPaise / 100));
    setOtherDedRecInr(String(recon.expected.totalOtherDeductionsPaise / 100));
    setNetRecInr(String(Math.max(0, recon.expected.expectedNetPayoutPaise - recon.actualNetReceivedPaise) / 100));
    setMarkReconciled(true);
    setRefNumber('');
    setNotes('');
  };

  const handleCreatePeriod = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const tdsBps = Math.round(Number(tdsPct) * 100);
    let fixedDeductionPaise: number;
    try {
      fixedDeductionPaise = parseInrToPaise(fixedDedInr || '0', { allowNegative: false, allowZero: true });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid deduction amount',
        description: err instanceof Error ? err.message : 'Enter a valid amount.',
      });
      return;
    }

    setCreatingPeriod(true);
    try {
      await createSalaryPeriod(user.id, {
        platformName,
        periodStart,
        periodEnd,
        expectedPayoutDate,
        tdsRateBps: tdsBps,
        tdsBasis,
        fixedDeductionPaise,
      });
      await invalidateFinance();
      setPeriodModalOpen(false);
      pushToast({ variant: 'success', title: 'Salary period created' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to create period',
        description: err instanceof Error ? err.message : 'Check dates for duplicates.',
      });
    } finally {
      setCreatingPeriod(false);
    }
  };

  const handleReconcileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reconcilePeriod) return;

    let grossPaise: number;
    let tdsPaise: number;
    let otherDedPaise: number;
    let netPaise: number;
    try {
      grossPaise = parseInrToPaise(grossRecInr || '0', { allowNegative: false, allowZero: true });
      tdsPaise = parseInrToPaise(tdsRecInr || '0', { allowNegative: false, allowZero: true });
      otherDedPaise = parseInrToPaise(otherDedRecInr || '0', { allowNegative: false, allowZero: true });
      netPaise = parseInrToPaise(netRecInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid payout figures',
        description: err instanceof Error ? err.message : 'Check numeric inputs.',
      });
      return;
    }

    setReconciling(true);
    try {
      await recordPayoutAndReconcile({
        salaryPeriodId: reconcilePeriod.id,
        accountId,
        receivedDate,
        grossReceivedPaise: grossPaise,
        tdsWithheldPaise: tdsPaise,
        otherDeductionsPaise: otherDedPaise,
        netReceivedPaise: netPaise,
        markReconciled,
        referenceNumber: refNumber.trim() || null,
        notes: notes.trim() || null,
      });
      await invalidateFinance();
      setReconcilePeriod(null);
      pushToast({
        variant: 'success',
        title: 'Payout posted & reconciled',
        description: `${formatInr(netPaise, { showPaise })} credited to your account ledger once.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Payout reconciliation failed',
        description: err instanceof Error ? err.message : 'Unable to post payout.',
      });
    } finally {
      setReconciling(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Salary & Payout Manager</h1>
          <p className="text-xs text-muted-foreground">
            Compare expected weekly gig payouts against actual bank receipts without double-counting.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setPeriodModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          New Salary Period
        </button>
      </div>

      {data.salaryPeriods.length === 0 ? (
        <EmptyState
          icon={<Wallet className="h-5 w-5" />}
          title="No salary periods yet"
          description="Create a weekly salary period to track expected net payouts, TDS, and reconcile bank deposits."
          action={
            <button
              type="button"
              onClick={() => setPeriodModalOpen(true)}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
            >
              + New Salary Period
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {data.salaryPeriods.map((period) => {
            const recon = computePayoutReconciliation(period, data.dailyEarnings, data.payoutRecords);
            const periodPayouts = data.payoutRecords.filter(
              (pr) => pr.salary_period_id === period.id && pr.status === 'posted'
            );

            return (
              <div key={period.id} className="rounded-xl border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">
                        {period.platform_name} • {period.period_start} to {period.period_end}
                      </h2>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${STATUS_BADGE[period.status]}`}>
                        {period.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Expected Payout Date: {period.expected_payout_date} • TDS Rule: {(period.tds_rate_bps / 100).toFixed(1)}% ({period.tds_basis.replace(/_/g, ' ')})
                    </p>
                  </div>

                  {activeAccounts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openReconcileModal(period)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Record Actual Payout
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs tabular-nums">
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <span className="text-muted-foreground">Gross + Incentives (Est.)</span>
                    <p className="mt-1 font-semibold">
                      {formatInr(recon.expected.grossEarningsPaise + recon.expected.incentivesPaise, { showPaise })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <span className="text-muted-foreground">Est. TDS + Deductions</span>
                    <p className="mt-1 font-semibold text-amber-400">
                      -{formatInr(recon.expected.estimatedTdsPaise + recon.expected.totalOtherDeductionsPaise, { showPaise })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <span className="text-muted-foreground">Expected Net (Not Cash)</span>
                    <p className="mt-1 font-semibold">
                      {formatInr(recon.expected.expectedNetPayoutPaise, { showPaise })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                    <span className="text-emerald-300">Actual Received (Cash)</span>
                    <p className="mt-1 font-semibold text-emerald-400">
                      {formatInr(recon.actualNetReceivedPaise, { showPaise })}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <span className="text-muted-foreground">Variance (Actual - Est.)</span>
                    <p
                      className={`mt-1 font-semibold ${
                        recon.varianceNetPaise >= 0 ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {formatInr(recon.varianceNetPaise, { showPaise, signDisplay: 'always' })}
                    </p>
                  </div>
                </div>

                {periodPayouts.length > 0 && (
                  <div className="border-t border-border pt-3 space-y-1.5 text-xs">
                    <p className="font-medium text-muted-foreground">Reconciled Bank Deposits:</p>
                    {periodPayouts.map((pr) => (
                      <div key={pr.id} className="flex justify-between text-muted-foreground tabular-nums">
                        <span>
                          {pr.received_date} {pr.reference_number ? `• Ref ${pr.reference_number}` : ''}
                        </span>
                        <span className="font-semibold text-emerald-400">
                          +{formatInr(pr.net_received_paise, { showPaise })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Salary Period Modal */}
      <Modal
        open={periodModalOpen}
        onClose={() => setPeriodModalOpen(false)}
        title="Create Salary Period"
        description="Configure weekly dates and TDS calculation rules."
      >
        <form onSubmit={handleCreatePeriod} className="space-y-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Platform Name</label>
            <input
              type="text"
              required
              value={platformName}
              onChange={(e) => setPlatformName(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Period Start</label>
              <input
                type="date"
                required
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Period End</label>
              <input
                type="date"
                required
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Expected Payout</label>
              <input
                type="date"
                required
                value={expectedPayoutDate}
                onChange={(e) => setExpectedPayoutDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">TDS Rate (%)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="50"
                value={tdsPct}
                onChange={(e) => setTdsPct(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-medium text-muted-foreground">TDS Basis</label>
              <select
                value={tdsBasis}
                onChange={(e) => setTdsBasis(e.target.value as TdsBasis)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="gross_plus_incentives">Gross + Incentives</option>
                <option value="gross_only">Gross Only</option>
                <option value="net_after_deductions">Net After Deductions</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Fixed Weekly Deduction (₹)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={fixedDedInr}
              onChange={(e) => setFixedDedInr(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPeriodModalOpen(false)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingPeriod}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
            >
              {creatingPeriod ? 'Creating...' : 'Create Period'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Payout & Reconcile Modal */}
      <Modal
        open={Boolean(reconcilePeriod)}
        onClose={() => setReconcilePeriod(null)}
        title="Record Actual Payout & Reconcile"
        description="Posts ONE bank income transaction and links it to this salary period atomically."
      >
        <form onSubmit={handleReconcileSubmit} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Credited Account *</label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {activeAccounts.map((a) => (
                  <option key={a.account_id} value={a.account_id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Received Date *</label>
              <input
                type="date"
                required
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Net Received in Bank (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={netRecInr}
                onChange={(e) => setNetRecInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-semibold tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Gross Statement Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={grossRecInr}
                onChange={(e) => setGrossRecInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Actual TDS Withheld (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={tdsRecInr}
                onChange={(e) => setTdsRecInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Other Deductions (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={otherDedRecInr}
                onChange={(e) => setOtherDedRecInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">UTR / Reference #</label>
              <input
                type="text"
                value={refNumber}
                onChange={(e) => setRefNumber(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={markReconciled}
              onChange={(e) => setMarkReconciled(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Mark salary period as Reconciled
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReconcilePeriod(null)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reconciling}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
            >
              {reconciling ? 'Posting...' : 'Post Payout & Reconcile'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

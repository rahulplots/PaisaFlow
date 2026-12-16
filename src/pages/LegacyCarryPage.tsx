import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarPlus,
  CheckCircle2,
  History,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import {
  addPaise,
  computeLegacyCarrySummary,
  formatInr,
  getLocalDateString,
  parseInrToPaise,
} from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import { adjustLegacyCarry, recordDebtRepayment } from '@/services/supabase/financeService';
import {
  createCommitment,
  createLegacyCarry,
  fetchLegacyAdjustments,
  fetchLiabilityPayments,
} from '@/services/supabase/modulesService';
import type { LegacyAdjustmentType, LegacyCarryRow, LegacyCategory } from '@/types/database';

export function LegacyCarryPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;
  const activeAccounts = useMemo(() => data.accounts.filter((a) => !a.is_archived), [data.accounts]);

  const adjustmentsQuery = useQuery({
    queryKey: ['finance', 'legacy_adjustments'],
    queryFn: fetchLegacyAdjustments,
    enabled: Boolean(user),
  });

  const paymentsQuery = useQuery({
    queryKey: ['finance', 'liability_payments'],
    queryFn: fetchLiabilityPayments,
    enabled: Boolean(user),
  });

  const legacySummary = useMemo(
    () => computeLegacyCarrySummary(data.legacyCarries),
    [data.legacyCarries]
  );

  const actualCashPaise = useMemo(
    () => activeAccounts.reduce((acc, a) => addPaise(acc, a.current_balance_paise), 0),
    [activeAccounts]
  );

  // Add Legacy Modal
  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [creditor, setCreditor] = useState('');
  const [category, setCategory] = useState<LegacyCategory>('historical_debt');
  const [amountInr, setAmountInr] = useState('');
  const [incurredDate, setIncurredDate] = useState(todayDate);
  const [isProvisional, setIsProvisional] = useState(true);
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);

  // Repay Modal
  const [repayTarget, setRepayTarget] = useState<LegacyCarryRow | null>(null);
  const [repayAccountId, setRepayAccountId] = useState('');
  const [repayInr, setRepayInr] = useState('');
  const [repayDate, setRepayDate] = useState(todayDate);
  const [repayCommitmentId, setRepayCommitmentId] = useState('');
  const [repayNotes, setRepayNotes] = useState('');
  const [repaying, setRepaying] = useState(false);

  // Adjust / Write-off Modal
  const [adjTarget, setAdjTarget] = useState<LegacyCarryRow | null>(null);
  const [adjType, setAdjType] = useState<LegacyAdjustmentType>('write_off');
  const [adjInr, setAdjInr] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjConfirmOpen, setAdjConfirmOpen] = useState(false);
  const [adjusting, setAdjusting] = useState(false);

  // Plan Commitment Modal
  const [planTarget, setPlanTarget] = useState<LegacyCarryRow | null>(null);
  const [planInr, setPlanInr] = useState('');
  const [planDue, setPlanDue] = useState(todayDate);
  const [planning, setPlanning] = useState(false);

  const handleCreateLegacy = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    let paise: number;
    try {
      paise = parseInrToPaise(amountInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid amount',
        description: err instanceof Error ? err.message : 'Enter a positive INR amount.',
      });
      return;
    }

    setCreating(true);
    try {
      await createLegacyCarry({
        userId: user.id,
        title,
        creditorName: creditor,
        category,
        initialAmountPaise: paise,
        isProvisional,
        incurredBeforeDate: incurredDate,
        notes,
      });
      await invalidateFinance();
      setAddOpen(false);
      setTitle('');
      setCreditor('');
      setAmountInr('');
      setNotes('');
      pushToast({
        variant: 'success',
        title: 'Legacy obligation added',
        description: 'Actual Bank Balance remains untouched.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Could not add legacy carry',
        description: err instanceof Error ? err.message : 'Unexpected error.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleRepay = async (e: FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;

    let paise: number;
    try {
      paise = parseInrToPaise(repayInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid repayment amount',
        description: err instanceof Error ? err.message : 'Enter a valid amount.',
      });
      return;
    }

    setRepaying(true);
    try {
      await recordDebtRepayment({
        targetType: 'legacy_carry',
        targetId: repayTarget.id,
        accountId: repayAccountId,
        amountPaise: paise,
        paymentDate: repayDate,
        commitmentId: repayCommitmentId || null,
        notes: repayNotes.trim() || null,
      });
      await invalidateFinance();
      await paymentsQuery.refetch();
      setRepayTarget(null);
      pushToast({
        variant: 'success',
        title: 'Legacy repayment posted',
        description: `Bank balance and Legacy Outstanding both reduced by ${formatInr(paise, { showPaise })}.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Repayment failed',
        description: err instanceof Error ? err.message : 'Check remaining outstanding.',
      });
    } finally {
      setRepaying(false);
    }
  };

  const handleConfirmAdjustment = async () => {
    if (!adjTarget) return;
    let absPaise: number;
    try {
      absPaise = parseInrToPaise(adjInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid adjustment amount',
        description: err instanceof Error ? err.message : 'Enter a positive amount.',
      });
      return;
    }

    const deltaPaise = adjType === 'increase' ? absPaise : -absPaise;

    setAdjusting(true);
    try {
      await adjustLegacyCarry({
        legacyCarryId: adjTarget.id,
        adjustmentType: adjType,
        deltaPaise,
        reason: adjReason,
        confirmedByUser: true,
      });
      await invalidateFinance();
      await adjustmentsQuery.refetch();
      setAdjConfirmOpen(false);
      setAdjTarget(null);
      setAdjReason('');
      setAdjInr('');
      pushToast({
        variant: 'success',
        title: 'Legacy adjustment recorded',
        description: 'Actual Bank Balance remained unchanged.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Adjustment failed',
        description: err instanceof Error ? err.message : 'Check amount and reason.',
      });
    } finally {
      setAdjusting(false);
    }
  };

  const handlePlanCommitment = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !planTarget) return;
    let paise: number;
    try {
      paise = parseInrToPaise(planInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid commitment amount',
        description: err instanceof Error ? err.message : 'Enter a positive amount.',
      });
      return;
    }

    setPlanning(true);
    try {
      await createCommitment({
        userId: user.id,
        title: `Repay: ${planTarget.title}`,
        commitmentType: 'legacy_repayment',
        linkedLegacyCarryId: planTarget.id,
        plannedAmountPaise: paise,
        dueDate: planDue || null,
      });
      await invalidateFinance();
      setPlanTarget(null);
      pushToast({
        variant: 'success',
        title: 'Repayment commitment activated',
        description: 'Safe-to-Spend now reserves this planned repayment.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to schedule commitment',
        description: err instanceof Error ? err.message : 'Unexpected error.',
      });
    } finally {
      setPlanning(false);
    }
  };

  const legacyPayments = useMemo(
    () => (paymentsQuery.data ?? []).filter((p) => p.target_type === 'legacy_carry'),
    [paymentsQuery.data]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Legacy Carry Manager</h1>
          <p className="text-xs text-muted-foreground">
            Historical unpaid obligations tracked independently from current bank liquidity.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Legacy Obligation
        </button>
      </div>

      {/* Isolation Banner */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5">
          <p className="text-xs text-muted-foreground">Actual Cash Balance (Unaffected by Legacy)</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums">
            {formatInr(actualCashPaise, { showPaise })}
          </p>
        </div>
        <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-5">
          <p className="text-xs text-cyan-300">Total Legacy Outstanding</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-cyan-200">
            {formatInr(legacySummary.totalOutstandingPaise, { showPaise })}
          </p>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
        <span>
          Repaying a Legacy item posts <strong>one</strong> cash debit transaction and reduces Legacy Outstanding equally. Non-cash adjustments and write-offs require a reason and never alter your bank balance.
        </span>
      </div>

      {data.legacyCarries.length === 0 ? (
        <EmptyState
          icon={<History className="h-5 w-5" />}
          title="No legacy carry entries"
          description="Add historical pending debts or provisional balances here without distorting your current bank balance."
          action={
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
            >
              + Add Legacy Obligation
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {data.legacyCarries.map((item) => {
            const repaidPaise = Math.max(0, item.initial_amount_paise - item.outstanding_paise);
            const pct = Math.min(100, Math.round((repaidPaise / item.initial_amount_paise) * 100));

            return (
              <div key={item.id} className="rounded-xl border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">{item.title}</h2>
                      {item.is_provisional && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                          Provisional
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          item.status === 'active'
                            ? 'bg-cyan-500/15 text-cyan-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {item.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {item.creditor_name ? `Creditor: ${item.creditor_name} • ` : ''}
                      Before {item.incurred_before_date} • Initial: {formatInr(item.initial_amount_paise, { showPaise })}
                    </p>
                  </div>

                  {item.status === 'active' && (
                    <div className="flex flex-wrap items-center gap-2">
                      {activeAccounts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const defAcc = activeAccounts.find((a) => a.is_default)?.account_id ?? activeAccounts[0].account_id;
                            setRepayTarget(item);
                            setRepayAccountId(defAcc);
                            setRepayInr(String(item.outstanding_paise / 100));
                            setRepayDate(todayDate);
                            setRepayCommitmentId('');
                            setRepayNotes('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                        >
                          <Wallet className="h-3.5 w-3.5" />
                          Repay
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPlanTarget(item);
                          setPlanInr(String(item.outstanding_paise / 100));
                          setPlanDue(todayDate);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        Plan in Safe-to-Spend
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAdjTarget(item);
                          setAdjType('write_off');
                          setAdjInr(String(item.outstanding_paise / 100));
                          setAdjReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Adjust / Write Off
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-muted-foreground">Settled / Adjusted: {pct}%</span>
                    <span className="font-semibold">
                      Remaining: {formatInr(item.outstanding_paise, { showPaise })}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-cyan-500 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* History Panels */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Cash Repayment History</h2>
          {legacyPayments.length === 0 ? (
            <p className="text-xs text-muted-foreground">No cash repayments recorded yet.</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {legacyPayments.map((p) => (
                <div key={p.id} className="flex justify-between py-2">
                  <div>
                    <p className="font-medium">
                      {p.payment_date} {p.status === 'voided' ? '(VOIDED)' : ''}
                    </p>
                    {p.notes && <p className="text-[11px] text-muted-foreground">{p.notes}</p>}
                  </div>
                  <span className="font-semibold tabular-nums text-emerald-400">
                    {formatInr(p.amount_paise, { showPaise })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Non-Cash Adjustment & Write-Off Audit Log</h2>
          {(adjustmentsQuery.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No non-cash adjustments recorded.</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {(adjustmentsQuery.data ?? []).map((adj) => (
                <div key={adj.id} className="py-2 space-y-0.5">
                  <div className="flex justify-between font-medium">
                    <span className="uppercase text-cyan-400">{adj.adjustment_type.replace('_', ' ')}</span>
                    <span className="tabular-nums">
                      {formatInr(adj.delta_paise, { showPaise, signDisplay: 'always' })}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{adj.reason}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Add Legacy Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Legacy Carry Obligation">
        <form onSubmit={handleCreateLegacy} className="space-y-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Title *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Old Petrol Credit / Friend Loan"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amountInr}
                onChange={(e) => setAmountInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Incurred Before Date</label>
              <input
                type="date"
                required
                value={incurredDate}
                onChange={(e) => setIncurredDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as LegacyCategory)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="historical_debt">Historical Debt</option>
                <option value="pending_bill">Pending Bill</option>
                <option value="personal_obligation">Personal Obligation</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Creditor (Optional)</label>
              <input
                type="text"
                value={creditor}
                onChange={(e) => setCreditor(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={isProvisional}
              onChange={(e) => setIsProvisional(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Mark as provisional estimate (editable later)
          </label>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={creating} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              {creating ? 'Saving...' : 'Save Legacy Carry'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Repay Modal */}
      <Modal
        open={Boolean(repayTarget)}
        onClose={() => setRepayTarget(null)}
        title={`Repay: ${repayTarget?.title ?? ''}`}
        description="Atomically posts one cash debit and reduces Legacy Outstanding equally."
      >
        <form onSubmit={handleRepay} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Pay From Account *</label>
              <select
                value={repayAccountId}
                onChange={(e) => setRepayAccountId(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {activeAccounts.map((a) => (
                  <option key={a.account_id} value={a.account_id}>
                    {a.name} ({formatInr(a.current_balance_paise, { showPaise })})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Repayment Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={repayInr}
                onChange={(e) => setRepayInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Payment Date</label>
              <input
                type="date"
                required
                value={repayDate}
                onChange={(e) => setRepayDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Fulfill Commitment (Optional)</label>
              <select
                value={repayCommitmentId}
                onChange={(e) => setRepayCommitmentId(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">None</option>
                {data.commitments
                  .filter((c) => c.linked_legacy_carry_id === repayTarget?.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Notes</label>
            <input
              type="text"
              value={repayNotes}
              onChange={(e) => setRepayNotes(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRepayTarget(null)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={repaying} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              {repaying ? 'Posting...' : 'Confirm Repayment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust / Write-Off Modal */}
      <Modal
        open={Boolean(adjTarget) && !adjConfirmOpen}
        onClose={() => setAdjTarget(null)}
        title={`Adjust Legacy Carry: ${adjTarget?.title ?? ''}`}
        description="Non-cash adjustment. Your Actual Bank Balance will NOT change."
      >
        <div className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Adjustment Type</label>
              <select
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as LegacyAdjustmentType)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="write_off">Confirmed Write-Off (-)</option>
                <option value="decrease">Downward Correction (-)</option>
                <option value="increase">Add Legacy Amount (+)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={adjInr}
                onChange={(e) => setAdjInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Audit Reason * (Required)</label>
            <input
              type="text"
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="e.g. Settled with creditor / Revised estimate"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdjTarget(null)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={adjReason.trim().length < 3 || !adjInr}
              onClick={() => setAdjConfirmOpen(true)}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
            >
              Review Adjustment
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={adjConfirmOpen}
        onClose={() => setAdjConfirmOpen(false)}
        onConfirm={handleConfirmAdjustment}
        loading={adjusting}
        destructive={adjType === 'write_off'}
        title="Confirm Legacy Carry Adjustment"
        description={`Apply ${adjType.replace('_', ' ')} of ₹${adjInr} to "${adjTarget?.title}" with reason: "${adjReason}". Actual bank balance stays unchanged.`}
        confirmLabel="Confirm Adjustment"
      />

      {/* Schedule Active Repayment Commitment Modal */}
      <Modal
        open={Boolean(planTarget)}
        onClose={() => setPlanTarget(null)}
        title="Schedule Repayment Commitment"
        description="Reserves this planned repayment out of Safe-to-Spend without modifying your bank balance yet."
      >
        <form onSubmit={handlePlanCommitment} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Planned Repayment (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={planInr}
                onChange={(e) => setPlanInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Target Due Date</label>
              <input
                type="date"
                value={planDue}
                onChange={(e) => setPlanDue(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPlanTarget(null)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={planning} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {planning ? 'Activating...' : 'Activate Commitment'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

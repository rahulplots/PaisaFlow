import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, PauseCircle, PlayCircle, Plus, Scale, Trash2, Wallet } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import { formatInr, getLocalDateString, parseInrToPaise } from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import { recordDebtRepayment } from '@/services/supabase/financeService';
import {
  cancelCommitment,
  createCommitment,
  createLiability,
  fetchAllCommitments,
  toggleCommitmentActive,
} from '@/services/supabase/modulesService';
import type { CommitmentRow, LiabilityCategory, LiabilityRow } from '@/types/database';

export function LiabilitiesPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;
  const activeAccounts = useMemo(() => data.accounts.filter((a) => !a.is_archived), [data.accounts]);

  const allCommitmentsQuery = useQuery({
    queryKey: ['finance', 'all_commitments'],
    queryFn: fetchAllCommitments,
    enabled: Boolean(user),
  });

  // Add Liability Modal
  const [libModalOpen, setLibModalOpen] = useState(false);
  const [libTitle, setLibTitle] = useState('');
  const [libCategory, setLibCategory] = useState<LiabilityCategory>('emi');
  const [libLender, setLibLender] = useState('');
  const [libPrincipalInr, setLibPrincipalInr] = useState('');
  const [libOutstandingInr, setLibOutstandingInr] = useState('');
  const [libEmiInr, setLibEmiInr] = useState('');
  const [libDueDate, setLibDueDate] = useState('');
  const [libPriority, setLibPriority] = useState('1');
  const [creatingLib, setCreatingLib] = useState(false);

  // Repay Liability Modal
  const [repayLib, setRepayLib] = useState<LiabilityRow | null>(null);
  const [repayAccountId, setRepayAccountId] = useState('');
  const [repayInr, setRepayInr] = useState('');
  const [repayDate, setRepayDate] = useState(todayDate);
  const [repayNotes, setRepayNotes] = useState('');
  const [repaying, setRepaying] = useState(false);

  // Add Commitment Modal
  const [comModalOpen, setComModalOpen] = useState(false);
  const [comTitle, setComTitle] = useState('');
  const [comType, setComType] = useState<CommitmentRow['commitment_type']>('emi');
  const [comAmountInr, setComAmountInr] = useState('');
  const [comDueDate, setComDueDate] = useState(todayDate);
  const [comLinkedLibId, setComLinkedLibId] = useState('');
  const [creatingCom, setCreatingCom] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<CommitmentRow | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const handleCreateLiability = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    let principalPaise: number;
    let outstandingPaise: number;
    let emiPaise: number | null = null;
    try {
      principalPaise = parseInrToPaise(libPrincipalInr, { allowNegative: false, allowZero: false });
      outstandingPaise = parseInrToPaise(libOutstandingInr || libPrincipalInr, {
        allowNegative: false,
        allowZero: true,
      });
      if (libEmiInr.trim()) {
        emiPaise = parseInrToPaise(libEmiInr, { allowNegative: false, allowZero: false });
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid amount',
        description: err instanceof Error ? err.message : 'Check numeric values.',
      });
      return;
    }

    setCreatingLib(true);
    try {
      await createLiability({
        userId: user.id,
        title: libTitle,
        category: libCategory,
        lenderName: libLender,
        principalPaise,
        outstandingPaise,
        emiAmountPaise: emiPaise,
        dueDate: libDueDate || null,
        priority: Math.max(1, Number(libPriority) || 1),
      });
      await invalidateFinance();
      setLibModalOpen(false);
      setLibTitle('');
      setLibPrincipalInr('');
      setLibOutstandingInr('');
      setLibEmiInr('');
      pushToast({ variant: 'success', title: 'Liability added' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Could not save liability',
        description: err instanceof Error ? err.message : 'Unexpected error.',
      });
    } finally {
      setCreatingLib(false);
    }
  };

  const handleRepayLiability = async (e: FormEvent) => {
    e.preventDefault();
    if (!repayLib) return;
    let paise: number;
    try {
      paise = parseInrToPaise(repayInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid repayment amount',
        description: err instanceof Error ? err.message : 'Enter a positive amount.',
      });
      return;
    }

    setRepaying(true);
    try {
      await recordDebtRepayment({
        targetType: 'liability',
        targetId: repayLib.id,
        accountId: repayAccountId,
        amountPaise: paise,
        paymentDate: repayDate,
        notes: repayNotes.trim() || null,
      });
      await invalidateFinance();
      setRepayLib(null);
      pushToast({
        variant: 'success',
        title: 'Liability payment posted',
        description: `${formatInr(paise, { showPaise })} debited and outstanding updated.`,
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

  const handleCreateCommitment = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    let paise: number;
    try {
      paise = parseInrToPaise(comAmountInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid commitment amount',
        description: err instanceof Error ? err.message : 'Enter a valid amount.',
      });
      return;
    }

    setCreatingCom(true);
    try {
      await createCommitment({
        userId: user.id,
        title: comTitle,
        commitmentType: comType,
        linkedLiabilityId: comLinkedLibId || null,
        plannedAmountPaise: paise,
        dueDate: comDueDate || null,
      });
      await invalidateFinance();
      await allCommitmentsQuery.refetch();
      setComModalOpen(false);
      setComTitle('');
      setComAmountInr('');
      pushToast({
        variant: 'success',
        title: 'Commitment reserved',
        description: 'Safe-to-Spend updated.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to add commitment',
        description: err instanceof Error ? err.message : 'Unexpected error.',
      });
    } finally {
      setCreatingCom(false);
    }
  };

  const handleCancelCommitment = async () => {
    if (!user || !cancelTarget) return;
    setCancelling(true);
    try {
      await cancelCommitment(user.id, cancelTarget.id);
      await invalidateFinance();
      await allCommitmentsQuery.refetch();
      setCancelTarget(null);
      pushToast({ variant: 'info', title: 'Commitment cancelled' });
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Liabilities Section */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Liabilities & Active Commitments</h1>
            <p className="text-xs text-muted-foreground">
              Manage Bike EMIs, personal loans, and active Safe-to-Spend payment reservations.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setComModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted"
            >
              <CalendarClock className="h-3.5 w-3.5 text-amber-400" />
              Add Commitment
            </button>
            <button
              type="button"
              onClick={() => setLibModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Liability
            </button>
          </div>
        </div>

        {data.liabilities.length === 0 ? (
          <EmptyState
            icon={<Scale className="h-5 w-5" />}
            title="No structured liabilities tracked"
            description="Add a Bike EMI, personal loan, or credit obligation to track repayments and due dates."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.liabilities.map((lib) => {
              const paid = Math.max(0, lib.principal_paise - lib.outstanding_paise);
              const pct = Math.min(100, Math.round((paid / lib.principal_paise) * 100));
              return (
                <div key={lib.id} className="rounded-xl border border-border bg-card p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-semibold">{lib.title}</h2>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                          {lib.category.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {lib.lender_name ? `${lib.lender_name} • ` : ''}
                        Priority #{lib.priority} {lib.due_date ? `• Due ${lib.due_date}` : ''}
                      </p>
                    </div>
                    {lib.status === 'active' && activeAccounts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const defAcc = activeAccounts.find((a) => a.is_default)?.account_id ?? activeAccounts[0].account_id;
                          setRepayLib(lib);
                          setRepayAccountId(defAcc);
                          setRepayInr(String((lib.emi_amount_paise ?? lib.outstanding_paise) / 100));
                          setRepayDate(todayDate);
                          setRepayNotes('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                      >
                        <Wallet className="h-3.5 w-3.5" />
                        Pay
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs tabular-nums">
                      <span className="text-muted-foreground">
                        Paid {formatInr(paid, { showPaise })} / {formatInr(lib.principal_paise, { showPaise })}
                      </span>
                      <span className="font-semibold">
                        Left: {formatInr(lib.outstanding_paise, { showPaise })}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Commitments Section */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Safe-to-Spend Commitments</h2>
          <p className="text-xs text-muted-foreground">
            Only active commitments reduce your Safe-to-Spend liquidity. Pause or activate anytime without deleting records.
          </p>
        </div>

        {(allCommitmentsQuery.data ?? []).length === 0 ? (
          <EmptyState
            icon={<CalendarClock className="h-5 w-5" />}
            title="No commitments configured"
            description="Reserve upcoming Bike EMIs, bills, or planned debt repayments to protect cash in Safe-to-Spend."
          />
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {(allCommitmentsQuery.data ?? []).map((c) => {
              const remaining = Math.max(0, c.planned_amount_paise - c.fulfilled_amount_paise);
              return (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{c.title}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase ${
                          c.status === 'fulfilled'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : c.status === 'cancelled'
                            ? 'bg-muted text-muted-foreground'
                            : c.is_active
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {c.status === 'active' ? (c.is_active ? 'Reserved' : 'Paused') : c.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {c.commitment_type.replace('_', ' ')} {c.due_date ? `• Due ${c.due_date}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">
                      {formatInr(remaining, { showPaise })}
                    </span>
                    {c.status === 'active' && (
                      <>
                        <button
                          type="button"
                          title={c.is_active ? 'Pause reservation' : 'Activate reservation'}
                          onClick={async () => {
                            if (!user) return;
                            await toggleCommitmentActive(user.id, c.id, !c.is_active);
                            await invalidateFinance();
                            await allCommitmentsQuery.refetch();
                            pushToast({
                              variant: 'info',
                              title: c.is_active ? 'Commitment paused' : 'Commitment activated',
                            });
                          }}
                          className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          {c.is_active ? <PauseCircle className="h-4 w-4" /> : <PlayCircle className="h-4 w-4 text-primary" />}
                        </button>
                        <button
                          type="button"
                          title="Cancel commitment"
                          onClick={() => setCancelTarget(c)}
                          className="rounded p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add Liability Modal */}
      <Modal open={libModalOpen} onClose={() => setLibModalOpen(false)} title="Add Liability">
        <form onSubmit={handleCreateLiability} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Title *</label>
              <input
                type="text"
                required
                value={libTitle}
                onChange={(e) => setLibTitle(e.target.value)}
                placeholder="e.g. Bike EMI"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Category</label>
              <select
                value={libCategory}
                onChange={(e) => setLibCategory(e.target.value as LiabilityCategory)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="emi">Bike / Asset EMI</option>
                <option value="personal_loan">Personal Loan</option>
                <option value="credit_due">Credit Due</option>
                <option value="bill">Pending Bill</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Principal (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={libPrincipalInr}
                onChange={(e) => setLibPrincipalInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Outstanding (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={libOutstandingInr}
                onChange={(e) => setLibOutstandingInr(e.target.value)}
                placeholder="Defaults to principal"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">EMI Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={libEmiInr}
                onChange={(e) => setLibEmiInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Lender</label>
              <input
                type="text"
                value={libLender}
                onChange={(e) => setLibLender(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Due Date</label>
              <input
                type="date"
                value={libDueDate}
                onChange={(e) => setLibDueDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Priority (1=High)</label>
              <input
                type="number"
                min="1"
                value={libPriority}
                onChange={(e) => setLibPriority(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLibModalOpen(false)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={creatingLib} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              {creatingLib ? 'Saving...' : 'Save Liability'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Repay Liability Modal */}
      <Modal
        open={Boolean(repayLib)}
        onClose={() => setRepayLib(null)}
        title={`Pay Liability: ${repayLib?.title ?? ''}`}
      >
        <form onSubmit={handleRepayLiability} className="space-y-3.5">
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
              <label className="text-xs font-medium text-muted-foreground">Amount (₹) *</label>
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
              <label className="text-xs font-medium text-muted-foreground">Notes</label>
              <input
                type="text"
                value={repayNotes}
                onChange={(e) => setRepayNotes(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRepayLib(null)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={repaying} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              {repaying ? 'Posting...' : 'Confirm Payment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Commitment Modal */}
      <Modal open={comModalOpen} onClose={() => setComModalOpen(false)} title="Reserve Active Commitment">
        <form onSubmit={handleCreateCommitment} className="space-y-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Title *</label>
            <input
              type="text"
              required
              value={comTitle}
              onChange={(e) => setComTitle(e.target.value)}
              placeholder="e.g. Monthly Bike EMI Reserve"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Type</label>
              <select
                value={comType}
                onChange={(e) => setComType(e.target.value as CommitmentRow['commitment_type'])}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="emi">EMI</option>
                <option value="upcoming_bill">Upcoming Bill</option>
                <option value="liability_repayment">Liability Repayment</option>
                <option value="custom">Custom Reserve</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={comAmountInr}
                onChange={(e) => setComAmountInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Due Date</label>
              <input
                type="date"
                value={comDueDate}
                onChange={(e) => setComDueDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Link Liability (Optional)</label>
              <select
                value={comLinkedLibId}
                onChange={(e) => setComLinkedLibId(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">None</option>
                {data.liabilities.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setComModalOpen(false)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={creatingCom} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              {creatingCom ? 'Saving...' : 'Reserve Amount'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelCommitment}
        destructive
        loading={cancelling}
        title="Cancel Commitment"
        description={`Cancel "${cancelTarget?.title}"? This releases its reserved amount back into Safe-to-Spend.`}
        confirmLabel="Cancel Commitment"
      />
    </div>
  );
}

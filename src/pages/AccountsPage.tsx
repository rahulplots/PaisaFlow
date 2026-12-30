import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Archive, ArrowLeftRight, CheckCircle2, Edit3, Landmark, Plus, Scale, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import { getErrorMessage } from '@/lib/errors';
import {
  addPaise,
  computeStatementDiscrepancyPaise,
  formatInr,
  getLocalDateString,
  parseInrToPaise,
} from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import { createInternalTransfer } from '@/services/supabase/financeService';
import {
  createAccount,
  deleteEmptyAccount,
  fetchAccountReconciliations,
  recordAccountReconciliation,
  updateAccount,
} from '@/services/supabase/modulesService';
import type { AccountBalanceViewRow, AccountType } from '@/types/database';

export function AccountsPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();
  const showPaise = preferences.showPaise;
  const todayDate = getLocalDateString(new Date(), profile?.timezone ?? 'Asia/Kolkata');

  const reconciliationsQuery = useQuery({
    queryKey: ['finance', 'account_reconciliations'],
    queryFn: fetchAccountReconciliations,
    enabled: Boolean(user),
  });

  const [showArchived, setShowArchived] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<AccountBalanceViewRow | null>(null);
  const [name, setName] = useState('');
  const [accType, setAccType] = useState<AccountType>('bank');
  const [institution, setInstitution] = useState('');
  const [last4, setLast4] = useState('');
  const [openingInr, setOpeningInr] = useState('0');
  const [openingDate, setOpeningDate] = useState(todayDate);
  const [isDefault, setIsDefault] = useState(false);
  const [savingAcc, setSavingAcc] = useState(false);

  const [transferOpen, setTransferOpen] = useState(false);
  const [fromAccId, setFromAccId] = useState('');
  const [toAccId, setToAccId] = useState('');
  const [transferInr, setTransferInr] = useState('');
  const [transferDate, setTransferDate] = useState(todayDate);
  const [transferDesc, setTransferDesc] = useState('Internal Transfer');
  const [transferring, setTransferring] = useState(false);

  const [reconcileTarget, setReconcileTarget] = useState<AccountBalanceViewRow | null>(null);
  const [statementInr, setStatementInr] = useState('');
  const [reconcileDate, setReconcileDate] = useState(todayDate);
  const [postAdj, setPostAdj] = useState(false);
  const [reconcileNotes, setReconcileNotes] = useState('');
  const [reconciling, setReconciling] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AccountBalanceViewRow | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const visibleAccounts = useMemo(
    () => data.accounts.filter((a) => (showArchived ? true : !a.is_archived)),
    [data.accounts, showArchived]
  );

  const activeAccounts = useMemo(
    () => data.accounts.filter((a) => !a.is_archived),
    [data.accounts]
  );

  const totalCashPaise = useMemo(
    () => activeAccounts.reduce((acc, a) => addPaise(acc, a.current_balance_paise), 0),
    [activeAccounts]
  );

  const openCreateModal = () => {
    setEditingAcc(null);
    setName('');
    setAccType('bank');
    setInstitution('');
    setLast4('');
    setOpeningInr('0');
    setOpeningDate(todayDate);
    setIsDefault(activeAccounts.length === 0);
    setAccountModalOpen(true);
  };

  const openEditModal = (acc: AccountBalanceViewRow) => {
    setEditingAcc(acc);
    setName(acc.name);
    setAccType(acc.account_type);
    setInstitution('');
    setLast4('');
    setOpeningInr(String(acc.opening_balance_paise / 100));
    setOpeningDate(acc.opening_balance_date);
    setIsDefault(acc.is_default);
    setAccountModalOpen(true);
  };

  const handleSaveAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    let openingPaise: number;
    try {
      openingPaise = parseInrToPaise(openingInr, { allowNegative: true, allowZero: true });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid opening balance',
        description: err instanceof Error ? err.message : 'Enter a valid amount.',
      });
      return;
    }

    setSavingAcc(true);
    try {
      if (editingAcc) {
        await updateAccount(user.id, editingAcc.account_id, {
          name,
          openingBalancePaise: openingPaise,
          openingBalanceDate: openingDate,
          isDefault,
        });
        pushToast({ variant: 'success', title: 'Account updated' });
      } else {
        await createAccount(user.id, {
          name,
          accountType: accType,
          institutionName: institution.trim() || null,
          accountNumberLast4: last4.trim() || null,
          openingBalancePaise: openingPaise,
          openingBalanceDate: openingDate,
          isDefault,
        });
        pushToast({ variant: 'success', title: 'Account created' });
      }
      await invalidateFinance();
      setAccountModalOpen(false);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Could not save account',
        description: getErrorMessage(err, 'Unexpected error.'),
      });
    } finally {
      setSavingAcc(false);
    }
  };

  const handleTransfer = async (e: FormEvent) => {
    e.preventDefault();
    let amountPaise: number;
    try {
      amountPaise = parseInrToPaise(transferInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid transfer amount',
        description: err instanceof Error ? err.message : 'Enter a positive amount.',
      });
      return;
    }

    setTransferring(true);
    try {
      await createInternalTransfer({
        fromAccountId: fromAccId,
        toAccountId: toAccId,
        amountPaise,
        txnDate: transferDate,
        description: transferDesc.trim() || 'Internal Transfer',
      });
      await invalidateFinance();
      setTransferOpen(false);
      setTransferInr('');
      pushToast({
        variant: 'success',
        title: 'Transfer posted',
        description: `${formatInr(amountPaise, { showPaise })} moved between accounts.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Transfer failed',
        description: getErrorMessage(err, 'Unable to transfer.'),
      });
    } finally {
      setTransferring(false);
    }
  };

  const handleReconcile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !reconcileTarget) return;

    let statementPaise: number;
    try {
      statementPaise = parseInrToPaise(statementInr, { allowNegative: true, allowZero: true });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid statement balance',
        description: err instanceof Error ? err.message : 'Enter a valid amount.',
      });
      return;
    }

    setReconciling(true);
    try {
      await recordAccountReconciliation({
        userId: user.id,
        accountId: reconcileTarget.account_id,
        reconciledDate: reconcileDate,
        ledgerBalancePaise: reconcileTarget.current_balance_paise,
        statementBalancePaise: statementPaise,
        postAdjustment: postAdj,
        notes: reconcileNotes,
      });
      await invalidateFinance();
      await reconciliationsQuery.refetch();
      setReconcileTarget(null);
      pushToast({ variant: 'success', title: 'Statement reconciliation saved' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Reconciliation failed',
        description: getErrorMessage(err, 'Unexpected error.'),
      });
    } finally {
      setReconciling(false);
    }
  };

  const parsedStatementDiscrepancy = useMemo(() => {
    if (!reconcileTarget || !statementInr.trim()) return null;
    try {
      const stmt = parseInrToPaise(statementInr, { allowNegative: true, allowZero: true });
      return computeStatementDiscrepancyPaise(reconcileTarget.current_balance_paise, stmt);
    } catch {
      return null;
    }
  }, [reconcileTarget, statementInr]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Landmark}
        title="Accounts & Balances"
        subtitle={
          <>
            Total Actual Cash across {activeAccounts.length} active account(s):{' '}
            <strong className="text-white tabular-nums">
              {formatInr(totalCashPaise, { showPaise })}
            </strong>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-full border border-[#88F5E3]/25 bg-[#021048]/40 px-3 py-1.5 text-xs text-white/90">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="h-3.5 w-3.5 accent-primary"
              />
              Show archived
            </label>
            {activeAccounts.length >= 2 && (
              <button
                type="button"
                onClick={() => {
                  setFromAccId(activeAccounts[0].account_id);
                  setToAccId(activeAccounts[1].account_id);
                  setTransferOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#88F5E3]/30 bg-[#021048]/60 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#021048]/90"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-[#88F5E3]" />
                Internal Transfer
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Account
            </button>
          </div>
        }
      />

      {visibleAccounts.length === 0 ? (
        <EmptyState
          icon={<Landmark className="h-5 w-5" />}
          title="No accounts yet"
          description="Add your bank account or cash wallet so ledger balances can be computed accurately."
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
            >
              + Add Account
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleAccounts.map((acc) => (
            <div
              key={acc.account_id}
              className={`rounded-xl border border-border bg-card p-5 space-y-4 ${
                acc.is_archived ? 'opacity-60' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold">{acc.name}</h2>
                    {acc.is_default && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        Default
                      </span>
                    )}
                    {acc.is_archived && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        Archived
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] uppercase text-muted-foreground">
                    {acc.account_type.replace('_', ' ')} • Opening {acc.opening_balance_date}
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Edit Account"
                    onClick={() => openEditModal(acc)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title={acc.is_archived ? 'Restore Account' : 'Archive Account'}
                    onClick={async () => {
                      if (!user) return;
                      await updateAccount(user.id, acc.account_id, { isArchived: !acc.is_archived });
                      await invalidateFinance();
                      pushToast({
                        variant: 'info',
                        title: acc.is_archived ? 'Account restored' : 'Account archived',
                      });
                    }}
                    className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Archive className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete Unused Account"
                    aria-label={`Delete ${acc.name}`}
                    onClick={() => setDeleteTarget(acc)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-2xl font-bold tabular-nums tracking-tight">
                {formatInr(acc.current_balance_paise, { showPaise })}
              </p>

              <div className="space-y-1 border-t border-border pt-3 text-[11px] tabular-nums">
                <div className="flex justify-between text-muted-foreground">
                  <span>Opening Balance</span>
                  <span>{formatInr(acc.opening_balance_paise, { showPaise })}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>+ Posted Credits</span>
                  <span>+{formatInr(acc.posted_credits_paise, { showPaise })}</span>
                </div>
                <div className="flex justify-between text-red-400">
                  <span>- Posted Debits</span>
                  <span>-{formatInr(acc.posted_debits_paise, { showPaise })}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setReconcileTarget(acc);
                  setStatementInr(String(acc.current_balance_paise / 100));
                  setReconcileDate(todayDate);
                  setPostAdj(false);
                  setReconcileNotes('');
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border py-2 text-xs font-medium hover:bg-muted"
              >
                <Scale className="h-3.5 w-3.5 text-primary" />
                Reconcile Statement
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Reconciliation History */}
      {(reconciliationsQuery.data ?? []).length > 0 && (
        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Recent Statement Reconciliations</h2>
          <div className="divide-y divide-border text-xs">
            {(reconciliationsQuery.data ?? []).slice(0, 8).map((rec) => {
              const accName =
                data.accounts.find((a) => a.account_id === rec.account_id)?.name ?? 'Account';
              return (
                <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="font-medium">
                      {accName} • {rec.reconciled_date}
                    </p>
                    {rec.notes && <p className="text-[11px] text-muted-foreground">{rec.notes}</p>}
                  </div>
                  <div className="text-right tabular-nums">
                    <p>Statement: {formatInr(rec.statement_balance_paise, { showPaise })}</p>
                    <p
                      className={`text-[11px] ${
                        rec.discrepancy_paise === 0 ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      Discrepancy: {formatInr(rec.discrepancy_paise, { showPaise, signDisplay: 'always' })}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Add/Edit Account Modal */}
      <Modal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        title={editingAcc ? 'Edit Account' : 'Add Account'}
      >
        <form onSubmit={handleSaveAccount} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="acc-name" className="text-xs font-medium text-muted-foreground">
              Account Name *
            </label>
            <input
              id="acc-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. SBI Savings / Cash Wallet"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          {!editingAcc && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="acc-type" className="text-xs font-medium text-muted-foreground">
                  Account Type
                </label>
                <select
                  id="acc-type"
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as AccountType)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="bank">Bank Account</option>
                  <option value="cash">Cash in Hand</option>
                  <option value="upi_linked">UPI Linked Account</option>
                  <option value="wallet">Wallet</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="acc-last4" className="text-xs font-medium text-muted-foreground">
                  Last 4 Digits (Optional)
                </label>
                <input
                  id="acc-last4"
                  type="text"
                  maxLength={4}
                  pattern="[0-9]{4}"
                  placeholder="1234"
                  value={last4}
                  onChange={(e) => setLast4(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="acc-opening" className="text-xs font-medium text-muted-foreground">
                Opening Balance (₹)
              </label>
              <input
                id="acc-opening"
                type="number"
                step="0.01"
                required
                value={openingInr}
                onChange={(e) => setOpeningInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="acc-open-date" className="text-xs font-medium text-muted-foreground">
                Opening Balance Date
              </label>
              <input
                id="acc-open-date"
                type="date"
                required
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Set as default account for quick entries
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAccountModalOpen(false)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingAcc}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
            >
              {savingAcc ? 'Saving...' : 'Save Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Internal Transfer Modal */}
      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Internal Account Transfer"
        description="Moves cash between your own accounts without changing total liquidity."
      >
        <form onSubmit={handleTransfer} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">From Account</label>
              <select
                value={fromAccId}
                onChange={(e) => setFromAccId(e.target.value)}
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
              <label className="text-xs font-medium text-muted-foreground">To Account</label>
              <select
                value={toAccId}
                onChange={(e) => setToAccId(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {activeAccounts
                  .filter((a) => a.account_id !== fromAccId)
                  .map((a) => (
                    <option key={a.account_id} value={a.account_id}>
                      {a.name} ({formatInr(a.current_balance_paise, { showPaise })})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={transferInr}
                onChange={(e) => setTransferInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Date</label>
              <input
                type="date"
                required
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Description</label>
            <input
              type="text"
              required
              value={transferDesc}
              onChange={(e) => setTransferDesc(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTransferOpen(false)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={transferring}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
            >
              {transferring ? 'Transferring...' : 'Post Transfer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reconcile Statement Modal */}
      <Modal
        open={Boolean(reconcileTarget)}
        onClose={() => setReconcileTarget(null)}
        title={`Reconcile: ${reconcileTarget?.name ?? ''}`}
        description="Compare computed ledger balance against your real bank statement balance."
      >
        {reconcileTarget && (
          <form onSubmit={handleReconcile} className="space-y-3.5 text-xs">
            <div className="rounded-lg border border-border bg-muted/30 p-3 flex justify-between tabular-nums">
              <span className="text-muted-foreground">Computed Ledger Balance</span>
              <span className="font-semibold">
                {formatInr(reconcileTarget.current_balance_paise, { showPaise })}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="font-medium text-muted-foreground">Actual Statement Balance (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={statementInr}
                  onChange={(e) => setStatementInr(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-muted-foreground">Statement Date</label>
                <input
                  type="date"
                  required
                  value={reconcileDate}
                  onChange={(e) => setReconcileDate(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>

            {parsedStatementDiscrepancy !== null && (
              <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2 tabular-nums">
                <span>Discrepancy (Statement - Ledger)</span>
                <span
                  className={`font-semibold flex items-center gap-1 ${
                    parsedStatementDiscrepancy === 0 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {parsedStatementDiscrepancy === 0 && <CheckCircle2 className="h-3.5 w-3.5" />}
                  {formatInr(parsedStatementDiscrepancy, { showPaise, signDisplay: 'always' })}
                </span>
              </div>
            )}

            {parsedStatementDiscrepancy !== null && parsedStatementDiscrepancy !== 0 && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={postAdj}
                  onChange={(e) => setPostAdj(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Post a ledger adjustment entry to align balance with statement
              </label>
            )}

            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">Notes (Optional)</label>
              <input
                type="text"
                value={reconcileNotes}
                onChange={(e) => setReconcileNotes(e.target.value)}
                placeholder="e.g. Verified SBI mini statement"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReconcileTarget(null)}
                className="rounded-lg border border-border px-3.5 py-2 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reconciling}
                className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground"
              >
                {reconciling ? 'Saving...' : 'Save Reconciliation'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => {
          if (!deletingAccount) setDeleteTarget(null);
        }}
        onConfirm={async () => {
          if (!user || !deleteTarget) return;
          setDeletingAccount(true);
          try {
            await deleteEmptyAccount(user.id, deleteTarget.account_id);
            await invalidateFinance();
            pushToast({
              variant: 'info',
              title: 'Account deleted',
              description: `${deleteTarget.name} was permanently removed.`,
            });
            setDeleteTarget(null);
          } catch (err) {
            pushToast({
              variant: 'error',
              title: 'Cannot delete account',
              description: getErrorMessage(err, 'Archive this account if it has ledger activity.'),
            });
          } finally {
            setDeletingAccount(false);
          }
        }}
        loading={deletingAccount}
        title="Delete Unused Account?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.name}"? Only accounts with zero ledger transactions, recurring rules, or reconciliations can be removed; accounts with history must be archived.`
            : ''
        }
        confirmLabel="Delete Account"
        destructive
      />
    </div>
  );
}

import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Ban,
  Copy,
  Download,
  Edit3,
  FileText,
  History,
  Paperclip,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import { QuickAddTransactionModal } from '@/components/transactions/QuickAddTransactionModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import { addPaise, formatInr, paiseToInrNumber } from '@/domain/finance';
import { FINANCE_QUERY_KEYS, useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import { createTransaction, fetchTransactions, voidTransaction } from '@/services/supabase/financeService';
import {
  fetchAttachments,
  fetchTransactionAuditLogs,
  getReceiptSignedUrl,
  updateTransactionMetadata,
  uploadTransactionReceipt,
} from '@/services/supabase/modulesService';
import type { TransactionRow } from '@/types/database';

const PAGE_SIZE = 20;

export function TransactionsPage() {
  const { user } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const baseData = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();
  const showPaise = preferences.showPaise;

  const [includeVoided, setIncludeVoided] = useState(false);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterAccountId, setFilterAccountId] = useState<string>('all');
  const [filterCategoryId, setFilterCategoryId] = useState<string>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [page, setPage] = useState(1);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editingTxn, setEditingTxn] = useState<TransactionRow | null>(null);
  const [editDesc, setEditDesc] = useState('');
  const [editCatId, setEditCatId] = useState('');
  const [editRef, setEditRef] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [voidTarget, setVoidTarget] = useState<TransactionRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidConfirmOpen, setVoidConfirmOpen] = useState(false);
  const [voiding, setVoiding] = useState(false);

  const [dupTarget, setDupTarget] = useState<TransactionRow | null>(null);
  const [duplicating, setDuplicating] = useState(false);

  const [inspectTxn, setInspectTxn] = useState<TransactionRow | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  const txnsQuery = useQuery({
    queryKey: [...FINANCE_QUERY_KEYS.transactions, 'manager', includeVoided],
    queryFn: () => fetchTransactions({ includeVoided }),
    enabled: Boolean(user),
  });

  const attachmentsQuery = useQuery({
    queryKey: ['finance', 'attachments', inspectTxn?.id],
    queryFn: () => fetchAttachments(inspectTxn!.id),
    enabled: Boolean(inspectTxn),
  });

  const auditQuery = useQuery({
    queryKey: ['finance', 'audit', inspectTxn?.id],
    queryFn: () => fetchTransactionAuditLogs(inspectTxn!.id),
    enabled: Boolean(inspectTxn),
  });

  const accountMap = useMemo(
    () => new Map(baseData.accounts.map((a) => [a.account_id, a.name])),
    [baseData.accounts]
  );
  const categoryMap = useMemo(
    () => new Map(baseData.categories.map((c) => [c.id, c.name])),
    [baseData.categories]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = (txnsQuery.data ?? []).filter((t) => {
      if (filterType !== 'all' && t.txn_type !== filterType) return false;
      if (filterAccountId !== 'all' && t.account_id !== filterAccountId) return false;
      if (filterCategoryId !== 'all' && (t.category_id ?? 'uncategorized') !== filterCategoryId) return false;
      if (startDate && t.txn_date < startDate) return false;
      if (endDate && t.txn_date > endDate) return false;
      if (q) {
        const cat = t.category_id ? categoryMap.get(t.category_id) ?? '' : '';
        const acc = accountMap.get(t.account_id) ?? '';
        const match =
          t.description.toLowerCase().includes(q) ||
          cat.toLowerCase().includes(q) ||
          acc.toLowerCase().includes(q) ||
          (t.notes ?? '').toLowerCase().includes(q) ||
          (t.reference_number ?? '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    return [...rows].sort((a, b) => {
      switch (sortBy) {
        case 'date_asc':
          return a.txn_date.localeCompare(b.txn_date) || a.created_at.localeCompare(b.created_at);
        case 'amount_desc':
          return b.amount_paise - a.amount_paise;
        case 'amount_asc':
          return a.amount_paise - b.amount_paise;
        case 'date_desc':
        default:
          return b.txn_date.localeCompare(a.txn_date) || b.created_at.localeCompare(a.created_at);
      }
    });
  }, [
    txnsQuery.data,
    filterType,
    filterAccountId,
    filterCategoryId,
    startDate,
    endDate,
    search,
    sortBy,
    categoryMap,
    accountMap,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const postedFilteredSummary = useMemo(() => {
    let credits = 0;
    let debits = 0;
    for (const t of filtered) {
      if (t.status !== 'posted') continue;
      if (t.txn_type === 'transfer_in' || t.txn_type === 'transfer_out') continue;
      if (t.direction === 'credit') credits = addPaise(credits, t.amount_paise);
      else debits = addPaise(debits, t.amount_paise);
    }
    return { credits, debits };
  }, [filtered]);

  const openEditModal = (txn: TransactionRow) => {
    setEditingTxn(txn);
    setEditDesc(txn.description);
    setEditCatId(txn.category_id ?? '');
    setEditRef(txn.reference_number ?? '');
    setEditNotes(txn.notes ?? '');
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !editingTxn) return;
    setSavingEdit(true);
    try {
      await updateTransactionMetadata({
        id: editingTxn.id,
        userId: user.id,
        description: editDesc,
        categoryId: editCatId || null,
        notes: editNotes || null,
        referenceNumber: editRef || null,
      });
      await invalidateFinance();
      await txnsQuery.refetch();
      setEditingTxn(null);
      pushToast({ variant: 'success', title: 'Transaction updated', description: 'Metadata saved with audit log.' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update transaction.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setVoiding(true);
    try {
      await voidTransaction({ transactionId: voidTarget.id, reason: voidReason });
      await invalidateFinance();
      await txnsQuery.refetch();
      setVoidConfirmOpen(false);
      setVoidTarget(null);
      setVoidReason('');
      pushToast({
        variant: 'success',
        title: 'Transaction voided',
        description: 'Ledger balances and any linked debt/payout records were reversed atomically.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Void failed',
        description: err instanceof Error ? err.message : 'Unable to void transaction.',
      });
    } finally {
      setVoiding(false);
    }
  };

  const handleDuplicate = async () => {
    if (!dupTarget) return;
    if (dupTarget.txn_type !== 'income' && dupTarget.txn_type !== 'expense') {
      pushToast({
        variant: 'info',
        title: 'Duplicate unsupported for system-linked entries',
        description: 'Use Repayments, Payouts, or Transfers to create linked operations.',
      });
      setDupTarget(null);
      return;
    }

    setDuplicating(true);
    try {
      await createTransaction({
        accountId: dupTarget.account_id,
        categoryId: dupTarget.category_id,
        txnType: dupTarget.txn_type,
        direction: dupTarget.direction,
        amountPaise: dupTarget.amount_paise,
        txnDate: dupTarget.txn_date,
        description: `${dupTarget.description} (Copy)`,
        notes: dupTarget.notes,
        paymentMethod: dupTarget.payment_method,
        referenceNumber: null,
      });
      await invalidateFinance();
      await txnsQuery.refetch();
      setDupTarget(null);
      pushToast({ variant: 'success', title: 'Transaction duplicated' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Duplicate failed',
        description: err instanceof Error ? err.message : 'Unable to duplicate transaction.',
      });
    } finally {
      setDuplicating(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['Date', 'Status', 'Type', 'Direction', 'Account', 'Category', 'Description', 'Payment Method', 'Amount (INR)', 'Reference', 'Notes'];
    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const lines = [headers.map(escapeCsv).join(',')];

    for (const t of filtered) {
      const row = [
        t.txn_date,
        t.status,
        t.txn_type,
        t.direction,
        accountMap.get(t.account_id) ?? '',
        t.category_id ? categoryMap.get(t.category_id) ?? '' : 'Uncategorized',
        t.description,
        t.payment_method,
        paiseToInrNumber(t.amount_paise).toFixed(2),
        t.reference_number ?? '',
        t.notes ?? '',
      ];
      lines.push(row.map(escapeCsv).join(','));
    }

    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `paisaflow-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadReceipt = async (file: File | undefined) => {
    if (!file || !user || !inspectTxn) return;
    setUploadingReceipt(true);
    try {
      await uploadTransactionReceipt({ userId: user.id, transactionId: inspectTxn.id, file });
      await attachmentsQuery.refetch();
      pushToast({ variant: 'success', title: 'Receipt attached', description: file.name });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Upload failed',
        description: err instanceof Error ? err.message : 'Check Storage bucket setup.',
      });
    } finally {
      setUploadingReceipt(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ArrowLeftRight}
        title="Transaction Manager"
        subtitle={
          <>
            Posted cash ledger • {filtered.length} matching row(s) • Credits:{' '}
            <span className="font-semibold text-[#88F5E3] tabular-nums">
              {formatInr(postedFilteredSummary.credits, { showPaise })}
            </span>{' '}
            • Debits:{' '}
            <span className="font-semibold text-rose-300 tabular-nums">
              {formatInr(postedFilteredSummary.debits, { showPaise })}
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#88F5E3]/30 bg-[#021048]/60 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#021048]/90 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-[#88F5E3]" />
              Export Filtered CSV
            </button>
            <button
              type="button"
              onClick={() => setQuickAddOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Transaction
            </button>
          </div>
        }
      />

      {/* Filters Bar */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search description, reference, notes..."
              className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-xs outline-none focus:border-primary"
            />
          </div>

          <select
            aria-label="Filter by type"
            value={filterType}
            onChange={(e) => {
              setFilterType(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-input bg-background px-3 py-2 text-xs"
          >
            <option value="all">All Types</option>
            <option value="income">Income</option>
            <option value="expense">Expense</option>
            <option value="repayment">Repayment</option>
            <option value="transfer_in">Transfer In</option>
            <option value="transfer_out">Transfer Out</option>
            <option value="adjustment">Adjustment</option>
          </select>

          <select
            aria-label="Filter by account"
            value={filterAccountId}
            onChange={(e) => {
              setFilterAccountId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-input bg-background px-3 py-2 text-xs"
          >
            <option value="all">All Accounts</option>
            {baseData.accounts.map((acc) => (
              <option key={acc.account_id} value={acc.account_id}>
                {acc.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            value={filterCategoryId}
            onChange={(e) => {
              setFilterCategoryId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-input bg-background px-3 py-2 text-xs"
          >
            <option value="all">All Categories</option>
            <option value="uncategorized">Uncategorized</option>
            {baseData.categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort transactions"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-lg border border-input bg-background px-3 py-2 text-xs"
          >
            <option value="date_desc">Date: Newest First</option>
            <option value="date_asc">Date: Oldest First</option>
            <option value="amount_desc">Amount: Highest First</option>
            <option value="amount_asc">Amount: Lowest First</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">Date Range:</span>
            <input
              type="date"
              aria-label="Filter start date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-input bg-background px-2.5 py-1 text-xs"
            />
            <span className="text-muted-foreground">to</span>
            <input
              type="date"
              aria-label="Filter end date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-input bg-background px-2.5 py-1 text-xs"
            />
            {(startDate || endDate || search || filterType !== 'all' || filterAccountId !== 'all' || filterCategoryId !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setFilterType('all');
                  setFilterAccountId('all');
                  setFilterCategoryId('all');
                  setStartDate('');
                  setEndDate('');
                  setPage(1);
                }}
                className="text-xs font-medium text-primary hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={includeVoided}
              onChange={(e) => setIncludeVoided(e.target.checked)}
              className="h-3.5 w-3.5 accent-primary"
            />
            Show voided entries
          </label>
        </div>
      </div>

      {/* Transactions Table */}
      {txnsQuery.isLoading ? (
        <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />
      ) : pageRows.length === 0 ? (
        <EmptyState
          icon={<ArrowUpDown className="h-5 w-5" />}
          title="No transactions found"
          description="Add a transaction or adjust your search and date filters."
          action={
            <button
              type="button"
              onClick={() => setQuickAddOpen(true)}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
            >
              + Add Transaction
            </button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Description</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {pageRows.map((txn) => {
                const isVoided = txn.status === 'voided';
                return (
                  <tr key={txn.id} className={isVoided ? 'opacity-50' : 'hover:bg-muted/20'}>
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums">{txn.txn_date}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className={`font-medium ${isVoided ? 'line-through' : ''}`}>
                          {txn.description || txn.txn_type}
                        </span>
                        {isVoided && (
                          <span className="rounded bg-destructive/20 px-1.5 py-0.5 text-[10px] font-medium text-red-300">
                            VOIDED
                          </span>
                        )}
                      </div>
                      {txn.notes && <p className="text-[11px] text-muted-foreground truncate max-w-xs">{txn.notes}</p>}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {txn.category_id ? categoryMap.get(txn.category_id) ?? 'Uncategorized' : txn.txn_type}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {accountMap.get(txn.account_id) ?? 'Unknown'}
                    </td>
                    <td className="px-4 py-3 uppercase text-muted-foreground">{txn.payment_method}</td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${
                        isVoided
                          ? 'text-muted-foreground line-through'
                          : txn.direction === 'credit'
                          ? 'text-emerald-400'
                          : 'text-red-400'
                      }`}
                    >
                      {txn.direction === 'credit' ? '+' : '-'}
                      {formatInr(txn.amount_paise, { showPaise })}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Inspect Receipts & Audit History"
                          onClick={() => setInspectTxn(txn)}
                          className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                        {!isVoided && (
                          <>
                            <button
                              type="button"
                              title="Edit Metadata"
                              onClick={() => openEditModal(txn)}
                              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            {(txn.txn_type === 'income' || txn.txn_type === 'expense') && (
                              <button
                                type="button"
                                title="Duplicate Transaction"
                                onClick={() => setDupTarget(txn)}
                                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Void Transaction"
                              onClick={() => {
                                setVoidTarget(txn);
                                setVoidReason('');
                              }}
                              className="rounded p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-red-400"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs">
              <span className="text-muted-foreground">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-border px-2.5 py-1 hover:bg-muted disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded border border-border px-2.5 py-1 hover:bg-muted disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Add Modal */}
      <QuickAddTransactionModal
        open={quickAddOpen}
        onClose={() => {
          setQuickAddOpen(false);
          void txnsQuery.refetch();
        }}
        accounts={baseData.accounts}
        categories={baseData.categories}
      />

      {/* Edit Metadata Modal */}
      <Modal
        open={Boolean(editingTxn)}
        onClose={() => setEditingTxn(null)}
        title="Edit Transaction Details"
        description="Ledger amounts and accounts are immutable after posting; void and re-enter if an amount changed."
      >
        <form onSubmit={handleSaveEdit} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="edit-txn-desc" className="text-xs font-medium text-muted-foreground">
              Description *
            </label>
            <input
              id="edit-txn-desc"
              type="text"
              required
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-txn-cat" className="text-xs font-medium text-muted-foreground">
              Category
            </label>
            <select
              id="edit-txn-cat"
              value={editCatId}
              onChange={(e) => setEditCatId(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">Uncategorized</option>
              {baseData.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.kind})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-txn-ref" className="text-xs font-medium text-muted-foreground">
              Reference #
            </label>
            <input
              id="edit-txn-ref"
              type="text"
              value={editRef}
              onChange={(e) => setEditRef(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-txn-notes" className="text-xs font-medium text-muted-foreground">
              Notes
            </label>
            <textarea
              id="edit-txn-notes"
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingTxn(null)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
            >
              {savingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Void Reason Input Modal -> ConfirmDialog */}
      <Modal
        open={Boolean(voidTarget) && !voidConfirmOpen}
        onClose={() => setVoidTarget(null)}
        title="Void Transaction"
        description="Voiding preserves audit history while removing the entry from account balances and reports."
      >
        <div className="space-y-3.5">
          <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
            <p className="font-medium">{voidTarget?.description}</p>
            <p className="text-muted-foreground tabular-nums">
              {voidTarget ? formatInr(voidTarget.amount_paise, { showPaise }) : ''} • {voidTarget?.txn_date}
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="void-reason" className="text-xs font-medium text-muted-foreground">
              Reason for voiding * (minimum 3 characters)
            </label>
            <input
              id="void-reason"
              type="text"
              required
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="e.g. Entered twice by mistake"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setVoidTarget(null)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={voidReason.trim().length < 3}
              onClick={() => setVoidConfirmOpen(true)}
              className="rounded-lg bg-destructive px-4 py-2 text-xs font-semibold text-destructive-foreground disabled:opacity-40"
            >
              Review Void
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={voidConfirmOpen}
        onClose={() => setVoidConfirmOpen(false)}
        onConfirm={handleConfirmVoid}
        destructive
        loading={voiding}
        title="Confirm Voiding Transaction"
        description={`This will mark "${voidTarget?.description}" as VOIDED (Reason: "${voidReason}") and reverse any linked debt repayment, payout, or paired transfer leg.`}
        confirmLabel="Void Permanently"
      />

      <ConfirmDialog
        open={Boolean(dupTarget)}
        onClose={() => setDupTarget(null)}
        onConfirm={handleDuplicate}
        loading={duplicating}
        title="Duplicate Transaction"
        description={`Create a new posted ${dupTarget?.txn_type} entry for ${dupTarget ? formatInr(dupTarget.amount_paise, { showPaise }) : ''} on ${dupTarget?.txn_date}?`}
        confirmLabel="Duplicate Entry"
      />

      {/* Inspect Receipts & Audit History */}
      <Modal
        open={Boolean(inspectTxn)}
        onClose={() => setInspectTxn(null)}
        title="Transaction Audit & Receipts"
        description={inspectTxn ? `${inspectTxn.description} • ${inspectTxn.txn_date}` : undefined}
        maxWidthClass="max-w-xl"
      >
        {inspectTxn && (
          <div className="space-y-5 text-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-1.5">
                  <Paperclip className="h-3.5 w-3.5 text-primary" />
                  Receipts & Attachments
                </span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-muted">
                  <Upload className="h-3 w-3" />
                  {uploadingReceipt ? 'Uploading...' : 'Attach Receipt'}
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    disabled={uploadingReceipt}
                    onChange={(e) => void handleUploadReceipt(e.target.files?.[0])}
                  />
                </label>
              </div>
              {(attachmentsQuery.data ?? []).length === 0 ? (
                <p className="text-muted-foreground">No receipts attached yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {(attachmentsQuery.data ?? []).map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between rounded-lg border border-border px-3 py-2"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                        {att.file_name}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          const url = await getReceiptSignedUrl(att.storage_path);
                          window.open(url, '_blank', 'noopener,noreferrer');
                        }}
                        className="font-medium text-primary hover:underline"
                      >
                        View
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-border pt-4">
              <span className="font-semibold flex items-center gap-1.5">
                <History className="h-3.5 w-3.5 text-primary" />
                Audit Trail
              </span>
              {(auditQuery.data ?? []).length === 0 ? (
                <p className="text-muted-foreground">No audit events recorded for this entry.</p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {(auditQuery.data ?? []).map((log) => (
                    <div key={log.id} className="rounded-lg border border-border bg-muted/20 p-2.5">
                      <div className="flex justify-between font-medium">
                        <span className="uppercase text-primary">{log.action}</span>
                        <span className="text-muted-foreground">{log.created_at.slice(0, 19).replace('T', ' ')}</span>
                      </div>
                      {log.reason && <p className="mt-1 text-muted-foreground">{log.reason}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

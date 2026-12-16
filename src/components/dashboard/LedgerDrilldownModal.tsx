import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpDown, Search } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatInr } from '@/domain/finance';
import type { CategoryRow, TransactionRow } from '@/types/database';

interface LedgerDrilldownModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  transactions: TransactionRow[];
  categories: CategoryRow[];
  showPaise: boolean;
}

export function LedgerDrilldownModal({
  open,
  onClose,
  title,
  subtitle,
  transactions,
  categories,
  showPaise,
}: LedgerDrilldownModalProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'amount_desc'>('date_desc');

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? transactions.filter((t) => {
          const catName = t.category_id ? categoryMap.get(t.category_id) ?? '' : '';
          return (
            t.description.toLowerCase().includes(q) ||
            catName.toLowerCase().includes(q) ||
            (t.notes ?? '').toLowerCase().includes(q)
          );
        })
      : transactions;

    return [...list].sort((a, b) => {
      if (sortBy === 'amount_desc') return b.amount_paise - a.amount_paise;
      return b.txn_date.localeCompare(a.txn_date) || b.created_at.localeCompare(a.created_at);
    });
  }, [transactions, search, sortBy, categoryMap]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={subtitle}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description, category, or notes..."
              className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-xs outline-none focus:border-primary"
            />
          </div>
          <button
            type="button"
            onClick={() => setSortBy((prev) => (prev === 'date_desc' ? 'amount_desc' : 'date_desc'))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-muted"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            {sortBy === 'date_desc' ? 'Newest First' : 'Highest Amount'}
          </button>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="h-5 w-5" />}
            title="No matching transactions"
            description="No posted ledger records match this filter."
          />
        ) : (
          <div className="max-h-96 overflow-y-auto divide-y divide-border rounded-lg border border-border">
            {filtered.map((txn) => (
              <div key={txn.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate font-medium">{txn.description || txn.txn_type}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {txn.txn_date} • {txn.category_id ? categoryMap.get(txn.category_id) ?? 'Uncategorized' : txn.txn_type} •{' '}
                    {txn.payment_method.toUpperCase()}
                  </p>
                </div>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    txn.direction === 'credit' ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {txn.direction === 'credit' ? '+' : '-'}
                  {formatInr(txn.amount_paise, { showPaise })}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Showing {filtered.length} posted entry(ies)</span>
          <Link to="/transactions" onClick={onClose} className="font-medium text-primary hover:underline">
            Open full Transaction Manager →
          </Link>
        </div>
      </div>
    </Modal>
  );
}

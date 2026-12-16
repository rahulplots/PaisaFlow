import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeftRight, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { formatInr, getLocalDateString, parseInrToPaise } from '@/domain/finance';
import { createInternalTransfer, createTransaction } from '@/services/supabase/financeService';
import { useToast } from '@/contexts/ToastContext';
import { useAuth } from '@/contexts/AuthContext';
import { useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import type { AccountBalanceViewRow, CategoryRow, PaymentMethod } from '@/types/database';

type QuickMode = 'expense' | 'income' | 'transfer';

interface QuickAddTransactionModalProps {
  open: boolean;
  onClose: () => void;
  accounts: AccountBalanceViewRow[];
  categories: CategoryRow[];
  initialMode?: QuickMode;
}

export function QuickAddTransactionModal({
  open,
  onClose,
  accounts,
  categories,
  initialMode = 'expense',
}: QuickAddTransactionModalProps) {
  const { profile } = useAuth();
  const { pushToast } = useToast();
  const invalidateFinance = useInvalidateFinanceQueries();
  const timeZone = profile?.timezone ?? 'Asia/Kolkata';

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.is_archived),
    [accounts]
  );

  const defaultAccountId =
    activeAccounts.find((a) => a.is_default)?.account_id ?? activeAccounts[0]?.account_id ?? '';

  const [mode, setMode] = useState<QuickMode>(initialMode);
  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState(defaultAccountId);
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [txnDate, setTxnDate] = useState(() => getLocalDateString(new Date(), timeZone));
  const [description, setDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');
  const [notes, setNotes] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const filteredCategories = useMemo(() => {
    if (mode === 'transfer') return [];
    return categories.filter((c) => c.kind === mode && !c.is_archived);
  }, [categories, mode]);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setAccountId(defaultAccountId);
    const altAccount = activeAccounts.find((a) => a.account_id !== defaultAccountId);
    setToAccountId(altAccount?.account_id ?? '');
    setTxnDate(getLocalDateString(new Date(), timeZone));
    setErrorMessage(null);
  }, [open, initialMode, defaultAccountId, activeAccounts, timeZone]);

  useEffect(() => {
    if (mode !== 'transfer') {
      setCategoryId(filteredCategories[0]?.id ?? '');
    }
  }, [mode, filteredCategories]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    let amountPaise: number;
    try {
      amountPaise = parseInrToPaise(amountText, { allowNegative: false, allowZero: false });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Enter a valid INR amount.');
      return;
    }

    if (!accountId) {
      setErrorMessage('Create or select an account first.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'transfer') {
        if (!toAccountId || toAccountId === accountId) {
          throw new Error('Select a different destination account.');
        }
        await createInternalTransfer({
          fromAccountId: accountId,
          toAccountId,
          amountPaise,
          txnDate,
          description: description.trim() || 'Internal Transfer',
          notes: notes.trim() || null,
        });
        pushToast({
          variant: 'success',
          title: 'Internal transfer recorded',
          description: `${formatInr(amountPaise)} moved between accounts.`,
        });
      } else {
        const selectedCategory = filteredCategories.find((c) => c.id === categoryId);
        const resolvedDescription =
          description.trim() || selectedCategory?.name || (mode === 'income' ? 'Income' : 'Expense');

        await createTransaction({
          accountId,
          categoryId: categoryId || null,
          txnType: mode,
          direction: mode === 'income' ? 'credit' : 'debit',
          amountPaise,
          txnDate,
          description: resolvedDescription,
          paymentMethod,
          notes: notes.trim() || null,
          referenceNumber: referenceNumber.trim() || null,
        });

        pushToast({
          variant: 'success',
          title: mode === 'income' ? 'Income posted' : 'Expense posted',
          description: `${formatInr(amountPaise)} — ${resolvedDescription}`,
        });
      }

      await invalidateFinance();
      setAmountText('');
      setDescription('');
      setNotes('');
      setReferenceNumber('');
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Quick Add Transaction"
      description="Post an actual cash transaction or internal transfer directly to your ledger."
    >
      <div className="space-y-4">
        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => setMode('expense')}
            className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-medium transition ${
              mode === 'expense'
                ? 'bg-card text-red-400 shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Expense
          </button>
          <button
            type="button"
            onClick={() => setMode('income')}
            className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-medium transition ${
              mode === 'income'
                ? 'bg-card text-emerald-400 shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <ArrowDownLeft className="h-3.5 w-3.5" />
            Income
          </button>
          <button
            type="button"
            onClick={() => setMode('transfer')}
            className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-medium transition ${
              mode === 'transfer'
                ? 'bg-card text-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Transfer
          </button>
        </div>

        {errorMessage && (
          <div role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-red-300">
            {errorMessage}
          </div>
        )}

        {activeAccounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            You do not have an active account yet. Complete onboarding or add an account in Accounts first.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="quick-amount" className="text-xs font-medium text-muted-foreground">
                  Amount (₹) *
                </label>
                <input
                  id="quick-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  placeholder="0.00"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base font-semibold tabular-nums outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="quick-date" className="text-xs font-medium text-muted-foreground">
                  Date *
                </label>
                <input
                  id="quick-date"
                  type="date"
                  required
                  value={txnDate}
                  onChange={(e) => setTxnDate(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="quick-account" className="text-xs font-medium text-muted-foreground">
                  {mode === 'transfer' ? 'From Account *' : 'Account *'}
                </label>
                <select
                  id="quick-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                >
                  {activeAccounts.map((acc) => (
                    <option key={acc.account_id} value={acc.account_id}>
                      {acc.name} ({formatInr(acc.current_balance_paise)})
                    </option>
                  ))}
                </select>
              </div>

              {mode === 'transfer' ? (
                <div className="space-y-1">
                  <label htmlFor="quick-to-account" className="text-xs font-medium text-muted-foreground">
                    To Account *
                  </label>
                  <select
                    id="quick-to-account"
                    value={toAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                  >
                    <option value="">Select destination</option>
                    {activeAccounts
                      .filter((a) => a.account_id !== accountId)
                      .map((acc) => (
                        <option key={acc.account_id} value={acc.account_id}>
                          {acc.name} ({formatInr(acc.current_balance_paise)})
                        </option>
                      ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label htmlFor="quick-category" className="text-xs font-medium text-muted-foreground">
                    Category
                  </label>
                  <select
                    id="quick-category"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                  >
                    {filteredCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="quick-desc" className="text-xs font-medium text-muted-foreground">
                  Description *
                </label>
                <input
                  id="quick-desc"
                  type="text"
                  required
                  placeholder={mode === 'expense' ? 'e.g. Petrol refill' : mode === 'income' ? 'e.g. Tip / Payout' : 'e.g. ATM withdrawal'}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </div>

              {mode !== 'transfer' && (
                <div className="space-y-1">
                  <label htmlFor="quick-method" className="text-xs font-medium text-muted-foreground">
                    Payment Method
                  </label>
                  <select
                    id="quick-method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                  >
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cash">Cash</option>
                    <option value="debit_card">Debit Card</option>
                    <option value="auto_debit">Auto Debit</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="quick-ref" className="text-xs font-medium text-muted-foreground">
                  Reference # (Optional)
                </label>
                <input
                  id="quick-ref"
                  type="text"
                  placeholder="UTR / Receipt #"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="quick-notes" className="text-xs font-medium text-muted-foreground">
                  Notes (Optional)
                </label>
                <input
                  id="quick-notes"
                  type="text"
                  placeholder="Extra details"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? 'Saving...' : mode === 'transfer' ? 'Post Transfer' : 'Post Transaction'}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

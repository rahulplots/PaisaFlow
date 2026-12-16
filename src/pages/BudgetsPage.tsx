import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Plus, Receipt, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import {
  addPaise,
  formatInr,
  getLocalDateString,
  getMonthBounds,
  getWeekBounds,
  isDateInRange,
  parseInrToPaise,
  subtractPaise,
} from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import {
  createBudgetWithAllocations,
  deleteBudget,
  fetchBudgetCategories,
  fetchBudgets,
} from '@/services/supabase/modulesService';
import type { BudgetRow } from '@/types/database';

export function BudgetsPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;

  const budgetsQuery = useQuery({
    queryKey: ['finance', 'budgets'],
    queryFn: fetchBudgets,
    enabled: Boolean(user),
  });

  const budgetCategoriesQuery = useQuery({
    queryKey: ['finance', 'budget_categories'],
    queryFn: fetchBudgetCategories,
    enabled: Boolean(user),
  });

  const expenseCategories = useMemo(
    () => data.categories.filter((c) => c.kind === 'expense' && !c.is_archived),
    [data.categories]
  );

  const [modalOpen, setModalOpen] = useState(false);
  const defaultWeek = getWeekBounds(todayDate, preferences.weekStartDay);
  const [name, setName] = useState('Weekly Essentials Budget');
  const [periodType, setPeriodType] = useState<BudgetRow['period_type']>('weekly');
  const [startDate, setStartDate] = useState(defaultWeek.start);
  const [endDate, setEndDate] = useState(defaultWeek.end);
  const [totalLimitInr, setTotalLimitInr] = useState('');
  const [thresholdPct, setThresholdPct] = useState('80');
  const [catLimitsInr, setCatLimitsInr] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<BudgetRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const applyPeriodTemplate = (nextType: BudgetRow['period_type']) => {
    setPeriodType(nextType);
    if (nextType === 'weekly') {
      const b = getWeekBounds(todayDate, preferences.weekStartDay);
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (nextType === 'monthly') {
      const b = getMonthBounds(todayDate);
      setStartDate(b.start);
      setEndDate(b.end);
    }
  };

  const handleCreateBudget = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    let totalLimitPaise: number;
    const allocations: Array<{ categoryId: string; allocatedPaise: number }> = [];
    try {
      totalLimitPaise = parseInrToPaise(totalLimitInr, { allowNegative: false, allowZero: false });
      for (const [categoryId, text] of Object.entries(catLimitsInr)) {
        if (!text.trim()) continue;
        allocations.push({
          categoryId,
          allocatedPaise: parseInrToPaise(text, { allowNegative: false, allowZero: true }),
        });
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid budget amount',
        description: err instanceof Error ? err.message : 'Check numeric inputs.',
      });
      return;
    }

    setSaving(true);
    try {
      await createBudgetWithAllocations({
        userId: user.id,
        budget: {
          name,
          periodType,
          startDate,
          endDate,
          totalLimitPaise,
          alertThresholdPct: Math.min(100, Math.max(1, Number(thresholdPct) || 80)),
        },
        allocations,
      });
      await budgetsQuery.refetch();
      await budgetCategoriesQuery.refetch();
      await invalidateFinance();
      setModalOpen(false);
      setTotalLimitInr('');
      setCatLimitsInr({});
      pushToast({ variant: 'success', title: 'Budget created' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to create budget',
        description: err instanceof Error ? err.message : 'Check dates and amounts.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!user || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteBudget(user.id, deleteTarget.id);
      await budgetsQuery.refetch();
      await budgetCategoriesQuery.refetch();
      setDeleteTarget(null);
      pushToast({ variant: 'info', title: 'Budget deleted' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Budgets & Envelopes</h1>
          <p className="text-xs text-muted-foreground">
            Compare planned weekly/monthly limits against real posted expenses with threshold alerts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          New Budget
        </button>
      </div>

      {(budgetsQuery.data ?? []).length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-5 w-5" />}
          title="No budgets configured"
          description="Set a weekly fuel/food limit or monthly essential spending budget to receive early overspend warnings."
          action={
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
            >
              + Create Budget
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {(budgetsQuery.data ?? []).map((budget) => {
            const catAllocs = (budgetCategoriesQuery.data ?? []).filter(
              (bc) => bc.budget_id === budget.id
            );

            // Actual posted expenses inside budget date window
            const matchingExpenses = data.transactions.filter(
              (t) =>
                t.status === 'posted' &&
                t.txn_type === 'expense' &&
                isDateInRange(t.txn_date, budget.start_date, budget.end_date)
            );

            const scopedExpenses =
              catAllocs.length > 0
                ? matchingExpenses.filter((t) =>
                    catAllocs.some((bc) => bc.category_id === t.category_id)
                  )
                : matchingExpenses;

            const actualSpentPaise = scopedExpenses.reduce(
              (acc, t) => addPaise(acc, t.amount_paise),
              0
            );
            const remainingPaise = subtractPaise(budget.total_limit_paise, actualSpentPaise);
            const usagePct = Math.round((actualSpentPaise / budget.total_limit_paise) * 100);
            const isExceeded = actualSpentPaise > budget.total_limit_paise;
            const isNearLimit = !isExceeded && usagePct >= budget.alert_threshold_pct;

            return (
              <div key={budget.id} className="rounded-xl border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">{budget.name}</h2>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                        {budget.period_type.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {budget.start_date} to {budget.end_date} • Alert at {budget.alert_threshold_pct}%
                    </p>
                  </div>

                  <button
                    type="button"
                    title="Delete budget"
                    onClick={() => setDeleteTarget(budget)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {(isExceeded || isNearLimit) && (
                  <div
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                      isExceeded
                        ? 'border-destructive/50 bg-destructive/10 text-red-300'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    }`}
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      {isExceeded
                        ? `Budget exceeded by ${formatInr(Math.abs(remainingPaise), { showPaise })} (${usagePct}% used).`
                        : `Approaching limit: ${usagePct}% of budget used.`}
                    </span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                    <div>
                      <span className="text-muted-foreground">Planned: </span>
                      <strong>{formatInr(budget.total_limit_paise, { showPaise })}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Spent: </span>
                      <strong className={isExceeded ? 'text-red-400' : ''}>
                        {formatInr(actualSpentPaise, { showPaise })}
                      </strong>
                    </div>
                    <div className="text-right">
                      <span className="text-muted-foreground">Remaining: </span>
                      <strong className={remainingPaise < 0 ? 'text-red-400' : 'text-emerald-400'}>
                        {formatInr(remainingPaise, { showPaise })}
                      </strong>
                    </div>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full transition-all ${
                        isExceeded ? 'bg-red-500' : isNearLimit ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, usagePct)}%` }}
                    />
                  </div>
                </div>

                {catAllocs.length > 0 && (
                  <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-3">
                    {catAllocs.map((bc) => {
                      const catName =
                        data.categories.find((c) => c.id === bc.category_id)?.name ?? 'Category';
                      const catSpent = matchingExpenses
                        .filter((t) => t.category_id === bc.category_id)
                        .reduce((acc, t) => addPaise(acc, t.amount_paise), 0);
                      const catPct =
                        bc.allocated_paise > 0
                          ? Math.min(100, Math.round((catSpent / bc.allocated_paise) * 100))
                          : 0;

                      return (
                        <div key={bc.id} className="rounded-lg border border-border bg-muted/20 p-2.5 text-[11px]">
                          <div className="flex justify-between font-medium">
                            <span>{catName}</span>
                            <span className="tabular-nums">
                              {formatInr(catSpent, { showPaise })} / {formatInr(bc.allocated_paise, { showPaise })}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full ${catSpent > bc.allocated_paise ? 'bg-red-500' : 'bg-primary'}`}
                              style={{ width: `${catPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Budget Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create Budget"
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleCreateBudget} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Budget Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Period Type</label>
              <select
                value={periodType}
                onChange={(e) => applyPeriodTemplate(e.target.value as BudgetRow['period_type'])}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="custom_envelope">Custom Envelope</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Start Date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">End Date</label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Total Limit (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={totalLimitInr}
                onChange={(e) => setTotalLimitInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Warn at (%)</label>
              <input
                type="number"
                min="1"
                max="100"
                value={thresholdPct}
                onChange={(e) => setThresholdPct(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-xs font-medium text-muted-foreground">
              Optional Category Limits (leave blank to track all expenses):
            </p>
            <div className="grid gap-2 max-h-48 overflow-y-auto sm:grid-cols-2 pr-1">
              {expenseCategories.map((cat) => (
                <div key={cat.id} className="flex items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5 text-xs">
                  <span className="truncate">{cat.name}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="₹0"
                    value={catLimitsInr[cat.id] ?? ''}
                    onChange={(e) =>
                      setCatLimitsInr((prev) => ({ ...prev, [cat.id]: e.target.value }))
                    }
                    className="w-24 rounded border border-input bg-background px-2 py-1 text-right text-xs tabular-nums"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              {saving ? 'Saving...' : 'Create Budget'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        destructive
        loading={deleting}
        title="Delete Budget"
        description={`Delete budget "${deleteTarget?.name}"? Underlying posted transactions remain untouched.`}
        confirmLabel="Delete Budget"
      />
    </div>
  );
}

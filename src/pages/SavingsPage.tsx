import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownCircle, ArrowUpCircle, PiggyBank, Plus, Shield } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import { addPaise, formatInr, getLocalDateString, parseInrToPaise } from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import {
  createSavingsGoal,
  fetchSavingsContributions,
  recordSavingsContribution,
  toggleSavingsReserve,
} from '@/services/supabase/modulesService';
import type { SavingsGoalRow } from '@/types/database';

export function SavingsPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;

  const contribQuery = useQuery({
    queryKey: ['finance', 'savings_contributions'],
    queryFn: fetchSavingsContributions,
    enabled: Boolean(user),
  });

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [goalType, setGoalType] = useState<SavingsGoalRow['goal_type']>('emergency_fund');
  const [targetInr, setTargetInr] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [reserveSafe, setReserveSafe] = useState(true);
  const [creatingGoal, setCreatingGoal] = useState(false);

  const [contribGoal, setContribGoal] = useState<SavingsGoalRow | null>(null);
  const [contribType, setContribType] = useState<'deposit' | 'withdrawal' | 'allocation'>('allocation');
  const [contribInr, setContribInr] = useState('');
  const [contribDate, setContribDate] = useState(todayDate);
  const [contribNotes, setContribNotes] = useState('');
  const [savingContrib, setSavingContrib] = useState(false);

  const totalSavedPaise = useMemo(
    () => data.savingsGoals.reduce((acc, g) => addPaise(acc, g.current_amount_paise), 0),
    [data.savingsGoals]
  );

  const handleCreateGoal = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    let targetPaise: number;
    try {
      targetPaise = parseInrToPaise(targetInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid target amount',
        description: err instanceof Error ? err.message : 'Enter a valid amount.',
      });
      return;
    }

    setCreatingGoal(true);
    try {
      await createSavingsGoal(user.id, {
        name,
        goalType,
        targetAmountPaise: targetPaise,
        targetDate: targetDate || null,
        reserveFromSafeToSpend: reserveSafe,
        priority: 1,
      });
      await invalidateFinance();
      setGoalModalOpen(false);
      setName('');
      setTargetInr('');
      setTargetDate('');
      pushToast({ variant: 'success', title: 'Savings goal created' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Could not create goal',
        description: err instanceof Error ? err.message : 'Unexpected error.',
      });
    } finally {
      setCreatingGoal(false);
    }
  };

  const handleContribution = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !contribGoal) return;

    let amountPaise: number;
    try {
      amountPaise = parseInrToPaise(contribInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid contribution amount',
        description: err instanceof Error ? err.message : 'Enter a valid amount.',
      });
      return;
    }

    setSavingContrib(true);
    try {
      await recordSavingsContribution({
        userId: user.id,
        goal: contribGoal,
        contributionType: contribType,
        amountPaise,
        contributionDate: contribDate,
        notes: contribNotes,
      });
      await invalidateFinance();
      await contribQuery.refetch();
      setContribGoal(null);
      setContribInr('');
      setContribNotes('');
      pushToast({ variant: 'success', title: 'Savings goal updated' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to update goal',
        description: err instanceof Error ? err.message : 'Check withdrawal limit.',
      });
    } finally {
      setSavingContrib(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Savings Goals & Emergency Fund</h1>
          <p className="text-xs text-muted-foreground">
            Total allocated savings:{' '}
            <strong className="text-emerald-400 tabular-nums">
              {formatInr(totalSavedPaise, { showPaise })}
            </strong>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setGoalModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          New Savings Goal
        </button>
      </div>

      {data.savingsGoals.length === 0 ? (
        <EmptyState
          icon={<PiggyBank className="h-5 w-5" />}
          title="No savings goals yet"
          description="Create an Emergency Fund or Bike Maintenance buffer to ring-fence savings from daily spending."
          action={
            <button
              type="button"
              onClick={() => setGoalModalOpen(true)}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
            >
              + New Savings Goal
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.savingsGoals.map((goal) => {
            const pct = Math.min(
              100,
              Math.round((goal.current_amount_paise / goal.target_amount_paise) * 100)
            );
            return (
              <div key={goal.id} className="rounded-xl border border-border bg-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">{goal.name}</h2>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                        {goal.goal_type.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {goal.target_date ? `Target Date: ${goal.target_date} • ` : ''}
                      Status: {goal.status}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setContribGoal(goal);
                      setContribType('allocation');
                      setContribInr('');
                      setContribDate(todayDate);
                      setContribNotes('');
                    }}
                    className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                  >
                    + Add / Withdraw
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="font-semibold text-emerald-400">
                      {formatInr(goal.current_amount_paise, { showPaise })} ({pct}%)
                    </span>
                    <span className="text-muted-foreground">
                      Goal: {formatInr(goal.target_amount_paise, { showPaise })}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                <label className="flex items-center gap-2 border-t border-border pt-3 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={goal.reserve_from_safe_to_spend}
                    onChange={async (e) => {
                      if (!user) return;
                      await toggleSavingsReserve(user.id, goal.id, e.target.checked);
                      await invalidateFinance();
                      pushToast({
                        variant: 'info',
                        title: e.target.checked
                          ? 'Reserved from Safe-to-Spend'
                          : 'Released from Safe-to-Spend',
                      });
                    }}
                    className="h-4 w-4 accent-primary"
                  />
                  <Shield className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Reserve current amount from Safe-to-Spend</span>
                </label>
              </div>
            );
          })}
        </div>
      )}

      {/* Contribution History */}
      {(contribQuery.data ?? []).length > 0 && (
        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Recent Savings Activity</h2>
          <div className="divide-y divide-border text-xs">
            {(contribQuery.data ?? []).slice(0, 12).map((c) => {
              const goalName =
                data.savingsGoals.find((g) => g.id === c.savings_goal_id)?.name ?? 'Savings Goal';
              const isWithdrawal = c.contribution_type === 'withdrawal';
              return (
                <div key={c.id} className="flex items-center justify-between py-2.5">
                  <div className="flex items-center gap-2">
                    {isWithdrawal ? (
                      <ArrowUpCircle className="h-4 w-4 text-red-400" />
                    ) : (
                      <ArrowDownCircle className="h-4 w-4 text-emerald-400" />
                    )}
                    <div>
                      <p className="font-medium">
                        {goalName} • {c.contribution_type}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {c.contribution_date} {c.notes ? `• ${c.notes}` : ''}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`font-semibold tabular-nums ${
                      isWithdrawal ? 'text-red-400' : 'text-emerald-400'
                    }`}
                  >
                    {isWithdrawal ? '-' : '+'}
                    {formatInr(c.amount_paise, { showPaise })}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Create Goal Modal */}
      <Modal open={goalModalOpen} onClose={() => setGoalModalOpen(false)} title="New Savings Goal">
        <form onSubmit={handleCreateGoal} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Goal Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Emergency Fund"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Type</label>
              <select
                value={goalType}
                onChange={(e) => setGoalType(e.target.value as SavingsGoalRow['goal_type'])}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="emergency_fund">Emergency Fund</option>
                <option value="bike_maintenance">Bike Maintenance</option>
                <option value="debt_buffer">Debt Buffer</option>
                <option value="general">General Goal</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Target Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={targetInr}
                onChange={(e) => setTargetInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Target Date (Optional)</label>
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={reserveSafe}
              onChange={(e) => setReserveSafe(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Reserve accumulated savings from Safe-to-Spend
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setGoalModalOpen(false)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={creatingGoal} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              {creatingGoal ? 'Saving...' : 'Create Goal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Contribution Modal */}
      <Modal
        open={Boolean(contribGoal)}
        onClose={() => setContribGoal(null)}
        title={`Update Goal: ${contribGoal?.name ?? ''}`}
      >
        <form onSubmit={handleContribution} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Action</label>
              <select
                value={contribType}
                onChange={(e) => setContribType(e.target.value as typeof contribType)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="allocation">Allocate (+)</option>
                <option value="deposit">Deposit (+)</option>
                <option value="withdrawal">Withdraw (-)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={contribInr}
                onChange={(e) => setContribInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Date</label>
              <input
                type="date"
                required
                value={contribDate}
                onChange={(e) => setContribDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Notes</label>
            <input
              type="text"
              value={contribNotes}
              onChange={(e) => setContribNotes(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setContribGoal(null)} className="rounded-lg border border-border px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={savingContrib} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">
              {savingContrib ? 'Saving...' : 'Save Entry'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Bell,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Pause,
  Play,
  Plus,
  Repeat,
  Settings,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import {
  addPaise,
  buildFinancialCalendarEvents,
  evaluateAutomationAlerts,
  formatInr,
  getLocalDateString,
  getMonthBounds,
  paiseToInrNumber,
  parseInrToPaise,
} from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import {
  createRecurringRule,
  createReminder,
  deleteRecurringRule,
  executeRecurringRuleNow,
  fetchAllReminders,
  fetchBudgets,
  fetchRecurringRules,
  toggleRecurringRuleActive,
  updateReminder,
  updateReminderStatus,
} from '@/services/supabase/modulesService';
import type { RecurringRuleRow, ReminderRow } from '@/types/database';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function shiftMonthAnchor(anchorDate: string, deltaMonths: number): string {
  const [y, m] = anchorDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return dt.toISOString().slice(0, 10);
}

export function CalendarPage() {
  const { user, profile } = useAuth();
  const { preferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();

  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayDate = getLocalDateString(new Date(), timeZone);
  const showPaise = preferences.showPaise;

  const [monthAnchor, setMonthAnchor] = useState(getMonthBounds(todayDate).start);
  const [selectedDate, setSelectedDate] = useState(todayDate);
  const [showFullMonthList, setShowFullMonthList] = useState(true);

  // Reminder modal state
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState<ReminderRow | null>(null);
  const [remTitle, setRemTitle] = useState('');
  const [remType, setRemType] = useState<ReminderRow['reminder_type']>('custom');
  const [remDate, setRemDate] = useState(todayDate);
  const [remTime, setRemTime] = useState('09:00');
  const [remAmountInr, setRemAmountInr] = useState('');
  const [remNotes, setRemNotes] = useState('');
  const [savingRem, setSavingRem] = useState(false);

  // Recurring rule modal state
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [ruleTitle, setRuleTitle] = useState('');
  const [ruleTxnType, setRuleTxnType] = useState<RecurringRuleRow['txn_type']>('expense');
  const [ruleAccountId, setRuleAccountId] = useState('');
  const [ruleCategoryId, setRuleCategoryId] = useState('');
  const [ruleAmountInr, setRuleAmountInr] = useState('');
  const [ruleFrequency, setRuleFrequency] = useState<RecurringRuleRow['frequency']>('monthly');
  const [ruleInterval, setRuleInterval] = useState('1');
  const [ruleNextDate, setRuleNextDate] = useState(todayDate);
  const [ruleEndDate, setRuleEndDate] = useState('');
  const [ruleAutoRem, setRuleAutoRem] = useState(true);
  const [savingRule, setSavingRule] = useState(false);
  const [executingRuleId, setExecutingRuleId] = useState<string | null>(null);
  const [deleteRuleTarget, setDeleteRuleTarget] = useState<RecurringRuleRow | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);

  const remindersQuery = useQuery({
    queryKey: ['finance', 'all_reminders'],
    queryFn: fetchAllReminders,
    enabled: Boolean(user),
  });

  const recurringQuery = useQuery({
    queryKey: ['finance', 'recurring_rules'],
    queryFn: fetchRecurringRules,
    enabled: Boolean(user),
  });

  const budgetsQuery = useQuery({
    queryKey: ['finance', 'budgets'],
    queryFn: fetchBudgets,
    enabled: Boolean(user),
  });

  const activeAccounts = useMemo(
    () => data.accounts.filter((a) => !a.is_archived),
    [data.accounts]
  );

  const actualCashBalancePaise = useMemo(
    () => activeAccounts.reduce((acc, a) => addPaise(acc, a.current_balance_paise), 0),
    [activeAccounts]
  );

  const monthBounds = useMemo(() => getMonthBounds(monthAnchor), [monthAnchor]);

  const calendarEvents = useMemo(
    () =>
      buildFinancialCalendarEvents({
        startDate: monthBounds.start,
        endDate: monthBounds.end,
        reminders: remindersQuery.data ?? [],
        liabilities: data.liabilities,
        commitments: data.commitments,
        salaryPeriods: data.salaryPeriods,
        dailyEarnings: data.dailyEarnings,
        payoutRecords: data.payoutRecords,
        recurringRules: recurringQuery.data ?? [],
        timeZone,
      }),
    [
      monthBounds.start,
      monthBounds.end,
      remindersQuery.data,
      data.liabilities,
      data.commitments,
      data.salaryPeriods,
      data.dailyEarnings,
      data.payoutRecords,
      recurringQuery.data,
      timeZone,
    ]
  );

  const automationAlerts = useMemo(
    () =>
      evaluateAutomationAlerts({
        todayDate,
        actualCashBalancePaise,
        transactions: data.transactions,
        commitments: data.commitments,
        salaryPeriods: data.salaryPeriods,
        budgets: budgetsQuery.data ?? [],
        settings: preferences.reminderSettings,
      }),
    [
      todayDate,
      actualCashBalancePaise,
      data.transactions,
      data.commitments,
      data.salaryPeriods,
      budgetsQuery.data,
      preferences.reminderSettings,
    ]
  );

  // Build Monday-first month grid cells
  const calendarCells = useMemo(() => {
    const [y, m] = monthBounds.start.split('-').map(Number);
    const firstUtcDay = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
    const mondayOffset = (firstUtcDay + 6) % 7;
    const totalDays = Number(monthBounds.end.slice(8, 10));

    const cells: Array<{ date: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < mondayOffset; i++) {
      cells.push({ date: null, dayNum: null });
    }
    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${monthBounds.start.slice(0, 8)}${String(d).padStart(2, '0')}`;
      cells.push({ date: dateStr, dayNum: d });
    }
    return cells;
  }, [monthBounds]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, typeof calendarEvents>();
    for (const ev of calendarEvents) {
      const list = map.get(ev.date) ?? [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [calendarEvents]);

  const displayedEvents = useMemo(
    () => (showFullMonthList ? calendarEvents : eventsByDate.get(selectedDate) ?? []),
    [showFullMonthList, calendarEvents, eventsByDate, selectedDate]
  );

  const openNewReminder = (dateStr = selectedDate) => {
    setEditingReminder(null);
    setRemTitle('');
    setRemType('custom');
    setRemDate(dateStr);
    setRemTime('09:00');
    setRemAmountInr('');
    setRemNotes('');
    setReminderModalOpen(true);
  };

  const openEditReminder = (rem: ReminderRow) => {
    setEditingReminder(rem);
    setRemTitle(rem.title);
    setRemType(rem.reminder_type);
    setRemDate(rem.due_at.slice(0, 10));
    setRemTime(rem.due_at.slice(11, 16) || '09:00');
    setRemAmountInr(rem.amount_paise !== null ? paiseToInrNumber(rem.amount_paise).toFixed(2) : '');
    setRemNotes(rem.notes ?? '');
    setReminderModalOpen(true);
  };

  const handleSaveReminder = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    let amountPaise: number | null = null;
    try {
      if (remAmountInr.trim()) {
        amountPaise = parseInrToPaise(remAmountInr, { allowNegative: false, allowZero: true });
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid amount',
        description: err instanceof Error ? err.message : 'Check amount.',
      });
      return;
    }

    setSavingRem(true);
    try {
      const payload = {
        title: remTitle,
        reminderType: remType,
        dueDate: remDate,
        dueTime: remTime,
        amountPaise,
        notes: remNotes,
      };
      if (editingReminder) {
        await updateReminder(user.id, editingReminder.id, payload);
        pushToast({ variant: 'success', title: 'Reminder updated' });
      } else {
        await createReminder(user.id, payload);
        pushToast({ variant: 'success', title: 'Reminder created' });
      }
      await Promise.all([remindersQuery.refetch(), invalidateFinance()]);
      setReminderModalOpen(false);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save reminder.',
      });
    } finally {
      setSavingRem(false);
    }
  };

  const handleReminderAction = async (
    reminderId: string,
    status: ReminderRow['status'],
    snoozeDays = 0
  ) => {
    if (!user) return;
    try {
      await updateReminderStatus(user.id, reminderId, status, snoozeDays);
      await Promise.all([remindersQuery.refetch(), invalidateFinance()]);
      pushToast({
        variant: 'success',
        title: snoozeDays > 0 ? `Snoozed +${snoozeDays} day(s)` : `Reminder marked ${status}`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Unable to update reminder.',
      });
    }
  };

  const openNewRuleModal = () => {
    const defaultAcc = activeAccounts.find((a) => a.is_default) ?? activeAccounts[0];
    setRuleTitle('');
    setRuleTxnType('expense');
    setRuleAccountId(defaultAcc?.account_id ?? '');
    setRuleCategoryId('');
    setRuleAmountInr('');
    setRuleFrequency('monthly');
    setRuleInterval('1');
    setRuleNextDate(selectedDate);
    setRuleEndDate('');
    setRuleAutoRem(true);
    setRuleModalOpen(true);
  };

  const handleCreateRule = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    let amountPaise: number;
    try {
      amountPaise = parseInrToPaise(ruleAmountInr, { allowNegative: false, allowZero: false });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid amount',
        description: err instanceof Error ? err.message : 'Enter positive INR amount.',
      });
      return;
    }

    setSavingRule(true);
    try {
      await createRecurringRule(user.id, {
        title: ruleTitle,
        txnType: ruleTxnType,
        accountId: ruleAccountId,
        categoryId: ruleCategoryId || null,
        amountPaise,
        frequency: ruleFrequency,
        intervalCount: Number(ruleInterval) || 1,
        nextRunDate: ruleNextDate,
        endDate: ruleEndDate || null,
        autoCreateReminder: ruleAutoRem,
      });
      await Promise.all([recurringQuery.refetch(), remindersQuery.refetch(), invalidateFinance()]);
      setRuleModalOpen(false);
      pushToast({ variant: 'success', title: 'Recurring rule created' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Create rule failed',
        description: err instanceof Error ? err.message : 'Unable to save recurring rule.',
      });
    } finally {
      setSavingRule(false);
    }
  };

  const handleExecuteRuleNow = async (rule: RecurringRuleRow) => {
    if (!user) return;
    setExecutingRuleId(rule.id);
    try {
      await executeRecurringRuleNow(user.id, rule);
      await Promise.all([recurringQuery.refetch(), invalidateFinance()]);
      pushToast({
        variant: 'success',
        title: 'Recurring transaction posted',
        description: `${rule.title} (${formatInr(rule.amount_paise, { showPaise })}) posted and schedule advanced.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Execution failed',
        description: err instanceof Error ? err.message : 'Unable to post recurring transaction.',
      });
    } finally {
      setExecutingRuleId(null);
    }
  };

  const handleToggleRule = async (rule: RecurringRuleRow) => {
    if (!user) return;
    try {
      await toggleRecurringRuleActive(user.id, rule.id, !rule.is_active);
      await recurringQuery.refetch();
      pushToast({
        variant: 'info',
        title: rule.is_active ? 'Recurring rule paused' : 'Recurring rule resumed',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update rule.',
      });
    }
  };

  const handleDeleteRule = async () => {
    if (!user || !deleteRuleTarget) return;
    setDeletingRule(true);
    try {
      await deleteRecurringRule(user.id, deleteRuleTarget.id);
      await recurringQuery.refetch();
      setDeleteRuleTarget(null);
      pushToast({ variant: 'success', title: 'Recurring rule deleted' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unable to delete rule.',
      });
    } finally {
      setDeletingRule(false);
    }
  };

  const monthLabel = useMemo(() => {
    const [y, m] = monthAnchor.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(Date.UTC(y, m - 1, 1))
    );
  }, [monthAnchor]);

  const reminderMap = useMemo(
    () => new Map((remindersQuery.data ?? []).map((r) => [r.id, r])),
    [remindersQuery.data]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CalendarDays}
        title="Calendar & Automation"
        subtitle="Track EMIs, expected payouts, recurring schedules, and user-controlled reminders."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/settings"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#88F5E3]/30 bg-[#021048]/60 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#021048]/90"
            >
              <Settings className="h-3.5 w-3.5 text-[#88F5E3]" />
              Alert Preferences
            </Link>
            <button
              type="button"
              onClick={openNewRuleModal}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#88F5E3]/30 bg-[#021048]/60 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#021048]/90"
            >
              <Repeat className="h-3.5 w-3.5 text-[#88F5E3]" />
              New Recurring Rule
            </button>
            <button
              type="button"
              onClick={() => openNewReminder(selectedDate)}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Reminder
            </button>
          </div>
        }
      />

      {/* Active Automation Alerts */}
      {automationAlerts.length > 0 && (
        <section className="space-y-2">
          {automationAlerts.map((alert) => (
            <div
              key={alert.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
                alert.severity === 'critical'
                  ? 'border-destructive/50 bg-destructive/10 text-destructive'
                  : alert.severity === 'warning'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-500'
                  : 'border-primary/30 bg-primary/5 text-foreground'
              }`}
            >
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 shrink-0" />
                <div>
                  <span className="font-semibold">{alert.title}:</span>{' '}
                  <span className="opacity-90">{alert.description}</span>
                </div>
              </div>
              <Link to={alert.actionRoute} className="font-semibold underline">
                Open →
              </Link>
            </div>
          ))}
        </section>
      )}

      {/* Monthly Calendar + Events Split */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Calendar Grid */}
        <section className="lg:col-span-2 rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">{monthLabel}</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous Month"
                onClick={() => setMonthAnchor((prev) => shiftMonthAnchor(prev, -1))}
                className="rounded-lg border border-border p-1.5 hover:bg-muted"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMonthAnchor(getMonthBounds(todayDate).start);
                  setSelectedDate(todayDate);
                }}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted"
              >
                Today
              </button>
              <button
                type="button"
                aria-label="Next Month"
                onClick={() => setMonthAnchor((prev) => shiftMonthAnchor(prev, 1))}
                className="rounded-lg border border-border p-1.5 hover:bg-muted"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-1">
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell.date || cell.dayNum === null) {
                return <div key={`empty-${idx}`} className="min-h-[68px] rounded-lg bg-muted/20" />;
              }
              const dayEvents = eventsByDate.get(cell.date) ?? [];
              const isToday = cell.date === todayDate;
              const isSelected = cell.date === selectedDate;
              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => {
                    setSelectedDate(cell.date!);
                    setShowFullMonthList(false);
                  }}
                  className={`min-h-[68px] rounded-lg border p-1.5 text-left transition flex flex-col justify-between ${
                    isSelected
                      ? 'border-primary bg-primary/10'
                      : isToday
                      ? 'border-emerald-500/50 bg-emerald-500/5'
                      : 'border-border bg-background hover:bg-muted/40'
                  }`}
                >
                  <span
                    className={`text-xs font-semibold ${
                      isToday ? 'text-emerald-500' : 'text-foreground'
                    }`}
                  >
                    {cell.dayNum}
                  </span>
                  {dayEvents.length > 0 && (
                    <div className="space-y-0.5">
                      {dayEvents.slice(0, 2).map((ev) => (
                        <div
                          key={ev.id}
                          className={`truncate rounded px-1 py-0.5 text-[9px] font-medium ${
                            ev.kind === 'payout_expected'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : ev.kind === 'emi_due' || ev.kind === 'commitment_due'
                              ? 'bg-amber-500/15 text-amber-500'
                              : ev.kind === 'recurring_rule'
                              ? 'bg-blue-500/15 text-blue-500'
                              : 'bg-primary/15 text-primary'
                          }`}
                        >
                          {ev.title}
                        </div>
                      ))}
                      {dayEvents.length > 2 && (
                        <span className="block text-[9px] text-muted-foreground">
                          +{dayEvents.length - 2} more
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Events & Reminders List */}
        <section className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {showFullMonthList ? `All Events (${calendarEvents.length})` : `Events on ${selectedDate}`}
            </h2>
            <button
              type="button"
              onClick={() => setShowFullMonthList((v) => !v)}
              className="text-xs font-medium text-primary hover:underline"
            >
              {showFullMonthList ? `Filter ${selectedDate}` : 'Show Full Month'}
            </button>
          </div>

          {displayedEvents.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title="No financial events"
              description="Add a reminder or recurring rule to stay ahead of due dates."
              action={
                <button
                  type="button"
                  onClick={() => openNewReminder(selectedDate)}
                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                >
                  Add Reminder
                </button>
              }
            />
          ) : (
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
              {displayedEvents.map((ev) => {
                const rem = ev.kind === 'reminder' ? reminderMap.get(ev.sourceId) : undefined;
                return (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-border bg-background p-3 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{ev.title}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {ev.date} • {ev.kind.replace('_', ' ')} • {ev.status}
                          {ev.isEstimate ? ' • ESTIMATE' : ''}
                        </p>
                      </div>
                      {ev.amountPaise !== null && (
                        <span className="font-semibold whitespace-nowrap">
                          {formatInr(ev.amountPaise, { showPaise })}
                        </span>
                      )}
                    </div>

                    {rem && rem.status === 'pending' && (
                      <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border">
                        <button
                          type="button"
                          onClick={() => void handleReminderAction(rem.id, 'completed')}
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/40 px-2 py-0.5 text-[11px] text-emerald-500 hover:bg-emerald-500/10"
                        >
                          <Check className="h-3 w-3" /> Complete
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReminderAction(rem.id, 'snoozed', 1)}
                          className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] hover:bg-muted"
                        >
                          <Clock className="h-3 w-3" /> +1d
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditReminder(rem)}
                          className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] hover:bg-muted"
                        >
                          <Edit3 className="h-3 w-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReminderAction(rem.id, 'cancelled')}
                          className="inline-flex items-center gap-1 rounded border border-destructive/40 px-2 py-0.5 text-[11px] text-destructive hover:bg-destructive/10"
                        >
                          <XCircle className="h-3 w-3" /> Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Recurring Rules Management */}
      <section className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold">Recurring Rules (User-Controlled Automation)</h2>
            <p className="text-xs text-muted-foreground">
              Scheduled rules never post cash silently—click <strong>Post Now</strong> when ready to commit to your ledger.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {(recurringQuery.data ?? []).filter((r) => r.is_active).length} active rules
          </span>
        </div>

        {(recurringQuery.data ?? []).length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Repeat className="h-5 w-5" />}
              title="No recurring rules yet"
              description="Create rules for regular fuel, phone recharge, or weekly EMI schedules."
              action={
                <button
                  type="button"
                  onClick={openNewRuleModal}
                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                >
                  New Recurring Rule
                </button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Title</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Frequency</th>
                  <th className="px-4 py-2.5">Next Run</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(recurringQuery.data ?? []).map((rule) => (
                  <tr key={rule.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5 font-medium">{rule.title}</td>
                    <td className="px-4 py-2.5 capitalize">{rule.txn_type}</td>
                    <td className="px-4 py-2.5 capitalize">
                      Every {rule.interval_count} {rule.frequency}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{rule.next_run_date}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          rule.is_active
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {rule.is_active ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold">
                      {formatInr(rule.amount_paise, { showPaise })}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!rule.is_active || executingRuleId === rule.id}
                          onClick={() => void handleExecuteRuleNow(rule)}
                          className="rounded border border-primary/40 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-50"
                        >
                          {executingRuleId === rule.id ? 'Posting...' : 'Post Now'}
                        </button>
                        <button
                          type="button"
                          aria-label={rule.is_active ? 'Pause Rule' : 'Resume Rule'}
                          onClick={() => void handleToggleRule(rule)}
                          className="rounded border border-border p-1 hover:bg-muted"
                        >
                          {rule.is_active ? (
                            <Pause className="h-3.5 w-3.5" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label="Delete Rule"
                          onClick={() => setDeleteRuleTarget(rule)}
                          className="rounded border border-destructive/40 p-1 text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add / Edit Reminder Modal */}
      <Modal
        open={reminderModalOpen}
        onClose={() => setReminderModalOpen(false)}
        title={editingReminder ? 'Edit Reminder' : 'Add Financial Reminder'}
      >
        <form onSubmit={(e) => void handleSaveReminder(e)} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Title</span>
            <input
              required
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="e.g. Bike EMI Payment"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Reminder Type</span>
              <select
                value={remType}
                onChange={(e) => setRemType(e.target.value as ReminderRow['reminder_type'])}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="custom">Custom Event</option>
                <option value="emi_due">EMI Due</option>
                <option value="repayment_due">Debt Repayment Due</option>
                <option value="payout_expected">Expected Payout Check</option>
                <option value="budget_review">Budget Review</option>
                <option value="recurring_expense">Recurring Expense</option>
                <option value="daily_log">Daily Log</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Amount (₹, optional)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={remAmountInr}
                onChange={(e) => setRemAmountInr(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Due Date</span>
              <input
                required
                type="date"
                value={remDate}
                onChange={(e) => setRemDate(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Time</span>
              <input
                required
                type="time"
                value={remTime}
                onChange={(e) => setRemTime(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Notes</span>
            <textarea
              rows={2}
              value={remNotes}
              onChange={(e) => setRemNotes(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReminderModalOpen(false)}
              className="rounded-lg border border-border px-4 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingRem}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {savingRem ? 'Saving...' : 'Save Reminder'}
            </button>
          </div>
        </form>
      </Modal>

      {/* New Recurring Rule Modal */}
      <Modal
        open={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title="New Recurring Rule"
      >
        <form onSubmit={(e) => void handleCreateRule(e)} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Title</span>
            <input
              required
              value={ruleTitle}
              onChange={(e) => setRuleTitle(e.target.value)}
              placeholder="e.g. Jio Monthly Recharge"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Type</span>
              <select
                value={ruleTxnType}
                onChange={(e) => setRuleTxnType(e.target.value as RecurringRuleRow['txn_type'])}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="expense">Expense</option>
                <option value="repayment">Repayment</option>
                <option value="income">Income</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Amount (₹)</span>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={ruleAmountInr}
                onChange={(e) => setRuleAmountInr(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Account</span>
              <select
                required
                value={ruleAccountId}
                onChange={(e) => setRuleAccountId(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="">Select Account</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.account_id} value={acc.account_id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Category (optional)</span>
              <select
                value={ruleCategoryId}
                onChange={(e) => setRuleCategoryId(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="">Uncategorized</option>
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Frequency</span>
              <select
                value={ruleFrequency}
                onChange={(e) => setRuleFrequency(e.target.value as RecurringRuleRow['frequency'])}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Every</span>
              <input
                type="number"
                min="1"
                value={ruleInterval}
                onChange={(e) => setRuleInterval(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Next Run</span>
              <input
                required
                type="date"
                value={ruleNextDate}
                onChange={(e) => setRuleNextDate(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">End Date (optional)</span>
            <input
              type="date"
              value={ruleEndDate}
              onChange={(e) => setRuleEndDate(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>

          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={ruleAutoRem}
              onChange={(e) => setRuleAutoRem(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Automatically create a reminder for the next scheduled run</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRuleModalOpen(false)}
              className="rounded-lg border border-border px-4 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingRule}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {savingRule ? 'Saving...' : 'Create Rule'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteRuleTarget)}
        onClose={() => setDeleteRuleTarget(null)}
        onConfirm={() => void handleDeleteRule()}
        title="Delete Recurring Rule"
        description={`Delete recurring rule "${deleteRuleTarget?.title ?? ''}"? Past posted transactions remain untouched in your ledger.`}
        confirmLabel="Delete Rule"
        destructive
        loading={deletingRule}
      />
    </div>
  );
}

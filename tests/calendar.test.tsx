import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '@/contexts/PreferencesContext';
import { ToastProvider } from '@/contexts/ToastContext';
import {
  advanceRecurringDate,
  buildFinancialCalendarEvents,
  evaluateAutomationAlerts,
} from '@/domain/finance';
import { CalendarPage } from '@/pages/CalendarPage';

const mockUpdateReminderStatus = vi.fn(async (..._args: unknown[]) => ({}));
const mockExecuteRecurringRuleNow = vi.fn(async (..._args: unknown[]) => {});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'rider@example.com' },
    session: null,
    profile: {
      id: 'user-1',
      display_name: 'BigBasket Rider',
      currency_code: 'INR',
      locale: 'en-IN',
      timezone: 'Asia/Kolkata',
      onboarding_completed: true,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
    loading: false,
    isConfigured: true,
    refreshProfile: vi.fn(),
    signOut: vi.fn(),
  }),
}));

vi.mock('@/services/supabase/modulesService', () => ({
  fetchAllReminders: vi.fn(async () => [
    {
      id: 'rem-1',
      user_id: 'user-1',
      title: 'Pay Bike EMI',
      reminder_type: 'emi_due',
      due_at: '2026-12-18T09:00:00+05:30',
      amount_paise: 80_000,
      linked_entity_type: null,
      linked_entity_id: null,
      status: 'pending',
      completed_at: null,
      notes: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ]),
  fetchRecurringRules: vi.fn(async () => [
    {
      id: 'rr-1',
      user_id: 'user-1',
      title: 'Mobile Data Pack',
      txn_type: 'expense',
      category_id: null,
      account_id: 'acc-1',
      amount_paise: 29_900,
      frequency: 'monthly',
      interval_count: 1,
      next_run_date: '2026-12-20',
      end_date: null,
      auto_create_reminder: true,
      is_active: true,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ]),
  fetchBudgets: vi.fn(async () => []),
  createReminder: vi.fn(),
  updateReminder: vi.fn(),
  updateReminderStatus: (...args: unknown[]) => mockUpdateReminderStatus(...args),
  createRecurringRule: vi.fn(),
  toggleRecurringRuleActive: vi.fn(),
  deleteRecurringRule: vi.fn(),
  executeRecurringRuleNow: (...args: unknown[]) => mockExecuteRecurringRuleNow(...args),
}));

vi.mock('@/hooks/useFinanceData', () => ({
  FINANCE_QUERY_KEYS: { all: ['finance'] },
  useInvalidateFinanceQueries: () => vi.fn(),
  useDashboardData: () => ({
    accounts: [
      {
        account_id: 'acc-1',
        user_id: 'user-1',
        name: 'Primary Bank',
        account_type: 'bank',
        opening_balance_paise: 30_000, // ₹300 -> triggers low balance alert (< ₹500)
        opening_balance_date: '2026-12-01',
        is_default: true,
        is_archived: false,
        posted_credits_paise: 0,
        posted_debits_paise: 0,
        current_balance_paise: 30_000,
      },
    ],
    transactions: [],
    categories: [],
    legacyCarries: [],
    liabilities: [],
    commitments: [],
    salaryPeriods: [],
    dailyEarnings: [],
    payoutRecords: [],
    savingsGoals: [],
    reminders: [],
    isLoading: false,
    error: null,
    refetchAll: vi.fn(),
  }),
}));

describe('Phase 7 Calendar & Automation', () => {
  it('advances recurring dates accurately across daily, weekly, monthly, and yearly intervals', () => {
    expect(advanceRecurringDate('2026-12-15', 'daily', 3)).toBe('2026-12-18');
    expect(advanceRecurringDate('2026-12-15', 'weekly', 2)).toBe('2026-12-29');
    expect(advanceRecurringDate('2026-01-31', 'monthly', 1)).toBe('2026-02-28');
    expect(advanceRecurringDate('2024-02-29', 'yearly', 1)).toBe('2025-02-28');
  });

  it('aggregates calendar events without duplicating commitment-linked EMIs', () => {
    const events = buildFinancialCalendarEvents({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      reminders: [],
      liabilities: [
        {
          id: 'liab-1',
          user_id: 'user-1',
          title: 'Bike EMI',
          category: 'emi',
          lender_name: null,
          principal_paise: 100_000,
          outstanding_paise: 80_000,
          emi_amount_paise: 20_000,
          due_date: '2026-12-20',
          priority: 1,
          is_active_for_planning: true,
          status: 'active',
          notes: null,
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
      commitments: [
        {
          id: 'com-1',
          user_id: 'user-1',
          title: 'Dec Bike EMI',
          commitment_type: 'emi',
          linked_liability_id: 'liab-1',
          linked_legacy_carry_id: null,
          planned_amount_paise: 20_000,
          fulfilled_amount_paise: 0,
          due_date: '2026-12-20',
          is_active: true,
          status: 'active',
          notes: null,
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
      salaryPeriods: [],
      dailyEarnings: [],
      payoutRecords: [],
      recurringRules: [],
    });

    expect(events).toHaveLength(1);
    expect(events[0]?.title).toBe('Dec Bike EMI');
  });

  it('evaluates user-controlled automation alerts only when enabled', () => {
    const alerts = evaluateAutomationAlerts({
      todayDate: '2026-12-15',
      actualCashBalancePaise: 30_000,
      transactions: [],
      commitments: [],
      salaryPeriods: [],
      budgets: [],
      settings: {
        daily_log: true,
        weekly_summary: false,
        payment_due: false,
        payout_expected: false,
        budget_threshold: false,
        low_balance: true,
        low_balance_threshold_paise: 50_000,
      },
    });

    expect(alerts.map((a) => a.id)).toEqual(['alert-low-balance', 'alert-daily-log']);
  });

  it('renders CalendarPage with alerts, reminders, and user-controlled Post Now recurring execution', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <PreferencesProvider>
          <ToastProvider>
            <MemoryRouter>
              <CalendarPage />
            </MemoryRouter>
          </ToastProvider>
        </PreferencesProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Pay Bike EMI').length).toBeGreaterThanOrEqual(1);
    });

    expect(screen.getByText(/Low Actual Cash Balance Alert/i)).toBeInTheDocument();
    expect(screen.getByText('Mobile Data Pack')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Complete/i }));
    await waitFor(() => expect(mockUpdateReminderStatus).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /Post Now/i }));
    await waitFor(() => expect(mockExecuteRecurringRuleNow).toHaveBeenCalledTimes(1));
  }, 15_000);
});

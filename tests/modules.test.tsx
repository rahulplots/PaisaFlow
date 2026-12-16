import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '@/contexts/PreferencesContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { BudgetsPage } from '@/pages/BudgetsPage';
import { LegacyCarryPage } from '@/pages/LegacyCarryPage';
import { PayoutsPage } from '@/pages/PayoutsPage';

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
        opening_balance_paise: 150_000,
        opening_balance_date: '2026-12-01',
        is_default: true,
        is_archived: false,
        posted_credits_paise: 0,
        posted_debits_paise: 0,
        current_balance_paise: 150_000,
      },
    ],
    transactions: [
      {
        id: 't-exp-1',
        user_id: 'user-1',
        account_id: 'acc-1',
        category_id: 'cat-fuel',
        txn_type: 'expense',
        direction: 'debit',
        amount_paise: 90_000, // ₹900
        txn_date: '2026-12-02',
        description: 'Petrol Week 1',
        notes: null,
        payment_method: 'upi',
        reference_number: null,
        status: 'posted',
        void_reason: null,
        voided_at: null,
        reverses_txn_id: null,
        transfer_group_id: null,
        source_type: 'manual',
        source_id: null,
        idempotency_key: null,
        created_at: '2026-12-02T10:00:00Z',
        updated_at: '2026-12-02T10:00:00Z',
      },
    ],
    categories: [
      {
        id: 'cat-fuel',
        user_id: 'user-1',
        name: 'Fuel',
        kind: 'expense',
        color_hex: '#f59e0b',
        icon: 'fuel',
        is_system: true,
        is_archived: false,
        sort_order: 10,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    legacyCarries: [
      {
        id: 'leg-1',
        user_id: 'user-1',
        title: 'Initial Provisional Legacy Carry',
        creditor_name: 'Local Store',
        category: 'historical_debt',
        initial_amount_paise: 70_000,
        outstanding_paise: 70_000,
        is_provisional: true,
        is_included_in_planning: false,
        incurred_before_date: '2026-11-30',
        status: 'active',
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    liabilities: [],
    commitments: [],
    salaryPeriods: [
      {
        id: 'sp-1',
        user_id: 'user-1',
        platform_name: 'BigBasket',
        period_start: '2026-11-30',
        period_end: '2026-12-06',
        expected_payout_date: '2026-12-08',
        tds_rate_bps: 100,
        tds_basis: 'gross_plus_incentives',
        fixed_deduction_paise: 0,
        status: 'expected',
        notes: null,
        created_at: '2026-11-30T00:00:00Z',
        updated_at: '2026-11-30T00:00:00Z',
      },
    ],
    dailyEarnings: [
      {
        id: 'de-1',
        user_id: 'user-1',
        salary_period_id: 'sp-1',
        earning_date: '2026-12-02',
        order_count: 15,
        order_earnings_paise: 100_000, // ₹1,000
        incentives_paise: 0,
        other_earnings_paise: 0,
        deductions_paise: 0,
        notes: null,
        created_at: '2026-12-02T19:00:00Z',
        updated_at: '2026-12-02T19:00:00Z',
      },
    ],
    payoutRecords: [],
    savingsGoals: [],
    reminders: [],
    isLoading: false,
    error: null,
    refetchAll: vi.fn(),
  }),
}));

vi.mock('@/services/supabase/modulesService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/supabase/modulesService')>();
  return {
    ...actual,
    fetchLegacyAdjustments: vi.fn().mockResolvedValue([]),
    fetchLiabilityPayments: vi.fn().mockResolvedValue([]),
    fetchBudgets: vi.fn().mockResolvedValue([
      {
        id: 'bud-1',
        user_id: 'user-1',
        name: 'Weekly Fuel Limit',
        period_type: 'weekly',
        start_date: '2026-11-30',
        end_date: '2026-12-06',
        total_limit_paise: 100_000, // ₹1,000 limit, ₹900 spent = 90% (>= 80% threshold)
        alert_threshold_pct: 80,
        is_active: true,
        created_at: '2026-11-30T00:00:00Z',
        updated_at: '2026-11-30T00:00:00Z',
      },
    ]),
    fetchBudgetCategories: vi.fn().mockResolvedValue([]),
  };
});

function renderWithProviders(node: JSX.Element) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PreferencesProvider>
          <ToastProvider>{node}</ToastProvider>
        </PreferencesProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Phase 4 Financial Modules UI', () => {
  it('LegacyCarryPage isolates bank balance (₹1,500) from legacy outstanding (₹700) and opens Repay/Adjust modals', async () => {
    renderWithProviders(<LegacyCarryPage />);

    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.getAllByText('₹700.00').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /Adjust \/ Write Off/i }));
    expect(screen.getByText(/Non-cash adjustment. Your Actual Bank Balance will NOT change/i)).toBeInTheDocument();
  });

  it('PayoutsPage computes expected net payout after 1% TDS without counting it as received cash', () => {
    renderWithProviders(<PayoutsPage />);

    // ₹1,000.00 gross - 1% TDS (₹10.00) = ₹990.00 expected net
    expect(screen.getByText('₹990.00')).toBeInTheDocument();
    expect(screen.getByText('₹0.00')).toBeInTheDocument(); // Actual Received = ₹0.00
  });

  it('BudgetsPage warns when posted expenses reach budget alert threshold', async () => {
    renderWithProviders(<BudgetsPage />);

    expect(await screen.findByText('Weekly Fuel Limit')).toBeInTheDocument();
    expect(screen.getByText(/Approaching limit: 90% of budget used/i)).toBeInTheDocument();
  });
});

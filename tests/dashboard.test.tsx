import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DashboardPage } from '@/pages/DashboardPage';
import { PreferencesProvider } from '@/contexts/PreferencesContext';
import { ToastProvider } from '@/contexts/ToastContext';

// Recharts ResponsiveContainer requires ResizeObserver in JSDOM
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverMock;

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
  useInvalidateFinanceQueries: () => vi.fn(),
  useDashboardData: () => ({
    accounts: [
      {
        account_id: 'acc-1',
        user_id: 'user-1',
        name: 'Primary Bank',
        account_type: 'bank',
        opening_balance_paise: 150_000, // ₹1,500.00
        opening_balance_date: '2026-12-01',
        is_default: true,
        is_archived: false,
        posted_credits_paise: 0,
        posted_debits_paise: 0,
        current_balance_paise: 150_000,
      },
    ],
    transactions: [],
    categories: [
      {
        id: 'cat-1',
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
        creditor_name: null,
        category: 'historical_debt',
        initial_amount_paise: 70_000, // ₹700.00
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
    commitments: [
      {
        id: 'com-1',
        user_id: 'user-1',
        title: 'Planned Legacy Repayment',
        commitment_type: 'legacy_repayment',
        linked_liability_id: null,
        linked_legacy_carry_id: 'leg-1',
        planned_amount_paise: 20_000, // ₹200.00
        fulfilled_amount_paise: 0,
        due_date: '2026-12-05',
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
    savingsGoals: [],
    reminders: [],
    isLoading: false,
    error: null,
    refetchAll: vi.fn(),
  }),
}));

function renderDashboard() {
  return render(
    <MemoryRouter>
      <PreferencesProvider>
        <ToastProvider>
          <DashboardPage />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>
  );
}

describe('Phase 3 Interactive Dashboard', () => {
  it('displays separated Actual Cash Balance, Safe-to-Spend, Active Commitments, and Legacy Outstanding', () => {
    renderDashboard();

    expect(screen.getByText('Actual Cash Balance')).toBeInTheDocument();
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.getByText('Safe-to-Spend')).toBeInTheDocument();
    expect(screen.getByText('₹1,300.00')).toBeInTheDocument();
    expect(screen.getByText('Active Commitments')).toBeInTheDocument();
    expect(screen.getAllByText('₹200.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Legacy Outstanding')).toBeInTheDocument();
    expect(screen.getAllByText('₹700.00').length).toBeGreaterThanOrEqual(1);
  });

  it('opens calculation explanation modal when clicking info button on Actual Cash Balance', () => {
    renderDashboard();

    fireEvent.click(screen.getByRole('button', { name: /Explain Actual Cash Balance calculation/i }));
    expect(screen.getByText('How Actual Cash Balance is Calculated')).toBeInTheDocument();
    expect(screen.getByText('+ Posted Credits')).toBeInTheDocument();
  });

  it('opens Quick Add modal and Customize modal interactively', () => {
    renderDashboard();

    fireEvent.click(screen.getByRole('button', { name: /^Quick Add$/i }));
    expect(screen.getByText('Quick Add Transaction')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Transfer' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Close modal/i }));
    fireEvent.click(screen.getByRole('button', { name: /Customize/i }));
    expect(screen.getByText('Customize Dashboard')).toBeInTheDocument();
  });
});

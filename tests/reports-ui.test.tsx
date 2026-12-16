import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '@/contexts/PreferencesContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { ReportsPage } from '@/pages/ReportsPage';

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

vi.mock('@/services/supabase/reportsService', () => ({
  fetchReportDatabaseSource: vi.fn(async () => ({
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
        posted_debits_paise: 10_000,
        current_balance_paise: 140_000,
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
    transactions: [
      {
        id: 'txn-1',
        user_id: 'user-1',
        account_id: 'acc-1',
        category_id: 'cat-fuel',
        txn_type: 'expense',
        direction: 'debit',
        amount_paise: 10_000,
        txn_date: '2026-12-15',
        description: 'Shift petrol',
        notes: 'Morning run',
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
        created_at: '2026-12-15T09:00:00Z',
        updated_at: '2026-12-15T09:00:00Z',
      },
    ],
    salaryPeriods: [],
    dailyEarnings: [],
    payoutRecords: [],
    legacyCarries: [
      {
        id: 'lc-1',
        user_id: 'user-1',
        title: 'Pending Carry',
        creditor_name: null,
        category: 'historical_debt',
        initial_amount_paise: 70_000,
        outstanding_paise: 70_000,
        is_provisional: true,
        is_included_in_planning: false,
        incurred_before_date: '2026-12-01',
        status: 'active',
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    legacyAdjustments: [],
    liabilities: [],
    liabilityPayments: [],
    commitments: [],
    budgets: [],
    budgetCategories: [],
    savingsGoals: [],
    savingsContributions: [],
  })),
}));

vi.mock('recharts', () => {
  const MockBox = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: MockBox,
    BarChart: MockBox,
    Bar: MockBox,
    XAxis: MockBox,
    YAxis: MockBox,
    CartesianGrid: MockBox,
    Tooltip: MockBox,
    Legend: MockBox,
  };
});

function renderReports() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <PreferencesProvider>
        <ToastProvider>
          <MemoryRouter>
            <ReportsPage />
          </MemoryRouter>
        </ToastProvider>
      </PreferencesProvider>
    </QueryClientProvider>
  );
}

describe('Phase 5 Reports Centre UI', () => {
  it('renders reconciled DB preview, all 15 report types, and triggers CSV/Excel/PDF exports', async () => {
    const createUrlSpy = vi.fn(() => 'blob:mock');
    const revokeUrlSpy = vi.fn();
    URL.createObjectURL = createUrlSpy;
    URL.revokeObjectURL = revokeUrlSpy;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderReports();

    await waitFor(() => {
      expect(screen.getByText('Reconciled with DB Ledger')).toBeInTheDocument();
    });

    expect(screen.getByText('Shift petrol')).toBeInTheDocument();
    expect(screen.getByText('₹1,400.00')).toBeInTheDocument();
    expect(screen.getByText('₹700.00')).toBeInTheDocument();

    const reportSelect = screen.getByLabelText('Report Type') as HTMLSelectElement;
    expect(reportSelect.options).toHaveLength(15);

    fireEvent.click(screen.getByRole('button', { name: /Download CSV/i }));
    await waitFor(() => expect(createUrlSpy).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /Download Excel/i }));
    await waitFor(() => expect(createUrlSpy).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: /Download PDF/i }));
    await waitFor(() => expect(createUrlSpy).toHaveBeenCalledTimes(3));

    clickSpy.mockRestore();
  }, 15_000);
});

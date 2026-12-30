import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '@/contexts/PreferencesContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { AccountsPage } from '@/pages/AccountsPage';
import { SettingsPage } from '@/pages/SettingsPage';

const mockSignOut = vi.fn().mockResolvedValue(undefined);
const mockRefreshProfile = vi.fn().mockResolvedValue(undefined);
const mockResetUserFinancialData = vi.fn().mockResolvedValue(undefined);
const mockDeleteOwnUserAccount = vi.fn().mockResolvedValue(undefined);
const mockDeleteEmptyAccount = vi.fn().mockResolvedValue(undefined);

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
    refreshProfile: mockRefreshProfile,
    signOut: mockSignOut,
  }),
}));

vi.mock('@/hooks/useFinanceData', () => ({
  FINANCE_QUERY_KEYS: { all: ['finance'] },
  useInvalidateFinanceQueries: () => vi.fn().mockResolvedValue(undefined),
  useDashboardData: () => ({
    accounts: [
      {
        account_id: 'acc-unused',
        user_id: 'user-1',
        name: 'Extra Test Wallet',
        account_type: 'wallet',
        opening_balance_paise: 0,
        opening_balance_date: '2026-12-01',
        is_default: false,
        is_archived: false,
        posted_credits_paise: 0,
        posted_debits_paise: 0,
        current_balance_paise: 0,
      },
    ],
    transactions: [],
    categories: [],
    salaryPeriods: [],
    dailyEarnings: [],
    payoutRecords: [],
    legacyCarries: [],
    liabilities: [],
    commitments: [],
    savingsGoals: [],
    isLoading: false,
    isFetching: false,
    error: null,
    refetchAll: vi.fn(),
  }),
}));

vi.mock('@/services/supabase/modulesService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/supabase/modulesService')>();
  return {
    ...actual,
    fetchAccountReconciliations: vi.fn().mockResolvedValue([]),
    resetUserFinancialData: (...args: unknown[]) => mockResetUserFinancialData(...args),
    deleteOwnUserAccount: (...args: unknown[]) => mockDeleteOwnUserAccount(...args),
    deleteEmptyAccount: (...args: unknown[]) => mockDeleteEmptyAccount(...args),
  };
});

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PreferencesProvider>
        <ToastProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </ToastProvider>
      </PreferencesProvider>
    </QueryClientProvider>
  );
}

describe('Account Reset, Permanent Account Deletion & Unused Account Cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requires typing FRESH START before resetting user financial data', async () => {
    renderWithProviders(<SettingsPage />);

    fireEvent.click(screen.getByRole('button', { name: /Reset Data for Fresh Start/i }));
    const confirmBtn = screen.getByRole('button', { name: /Confirm Fresh Start/i });
    expect(confirmBtn).toBeDisabled();

    const input = screen.getByLabelText(/Type.*FRESH START.*to confirm/i);
    fireEvent.change(input, { target: { value: 'FRESH START' } });
    expect(confirmBtn).toBeEnabled();

    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(mockResetUserFinancialData).toHaveBeenCalledWith('user-1', 'FRESH START');
      expect(mockRefreshProfile).toHaveBeenCalled();
    });
  });

  it('requires typing DELETE ACCOUNT before permanently deleting the user account and signing out', async () => {
    renderWithProviders(<SettingsPage />);

    fireEvent.click(screen.getByRole('button', { name: /Delete My Account/i }));
    const confirmBtn = screen.getByRole('button', { name: /Confirm Permanent Delete/i });
    expect(confirmBtn).toBeDisabled();

    const input = screen.getByLabelText(/Type.*DELETE ACCOUNT.*to confirm/i);
    fireEvent.change(input, { target: { value: 'DELETE ACCOUNT' } });
    expect(confirmBtn).toBeEnabled();

    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(mockDeleteOwnUserAccount).toHaveBeenCalledWith('user-1', 'DELETE ACCOUNT');
      expect(mockSignOut).toHaveBeenCalled();
    });
  });

  it('allows deleting an unused bank/wallet account after explicit confirmation on AccountsPage', async () => {
    renderWithProviders(<AccountsPage />);

    fireEvent.click(screen.getByRole('button', { name: /Delete Extra Test Wallet/i }));
    expect(screen.getByText(/Delete Unused Account\?/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Delete Account$/i }));
    await waitFor(() => {
      expect(mockDeleteEmptyAccount).toHaveBeenCalledWith('user-1', 'acc-unused');
    });
  });
});

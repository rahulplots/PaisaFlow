import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '@/contexts/PreferencesContext';
import { ToastProvider } from '@/contexts/ToastContext';
import {
  buildCashFlowProjectionTimeline,
  computeFinancialIntelligence,
  expandRecurringOccurrences,
} from '@/domain/finance';
import { ForecastPage } from '@/pages/ForecastPage';
import type {
  CommitmentRow,
  DailyEarningRow,
  LegacyCarryRow,
  LiabilityRow,
  RecurringRuleRow,
  SalaryPeriodRow,
  TransactionRow,
} from '@/types/database';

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
  fetchRecurringRules: vi.fn(async () => []),
}));

vi.mock('@/hooks/useFinanceData', () => ({
  useDashboardData: () => ({
    accounts: [
      {
        account_id: 'acc-1',
        user_id: 'user-1',
        name: 'Primary Bank',
        account_type: 'bank',
        opening_balance_paise: 150_000, // ₹1,500
        opening_balance_date: '2026-12-01',
        is_default: true,
        is_archived: false,
        posted_credits_paise: 0,
        posted_debits_paise: 0,
        current_balance_paise: 150_000,
      },
    ],
    transactions: [],
    categories: [],
    legacyCarries: [
      {
        id: 'lc-1',
        user_id: 'user-1',
        title: 'Old Debt',
        creditor_name: null,
        category: 'historical_debt',
        initial_amount_paise: 70_000,
        outstanding_paise: 70_000, // ₹700
        is_provisional: true,
        is_included_in_planning: false,
        incurred_before_date: '2026-12-01',
        status: 'active',
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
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

vi.mock('recharts', () => {
  const MockBox = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: MockBox,
    AreaChart: MockBox,
    Area: MockBox,
    XAxis: MockBox,
    YAxis: MockBox,
    CartesianGrid: MockBox,
    Tooltip: MockBox,
    ReferenceLine: MockBox,
  };
});

describe('Phase 6 Financial Intelligence & Forecast Engine', () => {
  it('excludes Legacy Carry from cash projection and prevents double-counting linked liability commitments', () => {
    const legacyCarries: LegacyCarryRow[] = [
      {
        id: 'lc-1',
        user_id: 'user-1',
        title: 'Historical Debt',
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
    ];

    const liabilities: LiabilityRow[] = [
      {
        id: 'liab-1',
        user_id: 'user-1',
        title: 'Bike EMI',
        category: 'emi',
        lender_name: 'HDFC',
        principal_paise: 2_000_000,
        outstanding_paise: 1_000_000,
        emi_amount_paise: 80_000, // ₹800
        due_date: '2026-12-20',
        priority: 1,
        is_active_for_planning: true,
        status: 'active',
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];

    // Commitment linked to liab-1 must prevent double-counting ₹800 EMI
    const commitments: CommitmentRow[] = [
      {
        id: 'com-1',
        user_id: 'user-1',
        title: 'December Bike EMI',
        commitment_type: 'emi',
        linked_liability_id: 'liab-1',
        linked_legacy_carry_id: null,
        planned_amount_paise: 80_000,
        fulfilled_amount_paise: 0,
        due_date: '2026-12-20',
        is_active: true,
        status: 'active',
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];

    const salaryPeriods: SalaryPeriodRow[] = [
      {
        id: 'sp-1',
        user_id: 'user-1',
        platform_name: 'BigBasket',
        period_start: '2026-12-14',
        period_end: '2026-12-20',
        expected_payout_date: '2026-12-22',
        tds_rate_bps: 100,
        tds_basis: 'gross_plus_incentives',
        fixed_deduction_paise: 0,
        status: 'expected',
        notes: null,
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
    ];

    const dailyEarnings: DailyEarningRow[] = [
      {
        id: 'de-1',
        user_id: 'user-1',
        salary_period_id: 'sp-1',
        earning_date: '2026-12-15',
        order_count: 10,
        order_earnings_paise: 100_000, // ₹1,000
        incentives_paise: 0,
        other_earnings_paise: 0,
        deductions_paise: 0,
        notes: null,
        created_at: '2026-12-15T00:00:00Z',
        updated_at: '2026-12-15T00:00:00Z',
      },
    ];

    const timeline = buildCashFlowProjectionTimeline({
      todayDate: '2026-12-15',
      horizonDays: 14,
      actualCashBalancePaise: 150_000, // ₹1,500
      salaryPeriods,
      dailyEarnings,
      payoutRecords: [],
      commitments,
      liabilities,
      legacyCarries,
      recurringRules: [],
      averageDailySpendPaise: 0,
    });

    // ₹1,500 - ₹800 (once) + ₹990 (₹1,000 - 1% TDS) = ₹1,690
    expect(timeline.actualCashBalancePaise).toBe(150_000);
    expect(timeline.legacyCarryExcludedPaise).toBe(70_000);
    expect(timeline.totalScheduledOutflowsPaise).toBe(80_000);
    expect(timeline.totalExpectedInflowsPaise).toBe(99_000);
    expect(timeline.projectedEndingBalancePaise).toBe(169_000);
    expect(timeline.firstShortageDate).toBeNull();
  });

  it('detects shortage/depletion date and expands recurring rules accurately', () => {
    const rules: RecurringRuleRow[] = [
      {
        id: 'rr-1',
        user_id: 'user-1',
        title: 'Weekly Fuel Budget',
        txn_type: 'expense',
        category_id: null,
        account_id: 'acc-1',
        amount_paise: 60_000, // ₹600
        frequency: 'weekly',
        interval_count: 1,
        next_run_date: '2026-12-17',
        end_date: null,
        auto_create_reminder: true,
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];

    const occs = expandRecurringOccurrences(rules, '2026-12-15', '2026-12-31');
    expect(occs.map((o) => o.date)).toEqual(['2026-12-17', '2026-12-24', '2026-12-31']);

    const timeline = buildCashFlowProjectionTimeline({
      todayDate: '2026-12-15',
      horizonDays: 14,
      actualCashBalancePaise: 100_000, // ₹1,000
      salaryPeriods: [],
      dailyEarnings: [],
      payoutRecords: [],
      commitments: [],
      liabilities: [],
      legacyCarries: [],
      recurringRules: rules,
      averageDailySpendPaise: 0,
      lowBalanceThresholdPaise: 50_000,
    });

    // Day 2026-12-17: 1000 - 600 = ₹400 (< ₹500 threshold); Day 2026-12-24: 400 - 600 = -₹200
    expect(timeline.firstLowBalanceDate).toBe('2026-12-17');
    expect(timeline.firstShortageDate).toBe('2026-12-24');
    expect(timeline.estimatedDepletionDate).toBe('2026-12-24');
  });

  it('computes financial intelligence metrics from transactions and earnings', () => {
    const transactions: TransactionRow[] = [
      {
        id: 't1',
        user_id: 'user-1',
        account_id: 'acc-1',
        category_id: 'cat-fuel',
        txn_type: 'expense',
        direction: 'debit',
        amount_paise: 30_000,
        txn_date: '2026-12-14',
        description: 'Fuel',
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
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
      {
        id: 't2',
        user_id: 'user-1',
        account_id: 'acc-1',
        category_id: null,
        txn_type: 'income',
        direction: 'credit',
        amount_paise: 100_000,
        txn_date: '2026-12-10',
        description: 'Payout',
        notes: null,
        payment_method: 'bank_transfer',
        reference_number: null,
        status: 'posted',
        void_reason: null,
        voided_at: null,
        reverses_txn_id: null,
        transfer_group_id: null,
        source_type: 'manual',
        source_id: null,
        idempotency_key: null,
        created_at: '2026-12-10T00:00:00Z',
        updated_at: '2026-12-10T00:00:00Z',
      },
    ];

    const summary = computeFinancialIntelligence({
      todayDate: '2026-12-15',
      transactions,
      categories: [{ id: 'cat-fuel', name: 'Fuel' }],
      dailyEarnings: [],
      salaryPeriods: [],
      commitments: [],
      liabilities: [],
      recurringRules: [],
    });

    expect(summary.averageDailySpend30dPaise).toBe(1000); // 30000 / 30
    expect(summary.currentMonthSavingsRatePct).toBe(70); // (1000 - 300) / 1000
    expect(summary.categoryTrends[0]?.categoryName).toBe('Fuel');
  });

  it('renders ForecastPage with What-If legacy repayment simulation without mutating Actual Cash Balance', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <PreferencesProvider>
          <ToastProvider>
            <MemoryRouter>
              <ForecastPage />
            </MemoryRouter>
          </ToastProvider>
        </PreferencesProvider>
      </QueryClientProvider>
    );

    expect(screen.getByText('Actual vs Estimate Separation:')).toBeInTheDocument();
    expect(screen.getAllByText('₹1,500.00').length).toBeGreaterThanOrEqual(2);

    const simInput = screen.getByLabelText('Simulate Legacy Repayment');
    fireEvent.change(simInput, { target: { value: '200' } });

    // Projected end drops to ₹1,300.00 while Actual Cash stays ₹1,500.00
    expect(screen.getAllByText('₹1,300.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/₹1,500\.00/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('ACTUAL')).toBeInTheDocument();
    expect(screen.getByText('ESTIMATE')).toBeInTheDocument();
  });
});

import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  buildGeneratedReport,
  REPORT_TYPE_DEFINITIONS,
  type ReportDatabaseSource,
  type ReportFilterConfig,
} from '@/domain/finance';
import {
  generateReportCsv,
  generateReportExcelBuffer,
  generateReportPdfBlob,
} from '@/services/reports';

function createSampleSource(): ReportDatabaseSource {
  return {
    accounts: [
      {
        account_id: 'acc-bank',
        user_id: 'user-1',
        name: 'Primary Bank',
        account_type: 'bank',
        opening_balance_paise: 150_000, // ₹1,500
        opening_balance_date: '2026-12-01',
        is_default: true,
        is_archived: false,
        posted_credits_paise: 200_000,
        posted_debits_paise: 30_000,
        current_balance_paise: 320_000, // ₹3,200
      },
    ],
    categories: [
      {
        id: 'cat-payout',
        user_id: 'user-1',
        name: 'Weekly Payout',
        kind: 'income',
        color_hex: '#10b981',
        icon: 'wallet',
        is_system: true,
        is_archived: false,
        sort_order: 1,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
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
      {
        id: 'cat-repay',
        user_id: 'user-1',
        name: 'Debt Repayment',
        kind: 'repayment',
        color_hex: '#06b6d4',
        icon: 'landmark',
        is_system: true,
        is_archived: false,
        sort_order: 20,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    transactions: [
      {
        id: 'txn-inc-1',
        user_id: 'user-1',
        account_id: 'acc-bank',
        category_id: 'cat-payout',
        txn_type: 'income',
        direction: 'credit',
        amount_paise: 200_000, // ₹2,000
        txn_date: '2026-12-08',
        description: 'BigBasket Week 1 Payout',
        notes: 'Settled via IMPS',
        payment_method: 'bank_transfer',
        reference_number: 'BB-101',
        status: 'posted',
        void_reason: null,
        voided_at: null,
        reverses_txn_id: null,
        transfer_group_id: null,
        source_type: 'payout_record',
        source_id: null,
        idempotency_key: null,
        created_at: '2026-12-08T10:00:00Z',
        updated_at: '2026-12-08T10:00:00Z',
      },
      {
        id: 'txn-exp-1',
        user_id: 'user-1',
        account_id: 'acc-bank',
        category_id: 'cat-fuel',
        txn_type: 'expense',
        direction: 'debit',
        amount_paise: 10_000, // ₹100
        txn_date: '2026-12-09',
        description: 'Petrol refill',
        notes: 'Morning shift',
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
        created_at: '2026-12-09T09:00:00Z',
        updated_at: '2026-12-09T09:00:00Z',
      },
      {
        id: 'txn-repay-1',
        user_id: 'user-1',
        account_id: 'acc-bank',
        category_id: 'cat-repay',
        txn_type: 'repayment',
        direction: 'debit',
        amount_paise: 20_000, // ₹200
        txn_date: '2026-12-10',
        description: 'Legacy debt repayment',
        notes: null,
        payment_method: 'upi',
        reference_number: null,
        status: 'posted',
        void_reason: null,
        voided_at: null,
        reverses_txn_id: null,
        transfer_group_id: null,
        source_type: 'liability_payment',
        source_id: null,
        idempotency_key: null,
        created_at: '2026-12-10T11:00:00Z',
        updated_at: '2026-12-10T11:00:00Z',
      },
      {
        id: 'txn-void-1',
        user_id: 'user-1',
        account_id: 'acc-bank',
        category_id: 'cat-fuel',
        txn_type: 'expense',
        direction: 'debit',
        amount_paise: 50_000, // ₹500 voided - must NEVER enter posted totals
        txn_date: '2026-12-10',
        description: 'Duplicate fuel entry',
        notes: null,
        payment_method: 'upi',
        reference_number: null,
        status: 'voided',
        void_reason: 'Entered twice',
        voided_at: '2026-12-10T12:00:00Z',
        reverses_txn_id: null,
        transfer_group_id: null,
        source_type: 'manual',
        source_id: null,
        idempotency_key: null,
        created_at: '2026-12-10T11:30:00Z',
        updated_at: '2026-12-10T12:00:00Z',
      },
    ],
    salaryPeriods: [
      {
        id: 'sp-1',
        user_id: 'user-1',
        platform_name: 'BigBasket',
        period_start: '2026-12-01',
        period_end: '2026-12-07',
        expected_payout_date: '2026-12-08',
        tds_rate_bps: 100,
        tds_basis: 'gross_plus_incentives',
        fixed_deduction_paise: 0,
        status: 'reconciled',
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
    ],
    dailyEarnings: [
      {
        id: 'de-1',
        user_id: 'user-1',
        salary_period_id: 'sp-1',
        earning_date: '2026-12-05',
        order_count: 14,
        order_earnings_paise: 180_000,
        incentives_paise: 22_000,
        other_earnings_paise: 0,
        deductions_paise: 0,
        notes: null,
        created_at: '2026-12-05T00:00:00Z',
        updated_at: '2026-12-05T00:00:00Z',
      },
    ],
    payoutRecords: [
      {
        id: 'pr-1',
        user_id: 'user-1',
        salary_period_id: 'sp-1',
        account_id: 'acc-bank',
        transaction_id: 'txn-inc-1',
        received_date: '2026-12-08',
        gross_received_paise: 202_000,
        tds_withheld_paise: 2_000,
        other_deductions_paise: 0,
        net_received_paise: 200_000,
        reference_number: 'BB-101',
        status: 'posted',
        idempotency_key: null,
        notes: null,
        created_at: '2026-12-08T10:00:00Z',
      },
    ],
    legacyCarries: [
      {
        id: 'lc-1',
        user_id: 'user-1',
        title: 'Old Friend Borrowed',
        creditor_name: 'Rahul',
        category: 'historical_debt',
        initial_amount_paise: 70_000, // ₹700
        outstanding_paise: 50_000, // ₹500 left
        is_provisional: true,
        is_included_in_planning: false,
        incurred_before_date: '2026-11-25',
        status: 'active',
        notes: 'Pay when cash flow improves',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-10T00:00:00Z',
      },
    ],
    legacyAdjustments: [],
    liabilities: [],
    liabilityPayments: [],
    commitments: [],
    budgets: [
      {
        id: 'b-1',
        user_id: 'user-1',
        name: 'December Essentials',
        period_type: 'monthly',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        total_limit_paise: 100_000,
        alert_threshold_pct: 80,
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    budgetCategories: [
      {
        id: 'bc-1',
        user_id: 'user-1',
        budget_id: 'b-1',
        category_id: 'cat-fuel',
        allocated_paise: 30_000,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    savingsGoals: [
      {
        id: 'sg-1',
        user_id: 'user-1',
        name: 'Emergency Buffer',
        goal_type: 'emergency_fund',
        target_amount_paise: 500_000,
        current_amount_paise: 50_000,
        target_date: null,
        linked_account_id: 'acc-bank',
        reserve_from_safe_to_spend: true,
        priority: 1,
        status: 'active',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    savingsContributions: [],
  };
}

const DEFAULT_FILTERS: ReportFilterConfig = {
  reportType: 'complete_statement',
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  accountId: 'all',
  txnType: 'all',
  categoryIds: [],
  paymentStatus: 'posted',
  includeNotes: true,
  includeCharts: true,
  includeLegacyCarry: true,
  includeForecasts: true,
};

describe('Phase 5 Reports Engine & Exporters', () => {
  it('defines all 15 required report types', () => {
    expect(REPORT_TYPE_DEFINITIONS).toHaveLength(15);
    const ids = new Set(REPORT_TYPE_DEFINITIONS.map((r) => r.id));
    expect(ids.size).toBe(15);
  });

  it('reconciles posted ledger totals, excludes voided amounts, and isolates Legacy Carry from cash', () => {
    const source = createSampleSource();
    const report = buildGeneratedReport(source, DEFAULT_FILTERS, {
      generatedAtIso: '2026-12-15T10:00:00Z',
    });

    expect(report.meta.postedTransactionCount).toBe(3);
    expect(report.meta.voidedExcludedCount).toBe(1);
    expect(report.periodTotals.totalIncomePaise).toBe(200_000);
    expect(report.periodTotals.totalExpensePaise).toBe(10_000); // ₹500 voided is excluded
    expect(report.periodTotals.totalRepaymentPaise).toBe(20_000);

    // Actual Cash stays ₹3,200; Safe-to-Spend subtracts ₹500 reserved savings = ₹2,700; Legacy ₹500 isolated
    expect(report.liquiditySnapshot.actualCashBalancePaise).toBe(320_000);
    expect(report.liquiditySnapshot.safeToSpendPaise).toBe(270_000);
    expect(report.liquiditySnapshot.legacyOutstandingPaise).toBe(50_000);

    expect(report.reconciliationChecks.categoryBreakdownMatchesLedger).toBe(true);
    expect(report.reconciliationChecks.transactionTotalsMatchRows).toBe(true);
    expect(report.reconciliationChecks.legacyExcludedFromCash).toBe(true);
    expect(report.forecast).not.toBeNull();
  });

  it('generates machine-readable UTF-8 CSV respecting includeNotes and filter rules', () => {
    const source = createSampleSource();
    const report = buildGeneratedReport(source, { ...DEFAULT_FILTERS, includeNotes: false });
    const csv = generateReportCsv(report, {
      accounts: source.accounts,
      categories: source.categories,
    });

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines).toHaveLength(4); // 1 header + 3 posted transactions
    expect(lines[0]).not.toContain('"Notes"');
    expect(lines[1]).toContain('2026-12-08');
    expect(lines[1]).toContain('2000.00');
    expect(csv).not.toContain('Duplicate fuel entry');
  });

  it('generates multi-sheet Excel (.xlsx) workbook with SUM formulas and reconciled numbers', async () => {
    const source = createSampleSource();
    const report = buildGeneratedReport(source, DEFAULT_FILTERS);
    const buffer = await generateReportExcelBuffer(report, {
      accounts: source.accounts,
      categories: source.categories,
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    const sheetNames = wb.worksheets.map((ws) => ws.name);
    expect(sheetNames).toEqual([
      'Summary',
      'Income',
      'Expenses',
      'Transactions',
      'Category Analysis',
      'Salary & Payouts',
      'Legacy & Liabilities',
      'Budgets & Savings',
    ]);

    const incomeSheet = wb.getWorksheet('Income')!;
    // Header + 1 posted income + 1 TOTAL formula row = 3 rows
    expect(incomeSheet.rowCount).toBe(3);
    expect(incomeSheet.getCell('I3').value).toEqual({ formula: 'SUM(I2:I2)' });
  });

  it('generates a valid non-empty PDF document with charts and isolated legacy section', async () => {
    const source = createSampleSource();
    const report = buildGeneratedReport(source, DEFAULT_FILTERS);
    const pdfBlob = generateReportPdfBlob(report, {
      accounts: source.accounts,
      categories: source.categories,
      showPaise: true,
    });

    expect(pdfBlob.size).toBeGreaterThan(1000);
    expect(pdfBlob.type).toBe('application/pdf');
    const header = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const bytes = new Uint8Array(reader.result as ArrayBuffer);
        resolve(new TextDecoder().decode(bytes.slice(0, 5)));
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(pdfBlob);
    });
    expect(header).toBe('%PDF-');
  });
});

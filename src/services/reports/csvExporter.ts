import { paiseToInrNumber, type GeneratedReport } from '@/domain/finance';
import type { AccountBalanceViewRow, CategoryRow } from '@/types/database';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value == null ? '' : String(value);
  return `"${raw.replace(/"/g, '""')}"`;
}

function toCsvLines(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

function formatInrDecimal(paise: number): string {
  return paiseToInrNumber(paise).toFixed(2);
}

/**
 * Generates clean RFC 4180 UTF-8 CSV content (with BOM) tailored to the selected report type.
 * Contains no merged cells, consistent YYYY-MM-DD dates, and flat tabular columns.
 */
export function generateReportCsv(
  report: GeneratedReport,
  context: {
    accounts: ReadonlyArray<Pick<AccountBalanceViewRow, 'account_id' | 'name'>>;
    categories: ReadonlyArray<Pick<CategoryRow, 'id' | 'name'>>;
  }
): string {
  const accountMap = new Map(context.accounts.map((a) => [a.account_id, a.name]));
  const categoryMap = new Map(context.categories.map((c) => [c.id, c.name]));
  const includeNotes = report.meta.filters.includeNotes;

  let body: string;

  switch (report.meta.filters.reportType) {
    case 'category_expense': {
      const headers = ['Category', 'Kind', 'Transaction Count', 'Total Amount (INR)'];
      const rows = report.categoryBreakdown.map((item) => [
        item.categoryName,
        item.kind,
        item.transactionCount,
        formatInrDecimal(item.totalPaise),
      ]);
      body = toCsvLines(headers, rows);
      break;
    }

    case 'weekly_salary':
    case 'expected_vs_actual_payout': {
      const headers = [
        'Platform',
        'Period Start',
        'Period End',
        'Expected Payout Date',
        'Status',
        'Orders',
        'Gross Earnings (INR)',
        'Incentives (INR)',
        'TDS Rate (%)',
        'Estimated TDS (INR)',
        'Other Deductions (INR)',
        'Expected Net Payout (INR)',
        'Actual Net Received (INR)',
        'Variance (INR)',
      ];
      const rows = report.salaryRows.map((row) => [
        row.period.platform_name,
        row.period.period_start,
        row.period.period_end,
        row.period.expected_payout_date,
        row.reconciliation.recommendedStatus,
        row.reconciliation.expected.totalOrders,
        formatInrDecimal(row.reconciliation.expected.grossEarningsPaise),
        formatInrDecimal(row.reconciliation.expected.incentivesPaise),
        (row.period.tds_rate_bps / 100).toFixed(2),
        formatInrDecimal(row.reconciliation.expected.estimatedTdsPaise),
        formatInrDecimal(row.reconciliation.expected.totalOtherDeductionsPaise),
        formatInrDecimal(row.reconciliation.expected.expectedNetPayoutPaise),
        formatInrDecimal(row.reconciliation.actualNetReceivedPaise),
        formatInrDecimal(row.reconciliation.varianceNetPaise),
      ]);
      body = toCsvLines(headers, rows);
      break;
    }

    case 'legacy_carry': {
      const headers = [
        'Title',
        'Creditor',
        'Category',
        'Incurred Before Date',
        'Status',
        'Provisional',
        'Included In Cash Balance',
        'Initial Amount (INR)',
        'Outstanding Amount (INR)',
        ...(includeNotes ? ['Notes'] : []),
      ];
      const rows = report.legacyCarries.map((item) => [
        item.title,
        item.creditor_name ?? '',
        item.category,
        item.incurred_before_date,
        item.status,
        item.is_provisional ? 'Yes' : 'No',
        'No',
        formatInrDecimal(item.initial_amount_paise),
        formatInrDecimal(item.outstanding_paise),
        ...(includeNotes ? [item.notes ?? ''] : []),
      ]);
      body = toCsvLines(headers, rows);
      break;
    }

    case 'budget_performance': {
      const headers = [
        'Budget Name',
        'Period Type',
        'Start Date',
        'End Date',
        'Limit (INR)',
        'Actual Spent (INR)',
        'Remaining (INR)',
        'Usage (%)',
        'State',
      ];
      const rows = report.budgetPerformance.map((row) => [
        row.budget.name,
        row.budget.period_type,
        row.budget.start_date,
        row.budget.end_date,
        formatInrDecimal(row.budget.total_limit_paise),
        formatInrDecimal(row.actualSpentPaise),
        formatInrDecimal(row.remainingPaise),
        row.usagePct,
        row.isExceeded ? 'Exceeded' : row.isWarning ? 'Warning' : 'On Track',
      ]);
      body = toCsvLines(headers, rows);
      break;
    }

    case 'savings': {
      const headers = [
        'Goal Name',
        'Goal Type',
        'Target Date',
        'Status',
        'Reserve From Safe-to-Spend',
        'Target Amount (INR)',
        'Current Amount (INR)',
        'Progress (%)',
      ];
      const rows = report.savingsGoals.map((goal) => [
        goal.name,
        goal.goal_type,
        goal.target_date ?? '',
        goal.status,
        goal.reserve_from_safe_to_spend ? 'Yes' : 'No',
        formatInrDecimal(goal.target_amount_paise),
        formatInrDecimal(goal.current_amount_paise),
        goal.target_amount_paise > 0
          ? Math.round((goal.current_amount_paise / goal.target_amount_paise) * 100)
          : 0,
      ]);
      body = toCsvLines(headers, rows);
      break;
    }

    case 'cash_flow': {
      const headers = [
        'Date',
        'Posted Income (INR)',
        'Posted Expenses (INR)',
        'Debt Repayments (INR)',
        'Net Cash Flow (INR)',
      ];
      const rows = report.dailyCashFlow.map((pt) => [
        pt.date,
        formatInrDecimal(pt.incomePaise),
        formatInrDecimal(pt.expensePaise),
        formatInrDecimal(pt.repaymentPaise),
        formatInrDecimal(pt.netCashFlowPaise),
      ]);
      body = toCsvLines(headers, rows);
      break;
    }

    default: {
      const headers = [
        'Date',
        'Status',
        'Type',
        'Direction',
        'Account',
        'Category',
        'Description',
        'Payment Method',
        'Amount (INR)',
        'Reference',
        ...(includeNotes ? ['Notes'] : []),
      ];
      const rows = report.transactions.map((txn) => [
        txn.txn_date,
        txn.status,
        txn.txn_type,
        txn.direction,
        accountMap.get(txn.account_id) ?? '',
        txn.category_id ? categoryMap.get(txn.category_id) ?? 'Uncategorized' : 'Uncategorized',
        txn.description,
        txn.payment_method,
        formatInrDecimal(txn.amount_paise),
        txn.reference_number ?? '',
        ...(includeNotes ? [txn.notes ?? ''] : []),
      ]);
      body = toCsvLines(headers, rows);
      break;
    }
  }

  return `\uFEFF${body}`;
}

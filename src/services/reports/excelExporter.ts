import ExcelJS from 'exceljs';
import { paiseToInrNumber, type GeneratedReport } from '@/domain/finance';
import type { AccountBalanceViewRow, CategoryRow, TransactionRow } from '@/types/database';

const INR_FORMAT = '₹#,##0.00';

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  row.alignment = { vertical: 'middle' };
  row.height = 22;
}

function addTransactionsSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  txns: ReadonlyArray<TransactionRow>,
  accountMap: Map<string, string>,
  categoryMap: Map<string, string>,
  includeNotes: boolean
) {
  const sheet = workbook.addWorksheet(sheetName);
  const columns: Array<Partial<ExcelJS.Column>> = [
    { header: 'Date', key: 'date', width: 13 },
    { header: 'Status', key: 'status', width: 10 },
    { header: 'Type', key: 'type', width: 14 },
    { header: 'Direction', key: 'direction', width: 10 },
    { header: 'Account', key: 'account', width: 20 },
    { header: 'Category', key: 'category', width: 22 },
    { header: 'Description', key: 'description', width: 32 },
    { header: 'Payment Method', key: 'method', width: 15 },
    { header: 'Amount (INR)', key: 'amount', width: 16 },
    { header: 'Reference', key: 'reference', width: 18 },
  ];
  if (includeNotes) {
    columns.push({ header: 'Notes', key: 'notes', width: 30 });
  }
  sheet.columns = columns;
  styleHeaderRow(sheet.getRow(1));

  for (const t of txns) {
    const row = sheet.addRow({
      date: t.txn_date,
      status: t.status,
      type: t.txn_type,
      direction: t.direction,
      account: accountMap.get(t.account_id) ?? '',
      category: t.category_id ? categoryMap.get(t.category_id) ?? 'Uncategorized' : 'Uncategorized',
      description: t.description,
      method: t.payment_method,
      amount: paiseToInrNumber(t.amount_paise),
      reference: t.reference_number ?? '',
      ...(includeNotes ? { notes: t.notes ?? '' } : {}),
    });
    row.getCell('amount').numFmt = INR_FORMAT;
  }

  if (txns.length > 0) {
    const lastDataRow = txns.length + 1;
    const totalRow = sheet.addRow({
      date: 'TOTAL',
      amount: { formula: `SUM(I2:I${lastDataRow})` },
    });
    totalRow.font = { bold: true };
    totalRow.getCell('amount').numFmt = INR_FORMAT;
  }
}

/**
 * Generates a multi-worksheet Excel (.xlsx) workbook with INR formatting and SUM formulas.
 */
export async function generateReportExcelBuffer(
  report: GeneratedReport,
  context: {
    accounts: ReadonlyArray<Pick<AccountBalanceViewRow, 'account_id' | 'name'>>;
    categories: ReadonlyArray<Pick<CategoryRow, 'id' | 'name'>>;
  }
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'PaisaFlow';
  workbook.created = new Date(report.meta.generatedAtIso);

  const accountMap = new Map(context.accounts.map((a) => [a.account_id, a.name]));
  const categoryMap = new Map(context.categories.map((c) => [c.id, c.name]));

  // 1. Summary Sheet
  const summary = workbook.addWorksheet('Summary');
  summary.columns = [
    { header: 'Section', key: 'section', width: 28 },
    { header: 'Metric', key: 'metric', width: 36 },
    { header: 'Amount / Value', key: 'value', width: 22 },
    { header: 'Classification', key: 'kind', width: 28 },
  ];
  styleHeaderRow(summary.getRow(1));

  const metaRows: Array<[string, string, string | number, string, boolean?]> = [
    ['Report', 'Report Title', report.meta.title, 'Metadata'],
    ['Report', 'Date Range', `${report.meta.filters.startDate || 'All'} to ${report.meta.filters.endDate || 'All'}`, 'Metadata'],
    ['Report', 'Timezone', report.meta.timeZone, 'Metadata'],
    ['Report', 'Generated At', report.meta.generatedAtIso, 'Metadata'],
    ['Report', 'Posted Transaction Count', report.meta.postedTransactionCount, 'Audit Count'],
    ['Report', 'Voided Excluded From Totals', report.meta.voidedExcludedCount, 'Audit Count'],
    ['Liquidity', 'Actual Bank & Cash Balance', paiseToInrNumber(report.liquiditySnapshot.actualCashBalancePaise), 'ACTUAL CASH', true],
    ['Liquidity', 'Active Commitments Reserved', paiseToInrNumber(report.liquiditySnapshot.activeCommitmentsPaise), 'RESERVED', true],
    ['Liquidity', 'Reserved Savings Goals', paiseToInrNumber(report.liquiditySnapshot.reservedSavingsPaise), 'RESERVED', true],
    ['Liquidity', 'Safe-to-Spend Balance', paiseToInrNumber(report.liquiditySnapshot.safeToSpendPaise), 'AVAILABLE LIQUIDITY', true],
    ['Period Cash Flow', 'Posted Income', paiseToInrNumber(report.periodTotals.totalIncomePaise), 'ACTUAL POSTED', true],
    ['Period Cash Flow', 'Posted Expenses', paiseToInrNumber(report.periodTotals.totalExpensePaise), 'ACTUAL POSTED', true],
    ['Period Cash Flow', 'Posted Debt Repayments', paiseToInrNumber(report.periodTotals.totalRepaymentPaise), 'ACTUAL POSTED', true],
    ['Period Cash Flow', 'Internal Transfers Out', paiseToInrNumber(report.periodTotals.totalTransferOutPaise), 'NEUTRAL TRANSFER', true],
    ['Period Cash Flow', 'Internal Transfers In', paiseToInrNumber(report.periodTotals.totalTransferInPaise), 'NEUTRAL TRANSFER', true],
    ['Period Cash Flow', 'Net Period Cash Flow', paiseToInrNumber(report.periodTotals.netCashFlowPaise), 'ACTUAL POSTED', true],
  ];

  if (report.meta.filters.includeLegacyCarry || report.legacyCarries.length > 0) {
    metaRows.push([
      'Debt (Isolated)',
      'Legacy Carry Outstanding',
      paiseToInrNumber(report.liquiditySnapshot.legacyOutstandingPaise),
      'HISTORICAL NON-CASH',
      true,
    ]);
  }
  metaRows.push([
    'Debt (Active)',
    'Active Liabilities Outstanding',
    paiseToInrNumber(report.liquiditySnapshot.activeLiabilitiesOutstandingPaise),
    'OBLIGATION',
    true,
  ]);

  if (report.forecast) {
    metaRows.push(
      ['Forecast (14-Day)', 'Expected Inflows (Estimate)', paiseToInrNumber(report.forecast.expectedInflowsPaise), 'NON-GUARANTEED ESTIMATE', true],
      ['Forecast (14-Day)', 'Expected Outflows (Estimate)', paiseToInrNumber(report.forecast.expectedOutflowsPaise), 'ESTIMATE', true],
      ['Forecast (14-Day)', 'Projected Ending Balance', paiseToInrNumber(report.forecast.projectedEndingBalancePaise), 'ESTIMATE', true]
    );
  }

  for (const [section, metric, value, kind, isMoney] of metaRows) {
    const r = summary.addRow({ section, metric, value, kind });
    if (isMoney) {
      r.getCell('value').numFmt = INR_FORMAT;
    }
  }

  // 2. Income & Expense Worksheets (posted only for financial accuracy)
  const postedIncome = report.transactions.filter(
    (t) => t.status === 'posted' && (t.txn_type === 'income' || (t.txn_type === 'adjustment' && t.direction === 'credit'))
  );
  const postedExpenses = report.transactions.filter(
    (t) =>
      t.status === 'posted' &&
      (t.txn_type === 'expense' || t.txn_type === 'repayment' || (t.txn_type === 'adjustment' && t.direction === 'debit'))
  );

  addTransactionsSheet(workbook, 'Income', postedIncome, accountMap, categoryMap, report.meta.filters.includeNotes);
  addTransactionsSheet(workbook, 'Expenses', postedExpenses, accountMap, categoryMap, report.meta.filters.includeNotes);
  addTransactionsSheet(
    workbook,
    'Transactions',
    report.transactions,
    accountMap,
    categoryMap,
    report.meta.filters.includeNotes
  );

  // 3. Category Analysis
  const catSheet = workbook.addWorksheet('Category Analysis');
  catSheet.columns = [
    { header: 'Category', key: 'category', width: 28 },
    { header: 'Kind', key: 'kind', width: 14 },
    { header: 'Transactions', key: 'count', width: 14 },
    { header: 'Total (INR)', key: 'total', width: 18 },
  ];
  styleHeaderRow(catSheet.getRow(1));
  for (const item of report.categoryBreakdown) {
    const r = catSheet.addRow({
      category: item.categoryName,
      kind: item.kind,
      count: item.transactionCount,
      total: paiseToInrNumber(item.totalPaise),
    });
    r.getCell('total').numFmt = INR_FORMAT;
  }
  if (report.categoryBreakdown.length > 0) {
    const endRow = report.categoryBreakdown.length + 1;
    const totalRow = catSheet.addRow({
      category: 'TOTAL',
      count: { formula: `SUM(C2:C${endRow})` },
      total: { formula: `SUM(D2:D${endRow})` },
    });
    totalRow.font = { bold: true };
    totalRow.getCell('total').numFmt = INR_FORMAT;
  }

  // 4. Salary & Payouts
  const salarySheet = workbook.addWorksheet('Salary & Payouts');
  salarySheet.columns = [
    { header: 'Platform', key: 'platform', width: 16 },
    { header: 'Start Date', key: 'start', width: 13 },
    { header: 'End Date', key: 'end', width: 13 },
    { header: 'Expected Date', key: 'expectedDate', width: 14 },
    { header: 'Status', key: 'status', width: 18 },
    { header: 'Gross (INR)', key: 'gross', width: 15 },
    { header: 'Incentives (INR)', key: 'incentives', width: 15 },
    { header: 'Est. TDS (INR)', key: 'estTds', width: 15 },
    { header: 'Expected Net (INR)', key: 'expectedNet', width: 18 },
    { header: 'Actual Net (INR)', key: 'actualNet', width: 18 },
    { header: 'Variance (INR)', key: 'variance', width: 16 },
  ];
  styleHeaderRow(salarySheet.getRow(1));
  for (const s of report.salaryRows) {
    const r = salarySheet.addRow({
      platform: s.period.platform_name,
      start: s.period.period_start,
      end: s.period.period_end,
      expectedDate: s.period.expected_payout_date,
      status: s.reconciliation.recommendedStatus,
      gross: paiseToInrNumber(s.reconciliation.expected.grossEarningsPaise),
      incentives: paiseToInrNumber(s.reconciliation.expected.incentivesPaise),
      estTds: paiseToInrNumber(s.reconciliation.expected.estimatedTdsPaise),
      expectedNet: paiseToInrNumber(s.reconciliation.expected.expectedNetPayoutPaise),
      actualNet: paiseToInrNumber(s.reconciliation.actualNetReceivedPaise),
      variance: paiseToInrNumber(s.reconciliation.varianceNetPaise),
    });
    for (const key of ['gross', 'incentives', 'estTds', 'expectedNet', 'actualNet', 'variance']) {
      r.getCell(key).numFmt = INR_FORMAT;
    }
  }

  // 5. Legacy & Liabilities
  const debtSheet = workbook.addWorksheet('Legacy & Liabilities');
  debtSheet.columns = [
    { header: 'Record Type', key: 'recordType', width: 18 },
    { header: 'Title', key: 'title', width: 28 },
    { header: 'Counterparty', key: 'counterparty', width: 20 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Initial / Principal (INR)', key: 'initial', width: 22 },
    { header: 'Outstanding (INR)', key: 'outstanding', width: 18 },
    { header: 'Cash Isolation Note', key: 'note', width: 32 },
  ];
  styleHeaderRow(debtSheet.getRow(1));
  for (const lc of report.legacyCarries) {
    const r = debtSheet.addRow({
      recordType: 'Legacy Carry',
      title: lc.title,
      counterparty: lc.creditor_name ?? '',
      status: lc.status,
      initial: paiseToInrNumber(lc.initial_amount_paise),
      outstanding: paiseToInrNumber(lc.outstanding_paise),
      note: 'Isolated from Actual Cash Balance',
    });
    r.getCell('initial').numFmt = INR_FORMAT;
    r.getCell('outstanding').numFmt = INR_FORMAT;
  }
  for (const liab of report.liabilities) {
    const r = debtSheet.addRow({
      recordType: 'Active Liability',
      title: liab.title,
      counterparty: liab.lender_name ?? '',
      status: liab.status,
      initial: paiseToInrNumber(liab.principal_paise),
      outstanding: paiseToInrNumber(liab.outstanding_paise),
      note: liab.due_date ? `Due ${liab.due_date}` : 'No fixed due date',
    });
    r.getCell('initial').numFmt = INR_FORMAT;
    r.getCell('outstanding').numFmt = INR_FORMAT;
  }

  // 6. Budgets & Savings
  const planSheet = workbook.addWorksheet('Budgets & Savings');
  planSheet.columns = [
    { header: 'Module', key: 'module', width: 14 },
    { header: 'Name', key: 'name', width: 28 },
    { header: 'Period / Type', key: 'type', width: 18 },
    { header: 'Target / Limit (INR)', key: 'target', width: 20 },
    { header: 'Spent / Saved (INR)', key: 'actual', width: 20 },
    { header: 'Remaining (INR)', key: 'remaining', width: 18 },
    { header: 'Status', key: 'status', width: 16 },
  ];
  styleHeaderRow(planSheet.getRow(1));
  for (const b of report.budgetPerformance) {
    const r = planSheet.addRow({
      module: 'Budget',
      name: b.budget.name,
      type: `${b.budget.period_type} (${b.budget.start_date}..${b.budget.end_date})`,
      target: paiseToInrNumber(b.budget.total_limit_paise),
      actual: paiseToInrNumber(b.actualSpentPaise),
      remaining: paiseToInrNumber(b.remainingPaise),
      status: b.isExceeded ? 'Exceeded' : b.isWarning ? 'Warning' : 'On Track',
    });
    r.getCell('target').numFmt = INR_FORMAT;
    r.getCell('actual').numFmt = INR_FORMAT;
    r.getCell('remaining').numFmt = INR_FORMAT;
  }
  for (const g of report.savingsGoals) {
    const r = planSheet.addRow({
      module: 'Savings Goal',
      name: g.name,
      type: g.goal_type,
      target: paiseToInrNumber(g.target_amount_paise),
      actual: paiseToInrNumber(g.current_amount_paise),
      remaining: paiseToInrNumber(Math.max(0, g.target_amount_paise - g.current_amount_paise)),
      status: g.status,
    });
    r.getCell('target').numFmt = INR_FORMAT;
    r.getCell('actual').numFmt = INR_FORMAT;
    r.getCell('remaining').numFmt = INR_FORMAT;
  }

  return workbook.xlsx.writeBuffer();
}

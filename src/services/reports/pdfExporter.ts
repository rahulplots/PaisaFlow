import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatInr, type GeneratedReport } from '@/domain/finance';
import type { AccountBalanceViewRow, CategoryRow } from '@/types/database';

type JsPdfWithTable = jsPDF & { lastAutoTable?: { finalY: number } };

/**
 * Formats integer paise for standard PDF fonts (replacing ₹ with "INR " to avoid glyph issues).
 */
function pdfMoney(paise: number, showPaise = true): string {
  return formatInr(paise, { showPaise }).replace('₹', 'INR ');
}

function getNextY(doc: JsPdfWithTable, fallback: number): number {
  return (doc.lastAutoTable?.finalY ?? fallback) + 10;
}

/**
 * Generates a branded PaisaFlow PDF financial report with reconciled totals,
 * clear Actual vs Estimated/Historical labels, and optional vector bar chart.
 */
export function generateReportPdfBlob(
  report: GeneratedReport,
  context: {
    accounts: ReadonlyArray<Pick<AccountBalanceViewRow, 'account_id' | 'name'>>;
    categories: ReadonlyArray<Pick<CategoryRow, 'id' | 'name'>>;
    showPaise?: boolean;
  }
): Blob {
  const showPaise = context.showPaise ?? true;
  const accountMap = new Map(context.accounts.map((a) => [a.account_id, a.name]));
  const categoryMap = new Map(context.categories.map((c) => [c.id, c.name]));

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithTable;
  const pageWidth = doc.internal.pageSize.getWidth();

  // Branded Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(0, 28, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('PaisaFlow', 14, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(report.meta.title, 14, 19);
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Period: ${report.meta.filters.startDate || 'All'} to ${report.meta.filters.endDate || 'All'}  |  Generated: ${report.meta.generatedAtIso.slice(0, 19).replace('T', ' ')} (${report.meta.timeZone})`,
    14,
    24.5
  );

  // Summary KPI Table (Explicit Actual vs Estimate separation)
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Financial Summary (Actual Cash vs Isolated Debt & Estimates)', 14, 37);

  const summaryBody: string[][] = [
    ['Actual Bank & Cash Balance', pdfMoney(report.liquiditySnapshot.actualCashBalancePaise, showPaise), 'ACTUAL CASH'],
    ['Active Commitments + Reserved Savings', pdfMoney(report.liquiditySnapshot.activeCommitmentsPaise + report.liquiditySnapshot.reservedSavingsPaise, showPaise), 'RESERVED'],
    ['Safe-to-Spend Balance', pdfMoney(report.liquiditySnapshot.safeToSpendPaise, showPaise), 'AVAILABLE LIQUIDITY'],
    ['Period Posted Income', pdfMoney(report.periodTotals.totalIncomePaise, showPaise), 'ACTUAL POSTED'],
    ['Period Posted Expenses', pdfMoney(report.periodTotals.totalExpensePaise, showPaise), 'ACTUAL POSTED'],
    ['Period Debt Repayments', pdfMoney(report.periodTotals.totalRepaymentPaise, showPaise), 'ACTUAL POSTED'],
    ['Net Period Cash Flow', pdfMoney(report.periodTotals.netCashFlowPaise, showPaise), 'ACTUAL POSTED'],
    ['Posted / Voided Excluded Count', `${report.meta.postedTransactionCount} posted / ${report.meta.voidedExcludedCount} voided excluded`, 'RECONCILED'],
  ];

  if (report.meta.filters.includeLegacyCarry || report.legacyCarries.length > 0) {
    summaryBody.push([
      'Legacy Carry Outstanding (Not deducted from bank)',
      pdfMoney(report.liquiditySnapshot.legacyOutstandingPaise, showPaise),
      'HISTORICAL NON-CASH',
    ]);
  }
  if (report.forecast) {
    summaryBody.push([
      `14-Day Projected Ending Balance (${report.forecast.assumptions.startDate} to ${report.forecast.assumptions.endDate})`,
      pdfMoney(report.forecast.projectedEndingBalancePaise, showPaise),
      'ESTIMATE (NON-GUARANTEED)',
    ]);
  }

  autoTable(doc, {
    startY: 40,
    head: [['Metric', 'Value', 'Classification']],
    body: summaryBody,
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' }, 2: { fontSize: 7.5 } },
    margin: { left: 14, right: 14 },
  });

  let cursorY = getNextY(doc, 100);

  // Optional vector bar chart when Include Charts is selected
  if (report.meta.filters.includeCharts && report.categoryBreakdown.length > 0) {
    const topCategories = report.categoryBreakdown.slice(0, 6);
    const maxVal = Math.max(...topCategories.map((c) => c.totalPaise), 1);

    if (cursorY > 220) {
      doc.addPage();
      cursorY = 20;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Top Categories Visual Distribution', 14, cursorY);
    cursorY += 5;

    const barMaxWidth = 95;
    for (const item of topCategories) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(item.categoryName.slice(0, 24), 14, cursorY + 3.5);

      const width = Math.max(2, (item.totalPaise / maxVal) * barMaxWidth);
      if (item.kind === 'income') {
        doc.setFillColor(16, 185, 129);
      } else if (item.kind === 'repayment') {
        doc.setFillColor(6, 182, 212);
      } else {
        doc.setFillColor(245, 158, 11);
      }
      doc.rect(65, cursorY, width, 4.2, 'F');

      doc.setTextColor(15, 23, 42);
      doc.text(pdfMoney(item.totalPaise, showPaise), 164, cursorY + 3.5);
      cursorY += 7;
    }
    cursorY += 4;
  }

  // Category Breakdown Table
  if (report.categoryBreakdown.length > 0) {
    if (cursorY > 240) {
      doc.addPage();
      cursorY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Category Breakdown', 14, cursorY);
    autoTable(doc, {
      startY: cursorY + 3,
      head: [['Category', 'Kind', 'Count', 'Total']],
      body: report.categoryBreakdown.map((c) => [
        c.categoryName,
        c.kind,
        String(c.transactionCount),
        pdfMoney(c.totalPaise, showPaise),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } },
      margin: { left: 14, right: 14 },
    });
    cursorY = getNextY(doc, cursorY + 30);
  }

  // Salary & Payouts Section
  if (report.salaryRows.length > 0) {
    if (cursorY > 235) {
      doc.addPage();
      cursorY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Salary & Payout Reconciliation (Expected Estimate vs Actual Bank Credit)', 14, cursorY);
    autoTable(doc, {
      startY: cursorY + 3,
      head: [['Period', 'Status', 'Gross + Inc', 'Est. TDS', 'Expected Net', 'Actual Net', 'Variance']],
      body: report.salaryRows.map((s) => [
        `${s.period.period_start}..${s.period.period_end}`,
        s.reconciliation.recommendedStatus,
        pdfMoney(s.reconciliation.expected.grossEarningsPaise + s.reconciliation.expected.incentivesPaise, showPaise),
        pdfMoney(s.reconciliation.expected.estimatedTdsPaise, showPaise),
        pdfMoney(s.reconciliation.expected.expectedNetPayoutPaise, showPaise),
        pdfMoney(s.reconciliation.actualNetReceivedPaise, showPaise),
        pdfMoney(s.reconciliation.varianceNetPaise, showPaise),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5 },
      margin: { left: 14, right: 14 },
    });
    cursorY = getNextY(doc, cursorY + 30);
  }

  // Legacy Carry Section (Isolated)
  if (report.legacyCarries.length > 0) {
    if (cursorY > 235) {
      doc.addPage();
      cursorY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Legacy Carry Obligations (Isolated Historical Debt)', 14, cursorY);
    autoTable(doc, {
      startY: cursorY + 3,
      head: [['Title', 'Creditor', 'Status', 'Initial', 'Outstanding']],
      body: report.legacyCarries.map((l) => [
        l.title,
        l.creditor_name ?? '-',
        l.status,
        pdfMoney(l.initial_amount_paise, showPaise),
        pdfMoney(l.outstanding_paise, showPaise),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      margin: { left: 14, right: 14 },
    });
    cursorY = getNextY(doc, cursorY + 30);
  }

  // Transactions Ledger Table
  if (cursorY > 235) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(`Filtered Transactions (${report.transactions.length})`, 14, cursorY);

  const txnHead = [
    'Date',
    'Status',
    'Type',
    'Account',
    'Category',
    'Description',
    'Amount',
    ...(report.meta.filters.includeNotes ? ['Notes'] : []),
  ];
  const txnBody =
    report.transactions.length > 0
      ? report.transactions.map((t) => [
          t.txn_date,
          t.status,
          t.txn_type,
          accountMap.get(t.account_id) ?? '',
          t.category_id ? categoryMap.get(t.category_id) ?? 'Uncategorized' : 'Uncategorized',
          t.description,
          pdfMoney(t.amount_paise, showPaise),
          ...(report.meta.filters.includeNotes ? [t.notes ?? ''] : []),
        ])
      : [['No matching transactions for the selected filters.', '', '', '', '', '', '']];

  autoTable(doc, {
    startY: cursorY + 3,
    head: [txnHead],
    body: txnBody,
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5 },
    margin: { left: 14, right: 14 },
  });

  return doc.output('blob');
}

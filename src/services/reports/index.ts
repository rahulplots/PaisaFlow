export { generateReportCsv } from './csvExporter';
export { generateReportExcelBuffer } from './excelExporter';
export { generateReportPdfBlob } from './pdfExporter';

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

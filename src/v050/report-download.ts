export function downloadReportCsv(filename: string, columns: readonly string[], values: readonly (string | bigint)[]) {
  const url = URL.createObjectURL(new Blob([columns.join(','), '\r\n', values.join(','), '\r\n'], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

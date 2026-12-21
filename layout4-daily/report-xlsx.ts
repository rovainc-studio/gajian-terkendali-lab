import ExcelJS from 'exceljs';
import type { HistoryReport } from './history-export';

export async function reportXlsx(report: HistoryReport) {
  const book = new ExcelJS.Workbook();
  function sheet(name: string, headers: string[], widths: number[], rows: (string | bigint | Date)[][]) {
    const page = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    page.columns = widths.map((width, i) => ({ header: headers[i], width }));
    page.autoFilter = { from: {row: 1, column: 1}, to: {row: rows.length + 1, column: widths.length} };
    rows.forEach(row => page.addRow(row.map(value => {
      // Plain strings are stored as shared strings, never as formula objects.
      if (typeof value !== 'bigint') return value;
      if (value > 999999999999999n || value < -999999999999999n) throw Error('Batas presisi Excel');
      return Number(value);
    })));
    page.eachRow((row, index) => {
      let lines = 1;
      row.eachCell((cell, col) => {
        const number = typeof cell.value === 'number';
        if (number) cell.numFmt = '"Rp" #,##0;[Red]("Rp" #,##0);"Rp" 0';
        if (cell.value instanceof Date) cell.numFmt = 'yyyy-mm-dd';
        if (typeof cell.value === 'string') lines = Math.max(lines, cell.value.split('\n')
          .reduce((n, line) => n + Math.max(1, Math.ceil(line.length * 1.45 / widths[col - 1])), 0));
        cell.font = { name: 'Calibri', size: 11, bold: index === 1, color: { argb: index === 1 ? 'FFFFFFFF' : 'FF183F35' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: index === 1 ? 'FF194F40' : index % 2 ? 'FFEAF2ED' : 'FFFFFFFF' } };
        cell.alignment = { vertical: 'middle', wrapText: !number, horizontal: number ? 'right' : 'left' };
      });
      row.height = Math.min(409, Math.max(index === 1 ? 42 : 24, 17 * lines + 6));
    });
  }
  const date = (day: string) => new Date(day + 'T00:00:00Z');
  sheet('Ringkasan', ['Riwayat transaksi', 'Nilai'], [36, 54], [['Cakupan', report.scope], ...report.summary,
    ['Pembayaran cicilan', report.paid], ['Catatan', 'Cicilan sudah tercakup dalam arus kas. Arus kas bersih bukan saldo akhir.']]);
  sheet('Transaksi', report.columns, [17,22,32,28,28,32,32,32,32,32,32,32,55,28,32,32,32],
    report.rows.map(({ cells, draft }) => [date(draft.date), ...cells.slice(1)]));
  sheet('Anggaran', ['Kelompok anggaran', 'Realisasi tanpa biaya (Rp)'], [38,36], report.budgets);
  sheet('Cicilan', ['Tanggal', 'Cicilan', 'Debit (Rp)', 'Pokok (Rp)', 'Biaya (Rp)', 'Belum terklasifikasi (Rp)'], [17,36,32,32,32,32],
    report.rows.filter(r => r.payment).map(r => [date(r.draft.date), r.label, r.amount, r.capital, r.loanFee, r.unresolved]));
  sheet('Kategori', ['Kategori pengeluaran', 'Jumlah (Rp)'], [42,32], report.categories);
  return book.xlsx.writeBuffer();
}

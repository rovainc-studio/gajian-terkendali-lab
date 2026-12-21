import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import font from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf?inline';
import symbol from '../layout4-connected/a2-symbol.png?inline';
import type { HistoryReport } from './history-export';

const rp = (value: bigint) => 'Rp ' + value.toLocaleString('id-ID');
export function reportPdf(report: HistoryReport) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true });
  const forest = '#164838', sage = '#E6EFE8';
  doc.addFileToVFS('GT.ttf', font.split(',')[1]);
  doc.addFont('GT.ttf', 'GT', 'normal');
  doc.setFont('GT').setTextColor(forest);
  doc.setFontSize(26).text('Rekap transaksi', 38, 100);
  const scope = doc.setFontSize(10).splitTextToSize(report.scope, 515);
  doc.text(scope, 38, 123);
  let y = 132 + scope.length * 12;
  function table(head: string[], body: string[][], widths: number[], numeric = 1) {
    if (y > 705) { doc.addPage(); y = 68; }
    autoTable(doc, {
      startY: y, tableWidth: 519, head: [head], body, showHead: 'everyPage', rowPageBreak: 'avoid',
      margin: { top: 68, bottom: 60, left: 38, right: 38 },
      styles: { font: 'GT', fontSize: 9, cellPadding: 6, textColor: forest, overflow: 'linebreak' },
      headStyles: { fillColor: forest, textColor: '#ffffff', fontStyle: 'normal' },
      alternateRowStyles: { fillColor: sage },
      columnStyles: Object.fromEntries(widths.map((cellWidth, i) => [i, { cellWidth, halign: i >= numeric ? 'right' : 'left' }])),
      didParseCell: cell => {
        if (cell.section === 'head' && cell.column.index >= numeric) cell.cell.styles.halign = 'right';
        if (cell.column.index >= numeric && cell.cell.raw && String(cell.cell.raw).length > 18) cell.cell.styles.fontSize = 7;
      },
    });
    y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  }
  table(['Arus kas · bukan saldo akhir', 'Jumlah'], report.summary.map(([k,v]) => [k,rp(v)]), [310,209]);
  if (report.categories.length) {
    const total = report.summary[1][1];
    table(['Distribusi pengeluaran', 'Porsi', 'Jumlah'], report.categories.map(([k,v]) =>
      [k, v * 1000n < total ? '<0,1%' : (Number((v * 1000n + total / 2n) / total) / 10).toLocaleString('id-ID') + '%', rp(v)]), [255,75,189]);
  }
  if (report.budgets.length) table(['Anggaran', 'Realisasi tanpa biaya'], report.budgets.map(([k,v]) => [k,rp(v)]), [310,209]);
  if (report.paid) table(['Cicilan · sudah termasuk dalam arus kas', 'Debit'], [['Total pembayaran', rp(report.paid)]], [310,209]);
  table(['Tanggal', 'Transaksi / catatan', 'Nominal', 'Perubahan kas'], report.rows.map(r =>
    [r.draft.date, [r.type + ' · ' + r.label, r.account + (r.destination ? ' → ' + r.destination : ''), r.draft.note].filter(Boolean).join('\n'),
      rp(r.amount), rp(r.cash)]), [71,192,128,128], 2);
  const count = doc.getNumberOfPages();
  for (let i = 1; i <= count; i++) {
    doc.setPage(i);
    doc.addImage(symbol, 'PNG', 36, 21, 30, 30);
    doc.setFont('GT').setTextColor(forest).setFontSize(10).text('GAJIAN TERKENDALI    /    2.0', 75, 40);
    doc.setDrawColor('#95B8A4').line(38, 795, 557, 795);
    doc.setFontSize(9).text('GT2    /    Riwayat transaksi', 38, 812).text(i + '  /  ' + count, 557, 812, { align: 'right' });
  }
  return doc.output('arraybuffer');
}

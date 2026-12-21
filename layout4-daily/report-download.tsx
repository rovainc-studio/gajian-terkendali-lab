import { useState, type ReactNode } from 'react';
import { Button } from '../src/m2/ui';
import type { RecordEntry, State } from '../engineering/layout4/finance';
import { historyReport, reportCsv, selectEntries, historyEntryLabel, type Entry } from './history-export';

export function ReportDownload({ entries, records, state, kind, blocked, children }: {
  entries: Entry[]; records: readonly RecordEntry[]; state: State; kind: string; blocked: boolean; children?: ReactNode;
}) {
  const [format, setFormat] = useState('csv');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const labels = new Map(entries.map(e => [e.draft.categoryId, e.payment ? 'Cicilan' : historyEntryLabel(state, e)]));
  const rows = selectEntries(entries, from, to, category);
  const scope = (from || rows.at(-1)?.draft.date || "Awal") + ' s.d. ' + (to || rows[0]?.draft.date || 'akhir')
    + ' · Jenis ' + kind + ' · ' + (labels.get(category) || 'Semua kategori') + ' · ' + rows.length + ' transaksi';
  async function download() {
    if (blocked || busy || !rows.length) return;
    setBusy(true);
    setStatus('Menyiapkan ' + format.toUpperCase() + '…');
    try {
      const report = historyReport(rows, state, records, scope);
      const blob = format === 'csv' ? new Blob([reportCsv(report)], { type: 'text/csv;charset=utf-8' })
        : format === 'xlsx' ? new Blob([await (await import('./report-xlsx')).reportXlsx(report)],
          { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
        : new Blob([(await import('./report-pdf')).reportPdf(report)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const anchor = Object.assign(document.createElement('a'), { href: url, download: 'gt2-transaksi-' + state.today + '.' + format });
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setStatus('Permintaan unduh ' + format.toUpperCase() + ' dikirim ke browser. Periksa folder unduhan.');
    } catch {
      setStatus('Gagal membuat laporan. Coba periode lebih pendek, periksa koneksi atau pilih CSV.');
    } finally { setBusy(false); }
  }
  return <fieldset disabled={busy} onChange={() => setStatus('')} style={{ minWidth: 0, display: 'grid', gap: 10 }}>
    <legend>Filter khusus unduhan</legend>
    <label>Dari <input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
    <label>Sampai <input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
    <label>Kategori <select style={{ maxWidth: '100%' }} value={category} onChange={e => setCategory(e.target.value)}>
      <option value="">Semua kategori</option>
      {[...labels].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <label>Format <select value={format} onChange={e => setFormat(e.target.value)}>
      <option value="csv">CSV · Data transaksi</option><option value="xlsx">XLSX · Lima lembar</option><option value="pdf">PDF · A4</option>
    </select></label>
    <small>{scope}</small>
    <Button onClick={download} disabled={blocked || busy || !rows.length}>{children}Unduh rekap transaksi</Button>
    <span role="status">{from && to && from > to ? 'Periksa urutan tanggal.' : !rows.length ? 'Tidak ada transaksi yang sesuai.' : status}</span>
  </fieldset>;
}

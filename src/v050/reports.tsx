import { useMemo, useState } from 'react';
import { cyclesThrough } from '../../engineering/m3_1-native/payday-plan';
import { Button, Feedback, Input, Select } from '../m2/ui';
import { money } from '../native-preview/presentation';
import { compareReports, daysBetween, reportRange } from './report';
import type { ReportCategory, ReportPeriod, ReportRange, ReportTotals } from './report';
import type { Workspace } from './notebook';
import { cycleText, dateText, Panel, PanelHead, Progress, ScreenHead } from './views';

export type ReportDrill = { label: string; range: ReportRange; categoryKey?: string };
const metrics = [
  ['income', 'Pemasukan'], ['expense', 'Pengeluaran ekonomi'], ['financing', 'Pencairan pinjaman (bruto)'],
  ['principal', 'Pokok utang dibayar'], ['savings', 'Perpindahan ke tabungan (neto)'],
  ['adjustments', 'Penyesuaian saldo'], ['unknown', 'Arus keluar belum terklasifikasi'],
  ['unmapped', 'Biaya belum dipetakan ke anggaran'],
] as const;
const periodLabel = (range: ReportRange) => dateText(range.start, true) + ' – ' + dateText(range.end, true);

function downloadReport(range: ReportRange, observed: ReportRange, totals: ReportTotals,
  status: string, classificationPartial: boolean) {
  const columns = [
    'awal_periode', 'akhir_periode', 'awal_tercakup', 'akhir_tercakup', 'cakupan', 'klasifikasi',
    ...metrics.map(([key]) => key + '_idr'), 'opening_idr', 'closing_idr', 'net_idr',
  ];
  const values = [range.start, range.end, observed.start, observed.end, status, classificationPartial ? 'partial' : 'confirmed',
    ...metrics.map(([key]) => totals[key]), totals.opening, totals.closing, totals.net];
  const url = URL.createObjectURL(new Blob([columns.join(','), '\r\n', values.join(','), '\r\n'], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'gt2-contoh-' + range.start + '_' + range.end + '.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ExpenseBreakdown({ rows, total, onOpen }: {
  rows: ReportCategory[];
  total: bigint; onOpen: (label: string, categoryKey: string) => void;
}) {
  if (!rows.length) return <p className="v-empty">Tidak ada pengeluaran ekonomi tercatat.</p>;
  return <ul className="v-breakdown">{rows.map(row => <li key={row.key}>
    <div><button type="button" onClick={() => onOpen(row.name, row.key)}>{row.name}</button><strong>{money(String(row.amount))}</strong></div>
    <Progress actual={String(row.amount)} target={String(total)} title={row.name + ' dari pengeluaran ekonomi'} />
  </li>)}</ul>;
}

export function Reports({ state, drill, local }: { state: Workspace; drill: (scope: ReportDrill) => void; local: boolean }) {
  const [period, setPeriod] = useState<ReportPeriod>('cycle');
  const [cycle, setCycle] = useState('');
  const [month, setMonth] = useState(state.native.today.slice(0, 7));
  const [year, setYear] = useState(state.native.today.slice(0, 4));
  const [custom, setCustom] = useState({ start: state.native.today.slice(0, 7) + '-01', end: state.native.today });
  const cycles = useMemo(() => cyclesThrough(state.native.today, state.payday), [state.native.today, state.payday]);
  const anchor = period === 'cycle' ? cycle : period === 'month' ? month : year;
  const range = useMemo(() => reportRange(state, period, anchor, custom), [state, period, anchor, custom]);
  const report = useMemo(() => range ? compareReports(state, range) : null, [state, range]);
  const current = report?.current;
  const previous = report?.previous;
  const confirmed = current && 'totals' in current ? current : null;
  const years = Array.from({ length: +state.native.today.slice(0, 4) - +state.native.baseline.date.slice(0, 4) + 1 },
    (_, index) => String(+state.native.today.slice(0, 4) - index));
  const open = (label: string, categoryKey?: string) => { if (confirmed) drill({ label, range: confirmed.observed, categoryKey }); };
  return <>
    <ScreenHead title="Laporan" subtitle="Arus kas dan pengeluaran per periode." actions={local && range && confirmed &&
      <Button onClick={() => downloadReport(range, confirmed.observed, confirmed.totals, confirmed.status, confirmed.classificationPartial)}>Unduh CSV contoh</Button>} />
    <Panel className="v-report-period">
      <Select label="Jenis periode" value={period} onChange={event => setPeriod(event.target.value as ReportPeriod)}>
        <option value="cycle">Siklus gajian</option><option value="month">Bulanan</option>
        <option value="year">Tahunan</option><option value="custom">Tanggal pilihan</option>
      </Select>
      {period === 'cycle' && cycles.length > 1 && <Select label="Siklus laporan" value={cycle} onChange={event => setCycle(event.target.value)}>
        <option value="">Siklus berjalan</option>
        {cycles.slice(1).map(item => <option value={item.start} key={item.start}>{cycleText(item)}</option>)}
      </Select>}
      {period === 'month' && <div className="v-date-grid">
        <Select label="Bulan" value={month.slice(5)} onChange={event => setMonth(month.slice(0, 5) + event.target.value)}>
          {Array.from({ length: 12 }, (_, index) => {
            const value = String(index + 1).padStart(2, '0');
            return <option value={value} key={value}>{new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' })
              .format(new Date('2026-' + value + '-01T00:00:00Z'))}</option>;
          })}
        </Select>
        <Select label="Tahun" value={month.slice(0, 4)} onChange={event => setMonth(event.target.value + month.slice(4))}>
          {years.map(value => <option key={value}>{value}</option>)}
        </Select>
      </div>}
      {period === 'year' && <Select label="Tahun" value={year} onChange={event => setYear(event.target.value)}>
        {years.map(value => <option key={value}>{value}</option>)}
      </Select>}
      {period === 'custom' && <div className="v-date-grid">
        <Input label="Awal periode" type="date" value={custom.start} onChange={event => setCustom({ ...custom, start: event.target.value })} />
        <Input label="Akhir periode" type="date" value={custom.end} onChange={event => setCustom({ ...custom, end: event.target.value })} />
      </div>}
      {range && <p className="v-note">{periodLabel(range)}</p>}
    </Panel>
    {!range && <Feedback tone="validation">{period === 'cycle' ? 'Siklus gajian belum tersedia.' : 'Periksa tanggal awal dan akhir periode.'}</Feedback>}
    {current?.status === 'missing' && <Panel><p className="v-empty">Tidak ada cakupan ledger untuk periode ini.</p></Panel>}
    {current?.status === 'unconfirmed' && <Feedback tone="pending">Arus kas belum terkonfirmasi. Angka muncul setelah histori dan saldo dapat direkonsiliasi.</Feedback>}
    {confirmed && <>
      {confirmed.status === 'partial' && <Feedback tone="pending">
        {range && (confirmed.observed.start !== range.start || confirmed.observed.end !== range.end) &&
          <>{confirmed.observed.start === range.start ? 'Angka tersedia sampai tanggal tercatat. ' : 'Cakupan awal sebagian. '}
            Data mencakup {periodLabel(confirmed.observed)}. </>}
        {confirmed.classificationPartial && 'Sebagian debit masih menunggu klasifikasi.'}
      </Feedback>}
      <Panel className="v-report-balance">
        <div><span>Kas awal periode tercakup</span><strong>{money(String(confirmed.totals.opening))}</strong></div>
        <div><span>Perubahan kas bersih</span><strong>{money(String(confirmed.totals.net), true)}</strong></div>
        <div><span>Kas akhir periode tercakup</span><strong>{money(String(confirmed.totals.closing))}</strong></div>
      </Panel>
      <div className="v-grid">
        <Panel>
          <PanelHead title="Rincian arus kas" action={confirmed.eventIds.length > 0 &&
            <Button variant="quiet" onClick={() => open('Arus kas laporan')}>Lihat di Riwayat</Button>} />
          <dl className="v-facts">
            {metrics.map(([key, label]) => <div key={key}><dt>{label}</dt>
              <dd>{money(String(confirmed.totals[key]), key === 'savings' || key === 'adjustments')}</dd></div>)}
          </dl>
          <p className="v-note">Kas awal ditambah perubahan bersih menghasilkan kas akhir. Perpindahan tabungan terjadi antarrekening sendiri.</p>
        </Panel>
        <div className="v-stack">
          <Panel>
            <PanelHead title="Pengeluaran per kategori" />
            {confirmed.expenseDays > 0 && <p className="v-note v-report-pattern">
              {confirmed.classificationPartial ? 'Pengeluaran terklasifikasi' : 'Pengeluaran tercatat'} pada <strong>{confirmed.expenseDays} hari</strong>.
              {' '}Rata-rata <strong>{money(String(confirmed.totals.expense / BigInt(daysBetween(confirmed.observed.start, confirmed.observed.end) + 1)))}</strong>
              {' '}per hari tercakup.
            </p>}
            <ExpenseBreakdown rows={confirmed.categories} total={confirmed.totals.expense} onOpen={open} />
          </Panel>
          <Panel><PanelHead title="Bandingkan periode" />
            {previous && report?.comparisonRange && !confirmed.classificationPartial ? <>
              <p className="v-note">{periodLabel(report.comparisonRange)} · {daysBetween(previous.observed.start, previous.observed.end) + 1} hari</p>
              <dl className="v-facts">
                <div><dt>Perubahan pemasukan</dt><dd>{money(String(confirmed.totals.income - previous.totals.income), true)}</dd></div>
                <div><dt>Perubahan pengeluaran</dt><dd>{money(String(confirmed.totals.expense - previous.totals.expense), true)}</dd></div>
              </dl>
            </> : <p className="v-note">Perbandingan menunggu cakupan dan klasifikasi lengkap pada dua rentang dengan jumlah hari yang sama.</p>}
          </Panel>
        </div>
      </div>
    </>}
  </>;
}

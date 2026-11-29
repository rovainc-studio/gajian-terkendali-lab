import { useState } from 'react';
import { summarize } from '../finance/ledger';
import { accountLabels, expenditure, reserved, reserves, rupiah, shortDate } from './demo';
import type { DemoRow } from './demo';
import { Button, Card, Chart, Empty, Feedback, Icon, Table } from './ui';

export type FormatMoney = (value: number | bigint) => string;
const kindIcons = { Pemasukan: 'arrow-up', Pengeluaran: 'arrow-down', Transfer: 'transfer-horizontal' };

function TransactionName({ row }: { row: DemoRow }) {
  return <div className="transaction-name">
    <span className={'tile ' + (row.kind === 'Pemasukan' ? 'positive' : '')}><Icon name={kindIcons[row.kind] + '-bold-duotone'} /></span>
    <div><strong>{row.note || row.category}</strong><small>{row.kind} · {row.category}</small></div>
  </div>;
}

export function TransactionTable({ rows, money }: { rows: DemoRow[]; money: FormatMoney }) {
  if (!rows.length) return <Empty title="Transaksi tidak ditemukan">Ubah pencarian atau catat transaksi demo baru.</Empty>;
  const entries = rows.map(row => ({
    row, account: accountLabels[row.account] + (row.destination ? ' → ' + accountLabels[row.destination] : ''),
    amount: money(row.kind === 'Pengeluaran' ? -row.amount : row.amount),
    fee: row.fee > 0 ? <small>Biaya {money(row.fee)}</small> : null,
  }));
  return <>
    <ul className="transaction-list" aria-label="Daftar transaksi">
      {entries.map(({ row, account, amount, fee }) => <li key={row.id}>
        <TransactionName row={row} />
        <div className="numeric"><strong>{amount}</strong>{fee}</div>
        <small className="transaction-meta">{shortDate(row.date)} · {account}</small>
      </li>)}
    </ul>
    <div className="transaction-table">
      <Table label="Daftar transaksi" headers={['Transaksi', 'Tanggal', 'Rekening', 'Nominal']}>
        {entries.map(({ row, account, amount, fee }) => <tr key={row.id}>
          <th scope="row"><TransactionName row={row} /></th>
          <td>{shortDate(row.date)}</td>
          <td>{account}</td>
          <td className="numeric">{amount}{fee}</td>
        </tr>)}
      </Table>
    </div>
  </>;
}

function Metrics({ rows, money }: { rows: DemoRow[]; money: FormatMoney }) {
  const totals = summarize(rows);
  const free = BigInt(totals.cash) - BigInt(reserved);
  const metrics = [
    { label: 'Aman dibelanjakan', amount: (free > 0n ? free : 0n) / 20n, icon: 'shield-check', note: 'per hari · simulasi 20 hari' },
    { label: 'Total saldo kas', amount: totals.cash, icon: 'wallet', note: 'Seluruh rekening demo' },
    { label: 'Pemasukan', amount: totals.income, icon: 'arrow-up', note: 'Total pemasukan eksternal' },
    { label: 'Pengeluaran', amount: totals.expense, icon: 'arrow-down', note: 'Termasuk biaya transaksi' },
  ];
  return <div className="metric-grid">
    {metrics.map((item, index) => <Card className={'metric ' + (index === 0 ? 'hero-metric' : index === 1 ? 'cash-metric' : '')} key={item.label}>
      <div className="metric-label"><h2>{item.label}</h2><span className="tile"><Icon name={item.icon + '-bold-duotone'} /></span></div>
      <strong className="metric-value">{money(item.amount)}</strong>
      <p>{item.note}</p>
    </Card>)}
  </div>;
}

export function Allocation({ rows, money }: { rows: DemoRow[]; money: FormatMoney }) {
  const cash = summarize(rows).cash;
  const free = BigInt(cash) - BigInt(reserved);
  let available = Math.max(cash, 0);
  return <Card className="allocation">
    <h2>Alokasi dana demo</h2>
    <p className="muted">Prioritas sampai pemasukan berikutnya.</p>
    <ul>
      {reserves.map(item => {
        const funded = Math.min(available, item.amount);
        available -= funded;
        return <li key={item.label}>
          <span>{item.label}{funded < item.amount && <small className="shortfall">Kurang {money(item.amount - funded)}</small>}</span>
          <strong>{money(item.amount)}</strong>
        </li>;
      })}
      <li><span>Saldo bebas</span><strong>{money(free)}</strong></li>
    </ul>
    {free < 0n && <p className="shortfall"><Icon name="danger-triangle-bold-duotone" /> Tinjau alokasi yang belum terpenuhi sebelum menambah pengeluaran.</p>}
  </Card>;
}

function Spending({ rows, money }: { rows: DemoRow[]; money: FormatMoney }) {
  const [selected, setSelected] = useState(3);
  const periods = [
    { label: '1–7 Nov', start: '2026-11-01', end: '2026-11-07' },
    { label: '8–14 Nov', start: '2026-11-08', end: '2026-11-14' },
    { label: '15–21 Nov', start: '2026-11-15', end: '2026-11-21' },
    { label: '22–30 Nov', start: '2026-11-22', end: '2026-11-30' },
  ].map(period => ({ ...period, ...summarize(rows.filter(row => row.date >= period.start && row.date <= period.end)) }));
  const max = Math.max(1, ...periods.flatMap(period => [period.income, period.expense]));
  const period = periods[selected];
  return <Chart title="Arus kas" description="November 2026 · pilih rentang tanggal untuk melihat rincian">
    <div className="chart-legend"><span><i className="income-key" /> Pemasukan</span><span><i className="expense-key" /> Pengeluaran</span></div>
    <div className="bars">
      {periods.map((item, index) => <button key={item.label} aria-pressed={selected === index}
        aria-label={item.label + ', pemasukan ' + money(item.income) + ', pengeluaran ' + money(item.expense)}
        onClick={() => setSelected(index)}>
        <span className="bar-pair" aria-hidden="true">
          <i className="income-key" style={{ height: (item.income / max * 100) + '%' }} />
          <i className="expense-key" style={{ height: (item.expense / max * 100) + '%' }} />
        </span>
        <span>{item.label}</span>
      </button>)}
    </div>
    <dl className="chart-detail" aria-live="polite">
      <div><dt>Pemasukan · {period.label}</dt><dd>{money(period.income)}</dd></div>
      <div><dt>Pengeluaran · {period.label}</dt><dd>{money(period.expense)}</dd></div>
    </dl>
  </Chart>;
}

function Breakdown({ rows, money }: { rows: DemoRow[]; money: FormatMoney }) {
  const parts = expenditure(rows).filter(part => part.amount > 0);
  const total = summarize(rows).expense;
  const palette = ['var(--sage-chart)', 'var(--lilac-chart)', 'var(--sand-chart)', 'var(--gray-chart)'];
  return <Chart title="Pengeluaran per kategori" description="Seluruh transaksi demo">
    {parts.length ? <div className="breakdown">
      <div className="ring">
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="17" pathLength="100" stroke="var(--track)" />
          {parts.map((part, index) => {
            const segment = part.amount / total * 100;
            const offset = parts.slice(0, index).reduce((sum, item) => sum + item.amount / total * 100, 0);
            return <circle key={part.label} cx="22" cy="22" r="17" pathLength="100" stroke={palette[index]}
              strokeDasharray={segment + ' ' + (100 - segment)} strokeDashoffset={-offset} />;
          })}
        </svg>
      </div>
      <ul>
        {parts.map((part, index) => <li key={part.label}>
          <span><i style={{ background: palette[index] }} />{part.label}</span>
          <strong>{money(part.amount)}</strong>
        </li>)}
      </ul>
    </div> : <Empty title="Belum ada pengeluaran">Catat pengeluaran demo untuk melihat kategori.</Empty>}
  </Chart>;
}

export function Dashboard({ rows, money }: { rows: DemoRow[]; money: FormatMoney }) {
  const last = [...rows].reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  return <>
    {summarize(rows).cash < reserved && <div className="dashboard-state"><Feedback tone="pending">
      Kas demo belum mencukupi seluruh alokasi. <a href="#rencana">Lihat alokasi</a>
    </Feedback></div>}
    <Metrics rows={rows} money={money} />
    <div className="chart-grid"><Spending rows={rows} money={money} /><Breakdown rows={rows} money={money} /></div>
    <div className="lower-grid">
      <Card className="recent">
        <div className="section-head"><h2>Transaksi terakhir</h2><a className="button quiet" href="#transaksi">Lihat semua</a></div>
        <TransactionTable rows={last} money={money} />
      </Card>
      <Allocation rows={rows} money={money} />
    </div>
  </>;
}

export function privacyMoney(hidden: boolean): FormatMoney {
  return hidden ? () => '••••' : value => rupiah.format(value);
}

export function PrivacyButton({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  return <Button className="square" title={hidden ? 'Tampilkan nominal' : 'Sembunyikan nominal'}
    aria-label={hidden ? 'Tampilkan nominal' : 'Sembunyikan nominal'} onClick={onToggle}>
    <Icon name={hidden ? 'eye-closed-bold-duotone' : 'eye-bold-duotone'} />
  </Button>;
}

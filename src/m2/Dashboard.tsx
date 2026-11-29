import { useLayoutEffect, useRef, useState } from 'react';
import { summarize } from '../finance/ledger';
import { accountLabels, expenditure, reserved, reserves, rupiah, shortDate } from './demo';
import type { DemoRow } from './demo';
import { Button, Card, Chart, Empty, Feedback, Icon, Table } from './ui';

export type FormatMoney = (value: number | bigint) => string;
const transactionTypes = {
  Pemasukan: { style: 'income', icon: 'arrow-up' },
  Pengeluaran: { style: 'expense', icon: 'arrow-down' },
  Transfer: { style: 'transfer', icon: 'transfer-horizontal' },
};

function TransactionName({ row }: { row: DemoRow }) {
  const type = transactionTypes[row.kind];
  return <div className="transaction-name">
    <strong>{row.note || row.category}</strong>
    <div className="transaction-tags">
      <span className={'type-chip ' + type.style}><Icon name={type.icon + '-bold-duotone'} />{row.kind}</span>
      <small>{row.category}</small>
    </div>
  </div>;
}

export function TransactionTable({ rows, money }: { rows: DemoRow[]; money: FormatMoney }) {
  if (!rows.length) return <Empty title="Transaksi tidak ditemukan">Ubah pencarian atau catat transaksi demo baru.</Empty>;
  const entries = rows.map(row => ({
    row, account: accountLabels[row.account] + (row.destination ? ' → ' + accountLabels[row.destination] : ''),
    amount: money(row.kind === 'Pengeluaran' ? -row.amount : row.amount),
    fee: row.fee > 0 ? <small>Biaya {money(row.fee)}</small> : null,
  }));
  const byDate = new Map<string, typeof entries>();
  for (const entry of entries) {
    const items = byDate.get(entry.row.date);
    if (items) items.push(entry);
    else byDate.set(entry.row.date, [entry]);
  }

  function nominal({ row, amount, fee }: typeof entries[number]) {
    return <><strong className={transactionTypes[row.kind].style}>{row.kind === 'Pemasukan' && amount !== '••••' ? '+' : ''}{amount}</strong>{fee}</>;
  }

  return <>
    <div className="transaction-days">
      {[...byDate].map(([date, items]) => <div className="transaction-day" key={date}>
        <h3><time dateTime={date}>{shortDate(date)}</time></h3>
        <ul className="transaction-list" aria-label={'Transaksi ' + shortDate(date)}>
          {items.map(entry => <li key={entry.row.id}>
            <TransactionName row={entry.row} />
            <div className="numeric">{nominal(entry)}</div>
            <small className="transaction-meta">{entry.account}</small>
          </li>)}
        </ul>
      </div>)}
    </div>
    <div className="transaction-table">
      <Table label="Daftar transaksi" headers={['Transaksi', 'Tanggal', 'Rekening', 'Nominal']}>
        {entries.map(entry => <tr key={entry.row.id}>
          <th scope="row"><TransactionName row={entry.row} /></th>
          <td><time dateTime={entry.row.date}>{shortDate(entry.row.date)}</time></td>
          <td>{entry.account}</td>
          <td className="numeric">{nominal(entry)}</td>
        </tr>)}
      </Table>
    </div>
  </>;
}

function MoneyCounter({ target }: { target: bigint }) {
  const displayed = useRef(target);
  const figure = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState(target);
  useLayoutEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const from = displayed.current;
    if (from === target) return;

    let frame = 0;
    function show(next: bigint) {
      displayed.current = next;
      setValue(next);
    }
    function finish() {
      cancelAnimationFrame(frame);
      show(target);
    }
    // Reserve the final height at once. Skip interpolation if the old number would wrap beyond it.
    const visual = figure.current!;
    const lineHeight = Number.parseFloat(getComputedStyle(visual).lineHeight);
    const excessHeight = visual.scrollHeight - visual.clientHeight;
    if (media.matches || excessHeight >= lineHeight / 2 || visual.scrollWidth > visual.clientWidth + 1) {
      finish();
      return;
    }
    const start = performance.now();
    function tick(now: number) {
      const progress = Math.max(0, Math.min((now - start) / 460, 1));
      if (progress === 1) {
        finish();
        return;
      }
      const eased = BigInt(Math.round((1 - (1 - progress) ** 3) * 10000));
      show(from + (target - from) * eased / 10000n);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    media.addEventListener('change', finish);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener('change', finish);
    };
  }, [target]);

  return <span className="money-counter">
    <span className="metric-target">{rupiah.format(target)}</span>
    <span className="metric-figure" ref={figure} aria-hidden="true">{rupiah.format(value)}</span>
  </span>;
}

export function AnimatedMoney({ amount, hidden }: { amount: number | bigint; hidden: boolean }) {
  return hidden ? <span className="metric-figure">••••</span> : <MoneyCounter target={BigInt(amount)} />;
}

function Metrics({ rows, hidden }: { rows: DemoRow[]; hidden: boolean }) {
  const totals = summarize(rows);
  const free = BigInt(totals.cash) - BigInt(reserved);
  const metrics = [
    { label: 'Total saldo rekening', amount: totals.cash, style: 'cash-metric', note: 'Termasuk saldo tabungan' },
    { label: 'Pemasukan', amount: totals.income, style: 'income-metric', note: 'Arus masuk eksternal' },
    { label: 'Pengeluaran', amount: totals.expense, style: 'expense-metric', note: 'Arus keluar eksternal, termasuk biaya' },
  ];
  return <div className="metric-grid">
    <Card className="metric hero-metric">
      <div className="metric-label">
        <h2>Estimasi aman dibelanjakan</h2>
        <span className="tile"><Icon name="shield-check-bold-duotone" /></span>
      </div>
      <strong className="metric-value"><AnimatedMoney amount={(free > 0n ? free : 0n) / 20n} hidden={hidden} /></strong>
      <p>Per hari, dari saldo bebas dibagi 20 hari.</p>
      <a href="#rencana">Lihat rencana alokasi</a>
    </Card>
    {metrics.map(item => <Card className={'metric ' + item.style} key={item.label}>
      <h2>{item.label}</h2>
      <strong className="metric-value"><AnimatedMoney amount={item.amount} hidden={hidden} /></strong>
      <p>{item.note}</p>
    </Card>)}
  </div>;
}

export function Allocation({ rows, money }: { rows: DemoRow[]; money: FormatMoney }) {
  const cash = summarize(rows).cash;
  const free = BigInt(cash) - BigInt(reserved);
  let available = Math.max(cash, 0);
  return <Card className="allocation">
    <h2>Rencana alokasi demo</h2>
    <p className="muted">Dana yang direncanakan sampai gajian. Saldo tiap rekening ada di <a href="#rekening">Rekening</a>.</p>
    <ul>
      {reserves.map(item => {
        const funded = Math.min(available, item.amount);
        available -= funded;
        return <li key={item.label}>
          <span>{item.label}{funded < item.amount && <small className="shortfall">Kurang {money(item.amount - funded)}</small>}</span>
          <strong>{money(item.amount)}</strong>
        </li>;
      })}
      <li className="balance-row"><span>Saldo bebas</span><strong>{money(free)}</strong></li>
    </ul>
    {free < 0n && <p className="shortfall"><Icon name="danger-triangle-bold-duotone" /> Tinjau alokasi yang belum terpenuhi sebelum menambah pengeluaran.</p>}
  </Card>;
}

const novemberPeriods = [
  { label: '1–7 Nov', start: '2026-11-01', end: '2026-11-07' },
  { label: '8–14 Nov', start: '2026-11-08', end: '2026-11-14' },
  { label: '15–21 Nov', start: '2026-11-15', end: '2026-11-21' },
  { label: '22–30 Nov', start: '2026-11-22', end: '2026-11-30' },
];
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });

function Spending({ rows, money, hidden }: { rows: DemoRow[]; money: FormatMoney; hidden: boolean }) {
  const [selected, setSelected] = useState(3);
  const periods = novemberPeriods.map(period => ({
    ...period, ...summarize(rows.filter(row => row.date >= period.start && row.date <= period.end)),
  }));
  const max = Math.max(1, ...periods.flatMap(period => [period.income, period.expense]));
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const scale = Math.ceil(max / magnitude) * magnitude;
  const period = periods[selected];
  return <Chart title="Arus kas" description="November 2026 · pilih rentang untuk melihat nominal">
    <div className="chart-legend"><span><i className="income-key" /> Pemasukan</span><span><i className="expense-key" /> Pengeluaran</span></div>
    {hidden && <p className="chart-masked">Grafik disembunyikan</p>}
    <div className={'cash-plot' + (hidden ? ' masked' : '')}>
      {!hidden && <div className="chart-axis" aria-hidden="true">
        {[scale, scale / 2, 0].map(tick => <span key={tick}>{compact.format(tick)}</span>)}
      </div>}
      <div className="bars">
        {periods.map((item, index) => <button key={item.label} aria-pressed={selected === index}
          aria-label={hidden ? item.label : item.label + ', pemasukan ' + money(item.income) + ', pengeluaran ' + money(item.expense)}
          onClick={() => setSelected(index)}>
          {!hidden && <span className="bar-pair" aria-hidden="true">
            <i className="income-key" style={{ transform: 'scaleY(' + item.income / scale + ')' }} />
            <i className="expense-key" style={{ transform: 'scaleY(' + item.expense / scale + ')' }} />
          </span>}
          <span>{item.label}</span>
        </button>)}
      </div>
    </div>
    <dl className="chart-detail" aria-live="polite">
      <div><dt>Pemasukan · {period.label}</dt><dd>{money(period.income)}</dd></div>
      <div><dt>Pengeluaran · {period.label}</dt><dd>{money(period.expense)}</dd></div>
    </dl>
  </Chart>;
}

const categoryColors = ['var(--sage-chart)', 'var(--lilac-chart)', 'var(--sand-chart)', 'var(--gray-chart)'];
const percent = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 1 });

function Breakdown({ rows, money, hidden }: { rows: DemoRow[]; money: FormatMoney; hidden: boolean }) {
  const [selected, setSelected] = useState('');
  const parts = expenditure(rows).map((part, index) => ({ ...part, color: categoryColors[index] })).filter(part => part.amount > 0);
  const total = summarize(rows).expense;
  const active = parts.find(part => part.label === selected) ?? parts[0];
  let offset = 0;
  return <Chart title="Pengeluaran per kategori" description="Seluruh transaksi dalam sesi demo">
    {active ? <div className="breakdown">
      <div className="ring">
        {!hidden && <svg viewBox="0 0 44 44" aria-hidden="true">
          {parts.map(part => {
            const segment = part.amount / total * 100;
            const start = offset;
            offset += segment;
            return <circle key={part.label} cx="22" cy="22" r="17" pathLength="100" stroke={part.color}
              className={part === active ? 'selected' : ''}
              style={{ strokeDasharray: segment + ' ' + (100 - segment), strokeDashoffset: -start }} />;
          })}
        </svg>}
        <div className="ring-detail" aria-live="polite">
          <strong>{hidden ? '••••' : percent.format(active.amount / total)}</strong>
          <span>{active.label}</span>
        </div>
      </div>
      <ul>
        {parts.map(part => <li key={part.label}>
          <button aria-pressed={part === active} onClick={() => setSelected(part.label)}>
            <span><i style={{ background: part.color }} />{part.label}</span>
            <strong>{money(part.amount)}</strong>
          </button>
        </li>)}
      </ul>
    </div> : <Empty title="Belum ada pengeluaran">Catat pengeluaran demo untuk melihat kategori.</Empty>}
  </Chart>;
}

export function Dashboard({ rows, hidden }: { rows: DemoRow[]; hidden: boolean }) {
  const last = [...rows].reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const money = privacyMoney(hidden);
  return <>
    <Metrics rows={rows} hidden={hidden} />
    {summarize(rows).cash < reserved && <div className="dashboard-state"><Feedback tone="pending">
      Kas demo belum mencukupi seluruh alokasi. <a href="#rencana">Lihat alokasi</a>
    </Feedback></div>}
    <div className="chart-grid">
      <Spending rows={rows} money={money} hidden={hidden} /><Breakdown rows={rows} money={money} hidden={hidden} />
    </div>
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

import { useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { addCalendarDays } from '../engineering/m3_1-native/business-date';
import { allocate, basisFor, budgetNeedsReview, budgetPresets, comparablePeriods, cycleActual, cycleAt, shiftPayday } from '../engineering/m3_1-native/payday-plan';
import type { BudgetPreset, BudgetShares, PlanningTransaction } from '../engineering/m3_1-native/payday-plan';
import type { LedgerEvent } from '../engineering/m3_1-native/ledger-events';
import type { Intent, RecordEntry, Stamp, State } from '../engineering/layout4/finance';
import { emptyPilot } from '../engineering/layout4/pilot-finance';
import type { Payment, PaymentReference } from '../engineering/layout4/pilot-finance';
import { Button, Input, Select } from '../src/m2/ui';
import { RupiahField } from './rupiah-field';
import { downloadReportCsv } from '../src/v050/report-download';

type Write = (make: (stamp: Stamp) => Intent) => void;
const amount = (value: string) => 'Rp' + BigInt(value).toLocaleString('id-ID');
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const form = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return new FormData(event.currentTarget);
};

function CashAccount({ state, account, label = 'Rekening kas', initialOnly }: {
  state: State; account?: string; label?: string; initialOnly?: boolean;
}) {
  return <Select label={label} name="account" defaultValue={account} required><option value="">Pilih rekening</option>{
    state.accounts.filter(row => !initialOnly || row.openedOn <= state.baseline.date)
      .map(row => <option key={row.id} value={row.id}>{row.label}</option>)}</Select>;
}

function Rupiah({ name, label, signed = false, value, formatted }: {
  name: string; label: string; signed?: boolean; value?: string; formatted: boolean;
}) {
  if (formatted) return <RupiahField name={name} label={label} signed={signed} defaultValue={value} required />;
  return <Input name={name} label={label} inputMode="numeric" pattern={signed ? '-?[0-9]+' : '[0-9]+'}
    maxLength={21} defaultValue={value} required />;
}

function SplitFields({ values, formatted }: { values?: Payment['allocation']; formatted: boolean }) {
  return <div className="fields">
    <Rupiah formatted={formatted} name="principal" label="Pokok (Rp)" value={values?.principal ?? '0'} />
    <Rupiah formatted={formatted} name="interest" label="Bunga (Rp)" value={values?.interest ?? '0'} />
    <Rupiah formatted={formatted} name="admin" label="Admin (Rp)" value={values?.admin ?? '0'} />
    <Rupiah formatted={formatted} name="penalty" label="Denda (Rp)" value={values?.penalty ?? '0'} />
  </div>;
}

function split(data: FormData) {
  return { principal: field(data, 'principal'), interest: field(data, 'interest'),
    admin: field(data, 'admin'), penalty: field(data, 'penalty') };
}

function LoanAction({ title, collapsed, children }: { title: string; collapsed: boolean; children: ReactNode }) {
  return collapsed ? <details><summary>{title}</summary>{children}</details> : children;
}

function PaymentAmendment({ state, target, min, write, mvp }: {
  state: State; target: PaymentReference; min: string; write: Write; mvp: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [confirmedSplit, setConfirmedSplit] = useState(!!target.fact.allocation);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Koreksi atau batalkan cicilan</summary>
    {open && <>
      <p>Koreksi mengganti catatan yang dipilih. Kas, pokok, dan biaya dihitung dari catatan pengganti.</p>
      <form onSubmit={event => {
        const data = form(event);
        write(stamp => ({ ...stamp, kind: 'debt-correct', payload: { target, reason: field(data, 'reason'), replacement: {
          account: field(data, 'account'), date: field(data, 'date'), observedDebit: field(data, 'debit'),
          ...(confirmedSplit ? { split: split(data) } : {}),
        } } }));
      }}>
        <div className="fields">
          <CashAccount state={state} account={target.fact.account} label="Rekening koreksi cicilan" />
          <Input label="Tanggal koreksi cicilan" name="date" type="date" defaultValue={target.fact.date} min={min} max={state.today} required />
          <Rupiah formatted label="Debit pengganti (Rp)" name="debit" value={target.fact.observedDebit} />
          <Input label="Alasan koreksi cicilan" name="reason" maxLength={120} required />
        </div>
        <label className="storage"><input type="checkbox" checked={confirmedSplit} onChange={event => setConfirmedSplit(event.target.checked)} />
          Pembagian pokok dan biaya sudah dikonfirmasi</label>
        {confirmedSplit && <SplitFields formatted values={target.fact.allocation} />}
        <Button type="submit">Simpan koreksi cicilan</Button>
      </form>
      <LoanAction title="Batalkan cicilan ini" collapsed={mvp}><form onSubmit={event => {
        const data = form(event);
        write(stamp => ({ ...stamp, kind: 'debt-cancel', payload: { target, reason: field(data, 'reason') } }));
      }}>
        <Input label="Alasan pembatalan cicilan" name="reason" maxLength={120} required />
        <Button type="submit">Batalkan catatan cicilan</Button>
      </form></LoanAction>
    </>}
  </details>;
}

function DebtPayment({ state, debtId, min, write, formatted, mvp }: {
  state: State; debtId: string; min: string; write: Write; formatted: boolean; mvp: boolean;
}) {
  const [breakdown, setBreakdown] = useState('pending');
  return <form onSubmit={event => {
    const data = form(event);
    const debit = field(data, 'debit');
    const allocation = breakdown === 'split' ? split(data)
      : breakdown === 'principal' ? { principal: debit, interest: '0', admin: '0', penalty: '0' } : undefined;
    write(stamp => ({ ...stamp, kind: 'debt-pay', payload: { debtId,
      account: field(data, 'account'), date: field(data, 'date'), observedDebit: debit,
      ...(allocation && { split: allocation }) } }));
  }}>
    <div className="fields">
      <CashAccount state={state} />
      <Input label="Tanggal bayar" name="date" type="date" defaultValue={state.today} min={min} max={state.today} required />
      <Rupiah formatted={formatted} label="Debit cicilan aktual (Rp)" name="debit" />
    </div>
    {mvp && <>
      <Select label="Rincian pembayaran" value={breakdown} onChange={event => setBreakdown(event.target.value)}>
        <option value="pending">Konfirmasi pokok dan biaya nanti</option>
        <option value="principal">Saya konfirmasi seluruh debit adalah pokok</option>
        <option value="split">Saya tahu rincian pokok dan biaya</option>
      </Select>
      {breakdown === 'split' && <SplitFields formatted={formatted} />}
      {breakdown === 'pending' && <p>Debit dicatat sekali. Sisa pokok berubah setelah pembagian dikonfirmasi.</p>}
    </>}
    <Button type="submit">Catat pembayaran</Button>
  </form>;
}

export function PilotCash({ state, write, records, version, productFixture, mvp = false, section }: {
  state: State; write: Write; records?: readonly RecordEntry[]; version: number; productFixture: boolean; mvp?: boolean; section?: 'adjustment' | 'debt';
}) {
  const pilot = state.pilot ?? emptyPilot;
  const ledger = useMemo(() => records && reportEvents(records), [records]);
  const priorDay = addCalendarDays(state.baseline.date, -1);
  return <>
    {section !== 'debt' && <details>
      <summary>Penyesuaian saldo</summary>
      <p>Catat transaksi yang belum tercatat bila diketahui. Penyesuaian saldo memerlukan alasan dan tampil terpisah pada laporan.</p>
      <form key={version} onSubmit={event => {
        const data = form(event);
        write(stamp => ({ ...stamp, kind: 'adjustment', payload: { account: field(data, 'account'),
          date: field(data, 'date'), delta: field(data, 'delta'), reason: field(data, 'reason') } }));
      }}>
        <div className="fields">
          <CashAccount state={state} />
          <Input label="Tanggal penyesuaian" name="date" type="date" defaultValue={state.today}
            min={state.baseline.date} max={state.today} required />
          <Rupiah formatted={productFixture || mvp} label="Perubahan saldo (Rp)" name="delta" signed />
          <Input label="Alasan penyesuaian" name="reason" maxLength={120} required />
        </div>
        <Button type="submit">Catat penyesuaian</Button>
      </form>
    </details>}
    {section !== 'adjustment' && <section aria-labelledby="pilot-installments">
      <h2 id="pilot-installments">Cicilan dasar</h2>
      <p>Pendaftaran utang tidak menambah saldo kas. Catat pencairan sekali jika dana benar-benar diterima.</p>
      <LoanAction title="Daftarkan utang baru" collapsed={mvp}><form key={version} onSubmit={event => {
        const data = form(event);
        const priorOpenedOn = field(data, 'priorOpenedOn');
        write(stamp => ({ ...stamp, kind: 'debt-open', payload: {
          label: field(data, 'label'), obligation: field(data, 'obligation'), dueOn: field(data, 'due'),
          ...(priorOpenedOn ? { priorOpenedOn } : {}) } }));
      }}>
        <div className="fields">
          <Input label="Nama utang" name="label" required maxLength={60} />
          <Rupiah formatted={productFixture || mvp} label="Pokok terdaftar (Rp)" name="obligation" />
          <Input label="Jatuh tempo" name="due" type="date" defaultValue={state.today} min={productFixture ? undefined : state.today} required />
        </div>
        {productFixture && priorDay.ok && <details>
          <summary>Utang dari sebelum saldo awal</summary>
          <p>Isi pokok awal utang sebelum pembayaran historis. Catat buktinya sebelum memasukkan cicilan periode berjalan.</p>
          <Input label="Tanggal mulai utang lama" name="priorOpenedOn" type="date" max={priorDay.value} />
        </details>}
        <Button type="submit">Daftarkan utang</Button>
      </form></LoanAction>
      {pilot.debts.length === 0 && (productFixture || mvp) && <p>Belum ada utang yang dicatat.</p>}
      {pilot.debts.map(debt => {
        const remaining = BigInt(debt.obligation) - BigInt(debt.priorPrincipal ?? '0') - BigInt(debt.principalPaid);
        const paid = BigInt(debt.principalPaid) + BigInt(debt.priorPrincipal ?? '0');
        const min = debt.openedOn < state.baseline.date ? state.baseline.date : debt.openedOn;
        const payments = ledger && [...ledger.payments.values()].filter(row => row.fact.debtId === debt.id);
        const priorRows = records?.filter(row => row.priorPayment?.debtId === debt.id);
        const amendments = records?.filter(({ intent }) =>
          (intent.kind === 'debt-correct' || intent.kind === 'debt-cancel') && intent.payload.target.fact.debtId === debt.id);
        return <details key={debt.id}>
        <summary>{debt.label} · Sisa pokok terkonfirmasi {amount(String(remaining > 0n ? remaining : 0n))}</summary>
        <p>Jatuh tempo {debt.dueOn}{pilot.unallocated.some(row => row.debtId === debt.id) && ' · Sisa pokok masih parsial.'}</p>
        {mvp && <>
          <p>Pokok terbayar {amount(String(paid))} dari {amount(debt.obligation)}</p>
          <progress aria-label={'Pokok terbayar ' + debt.label} max="100"
            value={Number(paid * 10000n / BigInt(debt.obligation)) / 100} />
        </>}
        {debt.priorPrincipal !== undefined && <>
          <p>Pokok terbayar prabaseline {amount(debt.priorPrincipal)}{remaining < 0n
            ? ' · Pokok pada bukti historis melebihi pokok terdaftar. Tinjau rujukan.' : ''}</p>
          {!debt.currentPaymentStarted && priorDay.ok && <details>
            <summary>Masukkan bukti pembayaran lama</summary>
            <p>Rincian wajib cocok dengan debit bukti. Kas dan biaya periode berjalan tidak berubah.</p>
            <form key={version} onSubmit={event => {
              const data = form(event);
              write(stamp => ({ ...stamp, kind: 'debt-prior', payload: { debtId: debt.id, account: field(data, 'account'),
                date: field(data, 'date'), observedDebit: field(data, 'debit'), split: split(data), source: field(data, 'source') } }));
            }}>
              <div className="fields">
                <CashAccount state={state} initialOnly label="Rekening pada bukti lama" />
                <Input label="Tanggal bayar prabaseline" name="date" type="date" min={debt.openedOn} max={priorDay.value} required />
                <Rupiah formatted={productFixture || mvp} label="Debit menurut bukti lama (Rp)" name="debit" />
                <Input label="Rujukan bukti pembayaran lama" name="source" maxLength={120} required />
              </div>
              <SplitFields formatted={productFixture || mvp} />
              <Button type="submit">Simpan bukti prabaseline</Button>
            </form>
          </details>}
        </>}
        {debt.priorPrincipal === undefined && !debt.disbursed && debt.principalPaid === '0' && !pilot.unallocated.some(row => row.debtId === debt.id) &&
          <LoanAction title="Catat pencairan dana" collapsed={mvp}><form onSubmit={event => {
            const data = form(event);
            write(stamp => ({ ...stamp, kind: 'debt-disburse', payload: { debtId: debt.id,
              account: field(data, 'account'), date: field(data, 'date'), net: field(data, 'net'), fee: field(data, 'fee') } }));
          }}>
            <div className="fields">
              <CashAccount state={state} />
              <Input label="Tanggal pencairan" name="date" type="date" defaultValue={state.today} min={debt.openedOn} max={state.today} required />
              <Rupiah formatted={productFixture || mvp} label="Dana diterima (Rp)" name="net" />
              <Rupiah formatted={productFixture || mvp} label="Biaya dipotong (Rp)" name="fee" value="0" />
            </div>
            <Button type="submit">Catat pencairan</Button>
          </form></LoanAction>}
        <LoanAction title={mvp ? 'Bayar cicilan' : 'Catat cicilan aktual'} collapsed={mvp}>
          <DebtPayment key={version} state={state} debtId={debt.id} min={min} write={write} formatted={productFixture || mvp} mvp={mvp} />
        </LoanAction>
        {pilot.unallocated.filter(row => row.debtId === debt.id).map(payment => <form key={payment.id} onSubmit={event => {
          const data = form(event);
          write(stamp => ({ ...stamp, kind: 'debt-allocate', payload: {
            paymentId: payment.id, split: split(data), reason: field(data, 'reason') } }));
        }}>
          <p>Cicilan {payment.date} sebesar {amount(payment.observedDebit)} menunggu pembagian. Konfirmasi tidak mengurangi kas lagi.</p>
          <SplitFields formatted={productFixture || mvp} />
          <Input label="Rujukan pembagian" name="reason" placeholder="Misalnya struk bank atau tagihan" maxLength={120} required />
          <Button type="submit">Konfirmasi pokok dan biaya</Button>
        </form>)}
        {payments && <details>
          <summary>Riwayat pembayaran</summary>
          {productFixture && !payments.length && !priorRows?.length && <p>Belum ada pembayaran aktif.</p>}
          <ul>{payments.map(target => { const row = target.fact; return <li key={row.id}>
            {row.date} · Debit {amount(row.observedDebit)}{row.allocation ?
              ' · Pokok ' + amount(row.allocation.principal) + ' · Bunga ' + amount(row.allocation.interest) +
              ' · Admin ' + amount(row.allocation.admin) + ' · Denda ' + amount(row.allocation.penalty) : ' · Pembagian belum dikonfirmasi'}
            {productFixture && <PaymentAmendment key={target.allocation?.version ?? target.version}
              state={state} target={target} min={min} write={write} mvp={mvp} />}
          </li>; })}
          {priorRows?.map(({ intent, priorPayment: row }) => intent.kind === 'debt-prior' && row?.allocation
            ? <li key={row.id}>{row.date} · Prabaseline · Debit {amount(row.observedDebit)} · Pokok {amount(row.allocation.principal)}
              {' '}· Biaya {amount(String(BigInt(row.observedDebit) - BigInt(row.allocation.principal)))} · {intent.payload.source}</li> : null)}
          </ul>
          {amendments && amendments.length > 0 && <ul aria-label="Jejak perubahan pembayaran">
            {amendments.map(({ intent }) => intent.kind === 'debt-correct' || intent.kind === 'debt-cancel'
              ? <li key={intent.id}>{intent.recordedAt.slice(0, 10)} · {intent.kind === 'debt-correct' ? 'Dikoreksi' : 'Dibatalkan'}
                {' '}· Debit semula {amount(intent.payload.target.fact.observedDebit)} · {intent.payload.reason}</li> : null)}
          </ul>}
        </details>}
        {productFixture && !ledger && <p>Verifikasi seluruh histori melalui bagian Laporan untuk meninjau pembayaran.</p>}
      </details>; })}
    </section>}
  </>;
}

function reportEvents(records: readonly RecordEntry[]) {
  const events = new Map<string, LedgerEvent>();
  const metadata = new Map<string, PlanningTransaction>();
  const payments = new Map<string, PaymentReference>();
  for (const { intent, version, transaction, movement, reclassified } of records) {
    if (intent.kind === 'correct' || intent.kind === 'cancel' || intent.kind === 'reclassify') {
      events.delete(intent.payload.target.event.id);
      metadata.delete(intent.payload.target.event.id);
    }
    if (intent.kind === 'debt-correct' || intent.kind === 'debt-cancel') {
      events.delete(intent.payload.target.fact.id);
      payments.delete(intent.payload.target.fact.id);
    }
    if (transaction) {
      const { event, details } = transaction;
      events.set(event.id, event);
      metadata.set(event.id, event.kind === 'income' ? { incomeCategory: details.category.id } : {
        expenseGroup: details.category.budgetGroup, feeGroup: details.feeCategory?.budgetGroup,
      });
    }
    if (movement) {
      events.set(movement.id, movement);
      if (movement.kind === 'observed_repayment') payments.set(movement.id, { fact: movement, version });
    }
    if (reclassified) {
      events.set(reclassified.id, reclassified);
      const target = payments.get(reclassified.id);
      if (target) payments.set(reclassified.id, { ...target, fact: reclassified, allocation: { id: intent.id, version } });
    }
  }
  return { events: [...events.values()], metadata, payments };
}

const reportMetrics = [
  ['income', 'Pemasukan'], ['financing', 'Pencairan utang bruto'], ['expense', 'Pengeluaran dan biaya'],
  ['principal', 'Pokok terbayar'], ['unknown', 'Pengeluaran belum terklasifikasi'],
  ['savings', 'Perpindahan neto ke simpanan'], ['adjustment', 'Penyesuaian saldo'],
  ['needs', 'Kebutuhan'], ['wants', 'Keinginan'], ['installments', 'Cicilan terklasifikasi'],
  ['unmapped', 'Biaya tanpa pemetaan anggaran'],
] as const;

export function PilotReports({ state, records, write, load, readOnly, productFixture, section }: {
  state: State; records?: readonly RecordEntry[]; write: Write; load: () => void; readOnly?: boolean;
  productFixture: boolean; section?: 'budget' | 'report';
}) {
  const [mode, setMode] = useState('cycle');
  const [start, setStart] = useState(state.baseline.date);
  const [end, setEnd] = useState(state.today);
  const [includeExtra, setIncludeExtra] = useState(false);
  const [preset, setPreset] = useState<BudgetPreset | 'manual'>('50/30/20');
  const current = state.payday.length ? cycleAt(state.today, state.payday) : undefined;
  const inclusive = addCalendarDays(end, 1);
  const monthStart = state.today.slice(0, 7) + '-01';
  const exclusive = mode === 'cycle' ? current : mode === 'calendar'
    ? { start: monthStart, end: shiftPayday(monthStart, 1, 1) }
    : inclusive.ok && start && start <= end ? { start, end: inclusive.value } : undefined;
  const source = useMemo(() => records && reportEvents(records), [records]);
  const accountTypes = useMemo(() => new Map(state.accounts.map(row => [row.id, row.type])), [state.accounts]);
  const forRange = (cycle: typeof current) => source && cycle && cycleActual({
    cycle, baseline: state.baseline.date, asOf: state.today, complete: true,
    ...source, accountTypes,
  });
  const report = forRange(exclusive);
  const reportLastDay = exclusive && addCalendarDays(exclusive.end, -1);
  const observedEnd = reportLastDay?.ok && reportLastDay.value < state.today ? reportLastDay.value : state.today;
  const expenseGroups = report && [
    { label: 'Kebutuhan', value: BigInt(report.needs) },
    { label: 'Keinginan', value: BigInt(report.wants) },
    { label: 'Biaya terkait cicilan', value: BigInt(report.installments) - BigInt(report.principal) },
    { label: 'Biaya tanpa pemetaan anggaran', value: BigInt(report.unmapped) },
  ];
  const expenseTotal = expenseGroups?.reduce((total, row) => total + row.value, 0n) ?? 0n;
  const currentActual = forRange(current);
  const periods = productFixture && report && exclusive ? comparablePeriods(exclusive, state.baseline.date, state.today) : undefined;
  const previousActual = forRange(periods?.previous);
  const historicalPlans = state.pilot?.budgets.filter(row => row.start !== current?.start);
  const basis = basisFor(currentActual, state.estimate, includeExtra);
  const plan = state.pilot?.budgets.find(row => row.start === current?.start);
  const savedBasis = plan && basisFor(currentActual, state.estimate, plan.includeExtra);
  const titleId = section === 'budget' ? 'pilot-budget' : 'pilot-reports';
  return <section aria-labelledby={titleId}>
    <h2 id={titleId}>{section === 'budget' ? 'Anggaran gajian' : section === 'report' ? 'Laporan periode' : 'Laporan dan anggaran gajian'}</h2>
    {!records && <>
      <p>{section === 'budget' ? 'Verifikasi histori lengkap sebelum menyimpan anggaran.'
        : section === 'report' ? 'Verifikasi histori lengkap sebelum melihat angka periode.'
          : 'Verifikasi histori lengkap sebelum melihat angka periode atau menyimpan anggaran.'}</p>
      <Button onClick={load}>{section === 'budget' ? 'Verifikasi histori untuk anggaran' : 'Verifikasi seluruh histori untuk laporan'}</Button>
    </>}
    {section !== 'budget' && <>
    <Select label="Periode laporan" value={mode} onChange={event => setMode(event.target.value)}>
      <option value="cycle">Siklus gajian berjalan</option><option value="calendar">Bulan kalender ini</option>
      <option value="custom">Rentang tanggal</option>
    </Select>
    {mode === 'custom' && <div className="fields">
      <Input label="Tanggal awal laporan" type="date" max={state.today} value={start} onChange={event => setStart(event.target.value)} />
      <Input label="Tanggal akhir laporan" type="date" max={state.today} value={end} onChange={event => setEnd(event.target.value)} />
    </div>}
    {records && (!report ? <p>Data periode belum tersedia atau mulai sebelum saldo awal.</p> : <>
      <p>Mulai {exclusive?.start}{exclusive && exclusive.end > state.today ? ' · Data sampai ' + state.today : ''}</p>
      {section === 'report' && exclusive && reportLastDay?.ok && <Button onClick={() => downloadReportCsv(
        'gt2-laporan-' + exclusive.start + '_' + observedEnd + '.csv',
        ['awal_periode', 'akhir_periode', 'akhir_tercakup', 'klasifikasi', ...reportMetrics.map(([key]) => key + '_idr')],
        [exclusive.start, reportLastDay.value, observedEnd, report.unknown === '0' ? 'confirmed' : 'partial',
          ...reportMetrics.map(([key]) => report[key])],
      )}>Unduh CSV laporan</Button>}
      {section === 'report' && expenseGroups && expenseTotal > 0n && <div className="product-report-breakdown">
        <h3>Pembagian pengeluaran terklasifikasi</h3>
        <ul>{expenseGroups.filter(row => row.value > 0n).map(row => <li key={row.label}>
          <div><span>{row.label}</span><strong>{amount(String(row.value))}</strong></div>
          <progress aria-label={row.label} max="100" value={Number(row.value * 10000n / expenseTotal) / 100} />
        </li>)}</ul>
      </div>}
      <dl>{reportMetrics.map(([key, label]) => <div key={label}><dt>{label}</dt><dd>{amount(report[key])}</dd></div>)}</dl>
      {report.unknown !== '0' && <p>Klasifikasi biaya dan pokok masih parsial.</p>}
    </>)}
    {productFixture && report && (periods && previousActual ? <details>
      <summary>Bandingkan dengan {periods.days} hari sebelumnya</summary>
      <table>
        <caption>Periode sebelumnya mulai {periods.previous.start} dan periode ini mulai {periods.current.start}</caption>
        <thead><tr><th scope="col">Arus</th><th scope="col">Sebelumnya</th><th scope="col">Periode ini</th></tr></thead>
        <tbody>{([
          ['Pemasukan', 'income'], ['Pencairan utang bruto', 'financing'], ['Pengeluaran dan biaya', 'expense'],
          ['Pokok terbayar', 'principal'], ['Arus belum terklasifikasi', 'unknown'],
          ['Perpindahan neto ke simpanan', 'savings'], ['Penyesuaian saldo', 'adjustment'],
        ] as const).map(([label, key]) => <tr key={key}><th scope="row">{label}</th>
          <td>{amount(previousActual[key])}</td><td>{amount(report[key])}</td></tr>)}</tbody>
      </table>
      {(report.unknown !== '0' || previousActual.unknown !== '0') && <p>Sebagian arus masih menunggu klasifikasi.</p>}
    </details> : <p>Cakupan histori sebelumnya belum cukup untuk perbandingan.</p>)}
    </>}
    {section !== 'report' && <>
    {productFixture && historicalPlans && historicalPlans.length > 0 && <details>
      <summary>Rencana gajian terdahulu</summary>
      <ul>{historicalPlans.map(row => <li key={row.start}>{row.start} · Kebutuhan dan cicilan {amount(row.shares[0])} ·
        Keinginan {amount(row.shares[1])} · Simpanan {amount(row.shares[2])}</li>)}</ul>
    </details>}
    {plan && <p>Alokasi tersimpan · Kebutuhan dan cicilan {amount(plan.shares[0])} · Keinginan {amount(plan.shares[1])} ·
      Simpanan {amount(plan.shares[2])}.
      {savedBasis && currentActual && budgetNeedsReview(plan, savedBasis) && ' Dasar pendapatan berubah. Tinjau rencana secara manual.'}</p>}
    {!current && <p>Atur hari gajian sebelum menyusun anggaran.</p>}
    {currentActual && !basis.total && <p>Catat pemasukan berkategori Gaji atau isi perkiraan gaji untuk menyusun anggaran.</p>}
    {!readOnly && current && currentActual && basis.total && <form onSubmit={event => {
      const data = form(event);
      const shares: BudgetShares = preset === 'manual'
        ? [field(data, 'needs'), field(data, 'wants'), field(data, 'savings')] : allocate(basis.total!, preset);
      write(stamp => ({ ...stamp, kind: 'budget', payload: { start: current.start,
        preset, basis, shares, includeExtra, overageAcknowledged: data.get('overage') === 'on' } }));
    }}>
      <p>Dasar {basis.origin === 'salary' ? 'gaji aktual' : 'estimasi gaji'} {amount(basis.total)}.</p>
      <p><label className="storage"><input type="checkbox" checked={includeExtra} onChange={event => setIncludeExtra(event.target.checked)} />
        Sertakan pemasukan tambahan</label></p>
      <Select label="Pembagian anggaran" value={preset} onChange={event => setPreset(event.target.value as typeof preset)}>
        {Object.keys(budgetPresets).map(key => <option key={key} value={key}>{key}</option>)}
        <option value="manual">Manual</option>
      </Select>
      {preset === 'manual' && <div className="fields">
        <Rupiah formatted={productFixture || section !== undefined} label="Kebutuhan dan cicilan (Rp)" name="needs" />
        <Rupiah formatted={productFixture || section !== undefined} label="Keinginan (Rp)" name="wants" />
        <Rupiah formatted={productFixture || section !== undefined} label="Simpanan (Rp)" name="savings" />
        <p><label className="storage"><input type="checkbox" name="overage" /> Konfirmasi alokasi di atas dasar jika ada</label></p>
      </div>}
      <Button type="submit">Simpan rencana anggaran</Button>
    </form>}
    </>}
  </section>;
}

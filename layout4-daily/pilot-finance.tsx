import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { addCalendarDays } from '../engineering/m3_1-native/business-date';
import { allocate, basisFor, budgetNeedsReview, budgetPresets, comparablePeriods, cycleActual, cycleAt, shiftPayday } from '../engineering/m3_1-native/payday-plan';
import type { BudgetPreset, BudgetShares, PlanningTransaction } from '../engineering/m3_1-native/payday-plan';
import type { LedgerEvent } from '../engineering/m3_1-native/ledger-events';
import type { Intent, RecordEntry, Stamp, State } from '../engineering/layout4/finance';
import { emptyPilot } from '../engineering/layout4/pilot-finance';
import type { Payment } from '../engineering/layout4/pilot-finance';
import { Button, Input, Select } from '../src/m2/ui';

type Write = (make: (stamp: Stamp) => Intent) => void;
const amount = (value: string) => 'Rp' + BigInt(value).toLocaleString('id-ID');
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const form = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return new FormData(event.currentTarget);
};

function CashAccount({ state }: { state: State }) {
  return <Select label="Rekening kas" name="account" required><option value="">Pilih rekening</option>{
    state.accounts.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}</Select>;
}

function Rupiah({ name, label, signed = false, value }: { name: string; label: string; signed?: boolean; value?: string }) {
  return <Input name={name} label={label} inputMode="numeric" pattern={signed ? '-?[0-9]+' : '[0-9]+'}
    maxLength={21} defaultValue={value} required />;
}

function SplitFields() {
  return <div className="fields">
    <Rupiah name="principal" label="Pokok (Rp)" value="0" />
    <Rupiah name="interest" label="Bunga (Rp)" value="0" />
    <Rupiah name="admin" label="Admin (Rp)" value="0" />
    <Rupiah name="penalty" label="Denda (Rp)" value="0" />
  </div>;
}

function split(data: FormData) {
  return { principal: field(data, 'principal'), interest: field(data, 'interest'),
    admin: field(data, 'admin'), penalty: field(data, 'penalty') };
}

export function PilotCash({ state, write, records, version }: {
  state: State; write: Write; records?: readonly RecordEntry[]; version: number;
}) {
  const pilot = state.pilot ?? emptyPilot;
  const payments = records && reportEvents(records).events.filter((event): event is Payment => event.kind === 'observed_repayment');
  return <>
    <details>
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
          <Rupiah label="Perubahan saldo (Rp)" name="delta" signed />
          <Input label="Alasan penyesuaian" name="reason" maxLength={120} required />
        </div>
        <Button type="submit">Catat penyesuaian</Button>
      </form>
    </details>
    <section aria-labelledby="pilot-installments">
      <h2 id="pilot-installments">Cicilan dasar</h2>
      <p>Pendaftaran utang tidak menambah saldo kas. Catat pencairan sekali jika dana benar-benar diterima.</p>
      <form key={version} onSubmit={event => {
        const data = form(event);
        write(stamp => ({ ...stamp, kind: 'debt-open', payload: {
          label: field(data, 'label'), obligation: field(data, 'obligation'), dueOn: field(data, 'due') } }));
      }}>
        <div className="fields">
          <Input label="Nama utang" name="label" required maxLength={60} />
          <Rupiah label="Pokok terdaftar (Rp)" name="obligation" />
          <Input label="Jatuh tempo" name="due" type="date" defaultValue={state.today} min={state.today} required />
        </div>
        <Button type="submit">Daftarkan utang</Button>
      </form>
      {pilot.debts.map(debt => <details key={debt.id}>
        <summary>{debt.label} · Sisa pokok terkonfirmasi {amount(String(BigInt(debt.obligation) - BigInt(debt.principalPaid)))}</summary>
        <p>Jatuh tempo {debt.dueOn}{pilot.unallocated.some(row => row.debtId === debt.id) && ' · Sisa pokok masih parsial.'}</p>
        {!debt.disbursed && debt.principalPaid === '0' && !pilot.unallocated.some(row => row.debtId === debt.id) &&
          <form onSubmit={event => {
            const data = form(event);
            write(stamp => ({ ...stamp, kind: 'debt-disburse', payload: { debtId: debt.id,
              account: field(data, 'account'), date: field(data, 'date'), net: field(data, 'net'), fee: field(data, 'fee') } }));
          }}>
            <div className="fields">
              <CashAccount state={state} />
              <Input label="Tanggal pencairan" name="date" type="date" defaultValue={state.today} min={debt.openedOn} max={state.today} required />
              <Rupiah label="Dana diterima (Rp)" name="net" />
              <Rupiah label="Biaya dipotong (Rp)" name="fee" value="0" />
            </div>
            <Button type="submit">Catat pencairan</Button>
          </form>}
        <form key={version} onSubmit={event => {
          const data = form(event);
          write(stamp => ({ ...stamp, kind: 'debt-pay', payload: { debtId: debt.id,
            account: field(data, 'account'), date: field(data, 'date'), observedDebit: field(data, 'debit') } }));
        }}>
          <div className="fields">
            <CashAccount state={state} />
            <Input label="Tanggal bayar" name="date" type="date" defaultValue={state.today} min={debt.openedOn} max={state.today} required />
            <Rupiah label="Debit cicilan aktual (Rp)" name="debit" />
          </div>
          <Button type="submit">Catat pembayaran</Button>
        </form>
        {pilot.unallocated.filter(row => row.debtId === debt.id).map(payment => <form key={payment.id} onSubmit={event => {
          const data = form(event);
          write(stamp => ({ ...stamp, kind: 'debt-allocate', payload: {
            paymentId: payment.id, split: split(data), reason: field(data, 'reason') } }));
        }}>
          <p>Cicilan {payment.date} sebesar {amount(payment.observedDebit)} menunggu pembagian. Konfirmasi tidak mengurangi kas lagi.</p>
          <SplitFields />
          <Input label="Rujukan pembagian" name="reason" maxLength={120} required />
          <Button type="submit">Konfirmasi pokok dan biaya</Button>
        </form>)}
        {payments && <details>
          <summary>Riwayat pembayaran</summary>
          <ul>{payments.filter(row => row.debtId === debt.id).map(row => <li key={row.id}>
            {row.date} · Debit {amount(row.observedDebit)}{row.allocation ?
              ' · Pokok ' + amount(row.allocation.principal) + ' · Bunga ' + amount(row.allocation.interest) +
              ' · Admin ' + amount(row.allocation.admin) + ' · Denda ' + amount(row.allocation.penalty) : ' · Pembagian belum dikonfirmasi'}
          </li>)}</ul>
        </details>}
      </details>)}
    </section>
  </>;
}

function reportEvents(records: readonly RecordEntry[]) {
  const events = new Map<string, LedgerEvent>();
  const metadata = new Map<string, PlanningTransaction>();
  for (const { intent, transaction, movement, reclassified } of records) {
    if (intent.kind === 'correct' || intent.kind === 'cancel') events.delete(intent.payload.target.event.id);
    if (transaction) {
      const { event, details } = transaction;
      events.set(event.id, event);
      metadata.set(event.id, event.kind === 'income' ? { incomeCategory: details.category.id } : {
        expenseGroup: details.category.budgetGroup, feeGroup: details.feeCategory?.budgetGroup,
      });
    }
    if (movement) events.set(movement.id, movement);
    if (reclassified) events.set(reclassified.id, reclassified);
  }
  return { events: [...events.values()], metadata };
}

export function PilotReports({ state, records, write, load, readOnly, productFixture }: {
  state: State; records?: readonly RecordEntry[]; write: Write; load: () => void; readOnly?: boolean; productFixture: boolean;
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
  const currentActual = forRange(current);
  const periods = productFixture && report && exclusive ? comparablePeriods(exclusive, state.baseline.date, state.today) : undefined;
  const previousActual = forRange(periods?.previous);
  const historicalPlans = state.pilot?.budgets.filter(row => row.start !== current?.start);
  const basis = basisFor(currentActual, state.estimate, includeExtra);
  const plan = state.pilot?.budgets.find(row => row.start === current?.start);
  const savedBasis = plan && basisFor(currentActual, state.estimate, plan.includeExtra);
  return <section aria-labelledby="pilot-reports">
    <h2 id="pilot-reports">Laporan dan anggaran gajian</h2>
    {!records && <><p>Verifikasi histori lengkap sebelum melihat angka periode atau menyimpan anggaran.</p>
      <Button onClick={load}>Verifikasi seluruh histori untuk laporan</Button></>}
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
      <dl>{([
        ['Pemasukan', report.income], ['Pencairan utang bruto', report.financing], ['Pengeluaran dan biaya', report.expense],
        ['Pokok terbayar', report.principal], ['Pengeluaran belum terklasifikasi', report.unknown],
        ['Perpindahan neto ke simpanan', report.savings], ['Penyesuaian saldo', report.adjustment],
        ['Kebutuhan', report.needs], ['Keinginan', report.wants], ['Cicilan terklasifikasi', report.installments],
        ['Biaya tanpa pemetaan anggaran', report.unmapped],
      ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{amount(value)}</dd></div>)}</dl>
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
      <p><label><input type="checkbox" checked={includeExtra} onChange={event => setIncludeExtra(event.target.checked)} />
        Sertakan pemasukan tambahan</label></p>
      <Select label="Pembagian anggaran" value={preset} onChange={event => setPreset(event.target.value as typeof preset)}>
        {Object.keys(budgetPresets).map(key => <option key={key} value={key}>{key}</option>)}
        <option value="manual">Manual</option>
      </Select>
      {preset === 'manual' && <div className="fields">
        <Rupiah label="Kebutuhan dan cicilan (Rp)" name="needs" />
        <Rupiah label="Keinginan (Rp)" name="wants" />
        <Rupiah label="Simpanan (Rp)" name="savings" />
        <p><label><input type="checkbox" name="overage" /> Konfirmasi alokasi di atas dasar jika ada</label></p>
      </div>}
      <Button type="submit">Simpan rencana anggaran</Button>
    </form>}
  </section>;
}

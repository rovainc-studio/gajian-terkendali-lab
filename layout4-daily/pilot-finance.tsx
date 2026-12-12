import { useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { addCalendarDays, parseBusinessDate } from '../engineering/m3_1-native/business-date';
import { parseIdr } from '../engineering/m3_1-native/money';
import { statusAt } from '../engineering/m3_1-native/account-registry';
import { allocate, basisFor, budgetNeedsReview, budgetPresets, budgetTotals, comparablePeriods, cycleActual, cycleAt } from '../engineering/m3_1-native/payday-plan';
import type { BudgetPlan, BudgetPreset, BudgetShares, Cycle } from '../engineering/m3_1-native/payday-plan';
import { accountPostings, classifyFlows } from '../engineering/m3_1-native/ledger-events';
import type { LedgerEvent } from '../engineering/m3_1-native/ledger-events';
import type { Intent, RecordEntry, Stamp, State } from '../engineering/layout4/finance';
import { debtHasHistory, emptyPilot } from '../engineering/layout4/pilot-finance';
import type { Debt, Payment, PaymentReference, PilotIntent } from '../engineering/layout4/pilot-finance';
import { Button, Dialog, Input, Select } from '../src/m2/ui';
import { RupiahField, RupiahInput } from './rupiah-field';
import { budgetAllocation, reallocateBudget, reportEvents } from './planning-report';
import { downloadReportCsv } from '../src/v050/report-download';

type Write = (make: (stamp: Stamp) => Intent, accepted?: () => void) => void;
const amount = (value: string) => 'Rp' + BigInt(value).toLocaleString('id-ID');
const shareNames = ['Kebutuhan dan cicilan', 'Keinginan', 'Tabungan'] as const;
const budgetLabels = ['Kebutuhan', 'Cicilan', 'Keinginan', 'Tabungan'] as const;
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

type PaymentMode = 'pending' | 'principal' | 'split';
type DebtPaymentIntent = Extract<PilotIntent, { kind: 'debt-pay' }>;
export type DebtPaymentPayload = DebtPaymentIntent['payload'];

const noCosts = { interest: '0', admin: '0', penalty: '0' };
const costLabels = { interest: 'Bunga (Rp)', admin: 'Admin (Rp)', penalty: 'Denda (Rp)' } as const;

export function useInstallmentBreakdown(debit: string, remaining?: bigint) {
  const [mode, setMode] = useState<PaymentMode>('principal');
  const [costs, setCosts] = useState(noCosts);
  const total = parseIdr(debit, 'positive');
  const effectiveCosts = mode === 'split' ? costs : noCosts;
  const values = Object.values(effectiveCosts).map(value => parseIdr(value || '0', 'nonnegative'));
  const fee = values.every(value => value.ok) ? values.reduce((sum, value) => sum + (value.ok ? BigInt(value.value) : 0n), 0n) : undefined;
  const principal = total.ok && fee !== undefined ? BigInt(total.value) - fee : undefined;
  const error = mode === 'pending' || !total.ok ? undefined : principal === undefined ? 'Masukkan biaya dalam rupiah bulat.'
    : principal < 0n ? 'Total biaya tidak boleh melebihi total debit.'
    : remaining !== undefined && principal > remaining ? 'Pengurangan pokok melebihi sisa pokok. Periksa nominal atau rincian biaya.' : undefined;
  const allocation = mode !== 'pending' && principal !== undefined && !error ? {
    principal: String(principal), interest: effectiveCosts.interest || '0', admin: effectiveCosts.admin || '0', penalty: effectiveCosts.penalty || '0',
  } : undefined;
  return { mode, setMode, costs, setCosts, allocation, error, valid: total.ok && (mode === 'pending' || !!allocation),
    total: total.ok ? total.value : undefined, fee };
}

export function PaymentBreakdown({ breakdown }: { breakdown: ReturnType<typeof useInstallmentBreakdown> }) {
  const { mode, setMode, costs, setCosts, allocation, error, total, fee } = breakdown;
  return <div className="product-payment-breakdown">
    {mode === 'principal' && <p>Seluruh pembayaran mengurangi pokok utang. Biaya Rp0.</p>}
    <label className="storage"><input type="checkbox" checked={mode === 'split'}
      onChange={event => setMode(event.target.checked ? 'split' : 'principal')} /> Pembayaran mencakup bunga atau biaya</label>
    {mode === 'split' && <div className="fields">
      {(Object.keys(costLabels) as (keyof typeof costLabels)[]).map(key => <RupiahInput key={key} label={costLabels[key]}
        value={costs[key]} onValueChange={value => setCosts(current => ({ ...current, [key]: value }))} />)}
    </div>}
    <details open={mode === 'pending' ? true : undefined}>
      <summary>Opsi jika rincian belum diketahui</summary>
      <label className="storage"><input type="checkbox" checked={mode === 'pending'}
        onChange={event => setMode(event.target.checked ? 'pending' : 'principal')} /> Konfirmasi pokok dan biaya nanti</label>
      {mode === 'pending' && <p>Debit dicatat sekali. Sisa pokok berubah setelah pembagian dikonfirmasi.</p>}
    </details>
    {error && <p role="alert">{error}</p>}
    {total !== undefined && <dl className="product-payment-summary" aria-label="Ringkasan pembayaran">
      <div><dt>Pengurangan pokok</dt><dd>{allocation ? amount(allocation.principal) : 'Belum ditentukan'}</dd></div>
      <div><dt>Biaya</dt><dd>{mode !== 'pending' && fee !== undefined ? amount(String(fee)) : 'Belum ditentukan'}</dd></div>
      <div><dt>Total debit</dt><dd>{amount(total)}</dd></div>
    </dl>}
  </div>;
}

function DebtPayment({ state, debtId, min, write, formatted, mvp }: {
  state: State; debtId: string; min: string; write: Write; formatted: boolean; mvp: boolean;
}) {
  const [debit, setDebit] = useState('');
  const [account, setAccount] = useState('');
  const [date, setDate] = useState(state.today);
  const debt = state.pilot?.debts.find(row => row.id === debtId);
  const breakdown = useInstallmentBreakdown(debit, debt && remainingPrincipal(debt));
  const eligible = state.accounts.filter(row => ['active', 'hidden'].includes(statusAt(row, date)));
  const valid = breakdown.valid && eligible.some(row => row.id === account) && date >= min && date <= state.today;
  return <form onSubmit={event => {
    const data = form(event);
    if (mvp && !valid) return;
    write(stamp => ({ ...stamp, kind: 'debt-pay', payload: { debtId,
      account: field(data, 'account'), date: field(data, 'date'), observedDebit: field(data, 'debit'),
      ...(mvp && breakdown.allocation && { split: breakdown.allocation }),
    } }));
  }}>
    <div className="fields">
      {mvp ? <Select label="Rekening kas" name="account" value={account} onChange={event => setAccount(event.target.value)} required>
        <option value="">Pilih rekening</option>{eligible.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
      </Select> : <CashAccount state={state} />}
      <Input label="Tanggal bayar" name="date" type="date" value={date} onChange={event => setDate(event.target.value)} min={min} max={state.today} required />
      {mvp ? <RupiahInput label="Debit cicilan aktual (Rp)" value={debit} onValueChange={setDebit} required />
        : <Rupiah formatted={formatted} label="Debit cicilan aktual (Rp)" name="debit" />}
      {mvp && <input type="hidden" name="debit" value={debit} />}
    </div>
    {mvp && <PaymentBreakdown breakdown={breakdown} />}
    <Button type="submit" disabled={mvp && !valid}>Catat pembayaran</Button>
  </form>;
}

export function remainingPrincipal(debt: Debt) {
  return BigInt(debt.obligation) - BigInt(debt.principalPaid) - BigInt(debt.priorPrincipal ?? '0');
}

function debtStatus(debt: Debt, today: string, pending: boolean) {
  if (remainingPrincipal(debt) <= 0n) return pending ? 'Perlu konfirmasi' : 'Lunas';
  return debt.dueOn < today ? 'Lewat jatuh tempo' : debt.dueOn === today ? 'Jatuh tempo hari ini' : 'Aktif';
}

function DebtHealth({ active, income }: { active: readonly Debt[]; income: ReturnType<typeof basisFor> }) {
  if (!active.length) return null;
  const monthly = active.reduce((sum, debt) => sum + BigInt(debt.monthlyPayment ?? '0'), 0n);
  const total = BigInt(income.total ?? '0');
  if (total === 0n || active.some(debt => !debt.monthlyPayment)) {
    return <p>Rasio cicilan belum tersedia. Lengkapi gaji dan cicilan bulanan.</p>;
  }
  const ratio = monthly * 10000n / total;
  const level = monthly * 100n >= total * 25n ? 'danger' : monthly * 100n > total * 15n ? 'warning' : 'success';
  const label = level === 'danger' ? 'Beban tinggi' : level === 'warning' ? 'Perlu perhatian' : 'Beban normal';
  return <p className="product-health" data-tone={level}>
    <strong>{label}</strong> · {amount(String(monthly))} per bulan · {Number(ratio / 100n).toLocaleString('id-ID')},
    {String(ratio % 100n).padStart(2, '0')}% dari {income.origin === 'salary' ? 'gaji tercatat' : 'perkiraan gaji'}.
  </p>;
}

function payoffPercent(debt: Debt) {
  const principal = BigInt(debt.obligation);
  const remaining = remainingPrincipal(debt);
  const paid = remaining < 0n ? principal : principal - remaining;
  return Number(paid * 10000n / principal) / 100;
}

function Payoff({ debt, partial }: { debt: Debt; partial: boolean }) {
  const percent = payoffPercent(debt);
  const tone = percent < 25 ? 'danger' : percent < 75 ? 'warning' : 'success';
  return <div className="product-payoff">
    <progress data-tone={tone} aria-label={'Progres pelunasan ' + debt.label} max={100} value={percent} />
    <small>{percent.toLocaleString('id-ID')}% pokok terbayar{partial ? ' · sementara' : ''}</small>
  </div>;
}

function DebtDetails({ debt, version, write, linked }: { debt: Debt; version: number; write: Write; linked?: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const archived = debt.dashboard === false;
  return <>
    <details>
    <summary>Pengaturan utang</summary>
    <form key={version} onSubmit={event => {
      const data = form(event);
      write(stamp => ({ ...stamp, kind: 'debt-details', payload: { debtId: debt.id,
        monthlyPayment: field(data, 'monthly') || null, dashboard: data.get('dashboard') === 'on' } }));
    }}>
      <RupiahField name="monthly" label="Cicilan bulanan (Rp, opsional)" defaultValue={debt.monthlyPayment} />
      <label className="storage"><input type="checkbox" name="dashboard" defaultChecked={debt.dashboard !== false} />
        Tampilkan di Ringkasan</label>
      <Button type="submit">Simpan pengaturan utang</Button>
    </form>
    </details>
    <div className="product-debt-actions">
      {linked && <p>Riwayat terkait dipertahankan saat utang diarsipkan dari Ringkasan.</p>}
      {!linked && <Button variant="quiet" className="product-danger" onClick={() => setConfirm(true)}>Hapus utang salah input</Button>}
      {(linked !== false || archived) && <Button variant="quiet" onClick={() => write(stamp => ({ ...stamp, kind: 'debt-details', payload: {
        debtId: debt.id, monthlyPayment: debt.monthlyPayment ?? null, dashboard: archived,
      } }))}>{archived ? 'Tampilkan lagi di Ringkasan' : 'Arsipkan dari Ringkasan'}</Button>}
    </div>
    {confirm && <Dialog title="Hapus utang salah input?" onClose={() => setConfirm(false)}>
      <p>GT2 akan memeriksa seluruh histori {debt.label}, termasuk pembayaran yang sudah dibatalkan.
        Penghapusan tercatat di jurnal dan tidak mengubah saldo.</p>
      <Button variant="primary" onClick={() => {
        setConfirm(false);
        write(stamp => ({ ...stamp, kind: 'debt-remove', payload: { debtId: debt.id } }));
      }}>Periksa histori dan hapus</Button>
    </Dialog>}
  </>;
}

export function PilotCash({ state, write, records, version, productFixture, mvp = false, debtRefinement = false, section }: {
  state: State; write: Write; records?: readonly RecordEntry[]; version: number; productFixture: boolean; mvp?: boolean; debtRefinement?: boolean; section?: 'adjustment' | 'debt';
}) {
  const pilot = state.pilot ?? emptyPilot;
  const ledger = useMemo(() => records && reportEvents(records), [records]);
  const priorDay = addCalendarDays(state.baseline.date, -1);
  const cycle = mvp && section === 'debt' && state.payday.some(rule => rule.from <= state.today) ? cycleAt(state.today, state.payday) : undefined;
  const cycleReport = cycle && ledger && cycleActual({
    ...ledger, cycle, baseline: state.baseline.date, asOf: state.today, complete: true,
    accountTypes: new Map(state.accounts.map(row => [row.id, row.type])),
  });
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
      <h2 id="pilot-installments">{mvp ? 'Daftar utang' : 'Cicilan dasar'}</h2>
      <p>Pendaftaran utang tidak menambah saldo kas. Catat pencairan sekali jika dana benar-benar diterima.</p>
      {mvp && section === 'debt' && <DebtHealth
        active={pilot.debts.filter(debt => remainingPrincipal(debt) > 0n || pilot.unallocated.some(row => row.debtId === debt.id))}
        income={basisFor(cycleReport, state.estimate, false)} />}
      {mvp && <h3 id="debt-registration">Daftarkan utang baru</h3>}
      <form className={mvp ? "product-debt-registration" : undefined} aria-labelledby={mvp ? "debt-registration" : undefined} key={version} onSubmit={event => {
        const data = form(event);
        const priorOpenedOn = field(data, 'priorOpenedOn');
        const openedOn = field(data, 'openedOn');
        const monthlyPayment = field(data, 'monthly');
        const note = field(data, 'note');
        write(stamp => ({ ...stamp, kind: 'debt-open', payload: {
          label: field(data, 'label'), obligation: field(data, 'obligation'), dueOn: field(data, 'due'),
          ...(priorOpenedOn ? { priorOpenedOn } : openedOn ? { openedOn } : {}),
          ...(monthlyPayment ? { monthlyPayment } : {}), ...(note ? { note } : {}),
          ...(debtRefinement && data.get('dashboard') !== 'on' ? { dashboard: false } : {}) } }));
      }}>
        <div className="fields">
          <Input label="Nama utang" name="label" required maxLength={60} />
          <Rupiah formatted={productFixture || mvp} label={mvp ? "Total pokok utang (Rp)" : "Pokok terdaftar (Rp)"} name="obligation" />
          {debtRefinement && <>
            <Input label="Tanggal mulai utang" name="openedOn" type="date" min={state.baseline.date} max={state.today} defaultValue={state.today} />
            <RupiahField name="monthly" label="Cicilan bulanan (Rp, opsional)" />
          </>}
          <Input label={mvp ? 'Tanggal jatuh tempo' : 'Jatuh tempo'} name="due" type="date" defaultValue={state.today}
            min={productFixture || debtRefinement ? undefined : state.today} required />
          {debtRefinement && <Input label="Catatan utang" name="note" maxLength={120} />}
        </div>
        {debtRefinement && <label className="storage product-debt-checkbox"><input type="checkbox" name="dashboard" defaultChecked /> Tampilkan di Ringkasan</label>}
        {productFixture && priorDay.ok && <details>
          <summary>Utang dari sebelum saldo awal</summary>
          <p>Isi pokok awal utang sebelum pembayaran historis. Catat buktinya sebelum memasukkan cicilan periode berjalan.</p>
          <Input label="Tanggal mulai utang lama" name="priorOpenedOn" type="date" max={priorDay.value} />
        </details>}
        <Button type="submit">Daftarkan utang</Button>
      </form>
      {pilot.debts.length === 0 && (productFixture || mvp) && <p>Belum ada utang yang dicatat.</p>}
      {[...pilot.debts].sort((left, right) => Number(remainingPrincipal(right) > 0n) - Number(remainingPrincipal(left) > 0n)
        || left.dueOn.localeCompare(right.dueOn)).map(debt => {
        const remaining = remainingPrincipal(debt);
        const hasPending = pilot.unallocated.some(row => row.debtId === debt.id);
        const paid = BigInt(debt.principalPaid) + BigInt(debt.priorPrincipal ?? '0');
        const min = debt.openedOn < state.baseline.date ? state.baseline.date : debt.openedOn;
        const payments = ledger && [...ledger.payments.values()].filter(row => row.fact.debtId === debt.id);
        const priorRows = records?.filter(row => row.priorPayment?.debtId === debt.id);
        const amendments = records?.filter(({ intent }) =>
          (intent.kind === 'debt-correct' || intent.kind === 'debt-cancel') && intent.payload.target.fact.debtId === debt.id);
        return <details key={debt.id}>
        <summary>{debt.label} · {mvp && <>{debtStatus(debt, state.today, hasPending)} · </>}
          Sisa pokok {amount(String(remaining > 0n ? remaining : 0n))}{debt.dashboard === false && ' · Diarsipkan dari Ringkasan'}</summary>
        <p>Jatuh tempo {debt.dueOn}{hasPending && ' · Sisa pokok masih parsial.'}</p>
        {mvp && debt.monthlyPayment && <p>Cicilan bulanan {amount(debt.monthlyPayment)}{
          remaining > 0n && !hasPending && ` · Minimum ${(remaining + BigInt(debt.monthlyPayment) - 1n) / BigInt(debt.monthlyPayment)} kali jika seluruh cicilan masuk pokok`}</p>}
        {mvp && debt.note && <p>{debt.note}</p>}
        {debtRefinement && <DebtDetails debt={debt} version={version} write={write}
          linked={debt.disbursed || paid > 0n || hasPending || (records && debtHasHistory(debt.id, records))} />}
        {mvp && <>
          <p>Pokok terbayar {amount(String(paid))} dari {amount(debt.obligation)}</p>
          <Payoff debt={debt} partial={hasPending} />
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
        <LoanAction title={mvp ? remaining > 0n ? 'Bayar cicilan' : 'Catat biaya utang' : 'Catat cicilan aktual'} collapsed={mvp}>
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

type CalendarMode = 'week' | 'calendar' | 'year';
export type SummaryPeriod = CalendarMode | 'cycle';
const months = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat('id-ID', {
  month: 'long', timeZone: 'UTC',
}).format(new Date(Date.UTC(2020, index, 1))));
const shortDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const calendarLabel = (date: string) => shortDate.format(new Date(date + 'T00:00:00Z'));

function calendarPeriod(mode: CalendarMode, today: string, year = today.slice(0, 4), month = today.slice(5, 7)): Cycle | undefined {
  if (mode === 'week') {
    const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
    const monday = addCalendarDays(today, -((weekday + 6) % 7));
    const end = monday.ok && addCalendarDays(monday.value, 7);
    return monday.ok && end && end.ok ? { start: monday.value, end: end.value } : undefined;
  }
  const start = mode === 'year' ? year + '-01-01' : year + '-' + month + '-01';
  if (!parseBusinessDate(start).ok || start > today) return;
  const endYear = Number(year) + (mode === 'year' || month === '12' ? 1 : 0);
  const endMonth = mode === 'year' || month === '12' ? 1 : Number(month) + 1;
  return { start, end: endYear + '-' + String(endMonth).padStart(2, '0') + '-01' };
}

function inPeriod(event: LedgerEvent, period: Cycle, today: string) {
  return event.date >= period.start && event.date < period.end && event.date <= today &&
    (event.status === 'posted' || event.status === 'imported');
}

const expenseOf = (flow: ReturnType<typeof classifyFlows>) =>
  (flow.ordinaryExpenses ?? 0n) + (flow.transactionFees ?? 0n) + (flow.financingFees ?? 0n);

const cashOutOf = (flow: ReturnType<typeof classifyFlows>) =>
  expenseOf(flow) + (flow.principalRepayment ?? 0n) + (flow.unclassifiedOutflow ?? 0n);

function cashTotals(report: NonNullable<ReturnType<typeof cycleActual>>) {
  const cashOut = BigInt(report.expense) + BigInt(report.principal) + BigInt(report.unknown);
  return { cash_out: String(cashOut), net_cash_flow: String(BigInt(report.income) + BigInt(report.financing) - cashOut) };
}

export function HistoryFlow({ records, ids }: { records: readonly RecordEntry[]; ids: readonly string[] }) {
  const selected = new Set(ids);
  let income = 0n, expenses = 0n, principal = 0n, unknown = 0n;
  for (const event of reportEvents(records).events) {
    if (!selected.has(event.id)) continue;
    const flow = classifyFlows(event);
    income += flow.externalIncome ?? 0n;
    expenses += expenseOf(flow);
    principal += flow.principalRepayment ?? 0n;
    unknown += flow.unclassifiedOutflow ?? 0n;
  }
  return <dl className="product-history-flow">
    <div><dt>Pemasukan</dt><dd>{amount(String(income))}</dd></div>
    <div><dt>Pengeluaran dan biaya</dt><dd>{amount(String(expenses))}</dd></div>
    {principal > 0n && <div><dt>Pokok terbayar</dt><dd>{amount(String(principal))}</dd></div>}
    {unknown > 0n && <div><dt>Debit belum terklasifikasi</dt><dd>{amount(String(unknown))}</dd></div>}
  </dl>;
}

function Distribution({ rows, label, totalLabel }: { rows: readonly [string, bigint][]; label: string; totalLabel: string }) {
  const total = rows.reduce((sum, [, value]) => sum + value, 0n);
  const [selected, setSelected] = useState<string>();
  let offset = 0;
  return <figure className="product-distribution">
    <figcaption>{label}</figcaption>
    <div className="product-donut">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r="48" fill="none" stroke="var(--line)" strokeWidth="12" />
        <g transform="rotate(-90 60 60)">{total > 0n && rows.map(([name, value], index) => {
          const size = Number(value * 1000000n / total) / 10000;
          const start = offset;
          offset += size;
          return <circle key={name} className="product-donut-segment" data-color={index % 5} data-dimmed={!!selected && selected !== name || undefined}
            cx="60" cy="60" r="48" fill="none" stroke="currentColor" strokeWidth="12"
            pathLength="100" strokeDasharray={size + ' ' + (100 - size)} strokeDashoffset={-start} />;
        })}</g>
      </svg>
      <div className="product-donut-total"><span>{totalLabel}</span><strong>{amount(String(total))}</strong></div>
    </div>
    <ul>{rows.map(([name, value], index) => {
      const percent = total > 0n ? value * 10000n / total : 0n;
      const percentLabel = percent === 0n && value > 0n ? '<0,01%' : (Number(percent) / 100).toLocaleString('id-ID') + '%';
      return <li key={name}><button type="button" aria-pressed={selected === name}
        onClick={() => setSelected(selected === name ? undefined : name)}>
        <span className="product-chart-key" data-color={index % 5} aria-hidden="true" />
        <span>{name}</span><strong>{amount(String(value))} <small>{percentLabel}</small></strong>
      </button></li>;
    })}</ul>
  </figure>;
}

function CashOutBreakdown({ source, period, today, monthly, summary = false }: {
  source: ReturnType<typeof reportEvents>; period: Cycle; today: string; monthly: boolean; summary?: boolean;
}) {
  const categories = new Map<string, bigint>();
  const timeline = new Map<string, bigint>();
  const byCategory = (label: string, value: bigint) => {
    if (value > 0n) categories.set(label, (categories.get(label) ?? 0n) + value);
  };
  for (const event of source.events) {
    if (!inPeriod(event, period, today)) continue;
    const flow = classifyFlows(event);
    const ordinary = flow.ordinaryExpenses ?? 0n;
    const transactionFees = flow.transactionFees ?? 0n;
    const financingFees = flow.financingFees ?? 0n;
    const names = source.categoryNames.get(event.id);
    byCategory(names?.label ?? 'Tanpa kategori', ordinary);
    byCategory(event.kind === 'transfer' || event.kind === 'combined_transfer' ? 'Biaya transfer' : names?.feeLabel ?? 'Biaya transaksi', transactionFees);
    byCategory('Pokok cicilan', flow.principalRepayment ?? 0n);
    byCategory('Biaya utang', financingFees);
    byCategory('Debit belum terklasifikasi', flow.unclassifiedOutflow ?? 0n);
    if (!summary) {
      const key = monthly ? event.date.slice(0, 7) : event.date;
      const cashOut = cashOutOf(flow);
      if (cashOut > 0n) timeline.set(key, (timeline.get(key) ?? 0n) + cashOut);
    }
  }
  const total = [...categories.values()].reduce((sum, value) => sum + value, 0n);
  if (!total) return <p>Belum ada kas keluar pada periode ini.</p>;
  const list = (title: string, rows: readonly [string, bigint][]) => <section className="product-report-breakdown">
    <h3>{title}</h3>
    <ul>{rows.map(([label, value]) => <li key={label}>
      <div><span>{label}</span><strong>{amount(String(value))}</strong></div>
      <progress aria-label={label} max="100" value={Number(value * 10000n / total) / 100} />
    </li>)}</ul>
  </section>;
  return <>
    <Distribution label="Kas keluar per kategori" totalLabel="Total kas keluar" rows={[...categories].sort((a, b) =>
      a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] > b[1] ? -1 : 1)} />
    {!summary && list(monthly ? 'Kas keluar per bulan' : 'Hari dengan kas keluar',
      [...timeline].sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) =>
        [monthly ? months[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4) : calendarLabel(key), value]))}
  </>;
}

function DashboardTrend({ source, period, today, monthly, tracked }: {
  source: ReturnType<typeof reportEvents>; period: Cycle; today: string; monthly: boolean; tracked: string;
}) {
  const [selected, setSelected] = useState<string>();
  const points = new Map<string, { date: string; income: bigint; expense: bigint; delta: bigint }>();
  const dayMs = 86_400_000;
  const start = Date.parse(period.start);
  const step = Date.parse(today) - start >= 7 * dayMs ? 7 : 1;
  const group = (date: string) => monthly ? date.slice(0, 7) : String(Math.floor((Date.parse(date) - start) / (step * dayMs)));
  for (const event of source.events) {
    if (!inPeriod(event, period, today)) continue;
    const key = group(event.date);
    const row = points.get(key) ?? { date: event.date, income: 0n, expense: 0n, delta: 0n };
    const flow = classifyFlows(event);
    if (event.date > row.date) row.date = event.date;
    row.income += flow.externalIncome ?? 0n;
    row.expense += cashOutOf(flow);
    row.delta += accountPostings(event).reduce((sum, posting) => sum + posting.delta, 0n);
    points.set(key, row);
  }
  const flows = [...points.values()].sort((a, b) => a.date.localeCompare(b.date));
  const opening = BigInt(tracked) - flows.reduce((sum, row) => sum + row.delta, 0n);
  let close = opening;
  const balances = [{ date: period.start, value: opening }, ...flows.map(row => ({ date: row.date, value: close += row.delta }))];
  const active = flows.find(row => row.date === selected) ?? flows.at(-1);
  const activeIndex = active ? flows.indexOf(active) + 1 : 0;
  const max = flows.reduce((top, row) => [row.income, row.expense].reduce((high, value) => value > high ? value : high, top), 0n);
  const high = balances.reduce((top, row) => row.value > top ? row.value : top, opening);
  const low = balances.reduce((bottom, row) => row.value < bottom ? row.value : bottom, opening);
  const scale = high - low || 1n;
  const midpoint = low + (high - low) / 2n;
  const elapsed = Math.max(dayMs, Date.parse(balances.at(-1)!.date) - start + dayMs);
  const x = (date: string, index: number) => 8 + ((Date.parse(date) - start + (index > 0 ? dayMs : 0)) / elapsed) * 284;
  const y = (value: bigint) => high === low ? 46 : 82 - Number((value - low) * 7400n / scale) / 100;
  const path = balances.map((row, index) => index
    ? `H ${x(row.date, index)} V ${y(row.value)}` : `M ${x(row.date, index)} ${y(row.value)}`).join(' ');
  const difference = close - opening;
  const height = (value: bigint) => max ? Number(value * 10000n / max) / 100 + '%' : '0%';
  const label = (date: string) => monthly ? months[Number(date.slice(5, 7)) - 1] : calendarLabel(date);
  return <div className="product-mini-chart">
    {max > 0n && active ? <>
      <div className="product-flow-legend"><span data-flow="income">Pemasukan</span><span data-flow="expense">Kas keluar</span></div>
      <p className="product-chart-label" aria-live="polite"><span>{label(active.date)}</span>
        <strong>{amount(String(active.income))} / {amount(String(active.expense))}</strong></p>
      <div className="product-flow-chart">
        <span className="product-chart-max">{amount(String(max))}</span>
        <div className="product-mini-bars" role="group" aria-label="Grafik arus kas">
          {flows.map(row => <button type="button" key={row.date} aria-pressed={row.date === active.date}
            aria-label={label(row.date) + ' · Pemasukan ' + amount(String(row.income)) + ' · Kas keluar ' + amount(String(row.expense))}
            onClick={() => setSelected(row.date)}><span className="product-mini-track">
            <span data-flow="income" style={{ height: height(row.income) }} /><span data-flow="expense" style={{ height: height(row.expense) }} />
            </span><small>{monthly ? label(row.date).slice(0, 3) : Number(row.date.slice(8))}</small></button>)}
        </div>
      </div>
    </> : <p>Belum ada pemasukan atau kas keluar pada periode ini.</p>}
    <figure className="product-balance-trend">
      <figcaption>Tren saldo total</figcaption>
      {flows.length < 2 ? <p>{flows.length ? 'Baru ada satu periode dengan aktivitas.' : 'Belum ada aktivitas pada periode ini.'}</p> : <>
        <div className="product-balance-plot">
          <div className="product-balance-scale" aria-label="Skala saldo">
            {(high === low ? [high] : [high, midpoint, low]).map((value, index) => <span key={index}>{amount(String(value))}</span>)}
          </div>
          <svg viewBox="0 0 300 90" role="img" aria-label="Perubahan saldo pada periode aktivitas">
            {[8, 45, 82].map(level => <line key={level} x1="0" x2="300" y1={level} y2={level} className="product-balance-grid" />)}
            <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />
            {balances.map((row, index) => <g key={index}>
              <circle cx={x(row.date, index)} cy={y(row.value)} r={index === activeIndex ? 4 : 2.5} fill="currentColor" />
              {index > 0 && <circle className="product-balance-touch" cx={x(row.date, index)} cy={y(row.value)}
                r="12" fill="transparent" onClick={() => setSelected(row.date)} />}
            </g>)}
          </svg>
        </div>
        <div className="product-balance-dates"><span>{calendarLabel(period.start)}</span><span>{calendarLabel(flows.at(-1)!.date)}</span></div>
        {!max && <Select label="Tanggal saldo" value={active?.date} onChange={event => setSelected(event.target.value)}>
          {flows.map(row => <option key={row.date} value={row.date}>{calendarLabel(row.date)}</option>)}
        </Select>}
        {active && <div className="product-balance-selection" role="status">Saldo {calendarLabel(active.date)} <strong>{amount(String(balances[activeIndex].value))}</strong>
          <span>Perubahan {active.delta > 0n ? '+' : ''}{amount(String(active.delta))}</span></div>}
      </>}
      <dl className="product-balance-ends"><div><dt>Awal periode</dt><dd>{amount(String(opening))}</dd></div>
        <div><dt>Akhir periode</dt><dd>{amount(String(close))}</dd></div>
        <div><dt>Perubahan</dt><dd>{difference > 0n ? '+' : ''}{amount(String(difference))}</dd></div></dl>
    </figure>
  </div>;
}

function budgetProgress(allocation: ReturnType<typeof budgetAllocation>, actual: NonNullable<ReturnType<typeof cycleActual>>) {
  const used = [actual.needs, actual.installments, actual.wants, actual.savings].map(value => BigInt(value));
  return budgetLabels.map((label, index) => ({ label, used: used[index], target: allocation.amounts[index], savings: index === 3 }));
}

function BudgetObligations({ allocation }: { allocation: ReturnType<typeof budgetAllocation> }) {
  const { monthly, cap, excess, gap, deficit, ratio, incomplete } = allocation;
  return <div className="product-budget-obligations">
    <p>Cicilan aktif <strong>{amount(String(monthly))} per bulan</strong>
      {ratio !== null && ' · ' + (Number(ratio) / 100).toLocaleString('id-ID') + '% dari gaji'}</p>
    {cap !== null && <p>Batas rencana cicilan 30% · {amount(String(cap))}</p>}
    {excess > 0n && ratio !== null && <p data-tone="warning">Kewajiban melampaui batas sebesar {amount(String(excess))}
      {' (' + (Number(ratio - 3000n) / 100).toLocaleString('id-ID') + ' poin persentase).'}</p>}
    {gap > 0n && <p data-tone="warning">Cicilan di luar alokasi rencana {amount(String(gap))}.</p>}
    {deficit > 0n && <p data-tone="warning">Porsi kebutuhan dan cicilan kurang {amount(String(deficit))} untuk menutup cicilan.</p>}
    {incomplete && <p>Lengkapi nominal bulanan utang aktif untuk menghitung seluruh kewajiban.</p>}
  </div>;
}

function BudgetProgress({ rows }: { rows: ReturnType<typeof budgetProgress> }) {
  return <ul className="product-budget-bars">{rows.map(({ label, used, target, savings }) => {
    const over = used > target;
    const percent = target > 0n ? Number((used > 0n ? used : 0n) * 100n / target) : undefined;
    return <li key={label}>
      <div><span>{label}</span><strong>{amount(String(used))} / {amount(String(target))}</strong></div>
      {percent !== undefined && <progress aria-label={label} data-over={over && !savings || undefined} max={100} value={Math.min(100, percent)} />}
      <small>{over ? (savings ? 'Melebihi target ' : 'Melebihi alokasi ') + amount(String(used - target))
        : percent === undefined ? 'Belum ada target' : percent + '% dari alokasi'}</small>
    </li>;
  })}</ul>;
}

export function ProductInsights({ state, records, tracked, operational, openReports, openDebts, openBudget }: {
  state: State; records?: readonly RecordEntry[]; tracked: string; operational: string;
  openReports: (mode: SummaryPeriod) => void; openDebts?: () => void; openBudget?: () => void;
}) {
  const [mode, setMode] = useState<SummaryPeriod>('week');
  const source = useMemo(() => records && reportEvents(records), [records]);
  const cycle = state.payday.some(rule => rule.from <= state.today) ? cycleAt(state.today, state.payday) : undefined;
  const period = mode === 'cycle' ? cycle : calendarPeriod(mode, state.today);
  const from = period && (period.start < state.baseline.date ? state.baseline.date : period.start);
  const accounts = useMemo(() => new Map(state.accounts.map(row => [row.id, row.type])), [state.accounts]);
  const actual = source && period && from && cycleActual({
    ...source, accountTypes: accounts, cycle: { ...period, start: from },
    baseline: state.baseline.date, asOf: state.today, complete: true,
  });
  const totals = actual && cashTotals(actual);
  const cycleReport = source && cycle && cycleActual({
    ...source, accountTypes: accounts, cycle, baseline: state.baseline.date, asOf: state.today, complete: true,
  });
  const active = state.pilot?.debts.filter(debt => remainingPrincipal(debt) > 0n ||
    state.pilot?.unallocated.some(row => row.debtId === debt.id)) ?? [];
  const visibleDebts = active.filter(debt => debt.dashboard !== false).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const shownPrincipal = visibleDebts.reduce((sum, debt) => sum + (remainingPrincipal(debt) > 0n ? remainingPrincipal(debt) : 0n), 0n);
  const income = basisFor(cycleReport, state.estimate, false);
  const plan = cycle && state.pilot?.budgets.find(row => row.start === cycle.start);
  const allocation = plan && budgetAllocation(plan.shares, state.pilot?.debts ?? [], state.estimate ?? plan.basis.salary);
  const budgetRows = allocation && cycleReport && budgetProgress(allocation, cycleReport);
  const nonnegative = (value: bigint) => value > 0n ? value : 0n;
  const safeToSpend = plan && allocation && !allocation.gap && !allocation.incomplete && budgetRows && cycleReport && cycleReport.unknown === '0' && cycleReport.unmapped === '0' &&
    !budgetNeedsReview(plan, basisFor(cycleReport, state.estimate, plan.includeExtra)) ? (() => {
      const [needs, installments, wants, savings] = budgetRows.map(row => nonnegative(row.target - row.used));
      const remainingCash = nonnegative(BigInt(operational) - needs - installments - savings);
      return remainingCash < wants ? remainingCash : wants;
    })() : undefined;
  return <div className="product-insights">
    <section className="product-income-card" aria-label="Arus kas">
      <div className="product-section-head"><h3>Arus kas</h3><Button variant="quiet" onClick={() => openReports(mode)}>Buka Laporan</Button></div>
      <fieldset className="product-entry-kinds"><legend>Periode ringkasan</legend>
        <div className="product-segments">{([['week', 'Minggu'], ['calendar', 'Bulan'], ['cycle', 'Gajian'], ['year', 'Tahun']] as const)
          .map(([key, label]) => <label key={key}><input type="radio" name="summary-period" checked={mode === key}
            onChange={() => setMode(key)} /><span>{label}</span></label>)}</div>
      </fieldset>
      {actual && totals && from ? <>
        <p>{calendarLabel(from)} – {calendarLabel(state.today)}{from !== period?.start && ' · Sejak saldo awal'}</p>
        <dl className="product-insight-totals">
          <div className="product-income-primary"><dt>Pemasukan</dt><dd>{amount(actual.income)}</dd></div>
          <div><dt>Total kas keluar</dt><dd>{amount(totals.cash_out)}</dd></div>
          <div><dt>Arus kas bersih</dt><dd>{amount(totals.net_cash_flow)}</dd></div>
          {actual.financing !== '0' && <div><dt>Pencairan utang bruto</dt><dd>{amount(actual.financing)}</dd></div>}
        </dl>
        {source && period && <DashboardTrend source={source} period={{ ...period, start: from }} today={state.today} monthly={mode === 'year'} tracked={tracked} />}
        {source && period && <details className="product-expense-detail">
          <summary>Distribusi kas keluar</summary>
          <CashOutBreakdown source={source} period={{ ...period, start: from }} today={state.today} monthly={mode === 'year'} summary />
        </details>}
        {actual.unknown !== '0' && <p>Debit belum terklasifikasi {amount(actual.unknown)}</p>}
      </> : <p>{mode === 'cycle' && !cycle ? 'Atur jadwal gajian di Rencana untuk melihat siklus.' : 'Histori lengkap diperlukan untuk menghitung periode ini.'}</p>}
    </section>
    <section className="product-debt-card" aria-label="Utang aktif">
      <div className="product-section-head"><h3>Utang aktif</h3>{openDebts && <Button variant="quiet" onClick={openDebts}>Lihat utang</Button>}</div>
      {active.length ? <>
        {!!visibleDebts.length && <dl className="product-debt-total"><div><dt>Sisa pokok utang yang ditampilkan</dt><dd>{amount(String(shownPrincipal))}</dd></div></dl>}
        {!!visibleDebts.length && <p>Progres pelunasan per utang</p>}
        <ul className="product-debt-bars">{visibleDebts.slice(0, 3).map(debt => <li key={debt.id}>
          <div><span>{debt.label}</span><strong>{amount(String(remainingPrincipal(debt)))}</strong></div>
          <Payoff debt={debt} partial={state.pilot?.unallocated.some(row => row.debtId === debt.id) ?? false} />
          <small>{debtStatus(debt, state.today, state.pilot?.unallocated.some(row => row.debtId === debt.id) ?? false)} · {calendarLabel(debt.dueOn)}</small>
        </li>)}</ul>
        {!visibleDebts.length && <p>Utang aktif disembunyikan dari Ringkasan.</p>}
        <DebtHealth active={active} income={income} />
      </> : <p>Belum ada utang aktif.</p>}
    </section>
    <section className="product-budget-card" aria-label="Anggaran siklus gajian">
      <div className="product-section-head"><h3>Anggaran siklus gajian</h3>{openBudget && <Button variant="quiet" onClick={openBudget}>Lihat anggaran</Button>}</div>
      {budgetRows ? <BudgetProgress rows={budgetRows} /> : <p>{plan ? 'Histori lengkap diperlukan untuk melihat realisasi.' : 'Belum ada anggaran untuk siklus ini.'}</p>}
      {safeToSpend !== undefined ? <p><strong>Aman dibelanjakan (perkiraan) · {amount(String(safeToSpend))}</strong><br />
        Dibatasi oleh sisa alokasi keinginan dan kas setelah mencadangkan kebutuhan, cicilan, dan tabungan.</p>
        : plan && <p>Perkiraan belanja tersedia setelah histori, kategori biaya dan dasar anggaran terverifikasi.</p>}
    </section>
  </div>;
}

const reportMetrics = [
  ['income', 'Pemasukan'], ['financing', 'Pencairan utang bruto'], ['expense', 'Pengeluaran dan biaya'],
  ['principal', 'Pokok terbayar'], ['unknown', 'Pengeluaran belum terklasifikasi'],
  ['savings', 'Perpindahan neto ke tabungan'], ['adjustment', 'Penyesuaian saldo'],
  ['needs', 'Kebutuhan'], ['wants', 'Keinginan'], ['installments', 'Cicilan terklasifikasi'],
  ['unmapped', 'Biaya tanpa pemetaan anggaran'],
  ['cash_out', 'Total kas keluar'], ['net_cash_flow', 'Arus kas bersih'],
] as const;

function AllocationBar({ shares }: { shares: readonly string[] }) {
  const values = shares.map(value => BigInt(value));
  const total = values.reduce((sum, value) => sum + value, 0n);
  if (!total) return null;
  return <div className="product-allocation-track" aria-hidden="true">
    {values.map((value, index) => <span key={index} data-color={index} style={{
      flexGrow: Number(value * 10000n / total),
    }} />)}
  </div>;
}

export function PilotReports({ state, records, write, load, readOnly, productFixture, section, status, busy, initialMode = 'cycle' }: {
  state: State; records?: readonly RecordEntry[]; write: Write; load: () => void; readOnly?: boolean;
  productFixture: boolean; section?: 'budget' | 'report'; status?: string; busy?: boolean; initialMode?: SummaryPeriod;
}) {
  const [mode, setMode] = useState<SummaryPeriod | 'custom'>(initialMode);
  const [start, setStart] = useState(state.baseline.date);
  const [end, setEnd] = useState(state.today);
  const [year, setYear] = useState(state.today.slice(0, 4));
  const [month, setMonth] = useState(state.today.slice(5, 7));
  const [includeExtra, setIncludeExtra] = useState(false);
  const [preset, setPreset] = useState<BudgetPreset | 'manual'>('50/30/20');
  const [editingBudget, setEditingBudget] = useState(false);
  const [redirect, setRedirect] = useState<'' | 'wants' | 'savings'>('');
  const [redirectAmount, setRedirectAmount] = useState('0');
  const [budgetError, setBudgetError] = useState('');
  const current = state.payday.some(rule => rule.from <= state.today) ? cycleAt(state.today, state.payday) : undefined;
  const inclusive = addCalendarDays(end, 1);
  const requested = mode === 'cycle' ? current : mode === 'custom'
    ? inclusive.ok && parseBusinessDate(start).ok && start <= end ? { start, end: inclusive.value } : undefined
    : calendarPeriod(mode as CalendarMode, state.today, year, month);
  const exclusive = requested ? { ...requested, start: requested.start < state.baseline.date ? state.baseline.date : requested.start } : undefined;
  const source = useMemo(() => records && reportEvents(records), [records]);
  const accountTypes = useMemo(() => new Map(state.accounts.map(row => [row.id, row.type])), [state.accounts]);
  const forRange = (cycle: typeof current) => source && cycle && cycle.start < cycle.end ? cycleActual({
    cycle, baseline: state.baseline.date, asOf: state.today, complete: true,
    ...source, accountTypes,
  }) : undefined;
  const actual = forRange(exclusive);
  const report = actual && { ...actual, ...cashTotals(actual) };
  const reportLastDay = exclusive && addCalendarDays(exclusive.end, -1);
  const observedEnd = reportLastDay?.ok && reportLastDay.value < state.today ? reportLastDay.value : state.today;
  const currentActual = forRange(current);
  const weekStart = requested && mode === 'week' ? addCalendarDays(requested.start, -7) : undefined;
  const weekEnd = mode === 'week' ? addCalendarDays(state.today, -6) : undefined;
  const periods = mode === 'week'
    ? report && requested && weekStart?.ok && weekEnd?.ok && weekStart.value >= state.baseline.date
      ? { current: requested, previous: { start: weekStart.value, end: weekEnd.value },
        days: (Date.parse(weekEnd.value) - Date.parse(weekStart.value)) / 86_400_000 } : undefined
    : productFixture && report && requested ? comparablePeriods(requested, state.baseline.date, state.today) : undefined;
  const previousActual = forRange(periods?.previous);
  const historicalPlans = state.pilot?.budgets.filter(row => row.start !== current?.start);
  const basis = basisFor(currentActual, state.estimate, includeExtra);
  const plan = state.pilot?.budgets.find(row => row.start === current?.start);
  const savedBasis = plan && basisFor(currentActual, state.estimate, plan.includeExtra);
  const debts = state.pilot?.debts ?? [];
  const planAllocation = plan && budgetAllocation(plan.shares, debts, state.estimate ?? plan.basis.salary);
  const basePreview = basis.total && preset !== 'manual' ? allocate(basis.total, preset) : undefined;
  const baseAllocation = basePreview && budgetAllocation(basePreview, debts, state.estimate ?? basis.salary);
  const redirectValue = parseIdr(redirectAmount || '0', 'nonnegative');
  const redirects = !!(redirect && baseAllocation && !baseAllocation.monthly && !baseAllocation.incomplete);
  const redirectError = redirects && (!redirectValue.ok || BigInt(redirectValue.value) > baseAllocation!.amounts[0]);
  const preview = basePreview && redirects && redirect && redirectValue.ok && !redirectError
    ? reallocateBudget(basePreview, BigInt(redirectValue.value), redirect) : basePreview;
  const previewAllocation = preview && budgetAllocation(preview, debts, state.estimate ?? basis.salary);
  const budgetForm = !readOnly && current && currentActual && basis.total && <form onSubmit={event => {
    const data = form(event);
    setBudgetError('');
    const shares: BudgetShares = preset === 'manual'
      ? [field(data, 'needs'), field(data, 'wants'), field(data, 'savings')] : preview!;
    if (redirectError) return;
    if (section === 'budget') {
      const totals = budgetTotals(basis.total!, shares);
      if (totals.allocated !== basis.total) {
        setBudgetError('Jumlah alokasi harus sama dengan dasar anggaran.');
        return;
      }
    }
    write(stamp => ({ ...stamp, kind: 'budget', payload: { start: current.start,
      preset: redirects && redirectValue.ok && BigInt(redirectValue.value) > 0n ? 'manual' : preset,
      basis, shares, includeExtra, overageAcknowledged: data.get('overage') === 'on' } }), () => setEditingBudget(false));
  }}>
    <p>Dasar {basis.origin === 'salary' ? 'gaji aktual' : 'estimasi gaji'} {amount(basis.total)}.</p>
    <label className="storage"><input type="checkbox" checked={includeExtra} onChange={event => setIncludeExtra(event.target.checked)} />
      Sertakan pemasukan tambahan pada siklus ini</label>
    <Select label="Pembagian anggaran" value={preset} onChange={event => setPreset(event.target.value as typeof preset)}>
      {Object.keys(budgetPresets).map(key => <option key={key} value={key}>{key}</option>)}
      <option value="manual">Manual</option>
    </Select>
    {preset === 'manual' ? <div className="fields">
      {(['needs', 'wants', 'savings'] as const).map((name, index) => <Rupiah key={name}
        formatted={productFixture || section !== undefined} label={shareNames[index] + ' (Rp)'} name={name} value={plan?.shares[index]} />)}
      {section !== 'budget' && <label className="storage"><input type="checkbox" name="overage" /> Konfirmasi alokasi di atas dasar jika ada</label>}
    </div> : previewAllocation && <>
      {section === 'budget' && baseAllocation && !baseAllocation.monthly && !baseAllocation.incomplete && <>
        <Select label="Alihkan sebagian porsi kebutuhan" value={redirect}
          onChange={event => setRedirect(event.target.value as typeof redirect)}>
          <option value="">Pertahankan seluruh porsi kebutuhan</option>
          <option value="wants">Alihkan ke Keinginan</option>
          <option value="savings">Alihkan ke Tabungan</option>
        </Select>
        {redirect && <RupiahInput label="Nominal realokasi (Rp)" value={redirectAmount} onValueChange={setRedirectAmount}
          error={redirectError ? 'Nominal realokasi melebihi porsi kebutuhan atau belum valid.' : undefined} />}
      </>}
      <AllocationBar shares={previewAllocation.amounts.map(String)} />
      <dl className="product-allocation-amounts">{previewAllocation.amounts.map((value, index) =>
        <div key={budgetLabels[index]}><dt>{budgetLabels[index]}</dt><dd>{amount(String(value))}</dd></div>)}</dl>
      {section === 'budget' && <BudgetObligations allocation={previewAllocation} />}
    </>}
    <Button type="submit" disabled={busy || redirectError}>Simpan rencana anggaran</Button>
    {budgetError && <p role="alert">{budgetError}</p>}
    {section === 'budget' && <p role="status">{busy ? 'Menyimpan…' : status}</p>}
  </form>;
  const titleId = section === 'budget' ? 'pilot-budget' : 'pilot-reports';
  const editBudget = () => {
    setPreset(plan?.preset ?? '50/30/20');
    setIncludeExtra(plan?.includeExtra ?? false);
    setRedirect('');
    setRedirectAmount('0');
    setBudgetError('');
    setEditingBudget(true);
  };
  return <section className={section === 'budget' ? 'product-plan-budget' : undefined} aria-labelledby={titleId}>
    <div className="product-section-head">
      <h2 id={titleId}>{section === 'budget' ? 'Anggaran gajian' : section === 'report' ? 'Laporan periode' : 'Laporan dan anggaran gajian'}</h2>
      {section === 'budget' && budgetForm && <Button variant="quiet" onClick={editBudget}>{plan ? 'Ubah anggaran' : 'Susun anggaran'}</Button>}
    </div>
    {!records && <>
      <p>{section === 'budget' ? 'Verifikasi histori lengkap sebelum menyimpan anggaran.'
        : section === 'report' ? 'Verifikasi histori lengkap sebelum melihat angka periode.'
          : 'Verifikasi histori lengkap sebelum melihat angka periode atau menyimpan anggaran.'}</p>
      <Button onClick={load}>{section === 'budget' ? 'Verifikasi histori untuk anggaran' : 'Verifikasi seluruh histori untuk laporan'}</Button>
    </>}
    {section !== 'budget' && <>
    <Select label="Periode laporan" value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
      <option value="cycle">Siklus gajian berjalan</option><option value="week">Minggu ini</option>
      <option value="calendar">Bulan kalender</option><option value="year">Tahun kalender</option>
      <option value="custom">Rentang tanggal</option>
    </Select>
    {(mode === 'calendar' || mode === 'year') && <div className="fields">
      <Select label="Tahun laporan" value={year} onChange={event => {
        setYear(event.target.value);
        if (event.target.value === state.today.slice(0, 4) && month > state.today.slice(5, 7)) setMonth(state.today.slice(5, 7));
      }}>
        {Array.from({ length: Number(state.today.slice(0, 4)) - Number(state.baseline.date.slice(0, 4)) + 1 },
          (_, index) => Number(state.today.slice(0, 4)) - index).map(value => <option key={value}>{value}</option>)}
      </Select>
      {mode === 'calendar' && <Select label="Bulan laporan" value={month} onChange={event => setMonth(event.target.value)}>
        {months.slice(0, year === state.today.slice(0, 4) ? Number(state.today.slice(5, 7)) : 12)
          .map((label, index) => <option key={label} value={String(index + 1).padStart(2, '0')}>{label}</option>)}
      </Select>}
    </div>}
    {mode === 'custom' && <div className="fields">
      <Input label="Tanggal awal laporan" type="date" max={state.today} value={start} onChange={event => setStart(event.target.value)} />
      <Input label="Tanggal akhir laporan" type="date" max={state.today} value={end} onChange={event => setEnd(event.target.value)} />
    </div>}
    {records && (!report ? <p>{mode === 'cycle' && !current ? 'Atur jadwal gajian di Rencana untuk melihat siklus.' : 'Data periode belum tersedia atau mulai sebelum saldo awal.'}</p> : <>
      <p>Mulai {exclusive?.start}{exclusive && exclusive.end > state.today ? ' · Data sampai ' + state.today : ''}
        {exclusive?.start !== requested?.start && ' · Histori periode ini dimulai dari saldo awal.'}</p>
      <dl className="product-insight-totals" aria-label="Ringkasan kas periode">
        <div className="product-income-primary"><dt>Pemasukan</dt><dd>{amount(report.income)}</dd></div>
        <div><dt>Total kas keluar</dt><dd>{amount(report.cash_out)}</dd></div>
        <div><dt>Arus kas bersih</dt><dd>{amount(report.net_cash_flow)}</dd></div>
      </dl>
      {section === 'report' && exclusive && reportLastDay?.ok && <Button onClick={() => downloadReportCsv(
        'gt2-laporan-' + exclusive.start + '_' + observedEnd + '.csv',
        ['awal_periode', 'akhir_periode', 'akhir_tercakup', 'klasifikasi', ...reportMetrics.map(([key]) => key + '_idr')],
        [exclusive.start, reportLastDay.value, observedEnd, report.unknown === '0' ? 'confirmed' : 'partial',
          ...reportMetrics.map(([key]) => report[key])],
      )}>Unduh CSV laporan</Button>}
      {section === 'report' && source && exclusive && <CashOutBreakdown source={source} period={exclusive}
        today={state.today} monthly={mode === 'year' || Date.parse(observedEnd) - Date.parse(exclusive.start) >= 31 * 86_400_000} />}
      <dl>{reportMetrics.filter(([key]) => key !== 'income' && key !== 'cash_out' && key !== 'net_cash_flow')
        .map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{amount(report[key])}</dd></div>)}</dl>
      <p>Arus kas bersih adalah pemasukan dan pencairan utang bruto dikurangi kas keluar. Penyesuaian saldo dicatat terpisah.</p>
      {report.unknown !== '0' && <p>Klasifikasi biaya dan pokok masih parsial.</p>}
    </>)}
    {(productFixture || mode === 'week') && report && (periods && previousActual ? <details>
      <summary>{mode === 'week' ? 'Bandingkan hari yang sama pekan lalu' : `Bandingkan dengan ${periods.days} hari sebelumnya`}</summary>
      <table>
        <caption>Periode sebelumnya mulai {periods.previous.start} dan periode ini mulai {periods.current.start}</caption>
        <thead><tr><th scope="col">Arus</th><th scope="col">Sebelumnya</th><th scope="col">Periode ini</th></tr></thead>
        <tbody>{([
          ['Pemasukan', 'income'], ['Pencairan utang bruto', 'financing'], ['Pengeluaran dan biaya', 'expense'],
          ['Pokok terbayar', 'principal'], ['Arus belum terklasifikasi', 'unknown'],
          ['Perpindahan neto ke tabungan', 'savings'], ['Penyesuaian saldo', 'adjustment'],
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
        Keinginan {amount(row.shares[1])} · Tabungan {amount(row.shares[2])}</li>)}</ul>
    </details>}
    {plan && section !== 'budget' && <p>Alokasi tersimpan · Kebutuhan dan cicilan {amount(plan.shares[0])} · Keinginan {amount(plan.shares[1])} ·
      Tabungan {amount(plan.shares[2])}.
      {savedBasis && currentActual && budgetNeedsReview(plan, savedBasis) && ' Dasar pendapatan berubah. Tinjau rencana secara manual.'}</p>}
    {!current && <p>Atur hari gajian sebelum menyusun anggaran.</p>}
    {currentActual && !basis.total && <p>Catat pemasukan berkategori Gaji atau isi perkiraan gaji untuk menyusun anggaran.</p>}
    {section === 'budget' ? <>
      {plan && planAllocation && <>
        <p className="product-budget-preset">Preset tersimpan <strong>{plan.preset === 'manual' ? 'Manual' : plan.preset}</strong> <span>{plan.includeExtra ? 'Termasuk pemasukan tambahan' : 'Gaji saja'}</span></p>
        {savedBasis && currentActual && budgetNeedsReview(plan, savedBasis) && <p>Dasar pendapatan berubah. Tinjau rencana secara manual.</p>}
        <Distribution label="Pembagian anggaran" totalLabel="Total alokasi" rows={planAllocation.amounts.map((value, index) => [budgetLabels[index], value])} />
        <BudgetObligations allocation={planAllocation} />
        {currentActual && <div role="region" aria-labelledby="budget-actual">
          <h3 id="budget-actual">Realisasi anggaran</h3>
          <BudgetProgress rows={budgetProgress(planAllocation, currentActual)} />
          {currentActual.unmapped !== '0' && <p>Belum dipetakan ke anggaran {amount(currentActual.unmapped)}.</p>}
          {currentActual.unknown !== '0' && <p>Debit belum terklasifikasi {amount(currentActual.unknown)}.</p>}
        </div>}
      </>}
      {budgetForm && editingBudget && <Dialog drawer dragToClose className="product-sheet" title="Sunting anggaran" closeText="Tutup"
        busy={busy} onClose={() => setEditingBudget(false)}>{budgetForm}</Dialog>}
    </> : budgetForm}
    </>}
  </section>;
}

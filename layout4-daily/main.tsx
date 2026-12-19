import { timeline } from '../layout4-connected/timing';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Layout4, verifyArchive } from '../engineering/layout4/client';
import type { AdoptedHistory, CheckpointDevice, WorkbookTransport } from '../engineering/layout4/client';
import { bootstrap } from '../engineering/layout4/journal';
import type { Archive } from '../engineering/layout4/mock';
import type { Draft, Intent, RecordEntry, Review, Setup, Stamp, State } from '../engineering/layout4/finance';
import { projection } from '../engineering/layout4/finance';
import { DenseSheetsGrid } from '../engineering/layout4/sheets-grid';
import { LIMIT, check, decode, encodeEqual } from '../engineering/layout4/wire';
import type { Proof } from '../engineering/layout4/wire';
import { SimulatedAcknowledgmentLoss } from '../engineering/layout4/mock';
import { binding, time } from './fixture';
import { statusAt } from '../engineering/m3_1-native/account-registry';
import { addCalendarDays, resolveBusinessDate } from '../engineering/m3_1-native/business-date';
import { cycleAt } from '../engineering/m3_1-native/payday-plan';
import { projectOpenings } from '../engineering/m3_1-native/baseline';
import { calculateDebit, parseIdr } from '../engineering/m3_1-native/money';
import { accountPostings, classifyFlows } from '../engineering/m3_1-native/ledger-events';
import { transactionEventId } from '../engineering/m3_1-native/operation-audit';
import { Button, Dialog, Input, Select } from '../src/m2/ui';
import { CurrencyInput } from '../src/native-preview/CurrencyInput';
import { RupiahField, RupiahInput } from './rupiah-field';
import { MvpGuide } from './MvpGuide';
import { CustomerHelp, CustomerTour, CustomerWelcome, FirstTransactionHelp } from './customer-help';
import { budgetGroups, canArchive, categoryColors, categoryIcons, defaultCategory, normalizeCategoryName } from '../src/native-preview/categories';
import type { CategoryStyle } from '../src/native-preview/categories';
import '../layout4-review/style.css';
import './spacing.css';
import solarSprite from '../public/assets/solar.svg?raw';
import './style.css';
import './editorial.css';
import './visual-grid.css';
import './customer-help.css';
import { HistoryFlow, PaymentBreakdown, PilotCash, PilotReports, ProductInsights, remainingPrincipal, useInstallmentBreakdown } from './pilot-finance';
import type { DebtPaymentPayload, SummaryPeriod } from './pilot-finance';
import { budgetCategoryChoices } from './planning-report';
import { BudgetChoices, budgetLabel, EntryCategories } from './category-choices';
import type { BudgetGroup } from './category-choices';
import { activeEntries, expenseCorrectionEntry, historyAccountName, historyCsv, historyEntryLabel, installmentId, kinds } from './history-export';
import type { Entry } from './history-export';

declare const __GT2_DAILY_HOSTED__: boolean;
declare const __GT2_DAILY_REST__: boolean;
declare const __GT2_DAILY_CONNECTED__: boolean;
declare const __GT2_CONNECTED_PILOT__: boolean;
declare const __GT2_PRODUCT_COMPLETION__: boolean;
declare const __GT2_HOSTED_QC__: boolean;
declare const __GT2_CONNECTED_MVP__: boolean;
declare const __GT2_HOSTED_CONNECTED__: boolean;
const hostedQc = __GT2_DAILY_HOSTED__ && __GT2_HOSTED_QC__;
const productFixture = hostedQc || __GT2_DAILY_CONNECTED__ && __GT2_PRODUCT_COMPLETION__;
const mvpShell = hostedQc || __GT2_DAILY_CONNECTED__ && __GT2_CONNECTED_MVP__;
const DailyAmount = mvpShell ? RupiahInput : CurrencyInput;
const refinableDebt = hostedQc || __GT2_HOSTED_CONNECTED__ || productFixture && mvpShell;
const pilot = hostedQc || __GT2_DAILY_CONNECTED__ && __GT2_CONNECTED_PILOT__;

const clock = () => new Date(time);
const historyFilters = [['', 'Semua'], ['income', kinds.income], ['expense', kinds.expense],
  ['transfer', kinds.transfer], ['installment', 'Cicilan']] as const;
const shortKinds = { income: 'Masuk', expense: 'Keluar', transfer: 'Pindah' } as const;
const format = new Intl.NumberFormat('id-ID');
const money = (value: string) => 'Rp' + format.format(BigInt(value));
type Theme = 'system' | 'light' | 'dark';
const themePreference = 'gt2-hosted-theme';

function AnimatedMoney({ value }: { value: string }) {
  const [display, setDisplay] = useState(value);
  const shown = useRef(BigInt(value));
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const target = BigInt(value);
    const from = shown.current;
    if (motion.matches || from === target) {
      shown.current = target;
      setDisplay(value);
      return;
    }
    const started = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const progress = motion.matches ? 1000 : Math.min(1000, Math.round((now - started) * 1000 / 360));
      shown.current = from + (target - from) * BigInt(progress) / 1000n;
      setDisplay(String(shown.current));
      if (progress < 1000) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return display === value ? money(value) :
    <><span className="product-sr-only">{money(value)}</span><span aria-hidden="true">{money(display)}</span></>;
}

type Client = Layout4<WorkbookTransport, CheckpointDevice>;
type Edit = Readonly<{ entry: Entry; review: Review }>;
const productViews = {
  summary: 'Ringkasan', history: 'Riwayat', entry: 'Catat', plan: 'Rencana', debt: 'Utang', manage: 'Kelola', reports: 'Laporan', settings: 'Pengaturan',
} as const;
type ProductView = keyof typeof productViews;
const mobileCradleEdge = 'M0 .5H17C24 .5 29 1 28 8A36.5 36.5 0 1 0 100 8C99 1 104 .5 111 .5H128';

type ProductIcon = ProductView | 'income' | 'expense' | 'transfer' | 'wallet' | 'savings' | 'download' | 'logout';
const solarIcons: Record<ProductIcon, readonly [string, string?]> = {
  summary: ['home-2-broken', 'home-2-bold-duotone'],
  entry: ['add-circle-bold-duotone'],
  history: ['clock-circle-bold-duotone'],
  plan: ['calendar-broken', 'calendar-bold-duotone'],
  debt: ['bill-list-broken', 'bill-list-bold-duotone'],
  manage: ['wallet-broken', 'wallet-bold-duotone'],
  reports: ['book-broken', 'book-bold-duotone'],
  logout: ['menu-dots-broken'],
  settings: ['settings-broken', 'settings-bold-duotone'],
  income: ['arrow-down-bold-duotone'],
  expense: ['arrow-up-bold-duotone'],
  transfer: ['transfer-horizontal-bold-duotone'],
  wallet: ['wallet-bold-duotone'],
  savings: ['shield-check-bold-duotone'],
  download: ['arrow-down-bold-duotone'],
};

function ProductGlyph({ name, active = false }: { name: ProductIcon; active?: boolean }) {
  const [normal, selected] = solarIcons[name];
  return <svg className="product-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24">
    <use href={'#' + (active && selected ? selected : normal)} />
  </svg>;
}

function NavigationGlyph({ name, active }: { name: ProductView; active: boolean }) {
  if (name !== 'entry' && (name !== 'history' || active)) return <ProductGlyph name={name} active={active} />;
  return <svg className="product-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={name === 'entry' ? 2.4 : 1.7}>
    {name === 'entry' ? <path d="M12 5v14M5 12h14" /> : <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v4.7l3 2.5" /></>}
  </svg>;
}

function ProductMark() {
  return <span className={__GT2_HOSTED_CONNECTED__ ? 'product-mark gt-brand-symbol' : 'product-mark'} aria-hidden="true">
    {!__GT2_HOSTED_CONNECTED__ && 'GT'}
  </span>;
}

function snapshot(client: Client) {
  const { state } = client.device.read();
  if (!state || state.pending) throw new Error('Belum ada checkpoint terverifikasi.');
  return { state: decode<State>(state.checkpoint), version: state.proof.head.version, digest: state.proof.digest };
}

async function history(client: Client) {
  const { records } = decode<Archive>(await client.exportArchive());
  return activeEntries(records.map(row => decode<RecordEntry>(row)));
}

type PilotHistory = {
  pages?: ReturnType<Client['historySegments']>;
  records: RecordEntry[];
  proofDigest: string;
  hasOlder: boolean;
};

async function nextHistory(client: Client, previous?: PilotHistory): Promise<PilotHistory> {
  const pages = previous?.pages ?? client.historySegments();
  const page = await pages.next();
  return page.done ? { pages, records: previous?.records ?? [], proofDigest: previous?.proofDigest ?? client.witness().digest,
    hasOlder: false } : { pages, records: [...page.value.records, ...(previous?.records ?? [])],
    proofDigest: page.value.proofDigest, hasOlder: page.value.hasOlder };
}

function saveFile(name: string, raw: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([raw], { type }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function newDurableClient(enabled: boolean) {
  const [{ sessionWorkbook }, { openIndexedDevice }] = await Promise.all([
    import('./session'), import('../engineering/layout4/indexed-device'),
  ]);
  return new Layout4(sessionWorkbook, await openIndexedDevice(binding, enabled), clock);
}

function TransactionFields({ state, edit, submit, close, submitPayment, openDebts, initialKind = 'expense', historical = false, saving = false, submitBlocked = false, saveLabel, mapping }: {
  state: State; edit?: Edit; submit: (draft: Draft, reason: string) => void; close?: () => void; historical?: boolean;
  submitPayment?: (payment: DebtPaymentPayload) => void; openDebts?: () => void; initialKind?: Draft['kind']; saving?: boolean; submitBlocked?: boolean; saveLabel?: string;
  mapping?: ReadonlyMap<string, BudgetGroup>;
}) {
  const previous = historical ? addCalendarDays(state.baseline.date, -1) : undefined;
  const lastDate = previous?.ok ? previous.value : state.today;
  const [kind, setKind] = useState<Draft['kind']>(edit?.entry.draft.kind ?? initialKind);
  const [date, setDate] = useState(edit?.entry.draft.date ?? lastDate);
  const [account, setAccount] = useState(edit?.entry.draft.account ?? (mvpShell && !historical
    ? state.accounts.find(row => row.type === 'operational' && statusAt(row, date) === 'active')?.id ?? '' : ''));
  const [destination, setDestination] = useState(edit?.entry.draft.destination ?? '');
  const [category, setCategory] = useState(edit?.entry.draft.categoryId ?? defaultCategory(kind));
  const [budgetOverride, setBudgetOverride] = useState<BudgetGroup>();
  const [showBudget, setShowBudget] = useState(false);
  const [amount, setAmount] = useState(edit?.entry.draft.amount ?? '');
  const [received, setReceived] = useState(edit?.entry.draft.received ?? '');
  const [adjustReceipt, setAdjustReceipt] = useState(!!edit?.entry.draft.received && edit.entry.draft.received !== edit.entry.draft.amount);
  const [observedDebit, setObservedDebit] = useState(edit?.entry.draft.observedDebit ?? '');
  const [reviewed, setReviewed] = useState(false);
  const zeroReceipt = productFixture && kind === 'transfer' && received === '0';
  const [fee, setFee] = useState(edit?.entry.draft.fee ?? '0');
  const [note, setNote] = useState(edit?.entry.draft.note ?? '');
  const [reason, setReason] = useState('');
  const [debtId, setDebtId] = useState('');
  // Catat's explicit debt action stays attached to the loan even if its ordinary category was archived.
  const installment = !!submitPayment && !edit && !historical && kind === 'expense' && category === installmentId;
  const categories = state.categories.filter(row => row.kind === kind &&
    (!row.archived || row.id === edit?.entry.draft.categoryId || installment && row.id === installmentId));
  const categoryId = mvpShell && !installment && !categories.some(row => row.id === category) ? categories[0]?.id ?? '' : category;
  const selectedCategory = categories.find(row => row.id === categoryId);
  const sameCategory = edit?.entry.draft.categoryId === categoryId;
  const defaultBudget = sameCategory
    ? edit?.entry.draft.budgetGroup ?? (edit?.entry.category?.budgetGroup || undefined)
    : selectedCategory?.budgetGroup || mapping?.get(categoryId);
  const expenseBudget = budgetOverride ?? defaultBudget;
  const contextual = categoryId === 'expense-shopping' && !defaultBudget;
  const debts = state.pilot?.debts.filter(debt => remainingPrincipal(debt) > 0n) ?? [];
  const debt = debts.find(item => item.id === debtId);
  const breakdown = useInstallmentBreakdown(amount, debt && remainingPrincipal(debt));
  const nominal = parseIdr(amount, 'positive');
  const receipt = parseIdr(received, 'nonnegative');
  const debit = parseIdr(observedDebit, 'positive');
  const charges = parseIdr(fee || '0', 'nonnegative');
  const expenseDebit = kind === 'expense' && !installment && nominal.ok && charges.ok && charges.value !== '0'
    ? calculateDebit(nominal.value, charges.value) : undefined;
  const amountError = mvpShell && amount && !nominal.ok ? 'Masukkan nominal rupiah bulat yang lebih besar dari Rp0.' : undefined;
  const receiptError = mvpShell && kind === 'transfer' && received
    ? !receipt.ok ? 'Masukkan nominal diterima dalam rupiah bulat.' :
      nominal.ok && BigInt(receipt.value) > BigInt(nominal.value) ? 'Nominal diterima tidak boleh melebihi nominal kirim.' : undefined
    : undefined;
  const feeError = mvpShell && kind !== 'income' && !zeroReceipt && !installment
    ? !charges.ok ? 'Masukkan biaya dalam rupiah bulat.' :
      nominal.ok && !calculateDebit(nominal.value, charges.value).ok ? 'Jumlah nominal dan biaya melampaui batas rupiah.' : undefined
    : undefined;
  const debitError = mvpShell && zeroReceipt && observedDebit && !debit.ok ? 'Masukkan debit positif dalam rupiah bulat.' : undefined;
  const eligible = eligibleOn(date);
  const canSave = !amountError && !receiptError && !feeError &&
    (!zeroReceipt || reviewed && (mvpShell ? debit.ok : /^[1-9][0-9]*$/.test(observedDebit))) &&
    (!installment || !!debt && date >= debt.openedOn && date <= lastDate && breakdown.valid &&
      eligible.some(row => row.id === account));
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || saving || submitBlocked) return;
    if (installment) {
      submitPayment({ debtId, date, account, observedDebit: amount, ...(breakdown.allocation && { split: breakdown.allocation }) });
      return;
    }
    const common = { kind, date, account, amount, categoryId, note: note.trim() };
    submit(kind === 'income' ? common : kind === 'expense' ? { ...common, fee: fee || '0',
      ...(mvpShell && !historical && expenseBudget !== undefined && { budgetGroup: expenseBudget }) }
      : { ...common, fee: zeroReceipt ? '0' : fee || '0', destination, ...(pilot && received ? { received } : {}),
        ...(zeroReceipt ? { observedDebit } : {}) }, reason.trim());
  }
  function eligibleOn(day: string) {
    return state.accounts.filter(row => historical ? row.openedOn <= state.baseline.date
      : ['active', 'hidden'].includes(statusAt(row, day)));
  }
  function changeDate(day: string) {
    setDate(day);
    setReviewed(false);
    if (!mvpShell) return;
    const eligible = eligibleOn(day);
    if (!eligible.some(row => row.id === account)) setAccount('');
    if (!eligible.some(row => row.id === destination)) setDestination('');
  }
  const options = (except?: string) => eligible.filter(row => row.id !== except)
    .map(row => <option key={row.id} value={row.id}>{row.label}</option>);
  function changeKind(next: Draft['kind']) {
    setKind(next);
    setReviewed(false);
    chooseCategory(defaultCategory(next));
  }
  function chooseCategory(id: string) {
    setCategory(id);
    setBudgetOverride(undefined);
    setShowBudget(false);
    setDebtId('');
    breakdown.setMode('principal');
  }

  const showTransfer = mvpShell && kind === 'transfer';
  const amountInput = <DailyAmount label={installment ? 'Total terdebit (Rp)' : showTransfer ? 'Nominal kirim (Rp)' : 'Nominal (Rp)'} name="amount" required
    placeholder={mvpShell ? 'Contoh 150.000' : undefined} value={amount}
    error={amountError} onValueChange={value => { setAmount(value); setReviewed(false); }} />;
  const categoryButtons = mvpShell && !historical && kind !== 'transfer';
  return <form onSubmit={save} aria-busy={saving || undefined} className={mvpShell ? 'product-entry' : undefined} data-kind={kind}>
    {mvpShell && !historical && <div className="product-entry-amount" onClick={event => {
      event.currentTarget.querySelector('input')?.focus();
    }}>{amountInput}</div>}
    <div className="fields">
      {mvpShell && !edit && !historical ? <fieldset className="product-entry-kinds">
        <legend>Jenis transaksi</legend>
        <div className="product-segments">{Object.entries(shortKinds).map(([key, label]) =>
          <label key={key} data-kind={key}><input type="radio" name="transaction-kind" checked={kind === key}
            onChange={() => changeKind(key as Draft['kind'])} /><span>{label}</span></label>)}</div>
      </fieldset> : <Select label="Jenis transaksi" value={kind} disabled={!!edit}
        onChange={event => changeKind(event.target.value as Draft['kind'])}>
        {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </Select>}
      {categoryButtons && <EntryCategories key={kind} kind={kind}
        categories={categories} value={categoryId} onChange={chooseCategory} />}
      {categoryButtons && kind === 'expense' && !installment && <div className="product-entry-budget">
        {showBudget || contextual
          ? <BudgetChoices label="Anggaran transaksi ini" value={expenseBudget ?? ''} onChange={setBudgetOverride} />
          : <>
            <span>{expenseBudget !== undefined ? 'Anggaran · ' + budgetLabel(expenseBudget) : 'Anggaran mengikuti kategori'}</span>
            <Button variant="quiet" onClick={() => setShowBudget(true)}>Ubah anggaran</Button>
          </>}
      </div>}
      <Input label="Tanggal transaksi" required type="date" min={historical ? undefined : state.baseline.date} max={lastDate} value={date} onChange={event => changeDate(event.target.value)} />
      <Select label="Rekening asal" required value={account} onChange={event => {
        setAccount(event.target.value);
        setReviewed(false);
        if (event.target.value === destination) setDestination('');
      }}>
        <option value="">Pilih rekening</option>{options()}
      </Select>
      {kind === 'transfer' && <Select label="Rekening tujuan" required value={destination} onChange={event => { setDestination(event.target.value); setReviewed(false); }}>
        <option value="">Pilih rekening</option>{options(account)}
      </Select>}
      {(!mvpShell || historical) && amountInput}
      {showTransfer && !zeroReceipt && <DailyAmount label="Biaya admin (Rp)" value={fee} error={feeError} onValueChange={setFee} />}
      {pilot && kind === 'transfer' && (showTransfer ? <div className="product-receipt">
        {adjustReceipt ? <>
          <DailyAmount label="Nominal diterima (Rp)" value={received}
            error={receiptError} onValueChange={value => { setReceived(value); setReviewed(false); }} />
          <Button variant="quiet" onClick={() => { setAdjustReceipt(false); setReceived(''); setReviewed(false); }}>
            Samakan dengan nominal kirim
          </Button>
        </> : <div className="product-receipt-row"><div><span>Nominal diterima</span>
          <strong>{nominal.ok ? money(nominal.value) : 'Rp0'}</strong></div>
          <Button variant="quiet" onClick={() => { setAdjustReceipt(true); setReceived(nominal.ok ? nominal.value : ''); }}>
            Ubah nominal diterima
          </Button></div>}
      </div> : <DailyAmount label="Nominal diterima (Rp)" value={received}
        error={receiptError} onValueChange={value => { setReceived(value); setReviewed(false); }} />)}
      {!showTransfer && kind !== 'income' && !zeroReceipt && !installment && (mvpShell ? <details className="product-entry-details" open={!!edit && fee !== '0'}>
        <summary>Biaya tambahan{charges.ok && BigInt(charges.value) > 0n ? ' · ' + money(charges.value) : ''}</summary>
        <DailyAmount label="Biaya (Rp)" value={fee} error={feeError} onValueChange={setFee} />
      </details> : <DailyAmount label="Biaya (Rp)" value={fee} error={feeError} onValueChange={setFee} />)}
      {!categoryButtons && (!mvpShell || kind !== 'transfer') && <Select label="Kategori transaksi" value={categoryId} disabled={kind === 'transfer'}
        onChange={event => chooseCategory(event.target.value)}>
        {installment && !categories.some(row => row.id === installmentId) && <option value={installmentId}>Cicilan</option>}
        {categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </Select>}
      {mvpShell && !historical && showTransfer && <p className="product-entry-budget">
        Untuk alokasi Tabungan, pilih rekening tabungan sebagai tujuan.
      </p>}
      {!installment && <Input label={mvpShell ? 'Catatan (opsional)' : 'Catatan contoh'} value={note} maxLength={120} onChange={event => setNote(event.target.value)} />}
      {edit && <Input label="Alasan koreksi" value={reason} required maxLength={120} onChange={event => setReason(event.target.value)} />}
      {historical && <Input label="Rujukan transaksi lama" value={reason} required maxLength={120} onChange={event => setReason(event.target.value)} />}
    </div>
    {!!submitPayment && !edit && !installment && kind === 'expense' && <Button variant="quiet" onClick={() => {
      changeKind('expense');
      setCategory(installmentId);
    }}>Bayar cicilan</Button>}
    {installment && <div className="product-installment">
      {debts.length > 0 && <Select label="Utang aktif" value={debtId} required
        error={debt && date < debt.openedOn ? 'Tanggal pembayaran mendahului pendaftaran utang.' : undefined}
        onChange={event => setDebtId(event.target.value)}>
        <option value="">Pilih utang</option>
        {debts.map(item => <option key={item.id} value={item.id}>{item.label} · {money(String(remainingPrincipal(item)))}</option>)}
      </Select>}
      {!debts.length && <p>Belum ada utang aktif. <Button variant="quiet" onClick={openDebts}>Buka daftar utang</Button></p>}
      {debt && <PaymentBreakdown breakdown={breakdown} />}
    </div>}
    {!showTransfer && kind === 'transfer' && <p>{pilot
      ? 'Kosongkan nominal diterima bila sama dengan nominal kirim. Selisih dan biaya tambahan dihitung sekali.' +
        (productFixture ? '' : ' Pembayaran dengan penerimaan Rp0 perlu ditinjau di luar alur pilot.')
      : 'Rekening tujuan menerima nominal yang sama. Biaya dibebankan ke rekening asal.'}</p>}
    {zeroReceipt && <div className="fields">
      <p>Periksa mutasi rekening asal. Bila ada debit, catat nominal yang benar-benar terpotong sebagai arus belum terklasifikasi.
        Bila tidak ada debit, jangan simpan transaksi.</p>
      <DailyAmount label="Debit aktual teramati (Rp)" required value={observedDebit} error={debitError}
        onValueChange={value => { setObservedDebit(value); setReviewed(false); }} />
      <label className="storage"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
        Saya sudah memeriksa debit aktual dan penerimaan Rp0</label>
      {mvpShell && fee !== '' && fee !== '0' && <p>Debit teramati dicatat sekali. Biaya yang dimasukkan sebelumnya tidak ikut dicatat.</p>}
    </div>}
    {pilot && !zeroReceipt && !amountError && !receiptError && !feeError && kind === 'transfer' &&
      /^\d+$/.test(amount) && /^\d*$/.test(received) && /^\d*$/.test(fee) &&
      (showTransfer ? <dl className="product-transfer-summary" aria-label="Ringkasan transaksi">
        <div><dt>Total saldo berkurang</dt><dd>{money(String(BigInt(amount) + BigInt(fee || '0')))}</dd></div>
        <div><dt>Dana diterima</dt><dd>{money(received || amount)}</dd></div>
        <div><dt>Biaya admin</dt><dd>{money(String(BigInt(amount) - BigInt(received || amount) + BigInt(fee || '0')))}</dd></div>
      </dl> : <p>Debit {money(String(BigInt(amount) + BigInt(fee || '0')))} · Kredit {money(received || amount)} · Biaya {
        money(String(BigInt(amount) - BigInt(received || amount) + BigInt(fee || '0')))}</p>)}
    {mvpShell && expenseDebit?.ok && <dl className="product-entry-total">
      <div><dt>Total debit <small>Termasuk biaya {money(fee)}</small></dt><dd>{money(expenseDebit.value)}</dd></div>
    </dl>}
    <Button type="submit" variant="primary" disabled={saving || submitBlocked || !canSave}>{saving ? saveLabel ?? 'Memverifikasi simpan…' : historical ? 'Simpan histori saja' : edit ? 'Simpan koreksi' : installment ? 'Simpan pembayaran' : 'Simpan transaksi'}</Button>
    {edit && <Button onClick={close}>Kembali ke transaksi baru</Button>}
  </form>;
}

function registrySubmit(event: FormEvent<HTMLFormElement>, action: (data: FormData) => void) {
  event.preventDefault();
  action(new FormData(event.currentTarget));
}

function Accounts({ state, write }: { state: State; write: (intent: (stamp: Stamp) => Intent) => void }) {
  const createAccount = <form onSubmit={event => registrySubmit(event, data => write(stamp => ({ ...stamp, kind: 'account', payload: {
      kind: 'open', accountId: 'rek-' + stamp.id, expectedVersion: stamp.expectedVersion, label: String(data.get('label')).trim(),
      type: data.get('type') === 'savings' ? 'savings' : 'operational',
    } })))}>
      <div className="fields"><Input name="label" label="Nama rekening baru" required maxLength={60} />
        <Select name="type" label="Jenis rekening"><option value="operational">Operasional</option><option value="savings">Tabungan</option></Select></div>
      <Button type="submit">Buka rekening</Button>
    </form>;
  return <section aria-labelledby="accounts">
    <h2 id="accounts">Rekening</h2>
    {mvpShell ? <details className="product-add"><summary>Buka rekening baru</summary>{createAccount}</details> : createAccount}
    {state.accounts.map(row => {
      const status = statusAt(row, state.today);
      return <details key={row.id}><summary>{row.label} · {status === 'archived' ? 'Diarsipkan' : status === 'hidden' ? 'Disembunyikan' : 'Aktif'}</summary>
      <form onSubmit={event => registrySubmit(event, data => write(stamp => ({ ...stamp, kind: 'account', payload: {
        kind: 'rename', id: row.id, accountId: row.id, expectedVersion: stamp.expectedVersion, label: String(data.get('label')).trim(),
      } })))}>
        <Input key={row.label} name="label" label="Nama rekening" defaultValue={row.label} required maxLength={60} />
        <Button type="submit">Ubah nama</Button>
        {status !== 'archived' && <Button onClick={() => write(stamp => ({ ...stamp, kind: 'account', payload: {
          kind: 'visibility', id: row.id, accountId: row.id, expectedVersion: stamp.expectedVersion, hidden: statusAt(row, state.today) !== 'hidden',
        } }))}>{status === 'hidden' ? 'Tampilkan' : 'Sembunyikan'}</Button>}
      </form>
      {productFixture && <Button onClick={() => write(stamp => ({ ...stamp, kind: 'account', payload: {
        kind: status === 'archived' ? 'restore' : 'archive', id: row.id, accountId: row.id, expectedVersion: stamp.expectedVersion,
      } }))}>{status === 'archived' ? 'Pulihkan rekening' : 'Arsipkan rekening'}</Button>}
    </details>;
    })}
  </section>;
}

function budgetGroup(data: FormData) {
  const group = data.get('budgetGroup');
  return group === 'needs' || group === 'wants' || group === 'debt' ? group : '';
}

function CategoryBudget({ value = '' }: { value?: BudgetGroup }) {
  const [selected, setSelected] = useState(value);
  if (mvpShell) return <>
    <BudgetChoices label="Pemetaan bawaan" value={selected} onChange={setSelected} />
    <input type="hidden" name="budgetGroup" value={selected} />
  </>;
  return <Select name="budgetGroup" label="Pemetaan anggaran" defaultValue={value}>
    <option value="">Tanpa pemetaan</option><option value="needs">Kebutuhan</option>
    <option value="wants">Keinginan</option><option value="debt">Cicilan</option>
  </Select>;
}

function categoryVisual(data: FormData, source: Pick<CategoryStyle, 'icon' | 'color'>) {
  const icon = String(data.get('icon')) as CategoryStyle['icon'];
  const color = String(data.get('color')) as CategoryStyle['color'];
  return { icon: productFixture && Object.hasOwn(categoryIcons, icon) ? icon : source.icon,
    color: productFixture && Object.hasOwn(categoryColors, color) ? color : source.color };
}

function CategoryVisual({ icon = 'list', color = 'sage' }: Partial<Pick<CategoryStyle, 'icon' | 'color'>>) {
  return <>
    <Select name="icon" label="Ikon kategori" defaultValue={icon}>{Object.entries(categoryIcons)
      .map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}</Select>
    <Select name="color" label="Warna kategori" defaultValue={color}>{Object.entries(categoryColors)
      .map(([id, label]) => <option key={id} value={id}>{label}</option>)}</Select>
  </>;
}

function Categories({ state, records, busy, write }: {
  state: State; records?: readonly RecordEntry[]; busy?: boolean;
  write: (intent: (stamp: Stamp) => Intent, accepted?: (intent: Intent) => void) => void;
}) {
  const [context, setContext] = useState<'expense' | 'income'>('expense');
  const [editor, setEditor] = useState<string>();
  const [showArchived, setShowArchived] = useState(false);
  const [notice, setNotice] = useState<{ at: string; text: string; error?: boolean }>();
  const choices = records && budgetCategoryChoices(records);
  const rows = state.categories.filter(row => row.origin === 'custom' || canArchive(row) || pilot && row.kind === 'expense');
  const visible = rows.filter(row => row.kind === context && (showArchived || !row.archived));
  function categoryMessage(at: string) {
    return notice?.at === at && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>;
  }
  function saveCategory(data: FormData, row?: typeof rows[number]) {
    const at = row?.id ?? 'new';
    const kind = row?.kind ?? (mvpShell ? context : data.get('kind') === 'income' ? 'income' : 'expense');
    const name = row?.origin === 'built-in' ? row.name : String(data.get('label') ?? '').trim();
    if (mvpShell && (!name || state.categories.some(item => item.id !== row?.id &&
      item.kind === kind && normalizeCategoryName(item.name) === normalizeCategoryName(name)))) {
      setNotice({ at, error: true, text: name ? 'Nama kategori sudah dipakai untuk jenis transaksi ini.' : 'Isi nama kategori.' });
      return;
    }
    setNotice(undefined);
    const group = kind === 'expense' && pilot ? budgetGroup(data) : row?.budgetGroup ?? '';
    const style = { name, ...categoryVisual(data, row ?? { icon: 'list', color: 'sage' }), budgetGroup: group };
    write(stamp => {
      const common = { expectedVersion: stamp.expectedVersion, style };
      return { ...stamp, kind: 'category', payload: row
        ? { ...common, action: 'edit', id: row.id, categoryId: row.id }
        : { ...common, action: 'create', categoryId: 'kat-' + stamp.id, kind: kind === 'income' ? 'income' : 'expense' } };
    }, mvpShell ? () => {
      setEditor(undefined);
      setNotice({ at, text: row && kind === 'expense'
        ? 'Pemetaan bawaan ' + name + ' tersimpan sebagai ' + budgetLabel(group) + '.'
        : 'Kategori ' + name + ' tersimpan.' });
    } : undefined);
  }
  function toggleEditor(id: string) {
    setNotice(undefined);
    setEditor(editor === id ? undefined : id);
  }
  const createCategory = <form onSubmit={event => registrySubmit(event, data => saveCategory(data))}>
      <div className="fields"><Input name="label" label="Nama kategori baru" required maxLength={60} />
        {!mvpShell && <Select name="kind" label="Jenis kategori"><option value="expense">Pengeluaran</option><option value="income">Pemasukan</option></Select>}
        {pilot && (!mvpShell || context === 'expense') && <CategoryBudget />}{productFixture && <CategoryVisual />}</div>
      <Button type="submit" variant={mvpShell ? 'primary' : undefined}>{mvpShell ? 'Simpan kategori baru' : 'Buat kategori'}</Button>
    </form>;
  const editCategory = (row: typeof rows[number]) => <>
      {(row.origin === 'custom' || pilot && row.kind === 'expense') && <form onSubmit={event => registrySubmit(event, data => saveCategory(data, row))}>
        {(!mvpShell || row.origin === 'custom') && <Input key={row.name} name="label" label="Nama kategori" defaultValue={row.name}
          readOnly={row.origin === 'built-in'} required maxLength={60} />}
        {pilot && row.kind === 'expense' && <CategoryBudget key={row.id + (row.budgetGroup || choices?.get(row.id) || '')} value={row.budgetGroup || choices?.get(row.id)} />}
        {productFixture && row.origin === 'custom' && <CategoryVisual icon={row.icon} color={row.color} />}
        <Button type="submit" variant={mvpShell ? 'primary' : undefined}>{pilot ? 'Simpan kategori' : 'Ubah nama kategori'}</Button>
      </form>}
      {canArchive(row) && <Button onClick={() => write(stamp => ({ ...stamp, kind: 'category', payload: {
        action: row.archived ? 'restore' : 'archive', id: row.id, categoryId: row.id, expectedVersion: stamp.expectedVersion,
      } }))}>{row.archived ? 'Pulihkan kategori' : 'Arsipkan kategori'}</Button>}
    </>;
  return <section aria-labelledby="categories" aria-busy={busy || undefined}>
    <h2 id="categories">Kategori</h2>
    {mvpShell ? <>
      <fieldset className="product-category-choice">
        <legend>Jenis kategori</legend>
        <div className="product-choice-grid">{(['expense', 'income'] as const).map(kind => <label key={kind} className="product-choice">
          <input type="radio" name="category-context" checked={context === kind}
            onChange={() => { setContext(kind); setEditor(undefined); setShowArchived(false); setNotice(undefined); }} />
          <span>{kinds[kind]}</span>
        </label>)}</div>
      </fieldset>
      {context === 'expense' && <p>Atur pemetaan bawaan untuk transaksi baru. Tabungan dicatat melalui transfer ke rekening tabungan.</p>}
      <div className="product-category-actions">
        <Button variant="quiet" aria-expanded={editor === 'new'} onClick={() => toggleEditor('new')}>
          Buat kategori baru
        </Button>
        {rows.some(row => row.kind === context && row.archived) && <Button variant="quiet" aria-pressed={showArchived}
          onClick={() => { setShowArchived(!showArchived); setEditor(undefined); }}>
          {showArchived ? 'Sembunyikan arsip' : 'Tampilkan arsip'}
        </Button>}
      </div>
      {editor === 'new' && createCategory}
      {categoryMessage('new')}
      <ul className="product-category-list">{visible.map(row => <li key={row.id}>
        <Button variant="quiet" aria-expanded={editor === row.id} onClick={() => toggleEditor(row.id)}>
          <span>{row.name}</span>
          <small>{row.archived ? 'Diarsipkan' : context === 'expense' ? budgetLabel(row.budgetGroup || choices?.get(row.id) || '') : ''}</small>
        </Button>
        {editor === row.id && editCategory(row)}
        {categoryMessage(row.id)}
      </li>)}</ul>
    </> : <>{createCategory}{rows.map(row => <details key={row.id}>
      <summary>{row.name} · {kinds[row.kind]}{row.archived ? ' · Diarsipkan' : ''}</summary>
      {editCategory(row)}
    </details>)}</>}
  </section>;
}

function Payday({ state, write }: { state: State; write: (intent: (stamp: Stamp) => Intent) => void }) {
  const [estimate, setEstimate] = useState(state.estimate ?? '');
  return <section aria-labelledby="payday">
    <h2 id="payday">Gajian</h2>
    {state.payday.map(rule => <p key={rule.from}>Hari ke-{rule.day} mulai {rule.from}</p>)}
    <form onSubmit={event => registrySubmit(event, data => write(stamp => ({ ...stamp, kind: 'cycle',
      payload: { day: Number(data.get('day')), estimate: estimate || null },
    })))}>
      <div className="fields">
        <Input name="day" label="Hari gajian" type="number" min={1} max={31} required defaultValue={state.payday.at(-1)?.day ?? 25} />
        <DailyAmount label="Perkiraan gaji (Rp)" value={estimate} onValueChange={setEstimate} />
      </div>
      <Button type="submit">Simpan jadwal gajian</Button>
    </form>
  </section>;
}

function OpeningAndHistory({ state, version, records, write }: {
  state: State; version: number; records?: readonly RecordEntry[]; write: (make: (stamp: Stamp) => Intent) => void;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const openings = projectOpenings(state.accounts, state.baseline, state.baseline.date, state.today);
  const revisions = state.baseline.revisions;
  const historical = records?.filter(row => row.intent.kind === 'historical');
  return <section aria-labelledby="opening-history">
    <h2 id="opening-history">Saldo awal dan histori lama</h2>
    <p>Saldo awal adalah posisi rekening pada {state.baseline.date}. Gunakan saldo di tanggal itu sebagai titik mulai pembukuan.</p>
    {openings.status === 'confirmed' && <dl>{openings.positions.map(row => <div key={row.accountId}>
      <dt>{state.accounts.find(account => account.id === row.accountId)?.label}</dt><dd>{money(row.amount)}</dd>
    </div>)}</dl>}
    {state.baseline.firstCommittedHistory ? <p>Saldo awal terkunci sejak histori finansial pertama. Gunakan koreksi atau penyesuaian bertanggal untuk selisih baru.</p>
      : openings.status === 'confirmed' && <details>
        <summary>Revisi saldo awal</summary>
        <form key={version} onSubmit={event => registrySubmit(event, data => write(stamp => ({ ...stamp, kind: 'opening-revise',
          payload: { accountId: String(data.get('account')), amount: String(data.get('balance')).trim(),
            reason: String(data.get('reason')).trim() } })))}>
          <div className="fields">
            <Select name="account" label="Rekening saldo awal" required><option value="">Pilih rekening</option>{openings.positions.map(row =>
              <option key={row.accountId} value={row.accountId}>{state.accounts.find(account => account.id === row.accountId)?.label}</option>)}</Select>
            {mvpShell ? <RupiahField name="balance" label="Saldo awal yang benar (Rp)" signed required /> :
              <Input name="balance" label="Saldo awal yang benar (Rp)" inputMode="text" pattern="-?[0-9]+" required />}
            <Input name="reason" label="Alasan revisi saldo awal" maxLength={120} required />
          </div>
          <Button type="submit">Simpan revisi saldo awal</Button>
        </form>
      </details>}
    {revisions.length > 0 && <details>
      <summary>Jejak revisi saldo awal</summary>
      <ul>{revisions.map(row => <li key={row.operationId}>{row.recordedAt.slice(0, 10)} · {row.accountId} ·
        {' '}{money(row.before)} menjadi {money(row.after)} · {row.reason}</li>)}</ul>
    </details>}
    <details onToggle={event => setHistoryOpen(event.currentTarget.open)}>
      <summary>{mvpShell ? 'Catat transaksi sebelum saldo awal' : 'Catat transaksi prabaseline'}</summary>
      <p>Catat transaksi lama untuk referensi. Gunakan rujukan seperti nomor struk atau keterangan mutasi. Saldo berjalan sudah dimulai dari saldo awal.</p>
      {historyOpen && <TransactionFields key={version} state={state} historical submit={(draft, source) => write(stamp => ({
        ...stamp, kind: 'historical', payload: { draft, source },
      }))} />}
      {!historical ? <p>Verifikasi seluruh histori melalui bagian Laporan untuk melihat catatan lama.</p>
        : historical.length === 0 ? <p>Belum ada catatan prabaseline.</p> : <ul>{historical.map(({ intent, historical }) =>
          intent.kind === 'historical' && historical && <li key={intent.id}>{historical.event.date} · {kinds[historical.event.kind]} ·
            {' '}{money(intent.payload.draft.amount)} · {historical.details.category.name} · {intent.payload.source}</li>)}</ul>}
    </details>
  </section>;
}

type ConnectedView = { client: Client; entries: Entry[]; pilotHistory?: PilotHistory;
  readOnly?: boolean; welcome?: boolean; halt?: () => Promise<void>; hosted?: { limit: number; notice?: string; spreadsheetUrl: string; email: string; logout: () => void; reconnect?: () => void; busy: boolean; rollover?: () => void; customerHelp?: boolean };
  ownershipFailure: (error: unknown) => string | undefined };

function App({ connected }: { connected?: ConnectedView } = {}) {
  const initial = __GT2_DAILY_CONNECTED__ ? connected : undefined;
  const [client, setClient] = useState<Client | undefined>(initial?.client);
  const [confirmed, setConfirmed] = useState<ReturnType<typeof snapshot> | undefined>(() =>
    initial && !initial.client.device.read().state?.pending ? snapshot(initial.client) : undefined);
  const [accounts, setAccounts] = useState({ ops: '900000', savings: '80000' });
  const [entries, setEntries] = useState<Entry[]>(initial?.entries ?? []);
  const [verifiedHistory, setVerifiedHistory] = useState(initial?.pilotHistory);
  const [edit, setEdit] = useState<Edit>();
  const [entryForm, setEntryForm] = useState(0);
  const [draftAhead, setDraftAhead] = useState(false);
  const [entryKind, setEntryKind] = useState<Draft['kind']>('expense');
  const [view, setView] = useState<ProductView>('summary');
  const [welcome, setWelcome] = useState(!!initial?.welcome);
  const [tourOpen, setTourOpen] = useState(false);
  const [entryHelp, setEntryHelp] = useState(false);
  const [reportShortcut, setReportShortcut] = useState<{ mode: SummaryPeriod; revision: number }>({ mode: 'cycle', revision: 0 });
  const [ledgerKind, setLedgerKind] = useState<(typeof historyFilters)[number][0]>('');
  const [theme, setTheme] = useState<Theme>(() => {
    if (__GT2_DAILY_CONNECTED__ && __GT2_HOSTED_CONNECTED__) {
      try {
        const stored = localStorage.getItem(themePreference);
        if (stored === 'light' || stored === 'dark') return stored;
      } catch { /* Device storage is optional. */ }
    }
    return 'system';
  });
  const [sheetId, setSheetId] = useState<string>();
  const [paydayEditor, setPaydayEditor] = useState(false);
  const viewHeading = useRef<HTMLHeadingElement>(null);
  const [status, setStatus] = useState(initial
    ? initial.client.device.read().state?.pending ? 'Simpan tertunda. Periksa ulang sebelum melanjutkan.'
      : initial.hosted?.notice ?? (initial.hosted ? '' : 'Saldo contoh terverifikasi.')
    : 'Siapkan saldo contoh.');
  const hostedNotice = initial?.hosted?.notice;
  useEffect(() => {
    if (hostedNotice) setStatus(hostedNotice);
  }, [hostedNotice]);

  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [slow, setSlow] = useState(false);
  const saveTrace = useRef<ReturnType<typeof timeline> | undefined>(undefined);
  const saveLabel = initial?.hosted ? verifying ? 'Memverifikasi transaksi…' : 'Menyimpan…' : undefined;
  useLayoutEffect(() => {
    if (saving) saveTrace.current?.feedback();
    else {
      saveTrace.current?.finish(true);
      saveTrace.current = undefined;
    }
  }, [saving]);
  useEffect(() => {
    if (!saving || !initial?.hosted) return;
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [saving, initial?.hosted]);
  const [pending, setPending] = useState(!!initial?.client.device.read().state?.pending);
  const [durable, setDurable] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const localOrigin = !__GT2_DAILY_CONNECTED__ && !__GT2_DAILY_HOSTED__ && !__GT2_DAILY_REST__ && window.location.hostname === '127.0.0.1';
  const lock = useRef(false);
  const simulateTimeout = useRef(false);
  const afterPending = useRef<() => void>(undefined);

  function openView(next: ProductView) {
    setView(next);
    requestAnimationFrame(() => viewHeading.current?.focus());
  }

  function openEntryHelp() {
    setTourOpen(false);
    setWelcome(false);
    setEntryHelp(true);
    openView('entry');
  }

  function focusNominal() {
    requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>('section[aria-labelledby="transaction"] form input[name="amount"]')?.focus();
    });
  }

  function run(action: () => Promise<void>, savingJournal = false) {
    if (lock.current) return;
    lock.current = true;
    setStatusError(false);
    setBusy(true);
    void action().catch(async error => {
      saveTrace.current?.finish(false);
      setStatusError(true);
      const ownershipFailure = __GT2_DAILY_CONNECTED__ ? initial?.ownershipFailure(error) : undefined;
      if (ownershipFailure) {
        setUnavailable(true);
        setStatus(ownershipFailure);
        return;
      }
      let blocked = false;
      let changed = false;
      try {
        const local = client?.device.read().state;
        blocked = !!local?.pending;
        changed = !!(confirmed && local && local.proof.head.version !== confirmed.version);
      } catch {
        setUnavailable(true);
      }
      if (!__GT2_DAILY_HOSTED__ && initial?.halt && !(blocked && error instanceof SimulatedAcknowledgmentLoss)) {
        setUnavailable(true);
        await initial.halt();
        setStatus('Verifikasi pilot gagal. Run dihentikan tanpa kirim ulang.');
        return;
      }
      setPending(value => value || blocked);
      if (!blocked && (changed || initial?.hosted && error instanceof Error && /Head atau guard berbeda/.test(error.message))) {
        setNeedsRefresh(true);
      }
      setStatus(blocked ? 'Simpan tertunda. Periksa ulang sebelum melanjutkan.' : changed
        ? 'Versi berubah pada tab lain. Perbarui sesi sebelum mengubah jurnal.'
        : (mvpShell && savingJournal ? 'Simpan gagal. ' : '') + String(error instanceof Error ? error.message : error));
    }).finally(() => { lock.current = false; setBusy(false); setSaving(false); });
  }

  async function show(next: Client, loadHistory: boolean) {
    await next.open();
    const opened = pilot ? snapshot(next) : undefined;
    if (loadHistory) {
      if (opened) await loadPilotHistory(next, opened.digest);
      else setEntries(await history(next));
      setEdit(undefined);
      if (!draftAhead) setEntryForm(value => value + 1);
      setRefreshEpoch(value => value + 1);
    }
    setConfirmed(opened ?? snapshot(next));
    setNeedsRefresh(false);
    setStatus(initial?.hosted ? 'Saldo terverifikasi.' : 'Saldo contoh terverifikasi.');
  }

  async function loadPilotHistory(next: Client, expectedDigest: string, older?: PilotHistory, complete = false) {
    try {
      let result = await nextHistory(next, older);
      while (complete && result.hasOlder && result.proofDigest === expectedDigest) result = await nextHistory(next, result);
      check(result.proofDigest === expectedDigest && snapshot(next).digest === expectedDigest,
        'Checkpoint berubah selama pembacaan. Perbarui sebelum memuat histori atau laporan.');
      setVerifiedHistory(result);
      setEntries(activeEntries(result.records));
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Checkpoint berubah selama pembacaan.')) {
        setNeedsRefresh(true);
      } else {
        setUnavailable(true);
      }
      throw error;
    }
  }

  function setup(event: FormEvent) {
    event.preventDefault();
    run(async () => {
      const initial: Setup = { id: 'setup-dummy', actorId: 'aktor-sintetis', recordedAt: time, opening: {
        date: '2026-11-01',
        accounts: [{ id: 'ops', label: 'Kas operasional', type: 'operational' }, { id: 'save', label: 'Dana simpanan', type: 'savings' }],
        balances: [{ accountId: 'ops', amount: accounts.ops }, { accountId: 'save', amount: accounts.savings }],
      } };
      if (hostedQc) {
        const next = await Layout4.create({ ...binding, datasetId: 'dummy-pilot-hosted-qc' }, initial, undefined, clock);
        const first = snapshot(next);
        setVerifiedHistory({ records: [], proofDigest: first.digest, hasOlder: false });
        setClient(next);
        setConfirmed(first);
        setStatus('Saldo contoh terverifikasi.');
        setWelcome(true);
        return;
      }
      if (__GT2_DAILY_REST__) {
        check(window.location.protocol === 'http:' && window.location.hostname === '127.0.0.1', 'Kandidat REST dummy membutuhkan loopback.');
        const { createRestDaily } = await import('../layout4-daily-rest/session');
        const next = await createRestDaily(initial, clock);
        setClient(next);
        setConfirmed(snapshot(next));
        setStatus('Saldo contoh terverifikasi.');
        return;
      }
      if (__GT2_DAILY_HOSTED__ || !durable) {
        const next = await Layout4.create(binding, initial, undefined, clock, new DenseSheetsGrid());
        setClient(next);
        setConfirmed(snapshot(next));
        setStatus('Saldo contoh terverifikasi.');
        return;
      }
      const proof = bootstrap(binding, initial).proof;
      const next = await newDurableClient(durable);
      try {
        check(!next.device.read().state, 'Checkpoint tersedia. Pilih lanjutkan sesi.');
        const { provision } = await import('./session');
        await provision(initial);
        await next.pair(proof);
        setClient(next);
        setConfirmed(snapshot(next));
        setStatus('Saldo contoh terverifikasi.');
      } catch (error) {
        next.device.close();
        throw error;
      }
    });
  }

  function resume() {
    run(async () => {
      const next = await newDurableClient(durable);
      try {
        const { state } = next.device.read();
        check(state, 'Checkpoint belum tersedia. Siapkan saldo atau pulihkan dari arsip.');
        if (state.pending) {
          setPending(true);
          setStatus('Simpan tertunda. Periksa ulang sebelum melanjutkan.');
        } else {
          await show(next, true);
        }
        setClient(next);
      } catch (error) {
        next.device.close();
        throw error;
      }
    });
  }

  function restore(event: FormEvent<HTMLFormElement>) {
    registrySubmit(event, data => run(async () => {
      const archiveFile = data.get('archive'), proofFile = data.get('proof');
      check(archiveFile instanceof File && archiveFile.size > 0 && archiveFile.size <= LIMIT.archiveBytes &&
        proofFile instanceof File && proofFile.size > 0 && proofFile.size <= 8192, 'Pilih arsip sintetis dan bukti dari sumber terpisah.');
      const archive = await archiveFile.text();
      const witness = JSON.parse(await proofFile.text()) as Proof;
      verifyArchive(binding, archive, witness);
      const next = await newDurableClient(durable);
      try {
        const { state } = next.device.read();
        check(!state || encodeEqual(state.proof, witness), 'Bukti berbeda dari checkpoint yang sudah ada. Pulihkan profil browser terpisah.');
        const { recoverWorkbook } = await import('./session');
        await recoverWorkbook(archive, witness);
        if (!state) await next.pair(witness);
        if (state?.pending) {
          setPending(true);
          setStatus('Workbook dipulihkan. Periksa ulang simpan tertunda.');
        } else {
          await show(next, true);
        }
        setClient(next);
      } catch (error) {
        next.device.close();
        throw error;
      }
    }));
  }

  function backup(part: 'arsip' | 'bukti') {
    if (!client) return;
    run(async () => {
      const raw = part === 'arsip' ? await client.exportArchive() : JSON.stringify(await client.currentWitness());
      saveFile(initial?.hosted ? 'gt2-jurnal-arsip.json' : 'gt2-sintetis-' + part + '.json', raw);
      setStatus(part === 'arsip' ? 'Arsip terverifikasi diunduh.' : 'Bukti terverifikasi diunduh. Simpan terpisah dari arsip.');
    });
  }

  function write(make: (stamp: Stamp) => Intent | Promise<Intent>, accepted?: (intent: Intent) => void, onDurable?: () => void) {
    if (!client || !confirmed || pending || needsRefresh || unavailable || initial?.readOnly ||
        initial?.hosted && confirmed.version >= initial.hosted.limit) return;
    run(async () => {
      setDraftAhead(false);
      const trace = initial?.hosted ? timeline('save', 'intent') : undefined;
      saveTrace.current = trace;
      setSlow(false);
      setVerifying(false);
      setSaving(true);
      const stamp = initial?.hosted ? client.stamp('entri-' + crypto.randomUUID(), 'pemilik')
        : client.stamp('latihan-' + (hostedQc ? confirmed.version + 1 : crypto.randomUUID()));
      check(stamp.expectedVersion === confirmed.version, 'Perbarui sesi sebelum mengubah jurnal.');
      const intent = await make(stamp);
      afterPending.current = accepted && (() => accepted(intent));
      const fault = !initial?.hosted && (__GT2_DAILY_HOSTED__ || __GT2_DAILY_REST__ || __GT2_DAILY_CONNECTED__) &&
        simulateTimeout.current ? 'after' : undefined;
      simulateTimeout.current = false;
      const receipt = await client.commit(intent, fault, trace && (stage => {
        trace.next(stage);
        // The client emits atomic after the pending checkpoint is durable.
        if (stage === 'atomic') onDurable?.();
        if (stage === 'readback') setVerifying(true);
      }));
      trace?.next('render');
      const next = snapshot(client);
      afterPending.current?.();
      afterPending.current = undefined;
      if (pilot && !appendVerifiedHistory(receipt.record, receipt.proof.digest, next.digest)) {
        setVerifiedHistory(undefined);
        if (hostedQc) {
          setUnavailable(true);
          setStatus('Histori contoh tidak cocok. Muat ulang untuk memulai sesi baru.');
          return;
        }
        // A write invalidates the segment cursor. Keep applying verified receipts to visible rows
        // until history is reloaded, without treating those rows as a complete history for reports.
        setEntries(rows => receipt.proof.digest === next.digest ? activeEntries([receipt.record], rows) : []);
      }
      setConfirmed(next);
      setStatus('Perubahan terverifikasi.');
      if (initial?.hosted && next.version === initial.hosted.limit) initial.hosted.rollover?.();
    }, true);
  }

  function appendVerifiedHistory(record: RecordEntry, digest: string, checkpoint: string) {
    if (!(productFixture || mvpShell) || !verifiedHistory || verifiedHistory.hasOlder ||
        verifiedHistory.proofDigest !== record.previous || digest !== checkpoint) return false;
    const records = [...verifiedHistory.records, record];
    setVerifiedHistory({ ...verifiedHistory, records, proofDigest: checkpoint });
    setEntries(rows => activeEntries([record], rows));
    return true;
  }

  function retry() {
    if (!client || initial?.readOnly) return;
    run(async () => {
      let receipt;
      try {
        if (initial?.hosted) {
          const result = await client.adoptOwnedWorkbook();
          if (result !== 'pending') {
            setPending(false);
            afterPending.current = undefined;
            await show(client, true);
            if (result === 'confirmed') setStatus('Perubahan terverifikasi.');
            if (result === 'conflict') {
              setStatusError(true);
              setStatus('Perubahan lain tersimpan lebih dulu. Entri yang tertunda tidak tercatat. Periksa riwayat sebelum mencatat lagi.');
            }
            return;
          }
        }
        receipt = await client.retry(undefined, !initial?.halt);
      } catch (error) {
        const current = client.device.read().state;
        if (__GT2_DAILY_HOSTED__ || __GT2_DAILY_REST__ ||
            !(__GT2_DAILY_CONNECTED__ ? client.device.refresh : durable) || !current || current.pending) throw error;
        setPending(false);
        afterPending.current = undefined;
        await show(client, true);
        return;
      }
      setPending(false);
      const accepted = afterPending.current;
      afterPending.current = undefined;
      if (__GT2_DAILY_CONNECTED__ || !__GT2_DAILY_HOSTED__ && !__GT2_DAILY_REST__ && durable) {
        // A different tab may have originated the shared pending batch.
        await show(client, true);
        if (mvpShell && accepted && view === 'entry') focusNominal();
        return;
      }
      accepted?.();
      const next = snapshot(client);
      if (hostedQc && !appendVerifiedHistory(receipt.record, receipt.proof.digest, next.digest)) {
        setVerifiedHistory(undefined);
        setUnavailable(true);
        setStatus('Histori contoh tidak cocok. Muat ulang untuk memulai sesi baru.');
        return;
      }
      setConfirmed(next);
      setStatus('Perubahan terverifikasi.');
      if (initial?.hosted && next.version === initial.hosted.limit) initial.hosted.rollover?.();
    });
  }

  async function refreshConnected() {
    if (!client) return;
    await client.device.refresh?.();
    if (client.device.read().state?.pending) {
      setPending(true);
      setStatus('Simpan tertunda. Periksa ulang sebelum melanjutkan.');
      return;
    }
    if (initial?.hosted) await client.adoptOwnedWorkbook();
    await show(client, true);
    if (initial?.hosted && client.witness().head.version === initial.hosted.limit) initial.hosted.rollover?.();
  }

  const liveDate = initial?.hosted && resolveBusinessDate(new Date().toISOString());
  const state = confirmed && liveDate && liveDate.ok && liveDate.value > confirmed.state.today
    ? { ...confirmed.state, today: liveDate.value } : confirmed?.state;
  const reportRecords = verifiedHistory?.hasOlder === false && verifiedHistory.proofDigest === confirmed?.digest
    ? verifiedHistory.records : undefined;
  const report = state && projection(state);
  const totals: [string, string][] = report ? [
    ['Saldo tercatat', report.tracked], ['Pemasukan', report.income], ['Pengeluaran', report.expenses],
    ['Biaya', report.fees], ['Selisih', report.difference],
  ] : [];
  const limitReached = !!(initial?.hosted && confirmed && confirmed.version >= initial.hosted.limit);
  const remainingChanges = initial?.hosted && confirmed ? Math.max(0, initial.hosted.limit - confirmed.version) : undefined;
  const nearLimit = remainingChanges !== undefined && remainingChanges > 0 && remainingChanges <= 20 &&
    !pending && !unavailable && !needsRefresh;
  const control = (children: ReactNode) => <fieldset disabled={busy || pending || unavailable || needsRefresh}>{children}</fieldset>;
  const editable = (children: ReactNode) => control(limitReached ? <fieldset disabled>{children}</fieldset> : children);
  function submitTransaction(draft: Draft, reason: string) {
    const canDraftAhead = mvpShell && initial?.hosted && view === 'entry' && !edit && confirmed &&
      confirmed.version + 1 < initial.hosted.limit;
    let advanced = false;
    write(stamp => edit
      ? { ...stamp, kind: 'correct', payload: { target: edit.review, replacement: draft, reason } }
      : { ...stamp, kind: 'post', payload: draft }, intent => {
      const id = intent.kind === 'correct' ? transactionEventId(intent.id) : intent.id;
      setEntries(rows => [{ id, draft }, ...rows.filter(row => row.id !== edit?.entry.id)]);
      if (!advanced) {
        setEntryForm(value => value + 1);
        if (mvpShell && view === 'entry') focusNominal();
      }
      setEdit(undefined);
      if (intent.kind === 'post') setEntryHelp(false);
    }, canDraftAhead ? () => {
      advanced = true;
      setDraftAhead(true);
      setEntryHelp(false);
      setEntryForm(value => value + 1);
      focusNominal();
    } : undefined);
  }

  function entryActions(entry: Entry, state: State, client: Client) {
    if (initial?.readOnly) return null;
    if (entry.payment) return <Button onClick={() => { setSheetId(undefined); openView('debt'); }}>Lihat utang</Button>;
    const cancel = <form onSubmit={event => registrySubmit(event, data => write(async stamp => ({
      ...stamp, kind: 'cancel',
      payload: { target: await client.review(entry.id), reason: String(data.get('reason')).trim() },
    }), () => {
      setSheetId(undefined);
      setEntries(rows => rows.filter(row => row.id !== entry.id));
      setEdit(current => current?.entry.id === entry.id ? undefined : current);
      if (mvpShell) requestAnimationFrame(() => viewHeading.current?.focus());
    }))}>
      <Input name="reason" label="Alasan pembatalan" required maxLength={120} />
      <Button type="submit" className={mvpShell ? 'product-danger' : undefined}>Batalkan transaksi</Button>
    </form>;
    return <>
      <Button onClick={() => run(async () => {
        const review = await client.review(entry.id);
        const original = mvpShell ? await expenseCorrectionEntry(entry, async () =>
          reportRecords ?? decode<Archive>(await client.exportArchive()).records.map(raw => decode<RecordEntry>(raw))) : entry;
        setEdit({ entry: original, review });
        if (mvpShell) {
          setSheetId(undefined);
          openView('entry');
        } else requestAnimationFrame(() => document.querySelector<HTMLElement>('#transaction')?.focus());
      })}>Tinjau untuk koreksi</Button>
      {productFixture && entry.draft.kind !== 'transfer' && <details>
        <summary>{mvpShell ? 'Ubah kategori transaksi lama' : 'Reklasifikasi historis'}</summary>
        <p>Hanya transaksi ini yang dipetakan ulang. Nominal, rekening, dan aturan untuk transaksi baru tetap.</p>
        {entry.category && <p>Pemetaan tercatat {entry.category.budgetGroup ? budgetGroups[entry.category.budgetGroup] : 'Tanpa pemetaan'}</p>}
        <form onSubmit={event => registrySubmit(event, data => write(async stamp => {
          const group = data.get('group');
          return { ...stamp, kind: 'reclassify', payload: { target: await client.review(entry.id),
            categoryId: String(data.get('category')), reason: String(data.get('reason')).trim(),
            ...(group === null || group === 'keep' ? {} : { budgetGroup: group as CategoryStyle['budgetGroup'] }) } };
        }, () => {
          setSheetId(undefined);
          setEdit(current => current?.entry.id === entry.id ? undefined : current);
        }))}>
          <div className="fields">
            <Select name="category" label="Kategori historis" defaultValue={entry.draft.categoryId}>
              {entry.category?.archived || state.categories.find(row => row.id === entry.draft.categoryId)?.archived
                ? <option value={entry.draft.categoryId}>{entry.category?.name ?? 'Kategori tercatat'}</option> : null}
              {state.categories.filter(row => row.kind === entry.draft.kind && !row.archived)
                .map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
            </Select>
            {entry.draft.kind === 'expense' && <Select name="group" label="Pemetaan historis" defaultValue="keep">
              <option value="keep">Pertahankan pemetaan atau ikuti kategori baru</option><option value="">Tanpa pemetaan</option>
              {Object.entries(budgetGroups).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>}
            <Input name="reason" label="Alasan reklasifikasi" maxLength={120} required />
          </div>
          <Button type="submit">Simpan reklasifikasi</Button>
        </form>
      </details>}
      {mvpShell ? <details><summary>Batalkan transaksi</summary>
        <p>Saldo dan laporan akan dihitung ulang. Alasan pembatalan tetap tersimpan di histori.</p>
        {cancel}
      </details> : cancel}
    </>;
  }

  function renderProduct(state: State, report: ReturnType<typeof projection>, client: Client, version: number, digest: string) {
    const readOnly = initial?.readOnly === true;
    const customerHelp = hostedQc || !!initial?.hosted?.customerHelp;
    const exportBlocked = busy || pending || unavailable || needsRefresh;
    const savingBlocked = exportBlocked || readOnly;
    const currentEntry = entries.find(entry => entry.id === sheetId);
    const transfer = currentEntry?.event?.kind === 'transfer' && currentEntry.event.received !== '0' ? currentEntry.event : undefined;
    const transferPostings = transfer && accountPostings(transfer);
    const amendments = reportRecords?.filter(({ intent }) => ['correct', 'cancel', 'reclassify'].includes(intent.kind));
    const accountName = (id: string) => historyAccountName(state, id);
    const entryLabel = (entry: Entry) => historyEntryLabel(state, entry);
    const entrySign = (entry: Entry) => entry.draft.kind === 'income' ? '+' : entry.draft.kind === 'expense' || entry.draft.observedDebit ? '−' : '';
    const visibleAccounts = state.accounts.filter(row => statusAt(row, state.today) !== 'hidden');
    const accountBalances = (type: 'operational' | 'savings') => report.accounts.filter(row =>
      visibleAccounts.some(account => account.id === row.id && account.type === type));
    const entryDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' });
    const dateLabel = (date: string) => entryDate.format(new Date(date + 'T00:00:00Z'));
    const cycle = state.payday.some(rule => rule.from <= state.today) ? cycleAt(state.today, state.payday) : undefined;
    const expensesWithFees = BigInt(report.expenses) + BigInt(report.fees) + BigInt(state.pilot?.financingCosts ?? '0');
    const viewPanel = (name: ProductView, children: ReactNode) => <div className="product-view" hidden={view !== name}>
      {children}
    </div>;
    const ledger = (rows: readonly Entry[], showDate = true) => <ul className="product-ledger">
      {rows.map(entry => {
        const transferFee = entry.event?.kind === 'transfer' ? classifyFlows(entry.event).transactionFees : undefined;
        return <li key={entry.id}>
        <button type="button" className="product-ledger-row" onClick={() => setSheetId(entry.id)}>
          <span className="product-ledger-icon" data-kind={entry.draft.kind} aria-hidden="true">
            <ProductGlyph name={entry.draft.kind} />
          </span>
          <span><strong>{entryLabel(entry)}</strong>
            <span className="product-ledger-meta">{showDate && dateLabel(entry.draft.date) + ' · '}{accountName(entry.draft.account)}
              {entry.draft.kind === 'transfer' && entry.draft.destination ? ' → ' + accountName(entry.draft.destination) : ''}</span>
          </span>
          <span className="product-ledger-amount" data-direction={entry.draft.kind === 'income' ? 'inflow' : entry.draft.kind === 'expense' ? 'outflow' : undefined}>
            {entrySign(entry)}{money(entry.draft.observedDebit ?? entry.draft.amount)}
            {!!transferFee && <span className="product-transfer-fee">Biaya {money(String(transferFee))}</span>}
          </span>
        </button>
      </li>; })}
    </ul>;

    const groups = new Map<string, Entry[]>();
    for (const entry of entries) {
      if (ledgerKind && (entry.payment ? 'installment' : entry.draft.kind) !== ledgerKind) continue;
      const date = entry.draft.date;
      const rows = groups.get(date);
      if (rows) rows.push(entry);
      else groups.set(date, [entry]);
    }
    const historyRows = [...groups].sort(([left], [right]) => right.localeCompare(left));
    const filteredEntries = historyRows.flatMap(([, rows]) => rows);
    function exportHistory() {
      if (!reportRecords || exportBlocked || !filteredEntries.length) return;
      saveFile('gt2-transaksi-' + state.today + '.csv', historyCsv(filteredEntries, state, reportRecords), 'text/csv;charset=utf-8');
    }

    const nextDraft = draftAhead && !edit;
    const entryLocked = savingBlocked || limitReached;
    const transactionPanel = !readOnly && <fieldset disabled={!nextDraft && entryLocked}>
      <section className="product-compose" aria-labelledby="transaction">
        <div className="product-section-head">
          <h2 id="transaction" tabIndex={-1}>{edit ? 'Koreksi transaksi' : 'Catat transaksi'}</h2>
        </div>
        {view === 'entry' && entryHelp && !edit && <FirstTransactionHelp onClose={() => {
          setEntryHelp(false);
          viewHeading.current?.focus();
        }} />}
        <TransactionFields key={edit?.entry.id ?? entryForm} state={state} saving={saving && !nextDraft} submitBlocked={nextDraft && entryLocked} saveLabel={saveLabel} edit={edit} close={() => setEdit(undefined)}
          mapping={reportRecords && budgetCategoryChoices(reportRecords)}
          submit={submitTransaction} initialKind={entryKind} openDebts={() => { if (!entryLocked) openView('debt'); }}
          submitPayment={payment => write(stamp => ({ ...stamp, kind: 'debt-pay', payload: payment }), () => {
            setEntryForm(value => value + 1);
            focusNominal();
          })} />
      </section>
    </fieldset>;
    return <>
      <div className="product-page-head" data-view={view}>
        <h2 ref={viewHeading} className="product-view-title" tabIndex={-1}>{productViews[view]}</h2>
        {view === 'summary' && !readOnly && <Button variant="primary" onClick={() => openView('entry')}>
          <ProductGlyph name="entry" /> Catat transaksi
        </Button>}
      </div>
      {customerHelp && welcome && !readOnly && <div hidden={view !== 'summary'}>
        <CustomerWelcome onTour={() => setTourOpen(true)} onEntry={openEntryHelp}
          onDismiss={() => { setWelcome(false); viewHeading.current?.focus(); }} />
      </div>}
      <div className={'product-dashboard-layout' + (view === 'summary' ? ' is-summary' : '') + (readOnly ? ' is-readonly' : '')} hidden={view !== 'summary' && view !== 'entry'}>
      {viewPanel('summary', <>
        <section className="product-overview" aria-labelledby="report">
          <div className="product-metrics">
            <div className="product-metric product-metric-balance">
              <span className="product-metric-icon"><ProductGlyph name="wallet" /></span>
              <h3 id="report" className="product-sr-only" tabIndex={-1}>Laporan terverifikasi</h3>
              <dl><div><dt>Kas tersedia</dt><dd><AnimatedMoney value={report.operational} /></dd></div></dl>
              <p className="product-metric-note">{initial?.hosted ? initial.hosted.reconnect ? 'Hubungkan ulang untuk menyinkronkan' :
                pending || unavailable || needsRefresh ? 'Sinkronisasi perlu diperiksa' : 'Tersinkron' : <>Sampai {dateLabel(state.today)} · versi {version}</>}</p>
              {initial?.hosted?.reconnect && <Button variant="quiet" onClick={initial.hosted.reconnect}
                disabled={initial.hosted.busy}>Hubungkan ulang Google</Button>}
              {(pending || unavailable || needsRefresh) && <p>Saldo terakhir yang tersinkron.</p>}
            </div>
            <div className="product-metric">
              <span className="product-metric-icon" data-kind="expense"><ProductGlyph name="expense" /></span>
              <dl><div><dt>Pengeluaran dan biaya</dt><dd>{money(String(expensesWithFees))}</dd></div></dl>
              <p className="product-metric-note">Terklasifikasi sejak saldo awal</p>
            </div>
            <div className="product-metric">
              <span className="product-metric-icon"><ProductGlyph name="savings" /></span>
              <dl><div><dt>Tabungan</dt><dd>{money(report.savings)}</dd></div></dl>
              <dl className="product-total-cash"><div><dt>Total kas</dt><dd>{money(report.tracked)}</dd></div></dl>
            </div>
          </div>
          {!readOnly && <div className="product-quick-actions" role="group" aria-label="Catat cepat">
            {(['income', 'expense', 'transfer'] as const).map(kind =>
              <Button key={kind} className="product-quick-action" data-kind={kind}
                disabled={busy || pending || unavailable || needsRefresh || limitReached} onClick={() => {
                // Keep focus in the tap event so Safari can open the software keyboard.
                flushSync(() => {
                  setEdit(undefined); setEntryKind(kind); setEntryForm(value => value + 1); setView('entry');
                });
                document.querySelector<HTMLInputElement>('section[aria-labelledby="transaction"] form input[name="amount"]')?.focus();
              }}><span className="product-quick-icon"><ProductGlyph name={kind} /></span><span>{shortKinds[kind]}</span></Button>)}
          </div>}
          <button type="button" className="product-cycle" aria-description="Buka Rencana"
            onClick={() => openView('plan')}>
            <span className="product-ledger-icon"><ProductGlyph name="plan" /></span>
            <span className="product-cycle-copy">
              <strong>Siklus gajian</strong>
              <span>{cycle ? <>{dateLabel(cycle.start)} – {dateLabel(cycle.end)}</> : 'Belum ada jadwal gajian'}</span>
            </span>
            <svg className="product-glyph product-cycle-arrow" aria-hidden="true" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 6 6 6-6 6" />
            </svg>
          </button>
          <ProductInsights state={state} records={reportRecords} tracked={report.tracked} operational={report.operational} openReports={mode => {
            setReportShortcut(current => ({ mode, revision: current.revision + 1 }));
            openView('reports');
          }}
            openDebts={readOnly ? undefined : () => openView('debt')} openBudget={() => openView('plan')} />
          <section className="product-recent" aria-labelledby="recent-transactions">
            <div className="product-section-head"><h3 id="recent-transactions">Transaksi terbaru</h3>
              {entries.length > 0 && <Button variant="quiet" onClick={() => openView('history')}>Lihat riwayat</Button>}
            </div>
            {entries.length ? ledger(entries.slice(0, 5)) : <p className="product-empty">Pemasukan, pengeluaran, dan transfer akan muncul di sini.</p>}
          </section>
          <div className="product-accounts">
            <div className="product-account-group">
              <h3>Saldo rekening</h3>
              <dl className="product-account-list">{accountBalances('operational').map(row => <div key={row.id}>
                <dt>{accountName(row.id)}</dt><dd>{money(row.amount)}</dd>
              </div>)}</dl>
            </div>
            {!!accountBalances('savings').length && <div className="product-account-group">
              <h3>Kantong tabungan</h3>
              <dl className="product-account-list">{accountBalances('savings').map(row => <div key={row.id}>
                <dt>{accountName(row.id)}</dt><dd>{money(row.amount)}</dd>
              </div>)}</dl>
            </div>}
            {visibleAccounts.length < state.accounts.length && <p>Total kas tetap mencakup rekening tersembunyi.</p>}
            <dl className="product-reconciliation"><div><dt>Selisih pencatatan</dt><dd>{money(report.difference)}</dd></div></dl>
          </div>
        </section>
      </>)}
      {!readOnly && <div className="product-entry-slot" hidden={view !== 'summary' && view !== 'entry'}>{transactionPanel}</div>}
      </div>
      {viewPanel('settings', <>
        {initial?.hosted && <section className="product-storage-card" aria-labelledby="product-account">
          <h3 id="product-account">Akun</h3>
          <p>{initial.hosted.email}</p>
          <div className="controls">
            {initial.hosted.reconnect && <Button onClick={initial.hosted.reconnect} disabled={initial.hosted.busy}>Hubungkan ulang Google</Button>}
            <Button onClick={initial.hosted.logout} disabled={initial.hosted.busy}><ProductGlyph name="logout" /> Logout</Button>
          </div>
        </section>}
        <section className="product-storage-card" aria-labelledby="product-appearance">
          <h3 id="product-appearance">Tampilan</h3>
      <Select label="Tema" value={theme} onChange={event => {
        const selected = event.target.value as Theme;
        setTheme(selected);
        if (__GT2_DAILY_CONNECTED__ && __GT2_HOSTED_CONNECTED__) {
          try { localStorage.setItem(themePreference, selected); } catch { /* Device storage is optional. */ }
        }
      }}>
        <option value="system">Sistem</option><option value="light">Terang</option><option value="dark">Gelap</option>
      </Select>
        </section>
        <section className="product-shortcuts" aria-label="Pengelolaan dan laporan">
          {!readOnly && <Button onClick={() => openView('manage')}><ProductGlyph name="manage" /> Kelola</Button>}
          <Button onClick={() => openView('reports')}><ProductGlyph name="reports" /> Laporan</Button>
        </section>
        {initial?.hosted && <section className="product-storage-card" aria-labelledby="product-storage">
          <h3 id="product-storage">Penyimpanan pribadi</h3>
          <p>Jurnal pribadi di Google Drive dikelola otomatis oleh GT2.</p>
          {pending || unavailable || needsRefresh
          ? <p role="status">Periksa jurnal untuk memastikan status simpan terbaru.</p>
          : <p>Tersinkron · {remainingChanges ?? 0} perubahan tersisa.</p>}
          <a className="button secondary" href={initial.hosted.spreadsheetUrl} target="_blank" rel="noopener noreferrer">Buka penyimpanan data</a>
        </section>}
        {initial?.hosted && <a href="/licenses/THIRD-PARTY.txt" target="_blank" rel="noopener noreferrer">Lisensi dan atribusi</a>}
        {customerHelp && <CustomerHelp onTour={readOnly ? undefined : () => setTourOpen(true)}
          onEntry={readOnly ? undefined : openEntryHelp} />}
        <MvpGuide mode={initial?.hosted ? 'hosted' : hostedQc ? 'practice' : 'connected'} readOnly={readOnly} />
        <section aria-labelledby="session-settings">
          <h3 id="session-settings">Sesi dan pemulihan</h3>
          <details>
            <summary>Periksa atau pulihkan sesi</summary>
            {__GT2_DAILY_CONNECTED__ && <div className="controls">
              <Button onClick={() => run(refreshConnected)} disabled={busy || pending || unavailable}>
                {initial?.hosted ? 'Perbarui jurnal' : 'Perbarui checkpoint'}
              </Button>
              <Button onClick={() => backup('arsip')} disabled={busy || pending || unavailable || needsRefresh}>Unduh arsip</Button>
              {!initial?.hosted && <Button onClick={() => backup('bukti')} disabled={busy || pending || unavailable || needsRefresh}>Unduh bukti terpisah</Button>}
            </div>}
            {!readOnly && !initial?.hosted && <div>
              <p>Uji baca balik saat konfirmasi simpan tertunda.</p>
              <Button disabled={savingBlocked} onClick={() => {
                simulateTimeout.current = true;
                setStatus('Simulasi siap untuk perubahan berikutnya.');
              }}>Siapkan simulasi simpan tertunda</Button>
            </div>}
          </details>
        </section>
      </>)}
      {viewPanel('history', <section className="product-history" aria-labelledby="history">
        <div className="product-section-head">
          <h2 id="history">Riwayat transaksi aktif</h2>
        </div>
        <fieldset className="product-history-filters">
          <legend>Saring jenis transaksi</legend>
          <div className="product-history-options">
            {historyFilters.map(([kind, label]) => <label key={kind}>
              <input type="radio" name="history-kind" checked={ledgerKind === kind} onChange={() => setLedgerKind(kind)} />
              <span>{label}</span>
            </label>)}
          </div>
        </fieldset>
        {(!verifiedHistory || verifiedHistory.hasOlder) && <Button disabled={busy || pending || unavailable} onClick={() =>
          run(() => loadPilotHistory(client, digest, verifiedHistory))}>
          {verifiedHistory ? 'Baca segmen sebelumnya' : 'Periksa histori terbaru'}
        </Button>}
        {verifiedHistory?.hasOlder && <p>Histori mencakup segmen yang sudah diverifikasi.</p>}
        {view === 'history' && reportRecords && filteredEntries.length > 0 && <div className="product-history-summary">
          <HistoryFlow records={reportRecords} ids={filteredEntries.map(entry => entry.id)} />
          <Button onClick={exportHistory} disabled={exportBlocked}><ProductGlyph name="download" />Unduh rekap transaksi</Button>
        </div>}
        {groups.size > 0 ? <div className="product-ledger-groups">
          {historyRows.map(([date, rows]) => <div key={date}>
            <h3><time dateTime={date}>{dateLabel(date)}</time></h3>
            {ledger(rows, false)}
          </div>)}
        </div> : <p className="product-empty">{entries.length ? 'Tidak ada transaksi dengan jenis ini.' : 'Belum ada transaksi terverifikasi.'}</p>}
        {!!amendments?.length && <details>
          <summary>Jejak perubahan transaksi</summary>
          <ul>{amendments.map(({ intent }) => {
            if (intent.kind !== 'correct' && intent.kind !== 'cancel' && intent.kind !== 'reclassify') return null;
            const label = intent.kind === 'correct' ? 'Dikoreksi' : intent.kind === 'cancel' ? 'Dibatalkan' : 'Kategori diubah';
            return <li key={intent.id}>
              <strong>{label}</strong> · {dateLabel(intent.payload.target.event.date)} · {intent.payload.reason}
            </li>;
          })}</ul>
        </details>}
      </section>)}
      {viewPanel('plan', control(<>
        <section className="product-plan-payday" aria-labelledby="plan-payday">
          <div className="product-section-head"><h2 id="plan-payday">Jadwal gajian</h2>
            {!readOnly && !limitReached && <Button variant="quiet" onClick={() => setPaydayEditor(true)}>Ubah jadwal</Button>}
          </div>
          <dl className="product-plan-facts">
            <div><dt>Perkiraan gaji</dt><dd>{state.estimate ? money(state.estimate) : 'Belum diisi'}</dd></div>
            {cycle && <><div><dt>Siklus mulai</dt><dd>{dateLabel(cycle.start)}</dd></div>
              <div><dt>Gajian berikutnya</dt><dd>{dateLabel(cycle.end)}</dd></div></>}
          </dl>
          {!cycle && <p>Belum ada jadwal gajian.</p>}
        </section>
        {paydayEditor && !readOnly && !limitReached && <Dialog drawer dragToClose className="product-sheet" title="Ubah jadwal gajian" closeText="Tutup"
          busy={busy} onClose={() => setPaydayEditor(false)}>
          <Payday key={refreshEpoch} state={state} write={make => write(make, () => setPaydayEditor(false))} />
          <p role="status">{status}</p>
        </Dialog>}
        <PilotReports section="budget" state={state} write={write} records={reportRecords} readOnly={readOnly || limitReached} productFixture={productFixture}
          status={status} busy={busy}
          load={() => run(() => loadPilotHistory(client, digest, verifiedHistory?.hasOlder ? verifiedHistory : undefined, true))} />
      </>))}
      {!readOnly && viewPanel('debt', editable(
        <PilotCash mvp debtRefinement={refinableDebt} section="debt" state={state} write={write} records={reportRecords} version={version} productFixture={productFixture} />
      ))}
      {!readOnly && viewPanel('manage', editable(<>
        <Accounts state={state} write={write} />
        <PilotCash mvp section="adjustment" state={state} write={write} version={version} productFixture={productFixture} />
        <Categories state={state} records={reportRecords} busy={busy} write={write} />
        {productFixture && <OpeningAndHistory state={state} version={version} records={reportRecords} write={write} />}
      </>))}
      {viewPanel('reports', control(<PilotReports key={reportShortcut.revision} initialMode={reportShortcut.mode} section="report"
        state={state} write={write} records={reportRecords} readOnly={readOnly}
        productFixture={productFixture} load={() => run(() => loadPilotHistory(client, digest, verifiedHistory?.hasOlder ? verifiedHistory : undefined, true))} />))}
      {tourOpen && <CustomerTour onClose={() => setTourOpen(false)} onEntry={openEntryHelp} />}
      {currentEntry && <Dialog key={currentEntry.id} drawer dragToClose className="product-sheet" closeText="Tutup"
        title={entryLabel(currentEntry)} busy={busy} onClose={() => setSheetId(undefined)}>
        <dl>
          <div><dt>{currentEntry.draft.observedDebit ? 'Nominal yang direncanakan' : 'Nominal'}</dt><dd>{money(currentEntry.draft.amount)}</dd></div>
          <div><dt>Tanggal</dt><dd>{dateLabel(currentEntry.draft.date)}</dd></div>
          <div><dt>Rekening</dt><dd>{accountName(currentEntry.draft.account)}</dd></div>
          {currentEntry.draft.destination && <div><dt>Tujuan</dt><dd>{accountName(currentEntry.draft.destination)}</dd></div>}
          {transfer && transferPostings ? <>
            <div><dt>Total debit rekening asal</dt><dd>{money(String(-transferPostings[0].delta))}</dd></div>
            <div><dt>Diterima</dt><dd>{money(String(transferPostings[1].delta))}</dd></div>
            <div><dt>Total biaya transfer</dt><dd>{money(String(classifyFlows(transfer).transactionFees ?? 0n))}</dd></div>
          </> : currentEntry.draft.received && <div><dt>Diterima</dt><dd>{money(currentEntry.draft.received)}</dd></div>}
          {currentEntry.draft.observedDebit && <div><dt>Debit teramati</dt><dd>{money(currentEntry.draft.observedDebit)}</dd></div>}
          {!transfer && !!currentEntry.draft.fee && currentEntry.draft.fee !== '0' && <div><dt>Biaya tambahan</dt><dd>{money(currentEntry.draft.fee)}</dd></div>}
        </dl>
        {currentEntry.payment && (currentEntry.payment.allocation ? <p>
          Pokok {money(currentEntry.payment.allocation.principal)} · Biaya {money(String(
            BigInt(currentEntry.payment.observedDebit) - BigInt(currentEntry.payment.allocation.principal)))}
        </p> : <p>Pembagian pokok dan biaya belum dikonfirmasi.</p>)}
        {currentEntry.draft.note && <p>{currentEntry.draft.note}</p>}
        {editable(entryActions(currentEntry, state, client))}
        {pending && <Button onClick={() => { setSheetId(undefined); retry(); }} disabled={busy || unavailable}>Periksa ulang simpan</Button>}
      </Dialog>}
    </>;
  }

  const workspace = <>
    {mvpShell && <span className="product-icon-definitions" aria-hidden="true" dangerouslySetInnerHTML={{ __html: solarSprite }} />}
    {mvpShell ? <header className="product-header">
      <div className="product-header-copy">
        <ProductMark />
        <div>
        <h1>Gajian Terkendali</h1>
        <p>{hostedQc ? 'Latihan dengan data fiktif. Perubahan hanya ada di tab ini.' :
          initial?.hosted ? <span className="product-release-label">Early Access</span> :
          initial?.readOnly ? 'Workbook latihan · baca saja' : 'Workbook latihan terhubung'}</p>
        </div>
      </div>
      <div className="product-header-actions">
        {state && client && <Button className="product-mobile-settings" variant="quiet" aria-label="Pengaturan"
          aria-current={view === 'settings' ? 'page' : undefined} onClick={() => openView('settings')}><ProductGlyph name="settings" active={view === 'settings'} /></Button>}
      </div>
    </header> : <><h1>{hostedQc ? 'Latihan harian GT2' : __GT2_DAILY_CONNECTED__ ? 'Jurnal Connected Daily Alpha' : 'Jurnal latihan GT2'}</h1>
    <p>{hostedQc ? 'Gunakan data fiktif. Perubahan hanya ada di tab ini dan hilang saat halaman dimuat ulang.' : __GT2_DAILY_HOSTED__
      ? 'Pratinjau privat untuk latihan. Gunakan angka dan nama fiktif. Sesi direset saat halaman dimuat ulang atau ditutup.'
      : __GT2_DAILY_CONNECTED__
        ? 'Gunakan angka dan nama fiktif pada workbook dummy yang diaktifkan.'
        : __GT2_DAILY_REST__
        ? 'Kandidat REST dummy memakai respons Drive dan Sheets dari fixture lokal. Gunakan angka dan nama fiktif. Sesi berakhir saat halaman dimuat ulang.'
        : 'Gunakan angka dan nama fiktif. Sesi tanpa penyimpanan browser berakhir saat halaman dimuat ulang.'}</p></>}
    {(limitReached || nearLimit) && <div className={mvpShell ? 'product-status' : undefined} data-tone="warning" data-attention="true">
      <p role={limitReached ? 'alert' : 'status'}>{limitReached
        ? 'Batas penulisan jurnal tercapai. Riwayat dan laporan tetap bisa dibuka.'
        : `${remainingChanges} perubahan tersisa. Simpan arsip jurnal sebelum mencapai batas.`}</p>
      <Button onClick={() => backup('arsip')} disabled={busy || pending || unavailable || needsRefresh}>Unduh arsip jurnal</Button>
    </div>}
    {(!initial?.hosted || !!status || busy || pending) && <div className={mvpShell ? 'product-status' : undefined}
      data-tone={pending || needsRefresh ? 'warning' : busy ? undefined : unavailable || statusError ? 'danger' : status === 'Perubahan terverifikasi.' ? 'success' : undefined}
      data-attention={pending || unavailable || needsRefresh ? 'true' : undefined}>
      <p role={mvpShell && statusError && !pending ? 'alert' : 'status'}>
        {mvpShell && busy && <span aria-hidden="true" className="product-status-spinner" />}
        {mvpShell && !busy && status === 'Perubahan terverifikasi.' && <svg aria-hidden="true" className="product-status-check"
          viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="m4.5 10 3.5 3.5 7.5-7.5" />
        </svg>}
        {mvpShell && busy ? pending ? 'Memeriksa simpan tertunda…' : saving ? draftAhead ? 'Memverifikasi transaksi sebelumnya…' : saveLabel ?? 'Menyimpan dan memverifikasi…' : initial?.hosted ? 'Menyinkronkan…' : 'Sedang memverifikasi…' :
          initial?.hosted && status === 'Perubahan terverifikasi.' ? 'Tersimpan' : status}
        {saving && !draftAhead && saveLabel && slow && ' Masih memproses. Tidak perlu menekan Simpan lagi.'}
      </p>
      {mvpShell && pending && !busy && <p>{draftAhead ? 'Draf berikutnya dapat diisi. Simpan aktif setelah pemeriksaan selesai.' : 'Tunggu hasil pemeriksaan sebelum mencatat transaksi yang sama.'}</p>}
      {pending && !initial?.readOnly && <Button onClick={retry} disabled={busy || unavailable}>Periksa ulang simpan</Button>}
    </div>}
    {__GT2_DAILY_CONNECTED__ && (!mvpShell || !state || needsRefresh) ? <Button onClick={() => run(refreshConnected)} disabled={busy || pending || unavailable}>
      Perbarui checkpoint
    </Button> : null}
    {!confirmed || !state || !report || !client ? !__GT2_DAILY_CONNECTED__ && !pending && <section aria-labelledby="setup"><h2 id="setup">{mvpShell ? 'Mulai latihan' : 'Saldo awal · 1 November 2026'}</h2>
      {control(<>
      {localOrigin && <p><label className="storage"><input type="checkbox" checked={durable} onChange={event => setDurable(event.target.checked)} />
        Simpan checkpoint latihan di browser ini</label></p>}
      <form onSubmit={setup}>{hostedQc ? <p>Mulai dengan saldo contoh Rp980.000. Buka Kelola untuk mencoba revisi saldo awal.</p> : <div className="fields">
        <DailyAmount label="Kas operasional (Rp)" required value={accounts.ops} onValueChange={ops => setAccounts({ ...accounts, ops })} />
        <DailyAmount label="Dana simpanan (Rp)" required value={accounts.savings} onValueChange={savings => setAccounts({ ...accounts, savings })} />
      </div>}<Button type="submit" variant="primary">Mulai sesi latihan</Button></form>
      {!__GT2_DAILY_HOSTED__ && !__GT2_DAILY_REST__ && durable && <>
        <p>Sesi tersimpan memakai workbook sintetis selama proses lokal berjalan. Simpan arsip dan bukti secara terpisah untuk pemulihan.</p>
        <Button onClick={resume}>Lanjutkan sesi tersimpan</Button>
        <details><summary>Pulihkan dari arsip</summary>
          <form onSubmit={restore}>
            <Input label="Arsip sintetis" type="file" name="archive" accept=".json,application/json" required />
            <Input label="Bukti tepercaya dari sumber terpisah" type="file" name="proof" accept=".json,application/json" required />
            <Button type="submit">Verifikasi dan pulihkan</Button>
          </form>
        </details>
      </>}
      </>)}{mvpShell && <MvpGuide mode="practice" stage="setup" />}</section>
    : mvpShell ? renderProduct(state, report, client, confirmed.version, confirmed.digest) : <>
      <section aria-labelledby="report">
        <h2 id="report" tabIndex={hostedQc ? -1 : undefined}>Laporan terverifikasi</h2>
        <p>Sampai 1 Desember 2026 · versi {confirmed.version}</p>
        {(pending || unavailable || needsRefresh) && <p>Saldo terakhir yang berhasil diverifikasi.</p>}
        {!__GT2_DAILY_HOSTED__ && !__GT2_DAILY_REST__ && durable && <Button onClick={() => run(() => show(client, true))} disabled={busy || pending || unavailable}>
          Perbarui sesi tersimpan
        </Button>}
        <dl>{totals.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{money(value)}</dd></div>)}</dl>
        {(__GT2_DAILY_HOSTED__ || __GT2_DAILY_REST__ || __GT2_DAILY_CONNECTED__) && <details>
          <summary>Latihan memulihkan simpan</summary>
          <p>Simulasi menghentikan konfirmasi pada perubahan berikutnya. Periksa ulang simpan untuk memverifikasi hasilnya.</p>
          <Button disabled={busy || pending || initial?.readOnly || unavailable} onClick={() => {
            simulateTimeout.current = true;
            setStatus('Simulasi siap untuk perubahan berikutnya.');
          }}>Siapkan simulasi simpan tertunda</Button>
        </details>}
        <dl>{report.accounts.map(row => <div key={row.id}><dt>{state.accounts.find(item => item.id === row.id)?.label}</dt>
          <dd>{money(row.amount)}</dd></div>)}</dl>
      </section>
      {control(<>
        {productFixture && !initial?.readOnly && <>
          <nav aria-label="Bagian jurnal harian" className="controls daily-navigation">
            <a href="#opening-history">Saldo awal</a><a href="#transaction">Catat</a><a href="#history">Riwayat</a>
            <a href="#accounts">Rekening</a><a href="#payday">Gajian</a>
            <a href="#pilot-installments">Cicilan</a><a href="#pilot-reports">Laporan</a>
          </nav>
          <OpeningAndHistory state={state} version={confirmed.version} records={reportRecords} write={write} />
        </>}
        {(__GT2_DAILY_REST__ || __GT2_DAILY_CONNECTED__ || !__GT2_DAILY_HOSTED__ && durable) && <section aria-labelledby="backups">
          <h2 id="backups">Cadangan sintetis</h2>
          <div className="controls"><Button onClick={() => backup('arsip')}>Unduh arsip</Button>
            <Button onClick={() => backup('bukti')}>Unduh bukti terpisah</Button></div>
        </section>}
        {!initial?.readOnly && <section aria-labelledby="transaction">
          <h2 id="transaction" tabIndex={-1}>{edit ? 'Koreksi transaksi' : 'Catat transaksi'}</h2>
          <TransactionFields key={edit?.entry.id ?? entryForm} state={state} edit={edit} close={() => setEdit(undefined)}
            submit={submitTransaction} />
        </section>}
        <section aria-labelledby="history">
          <h2 id="history">{productFixture ? 'Riwayat transaksi aktif' : 'Transaksi aktif sesi ini'}</h2>
          {pilot && (!verifiedHistory || verifiedHistory.hasOlder) && <Button onClick={() =>
            run(() => loadPilotHistory(client, confirmed.digest, verifiedHistory))}>
            {verifiedHistory ? 'Baca segmen sebelumnya' : 'Periksa histori terbaru'}
          </Button>}
          {pilot && verifiedHistory?.hasOlder && <p>Histori yang ditampilkan mencakup segmen yang sudah diverifikasi.</p>}
          {!entries.length && <p>Belum ada transaksi.</p>}
          {entries.map(entry => <details key={entry.id}>
            <summary>{kinds[entry.draft.kind]} · {entry.draft.date} · {money(entry.draft.amount)}
              {productFixture && entry.category && ' · ' + entry.category.name}</summary>
            {entryActions(entry, state, client)}
          </details>)}
          {productFixture && reportRecords?.some(row => row.intent.kind === 'reclassify') && <details>
            <summary>Jejak reklasifikasi historis</summary>
            <ul>{reportRecords.map(({ intent, transaction }) => intent.kind === 'reclassify' && transaction
              ? <li key={intent.id}>{intent.recordedAt.slice(0, 10)} · {transaction.details.category.name} · {intent.payload.reason}</li> : null)}</ul>
          </details>}
        </section>
        {!initial?.readOnly && <>
          <Accounts state={state} write={write} />
          <Categories state={state} records={reportRecords} write={write} />
          <Payday key={refreshEpoch} state={state} write={write} />
        </>}
        {pilot && <>
          {!initial?.readOnly && <PilotCash state={state} write={write} records={reportRecords} version={confirmed.version} productFixture={productFixture} />}
          <PilotReports state={state} write={write} records={reportRecords} readOnly={initial?.readOnly} productFixture={productFixture}
            load={() => run(() => loadPilotHistory(client, confirmed.digest, verifiedHistory?.hasOlder ? verifiedHistory : undefined, true))} />
        </>}
      </>)}
    </>}
    {!mvpShell && <p className="limits">{pilot
      ? 'Pilot mencakup satu pencairan per utang. ' +
        (productFixture ? 'Histori prabaseline menggunakan rujukan fiktif dan tidak diposting ulang ke kas. ' :
          'Koreksi cicilan, histori prabaseline, dan transfer dengan penerimaan Rp0 belum tersedia. ')
      : 'Anggaran, utang, penyesuaian saldo, dan transfer dengan nominal kirim dan terima berbeda belum tersedia. '}{__GT2_DAILY_CONNECTED__ ? 'Perubahan dibatasi pada workbook dummy sesi ini.' : 'Seluruh perubahan disimulasikan dalam sesi ini.'}</p>}
  </>;
  if (!mvpShell) return <main>{workspace}</main>;
  const readOnly = initial?.readOnly === true;
  return <main className="product-shell" data-theme={theme}>
    {state && report && client && <div className="product-rail">
      <div className="product-rail-brand"><ProductMark /><strong>Gajian<br />Terkendali</strong></div>
      {!readOnly && <div className="product-nav-cradle" aria-hidden="true">
        <svg viewBox="0 0 128 52" focusable="false">
          <path className="product-nav-cradle-fill" d={mobileCradleEdge + 'V52H0Z'} />
          <path className="product-nav-cradle-edge" d={mobileCradleEdge} />
        </svg>
      </div>}
      <nav aria-label="Bagian jurnal harian" className="product-nav">
        {(Object.keys(productViews) as ProductView[]).filter(name => !readOnly || !['entry', 'manage', 'debt'].includes(name))
          .map(name => <Button key={name} variant="quiet" aria-current={view === name ? 'page' : undefined}
            data-view={name} aria-label={productViews[name]} title={productViews[name]} onClick={() => openView(name)}><span className="product-nav-icon"><NavigationGlyph name={name} active={view === name} /></span><span className="product-nav-label">{productViews[name]}</span></Button>)}
      </nav>
    </div>}
    <div className="product-workspace">{workspace}</div>
  </main>;
}

if (__GT2_DAILY_CONNECTED__) {
  const load = async (client: Client, replayed?: AdoptedHistory) => {
    const pilotHistory = replayed?.proofDigest === client.witness().digest
      ? { ...replayed, hasOlder: false } : await nextHistory(client);
    return { pilotHistory, entries: activeEntries(pilotHistory.records) };
  };
  const root = createRoot(document.getElementById('root')!);
  if (__GT2_HOSTED_CONNECTED__) {
    void import('../layout4-connected/hosted-app').then(({ hostedApp }) => root.render(hostedApp(App, load)));
  } else {
    void import('../layout4-connected/app').then(({ connectedApp }) => root.render(connectedApp(App, history, load)));
  }
} else {
  createRoot(document.getElementById('root')!).render(<App />);
}

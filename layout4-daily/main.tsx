import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Layout4, verifyArchive } from '../engineering/layout4/client';
import type { CheckpointDevice, WorkbookTransport } from '../engineering/layout4/client';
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
import { addCalendarDays } from '../engineering/m3_1-native/business-date';
import { projectOpenings } from '../engineering/m3_1-native/baseline';
import { calculateDebit, parseIdr } from '../engineering/m3_1-native/money';
import { transactionEventId } from '../engineering/m3_1-native/operation-audit';
import { Button, Input, Select } from '../src/m2/ui';
import { CurrencyInput } from '../src/native-preview/CurrencyInput';
import { budgetGroups, canArchive, categoryColors, categoryIcons, defaultCategory } from '../src/native-preview/categories';
import type { Category, CategoryStyle } from '../src/native-preview/categories';
import '../layout4-review/style.css';
import './style.css';
import { PilotCash, PilotReports } from './pilot-finance';

declare const __GT2_DAILY_HOSTED__: boolean;
declare const __GT2_DAILY_REST__: boolean;
declare const __GT2_DAILY_CONNECTED__: boolean;
declare const __GT2_CONNECTED_PILOT__: boolean;
declare const __GT2_PRODUCT_COMPLETION__: boolean;
declare const __GT2_HOSTED_QC__: boolean;
const hostedQc = __GT2_DAILY_HOSTED__ && __GT2_HOSTED_QC__;
const productFixture = hostedQc || __GT2_DAILY_CONNECTED__ && __GT2_PRODUCT_COMPLETION__;
const pilot = hostedQc || __GT2_DAILY_CONNECTED__ && __GT2_CONNECTED_PILOT__;

const clock = () => new Date(time);
const kinds = { income: 'Pemasukan', expense: 'Pengeluaran', transfer: 'Transfer' } as const;
const format = new Intl.NumberFormat('id-ID');
const money = (value: string) => 'Rp' + format.format(BigInt(value));
type Client = Layout4<WorkbookTransport, CheckpointDevice>;
type Entry = Readonly<{ id: string; draft: Draft; category?: Category }>;
type Edit = Readonly<{ entry: Entry; review: Review }>;

function snapshot(client: Client) {
  const { state } = client.device.read();
  if (!state || state.pending) throw new Error('Belum ada checkpoint terverifikasi.');
  return { state: decode<State>(state.checkpoint), version: state.proof.head.version, digest: state.proof.digest };
}

async function history(client: Client) {
  const { records } = decode<Archive>(await client.exportArchive());
  return activeEntries(records.map(row => decode<RecordEntry>(row)));
}

function activeEntries(records: readonly RecordEntry[]) {
  const entries = new Map<string, Entry>();
  for (const { intent, transaction } of records) {
    if (intent.kind === 'correct' || intent.kind === 'cancel' || intent.kind === 'reclassify') entries.delete(intent.payload.target.event.id);
    if (transaction && (intent.kind === 'post' || intent.kind === 'correct')) {
      const id = transaction.event.id;
      entries.set(id, { id, category: transaction.details.category,
        draft: intent.kind === 'post' ? intent.payload : intent.payload.replacement });
    } else if (transaction && intent.kind === 'reclassify' && transaction.event.kind !== 'transfer') {
      const { id, kind, date, account, amount } = transaction.event;
      const { category, note } = transaction.details;
      entries.set(id, { id, category, draft: { kind, date, account, amount, note, categoryId: category.id,
        ...(kind === 'expense' ? { fee: transaction.event.fee ?? '0' } : {}) } });
    }
  }
  return [...entries.values()].reverse();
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

function saveFile(name: string, raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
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

function TransactionFields({ state, edit, submit, close, historical = false }: {
  state: State; edit?: Edit; submit: (draft: Draft, reason: string) => void; close?: () => void; historical?: boolean;
}) {
  const previous = historical ? addCalendarDays(state.baseline.date, -1) : undefined;
  const lastDate = previous?.ok ? previous.value : state.today;
  const [kind, setKind] = useState<Draft['kind']>(edit?.entry.draft.kind ?? 'expense');
  const [date, setDate] = useState(edit?.entry.draft.date ?? lastDate);
  const [account, setAccount] = useState(edit?.entry.draft.account ?? (hostedQc && !historical
    ? state.accounts.find(row => row.type === 'operational' && statusAt(row, date) === 'active')?.id ?? '' : ''));
  const [destination, setDestination] = useState(edit?.entry.draft.destination ?? '');
  const [category, setCategory] = useState(edit?.entry.draft.categoryId ?? defaultCategory(kind));
  const [amount, setAmount] = useState(edit?.entry.draft.amount ?? '');
  const [received, setReceived] = useState(edit?.entry.draft.received ?? '');
  const [observedDebit, setObservedDebit] = useState(edit?.entry.draft.observedDebit ?? '');
  const [reviewed, setReviewed] = useState(false);
  const zeroReceipt = productFixture && kind === 'transfer' && received === '0';
  const [fee, setFee] = useState(edit?.entry.draft.fee ?? '0');
  const [note, setNote] = useState(edit?.entry.draft.note ?? '');
  const [reason, setReason] = useState('');
  const nominal = parseIdr(amount, 'positive');
  const receipt = parseIdr(received, 'nonnegative');
  const debit = parseIdr(observedDebit, 'positive');
  const charges = parseIdr(fee || '0', 'nonnegative');
  const amountError = hostedQc && amount && !nominal.ok ? 'Masukkan nominal rupiah bulat yang lebih besar dari Rp0.' : undefined;
  const receiptError = hostedQc && kind === 'transfer' && received
    ? !receipt.ok ? 'Masukkan nominal diterima dalam rupiah bulat.' :
      nominal.ok && BigInt(receipt.value) > BigInt(nominal.value) ? 'Nominal diterima tidak boleh melebihi nominal kirim.' : undefined
    : undefined;
  const feeError = hostedQc && kind !== 'income' && !zeroReceipt
    ? !charges.ok ? 'Masukkan biaya dalam rupiah bulat.' :
      nominal.ok && !calculateDebit(nominal.value, charges.value).ok ? 'Jumlah nominal dan biaya melampaui batas rupiah.' : undefined
    : undefined;
  const debitError = hostedQc && zeroReceipt && observedDebit && !debit.ok ? 'Masukkan debit positif dalam rupiah bulat.' : undefined;
  const canSave = !amountError && !receiptError && !feeError &&
    (!zeroReceipt || reviewed && (hostedQc ? debit.ok : /^[1-9][0-9]*$/.test(observedDebit)));
  const categories = state.categories.filter(row => row.kind === kind && (!row.archived || row.id === edit?.entry.draft.categoryId));
  const categoryId = hostedQc && !categories.some(row => row.id === category) ? categories[0]?.id ?? '' : category;
  function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    const common = { kind, date, account, amount, categoryId, note: note.trim() };
    submit(kind === 'income' ? common : kind === 'expense' ? { ...common, fee: fee || '0' }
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
    if (!hostedQc) return;
    const eligible = eligibleOn(day);
    if (!eligible.some(row => row.id === account)) setAccount('');
    if (!eligible.some(row => row.id === destination)) setDestination('');
  }
  const eligible = eligibleOn(date);
  const options = (except?: string) => eligible.filter(row => row.id !== except)
    .map(row => <option key={row.id} value={row.id}>{row.label}</option>);
  return <form onSubmit={save}>
    <div className="fields">
      <Select label="Jenis transaksi" value={kind} disabled={!!edit} onChange={event => {
        const next = event.target.value as Draft['kind'];
        setKind(next);
        setReviewed(false);
        setCategory(defaultCategory(next));
      }}>{Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select>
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
      <CurrencyInput label="Nominal (Rp)" name="amount" required value={amount} error={amountError}
        onValueChange={value => { setAmount(value); setReviewed(false); }} />
      {pilot && kind === 'transfer' && <CurrencyInput label="Nominal diterima (Rp)" value={received}
        error={receiptError}
        onValueChange={value => { setReceived(value); setReviewed(false); }} />}
      {kind !== 'income' && !zeroReceipt && <CurrencyInput label="Biaya (Rp)" value={fee} error={feeError} onValueChange={setFee} />}
      <Select label="Kategori transaksi" value={categoryId} disabled={kind === 'transfer'} onChange={event => setCategory(event.target.value)}>
        {categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </Select>
      <Input label="Catatan contoh" value={note} maxLength={120} onChange={event => setNote(event.target.value)} />
      {edit && <Input label="Alasan koreksi" value={reason} required maxLength={120} onChange={event => setReason(event.target.value)} />}
      {historical && <Input label="Rujukan transaksi lama" value={reason} required maxLength={120} onChange={event => setReason(event.target.value)} />}
    </div>
    {kind === 'transfer' && <p>{pilot
      ? 'Kosongkan nominal diterima bila sama dengan nominal kirim. Selisih dan biaya tambahan dihitung sekali.' +
        (productFixture ? '' : ' Pembayaran dengan penerimaan Rp0 perlu ditinjau di luar alur pilot.')
      : 'Rekening tujuan menerima nominal yang sama. Biaya dibebankan ke rekening asal.'}</p>}
    {zeroReceipt && <div className="fields">
      <p>Periksa mutasi rekening asal. Bila ada debit, catat nominal yang benar-benar terpotong sebagai arus belum terklasifikasi.
        Bila tidak ada debit, jangan simpan transaksi.</p>
      <CurrencyInput label="Debit aktual teramati (Rp)" required value={observedDebit} error={debitError}
        onValueChange={value => { setObservedDebit(value); setReviewed(false); }} />
      <label className="storage"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
        Saya sudah memeriksa debit aktual dan penerimaan Rp0</label>
      {hostedQc && fee !== '' && fee !== '0' && <p>Debit teramati dicatat sekali. Biaya yang dimasukkan sebelumnya tidak ikut dicatat.</p>}
    </div>}
    {pilot && !zeroReceipt && !amountError && !receiptError && !feeError && kind === 'transfer' &&
      /^\d+$/.test(amount) && /^\d*$/.test(received) && /^\d*$/.test(fee) &&
      <p>Debit {money(String(BigInt(amount) + BigInt(fee || '0')))} · Kredit {money(received || amount)} · Biaya {
        money(String(BigInt(amount) - BigInt(received || amount) + BigInt(fee || '0')))}</p>}
    <Button type="submit" variant="primary" disabled={!canSave}>{historical ? 'Simpan histori saja' : edit ? 'Simpan koreksi' : 'Simpan transaksi'}</Button>
    {edit && <Button onClick={close}>Kembali ke transaksi baru</Button>}
  </form>;
}

function registrySubmit(event: FormEvent<HTMLFormElement>, action: (data: FormData) => void) {
  event.preventDefault();
  action(new FormData(event.currentTarget));
}

function Accounts({ state, write }: { state: State; write: (intent: (stamp: Stamp) => Intent) => void }) {
  return <section aria-labelledby="accounts">
    <h2 id="accounts">Rekening</h2>
    <form onSubmit={event => registrySubmit(event, data => write(stamp => ({ ...stamp, kind: 'account', payload: {
      kind: 'open', accountId: 'rek-' + stamp.id, expectedVersion: stamp.expectedVersion, label: String(data.get('label')).trim(),
      type: data.get('type') === 'savings' ? 'savings' : 'operational',
    } })))}>
      <div className="fields"><Input name="label" label="Nama rekening baru" required maxLength={60} />
        <Select name="type" label="Jenis rekening"><option value="operational">Operasional</option><option value="savings">Simpanan</option></Select></div>
      <Button type="submit">Buka rekening</Button>
    </form>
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

function CategoryBudget({ value = '' }: { value?: string }) {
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

function Categories({ state, write }: { state: State; write: (intent: (stamp: Stamp) => Intent) => void }) {
  return <section aria-labelledby="categories">
    <h2 id="categories">Kategori</h2>
    <form onSubmit={event => registrySubmit(event, data => write(stamp => ({ ...stamp, kind: 'category', payload: {
      action: 'create', categoryId: 'kat-' + stamp.id, expectedVersion: stamp.expectedVersion,
      kind: data.get('kind') === 'income' ? 'income' : 'expense',
      style: { name: String(data.get('label')).trim(), ...categoryVisual(data, { icon: 'list', color: 'sage' }), budgetGroup: data.get('kind') === 'income' ? '' : budgetGroup(data) },
    } })))}>
      <div className="fields"><Input name="label" label="Nama kategori baru" required maxLength={60} />
        <Select name="kind" label="Jenis kategori"><option value="expense">Pengeluaran</option><option value="income">Pemasukan</option></Select>{pilot && <CategoryBudget />}{productFixture && <CategoryVisual />}</div>
      <Button type="submit">Buat kategori</Button>
    </form>
    {state.categories.filter(row => row.origin === 'custom' || canArchive(row) || pilot && row.kind === 'expense').map(row => <details key={row.id}>
      <summary>{row.name} · {kinds[row.kind]}{row.archived ? ' · Diarsipkan' : ''}</summary>
      {(row.origin === 'custom' || pilot && row.kind === 'expense') && <form onSubmit={event => registrySubmit(event, data => write(stamp => ({ ...stamp, kind: 'category', payload: {
        action: 'edit', id: row.id, categoryId: row.id, expectedVersion: stamp.expectedVersion,
        style: { name: String(data.get('label')).trim(), ...categoryVisual(data, row), budgetGroup: pilot && row.kind === 'expense' ? budgetGroup(data) : row.budgetGroup },
      } })))}>
        <Input key={row.name} name="label" label="Nama kategori" defaultValue={row.name} readOnly={row.origin === 'built-in'} required maxLength={60} />
        {pilot && row.kind === 'expense' && <CategoryBudget value={row.budgetGroup} />}
        {productFixture && row.origin === 'custom' && <CategoryVisual icon={row.icon} color={row.color} />}
        <Button type="submit">{pilot ? 'Simpan kategori' : 'Ubah nama kategori'}</Button>
      </form>}
      {canArchive(row) && <Button onClick={() => write(stamp => ({ ...stamp, kind: 'category', payload: {
        action: row.archived ? 'restore' : 'archive', id: row.id, categoryId: row.id, expectedVersion: stamp.expectedVersion,
      } }))}>{row.archived ? 'Pulihkan kategori' : 'Arsipkan kategori'}</Button>}
    </details>)}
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
        <CurrencyInput label="Perkiraan gaji (Rp)" value={estimate} onValueChange={setEstimate} />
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
    <p>Saldo awal berlaku pada {state.baseline.date}. Catatan dari sebelum tanggal ini tersedia sebagai histori terpisah.</p>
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
            <Input name="balance" label="Saldo awal yang benar (Rp)" inputMode="text" pattern="-?[0-9]+" required />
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
      <summary>Catat transaksi prabaseline</summary>
      <p>Masukkan fakta dan rujukan yang dapat dibedakan. Catatan ini tidak mengubah saldo, biaya, atau laporan periode berjalan.</p>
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
  readOnly?: boolean; halt?: () => Promise<void>; ownershipFailure: (error: unknown) => string | undefined };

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
  const [status, setStatus] = useState(initial
    ? initial.client.device.read().state?.pending ? 'Simpan tertunda. Periksa ulang sebelum melanjutkan.' : 'Saldo contoh terverifikasi.'
    : 'Siapkan saldo contoh.');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(!!initial?.client.device.read().state?.pending);
  const [durable, setDurable] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const localOrigin = !__GT2_DAILY_HOSTED__ && !__GT2_DAILY_REST__ && window.location.hostname === '127.0.0.1';
  const lock = useRef(false);
  const simulateTimeout = useRef(false);
  const afterPending = useRef<() => void>(undefined);

  function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    void action().catch(async error => {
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
      if (changed && !blocked) setNeedsRefresh(true);
      setStatus(blocked ? 'Simpan tertunda. Periksa ulang sebelum melanjutkan.' : changed
        ? 'Versi berubah pada tab lain. Perbarui sesi sebelum mengubah jurnal.'
        : String(error instanceof Error ? error.message : error));
    }).finally(() => { lock.current = false; setBusy(false); });
  }

  async function show(next: Client, loadHistory: boolean) {
    await next.open();
    const opened = pilot ? snapshot(next) : undefined;
    if (loadHistory) {
      if (opened) await loadPilotHistory(next, opened.digest);
      else setEntries(await history(next));
      setEdit(undefined);
      setEntryForm(value => value + 1);
      setRefreshEpoch(value => value + 1);
    }
    setConfirmed(opened ?? snapshot(next));
    setNeedsRefresh(false);
    setStatus('Saldo contoh terverifikasi.');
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
        requestAnimationFrame(() => document.getElementById('report')?.focus());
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
      saveFile('gt2-sintetis-' + part + '.json', raw);
      setStatus(part === 'arsip' ? 'Arsip terverifikasi diunduh.' : 'Bukti terverifikasi diunduh. Simpan terpisah dari arsip.');
    });
  }

  function write(make: (stamp: Stamp) => Intent | Promise<Intent>, accepted?: (intent: Intent) => void) {
    if (!client || !confirmed || pending || needsRefresh || unavailable || initial?.readOnly) return;
    run(async () => {
      const stamp = client.stamp('latihan-' + crypto.randomUUID());
      check(stamp.expectedVersion === confirmed.version, 'Perbarui sesi sebelum mengubah jurnal.');
      const intent = await make(stamp);
      afterPending.current = accepted && (() => accepted(intent));
      const fault = (__GT2_DAILY_HOSTED__ || __GT2_DAILY_REST__ || __GT2_DAILY_CONNECTED__) && simulateTimeout.current ? 'after' : undefined;
      simulateTimeout.current = false;
      const receipt = await client.commit(intent, fault);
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
        if (intent.kind === 'reclassify') {
          setEntries(rows => [...activeEntries([receipt.record]), ...rows.filter(row => row.id !== intent.payload.target.event.id)]);
        }
      }
      setConfirmed(next);
      setStatus('Perubahan terverifikasi.');
    });
  }

  function appendVerifiedHistory(record: RecordEntry, digest: string, checkpoint: string) {
    if (!productFixture || !verifiedHistory || verifiedHistory.hasOlder ||
        verifiedHistory.proofDigest !== record.previous || digest !== checkpoint) return false;
    const records = [...verifiedHistory.records, record];
    setVerifiedHistory({ ...verifiedHistory, records, proofDigest: checkpoint });
    setEntries(activeEntries(records));
    return true;
  }

  function retry() {
    if (!client || initial?.readOnly) return;
    run(async () => {
      let receipt;
      try {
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
    await show(client, true);
  }

  const state = confirmed?.state;
  const reportRecords = verifiedHistory?.hasOlder === false ? verifiedHistory.records : undefined;
  const report = state && projection(state);
  const totals: [string, string][] = report ? [
    ['Saldo tercatat', report.tracked], ['Pemasukan', report.income], ['Pengeluaran', report.expenses],
    ['Biaya', report.fees], ['Selisih', report.difference],
  ] : [];
  const control = (children: ReactNode) => <fieldset disabled={busy || pending || unavailable || needsRefresh}>{children}</fieldset>;
  return <main className={hostedQc ? 'hosted-product-qc' : undefined}>
    <h1>{hostedQc ? 'Latihan harian GT2' : __GT2_DAILY_CONNECTED__ ? 'Jurnal Connected Daily Alpha' : 'Jurnal latihan GT2'}</h1>
    <p>{hostedQc ? 'Gunakan data fiktif. Perubahan hanya ada di tab ini dan hilang saat halaman dimuat ulang.' : __GT2_DAILY_HOSTED__
      ? 'Pratinjau privat untuk latihan. Gunakan angka dan nama fiktif. Sesi direset saat halaman dimuat ulang atau ditutup.'
      : __GT2_DAILY_CONNECTED__
        ? 'Gunakan angka dan nama fiktif pada workbook dummy yang diaktifkan.'
        : __GT2_DAILY_REST__
        ? 'Kandidat REST dummy memakai respons Drive dan Sheets dari fixture lokal. Gunakan angka dan nama fiktif. Sesi berakhir saat halaman dimuat ulang.'
        : 'Gunakan angka dan nama fiktif. Sesi tanpa penyimpanan browser berakhir saat halaman dimuat ulang.'}</p>
    <div className={hostedQc && !!state ? 'qc-status' : undefined}>
      <p role="status">{hostedQc && busy ? 'Sedang memverifikasi…' : status}</p>
      {pending && !initial?.readOnly && <Button onClick={retry} disabled={busy || unavailable}>Periksa ulang simpan</Button>}
    </div>
    {__GT2_DAILY_CONNECTED__ ? <Button onClick={() => run(refreshConnected)} disabled={busy || pending || unavailable}>
      Perbarui checkpoint
    </Button> : null}
    {!state || !report || !client ? !__GT2_DAILY_CONNECTED__ && !pending && <section aria-labelledby="setup"><h2 id="setup">Saldo awal · 1 November 2026</h2>
      {control(<>
      {localOrigin && <p><label className="storage"><input type="checkbox" checked={durable} onChange={event => setDurable(event.target.checked)} />
        Simpan checkpoint latihan di browser ini</label></p>}
      <form onSubmit={setup}>{hostedQc ? <p>Mulai dengan saldo contoh Rp980.000. Gunakan menu Saldo awal untuk mencoba revisi.</p> : <div className="fields">
        <CurrencyInput label="Kas operasional (Rp)" required value={accounts.ops} onValueChange={ops => setAccounts({ ...accounts, ops })} />
        <CurrencyInput label="Dana simpanan (Rp)" required value={accounts.savings} onValueChange={savings => setAccounts({ ...accounts, savings })} />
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
      </>)}</section> : <>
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
            submit={(draft, reason) => write(stamp => edit ? { ...stamp, kind: 'correct', payload: { target: edit.review, replacement: draft, reason } }
              : { ...stamp, kind: 'post', payload: draft }, intent => {
              const id = intent.kind === 'correct' ? transactionEventId(intent.id) : intent.id;
              setEntries(rows => [{ id, draft }, ...rows.filter(row => row.id !== edit?.entry.id)]);
              setEntryForm(value => value + 1);
              setEdit(undefined);
              if (hostedQc) requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#transaction + form input[name="amount"]')?.focus());
            })} />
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
            {!initial?.readOnly && <><Button onClick={() => run(async () => {
              setEdit({ entry, review: await client.review(entry.id) });
              requestAnimationFrame(() => document.querySelector<HTMLElement>('#transaction')?.focus());
            })}>Tinjau untuk koreksi</Button>
            {productFixture && entry.draft.kind !== 'transfer' && <details>
              <summary>Reklasifikasi historis</summary>
              <p>Hanya transaksi ini yang dipetakan ulang. Nominal, rekening, dan aturan untuk transaksi baru tetap.</p>
              {entry.category && <p>Pemetaan tercatat {entry.category.budgetGroup ? budgetGroups[entry.category.budgetGroup] : 'Tanpa pemetaan'}</p>}
              <form onSubmit={event => registrySubmit(event, data => write(async stamp => {
                const group = data.get('group');
                return { ...stamp, kind: 'reclassify', payload: { target: await client.review(entry.id),
                  categoryId: String(data.get('category')), reason: String(data.get('reason')).trim(),
                  ...(group === null || group === 'keep' ? {} : { budgetGroup: group as CategoryStyle['budgetGroup'] }) } };
              }, () => setEdit(current => current?.entry.id === entry.id ? undefined : current)))}>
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
            <form onSubmit={event => registrySubmit(event, data => write(async stamp => ({
              ...stamp, kind: 'cancel',
              payload: { target: await client.review(entry.id), reason: String(data.get('reason')).trim() },
            }), () => {
              setEntries(rows => rows.filter(row => row.id !== entry.id));
              setEdit(current => current?.entry.id === entry.id ? undefined : current);
            }))}>
              <Input name="reason" label="Alasan pembatalan" required maxLength={120} />
              <Button type="submit">Batalkan transaksi</Button>
            </form></>}
          </details>)}
          {productFixture && reportRecords?.some(row => row.intent.kind === 'reclassify') && <details>
            <summary>Jejak reklasifikasi historis</summary>
            <ul>{reportRecords.map(({ intent, transaction }) => intent.kind === 'reclassify' && transaction
              ? <li key={intent.id}>{intent.recordedAt.slice(0, 10)} · {transaction.details.category.name} · {intent.payload.reason}</li> : null)}</ul>
          </details>}
        </section>
        {!initial?.readOnly && <>
          <Accounts state={state} write={write} />
          <Categories state={state} write={write} />
          <Payday key={refreshEpoch} state={state} write={write} />
        </>}
        {pilot && <>
          {!initial?.readOnly && <PilotCash state={state} write={write} records={reportRecords} version={confirmed.version} productFixture={productFixture} />}
          <PilotReports state={state} write={write} records={reportRecords} readOnly={initial?.readOnly} productFixture={productFixture}
            load={() => run(() => loadPilotHistory(client, confirmed.digest, verifiedHistory?.hasOlder ? verifiedHistory : undefined, true))} />
        </>}
      </>)}
    </>}
    <p className="limits">{pilot
      ? 'Pilot mencakup satu pencairan per utang. ' +
        (productFixture ? 'Histori prabaseline menggunakan rujukan fiktif dan tidak diposting ulang ke kas. ' :
          'Koreksi cicilan, histori prabaseline, dan transfer dengan penerimaan Rp0 belum tersedia. ')
      : 'Anggaran, utang, penyesuaian saldo, dan transfer dengan nominal kirim dan terima berbeda belum tersedia. '}{__GT2_DAILY_CONNECTED__ ? 'Perubahan dibatasi pada workbook dummy sesi ini.' : 'Seluruh perubahan disimulasikan dalam sesi ini.'}</p>
  </main>;
}

if (__GT2_DAILY_CONNECTED__) {
  void import('../layout4-connected/app').then(({ connectedApp }) => {
    createRoot(document.getElementById('root')!).render(connectedApp(App, history, async client => {
      const pilotHistory = await nextHistory(client);
      return { pilotHistory, entries: activeEntries(pilotHistory.records) };
    }));
  });
} else {
  createRoot(document.getElementById('root')!).render(<App />);
}

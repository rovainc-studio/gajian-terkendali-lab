import { applyFinanceOperation, projectAdjustmentLedger, reviewDebtPayment } from '../../engineering/m3_1-native/adjustment-engine';
import type { RepaymentSplit } from '../../engineering/m3_1-native/adjustment-engine';
import { markCommittedHistory } from '../../engineering/m3_1-native/baseline';
import { parseBusinessDate, resolveBusinessDate } from '../../engineering/m3_1-native/business-date';
import { debtPosition, enforcePrincipal, splitDebit, validateDebt } from '../../engineering/m3_1-native/debt-plan';
import type { Debt, DueLink, PriorPayment } from '../../engineering/m3_1-native/debt-plan';
import { isOpaqueId } from '../../engineering/m3_1-native/finance-validation';
import type { LedgerEvent } from '../../engineering/m3_1-native/ledger-events';
import { replayOperationAudit } from '../../engineering/m3_1-native/operation-audit';
import { allocate, basisFor, budgetTotals, cycleActual, cycleAt, requireIdr } from '../../engineering/m3_1-native/payday-plan';
import type { BudgetPlan, BudgetPreset, BudgetShares, PaydayRule } from '../../engineering/m3_1-native/payday-plan';
import { keys, validId } from '../native-preview/alpha/incremental/model';
import { canonicalJson, check } from '../native-preview/alpha/archive';
import { PreviewController, hydrateConnectedPreview } from '../native-preview/controller';
import type { PreviewSnapshot, TransactionDraft } from '../native-preview/controller';
import { replayNative } from './native-intent';
import type { NativeCommand } from './native-intent';

export const today = '2026-01-02';
const clock = () => new Date(today + 'T02:00:00.000Z');
export const recordedAt = clock().toISOString();
export const actorId = 'aktor-sintetis';
export const mockVersionLimit = 64;
export type Workspace = Readonly<{
  native: PreviewSnapshot; payday: readonly PaydayRule[]; estimate: string | null;
  estimateHistory: readonly Readonly<{ version: number; from: string; amount: string | null }>[];
  plans: readonly BudgetPlan[]; debts: readonly Debt[]; prior: readonly PriorPayment[]; links: readonly DueLink[];
}>;

export type Action =
  | { kind: 'native'; command: NativeCommand }
  | { kind: 'cycle'; day: number; estimate: string | null }
  | { kind: 'budget'; includeExtra: boolean; preset: BudgetPreset | 'manual'; shares?: BudgetShares; overageAcknowledged?: true }
  | { kind: 'register'; debt: Debt }
  | { kind: 'visibility'; debtId: string }
  | { kind: 'remove'; debtId: string }
  | { kind: 'history'; payment: PriorPayment }
  | { kind: 'disburse'; debtId: string; account: string; date: string; gross: string; net: string; fee: string }
  | { kind: 'pay'; debtId: string; account: string; date: string; debit: string; due: string | null; split: RepaymentSplit | null }
  | { kind: 'link'; debtId: string; paymentId: string; due: string | null }
  | { kind: 'allocate'; debtId: string; paymentId: string; split: RepaymentSplit; reason: string };

export function exampleDisbursement(debt: Debt) {
  const fee = requireIdr(debt.principal) > 20000n ? 20000n : 0n;
  return { gross: debt.principal, net: (BigInt(debt.principal) - fee).toString(), fee: fee.toString() };
}

export function controllerFor(snapshot: PreviewSnapshot, time = recordedAt) {
  return hydrateConnectedPreview(snapshot, 'v050-dummy', () => new Date(time));
}

export function effective(snapshot: PreviewSnapshot) {
  const result = replayOperationAudit(snapshot);
  check(result.ok, 'Histori ledger tidak dapat diverifikasi.');
  return [...result.value.replay.events.values()];
}

export function planningFacts(state: Workspace, start?: string) {
  const cycle = cycleAt(start ?? state.native.today, state.payday);
  const projection = projectAdjustmentLedger(state.native);
  const baseline = state.native.baseline;
  const metadata = new Map([...state.native.transactionDetails].map(([id, row]) => [id, {
    incomeCategory: row.category.id, expenseGroup: row.category.budgetGroup, feeGroup: row.feeCategory?.budgetGroup,
  }]));
  const events = effective(state.native);
  const actual = cycleActual({ cycle, baseline: baseline.date, asOf: state.native.today,
    complete: projection.ok && projection.value.cashStatus === 'confirmed' && state.native.historyCoverage === 'complete',
    events, metadata,
    accountTypes: new Map(state.native.accounts.map(account => [account.id, account.type])),
  });
  return { cycle, actual, events, projection, plan: state.plans.filter(plan => plan.start === cycle.start).at(-1) };
}

function appendCash(snapshot: PreviewSnapshot, event: LedgerEvent) {
  let baseline = snapshot.baseline;
  if (baseline.status === 'confirmed') {
    const locked = markCommittedHistory(baseline, { id: event.id, status: 'posted' });
    check(locked.ok, 'Pengunci histori tidak dapat diperbarui.');
    baseline = locked.value;
  }
  return { ...snapshot, baseline, events: [...snapshot.events, event] };
}

export function applyDraft(state: Workspace, action: Action, id: string, stamp = { actorId, recordedAt }): Workspace {
  validateAction(action);
  check(validId(id), 'ID operasi tidak sah.');
  const businessDay = resolveBusinessDate(stamp.recordedAt);
  check(businessDay.ok && businessDay.value >= state.native.today, 'Tanggal operasi tidak sah.');
  const source = { ...state.native, today: businessDay.value };
  const version = source.version + 1;
  check(version < mockVersionLimit, 'Batas 64 versi dummy tercapai. Reset data contoh untuk melanjutkan.');
  const events = effective(source);
  let next = state;
  const lookup = (debtId: string) => {
    const debt = state.debts.find(row => row.id === debtId && !row.removed);
    check(debt, 'Utang tidak tersedia.');
    return debt;
  };
  const verifyPaymentDate = (date: string, debt: Debt) => {
    check(parseBusinessDate(date).ok && date >= source.baseline.date && date >= debt.openedOn && date <= source.today,
      'Tanggal kas harus berada dalam cakupan saldo awal dan pembukaan utang.');
  };
  switch (action.kind) {
    case 'native': {
      check(action.command.id === id, 'ID intent Native tidak cocok.');
      next = { ...state, native: replayNative(controllerFor(source, stamp.recordedAt), action.command) };
      break;
    }
    case 'cycle': {
      if (action.estimate !== null) requireIdr(action.estimate, 'positive');
      check(Number.isInteger(action.day) && action.day >= 1 && action.day <= 31, 'Hari gajian tidak sah.');
      const active = state.payday.filter(rule => rule.from <= source.today);
      const from = active.length ? cycleAt(source.today, state.payday).end : source.baseline.date;
      next = { ...state, estimate: action.estimate,
        estimateHistory: [...state.estimateHistory, { version, from: source.today, amount: action.estimate }],
        payday: active.at(-1)?.day === action.day ? active : [...active, { from, day: action.day }] };
      break;
    }
    case 'budget': {
      const { cycle, actual } = planningFacts({ ...state, native: source });
      const basis = basisFor(actual, state.estimate, action.includeExtra);
      check(basis.total, 'Basis pemasukan belum tersedia.');
      const shares = action.preset === 'manual' ? action.shares : allocate(basis.total, action.preset);
      check(shares?.length === 3, 'Isi ketiga alokasi rencana.');
      for (const value of shares) requireIdr(value);
      const { deficit } = budgetTotals(basis.total, shares);
      check(deficit === null ? action.overageAcknowledged === undefined : action.preset === 'manual' && action.overageAcknowledged === true,
        'Konfirmasi defisit untuk menyimpan rencana manual contoh.');
      const plan: BudgetPlan = { start: cycle.start, version, overageAcknowledged: deficit !== null,
        includeExtra: action.includeExtra, basis, preset: action.preset, shares };
      next = { ...state, plans: [...state.plans, plan] };
      break;
    }
    case 'register': {
      const debt = action.debt;
      validateDebt(debt);
      check(validId(debt.id) && debt.openedOn <= source.today && !state.debts.some(row => row.id === debt.id),
        'Identitas atau tanggal registrasi tidak sah.');
      next = { ...state, debts: [...state.debts, debt], native: appendCash(source, {
        kind: 'debt_registration', id, debtId: debt.id, date: debt.openedOn, obligation: debt.principal, status: 'posted',
      }) };
      break;
    }
    case 'visibility':
    case 'remove': {
      const debt = lookup(action.debtId);
      if (action.kind === 'remove') {
        check(!source.events.some(event => event.kind !== 'debt_registration' && 'debtId' in event && event.debtId === debt.id) &&
          !state.prior.some(payment => payment.debtId === debt.id), 'Utang masih dirujuk histori dan tidak bisa dihapus.');
      }
      next = { ...state, debts: state.debts.map(row => row.id !== debt.id ? row :
        action.kind === 'visibility' ? { ...row, hidden: !row.hidden } : { ...row, removed: true }) };
      break;
    }
    case 'history': {
      const payment = action.payment;
      const debt = lookup(payment.debtId);
      const debit = requireIdr(payment.debit, 'positive');
      check(parseBusinessDate(payment.date).ok && payment.date < source.baseline.date && payment.date >= debt.openedOn &&
        validId(payment.id) && !events.some(event => event.id === payment.id) && !state.prior.some(row => row.id === payment.id) &&
        (!payment.split || splitDebit(payment.split) === debit), 'Bukti pembayaran prabaseline tidak sah.');
      next = { ...state, prior: [...state.prior, payment] };
      break;
    }
    case 'disburse': {
      const debt = lookup(action.debtId);
      verifyPaymentDate(action.date, debt);
      check(action.gross === debt.principal, 'Satu pencairan contoh harus mencakup pokok terdaftar.');
      check(!source.events.some(event => event.kind === 'disbursement' && event.debtId === debt.id && event.status === 'posted'),
        'Pencairan untuk utang ini sudah dicatat.');
      next = { ...state, native: appendCash(source, {
        kind: 'disbursement', id, debtId: debt.id, account: action.account, date: action.date,
        gross: action.gross, observedNet: action.net, withheldFee: action.fee, status: 'posted',
      }) };
      break;
    }
    case 'pay': {
      const debt = lookup(action.debtId);
      verifyPaymentDate(action.date, debt);
      const debit = requireIdr(action.debit, 'positive');
      if (action.split) {
        check(splitDebit(action.split) === debit, 'Pokok dan biaya harus tepat sebesar debit aktual.');
        enforcePrincipal(debt, events, state.prior, source.today, action.split);
      }
      if (action.due) check(debtPosition(debt, events, state.prior, state.links, source.today).scheduled
        .some(slot => slot.due === action.due), 'Jadwal yang dipilih tidak berlaku.');
      next = { ...state, links: action.due ? [...state.links, { paymentId: id, due: action.due }] : state.links,
        native: appendCash(source, { kind: 'observed_repayment', id, debtId: debt.id,
          account: action.account, date: action.date, observedDebit: action.debit, status: 'posted',
          ...(action.split ? { allocation: { ...action.split, paymentId: id, debtId: debt.id } } : {}),
        }) };
      break;
    }
    case 'link': {
      const debt = lookup(action.debtId);
      const position = debtPosition(debt, events, state.prior, state.links, source.today);
      check([...position.effective, ...position.prior].some(row => row.id === action.paymentId) &&
        (action.due === null || position.scheduled.some(slot => slot.due === action.due)), 'Pembayaran atau jadwal tidak cocok.');
      const old = state.links.find(link => link.paymentId === action.paymentId)?.due ?? null;
      check(old !== action.due, 'Tautan jadwal sama dengan catatan sebelumnya.');
      next = { ...state, links: [...state.links.filter(link => link.paymentId !== action.paymentId),
        ...(action.due ? [{ paymentId: action.paymentId, due: action.due }] : [])] };
      break;
    }
    case 'allocate': {
      const debt = lookup(action.debtId);
      const review = reviewDebtPayment(source, action.paymentId, debt.id);
      check(review.ok, 'Pembayaran tidak dapat ditinjau.');
      enforcePrincipal(debt, events, state.prior, source.today, action.split, action.paymentId);
      const result = applyFinanceOperation(source, {
        operationId: id, ...stamp, expectedVersion: source.version, reason: action.reason,
        payload: { kind: 'confirm_allocation', payment: review.value.payment, allocation: action.split },
      });
      check(result.ok && result.value.status === 'applied', 'Pembagian tidak cocok dengan debit asli atau sudah sama.');
      next = { ...state, native: { ...source, ...result.value.snapshot } };
      break;
    }
    default: throw new Error('Jenis catatan mock tidak dikenal.');
  }
  const newEvents = next.native.events.slice(source.events.length);
  check(newEvents.every(event => !state.prior.some(row => row.id === event.id)), 'ID bukti historis bertabrakan dengan transaksi.');
  const native = { ...next.native, today: source.today, version };
  const ledger = projectAdjustmentLedger(native);
  check(ledger.ok && ledger.value.cashStatus === 'confirmed' && ledger.value.reconciliation.difference === '0',
    'Rekonsiliasi gagal. Perubahan tidak disimpan.');
  return { ...next, native };
}

function validateAction(action: Action) {
  const split = (value: unknown) => keys(value, ['principal', 'interest', 'admin', 'penalty']);
  const fields = (names: string[]) => check(keys(action, ['kind', ...names]), 'Struktur intent lokal tidak sah.');
  switch (action.kind) {
    case 'native': fields(['command']); break;
    case 'cycle': fields(['day', 'estimate']); break;
    case 'budget':
      fields(['preset', 'includeExtra', ...(action.preset === 'manual' ? ['shares'] : []),
        ...(action.overageAcknowledged === undefined ? [] : ['overageAcknowledged'])]);
      check(typeof action.includeExtra === 'boolean' && ['manual', '50/30/20', '60/25/15', '70/20/10'].includes(action.preset) &&
        (action.preset !== 'manual' || Array.isArray(action.shares)), 'Jenis anggaran tidak sah.');
      break;
    case 'register':
      fields(['debt']);
      check(keys(action.debt, ['id', 'name', 'openedOn', 'principal', 'hidden', 'firstDue', 'installments', 'monthly']) &&
        typeof action.debt.hidden === 'boolean' && typeof action.debt.name === 'string' &&
        action.debt.name.length <= 60 && action.debt.name.trim() === action.debt.name, 'Registrasi utang tidak sah.');
      break;
    case 'visibility':
    case 'remove': fields(['debtId']); break;
    case 'history':
      fields(['payment']);
      check(keys(action.payment, ['id', 'debtId', 'date', 'debit', 'split']) &&
        (action.payment.split === null || split(action.payment.split)), 'Bukti historis tidak sah.');
      break;
    case 'disburse': fields(['debtId', 'account', 'date', 'gross', 'net', 'fee']); break;
    case 'pay':
      fields(['debtId', 'account', 'date', 'debit', 'due', 'split']);
      check((action.due === null || parseBusinessDate(action.due).ok) &&
        (action.split === null || split(action.split)), 'Rincian pembayaran tidak sah.');
      break;
    case 'link': fields(['debtId', 'paymentId', 'due']); break;
    case 'allocate':
      fields(['debtId', 'paymentId', 'split', 'reason']);
      check(split(action.split), 'Pembagian pembayaran tidak sah.');
      break;
    default: throw new Error('Intent lokal tidak dikenal.');
  }
}

type LogRow = { version: number; prev: string; id: string; action: Action; digest: string };
export async function fingerprint(payload: unknown) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(payload)));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export class MockNotebook {
  private rows: LogRow[] = [];
  private readonly base: Workspace;
  private current: Workspace;
  constructor(base = exampleWorkspace()) {
    this.base = structuredClone(base);
    this.current = structuredClone(base);
  }
  read() { return structuredClone(this.current); }

  async commit(expected: number, action: Action, id = action.kind === 'native' ? action.command.id : 'review-' + crypto.randomUUID()) {
    check(isOpaqueId(id) && !this.rows.some(row => row.id === id) && this.current.native.version === expected,
      'Versi atau ID berubah. Buka kembali sebelum menulis.');
    const captured = structuredClone(action);
    const next = applyDraft(this.current, captured, id);
    const prev = this.rows.at(-1)?.digest ?? '';
    const body = { version: next.native.version, prev, id, action: captured };
    const digest = await fingerprint(body);
    check(this.current.native.version === expected && (this.rows.at(-1)?.digest ?? '') === prev,
      'Versi mock berubah. Buka kembali sebelum menulis.');
    this.rows.push({ ...body, digest });
    this.current = next;
    return this.read();
  }

  export() { return canonicalJson({ format: 'gt2-v050-mock', rows: this.rows }); }

  async recover(raw: string) {
    const accepted = this.rows.at(-1)?.digest ?? '';
    const version = this.current.native.version;
    const parsed = JSON.parse(raw) as { format?: string; rows?: LogRow[] };
    check(parsed.format === 'gt2-v050-mock' && Array.isArray(parsed.rows) && canonicalJson(parsed) === raw,
      'Cadangan mock tidak sah.');
    let result = structuredClone(this.base);
    let prev = '';
    const ids = new Set<string>();
    for (const { digest, ...body } of parsed.rows) {
      check(body.prev === prev && body.version === result.native.version + 1 && isOpaqueId(body.id) &&
        !ids.has(body.id) && digest === await fingerprint(body), 'Rantai cadangan berubah atau tidak lengkap.');
      ids.add(body.id);
      result = applyDraft(result, body.action, body.id);
      prev = digest;
    }
    check(prev === accepted && result.native.version === version && version === this.current.native.version &&
      accepted === (this.rows.at(-1)?.digest ?? ''), 'Cadangan lebih lama atau berubah saat dibaca.');
    this.current = result;
    return this.read();
  }
}

export function exampleFixture() {
  const c = new PreviewController(clock);
  let id = 0;
  c.newId = () => 'contoh-' + ++id;
  c.setSetupDate('2025-10-25');
  check(c.addAccount('Tabungan', 'savings').ok, 'Fixture rekening gagal.');
  const savings = c.setup.accounts[1].id;
  c.setOpening('rekening-awal', '350000');
  c.setOpening(savings, '1800000');
  check(c.confirmSetup(0).ok, 'Fixture saldo awal gagal.');
  for (const [category, group] of [['expense-food', 'needs'], ['expense-household', 'needs'],
    ['expense-transport', 'needs'], ['expense-entertainment', 'wants'], ['expense-shopping', 'wants']] as const) {
    const current = c.snapshot.categories.find(row => row.id === category);
    if (current) check(c.manageCategory({ action: 'edit', id: category, style: { ...current, budgetGroup: group },
      expectedVersion: c.snapshot.version }).ok, 'Fixture kategori gagal.');
  }
  function post(part: Partial<TransactionDraft> = {}) {
    const draft: TransactionDraft = { kind: 'income', date: '2025-12-25', account: 'rekening-awal', destination: '',
      amount: '6200000', fee: '', categoryId: 'income-salary', note: '', ...part };
    check(c.post({ id: c.newId(), expectedVersion: c.snapshot.version, draft }).ok, 'Fixture transaksi gagal.');
  }
  post();
  post({ date: '2025-12-27', amount: '450000', categoryId: 'income-freelance', note: 'Proyek ilustrasi contoh' });
  post({ kind: 'expense', date: '2025-12-27', amount: '1320000', categoryId: 'expense-household', note: 'Kebutuhan rumah' });
  post({ kind: 'expense', date: '2025-12-30', amount: '325000', categoryId: 'expense-food', note: 'Belanja mingguan' });
  post({ kind: 'expense', date: '2026-01-01', amount: '160000', categoryId: 'expense-shopping', note: 'Keperluan akhir pekan' });
  post({ kind: 'expense', date: today, amount: '115000', categoryId: 'expense-food', note: 'Belanja dapur' });
  post({ kind: 'transfer', date: today, amount: '800000', categoryId: 'transfer-internal', destination: savings, fee: '2500', note: 'Setor tabungan' });
  const debt: Debt = { id: 'laptop', name: 'Laptop kerja', openedOn: '2025-09-30', principal: '4800000',
    hidden: false, firstDue: '2025-12-31', installments: 6, monthly: '560000' };
  const actions: readonly [string, Action][] = [
    ['fixture-cycle', { kind: 'cycle', day: 25, estimate: '5800000' }],
    ['fixture-registration', { kind: 'register', debt }],
    ['fixture-history', { kind: 'history', payment: { id: 'fixture-before-baseline', debtId: debt.id, date: '2025-10-10',
      debit: '1050000', split: { principal: '1000000', interest: '50000', admin: '0', penalty: '0' } } }],
    ['fixture-payment', { kind: 'pay', debtId: debt.id, account: 'rekening-awal', date: '2025-12-31', debit: '580000',
      due: '2025-12-31', split: { principal: '500000', interest: '60000', admin: '20000', penalty: '0' } }],
    ['fixture-bicycle', { kind: 'register', debt: { id: 'sepeda', name: 'Sepeda harian', openedOn: '2025-12-10',
      principal: '1200000', hidden: true, firstDue: '2026-01-12', installments: 4, monthly: '300000' } }],
    ['fixture-budget', { kind: 'budget', includeExtra: false, preset: '60/25/15' }],
  ];
  return { native: c.snapshot, revisions: c.exportArchive().revisions, actions };
}

export function workspaceAtBaseline(native: PreviewSnapshot): Workspace {
  return { native, payday: [], estimate: null, estimateHistory: [], plans: [], debts: [], prior: [], links: [] };
}

export function exampleWorkspace(): Workspace {
  const { native, actions } = exampleFixture();
  return actions.reduce((state, [id, action]) => applyDraft(state, action, id), workspaceAtBaseline(native));
}

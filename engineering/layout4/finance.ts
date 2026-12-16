import { archiveAccount, renameAccount, restoreAccount, setAccountVisibility } from '../m3_1-native/account-registry';
import type { Account, AccountType } from '../m3_1-native/account-registry';
import { markCommittedHistory, openAccountAfterBaseline, reviseOpeningBalance } from '../m3_1-native/baseline';
import type { ConfirmedBaseline } from '../m3_1-native/baseline';
import { addCalendarDays, classifyDateCoverage, resolveBusinessDate } from '../m3_1-native/business-date';
import { accountPostings, classifyFlows, validateLedgerEvent } from '../m3_1-native/ledger-events';
import type { LedgerEvent, OrdinaryTransaction, PostedTransaction } from '../m3_1-native/ledger-events';
import { parseIdr } from '../m3_1-native/money';
import { applyAuditPayload, canonicalOperation, operationDate, transactionEventId } from '../m3_1-native/operation-audit';
import type { OperationAuditEntry, TransactionChange } from '../m3_1-native/operation-audit';
import { cycleAt, requireIdr } from '../m3_1-native/payday-plan';
import type { PaydayRule } from '../m3_1-native/payday-plan';
import { ADMIN_CATEGORY, applyCategoryCommand, budgetGroups, initialCategories } from '../../src/native-preview/categories';
import type { Category, CategoryCommand, CategoryStyle } from '../../src/native-preview/categories';
import type { AccountCommand, TransactionDetails } from '../../src/native-preview/controller';
import type { Intent as NativeIntent } from '../../src/native-preview/alpha/incremental/model';
import { replay } from '../../src/native-preview/alpha/incremental/replay';
import { balance, updateTimeline, verifiedAccountDay } from './timeline';
import type { Delta, Timeline } from './timeline';
import { isPilotIntent, planPilot } from './pilot-finance';
import type { Payment, PilotIntent, PilotState } from './pilot-finance';
import { Cells, check, encodeEqual, keys, validDigest, validId } from './wire';

type BaselinePayload = Extract<NativeIntent, { kind: 'baseline' }>['payload'];
export type Setup = Readonly<{ id: string; actorId: string; recordedAt: string; opening: BaselinePayload }>;
export type Stamp = Readonly<{ id: string; actorId: string; recordedAt: string; expectedVersion: number }>;
export type Draft = Readonly<{
  kind: 'income' | 'expense' | 'transfer'; date: string; account: string; amount: string; categoryId: string; note: string;
  fee?: string; destination?: string; received?: string; observedDebit?: string;
  budgetGroup?: CategoryStyle['budgetGroup'];
}>;
export type Review = Readonly<{ version: number; entry: string; originalId: string; event: PostedTransaction }>;
export type Intent = Stamp & (
  | Readonly<{ kind: 'post'; payload: Draft }>
  | Readonly<{ kind: 'correct'; payload: { target: Review; replacement: Draft; reason: string } }>
  | Readonly<{ kind: 'cancel'; payload: { target: Review; reason: string } }>
  | Readonly<{ kind: 'reclassify'; payload: { target: Review; categoryId: string; budgetGroup?: CategoryStyle['budgetGroup']; reason: string } }>
  | Readonly<{ kind: 'opening-revise'; payload: { accountId: string; amount: string; reason: string } }>
  | Readonly<{ kind: 'historical'; payload: { draft: Draft; source: string } }>
  | Readonly<{ kind: 'account'; payload: (AccountCommand | { kind: 'archive' | 'restore'; id: string; expectedVersion: number }) & { accountId: string } }>
  | Readonly<{ kind: 'category'; payload: CategoryCommand & { categoryId: string } }>
  | Readonly<{ kind: 'cycle'; payload: { day: number; estimate: string | null } }>
) | PilotIntent;

type AccountFact = Pick<Account, 'id' | 'label' | 'type' | 'openedOn'>;
export type Transaction = Readonly<{
  event: PostedTransaction; details: TransactionDetails; accounts: readonly AccountFact[];
}>;
export type RecordEntry = Readonly<{
  version: number; previous: string; segment: number; intent: Intent;
  transaction: Transaction | null; audit: OperationAuditEntry | null; movement?: LedgerEvent; reclassified?: Payment;
  historical?: Omit<Transaction, 'event'> & { event: OrdinaryTransaction & { status: 'imported' } };
  priorPayment?: Payment;
}>;
export type State = Readonly<{
  recordedAt: string; today: string; accounts: readonly Account[]; baseline: ConfirmedBaseline;
  categories: readonly Category[]; roots: Timeline; opening: string;
  income: string; expenses: string; fees: string; count: number;
  payday: readonly PaydayRule[]; estimate: string | null; pilot?: PilotState; transferUnclassified?: string;
}>;

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }) {
  check(result.ok, 'Aturan finansial Layout 4: ' + (!result.ok ? result.error.code : ''));
  return result.value;
}

const accountSeries = (id: string) => 'a:' + id;
const typeSeries = (type: AccountType) => 'type:' + type;
const TRACKED = 'tracked';

function forPosting(accounts: readonly Account[], accountId: string, on: string, amount: bigint): Delta[] {
  const account = accounts.find(row => row.id === accountId);
  check(account, 'Rekening posting tidak tersedia.');
  return [accountSeries(accountId), typeSeries(account.type), TRACKED].map(series => ({ series, on, amount }));
}

export function stampDay(stamp: Pick<Stamp, 'id' | 'actorId' | 'recordedAt'>) {
  check(validId(stamp.id) && validId(stamp.actorId) && typeof stamp.recordedAt === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(stamp.recordedAt), 'Identitas atau jam operasi tidak sah.');
  return value(resolveBusinessDate(stamp.recordedAt));
}

const auditText = (value: unknown) => typeof value === 'string' && value.length > 0 &&
  value.length <= 120 && value.trim() === value;

export function initialState(setup: Setup) {
  check(keys(setup, ['id', 'actorId', 'recordedAt', 'opening']) && setup.id !== 'genesis', 'Setup Layout 4 tidak sah.');
  const { id, actorId, recordedAt, opening } = setup;
  stampDay(setup);
  const base = replay([
    { version: 0, previousDigest: null, digest: '', intent: {
      id: 'genesis', actorId, recordedAt, kind: 'genesis', payload: { categories: initialCategories },
    } },
    { version: 1, previousDigest: '', digest: '', intent: { id, actorId, recordedAt, kind: 'baseline', payload: opening } },
  ]).snapshot;
  check(base.baseline.status === 'confirmed', 'Saldo awal Layout 4 belum terkonfirmasi.');
  const deltas = base.baseline.confirmation.balances.flatMap(row =>
    forPosting(base.accounts, row.accountId, base.baseline.date, BigInt(row.amount)));
  return { deltas, state: { recordedAt, today: base.today, accounts: base.accounts, baseline: base.baseline, categories: base.categories,
    roots: {}, opening: String(deltas.filter(row => row.series === TRACKED).reduce((sum, row) => sum + row.amount, 0n)),
    income: '0', expenses: '0', fees: '0', count: 0, payday: [], estimate: null } satisfies State };
}

function draftEvent(draft: Draft, id: string): PostedTransaction {
  const base = ['kind', 'date', 'account', 'amount', 'categoryId', 'note'];
  check(draft && validId(id) && (draft.kind === 'income' || draft.kind === 'expense' || draft.kind === 'transfer') &&
    keys(draft, draft.kind === 'income' ? base : draft.kind === 'expense' ? [...base, 'fee', ...(draft.budgetGroup === undefined ? [] : ['budgetGroup'])] : [...base, 'fee', 'destination', ...(draft.received === undefined ? [] : ['received']),
      ...(draft.observedDebit === undefined ? [] : ['observedDebit'])]) &&
    (draft.budgetGroup === undefined || draft.kind === 'expense' && typeof draft.budgetGroup === 'string' &&
      (draft.budgetGroup === '' || Object.hasOwn(budgetGroups, draft.budgetGroup))) &&
    validId(draft.account) && validId(draft.categoryId) && typeof draft.note === 'string' &&
    draft.note.length <= 120 && draft.note.trim() === draft.note, 'Draf transaksi Layout 4 tidak sah.');
  value(parseIdr(draft.amount, 'positive'));
  const head = { id, date: draft.date, account: draft.account, status: 'posted' } as const;
  if (draft.kind === 'income') return { ...head, kind: 'income', amount: draft.amount };
  check(typeof draft.fee === 'string' && parseIdr(draft.fee, 'nonnegative').ok, 'Biaya transaksi tidak sah.');
  if (draft.kind === 'expense') return { ...head, kind: 'expense', amount: draft.amount, fee: draft.fee };
  check(validId(draft.destination), 'Rekening tujuan tidak sah.');
  if (draft.received === '0') {
    check(draft.fee === '0' && parseIdr(draft.observedDebit, 'positive').ok, 'Tinjau debit aktual untuk transfer yang diterima Rp0.');
    return { ...head, kind: 'transfer', sent: draft.amount, received: '0', fee: '0', destination: draft.destination,
      observedDebit: draft.observedDebit };
  }
  check(draft.observedDebit === undefined, 'Debit pengamatan hanya untuk tinjauan penerimaan Rp0.');
  return { ...head, kind: 'transfer', sent: draft.amount, received: draft.received === undefined ? draft.amount : String(value(parseIdr(draft.received, 'positive'))), fee: draft.fee, destination: draft.destination };
}

function validateIntent(intent: Intent, expectedVersion: number) {
  check(keys(intent, ['id', 'actorId', 'recordedAt', 'expectedVersion', 'kind', 'payload']) &&
    intent.expectedVersion === expectedVersion && (isPilotIntent(intent) ||
      ['post', 'correct', 'cancel', 'account', 'category', 'cycle', 'opening-revise', 'historical', 'reclassify'].includes(intent.kind)),
  'Jenis intent Layout 4 tidak tersedia atau versi sudah usang.');
  if (intent.kind === 'correct' || intent.kind === 'cancel' || intent.kind === 'reclassify') {
    const p = intent.payload;
    check(keys(p, intent.kind === 'correct' ? ['target', 'reason', 'replacement'] : intent.kind === 'reclassify'
      ? ['target', 'reason', 'categoryId', ...('budgetGroup' in p ? ['budgetGroup'] : [])] : ['target', 'reason']) &&
      keys(p.target, ['version', 'entry', 'originalId', 'event']) && Number.isSafeInteger(p.target.version) &&
      p.target.version > 0 && p.target.version <= expectedVersion && validDigest(p.target.entry) &&
      validId(p.target.originalId) && validId(p.target.event?.id) && auditText(p.reason), 'Tinjauan koreksi tidak sah.');
  }
  return stampDay(intent);
}

export function planFinance(state: State, intent: Intent, version: number) {
  const today = validateIntent(intent, version);
  check(intent.recordedAt >= state.recordedAt, 'Jam operasi mundur.');
  const target = intent.kind === 'correct' || intent.kind === 'cancel' || intent.kind === 'reclassify' ? intent.payload.target : undefined;
  const replacement = intent.kind === 'post' ? draftEvent(intent.payload, intent.id)
    : intent.kind === 'correct' ? draftEvent(intent.payload.replacement, transactionEventId(intent.id))
    : intent.kind === 'reclassify' ? { ...intent.payload.target.event, id: transactionEventId(intent.id) } : undefined;
  const pilot = isPilotIntent(intent) ? planPilot(state, intent, today) : undefined;
  const opening = intent.kind === 'opening-revise' ? planOpeningRevision(state, intent, today) : undefined;
  const deltas = new Map((opening?.deltas ?? []).map(row => [row.series + '/' + row.on, row]));
  function include(event: LedgerEvent | undefined, sign: bigint) {
    if (!event) return;
    check(value(classifyDateCoverage(event.date, state.baseline.date, today)) === 'covered', 'Tanggal transaksi di luar histori terkonfirmasi.');
    const issue = validateLedgerEvent(event, new Map(state.accounts.map(row => [row.id, row])), today);
    check(!issue, 'Aturan transaksi: ' + issue?.code);
    for (const { accountId, delta } of accountPostings(event)) for (const part of forPosting(state.accounts, accountId, event.date, delta * sign)) {
      const key = part.series + '/' + part.on;
      deltas.set(key, { ...part, amount: (deltas.get(key)?.amount ?? 0n) + part.amount });
    }
  }
  if (intent.kind !== 'reclassify') {
    include(target?.event, -1n);
    include(replacement, 1n);
  }
  include(pilot?.reverse, -1n);
  include(pilot?.movement, 1n);
  if (replacement?.kind === 'transfer' && replacement.received === '0' && intent.kind !== 'reclassify') {
    // Keep the destination's dated reference without recording a credit.
    const series = accountSeries(replacement.destination);
    const key = series + '/' + replacement.date;
    deltas.set(key, { series, on: replacement.date, amount: deltas.get(key)?.amount ?? 0n, activity: true });
  }
  const archiveProbe = intent.kind === 'account' && intent.payload.kind === 'archive'
    ? { series: accountSeries(intent.payload.accountId), on: today, amount: 0n } : undefined;
  if (deltas.size) {
    for (const account of state.accounts) {
      if (!account.statusChanges.some(status => status.status === 'archived')) continue;
      const changes = [...deltas.values()].filter(delta => delta.series === accountSeries(account.id));
      if (!changes.length) continue;
      for (const status of account.statusChanges) {
        if (status.status !== 'archived') continue;
        const effect = changes.filter(delta => delta.on < status.effectiveOn).reduce((sum, delta) => sum + delta.amount, 0n);
        check(effect === 0n, 'Perubahan akan membatalkan saldo Rp0 yang menjadi bukti arsip rekening.');
      }
    }
  }
  return { today, target, replacement, pilot, opening, archiveProbe, deltas: [...deltas.values()].filter(row => row.amount !== 0n || row.activity) };
}

function planOpeningRevision(state: State, intent: Extract<Intent, { kind: 'opening-revise' }>, today: string) {
  const { accountId, amount, reason } = intent.payload;
  check(keys(intent.payload, ['accountId', 'amount', 'reason']) && auditText(reason), 'Alasan revisi saldo awal diperlukan.');
  check(state.baseline.firstCommittedHistory === null, 'Saldo awal terkunci sejak histori finansial pertama.');
  // firstCommittedHistory is an authenticated, monotonic lock maintained by every financial posting.
  const baseline = value(reviseOpeningBalance(state.accounts, state.baseline, {
    operationId: intent.id, actorId: intent.actorId, recordedAt: intent.recordedAt, expectedVersion: state.baseline.version,
    accountId, amount, reason, today, history: { coverage: 'complete', records: [] },
  }));
  check(baseline.version !== state.baseline.version, 'Saldo awal belum berubah.');
  const difference = BigInt(baseline.revisions.at(-1)!.delta);
  return { baseline, total: String(BigInt(state.opening) + difference),
    deltas: forPosting(state.accounts, accountId, baseline.date, difference) };
}

function snapshotTransaction(state: State, draft: Draft, event: PostedTransaction, old?: Transaction): Transaction {
  const category = old?.details.category.id === draft.categoryId ? old.details.category :
    state.categories.find(row => row.id === draft.categoryId && !row.archived);
  check(category && category.kind === event.kind, 'Kategori tidak aktif atau jenis tidak cocok.');
  const feeCategory = event.kind !== 'income' && event.fee !== '0'
    ? old?.details.feeCategory ?? state.categories.find(row => row.id === ADMIN_CATEGORY) : undefined;
  const accounts = [event.account, ...(event.kind === 'transfer' ? [event.destination] : [])].map(accountId => {
    const { id, label, type, openedOn } = state.accounts.find(row => row.id === accountId)!;
    return { id, label, type, openedOn };
  });
  const classified = draft.budgetGroup === undefined ? category : { ...category, budgetGroup: draft.budgetGroup };
  return { event, details: { category: classified, note: draft.note, ...(feeCategory ? { feeCategory } : {}) }, accounts };
}

export function applyFinance(before: State, intent: Intent, plan: ReturnType<typeof planFinance>, cells: Cells, old?: Transaction, pilotProfile = false, productFixture = false) {
  const { today, target, replacement, deltas, pilot, opening } = plan;
  let state: State = { ...before, today, recordedAt: intent.recordedAt };
  let transaction: Transaction | null = null;
  let audit: OperationAuditEntry | null = null;
  let historical: RecordEntry['historical'];
  switch (intent.kind) {
    case 'account': {
      const p = intent.payload;
      const common = ['kind', 'expectedVersion', 'accountId'];
      check(p?.expectedVersion === intent.expectedVersion && validId(p.accountId), 'Perintah rekening tidak sah.');
      if (p.kind === 'open') {
        check(keys(p, [...common, 'label', 'type']), 'Payload rekening baru tidak sah.');
        state = { ...state, ...value(openAccountAfterBaseline(state.accounts, state.baseline, {
          id: p.accountId, label: p.label, type: p.type, today, openedOn: today, expectedVersion: state.baseline.version,
        })) };
      } else if (p.kind === 'archive' || p.kind === 'restore') {
        check(productFixture && p.id === p.accountId && keys(p, [...common, 'id']), 'Arsip rekening khusus fixture produk.');
        const input = { accountId: p.id, effectiveOn: today, today };
        if (p.kind === 'archive') {
          const probe = plan.archiveProbe!;
          check(balance(state.roots, probe.series) === 0n, 'Saldo rekening saat ini harus Rp0 sebelum diarsipkan.');
          const day = verifiedAccountDay(cells, state.roots, probe.series, probe.on);
          check(!day.hasActivity, 'Rekening memiliki aktivitas hari ini. Coba arsipkan pada hari berikutnya.');
          state = { ...state, accounts: value(archiveAccount(state.accounts, { ...input, evidence: {
            accountId: p.id, asOf: value(addCalendarDays(today, -1)), status: 'confirmed', amount: String(day.priorBalance),
          } })) };
        } else {
          state = { ...state, accounts: value(restoreAccount(state.accounts, input)) };
        }
      } else {
        check(p.id === p.accountId && (p.kind === 'rename' && keys(p, [...common, 'id', 'label']) ||
          p.kind === 'visibility' && keys(p, [...common, 'id', 'hidden']) && typeof p.hidden === 'boolean'),
        'Payload pengelolaan rekening tidak sah.');
        const accounts = p.kind === 'rename' ? value(renameAccount(state.accounts, p.id, p.label, today))
          : value(setAccountVisibility(state.accounts, { accountId: p.id, hidden: p.hidden, effectiveOn: today, today }));
        state = { ...state, accounts };
      }
      break;
    }
    case 'category': {
      const p = intent.payload;
      const common = ['action', 'expectedVersion', 'categoryId'];
      check(validId(p?.categoryId) && p.expectedVersion === intent.expectedVersion &&
        (p.action === 'create' ? keys(p, [...common, 'kind', 'style']) :
          p.id === p.categoryId && (p.action === 'edit' ? keys(p, [...common, 'id', 'style']) :
            (p.action === 'archive' || p.action === 'restore') && keys(p, [...common, 'id']))), 'Payload kategori tidak sah.');
      if (p.action === 'edit' || p.action === 'create') {
        check(keys(p.style, ['name', 'icon', 'color', 'budgetGroup']), 'Style kategori tidak sah.');
      }
      const categories = value(applyCategoryCommand(state.categories, p, p.categoryId));
      check(categories.length <= 256, 'Registry kategori melebihi batas mock.');
      state = { ...state, categories };
      break;
    }
    case 'cycle': {
      const { day, estimate } = intent.payload;
      check(keys(intent.payload, ['day', 'estimate']) && Number.isInteger(day) && day >= 1 && day <= 31, 'Hari gajian tidak sah.');
      if (estimate !== null) requireIdr(estimate, 'positive');
      const active = state.payday.filter(rule => rule.from <= today).at(-1);
      const rules = pilotProfile ? state.payday.filter(rule => rule.from <= today) : active ? [active] : [];
      const payday = !active ? [{ from: state.baseline.date, day }] :
        active.day === day ? rules : [...rules, { from: cycleAt(today, state.payday).end, day }];
      state = { ...state, payday, estimate };
      break;
    }
    case 'post':
      transaction = snapshotTransaction(state, intent.payload, replacement!);
      state = { ...state, baseline: value(markCommittedHistory(state.baseline, { id: intent.id, status: 'posted' })) };
      break;
    case 'opening-revise':
      check(productFixture && opening, 'Revisi saldo awal khusus fixture produk.');
      state = { ...state, baseline: opening.baseline, opening: opening.total, roots: updateTimeline(cells, state.roots, deltas) };
      break;
    case 'historical': {
      const { draft, source } = intent.payload;
      check(productFixture && keys(intent.payload, ['draft', 'source']) && auditText(source), 'Rujukan histori prabaseline diperlukan.');
      const event = draftEvent(draft, intent.id);
      const initialAccounts = new Map(state.accounts.filter(row => row.openedOn <= state.baseline.date).map(row => [row.id, row]));
      check(value(classifyDateCoverage(event.date, state.baseline.date, today)) === 'outside_baseline' &&
        !validateLedgerEvent({ ...event, status: 'quarantined' }, initialAccounts, today), 'Histori prabaseline tidak sah.');
      historical = { ...snapshotTransaction(state, draft, event), event: { ...event, status: 'imported' } };
      state = { ...state, baseline: value(markCommittedHistory(state.baseline, { id: intent.id, status: 'imported' })) };
      break;
    }
    case 'reclassify': {
      const { categoryId, budgetGroup } = intent.payload;
      check(productFixture && old && target && replacement && validId(replacement.id) && encodeEqual(old.event, target.event) &&
        old.event.kind !== 'transfer', 'Tinjauan klasifikasi historis tidak cocok.');
      const category = categoryId === old.details.category.id ? old.details.category
        : state.categories.find(row => row.id === categoryId && !row.archived);
      check(category && category.kind === old.event.kind &&
        (budgetGroup === undefined || category.kind === 'expense' && (budgetGroup === '' || Object.hasOwn(budgetGroups, budgetGroup))),
      'Kategori atau pemetaan historis tidak sah.');
      const classified = budgetGroup === undefined ? category : { ...category, budgetGroup };
      check(!encodeEqual(classified, old.details.category), 'Klasifikasi historis belum berubah.');
      transaction = { ...old, event: replacement, details: { ...old.details, category: classified } };
      break;
    }
    case 'correct':
    case 'cancel': {
      check(old && target && encodeEqual(old.event, target.event), 'Fakta transaksi asal berbeda dari tinjauan.');
      if (intent.kind === 'correct') transaction = snapshotTransaction(state, intent.payload.replacement, replacement!, old);
      const origin = { originalId: target.originalId, event: old.event };
      const payload: TransactionChange = replacement
        ? { kind: 'correct_transaction', target: origin, replacement }
        : { kind: 'cancel_transaction', target: origin };
      const auditPolicy = { allowDistinctTransferReceipt: pilotProfile, allowReviewedZeroReceipt: productFixture };
      const operation = value(canonicalOperation({ operationId: intent.id, actorId: intent.actorId,
        recordedAt: intent.recordedAt, expectedVersion: intent.expectedVersion, reason: intent.payload.reason, payload }, auditPolicy));
      const result = value(applyAuditPayload({
        events: new Map([[old.event.id, old.event]]), transactionRoots: new Map([[old.event.id, target.originalId]]),
        adjustmentRoots: new Map(), allocationVersions: new Map(),
      }, operation, auditPolicy));
      audit = { ...operation, ...result, effectiveOn: operationDate(payload), resultingVersion: intent.expectedVersion + 1 };
      break;
    }
  }
  if ((old || transaction) && intent.kind !== 'reclassify') {
    const previous = old ? classifyFlows(old.event) : {};
    const next = transaction ? classifyFlows(transaction.event) : {};
    const income = BigInt(before.income) + (next.externalIncome ?? 0n) - (previous.externalIncome ?? 0n);
    const expenses = BigInt(before.expenses) + (next.ordinaryExpenses ?? 0n) - (previous.ordinaryExpenses ?? 0n);
    const fees = BigInt(before.fees) + (next.transactionFees ?? 0n) - (previous.transactionFees ?? 0n);
    for (const total of [income, expenses, fees, expenses + fees]) {
      check(parseIdr(String(total), 'nonnegative').ok, 'Total arus kas melampaui batas IDR.');
    }
    const transferUnclassified = BigInt(before.transferUnclassified ?? '0') +
      (next.unclassifiedOutflow ?? 0n) - (previous.unclassifiedOutflow ?? 0n);
    requireIdr(String(transferUnclassified));
    state = { ...state, ...(transferUnclassified || before.transferUnclassified !== undefined
      ? { transferUnclassified: String(transferUnclassified) } : {}),
      roots: updateTimeline(cells, state.roots, deltas), income: String(income), expenses: String(expenses),
      fees: String(fees), count: before.count + Number(!!transaction) - Number(!!old) };
  }
  if (pilot) state = { ...state, pilot: pilot.state, roots: updateTimeline(cells, state.roots, deltas),
    baseline: pilot.movement || pilot.priorPayment ? value(markCommittedHistory(state.baseline,
      { id: intent.id, status: pilot.priorPayment ? 'imported' : 'posted' })) : state.baseline };
  check(projection(state).difference === '0', 'Rekonsiliasi Layout 4 berbeda.');
  return { state, transaction, audit, historical, priorPayment: pilot?.priorPayment, ...(pilot?.movement ? { movement: pilot.movement } : {}),
    ...(pilot?.reclassified ? { reclassified: pilot.reclassified } : {}) };
}

export function projection(state: State) {
  const tracked = balance(state.roots, TRACKED);
  const operational = balance(state.roots, typeSeries('operational'));
  const savings = balance(state.roots, typeSeries('savings'));
  const accounts = state.accounts.map(row => ({ id: row.id, amount: String(balance(state.roots, accountSeries(row.id))) }));
  const bridge = state.pilot ? BigInt(state.pilot.adjustments) + BigInt(state.pilot.financed) -
    BigInt(state.pilot.financingCosts) - BigInt(state.pilot.principal) - BigInt(state.pilot.unknown) : 0n;
  const expected = bridge - BigInt(state.transferUnclassified ?? '0') + BigInt(state.opening) + BigInt(state.income) - BigInt(state.expenses) - BigInt(state.fees);
  const difference = tracked - expected;
  check(operational + savings === tracked && accounts.reduce((sum, row) => sum + BigInt(row.amount), 0n) === tracked,
    'Subtotal rekening tidak cocok.');
  return { accounts, tracked: String(tracked), operational: String(operational), savings: String(savings), difference: String(difference),
    income: state.income, expenses: state.expenses, fees: state.fees, count: state.count };
}

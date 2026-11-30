import { applyFinanceOperation, projectAdjustmentLedger, readAuditedTransactions } from '../../../engineering/m3_1-native/adjustment-engine';
import type { FinanceOperation } from '../../../engineering/m3_1-native/adjustment-engine';
import { readAccountRegistry, renameAccount, setAccountVisibility } from '../../../engineering/m3_1-native/account-registry';
import { markCommittedHistory, openAccountAfterBaseline } from '../../../engineering/m3_1-native/baseline';
import { parseBusinessDate } from '../../../engineering/m3_1-native/business-date';
import { isOrdinaryTransaction } from '../../../engineering/m3_1-native/ledger-events';
import type { OrdinaryTransaction } from '../../../engineering/m3_1-native/ledger-events';
import { isOpaqueId } from '../../../engineering/m3_1-native/finance-validation';
import { applyCategoryCommand, defaultCategory, normalizeCategoryName, ADMIN_CATEGORY, validCategoryStyle } from '../categories';
import type { Category, CategoryCommand } from '../categories';
import type { AccountCommand, PreviewSnapshot, TransactionDetails } from '../controller';

export const SCHEMA = 1;
const mutationKinds = ['genesis', 'baseline', 'account', 'category', 'post', 'operation'] as const;
export type MutationKind = typeof mutationKinds[number];
export type Mutation = Readonly<{ id: string; kind: Exclude<MutationKind, 'genesis'>; payload: unknown }>;
export type Revision = Readonly<{
  id: string; kind: MutationKind; version: number; previous: number | null;
  payload: unknown; snapshot: unknown;
}>;
export type Archive = Readonly<{ schema: typeof SCHEMA; datasetId: string; revisions: readonly Revision[] }>;
export type Witness = Readonly<{
  schema: typeof SCHEMA;
  datasetId: string;
  headVersion: number;
  revisions: readonly Readonly<{ id: string; version: number; hash: string }>[];
}>;

export class AlphaIntegrityError extends Error {}
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new AlphaIntegrityError(message);
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    check(Number.isSafeInteger(value) && !Object.is(value, -0), 'Nomor versi atau angka struktural tidak sah.');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  check(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype, 'Struktur arsip tidak sah.');
  return '{' + Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .filter(([, entry]) => entry !== undefined)
    .map(([key, entry]) => JSON.stringify(key) + ':' + canonicalJson(entry)).join(',') + '}';
}

const same = (a: unknown, b: unknown) =>
  a === undefined || b === undefined ? a === b : canonicalJson(a) === canonicalJson(b);

function keysMatch(value: object, fields: readonly string[]) {
  return Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function readJson(raw: string): unknown {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new AlphaIntegrityError('Arsip JSON rusak.'); }
  check(canonicalJson(value) === raw, 'Arsip harus berformat kanonis.');
  return value;
}

const pack = (snapshot: PreviewSnapshot) => ({
  ...snapshot, transactionDetails: [...snapshot.transactionDetails],
});

function recordCategory(category: Category) {
  check(category && isOpaqueId(category.id) && typeof category.name === 'string' && !!category.name.trim() &&
    ['income', 'expense', 'transfer'].includes(category.kind) && ['built-in', 'custom'].includes(category.origin) &&
    typeof category.archived === 'boolean' && validCategoryStyle(category) &&
    (category.kind === 'expense' || category.budgetGroup === ''), 'Metadata kategori tidak sah.');
}

function unpack(value: unknown, version: number): PreviewSnapshot {
  const wire = value as ReturnType<typeof pack>;
  check(wire && wire.version === version && parseBusinessDate(wire.today).ok && wire.historyCoverage === 'complete' &&
    wire.baseline && Array.isArray(wire.accounts) && Array.isArray(wire.events) && Array.isArray(wire.audit) &&
    Array.isArray(wire.categories) && Array.isArray(wire.transactionDetails), 'Snapshot tidak lengkap.');
  const details = new Map<string, TransactionDetails>();
  for (const pair of wire.transactionDetails) {
    check(Array.isArray(pair) && pair.length === 2 && isOpaqueId(pair[0]) && !details.has(pair[0]), 'ID metadata transaksi tidak sah.');
    details.set(pair[0], pair[1]);
  }
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const category of wire.categories) {
    recordCategory(category);
    const name = category.kind + ':' + normalizeCategoryName(category.name);
    check(!ids.has(category.id) && !names.has(name), 'Kategori duplikat.');
    ids.add(category.id);
    names.add(name);
  }
  for (const id of (['income', 'expense', 'transfer'] as const).map(defaultCategory).concat(ADMIN_CATEGORY)) {
    check(wire.categories.some(row => row.id === id && !row.archived), 'Kategori sistem hilang.');
  }
  const snapshot = { ...wire, transactionDetails: details };
  check(readAccountRegistry(snapshot.accounts, snapshot.today).ok, 'Registry rekening tidak sah.');
  const ledger = projectAdjustmentLedger(snapshot);
  check(ledger.ok && (snapshot.baseline.status === 'draft'
    ? ledger.value.cashStatus === 'missing' : ledger.value.cashStatus === 'confirmed'), 'Snapshot gagal audit atau rekonsiliasi.');
  const transactions = readAuditedTransactions(snapshot);
  check(transactions.ok && transactions.value.length === details.size, 'Bukti metadata transaksi tidak lengkap.');
  for (const event of transactions.value) {
    const entry = details.get(event.id);
    check(entry && typeof entry.note === 'string' && entry.note.length <= 120, 'Metadata transaksi hilang atau catatan tidak sah.');
    recordCategory(entry.category);
    check(entry.category.kind === event.kind && ids.has(entry.category.id), 'Referensi kategori transaksi tidak sah.');
    const hasFee = event.kind !== 'income' && !!event.fee && event.fee !== '0';
    check(hasFee === !!entry.feeCategory, 'Bukti kategori biaya tidak lengkap.');
    if (entry.feeCategory) {
      recordCategory(entry.feeCategory);
      check(entry.feeCategory.id === ADMIN_CATEGORY && entry.feeCategory.kind === 'expense', 'Kategori biaya tidak sah.');
    }
  }
  return snapshot;
}

export function revision(snapshot: PreviewSnapshot, previous: number | null, mutation: Mutation | null): Revision {
  const record = { version: snapshot.version, previous, id: mutation?.id ?? 'genesis',
    kind: mutation?.kind ?? 'genesis', payload: mutation?.payload ?? null, snapshot: pack(snapshot) };
  // Copy command and checkpoint before handing them across the storage boundary.
  return JSON.parse(canonicalJson(record)) as Revision;
}

function sameDetails(before: PreviewSnapshot, after: PreviewSnapshot, addedId?: string) {
  const entries = [...after.transactionDetails];
  const suffix = addedId ? entries.pop() : undefined;
  return (!addedId || suffix?.[0] === addedId) && same([...before.transactionDetails], entries);
}

function verifyMetadata(before: PreviewSnapshot, after: PreviewSnapshot, event: OrdinaryTransaction, sourceId?: string) {
  const current = after.transactionDetails.get(event.id)!;
  const original = sourceId ? before.transactionDetails.get(sourceId) : undefined;
  const category = original?.category.id === current.category.id ? original.category
    : before.categories.find(row => row.id === current.category.id && !row.archived);
  const hasFee = event.kind !== 'income' && !!event.fee && event.fee !== '0';
  const fee = hasFee ? original?.feeCategory ?? before.categories.find(row => row.id === ADMIN_CATEGORY) : undefined;
  check(category && same(category, current.category) && same(fee, current.feeCategory),
    'Snapshot kategori transaksi berbeda dari sumber saat commit.');
}

function validateTransition(before: PreviewSnapshot, after: PreviewSnapshot, row: Revision) {
  const unchanged = (...keys: (keyof Omit<PreviewSnapshot, 'transactionDetails'>)[]) =>
    keys.every(key => same(before[key], after[key]));
  check(parseBusinessDate(after.today).ok && after.today >= before.today && after.baseline.status === 'confirmed',
    'Tanggal bisnis atau status baseline tidak sah.');
  const payload = row.payload as Record<string, unknown>;
  check(payload && typeof payload === 'object' && !Array.isArray(payload), 'Payload operasi hilang.');
  switch (row.kind) {
    case 'baseline':
      check(before.baseline.status === 'draft' && after.baseline.confirmation.operationId === row.id &&
        same(payload, { date: after.baseline.confirmation.date, balances: after.baseline.confirmation.balances,
          accounts: after.accounts, expectedVersion: before.version }) &&
        unchanged('events', 'audit', 'categories') && sameDetails(before, after), 'Bukti konfirmasi baseline tidak cocok.');
      return;
    case 'account': {
      const command = payload as AccountCommand & { accountId: string };
      check(command.expectedVersion === before.version && before.baseline.status === 'confirmed' &&
        isOpaqueId(command.accountId) && unchanged('events', 'audit', 'categories') && sameDetails(before, after),
        'Perubahan rekening tidak cocok.');
      if (command.kind === 'open') {
        const result = openAccountAfterBaseline(before.accounts, before.baseline, {
          id: command.accountId, label: command.label, type: command.type, today: after.today, openedOn: after.today,
          expectedVersion: before.baseline.version,
        });
        check(result.ok && same(result.value.accounts, after.accounts) && same(result.value.baseline, after.baseline),
          'Pembukaan rekening gagal replay.');
      } else {
        check(command.id === command.accountId && (command.kind === 'rename' || command.kind === 'visibility'),
          'Perintah rekening tidak sah.');
        const result = command.kind === 'rename'
          ? renameAccount(before.accounts, command.id, command.label, after.today)
          : setAccountVisibility(before.accounts, { accountId: command.id, hidden: command.hidden,
            effectiveOn: after.today, today: after.today });
        check(result.ok && same(result.value, after.accounts) && unchanged('baseline'), 'Perubahan rekening gagal replay.');
      }
      return;
    }
    case 'category': {
      const command = payload as CategoryCommand & { categoryId: string };
      const result = applyCategoryCommand(before.categories, command, command.categoryId);
      check(command.expectedVersion === before.version && result.ok && same(result.value, after.categories) &&
        unchanged('accounts', 'baseline', 'events', 'audit') && sameDetails(before, after), 'Perubahan kategori gagal replay.');
      return;
    }
    case 'post': {
      const event = after.events.at(-1);
      check(before.baseline.status === 'confirmed' && event?.id === row.id && isOrdinaryTransaction(event) && event.status === 'posted' && payload.expectedVersion === before.version &&
        same(payload.event, event) && same(payload.details, after.transactionDetails.get(row.id)) &&
        unchanged('accounts', 'categories', 'audit') && same(before.events, after.events.slice(0, -1)) &&
        sameDetails(before, after, row.id), 'Bukti posting transaksi tidak cocok.');
      const locked = markCommittedHistory(before.baseline, { id: row.id, status: 'posted' });
      check(locked.ok && same(locked.value, after.baseline), 'Pengunci histori tidak cocok.');
      verifyMetadata(before, after, event);
      return;
    }
    case 'operation': {
      const command = payload.command as FinanceOperation;
      check(command?.operationId === row.id && command.expectedVersion === before.version, 'Bukti operasi audit hilang.');
      const result = applyFinanceOperation({ ...before, today: after.today }, command);
      check(result.ok && result.value.status === 'applied', 'Operasi audit gagal replay.');
      const { snapshot, receipt } = result.value;
      const added = receipt.payload.kind === 'correct_transaction' ? receipt.payload.replacement.id : undefined;
      check(unchanged('accounts', 'categories') && same(snapshot.baseline, after.baseline) &&
        same(snapshot.events, after.events) && same(snapshot.audit, after.audit) && sameDetails(before, after, added) &&
        (!added || same(payload.details, after.transactionDetails.get(added))), 'Bukti replay audit atau metadata tidak cocok.');
      if (receipt.payload.kind === 'correct_transaction') {
        verifyMetadata(before, after, receipt.payload.replacement, receipt.payload.target.event.id);
      }
      return;
    }
    default: throw new AlphaIntegrityError('Jenis operasi arsip tidak sah.');
  }
}

export function validateArchive(archive: Archive): PreviewSnapshot {
  check(archive?.schema === SCHEMA && keysMatch(archive, ['schema', 'datasetId', 'revisions']) && isOpaqueId(archive.datasetId) && Array.isArray(archive.revisions) &&
    archive.revisions.length > 0, 'Versi, identitas, atau isi arsip tidak sah.');
  const seen = new Set<string>();
  let snapshot: PreviewSnapshot | undefined;
  for (const row of archive.revisions) {
    check(row && keysMatch(row, ['id', 'kind', 'version', 'previous', 'payload', 'snapshot']) && isOpaqueId(row.id) && !seen.has(row.id) && Number.isSafeInteger(row.version) && row.version >= 0 &&
      mutationKinds.includes(row.kind), 'Urutan atau ID operasi tidak sah.');
    const next = unpack(row.snapshot, row.version);
    if (!snapshot) {
      check(row.kind === 'genesis' && row.id === 'genesis' && row.previous === null && row.payload === null &&
        next.baseline.status === 'draft' && next.events.length === 0 && next.audit.length === 0 &&
        next.transactionDetails.size === 0, 'Genesa arsip tidak sah.');
    } else {
      check(row.previous === snapshot.version && row.version === snapshot.version + 1, 'Rantai versi tidak lengkap.');
      validateTransition(snapshot, next, row);
    }
    seen.add(row.id);
    snapshot = next;
  }
  return snapshot!;
}

async function sha256(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Issuance is reserved for the trusted mock writer; readers receive an existing witness. */
export async function attest(archive: Archive): Promise<Witness> {
  validateArchive(archive);
  return { schema: SCHEMA, datasetId: archive.datasetId, headVersion: archive.revisions.at(-1)!.version,
    revisions: await Promise.all(archive.revisions.map(async row => ({
      id: row.id, version: row.version, hash: await sha256({ datasetId: archive.datasetId, schema: SCHEMA, row }),
    }))) };
}

export async function verifyArchive(raw: string, witness: Witness): Promise<{ archive: Archive; snapshot: PreviewSnapshot }> {
  check(witness?.schema === SCHEMA && Array.isArray(witness.revisions) && witness.revisions.length > 0,
    'Bukti independen tidak tersedia.');
  const archive = readJson(raw) as Archive;
  check(archive?.datasetId === witness.datasetId && Array.isArray(archive.revisions) &&
    archive.revisions.length === witness.revisions.length && archive.revisions.at(-1)?.version === witness.headVersion,
    'Kepala atau jumlah versi berbeda dari bukti independen.');
  const actual = await attest(archive);
  check(same(actual, witness), 'Rincian versi berbeda dari bukti independen.');
  return { archive, snapshot: validateArchive(archive) };
}

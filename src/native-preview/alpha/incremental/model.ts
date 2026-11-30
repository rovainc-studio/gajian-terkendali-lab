import type { AccountType } from '../../../../engineering/m3_1-native/account-registry';
import type { FinanceOperation, OperationAuditEntry } from '../../../../engineering/m3_1-native/adjustment-engine';
import type { PostedTransaction } from '../../../../engineering/m3_1-native/ledger-events';
import type { Category, CategoryCommand } from '../../categories';
import type { AccountCommand, TransactionDetails } from '../../controller';
import { isOpaqueId } from '../../../../engineering/m3_1-native/finance-validation';
import { resolveBusinessDate } from '../../../../engineering/m3_1-native/business-date';
import { canonicalJson, check } from '../archive';
import { checkBinding } from '../sheets/schema';
import type { Binding } from '../sheets/schema';

export const LAYOUT = 2;
export const MAX_GUARDS = 30_000;
export const MAX_ARCHIVE_BYTES = 32_000_000;
export const MAX_BATCH_BYTES = 2_000_000;
const encoder = new TextEncoder();
export const bytes = (text: string) => encoder.encode(text).byteLength;
export const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
export const validDigest = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const validId = (value: unknown): value is string => isOpaqueId(value) && value.length <= 120;
export const keys = (value: unknown, fields: readonly string[]) => !!value && typeof value === 'object' &&
  Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));

type Stamp = Readonly<{ id: string; actorId: string; recordedAt: string }>;
export type Intent = Stamp & (
  | Readonly<{ kind: 'genesis'; payload: { categories: readonly Category[] } }>
  | Readonly<{ kind: 'baseline'; payload: {
    date: string; accounts: readonly Readonly<{ id: string; label: string; type: AccountType }>[];
    balances: readonly Readonly<{ accountId: string; amount: string }>[];
  } }>
  | Readonly<{ kind: 'account'; payload: AccountCommand & { accountId: string } }>
  | Readonly<{ kind: 'category'; payload: CategoryCommand & { categoryId: string } }>
  | Readonly<{ kind: 'post'; payload: { event: PostedTransaction; details: TransactionDetails } }>
  | Readonly<{ kind: 'operation'; payload: { command: FinanceOperation; receipt: OperationAuditEntry; details?: TransactionDetails } }>
);
export type Entry = Readonly<{ version: number; previousDigest: string | null; intent: Intent; digest: string }>;
export type Tip = Readonly<{ version: number; digest: string }>;
export type Checkpoint = Binding & Tip;

export function checkCheckpoint(binding: Binding, proof: Checkpoint) {
  checkBinding(binding);
  check(keys(proof, ['fileId', 'datasetId', 'version', 'digest']) && proof.fileId === binding.fileId &&
    proof.datasetId === binding.datasetId && Number.isInteger(proof.version) &&
    proof.version >= 0 && proof.version < MAX_GUARDS && validDigest(proof.digest), 'Checkpoint atau binding file tidak sah.');
}

export function intentDay(intent: Intent) {
  check(keys(intent, ['id', 'actorId', 'recordedAt', 'kind', 'payload']) && validId(intent.id) &&
    validId(intent.actorId) && typeof intent.recordedAt === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(intent.recordedAt), 'Identitas atau waktu operasi tidak sah.');
  const day = resolveBusinessDate(intent.recordedAt);
  check(day.ok, 'Waktu operasi tidak sah.');
  return day.value;
}

export function parseCanonical(raw: string): unknown {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('JSON incremental rusak.'); }
  check(canonicalJson(value) === raw, 'Operasi harus berformat kanonis.');
  return value;
}

export async function seal(datasetId: string, previous: Tip | null, intent: Intent): Promise<Entry> {
  const version = previous ? previous.version + 1 : 0;
  check(validId(datasetId) && Number.isInteger(version) && version >= 0 && version < MAX_GUARDS &&
    (!previous || (Number.isInteger(previous.version) && previous.version >= 0 && validDigest(previous.digest))), 'Batas versi atau identitas rantai tidak sah.');
  const body = { version, previousDigest: previous?.digest ?? null, intent };
  const encoded = canonicalJson({ layout: LAYOUT, datasetId, ...body });
  check(bytes(encoded) <= MAX_BATCH_BYTES, 'Operasi melampaui batas payload.');
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(encoded));
  const normalized = JSON.parse(encoded) as typeof body;
  return { version, previousDigest: body.previousDigest, intent: normalized.intent, digest: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') };
}

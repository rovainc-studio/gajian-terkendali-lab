import { Layout4, MemoryDevice } from '../engineering/layout4/client';
import { openIndexedDevice } from '../engineering/layout4/indexed-device';
import { ProofHttp } from '../engineering/layout4/sheets-proof/http';
import type { Send } from '../engineering/layout4/sheets-proof/protocol';
import { CAP, checkedFileId, ownerBinding, validRun, verifyPrivateOwner } from '../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../engineering/layout4/sheets-proof/workbook';
import type { Invitation } from '../engineering/layout4/sheets-proof/workbook';
import { check, encodeEqual, hash, keys } from '../engineering/layout4/wire';
import type { Proof } from '../engineering/layout4/wire';
import { authorize, loadIdentity } from '../src/google/oauth';
import { time } from '../layout4-daily/fixture';
import { pilotBudgets, pilotRequestGapMs } from './pilot-policy';
import type { PilotRole } from './pilot-policy';
import type { Setup } from '../engineering/layout4/finance';

declare const __GT2_CONNECTED_ACTUAL__: boolean;
declare const __GT2_CONNECTED_PILOT__: boolean;
declare const __GT2_BOUNDED_PILOT__: boolean;

export type Target = Omit<Invitation, 'witness'>;
export class ConnectedOwnershipError extends Error {
  constructor() { super('Kepemilikan privat belum terverifikasi. Hentikan run. Batch pending tidak dikirim ulang.'); }
}

export class ConnectedPilotStopped extends Error {}
type Activation = { run: string; deadline: number; approvedOwner: string; clientId?: string; role?: PilotRole; ticket?: string };
const ticketKey = 'gt2-bounded-pilot-device';
export type EntryMode = 'create' | 'pair' | 'reopen';
const origin = 'http://localhost:5173';
const clock = () => new Date(time);
const opening: Setup = { id: 'saldo-awal', actorId: 'aktor-sintetis', recordedAt: time, opening: {
  date: '2026-11-01',
  accounts: [{ id: 'ops', label: 'Kas operasional', type: 'operational' }, { id: 'save', label: 'Dana simpanan', type: 'savings' }],
  balances: [{ accountId: 'ops', amount: '900000' }, { accountId: 'save', amount: '80000' }],
} };

function local(action: 'activate' | 'permit' | 'bind' | 'fixture' | 'usage' | 'halt', signal: AbortSignal, body: unknown = null, ticket?: string) {
  check(location.origin === origin, 'Gunakan origin loopback Connected Daily.');
  return fetch('/_layout4_connected/' + action, {
    method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', ...(ticket ? { 'X-GT2-Pilot-Ticket': ticket } : {}) }, body: JSON.stringify(body),
  });
}

async function accepted(action: 'activate' | 'permit' | 'bind' | 'usage', signal: AbortSignal, body?: unknown, ticket?: string) {
  const response = await local(action, signal, body, ticket);
  check(response.ok, 'Run, anggaran atau identitas workbook dummy ditolak oleh loopback.');
  return response;
}

export async function prepareConnection(signal: AbortSignal, code = ''): Promise<Activation> {
  const input = __GT2_BOUNDED_PILOT__ ? code ? { code } : { ticket: sessionStorage.getItem(ticketKey) ?? undefined } : undefined;
  const config = await (await accepted('activate', signal, input)).json() as Activation;
  check(validRun(config.run) && /^[a-f0-9]{64}$/.test(config.approvedOwner) && Number.isSafeInteger(config.deadline) &&
    config.deadline > Date.now() && config.deadline <= Date.now() + CAP.minutes * 60_000, 'Aktivasi Connected Daily tidak sah.');
  if (__GT2_BOUNDED_PILOT__) {
    check((config.role === 'A' || config.role === 'B') && typeof config.ticket === 'string' &&
      /^[A-Za-z0-9_-]{43}$/.test(config.ticket), 'Tiket perangkat pilot tidak sah.');
    sessionStorage.setItem(ticketKey, config.ticket);
  }
  if (__GT2_CONNECTED_ACTUAL__) await loadIdentity();
  return config;
}

function reader<T>(raw: string, limit: number): T {
  check(raw.length > 0 && raw.length <= limit, 'Periksa ukuran data yang ditempel.');
  try { return JSON.parse(raw) as T; }
  catch { throw new Error('Data yang ditempel harus berupa JSON yang sah.'); }
}

export function readTarget(raw: string, run: string): Target {
  const target = reader<Target>(raw, 1024);
  check(keys(target, ['fileId', 'run', 'sheetId']) && target.run === run &&
    Number.isSafeInteger(target.sheetId) && target.sheetId >= 0, 'Identitas workbook tidak cocok dengan run ini.');
  checkedFileId(target.fileId);
  return target;
}

export function readWitness(raw: string) { return reader<Proof>(raw, 8192); }

function makeHttp(config: Activation, token: { token: string; expiresAt: number }, signal: AbortSignal) {
  let simulatedTime = Date.now();
  return new ProofHttp(token, config.deadline, signal, async (input, init) => {
    check(typeof input === 'string', 'Endpoint dummy tidak sah.');
    const url = new URL(input);
    const path = url.pathname;
    const body = typeof init?.body === 'string' ? init.body : undefined;
    const channel = path.startsWith('/drive/') ? 'drive' : path.endsWith(':batchUpdate') ? 'writes' : 'reads';
    const requestSignal = init?.signal ?? signal;
    if (!__GT2_CONNECTED_ACTUAL__) return local('fixture', requestSignal, { channel, url: input, body }, config.ticket);
    const kind = path === '/drive/v3/files' ? 'create' : path === '/drive/v3/about' ? 'about' : 'file';
    const fileId = kind === 'file' ? checkedFileId(path.split('/')[channel === 'drive' ? 4 : 3]?.replace(/:[A-Za-z]+$/, '')) : undefined;
    await accepted('permit', requestSignal, { kind, channel, target: fileId && hash(fileId) }, config.ticket);
    const response = await fetch(input, init);
    if (__GT2_BOUNDED_PILOT__ && !response.ok) throw new Error('Permintaan provider gagal.');
    return response;
  }, __GT2_CONNECTED_ACTUAL__ ? Date.now : () => Math.max(Date.now(), simulatedTime),
  __GT2_CONNECTED_ACTUAL__ ? undefined : async ms => { simulatedTime = Math.max(Date.now(), simulatedTime) + ms; },
  __GT2_BOUNDED_PILOT__ ? pilotBudgets[config.role!] : __GT2_CONNECTED_PILOT__ ? { drive: 1600, reads: 1300, writes: 600 } : undefined,
  __GT2_BOUNDED_PILOT__ ? pilotRequestGapMs + 400 : __GT2_CONNECTED_PILOT__ ? 0 : undefined);
}

export async function connectDaily(config: Activation, mode: EntryMode, durable: boolean, signal: AbortSignal,
  beforeWrite: () => Promise<void>, target?: Target, witness?: Proof, setup = opening) {
  const profile = __GT2_BOUNDED_PILOT__ ? 'pilot-actual' : __GT2_CONNECTED_PILOT__ ? 'pilot-fixture' : 'proof';
  if (__GT2_BOUNDED_PILOT__) check(config.role !== 'B' || mode !== 'create', 'Perangkat B hanya boleh membaca.');
  const token = __GT2_CONNECTED_ACTUAL__ ? await authorize(config.clientId ?? '', signal)
    : { token: 'connected-fixture-only', expiresAt: config.deadline };
  const http = makeHttp(config, token, signal);
  let owner: { fileId: string; bindingId: string } | undefined;
  let halted = false;
  async function halt() {
    halted = true;
    if (__GT2_CONNECTED_ACTUAL__ || __GT2_BOUNDED_PILOT__) {
      const timeout = AbortSignal.timeout(2000);
      await local('halt', __GT2_BOUNDED_PILOT__ ? timeout : AbortSignal.any([signal, timeout]),
        null, config.ticket).catch(() => undefined);
    }
  }
  const counted: Send = async call => {
    if (halted) throw new ConnectedPilotStopped('Run pilot dihentikan. Jangan mengulang permintaan.');
    try { return await http.send(call); }
    catch (error) {
      if (!__GT2_BOUNDED_PILOT__) throw error;
      await halt();
      throw new ConnectedPilotStopped('Permintaan pilot gagal atau hasilnya tidak pasti. Run dihentikan.');
    }
  };
  const send: Send = async call => {
    if (halted) throw new ConnectedOwnershipError();
    if (__GT2_BOUNDED_PILOT__ && config.role === 'B' && (call.channel === 'writes' || call.channel === 'drive' && call.body !== undefined)) {
      throw new ConnectedPilotStopped('Perangkat B hanya boleh membaca.');
    }
    if (call.channel === 'writes' && owner) {
      const pinned = owner;
      try {
        if (__GT2_BOUNDED_PILOT__) {
          const pinnedOwner = await ownerBinding(counted, pinned.fileId, config.run, config.approvedOwner, profile);
          check(pinnedOwner.ownerId === pinned.bindingId, 'Pemilik workbook pilot berubah.');
        } else {
          await verifyPrivateOwner(http.send, pinned.fileId, id => 'dummy-owner-' + hash(id) === pinned.bindingId);
        }
      } catch {
        await halt();
        throw new ConnectedOwnershipError();
      }
    }
    return counted(call);
  };
  if (mode === 'create') {
    const bindCreated = __GT2_CONNECTED_ACTUAL__ || __GT2_BOUNDED_PILOT__ ? async (fileId: string) => {
      await accepted('bind', signal, hash(checkedFileId(fileId)), config.ticket);
    } : undefined;
    try {
      const { workbook, invitation } = await RestProofWorkbook.create(config.run, setup, send, config.approvedOwner, beforeWrite, bindCreated, profile);
      const { witness: trusted, ...selection } = invitation;
      return await attach(workbook, selection, trusted);
    } catch (error) {
      if (__GT2_BOUNDED_PILOT__) await halt();
      throw error;
    }
  }
  check(target && witness, 'Pilih workbook dan tempel bukti tepercaya yang disimpan terpisah.');
  try {
    const workbook = await RestProofWorkbook.join({ ...target, witness }, send, config.approvedOwner, beforeWrite, profile);
    return await attach(workbook, target, witness);
  } catch (error) {
    if (__GT2_BOUNDED_PILOT__) await halt();
    throw error;
  }

  async function attach(book: RestProofWorkbook, selection: Target, trusted: Proof) {
    owner = { fileId: selection.fileId, bindingId: book.binding.ownerId };
    const device = durable ? await openIndexedDevice(book.binding, true, 'connected') : new MemoryDevice();
    const close = () => { if ('close' in device) device.close(); };
    try {
      const client = new Layout4(book, device, clock);
      const { state } = device.read();
      if (__GT2_BOUNDED_PILOT__ && config.role === 'B') check(!state?.pending, 'Perangkat B tidak menerima batch pending.');
      if (mode === 'reopen') {
        check(state, 'Checkpoint hilang. Pasangkan ulang memakai bukti head terkini dari sumber tepercaya.');
        check(encodeEqual(state.proof, trusted), 'Bukti terpisah berbeda dari checkpoint. Hentikan dan periksa freshness.');
        if (!state.pending) await client.open();
        check(encodeEqual(device.read().state?.proof, trusted), 'Checkpoint berubah selama pembukaan. Gunakan bukti head yang sesuai.');
      } else {
        check(!state, 'Checkpoint sudah tersedia. Pilih Buka checkpoint tersimpan.');
        await client.pair(trusted);
      }
      signal.throwIfAborted();
      return { client, close, target: selection, witness: trusted, halt, usage: async () =>
        __GT2_CONNECTED_ACTUAL__ || __GT2_BOUNDED_PILOT__
          ? await (await accepted('usage', signal, undefined, config.ticket)).json() as unknown : http.counts };
    } catch (error) {
      close();
      throw error;
    }
  }
}

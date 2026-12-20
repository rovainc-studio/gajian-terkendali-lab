import { measure, nowMs } from './timing';
import { readArchive } from '../engineering/layout4/client';
import { sealVolume } from '../engineering/journal-continuity/archive';
import { prepareHostedSuccessor, verifyHostedHandoffs } from '../engineering/journal-continuity/hosted-successor';
import { mountedHostedVolume } from '../engineering/journal-continuity/hosted-volume-transport';
import type { hostedVolumeStorage } from '../engineering/journal-continuity/hosted-volume-storage';
import type { Handoff } from '../engineering/journal-continuity/transition';
import type { Proof } from '../engineering/layout4/wire';
import { bootstrapHostedControl } from '../engineering/journal-continuity/hosted-bootstrap';
import { Layout4 } from '../engineering/layout4/client';
import type { AdoptedHistory } from '../engineering/layout4/client';
import type { Setup } from '../engineering/layout4/finance';
import { openIndexedDevice } from '../engineering/layout4/indexed-device';
import { ProofHttp, ProofHttpAuthorizationExpired, ProofHttpError } from '../engineering/layout4/sheets-proof/http';
import { HostedWorkbookError, SheetsWorkbookError, findHostedWorkbook, googleOwner, maxVersion } from '../engineering/layout4/sheets-proof/protocol';
import type { Send } from '../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../engineering/layout4/sheets-proof/workbook';
import { check, encodeEqual, hash, LIMIT } from '../engineering/layout4/wire';
import type { GoogleSession } from '../src/google/oauth';

const profile = 'hosted-alpha';
export const hostedVersionCap = maxVersion(profile);

export class HostedOwnershipError extends Error {
  constructor() { super('Workbook GT2 harus tetap privat, dimiliki akun ini, dan terdaftar satu kali. Penulisan ditahan.'); }
}

export class HostedAuthorizationExpired extends Error {
  constructor() {
    super('Izin Google berakhir. Hubungkan ulang, lalu periksa riwayat dan status simpan sebelum mencatat kembali.');
  }
}

export class HostedAccountMismatch extends Error {
  constructor() { super('Pilih akun Google yang sebelumnya terhubung di tab ini.'); }
}

type HostedAcceptanceFixture = Readonly<{ run: string; accountHash: string; bootstrapOnly?: boolean }>;

export async function hostedConnection(token: GoogleSession, signal: AbortSignal, expectedIdentity?: string, serverIdentity?: string,
  fixture?: HostedAcceptanceFixture, readOnly = false, fetcher: typeof fetch = (input, init) => fetch(input, init)) {
  const budget = { drive: 360, reads: 600, writes: 180 };
  const http = new ProofHttp(token, token.expiresAt, signal, fetcher, Date.now, undefined,
    budget, { drive: 250, reads: 1100, writes: 1100 }, true);
  const request: Send = async call => {
    check(!readOnly || call.channel !== 'writes' && !(call.channel === 'drive' && call.body),
      'Pemulihan baca-saja menolak permintaan yang dapat mengubah workbook.');
    const start = nowMs();
    try {
      return await http.send(call);
    } catch (error) {
      if (error instanceof ProofHttpAuthorizationExpired || (error instanceof ProofHttpError && error.status === 401)) {
        throw new HostedAuthorizationExpired();
      }
      throw error;
    } finally {
      const kind = call.channel !== 'drive' ? call.channel : call.url.includes('/about?') ? 'about'
        : call.url.includes('/permissions?') ? 'permissions' : call.url.includes('/files?') ? 'list' : 'file';
      measure(`request.${kind}`, start);
    }
  };
  const authenticated = await googleOwner(request);
  const { ownerId, account } = authenticated;
  const identity = hash('gt2-hosted-alpha:' + ownerId);
  if ((expectedIdentity && identity !== expectedIdentity) || (serverIdentity && identity !== serverIdentity)) {
    throw new HostedAccountMismatch();
  }
  if (fixture) {
    check(import.meta.env.GT2_HOSTED_FIXTURE === true &&
      location.protocol === 'http:' && location.hostname === 'localhost' && location.port === '5173' && fixture.accountHash === account,
      'Fixture Hosted hanya diizinkan pada loopback untuk akun yang diikat.');
  }
  const run = fixture?.run ?? [identity.slice(0, 8), identity.slice(8, 12), identity.slice(12, 16),
    identity.slice(16, 20), identity.slice(20, 32)].join('-');
  const marker = 'gt2-hosted-create-' + identity;
  let fileId = await findHostedWorkbook(request, run);
  let pinned: RestProofWorkbook | undefined;
  const send: Send = async call => {
    if (call.channel === 'drive' && call.body && new URL(call.url).pathname === '/drive/v3/files') {
      localStorage.setItem(marker, 'attempted');
    }
    if (call.channel === 'writes' && fileId && pinned) {
      try {
        check(await findHostedWorkbook(request, run) === fileId, 'Workbook GT2 berubah.');
        await pinned.recheckOwner();
      } catch (error) {
        if (error instanceof HostedAuthorizationExpired) throw error;
        throw new HostedOwnershipError();
      }
    }
    return request(call);
  };

  async function open(setup?: Setup) {
    check(!setup || !fixture && !readOnly, 'Mode ini melarang pembuatan workbook induk.');
    let provisioned = false;
    if (setup) {
      check(navigator.locks, 'Browser ini belum mendukung penguncian pembuatan workbook.');
      pinned = await navigator.locks.request(marker, async () => {
        signal.throwIfAborted();
        fileId = await findHostedWorkbook(request, run);
        if (fileId) return RestProofWorkbook.openHosted(fileId, run, send, account, authenticated);
        check(!localStorage.getItem(marker), 'Pembuatan sebelumnya belum terkonfirmasi. Hubungkan ulang untuk mencari workbook.');
        const created = await RestProofWorkbook.create(run, setup, send, account, undefined, async id => {
          fileId = id;
        }, profile);
        check(await findHostedWorkbook(request, run) === created.invitation.fileId,
          'Workbook baru belum dapat ditemukan secara pasti. Hubungkan ulang sebelum mencatat.');
        localStorage.removeItem(marker);
        provisioned = true;
        return created.workbook;
      });
    } else {
      check(fileId, 'Workbook GT2 tidak ditemukan.');
      pinned = await RestProofWorkbook.openHosted(fileId, run, send, account, authenticated);
    }
    check(fileId, 'Identitas workbook GT2 belum terverifikasi.');
    const rootId = fileId;
    const spreadsheet = (id: string) => 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
    const device = await openIndexedDevice(pinned.binding, true, 'hosted');
    try {
      const client = new Layout4(pinned, device);
      let replayed: AdoptedHistory | undefined;
      const outcome = await client.adoptOwnedWorkbook(history => { replayed = history; });
      signal.throwIfAborted();
      const workbook = client.workbook;
      const anchor = workbook.hostedTerminalAnchor();
      async function checkRoot() {
        signal.throwIfAborted();
        try {
          check(await findHostedWorkbook(request, run) === rootId, 'Workbook GT2 berubah.');
          await workbook.recheckOwner();
        } catch (error) {
          if (error instanceof HostedAuthorizationExpired) throw error;
          throw new HostedOwnershipError();
        }
      }
      async function verifyRoot(witness: Proof) {
        await checkRoot();
        check((await client.currentWitness()).digest === witness.digest, 'Head terminal berubah sebelum rollover.');
      }
      async function readControl(witness: Proof, inspectOnly = readOnly) {
        check(witness.head.version === hostedVersionCap && anchor.fileId === rootId, 'Anchor terminal workbook Hosted berbeda.');
        const local = client.device.read().state;
        check(local && !local.pending && encodeEqual(local.proof, witness), 'Checkpoint terminal belum terverifikasi.');
        const seal = sealVolume(witness.binding.datasetId, witness.binding.fileId, 0, witness, local.checkpoint);
        check(seal.checkpoint === witness.head.state, 'Checkpoint pendahulu telah berubah.');
        return bootstrapHostedControl(request, { ...anchor, ownerId, seal }, () => verifyRoot(witness), inspectOnly);
      }
      const legacy = {
        client, outcome, replayed, spreadsheetUrl: spreadsheet(rootId), provisioned, readOnly, limit: hostedVersionCap,
        close: () => device.close(),
        prepareRolloverControl: async () => readControl(await client.currentWitness()),
      };
      check(!readOnly || outcome !== 'pending', 'Simpan terakhir belum terkonfirmasi untuk rollback.');
      if (fixture?.bootstrapOnly || outcome === 'pending' || client.witness().head.version !== hostedVersionCap) return legacy;

      const rootHead = client.witness();
      // Deep chains can require more owner checks. The per-channel pacing is unchanged.
      budget.drive = 960;
      const control = await readControl(rootHead);
      if (control.status === 'absent') return legacy;
      check(control.status === 'active', 'Pembuatan kontrol belum terkonfirmasi. Hubungkan ulang untuk memeriksa hasilnya.');
      const raw = await client.exportArchive();
      const root = { raw, head: rootHead };
      const rootCheckpoint = readArchive(raw).checkpoint;
      const rootSeal = sealVolume(workbook.binding.datasetId, workbook.binding.fileId, 0, rootHead, rootCheckpoint);
      const pointers: Extract<Handoff, { phase: 'active' }>[] = [];
      const verifySealed: (() => Promise<void>)[] = [];
      async function verifyChain() {
        const liveControl = await readControl(rootHead, true);
        check(liveControl.status === 'active' && control.status === 'active' && liveControl.fileId === control.fileId,
          'Kontrol jurnal tidak lagi cocok. Penulisan ditahan.');
        await verifyHostedHandoffs(request, liveControl.fileId, pointers);
        for (const verify of verifySealed) await verify();
      }
      const volumes: Awaited<ReturnType<ReturnType<typeof hostedVolumeStorage>['snapshot']>>[] = [];
      let parent = rootSeal, witness = rootHead, checkpoint = rootCheckpoint;
      let verifyTerminal = () => verifyRoot(rootHead);
      let finalVolume: { storage: ReturnType<typeof hostedVolumeStorage>; id: string; limit: number } | undefined;

      for (;;) {
        const next = await prepareHostedSuccessor(request, {
          rootId, controlId: control.fileId, principal: ownerId, rootSeal, parent, binding: workbook.binding, witness, checkpoint,
        }, verifyTerminal, readOnly);
        if (next.status === 'active' && 'storage' in next && next.storage && next.witness) {
          pointers.push(next.witness);
          finalVolume = { storage: next.storage, id: next.fileId, limit: Math.min(parent.version + hostedVersionCap, LIMIT.versions - 1) };
        } else {
          if (readOnly && next.status === 'absent' && pointers.length === 0) return legacy;
          check(readOnly && next.status === 'absent' && finalVolume && volumes.length > 0,
            'Buku lanjutan belum terkonfirmasi. Hubungkan ulang untuk memeriksa hasilnya.');
          volumes.pop();
          verifySealed.pop();
        }
        const { storage, id, limit } = finalVolume;
        const head = await storage.readHead();
        check(head, 'Seed buku lanjutan belum tersedia.');
        if (next.status === 'absent' || head.proof.head.version < limit || limit === LIMIT.versions - 1) {
          const activeBook = mountedHostedVolume(workbook.binding, root, volumes, pointers, storage, verifyChain, limit, readOnly);
          const activeDevice = await openIndexedDevice(workbook.binding, true, 'hosted', id);
          try {
            const activeClient = new Layout4(activeBook, activeDevice);
            let activeHistory: AdoptedHistory | undefined;
            const activeOutcome = await activeClient.adoptOwnedWorkbook(history => { activeHistory = history; });
            signal.throwIfAborted();
            check(!readOnly || activeOutcome !== 'pending', 'Simpan terakhir belum terkonfirmasi untuk rollback.');
            return { ...legacy, client: activeClient, outcome: activeOutcome, replayed: activeHistory,
              spreadsheetUrl: spreadsheet(id), limit, close: () => { activeDevice.close(); device.close(); },
              ...(fixture && { legacyClient: client }) };
          } catch (error) {
            activeDevice.close();
            throw error;
          }
        }
        const snapshot = await storage.snapshot();
        check(encodeEqual(snapshot.head, head.proof), 'Head terminal penerus berubah.');
        const local = await openIndexedDevice(workbook.binding, true, 'hosted', id);
        try {
          if (local.read().state?.pending) {
            const terminalBook = mountedHostedVolume(workbook.binding, root, volumes, pointers, storage, verifyChain, limit, readOnly);
            const terminalClient = new Layout4(terminalBook, local);
            const outcome = await terminalClient.adoptOwnedWorkbook();
            check(outcome !== 'pending' && encodeEqual(terminalClient.witness(), snapshot.head),
              'Periksa simpan tertunda pada buku sebelum rollover.');
          }
        } finally {
          local.close();
        }
        volumes.push(snapshot);
        witness = snapshot.head;
        checkpoint = snapshot.checkpoint;
        parent = sealVolume(rootSeal.journalId, id, snapshot.file.ordinal, witness, checkpoint);
        const expected = head;
        const verifyClosed = async () => {
          check(encodeEqual(await storage.readHead() ?? null, expected), 'Head terminal buku lanjutan berubah.');
        };
        verifySealed.push(verifyClosed);
        verifyTerminal = async () => { await checkRoot(); await verifyClosed(); };
      }
    } catch (error) {
      device.close();
      if (error instanceof SheetsWorkbookError && error.code !== 'GT2-BOOK') {
        throw new HostedWorkbookError(error, fileId);
      }
      throw error;
    }
  }

  return { found: fileId !== undefined, identity, email: authenticated.email, open };
}

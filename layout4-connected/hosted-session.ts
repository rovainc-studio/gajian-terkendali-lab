import { Layout4 } from '../engineering/layout4/client';
import type { AdoptedHistory } from '../engineering/layout4/client';
import type { Setup } from '../engineering/layout4/finance';
import { openIndexedDevice } from '../engineering/layout4/indexed-device';
import { ProofHttp, ProofHttpAuthorizationExpired, ProofHttpError } from '../engineering/layout4/sheets-proof/http';
import { HostedWorkbookError, SheetsWorkbookError, findHostedWorkbook, googleOwner, maxVersion } from '../engineering/layout4/sheets-proof/protocol';
import type { Send } from '../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../engineering/layout4/sheets-proof/workbook';
import { check, hash } from '../engineering/layout4/wire';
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

export async function hostedConnection(token: GoogleSession, signal: AbortSignal, expectedIdentity?: string, serverIdentity?: string) {
  const http = new ProofHttp(token, token.expiresAt, signal, (input, init) => fetch(input, init), Date.now, undefined,
    { drive: 360, reads: 600, writes: 180 }, { drive: 250, reads: 1100, writes: 1100 }, true);
  const request: Send = async call => {
    try {
      return await http.send(call);
    } catch (error) {
      if (error instanceof ProofHttpAuthorizationExpired || (error instanceof ProofHttpError && error.status === 401)) {
        throw new HostedAuthorizationExpired();
      }
      throw error;
    }
  };
  const authenticated = await googleOwner(request);
  const { ownerId, account } = authenticated;
  const identity = hash('gt2-hosted-alpha:' + ownerId);
  if ((expectedIdentity && identity !== expectedIdentity) || (serverIdentity && identity !== serverIdentity)) {
    throw new HostedAccountMismatch();
  }
  const run = [identity.slice(0, 8), identity.slice(8, 12), identity.slice(12, 16),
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
    const spreadsheetUrl = 'https://docs.google.com/spreadsheets/d/' + fileId + '/edit';
    const device = await openIndexedDevice(pinned.binding, true, 'hosted');
    try {
      const client = new Layout4(pinned, device);
      let replayed: AdoptedHistory | undefined;
      const outcome = await client.adoptOwnedWorkbook(history => { replayed = history; });
      signal.throwIfAborted();
      return { client, outcome, replayed, spreadsheetUrl, provisioned, close: () => device.close() };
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

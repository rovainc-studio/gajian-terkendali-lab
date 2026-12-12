import type { GoogleSession } from '../../../src/google/oauth';
import { LIMIT, bytes, check } from '../wire';
import { CAP } from './protocol';
import type { Call, Send } from './protocol';

export class ProofHttpError extends Error {
  constructor(readonly status: number, readonly channel: Call['channel']) {
    super('Google menolak permintaan dummy (HTTP ' + status + ').');
  }
}

export class ProofHttpAuthorizationExpired extends Error {
  constructor() { super('Jendela pengujian atau otorisasi dummy berakhir.'); }
}

export class ProofHttpResponseTooLarge extends Error {
  constructor() { super('Respons dummy melampaui batas byte. Verifikasi head sebelum melanjutkan.'); }
}

const permitted = /^https:\/\/(?:www\.googleapis\.com\/drive\/v3\/(?:about|files(?:\/[A-Za-z0-9_-]+(?:\/permissions)?)?)|sheets\.googleapis\.com\/v4\/spreadsheets\/[A-Za-z0-9_-]+(?::(?:getByDataFilter|batchUpdate))?)(?:\?[^#\s]*)?$/;

async function boundedJson(response: Response, limit: number, count: (length: number) => void) {
  const reader = response.body?.getReader();
  check(reader, 'Body respons dummy hilang.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parts: string[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      count(part.value.byteLength);
      if (size > limit) throw new ProofHttpResponseTooLarge();
      parts.push(decoder.decode(part.value, { stream: true }));
    }
    return JSON.parse(parts.join('') + decoder.decode()) as unknown;
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    if (error instanceof ProofHttpResponseTooLarge) throw error;
    throw new Error('Respons dummy hilang, tidak sah, atau terlalu besar. Verifikasi head sebelum melanjutkan.');
  } finally {
    reader.releaseLock();
  }
}

/** One local budget per profile. The two allocated budgets total 240/90/30. */
export class ProofHttp {
  readonly counts = { drive: 0, reads: 0, writes: 0, sentBytes: 0, receivedBytes: 0, statuses: {} as Record<string, number> };
  private busy = false;
  private stopped = false;
  private readonly nextRequest: Record<Call['channel'] | 'shared', number> = { drive: 0, reads: 0, writes: 0, shared: 0 };

  constructor(private readonly session: GoogleSession, private readonly deadline: number,
    private readonly signal: AbortSignal, private readonly fetcher: typeof fetch,
    private readonly clock = Date.now, private readonly sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms)),
    private readonly budget: Readonly<Record<Call['channel'], number>> = CAP, private readonly requestGap: number | Readonly<Record<Call['channel'], number>> = 2100,
    private readonly allowFileListing = false) {}

  private checkWindow(extraMs = 0) {
    const sendAt = this.clock() + extraMs;
    if (!this.stopped && this.session.token && !this.signal.aborted && this.session.expiresAt <= this.deadline &&
      sendAt >= this.session.expiresAt) throw new ProofHttpAuthorizationExpired();
    check(!this.stopped && this.session.token && !this.signal.aborted &&
      sendAt < Math.min(this.deadline, this.session.expiresAt), 'Jendela pengujian atau otorisasi dummy berakhir.');
  }

  readonly send: Send = async call => {
    this.checkWindow();
    check(permitted.test(call.url), 'Endpoint dummy berada di luar daftar izin.');
    const url = new URL(call.url);
    const path = url.pathname;
    const drive = path.startsWith('/drive/');
    const onDriveList = this.allowFileListing && path === '/drive/v3/files' && url.searchParams.has('q') && call.body === undefined;
    const onDriveCreate = path === '/drive/v3/files' && !onDriveList;
    const writes = path.endsWith(':batchUpdate'), rangeRead = path.endsWith(':getByDataFilter');
    check(call.channel === (drive ? 'drive' : writes ? 'writes' : 'reads') &&
      (call.body !== undefined) === (onDriveCreate || writes || rangeRead), 'Metode atau anggaran endpoint dummy tidak cocok.');
    check(!this.busy, 'Satu permintaan aktif per profil dummy.');
    check(!call.body || bytes(call.body) <= LIMIT.batchBytes, 'Permintaan dummy melampaui batas byte.');
    const lane = typeof this.requestGap === 'number' ? 'shared' : call.channel;
    const gap = typeof this.requestGap === 'number' ? this.requestGap : this.requestGap[call.channel];
    this.busy = true;
    try {
      for (let attempt = 0; ; attempt++) {
        const delay = Math.max(0, this.nextRequest[lane] - this.clock());
        this.checkWindow(delay);
        if (delay) await this.sleep(delay);
        this.checkWindow();
        check(this.counts[call.channel] < this.budget[call.channel], 'Batas permintaan profil dummy tercapai.');
        this.counts[call.channel]++;
        this.counts.sentBytes += bytes(call.body ?? '');
        this.nextRequest[lane] = this.clock() + gap;
        let response: Response;
        try {
          response = await this.fetcher(call.url, {
            method: call.body === undefined ? 'GET' : 'POST', body: call.body,
            headers: { Authorization: 'Bearer ' + this.session.token, ...(call.body ? { 'Content-Type': 'application/json' } : {}) },
            cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
            signal: AbortSignal.any([this.signal, AbortSignal.timeout(Math.min(20_000, this.deadline - this.clock(), this.session.expiresAt - this.clock()))]),
          });
        } catch {
          throw new Error('Respons Google belum pasti. Jangan ulangi penulisan sebelum memeriksa pending.');
        }
        const code = String(response.status);
        this.counts.statuses[code] = (this.counts.statuses[code] ?? 0) + 1;
        if (response.ok) return await boundedJson(response, LIMIT.routineBytes, length => { this.counts.receivedBytes += length; });
        void response.body?.cancel().catch(() => undefined);
        if (response.status === 401 || response.status === 403) this.stopped = true;
        // Drive creates and Sheets writes are always checked from pending, never retried by HTTP.
        const safe = call.channel === 'reads' || call.channel === 'drive' && call.body === undefined;
        const header = response.headers.get('Retry-After');
        const jitter = 100 + Math.floor(Math.random() * 150);
        const retryAt = header === null ? 500 * (2 ** attempt) + jitter : /^\d+$/.test(header) ?
          Number(header) * 1000 : Math.max(0, Date.parse(header) - this.clock());
        if (response.status !== 429 || !safe || attempt >= 2 || !Number.isFinite(retryAt) || retryAt > 5000) {
          throw new ProofHttpError(response.status, call.channel);
        }
        this.nextRequest[lane] = Math.max(this.nextRequest[lane], this.clock() + retryAt);
      }
    } finally { this.busy = false; }
  };
}

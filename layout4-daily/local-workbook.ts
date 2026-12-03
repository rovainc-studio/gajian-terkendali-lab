import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { verifyArchive } from '../engineering/layout4/client';
import type { RecordEntry, Setup, State } from '../engineering/layout4/finance';
import { bootstrap, prepare, readPlan, verifyTrusted, verifyView } from '../engineering/layout4/journal';
import type { Batch, ReadPlan } from '../engineering/layout4/journal';
import { MockWorkbook } from '../engineering/layout4/mock';
import { DenseSheetsGrid } from '../engineering/layout4/sheets-grid';
import { LIMIT, check, decode, encode, encodeEqual } from '../engineering/layout4/wire';
import type { Proof } from '../engineering/layout4/wire';
import { binding, time } from './fixture';
import { endpoint } from './session';

async function payload(request: IncomingMessage, max: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  // Keep the response available on an over-limit upload instead of destroying the socket on iterator return.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > max) {
      request.resume();
      throw new Error('Payload workbook latihan melampaui batas lokal.');
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}

export function localWorkbook(): Plugin {
  let current: { book: MockWorkbook; opening: string } | undefined;

  function rejectAccess(request: IncomingMessage) {
    return request.socket.remoteAddress !== '127.0.0.1' || request.method !== 'POST' || !request.headers.host || !/^127\.0\.0\.1:[0-9]{1,5}$/.test(request.headers.host) ||
      request.headers.origin !== 'http://' + request.headers.host || request.headers['content-type'] !== 'application/json';
  }

  function readRange(plan: ReadPlan) {
    check(plan && plan.active && [plan.active.first, plan.active.count, plan.guard, plan.manifest].every(Number.isSafeInteger) &&
      plan.active.first > 0 && plan.active.count >= 0 && plan.active.count <= LIMIT.operations &&
      plan.active.first + plan.active.count <= LIMIT.versions && plan.guard >= 0 && plan.guard < LIMIT.versions &&
      plan.manifest >= -1 && plan.manifest < LIMIT.versions &&
      (plan.row === undefined || Number.isSafeInteger(plan.row) && plan.row > 0 && plan.row < LIMIT.versions) &&
      Array.isArray(plan.cells) && plan.cells.length <= 1024 && plan.cells.every(key => typeof key === 'string' && /^(ib|ih|t)\//.test(key)),
    'Rencana baca sintetis tidak sah.');
    return plan;
  }

  async function handle(request: IncomingMessage, response: ServerResponse, next: () => void) {
    const route = request.url ?? '';
    if (!route.startsWith(endpoint + '/')) return next();
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (rejectAccess(request)) {
      response.writeHead(403).end('Akses workbook latihan dibatasi ke origin loopback yang sama.');
      return;
    }
    try {
      const command = route.slice(endpoint.length + 1);
      const input = await payload(request, command === 'restore' ? LIMIT.archiveBytes + 4_000_000 : LIMIT.batchBytes + 1_000_000);
      if (command === 'setup') {
        const setup = input as Setup;
        const opening = bootstrap(binding, setup).proof.digest;
        check(setup.recordedAt === time, 'Tanggal setup harus memakai fixture lokal.');
        check(!current || current.opening === opening, 'Workbook lokal sudah dibuat. Pulihkan memakai bukti terpisah.');
        current ??= { book: new MockWorkbook(binding, setup, undefined, new DenseSheetsGrid()), opening };
      } else if (command === 'restore') {
        const { archive, witness } = input as { archive: string; witness: Proof };
        check(typeof archive === 'string', 'Arsip sintetis diperlukan.');
        verifyTrusted(binding, witness);
        if (current) {
          check(encodeEqual(current.book.currentForEmulator().proof, witness), 'Bukti harus cocok dengan workbook aktif.');
          check(current.book.exportRaw() === archive, 'Arsip harus cocok dengan workbook aktif. Root workbook tidak diganti.');
        } else {
          const verified = verifyArchive(binding, archive, witness, new DenseSheetsGrid());
          const { setup } = JSON.parse(archive) as { setup: Setup };
          current = { book: verified.workbook, opening: bootstrap(binding, setup).proof.digest };
        }
      } else {
        check(current, 'Workbook sintetis lokal belum tersedia. Pulihkan arsip dan bukti terpisah.');
        const { book } = current;
        switch (command) {
          case 'read':
            response.end(book.read(readRange(input as ReadPlan)));
            return;
          case 'preflight': {
            const { plan, batch } = input as { plan: ReadPlan; batch: string };
            check(typeof batch === 'string', 'Batch latihan tidak sah.');
            book.preflight(readRange(plan), batch);
            break;
          }
          case 'atomic': {
            check(typeof input === 'string', 'Batch latihan tidak sah.');
            const batch = decode<Batch>(input);
            const { intent } = decode<RecordEntry>(batch.record);
            check(intent.recordedAt === time, 'Waktu transaksi harus memakai fixture lokal.');
            const prior = book.currentForEmulator();
            const plan = readPlan(prior.proof, decode<State>(prior.checkpoint), intent);
            const view = verifyView(binding, prior.proof, plan, book.read(plan, false));
            const exact = prepare(prior.proof, view.state, view.active, view.cells, view.view.row, intent);
            check(encodeEqual(batch, exact) && input === encode(exact), 'Batch latihan berbeda dari jurnal terverifikasi.');
            book.preflight(plan, input);
            book.atomic(input);
            break;
          }
          case 'archive':
            response.end(book.exportRaw());
            return;
          default:
            response.writeHead(404).end('Perintah workbook sintetis tidak tersedia.');
            return;
        }
      }
      response.end();
    } catch (error) {
      response.writeHead(409).end(error instanceof Error ? error.message : 'Workbook sintetis lokal gagal.');
    }
  }

  return {
    name: 'layout4-local-workbook',
    configureServer(server) { server.middlewares.use((req, res, next) => { void handle(req, res, next); }); },
    configurePreviewServer(server) { server.middlewares.use((req, res, next) => { void handle(req, res, next); }); },
  };
}

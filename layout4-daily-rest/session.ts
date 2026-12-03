import { Layout4, MemoryDevice } from '../engineering/layout4/client';
import type { Setup } from '../engineering/layout4/finance';
import { bootstrap } from '../engineering/layout4/journal';
import { ProofHttp, ProofHttpError } from '../engineering/layout4/sheets-proof/http';
import { CAP } from '../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../engineering/layout4/sheets-proof/workbook';
import { check, encodeEqual } from '../engineering/layout4/wire';
import { OWNER, RUN, SheetsProvider } from './provider-fixture';

const token = 'fixture-only';

function fixtureFetch(provider: SheetsProvider): typeof fetch {
  return async (url, init) => {
    check(typeof url === 'string' && new Headers(init?.headers).get('Authorization') === 'Bearer ' + token,
      'Kandidat REST hanya menerima sesi fixture.');
    init?.signal?.throwIfAborted();
    const path = new URL(url).pathname;
    const channel = path.startsWith('/drive/') ? 'drive' : path.endsWith(':batchUpdate') ? 'writes' : 'reads';
    const body = init?.body;
    check(init?.method === (typeof body === 'string' ? 'POST' : 'GET') && (body == null || typeof body === 'string'),
      'Metode fixture REST tidak cocok.');
    try {
      const result = await provider.send({ channel, url, ...(typeof body === 'string' ? { body } : {}) });
      return Response.json(result);
    } catch (error) {
      if (error instanceof ProofHttpError) return new Response(null, { status: error.status });
      throw error;
    }
  };
}

export async function createRestDaily(setup: Setup, clock: () => Date, provider = new SheetsProvider()) {
  // Run the proof's pacing and caps on a virtual clock, without delaying the local UI.
  let now = Date.now();
  const deadline = now + CAP.minutes * 60_000;
  const http = new ProofHttp({ token, expiresAt: deadline }, deadline, new AbortController().signal,
    fixtureFetch(provider), () => now, async ms => { now += ms; });
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, setup, http.send, OWNER);
  const witness = bootstrap(workbook.binding, setup).proof;
  check(encodeEqual(witness, invitation.witness), 'Bukti awal berbeda dari fixture independen.');
  const client = new Layout4(workbook, new MemoryDevice(), clock);
  await client.pair(witness);
  return client;
}

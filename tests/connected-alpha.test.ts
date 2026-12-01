import { describe, expect, it, vi } from 'vitest';
import { ConnectedGoogle, normalizeWorkbook } from '../src/native-preview/alpha/connected/transport';
import { seed, income, correction } from '../src/native-preview/alpha/connected/fixture';
import { seal } from '../src/native-preview/alpha/incremental/model';
import { replay } from '../src/native-preview/alpha/incremental/replay';
import { checkLocal } from '../src/native-preview/alpha/incremental/checkpoint';

const binding = { fileId: 'fake-dummy-sheet', datasetId: 'gt2-connected-00000000-0000-4000-8000-000000000001' };
const session = () => ({ token: 'synthetic-session', expiresAt: Date.now() + 60_000 });
const wire = (fields: object) => Response.json(fields);
const client = (fetcher: typeof fetch, initial = session(), signal = new AbortController().signal) =>
  new ConnectedGoogle(initial, signal, fetcher);

describe('connected dummy boundary', () => {
  it.each(['dummy-existing', 'gt2-connected-bad-query', "gt2-connected-' or true"])('rejects foreign dataset %s before any network', async datasetId => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(client(fetcher).open({ ...binding, datasetId })).rejects.toThrow(/bukan dummy Connected|Identitas target dummy/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([[], [{ id: 'unrelated-dummy-target' }], [{ id: binding.fileId }, { id: binding.fileId }]])(
    'requires exactly one owned app-private discovery match', async (...args) => {
      const files = args;
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(wire({ files }));
      await expect(client(fetcher).open(binding)).rejects.toThrow('unik tidak ditemukan');
      expect(fetcher).toHaveBeenCalledTimes(1);
      const [url, init] = fetcher.mock.calls[0];
      expect(new URL(String(url)).searchParams.get('q')).toContain("appProperties has { key='gt2Dataset'");
      expect(init).toMatchObject({ method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
        referrerPolicy: 'no-referrer', headers: { Authorization: 'Bearer synthetic-session' } });
      expect(url).not.toContain('synthetic-session');
    },
  );

  it('refuses paginated discovery and invalid or foreign workbook targets', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(wire({ nextPageToken: 'more', files: [{ id: binding.fileId }] }));
    await expect(client(fetcher).open(binding)).rejects.toThrow('unik tidak ditemukan');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(() => normalizeWorkbook(binding, { spreadsheetId: 'another-dummy-id', sheets: [] })).toThrow('Target');
  });

  it('redacts the body of Google errors and refuses an expired or aborted session', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('synthetic-id-or-other-private-fields', { status: 403 }));
    await expect(client(fetcher).open(binding)).rejects.toThrow('Drive menolak GET (HTTP 403)');
    await expect(client(fetcher, { token: 'expired', expiresAt: 0 }).open(binding)).rejects.toThrow('Sesi OAuth');
    await expect(client(fetcher, session(), AbortSignal.abort()).open(binding)).rejects.toThrow('Sesi OAuth');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('seeds, corrects and independently reconciles the literal fixture through K05', async () => {
    const genesis = await seal(binding.datasetId, null, seed[0]);
    const baseline = await seal(binding.datasetId, genesis, seed[1]);
    const sent = await seal(binding.datasetId, baseline, income(2));
    const history = [genesis, baseline, sent];
    const { snapshot } = replay(history);
    const corrected = await seal(binding.datasetId, sent, correction(snapshot));
    const result = replay([...history, corrected]);
    expect(result.snapshot.events).toEqual(snapshot.events);
    expect(result.snapshot.audit).toHaveLength(1);
    expect(result.projection).toMatchObject({ balances: { tracked: '200000' }, reconciliation: { difference: '0' } });
    expect(result.snapshot.transactionDetails.get(sent.intent.id)?.note).toMatch(/^=1\+1/);
  });

  it('rejects extra checkpoint data before storage', () => {
    const accepted = { ...binding, version: 1, digest: 'a'.repeat(64) };
    expect(() => checkLocal(binding, { accepted, pending: { version: 2, digest: 'b'.repeat(64), id: 'one' } })).not.toThrow();
    expect(() => checkLocal(binding, { accepted: { ...accepted, token: 'dummy-token' } as typeof accepted }))
      .toThrow('Checkpoint');
  });
});

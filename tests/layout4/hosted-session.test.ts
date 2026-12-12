import { afterEach, expect, it, vi } from 'vitest';
import { hostedConnection, HostedAccountMismatch, HostedAuthorizationExpired } from '../../layout4-connected/hosted-session';
import { fileCreate } from '../../engineering/layout4/sheets-proof/protocol';
import { hash } from '../../engineering/layout4/wire';
import { SheetsProvider } from '../../layout4-daily-rest/provider-fixture';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('surfaces an expired Google session and permits discovery after a fresh login', async () => {
  vi.useFakeTimers();
  const now = Date.now();
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ user: { permissionId: 'test', emailAddress: 'test@example.invalid' } }))
    .mockResolvedValueOnce(Response.json({ files: [] }));
  vi.stubGlobal('fetch', fetcher);

  await expect(hostedConnection({ token: 'old', expiresAt: now }, new AbortController().signal))
    .rejects.toBeInstanceOf(HostedAuthorizationExpired);
  expect(fetcher).not.toHaveBeenCalled();

  await expect(hostedConnection({ token: 'old', expiresAt: now + 10_000 }, new AbortController().signal))
    .rejects.toBeInstanceOf(HostedAuthorizationExpired);
  expect(fetcher).toHaveBeenCalledTimes(1);

  const reopened = hostedConnection({ token: 'fresh', expiresAt: now + 10_000 }, new AbortController().signal);
  const result = expect(reopened).resolves.toMatchObject({ found: false });
  await vi.advanceTimersByTimeAsync(1200);
  await result;
  expect(fetcher.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'GET', 'GET']);
});

it('preserves an access refusal as distinct from expired authorization', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
  await expect(hostedConnection({ token: 'test', expiresAt: Date.now() + 10_000 }, new AbortController().signal))
    .rejects.toMatchObject({ status: 403 });
});

it('rejects a different account before workbook discovery', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({
    user: { permissionId: 'other', emailAddress: 'other@example.invalid' },
  }));
  vi.stubGlobal('fetch', fetcher);
  await expect(hostedConnection({ token: 'test', expiresAt: Date.now() + 10_000 }, new AbortController().signal, 'a'.repeat(64)))
    .rejects.toBeInstanceOf(HostedAccountMismatch);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toContain('/drive/v3/about?');
});

it('stops Hosted login before recovery or creation when Drive finds an unprovisioned workbook with the exact marker', async () => {
  vi.useFakeTimers();
  const identity = hash('gt2-hosted-alpha:' + new SheetsProvider().principal);
  const run = identity.slice(0, 32).replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
  const provider = new SheetsProvider('hosted-alpha', run);
  await provider.send(fileCreate(run, 'hosted-alpha'));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const channel = new URL(url).hostname === 'sheets.googleapis.com' ? 'reads' : 'drive';
    return Response.json(await provider.send({ channel, url, body: init.body as string | undefined }));
  }));

  const connection = hostedConnection({ token: 'test', expiresAt: Date.now() + 20_000 }, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(1200);
  const found = await connection;
  expect(found.found).toBe(true);
  const rejected = expect(found.open()).rejects.toMatchObject({ code: 'GT2-TAB', detail: 'NAMA' });
  await vi.advanceTimersByTimeAsync(3500);
  await rejected;
  expect(provider.calls.slice(1).map(call => call.channel)).toEqual(['drive', 'drive', 'drive', 'drive', 'reads']);
  expect(provider.calls.slice(1).every(call => call.body === undefined)).toBe(true);
});

it('stops before dispatch when pacing would overrun the Google token lifetime', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({
    user: { permissionId: 'test', emailAddress: 'test@example.invalid' },
  }));
  vi.stubGlobal('fetch', fetcher);
  await expect(hostedConnection({ token: 'test', expiresAt: Date.now() + 500 }, new AbortController().signal))
    .rejects.toBeInstanceOf(HostedAuthorizationExpired);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

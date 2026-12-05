import { afterEach, expect, it, vi } from 'vitest';
import { hostedConnection, HostedAccountMismatch, HostedAuthorizationExpired } from '../../layout4-connected/hosted-session';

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

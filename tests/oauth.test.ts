import { afterEach, expect, test, vi } from 'vitest';
import { authorize, DRIVE_FILE_SCOPE, revokeIdentity } from '../src/google/oauth';

function stubGoogle() {
  const popup = vi.fn();
  const init = vi.fn((_options: {
    callback: (response: object) => void;
    error_callback: (response: object) => void;
  }) => ({ requestAccessToken: popup }));
  const revoke = vi.fn((_token: string, callback: (response: object) => void) => callback({ successful: true }));
  vi.stubGlobal('window', { google: { accounts: { oauth2: { initTokenClient: init, revoke } } }, setTimeout, clearTimeout });
  return { init, popup, revoke };
}

afterEach(() => vi.unstubAllGlobals());

test('GIS meminta drive.file saja dan mengembalikan masa berlaku', async () => {
  const { init, popup } = stubGoogle();
  const result = authorize('dummy-client', new AbortController().signal);
  expect(init).toHaveBeenCalledWith(expect.objectContaining({
    client_id: 'dummy-client', scope: DRIVE_FILE_SCOPE, include_granted_scopes: false,
  }));
  expect(popup).toHaveBeenCalledWith({ prompt: 'select_account consent' });
  init.mock.calls[0][0].callback({ scope: DRIVE_FILE_SCOPE, access_token: 'mock-token', expires_in: '60' });
  expect(await result).toEqual({ token: 'mock-token', expiresAt: expect.any(Number) });
});

test('denied consent, pop-up tertutup dan scope yang lebih luas ditolak', async () => {
  const { init } = stubGoogle();
  const signal = new AbortController().signal;
  const denied = authorize('dummy-client', signal);
  init.mock.calls[0][0].callback({ error: 'access_denied' });
  await expect(denied).rejects.toThrow('Izin akses file ditolak');
  const closed = authorize('dummy-client', signal);
  init.mock.calls[1][0].error_callback({ type: 'popup_closed' });
  await expect(closed).rejects.toThrow('ditutup');
  const broad = authorize('dummy-client', signal);
  init.mock.calls[2][0].callback({ scope: DRIVE_FILE_SCOPE + ' email', access_token: 'mock-token', expires_in: 60 });
  await expect(broad).rejects.toThrow('drive.file');
});

test.each(['', 'select_account'] as const)('GIS memakai prompt Hosted yang diminta (%j)', async prompt => {
  const { init, popup } = stubGoogle();
  const result = authorize('dummy-client', new AbortController().signal, prompt);
  expect(popup).toHaveBeenCalledExactlyOnceWith({ prompt });
  init.mock.calls[0][0].callback({ scope: DRIVE_FILE_SCOPE, access_token: 'mock-token', expires_in: 60 });
  await expect(result).resolves.toMatchObject({ token: 'mock-token' });
});

test('disconnect membatalkan otorisasi tertunda dan menyediakan pencabutan izin', async () => {
  const { init, revoke } = stubGoogle();
  const controller = new AbortController();
  const cancelled = authorize('dummy-client', controller.signal);
  controller.abort();
  init.mock.calls[0][0].callback({ scope: DRIVE_FILE_SCOPE, access_token: 'mock-token', expires_in: 60 });
  await expect(cancelled).rejects.toThrow('dibatalkan');
  expect(await revokeIdentity('mock-token')).toBe(true);
  expect(revoke).toHaveBeenCalledOnce();
});

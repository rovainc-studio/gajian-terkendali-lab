export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_URL = 'https://accounts.google.com/gsi/client';

type TokenResponse = {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
};

type OAuth2 = {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    login_hint?: string;
    callback: (response: TokenResponse) => void;
    error_callback: (error: { type?: string }) => void;
  }): { requestAccessToken(options: { prompt: string }): void };
  revoke(token: string, callback: (response: { error?: string; successful?: boolean }) => void): void;
};

export type GoogleSession = Readonly<{ token: string; expiresAt: number }>;

function getOAuth(): OAuth2 | undefined {
  return (window as Window & { google?: { accounts?: { oauth2?: OAuth2 } } }).google?.accounts?.oauth2;
}

let loading: Promise<void> | undefined;

export function loadIdentity(): Promise<void> {
  if (getOAuth()) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_URL;
    script.async = true;
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error('Google Identity Services gagal dimuat. Muat ulang halaman untuk mencoba lagi.'));
    };
    const timer = window.setTimeout(fail, 15_000);
    script.onload = () => {
      window.clearTimeout(timer);
      if (getOAuth()) resolve();
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export function authorize(clientId: string, signal: AbortSignal,
  prompt: '' | 'select_account' | 'select_account consent' = 'select_account consent', loginHint?: string): Promise<GoogleSession> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const oauth = getOAuth();
    if (!oauth) throw new Error('Google Identity Services belum siap.');
    const abort = () => reject(new Error('Permintaan izin dibatalkan.'));
    signal.addEventListener('abort', abort, { once: true });
    const finish = () => signal.removeEventListener('abort', abort);
    try {
      const client = oauth.initTokenClient({
        client_id: clientId,
        scope: DRIVE_FILE_SCOPE,
        include_granted_scopes: false,
        ...(loginHint && { login_hint: loginHint }),
        callback(response) {
          finish();
          if (signal.aborted) return;
          if (response.error === 'access_denied') {
            reject(new Error('Izin akses file ditolak. Pilih Hubungkan Google untuk mencoba lagi.'));
            return;
          }
          const scopes = response.scope?.trim().split(/\s+/);
          const seconds = Number(response.expires_in);
          if (response.error || !response.access_token || !Number.isFinite(seconds) || seconds <= 0 ||
              scopes?.length !== 1 || scopes[0] !== DRIVE_FILE_SCOPE) {
            reject(new Error('Google tidak memberikan izin drive.file yang diperlukan. Periksa konfigurasi OAuth.'));
            return;
          }
          resolve({ token: response.access_token, expiresAt: Date.now() + seconds * 1000 });
        },
        error_callback(error) {
          finish();
          reject(new Error(error.type === 'popup_closed'
            ? 'Jendela izin ditutup. Pilih Hubungkan Google untuk mencoba lagi.'
            : 'Jendela izin gagal dibuka. Izinkan pop-up Google dan coba lagi.'));
        },
      });
      client.requestAccessToken({ prompt });
    } catch {
      finish();
      reject(new Error('Izin Google gagal dimulai. Periksa konfigurasi klien dan origin.'));
    }
  });
}

export function revokeIdentity(token: string): Promise<boolean> {
  return new Promise(resolve => {
    const oauth = getOAuth();
    if (!oauth) return resolve(false);
    const timer = window.setTimeout(() => resolve(false), 8000);
    const finish = (success: boolean) => {
      window.clearTimeout(timer);
      resolve(success);
    };
    try {
      oauth.revoke(token, response => finish(response.successful === true && !response.error));
    } catch {
      finish(false);
    }
  });
}

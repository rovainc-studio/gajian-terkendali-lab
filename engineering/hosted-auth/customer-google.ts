import { AuthError, digest } from './security';

const spreadsheet = /^\/v4\/spreadsheets\/[A-Za-z0-9_-]+(?::(?:getByDataFilter|batchUpdate))?$/;
const driveRead = /^\/drive\/v3\/(?:about|files(?:\/[A-Za-z0-9_-]+(?:\/permissions)?)?)$/;
const driveParameters = new Set(['fields', 'q', 'pageSize', 'corpora', 'spaces', 'includePermissionsForView']);
const sheetParameters = new Set(['fields', 'ranges', 'prettyPrint']);
export const GOOGLE_PROXY = '/auth/google/';

export function googleTarget(url: URL, method: string) {
  const path = url.pathname.slice(GOOGLE_PROXY.length - 1);
  const drive = path.startsWith('/drive/');
  const create = method === 'POST' && path === '/drive/v3/files' && url.search === '?fields=id';
  const sheetPost = path.endsWith(':getByDataFilter') || path.endsWith(':batchUpdate');
  if (url.search.length > 8192 || !(drive
    ? create || method === 'GET' && driveRead.test(path)
    : spreadsheet.test(path) && method === (sheetPost ? 'POST' : 'GET'))) throw new AuthError(400);
  const seen = new Set<string>();
  for (const key of url.searchParams.keys()) {
    if (seen.has(key) || (drive ? !driveParameters.has(key) : !sheetParameters.has(key))) throw new AuthError(400);
    seen.add(key);
  }
  const target = 'https://' + (drive ? 'www.googleapis.com' : 'sheets.googleapis.com') + path + url.search;
  return { target, create };
}

export async function readCustomerBody(request: Request, limit: number) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) throw new AuthError(400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  const parts: string[] = [];
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > limit) throw new AuthError(400);
      parts.push(decoder.decode(part.value, { stream: true }));
    }
    return parts.join('') + decoder.decode();
  } catch {
    throw new AuthError(400);
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function requestField(request: Request, key: string) {
  const body = await readCustomerBody(request, 4096);
  try {
    const value = JSON.parse(body)?.[key];
    if (typeof value === 'string' && value.length <= 2048) return value;
  } catch { /* Invalid request JSON. */ }
  throw new AuthError(400);
}

export async function workbookPurpose(body: string) {
  try {
    const file = JSON.parse(body);
    const properties = Object.entries(file?.appProperties ?? {}).sort(([a], [b]) => a.localeCompare(b));
    if (file?.mimeType !== 'application/vnd.google-apps.spreadsheet' || !properties.length ||
        properties.length > 12 || properties.some(([key, value]) => !/^[\w-]{1,80}$/.test(key) ||
          typeof value !== 'string' || !/^[\w:-]{1,128}$/.test(value))) throw new AuthError(400);
    return digest(JSON.stringify(properties));
  } catch {
    throw new AuthError(400);
  }
}

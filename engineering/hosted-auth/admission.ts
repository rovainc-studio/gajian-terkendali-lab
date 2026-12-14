import { AuthError, base64url, encoder, fromBase64url, noncePattern } from './security';

export interface AdmissionBinding {
  getByName(name: string): { fetch(request: Request): Promise<Response> };
}
export const admissionLimits = {
  start: { daily: 1_500, minute: 24, subject: 6 },
  'proxy-ingress': { daily: 20_000, minute: 420 },
  'session-ingress': { daily: 180, minute: 12 },
  'verified-state': { daily: 1_200, minute: 72, perSession: 12 },
  'verified-logout': { daily: 240, minute: 24, perSession: 3 },
  'verified-flow': { daily: 1_680, minute: 144 },
  'lynk-ingress': { daily: 120, minute: 12 },
  proxy: { subject: 360 },
} as const;
export type AdmissionLane = keyof typeof admissionLimits;
export const isAggregateAdmission = (lane: AdmissionLane) => lane.endsWith('-ingress');

export async function admit(binding: AdmissionBinding | undefined, lane: AdmissionLane, subject?: string) {
  const aggregate = isAggregateAdmission(lane);
  if (!binding || (aggregate ? subject !== undefined : !subject || !noncePattern.test(subject))) {
    throw new AuthError(503);
  }
  let status: number;
  try {
    status = (await binding.getByName('gt2-customer-admission-v1').fetch(
      new Request('https://gt2-admission.invalid/' + lane, { method: 'POST', body: subject }),
    )).status;
  } catch {
    throw new AuthError(503);
  }
  if (status === 429) throw new AuthError(429);
  if (status !== 204) throw new AuthError(503);
}

export async function admitStart(binding: AdmissionBinding | undefined, request: Request, secret: string) {
  // Trust only Cloudflare's ingress address. Keep one bucket per IPv6 /64.
  const ip = request.headers.get('CF-Connecting-IP');
  if (!binding || !noncePattern.test(secret) || !ip || !/^[0-9a-f:.]{2,45}$/i.test(ip)) throw new AuthError(503);
  let address: string;
  try {
    address = new URL('http://' + (ip.includes(':') ? '[' + ip + ']' : ip)).hostname;
  } catch {
    throw new AuthError(503);
  }
  if (address.startsWith('[')) {
    const [left, right] = address.slice(1, -1).split('::');
    const front = left ? left.split(':') : [];
    const back = right ? right.split(':') : [];
    const parts = right === undefined ? front : [...front, ...Array(8 - front.length - back.length).fill('0'), ...back];
    address = parts.slice(0, 6).join(':') === '0:0:0:0:0:ffff' ? parts.slice(6).join(':') : parts.slice(0, 4).join(':');
  }
  const key = await crypto.subtle.importKey('raw', fromBase64url(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const tag = await crypto.subtle.sign('HMAC', key, encoder.encode('gt2-admission-ip-v1:' + address));
  await admit(binding, 'start', base64url(new Uint8Array(tag)));
}

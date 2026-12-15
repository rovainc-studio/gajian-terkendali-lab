import { Buffer } from 'node:buffer';
import { resolveTxt } from 'node:dns/promises';
import { dkimVerify } from 'mailauth/lib/dkim/verify.js';
import { parse } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';
import PostalMime from 'postal-mime';
import { readCustomerBody, parseBody } from './customer-google';
import { emailPattern } from './customer-identity';
import { entitlements, orderIdentity } from './entitlement';
import { lynkIssuance } from './lynk-issuer';
import { AuthError, equalNonce, noncePattern } from './security';
import type { SessionDatabase } from './store';

const sender = 'notification@lynk.id';
const subject = 'Sales notification';
const maxRawBytes = 64_000;
const maxAge = 24 * 60 * 60 * 1000;
const signedFields = ['from', 'to', 'subject', 'date', 'mime-version', 'content-type', 'content-transfer-encoding'];
const deliveryEmail = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];
type ResolveTxt = typeof resolveTxt;

function elements(node: Node): Element[] {
  if (!('childNodes' in node)) return [];
  return node.childNodes.flatMap(child => 'tagName' in child ? [child, ...elements(child)] : elements(child));
}

function text(node: Node): string {
  if ('value' in node && node.nodeName === '#text') return node.value;
  return 'childNodes' in node ? node.childNodes.map(text).join(' ') : '';
}

function htmlOrder(html: string): { reference: string; buyer: string } {
  const nodes = elements(parse(html));
  const orders = nodes.filter(node => node.tagName === 'p' && /^TRX ID\s*:/i.test(text(node).trim()));
  const buyerFields = nodes.filter(node => node.tagName === 'span' && /^Order from\b/i.test(text(node).trim()));
  if (orders.length !== 1 || buyerFields.length !== 1) throw new AuthError(400);
  const reference = /^TRX ID:\s*([a-f0-9]{32})$/i.exec(text(orders[0]).trim())?.[1];
  const orderSection = orders[0].parentNode;
  const title = orderSection?.childNodes.filter(node => 'tagName' in node && node.tagName === 'h3');
  const buyerSection = buyerFields[0].parentNode;
  const spans = buyerSection?.childNodes.filter(node => 'tagName' in node && node.tagName === 'span');
  const buyer = spans?.[0] === buyerFields[0] && spans[1] && text(spans[1]).trim().toLowerCase();
  if (!reference || title?.length !== 1 || text(title[0]).trim() !== 'TRANSACTION DETAIL' ||
      !buyer || buyer.length > 254 || !deliveryEmail.test(buyer)) throw new AuthError(400);
  return { reference, buyer };
}

export async function verifyLynkMerchantMail(raw: Uint8Array, merchant: string, cutoff: number, receivedAt: number,
  now: number, lookup: ResolveTxt = resolveTxt) {
  if (raw.length > maxRawBytes || !Number.isSafeInteger(cutoff) || cutoff <= 0 ||
      !Number.isSafeInteger(receivedAt) || receivedAt < cutoff || receivedAt < now - maxAge ||
      receivedAt > now + 60_000) throw new AuthError(400);

  const verified = await dkimVerify(Buffer.from(raw), {
    strict: true, maxSignatures: 4, curTime: new Date(now),
    resolver: async (name, rrtype) => {
      if (rrtype !== 'TXT' || !/^[a-z0-9_-]{1,63}\._domainkey\.lynk\.id$/i.test(name)) {
        throw Object.assign(new Error('Untrusted DKIM selector'), { code: 'ENOTFOUND' });
      }
      return lookup(name);
    },
  });
  if (verified.results.some(result => result.signingDomain === 'lynk.id' && result.status.result === 'temperror')) {
    throw new AuthError(503);
  }
  const signed = verified.results.some(result => {
    const keys = result.signingHeaders?.keys.toLowerCase().split(/\s*:\s*/) ?? [];
    return result.signingDomain === 'lynk.id' && result.status.result === 'pass' && !result.status.testing &&
      result.signatureTimeValid === true && result.canonBodyLengthLimited === false &&
      result.canonBodyLength === result.canonBodyLengthTotal && signedFields.every(key => keys.includes(key));
  });
  if (!signed) throw new AuthError(400);

  const mail = await PostalMime.parse(raw, { maxNestingDepth: 4 });
  const signedDate = Date.parse(mail.date ?? '');
  if (mail.from?.address?.toLowerCase() !== sender || mail.subject !== subject || mail.to?.length !== 1 ||
      mail.to[0].address?.toLowerCase() !== merchant || !mail.html || mail.attachments.length ||
      !Number.isFinite(signedDate) || signedDate < cutoff || Math.abs(receivedAt - signedDate) > 60 * 60 * 1000 ||
      signedFields.some(key => mail.headers.filter(header => header.key === key).length !== 1) ||
      !mail.headers.some(header => header.key === 'content-type' && /^text\/html\b/i.test(header.value))) {
    throw new AuthError(400);
  }
  return htmlOrder(mail.html);
}

export type LynkFulfillmentEnv = {
  GT2_AUTH_DB: SessionDatabase;
  GT2_ORDER_KEY: string;
  GT2_FULFILLMENT_TOKEN?: string;
  GT2_FULFILLMENT_MERCHANT?: string;
  GT2_FULFILLMENT_CUTOFF_MS?: string;
};

export async function fulfillLynkRequest(request: Request, env: LynkFulfillmentEnv, now: () => number, lookup?: ResolveTxt) {
  const token = env.GT2_FULFILLMENT_TOKEN;
  const merchant = env.GT2_FULFILLMENT_MERCHANT?.trim().toLowerCase();
  const cutoff = Number(env.GT2_FULFILLMENT_CUTOFF_MS);
  if (!token || !noncePattern.test(token) || !merchant || !emailPattern.test(merchant) ||
      !Number.isSafeInteger(cutoff) || cutoff <= 0) throw new AuthError(403);
  const credential = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!equalNonce(token, credential ?? null)) throw new AuthError(403);
  const body = parseBody(await readCustomerBody(request, 92_000));
  if (body.mode === 'probe' && Object.keys(body).length === 1) return { result: 'probe-ok' };
  const { raw, receivedAt, acceptanceReference } = body;
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(raw) || typeof receivedAt !== 'number') {
    throw new AuthError(400);
  }
  if (acceptanceReference !== undefined &&
      (typeof acceptanceReference !== 'string' || !/^[a-f0-9]{32}$/.test(acceptanceReference))) throw new AuthError(400);
  const { reference, buyer } = await verifyLynkMerchantMail(Buffer.from(raw, 'base64url'), merchant, cutoff, receivedAt, now(), lookup);
  if (acceptanceReference !== undefined && acceptanceReference !== reference) throw new AuthError(400);
  const order = await orderIdentity('lynk.' + reference);
  if (!await entitlements(env.GT2_AUTH_DB).lynkPaid(order)) return { result: 'awaiting-proof' };
  const issuer = lynkIssuance(env.GT2_ORDER_KEY, reference, buyer, 'activate');
  const reservation = await env.GT2_AUTH_DB.withSession('first-primary').prepare(issuer.sql).first<{ confirmation: string }>();
  if (!reservation) return { result: 'held' };
  const receipt = issuer.sign(reservation.confirmation, now());
  return { result: 'ready', buyer, order, receipt, expiresAt: Number(reservation.confirmation.split('.')[2]) * 1000 };
}

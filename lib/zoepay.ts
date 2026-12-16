import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Zoe Pay (zoepayhub.com) is the shop's only payment gateway: Mobile Money
 * (MTN, Telecel, AirtelTigo) or a bank card on Zoe Pay's hosted page.
 * Test or live is decided by the key (zoe_test_... / zoe_live_...).
 *
 *  - create:  POST {base}/api/v1/payments   amounts in cedis; Zoe adds its fee on top
 *  - status:  GET  {base}/api/v1/payments/{clientReference}
 *  - webhook: X-Zoe-Signature: t=<unix>,v1=<hex HMAC-SHA256 of `${t}.${rawBody}`>
 *
 * The webhook is only a nudge: every payment is read again from Zoe Pay before
 * an order is credited (see lib/zoepay-confirm.ts).
 */

export type ZoeStatus = 'created' | 'pending' | 'success' | 'failed' | 'cancelled' | 'expired';

export type ZoePayment = {
  reference: string;
  clientReference: string;
  status: ZoeStatus;
  environment: string;
  currency: string;
  /** base is what the shop receives; fee is Zoe Pay's charge to the payer; total is what the payer pays. */
  amount: { base: number; fee: number; total: number };
  checkoutUrl: string;
  paymentMethod: string | null;
  paidAt: string | null;
};

export function zoeConfig() {
  const secretKey = process.env.ZOE_SECRET_KEY?.trim();
  if (!secretKey) return null;
  return {
    secretKey,
    webhookSecret: process.env.ZOE_WEBHOOK_SECRET?.trim() || '',
    base: (process.env.ZOE_API_BASE?.trim() || 'https://zoepayhub.com').replace(/\/+$/, ''),
  };
}

export const zoeEnabled = () => zoeConfig() !== null;

type Envelope<T> = {
  success?: boolean;
  data?: T;
  error?: { message?: string } | string | null;
  message?: string;
};

export type ZoeResult<T> = { ok: true; data: T } | { ok: false; message: string; status?: number };

async function zoeFetch<T>(
  path: string,
  init: RequestInit & { idempotencyKey?: string } = {}
): Promise<ZoeResult<T>> {
  const cfg = zoeConfig();
  if (!cfg) return { ok: false, message: 'Zoe Pay is not set up.' };

  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.secretKey}`,
    Accept: 'application/json',
  };
  if (init.body) headers['Content-Type'] = 'application/json';
  if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey;

  try {
    const res = await fetch(`${cfg.base}${path}`, {
      method: init.method,
      body: init.body,
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as Envelope<T>;
    const message = typeof json.error === 'string' ? json.error : json.error?.message || json.message;
    if (res.ok && json.success !== false && json.data) return { ok: true, data: json.data };
    return { ok: false, message: message || `Zoe Pay answered ${res.status}`, status: res.status };
  } catch (err) {
    console.error('[ZoePay] request failed', path, err instanceof Error ? err.message : err);
    return { ok: false, message: 'Could not reach Zoe Pay.' };
  }
}

export function verifyZoeSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  toleranceSeconds = 300
): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=') as [string, string]));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1 || !/^[0-9a-f]+$/i.test(v1)) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(v1, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * A phone number in the form Zoe Pay accepts (Ghana 233XXXXXXXXX or Nigeria
 * 234XXXXXXXXXX), or null when the number is from somewhere else.
 */
export function toZoePhone(phone: string | null | undefined): string | null {
  const d = String(phone || '').replace(/\D/g, '');
  if (/^233\d{9}$/.test(d)) return d;
  if (/^234\d{10}$/.test(d)) return d;
  if (/^0\d{9}$/.test(d)) return `233${d.slice(1)}`;
  if (/^\d{9}$/.test(d)) return `233${d}`;
  return null;
}

export async function createZoePayment(input: {
  clientReference: string;
  amount: number;
  description: string;
  customer: { name: string; email: string; phone: string };
  returnUrl: string;
  cancellationUrl: string;
  /** Left out on a local address: Zoe Pay only calls public https addresses. */
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}) {
  return zoeFetch<ZoePayment>('/api/v1/payments', {
    method: 'POST',
    idempotencyKey: input.clientReference,
    body: JSON.stringify({ ...input, currency: 'GHS' }),
  });
}

/** Reads one payment attempt from Zoe Pay by the reference the shop gave it. */
export async function getZoePayment(clientReference: string) {
  return zoeFetch<ZoePayment>(`/api/v1/payments/${encodeURIComponent(clientReference)}`, { method: 'GET' });
}

/** "ORD-123-456-Z1764000000000" is an attempt at paying order "ORD-123-456". */
export function makeZoeClientReference(orderNumber: string): string {
  return `${orderNumber}-Z${Date.now()}`;
}

export function orderNumberFromZoeReference(clientReference: string): string {
  return clientReference.replace(/-Z\d+$/, '');
}

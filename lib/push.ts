import 'server-only';
import webpush from 'web-push';
import { pool } from '@/lib/db/pool';

/**
 * Order alerts on staff phones (Web Push).
 *
 * The shop's own keys (VAPID) sign every alert, so no outside notification
 * service is involved: the alert goes from this server to the phone maker's
 * push service (Google for Android and Chrome, Apple for iPhone) and on to
 * the device. Nothing here may throw into a payment flow, so every public
 * function catches its own errors.
 */

const PUBLIC_KEY = (process.env.VAPID_PUBLIC_KEY || '').trim();
const PRIVATE_KEY = (process.env.VAPID_PRIVATE_KEY || '').trim();
const SUBJECT = (process.env.VAPID_SUBJECT || 'mailto:support@ktumarket.com').trim();

/** How long a push service keeps an alert for a phone that is switched off. */
const TTL_SECONDS = 12 * 60 * 60;
/** Never hold a payment confirmation up for longer than this. */
const SEND_TIMEOUT_MS = 6000;

let vapidReady = false;

export function pushConfigured(): boolean {
  return Boolean(PUBLIC_KEY && PRIVATE_KEY);
}

export function vapidPublicKey(): string {
  return PUBLIC_KEY;
}

function ensureVapid(): boolean {
  if (!pushConfigured()) return false;
  if (!vapidReady) {
    webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
    vapidReady = true;
  }
  return true;
}

export type BrowserSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

/** Only real push-service addresses are stored, so the server never calls an arbitrary URL. */
const PUSH_HOSTS = [
  /(^|\.)googleapis\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)mozilla\.com$/,
  /(^|\.)mozaws\.net$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.samsungosp\.com$/,
];

export function parseSubscription(value: unknown): BrowserSubscription | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint : '';
  const p256dh = typeof raw.keys?.p256dh === 'string' ? raw.keys.p256dh : '';
  const auth = typeof raw.keys?.auth === 'string' ? raw.keys.auth : '';
  if (!endpoint || endpoint.length > 2000 || !p256dh || p256dh.length > 300 || !auth || auth.length > 100) {
    return null;
  }
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') return null;
    if (!PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
  } catch {
    return null;
  }
  return { endpoint, keys: { p256dh, auth } };
}

export async function saveSubscription(userId: string, sub: BrowserSubscription, label: string | null) {
  await pool.query(
    `INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, device_label)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth,
           device_label = COALESCE(EXCLUDED.device_label, public.push_subscriptions.device_label),
           last_seen_at = now()`,
    [userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, label ? label.slice(0, 80) : null]
  );
}

export async function removeSubscription(userId: string, endpoint: string) {
  await pool.query('DELETE FROM public.push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, userId]);
}

export async function ownsSubscription(userId: string, endpoint: string): Promise<boolean> {
  const res = await pool.query('SELECT 1 FROM public.push_subscriptions WHERE endpoint = $1 AND user_id = $2', [
    endpoint,
    userId,
  ]);
  return (res.rowCount || 0) > 0;
}

export type PushMessage = {
  title: string;
  body: string;
  /** Page to open when the alert is tapped. */
  url: string;
  /** Alerts with the same tag replace each other on the phone. */
  tag?: string;
};

type Row = { endpoint: string; p256dh: string; auth: string };

async function deliver(rows: Row[], message: PushMessage): Promise<{ sent: number; failed: number }> {
  if (!ensureVapid() || rows.length === 0) return { sent: 0, failed: 0 };
  const payload = JSON.stringify(message);
  let sent = 0;
  let failed = 0;
  const gone: string[] = [];

  await Promise.all(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
          { TTL: TTL_SECONDS, urgency: 'high', timeout: SEND_TIMEOUT_MS }
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const status = (err as { statusCode?: number })?.statusCode;
        // 404 and 410 mean the phone dropped this address for good.
        if (status === 404 || status === 410) gone.push(row.endpoint);
        else console.error('[push] send failed:', status || (err as Error)?.message);
      }
    })
  );

  try {
    if (gone.length) {
      await pool.query('DELETE FROM public.push_subscriptions WHERE endpoint = ANY($1::text[])', [gone]);
    }
    if (sent) {
      const ok = rows.map((r) => r.endpoint).filter((e) => !gone.includes(e));
      await pool.query('UPDATE public.push_subscriptions SET last_sent_at = now() WHERE endpoint = ANY($1::text[])', [
        ok,
      ]);
    }
  } catch (err: unknown) {
    console.error('[push] bookkeeping failed:', (err as Error)?.message);
  }
  return { sent, failed };
}

/** Sends to every device of everyone who is still admin or staff. */
export async function sendPushToStaff(message: PushMessage): Promise<{ sent: number; failed: number }> {
  if (!pushConfigured()) return { sent: 0, failed: 0 };
  try {
    const res = await pool.query<Row>(
      `SELECT s.endpoint, s.p256dh, s.auth
         FROM public.push_subscriptions s
         JOIN public.profiles p ON p.id = s.user_id
        WHERE p.role IN ('admin', 'staff')`
    );
    return await deliver(res.rows, message);
  } catch (err: unknown) {
    console.error('[push] could not send to staff:', (err as Error)?.message);
    return { sent: 0, failed: 0 };
  }
}

/** Sends to one device, for the "send a test alert" button. */
export async function sendPushToEndpoint(endpoint: string, message: PushMessage) {
  const res = await pool.query<Row>(
    'SELECT endpoint, p256dh, auth FROM public.push_subscriptions WHERE endpoint = $1',
    [endpoint]
  );
  return deliver(res.rows, message);
}

const METHOD_NAMES: Record<string, string> = {
  pickup: 'Store pickup',
  doorstep: 'Doorstep delivery',
  'outside-accra': 'Outside Accra',
  international: 'International',
};

function cedis(amount: number): string {
  return `GH₵${amount.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function customerName(order: Record<string, any>): string {
  const a = order.shipping_address || {};
  const m = order.metadata || {};
  const name =
    a.full_name ||
    [a.firstName, a.lastName].filter(Boolean).join(' ') ||
    [m.first_name, m.last_name].filter(Boolean).join(' ');
  return String(name || '').trim();
}

/**
 * Tells staff phones that money just came in for an order.
 * `paidBefore` is what had already been received before this payment, so a
 * balance payment reads differently from a brand new order.
 */
export async function notifyStaffOfPaidOrder(order: Record<string, any>, paidBefore: number): Promise<void> {
  if (!pushConfigured() || !order?.id) return;
  try {
    const total = Number(order.total) || 0;
    const paid = Number(order.amount_paid) || 0;
    const balance = Math.max(total - paid, 0);
    const received = Math.max(paid - (Number(paidBefore) || 0), 0);
    const isBalancePayment = (Number(paidBefore) || 0) > 0.005;

    let items = 0;
    try {
      const res = await pool.query<{ n: number }>(
        'SELECT COALESCE(SUM(quantity), 0)::int AS n FROM public.order_items WHERE order_id = $1',
        [order.id]
      );
      items = Number(res.rows[0]?.n) || 0;
    } catch {
      items = 0;
    }

    const name = customerName(order);
    const method = METHOD_NAMES[String(order.shipping_method || '')] || '';
    const number = String(order.order_number || '');

    let title: string;
    const lines: string[] = [];
    if (isBalancePayment) {
      title = `Balance paid: ${cedis(received)}`;
      lines.push([name, `Order ${number}`].filter(Boolean).join(' · '));
      lines.push(balance > 0.005 ? `${cedis(balance)} still to collect` : 'This order is now fully paid');
    } else {
      title = `New order: ${cedis(total)}`;
      lines.push(
        [name, items ? `${items} ${items === 1 ? 'item' : 'items'}` : '', method].filter(Boolean).join(' · ')
      );
      lines.push(
        balance > 0.005
          ? `Paid ${cedis(paid)} now, ${cedis(balance)} to collect · ${number}`
          : `Paid in full · ${number}`
      );
    }

    await sendPushToStaff({
      title,
      body: lines.filter(Boolean).join('\n'),
      url: `/admin/orders/${order.id}`,
      tag: `order-${order.id}-${isBalancePayment ? 'balance' : 'new'}`,
    });
  } catch (err: unknown) {
    console.error('[push] order alert failed:', (err as Error)?.message);
  }
}

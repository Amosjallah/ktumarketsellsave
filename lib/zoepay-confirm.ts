import { supabaseAdmin } from '@/lib/supabase-admin';
import { sendOrderConfirmation } from '@/lib/notifications';
import { notifyStaffOfPaidOrder } from '@/lib/push';
import { recordAffiliateCommission } from '@/lib/affiliate-server';
import { outstandingBalance } from '@/lib/payments';
import { getZoePayment, type ZoeStatus } from '@/lib/zoepay';

/**
 * The one place an order is credited from Zoe Pay. The webhook, the
 * order-success page and the admin "check payment" button all come through
 * here, so they can race each other safely:
 *
 *  - the payment is always read from Zoe Pay itself, never taken from a request;
 *  - the amount Zoe Pay reports (before its own fee) must be the amount this
 *    shop asked for, and never more than the order still owes;
 *  - mark_order_paid credits each Zoe reference once, and the customer is only
 *    told once.
 */

export const ORDER_PAYMENT_COLUMNS =
  'id, order_number, status, payment_status, total, amount_paid, email, metadata';

export type PayableOrder = {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  total: number | string;
  amount_paid?: number | string | null;
  email?: string | null;
  metadata?: Record<string, any> | null;
};

export type ZoeConfirmResult =
  | { outcome: 'paid'; order: any; newlyCredited: boolean }
  | { outcome: 'not_paid'; status: ZoeStatus | 'unknown' | 'amount_mismatch'; message?: string };

/** Every Zoe Pay attempt recorded on an order, newest first. */
export function zoeAttempts(order: PayableOrder): string[] {
  const meta = order.metadata || {};
  const list: string[] = Array.isArray(meta.zoepay_refs) ? meta.zoepay_refs.filter((r: unknown) => typeof r === 'string') : [];
  const latest = typeof meta.zoepay_client_ref === 'string' ? meta.zoepay_client_ref : null;
  const all = latest ? [latest, ...list.filter((r) => r !== latest)] : list;
  return all.filter((ref) => ref.startsWith(`${order.order_number}-Z`));
}

function alreadyCredited(order: PayableOrder, reference: string): boolean {
  const payments = order.metadata?.payments;
  return Array.isArray(payments) && payments.some((p: any) => p?.reference === reference);
}

export async function confirmZoeAttempt(order: PayableOrder, clientReference: string): Promise<ZoeConfirmResult> {
  if (!clientReference.startsWith(`${order.order_number}-Z`)) {
    return { outcome: 'not_paid', status: 'unknown', message: 'Reference does not belong to this order' };
  }

  const res = await getZoePayment(clientReference);
  if (!res.ok) return { outcome: 'not_paid', status: 'unknown', message: res.message };

  const payment = res.data;
  if (payment.status !== 'success') return { outcome: 'not_paid', status: payment.status };

  const base = Number(payment.amount?.base);
  const reference = payment.reference || clientReference;

  if (alreadyCredited(order, reference)) {
    return { outcome: 'paid', order, newlyCredited: false };
  }

  // The latest attempt must match what the shop asked for. An older attempt
  // (the shopper paid in a tab they opened earlier) is accepted as long as it
  // does not credit more than the order still owes.
  const meta = order.metadata || {};
  const isLatest = meta.zoepay_client_ref === clientReference;
  const requested = Number(meta.payable_now);
  const owed = outstandingBalance(order);
  const amountOk =
    Number.isFinite(base) &&
    base > 0 &&
    base <= owed + 0.01 &&
    (!isLatest || !Number.isFinite(requested) || requested <= 0 || Math.abs(base - requested) <= 0.01);

  if (!amountOk) {
    console.error(
      `[ZoePay] amount mismatch for ${clientReference}: Zoe reports ${payment.amount?.base}, requested ${meta.payable_now}, still owed ${owed}`
    );
    return { outcome: 'not_paid', status: 'amount_mismatch' };
  }

  const { data: orderJson, error } = await supabaseAdmin.rpc('mark_order_paid', {
    order_ref: order.order_number,
    moolre_ref: reference,
    paid_amount: base,
  });
  if (error) throw new Error(error.message);
  if (!orderJson) throw new Error('Order disappeared while it was being marked paid');

  // Staff phones first: it is the quickest message and must not wait for email or SMS.
  await notifyStaffOfPaidOrder(orderJson, Number(order.amount_paid) || 0);

  try {
    await sendOrderConfirmation(orderJson);
  } catch (err: any) {
    console.error('[ZoePay] Confirmation message failed:', err?.message);
  }
  try {
    await recordAffiliateCommission(order.order_number);
  } catch (err: any) {
    console.error('[ZoePay] Affiliate commission failed:', err?.message || err);
  }

  return { outcome: 'paid', order: orderJson, newlyCredited: true };
}

/**
 * Checks every attempt recorded on the order, newest first, and stops at the
 * first one Zoe Pay reports as paid.
 */
export async function confirmZoeOrder(order: PayableOrder): Promise<ZoeConfirmResult> {
  const attempts = zoeAttempts(order);
  if (attempts.length === 0) {
    return { outcome: 'not_paid', status: 'unknown', message: 'This order has no Zoe Pay payment yet' };
  }
  let last: ZoeConfirmResult = { outcome: 'not_paid', status: 'unknown' };
  for (const ref of attempts.slice(0, 5)) {
    last = await confirmZoeAttempt(order, ref);
    if (last.outcome === 'paid') return last;
  }
  return last;
}

/**
 * Half-payment (deposit) helpers.
 *
 * Every payment attempt charges `order.metadata.payable_now`, which the Zoe Pay
 * routes check the paid amount against. The payment route decides the first
 * charge itself (firstChargeAmount) and saves it there; the balance flow
 * overwrites it with whatever is still owed. Keeping one meaning for that
 * field is what lets the gateway code stay simple.
 */

export type PaymentPlan = 'full' | 'half';

/** Deposit share when a customer chooses to pay half up front. */
export const DEPOSIT_RATE = 0.5;

/** Money in GHS is only ever shown and charged to the pesewa. */
export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** Deposit payable now for a half-payment order. */
export function depositAmount(total: number): number {
  return roundMoney(total * DEPOSIT_RATE);
}

/** What the customer owes after paying the deposit. */
export function depositBalance(total: number): number {
  return roundMoney(total - depositAmount(total));
}

/** Amount to charge at checkout for the chosen plan. */
export function amountDueAtCheckout(total: number, plan: PaymentPlan): number {
  return plan === 'half' ? depositAmount(total) : roundMoney(total);
}

export interface OrderPaymentShape {
  total: number | string;
  amount_paid?: number | string | null;
  payment_status?: string | null;
}

/**
 * Outstanding balance on an order. Derived from the ledger rather than the
 * chosen plan, so it stays correct after manual or partial payments.
 */
export function outstandingBalance(order: OrderPaymentShape): number {
  const total = Number(order.total) || 0;
  const paid = Number(order.amount_paid) || 0;
  return roundMoney(Math.max(total - paid, 0));
}

/** True when money is still owed. Tolerates gateway rounding by a pesewa. */
export function hasOutstandingBalance(order: OrderPaymentShape): boolean {
  return outstandingBalance(order) > 0.005;
}

export function isFullyPaid(order: OrderPaymentShape): boolean {
  return !hasOutstandingBalance(order);
}

/**
 * Whether money has actually been received for an order.
 *
 * A deposit counts: stock is reserved and the order is fulfillable, so these
 * belong with confirmed orders rather than abandoned checkouts.
 */
export function isConfirmedPayment(
  paymentStatus: string | null | undefined,
  paymentMethod?: string | null
): boolean {
  const m = String(paymentMethod || '').toLowerCase();
  if (m === 'pay_on_delivery' || m === 'pay_after_delivery') {
    return paymentStatus !== 'failed' && paymentStatus !== 'refunded';
  }
  return paymentStatus === 'paid' || paymentStatus === 'partially_paid';
}

/**
 * How a saved payment method reads to staff.
 */
export function paymentMethodLabel(method: string | null | undefined): string {
  switch (String(method || '').toLowerCase()) {
    case 'pay_on_delivery': return 'Payment on delivery';
    case 'pay_after_delivery': return 'Payment after delivery';
    case 'zoepay': return 'Zoe Pay';
    case 'cash': return 'Cash';
    case 'card': return 'Card (till)';
    case 'momo': return 'Mobile Money';
    case 'moolre': return 'Moolre (old)';
    case 'hubtel': return 'Hubtel (old)';
    case 'paystack': return 'Paystack (old)';
    case '': return 'Not set';
    default: return String(method);
  }
}

export function formatGhs(amount: number): string {
  return `GH₵ ${roundMoney(amount).toFixed(2)}`;
}

export interface ChargeableOrder extends OrderPaymentShape {
  metadata?: { payable_now?: unknown } | null;
}

/**
 * Amount to charge for the next payment attempt on an order.
 *
 * Once anything has been received the only sensible charge is what is still
 * owed — reusing the stored deposit would under- or over-charge on the balance
 * attempt. Callers must persist this back to metadata.payable_now before
 * redirecting, because the callback, webhook and verify routes all validate the
 * amount the gateway reports against that field.
 */
export function resolveChargeAmount(order: ChargeableOrder): number {
  const total = roundMoney(Number(order.total) || 0);
  const paid = Number(order.amount_paid) || 0;

  if (paid > 0.005) {
    return outstandingBalance(order);
  }

  const payableNow = Number(order.metadata?.payable_now);
  if (Number.isFinite(payableNow) && payableNow > 0) {
    return roundMoney(Math.min(payableNow, total));
  }

  return total;
}

export interface PlannedOrder extends OrderPaymentShape {
  payment_plan?: string | null;
}

/**
 * Amount to charge for the FIRST payment on an order (nothing received yet).
 *
 * The deposit is only allowed when the order asked for it and the shop owner
 * has the "pay half at checkout" option switched on. The browser-written
 * metadata.payable_now is deliberately ignored here, so a shopper cannot pay
 * half while the option is off. Later payments go through
 * resolveChargeAmount, which charges whatever is still owed.
 */
export function firstChargeAmount(order: PlannedOrder, halfPaymentEnabled: boolean): number {
  const total = roundMoney(Math.max(Number(order.total) || 0, 0));
  if (order.payment_plan === 'half' && halfPaymentEnabled === true) {
    return depositAmount(total);
  }
  return total;
}

/** True once any money has been received, so the next charge is the balance. */
export function hasReceivedPayment(order: OrderPaymentShape): boolean {
  return (Number(order.amount_paid) || 0) > 0.005;
}

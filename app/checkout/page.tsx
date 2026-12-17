'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import OrderSummary from '@/components/OrderSummary';
import { useCart } from '@/context/CartContext';
import { useAffiliate } from '@/context/AffiliateContext';
import { round2 } from '@/lib/affiliate';
import { supabase } from '@/lib/supabase';
import { useRecaptcha } from '@/hooks/useRecaptcha';
import {
  parseStorePricingValue,
  resolveCartLineUnitPrice,
} from '@/lib/pricing';
import { CHECKOUT_SETTINGS_KEY, parseCheckoutSettings } from '@/lib/checkout-settings';
import {
  amountDueAtCheckout,
  formatGhs,
  roundMoney,
  type PaymentPlan,
} from '@/lib/payments';
import {
  computeCouponDiscount,
  readStoredCoupon,
  storeCoupon,
  type AppliedCoupon,
} from '@/lib/coupons';
import {
  GHANA_REGIONS_CITIES,
  INTERNATIONAL_COUNTRIES,
  OTHER_CITY,
} from '@/lib/ghana-regions';
import { BRAND } from '@/lib/brand';
import './checkout.css';

type DeliveryMethod = 'pickup' | 'doorstep' | 'outside-accra' | 'international';
type PickupPoint = 'campus' | 'hostel';
type FieldKey =
  | 'hostelName'
  | 'hostelLocation'
  | 'floorNumber'
  | 'roomNumber'
  | 'country'
  | 'countryOther'
  | 'region'
  | 'city'
  | 'customCity'
  | 'address'
  | 'firstName'
  | 'lastName'
  | 'phone'
  | 'email';
type Errors = Partial<Record<FieldKey, string>>;

/** Order the fields appear on the page, so the first mistake gets focus. */
const FIELD_ORDER: FieldKey[] = [
  'hostelName',
  'hostelLocation',
  'floorNumber',
  'roomNumber',
  'country',
  'countryOther',
  'region',
  'city',
  'customCity',
  'address',
  'firstName',
  'lastName',
  'phone',
  'email',
];

const ACCRA_REGION = 'Greater Accra';
const byName = (a: string, b: string) => a.localeCompare(b);
const ACCRA_AREAS = [...(GHANA_REGIONS_CITIES[ACCRA_REGION] || [])].sort(byName);
const GHANA_REGIONS = Object.keys(GHANA_REGIONS_CITIES).sort(byName);

const DELIVERY_OPTIONS: {
  value: Exclude<DeliveryMethod, 'international'>;
  title: string;
  detail: string;
  aside?: string;
}[] = [
  {
    value: 'pickup',
    title: 'Pickup',
    detail: 'Choose On Campus (Ceremony Ground) or Hostel as your pickup point.',
    aside: 'Free',
  },
  {
    value: 'doorstep',
    title: 'Doorstep delivery',
    detail: 'Brought to your door in Accra. We will call you with the delivery cost.',
  },
  {
    value: 'outside-accra',
    title: 'Outside Accra',
    detail: 'Sent to a bus station near you (VIP, OA, STC). We will call you with the delivery cost.',
  },
];

function Option({
  name,
  value,
  checked,
  onSelect,
  title,
  detail,
  aside,
}: {
  name: string;
  value: string;
  checked: boolean;
  onSelect: () => void;
  title: string;
  detail: ReactNode;
  aside?: string;
}) {
  return (
    <label className="co-option" data-selected={checked}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onSelect}
        className="sr-only"
      />
      <span className="co-radio" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-base font-semibold text-[#0F172A]">{title}</span>
          {aside && (
            <span className="co-tabular flex-none text-[0.9375rem] font-semibold text-[#0B2D71]">
              {aside}
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-sm leading-snug text-[#5f5b58]">{detail}</span>
      </span>
    </label>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="co-label">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="co-field-error">
          <i className="ri-error-warning-line mt-px" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="co-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Whether the owner currently lets shoppers pay half at checkout.
 * A failed or missing read counts as off, so every order is paid in full.
 */
async function readHalfPaymentEnabled(): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', CHECKOUT_SETTINGS_KEY)
      .maybeSingle();
    if (error) return false;
    return parseCheckoutSettings(data?.value).half_payment_enabled;
  } catch {
    return false;
  }
}

export default function CheckoutPage() {
  const { cart, clearCart } = useCart();
  const { mk, affiliate, commissionPct } = useAffiliate();
  const { getToken } = useRecaptcha();

  const [ready, setReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});

  const [shippingData, setShippingData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    hostelName: '',
    hostelLocation: '',
    floorNumber: '',
    roomNumber: '',
    address: '',
    city: '',
    region: '',
    country: 'Ghana',
    countryCode: 'GH',
    countryOther: '',
  });
  // Free-text fallback when the shopper's town isn't in the dropdown
  const [customCity, setCustomCity] = useState('');

  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('pickup');
  const [pickupPoint, setPickupPoint] = useState<PickupPoint>('campus');
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>('full');
  // Off until the owner's setting says otherwise, so the choice never shows
  // (and nobody pays half) while the setting is loading or cannot be read.
  const [halfPaymentEnabled, setHalfPaymentEnabled] = useState(false);
  // The plan actually used: paying half only counts while the owner allows it.
  const activePlan: PaymentPlan = halfPaymentEnabled ? paymentPlan : 'full';
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);

  const alertRef = useRef<HTMLDivElement>(null);
  // An order that was saved but whose payment page failed to open. A retry
  // with the same details reuses it instead of creating a duplicate order.
  const pendingOrderRef = useRef<{ signature: string; orderNumber: string } | null>(null);
  const checkoutSessionRef = useRef<string>('');

  useEffect(() => {
    try {
      const existing = localStorage.getItem('ktu_checkout_session_key');
      if (existing) {
        checkoutSessionRef.current = existing;
      } else {
        const created = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem('ktu_checkout_session_key', created);
        checkoutSessionRef.current = created;
      }
    } catch {
      checkoutSessionRef.current = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
  }, []);

  // Capture incomplete checkouts so sellers and admins can follow up later.
  useEffect(() => {
    if (!ready || cart.length === 0) return;
    const email = (shippingData.email || user?.email || '').trim();
    const phone = (shippingData.phone || '').trim();
    if (!email && !phone && !user?.id) return;

    const timer = setTimeout(() => {
      const sessionKey = checkoutSessionRef.current;
      if (!sessionKey) return;
      const customerName = `${shippingData.firstName} ${shippingData.lastName}`.trim();
      const cartSubtotal = cart.reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 1), 0);
      fetch('/api/storefront/abandoned-carts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionKey,
          customerName,
          email,
          phone,
          items: cart,
          subtotal: cartSubtotal,
          stage: 'checkout',
        }),
      }).catch(() => {});
    }, 1200);

    return () => clearTimeout(timer);
  }, [ready, cart, shippingData.firstName, shippingData.lastName, shippingData.email, shippingData.phone, user]);

  const isPickup = deliveryMethod === 'pickup';
  const outsideGhana = deliveryMethod === 'international';
  const cityIsOther = !outsideGhana && shippingData.city === OTHER_CITY;
  const resolvedCity = isPickup
    ? ''
    : outsideGhana
      ? shippingData.city.trim()
      : cityIsOther
        ? customCity.trim()
        : shippingData.city;
  const countryName = outsideGhana
    ? shippingData.country === 'Other'
      ? shippingData.countryOther.trim()
      : shippingData.country
    : 'Ghana';
  const townsForRegion = shippingData.region
    ? [...(GHANA_REGIONS_CITIES[shippingData.region] || [])].sort(byName)
    : [];

  const pickupAddressText =
    pickupPoint === 'hostel'
      ? `${shippingData.hostelName.trim()} (${shippingData.hostelLocation.trim()}), Floor ${shippingData.floorNumber.trim()}, Room ${shippingData.roomNumber.trim()}`
      : 'On Campus — Ceremony Ground';

  const shippingAddressForOrder = {
    ...shippingData,
    firstName: shippingData.firstName.trim(),
    lastName: shippingData.lastName.trim(),
    email: shippingData.email.trim(),
    phone: shippingData.phone.trim(),
    pickupPoint: isPickup ? pickupPoint : null,
    hostelName: isPickup && pickupPoint === 'hostel' ? shippingData.hostelName.trim() : '',
    hostelLocation: isPickup && pickupPoint === 'hostel' ? shippingData.hostelLocation.trim() : '',
    floorNumber: isPickup && pickupPoint === 'hostel' ? shippingData.floorNumber.trim() : '',
    roomNumber: isPickup && pickupPoint === 'hostel' ? shippingData.roomNumber.trim() : '',
    address: isPickup ? pickupAddressText : shippingData.address.trim(),
    city: isPickup
      ? pickupPoint === 'hostel'
        ? shippingData.hostelLocation.trim() || 'KTU Hostel'
        : 'Ceremony Ground (KTU Campus)'
      : resolvedCity,
    region: isPickup ? 'KTU Campus' : shippingData.region.trim(),
    country: countryName || 'Ghana',
    countryCode: outsideGhana
      ? shippingData.country === 'Other'
        ? ''
        : shippingData.countryCode
      : 'GH',
  };

  useEffect(() => {
    setReady(true);
    setAppliedCoupon(readStoredCoupon());

    async function checkUser() {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        setUser(session.user);
        setShippingData((prev) => ({ ...prev, email: prev.email || session.user.email || '' }));
      }
    }
    checkUser();

    let cancelled = false;
    readHalfPaymentEnabled().then((enabled) => {
      if (!cancelled) setHalfPaymentEnabled(enabled);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Totals. Delivery is quoted by staff after the order, so nothing is charged for it here.
  const subtotal = round2(cart.reduce((sum, item) => sum + mk(item.price, item.id) * item.quantity, 0));
  const shippingCost = 0;
  const tax = 0;
  const couponMath = appliedCoupon
    ? computeCouponDiscount(appliedCoupon, subtotal, shippingCost)
    : null;
  const couponDiscount = couponMath?.ok ? couponMath.discount : 0;
  const total = Math.max(0, subtotal + shippingCost + tax - couponDiscount);
  const dueNow = amountDueAtCheckout(total, activePlan);
  const balanceAfterDeposit = roundMoney(total - dueNow);
  const halfNow = amountDueAtCheckout(total, 'half');
  const halfLater = roundMoney(total - halfNow);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const setField = (key: keyof typeof shippingData, value: string) => {
    setShippingData((prev) => ({ ...prev, [key]: value }));
    if (errors[key as FieldKey]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const chooseDelivery = (method: DeliveryMethod) => {
    if (method === deliveryMethod) return;
    setDeliveryMethod(method);
    setCustomCity('');
    setShippingData((prev) => ({
      ...prev,
      country: method === 'international' ? '' : 'Ghana',
      countryCode: method === 'international' ? '' : 'GH',
      countryOther: '',
      region: method === 'doorstep' ? ACCRA_REGION : '',
      city: '',
    }));
    setErrors((prev) => ({
      ...prev,
      country: undefined,
      countryOther: undefined,
      region: undefined,
      city: undefined,
      customCity: undefined,
      address: undefined,
    }));
  };

  /** Props shared by every input so errors are announced and styled. */
  const control = (key: FieldKey, hasHint = false) => ({
    id: `co-${key}`,
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `co-${key}-error` : hasHint ? `co-${key}-hint` : undefined,
  });

  const validate = (): Errors => {
    const next: Errors = {};

    if (deliveryMethod === 'pickup' && pickupPoint === 'hostel') {
      if (!shippingData.hostelName.trim()) next.hostelName = 'Enter your hostel name.';
      if (!shippingData.hostelLocation.trim()) next.hostelLocation = 'Enter your hostel location.';
      if (!shippingData.floorNumber.trim()) next.floorNumber = 'Enter your floor number.';
      if (!shippingData.roomNumber.trim()) next.roomNumber = 'Enter your room number.';
    } else if (deliveryMethod === 'international') {
      if (!shippingData.country) next.country = 'Choose the country we are sending to.';
      else if (shippingData.country === 'Other' && !shippingData.countryOther.trim()) {
        next.countryOther = 'Type the name of your country.';
      }
      if (!shippingData.region.trim()) next.region = 'Enter your state or region.';
      if (!shippingData.city.trim()) next.city = 'Enter your city.';
      if (!shippingData.address.trim()) next.address = 'Enter your street address.';
    } else if (deliveryMethod === 'doorstep') {
      if (!shippingData.city) next.city = 'Choose your area in Accra.';
      else if (cityIsOther && !customCity.trim()) next.customCity = 'Type the name of your area.';
      if (!shippingData.address.trim()) next.address = 'Enter your street address or a landmark.';
    } else if (deliveryMethod === 'outside-accra') {
      if (!shippingData.region) next.region = 'Choose your region.';
      if (!shippingData.city) next.city = shippingData.region ? 'Choose your town.' : 'Choose your region first, then your town.';
      else if (cityIsOther && !customCity.trim()) next.customCity = 'Type the name of your town.';
      if (!shippingData.address.trim()) next.address = 'Enter a bus station or landmark.';
    }

    if (!shippingData.firstName.trim()) next.firstName = 'Enter your first name.';
    if (!shippingData.lastName.trim()) next.lastName = 'Enter your last name.';

    const phoneDigits = shippingData.phone.replace(/\D/g, '');
    if (!phoneDigits) next.phone = 'Enter a phone number we can reach you on.';
    else if (phoneDigits.length < 9) next.phone = 'That number looks too short. Enter the full number, like 024 123 4567.';

    const email = shippingData.email.trim();
    if (!email) next.email = 'Enter your email address. Your receipt goes there.';
    else if (!/^\S+@\S+\.\S+$/.test(email)) next.email = 'That email does not look right. Check it for typos.';

    return next;
  };

  const showSubmitError = (message: string) => {
    setSubmitError(message);
    requestAnimationFrame(() => {
      alertRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  };

  /**
   * The owner switched "pay half" off while this shopper had it chosen. Stop,
   * show the full amount and let them confirm, rather than charging double
   * what they expected.
   */
  const refuseHalfPayment = (orderTotal: number) => {
    setHalfPaymentEnabled(false);
    setPaymentPlan('full');
    pendingOrderRef.current = null;
    showSubmitError(
      `Paying half is not available right now. Your order total is ${formatGhs(orderTotal)}. Please check the amount and place your order again.`
    );
    setIsLoading(false);
  };

  const startPayment = async (orderNumber: string) => {
    const paymentRes = await fetch('/api/payment/zoepay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: orderNumber,
        customerEmail: shippingAddressForOrder.email,
      }),
    });
    const paymentResult = await paymentRes.json().catch(() => null);

    if (!paymentResult?.success || !paymentResult.url) {
      throw new Error(paymentResult?.message || 'The payment page did not open.');
    }

    // The order is saved and the shopper is leaving for the payment page.
    pendingOrderRef.current = null;
    clearCart();
    window.location.href = paymentResult.url;
  };

  const handlePlaceOrder = async () => {
    if (isLoading) return;
    setSubmitError(null);

    if (cart.length === 0) {
      showSubmitError('Your cart is empty. Add something to your cart before you pay.');
      return;
    }

    const found = validate();
    setErrors(found);
    const firstInvalid = FIELD_ORDER.find((key) => found[key]);
    if (firstInvalid) {
      requestAnimationFrame(() => {
        const el = document.getElementById(`co-${firstInvalid}`);
        el?.focus({ preventScroll: true });
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      return;
    }

    setIsLoading(true);

    const isHuman = await getToken('checkout');
    if (!isHuman) {
      showSubmitError('We could not confirm this request. Please try again.');
      setIsLoading(false);
      return;
    }

    const signature = JSON.stringify({
      lines: cart.map((item) => [item.id, item.variant || '', item.quantity, item.price]),
      address: shippingAddressForOrder,
      deliveryMethod,
      paymentPlan: activePlan,
      coupon: appliedCoupon?.code || '',
      affiliate: affiliate?.code || '',
    });

    let orderNumber = '';

    try {
      if (pendingOrderRef.current?.signature === signature) {
        // Retrying a saved order. If it was a half payment, the owner may have
        // switched that off since; the payment route would then charge it all.
        if (activePlan === 'half' && !(await readHalfPaymentEnabled())) {
          refuseHalfPayment(total);
          return;
        }
        orderNumber = pendingOrderRef.current.orderNumber;
      } else {
        orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        // Tracking number: SLI-XXXXXX (6-char alphanumeric)
        const trackingId = Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
        const trackingNumber = `SLI-${trackingId}`;

        const isValidUUID = (str: string) =>
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

        const resolvedLines: { item: (typeof cart)[0]; productId: string }[] = [];
        for (const item of cart) {
          let productId = item.id;
          if (!isValidUUID(productId)) {
            const { data: prodRow } = await supabase
              .from('products')
              .select('id')
              .or(`slug.eq.${productId},id.eq.${productId}`)
              .single();
            if (!prodRow) {
              throw new Error(
                `Product not found: ${item.name}. Please remove it from your cart and try again.`
              );
            }
            productId = prodRow.id;
          }
          resolvedLines.push({ item, productId });
        }

        const uniqueIds = [...new Set(resolvedLines.map((l) => l.productId))];

        // Both settings are read again here: the owner may have changed sale
        // mode or switched "pay half" off while the shopper was on the page.
        const [{ data: pricingRow }, halfAllowedNow] = await Promise.all([
          supabase
            .from('site_settings')
            .select('value')
            .eq('key', 'store_pricing')
            .maybeSingle(),
          readHalfPaymentEnabled(),
        ]);
        const salesActive = parseStorePricingValue(pricingRow?.value).sales_active;

        const { data: productsFull, error: productsFullError } =
          uniqueIds.length > 0
            ? await supabase
                .from('products')
                .select(
                  'id, price, sale_price, compare_at_price, metadata, vendor_id, product_variants(id, name, option1, option2, price, sale_price)'
                )
                .in('id', uniqueIds)
            : { data: [] as any[], error: null };

        if (productsFullError) throw productsFullError;

        const productMap = new Map((productsFull || []).map((p: any) => [p.id, p]));

        let computedSubtotal = 0;
        const orderItemsPayload: Record<string, unknown>[] = [];

        for (const { item, productId } of resolvedLines) {
          const p = productMap.get(productId);
          if (!p) {
            throw new Error(
              `Product not found: ${item.name}. Please remove it from your cart and try again.`
            );
          }
          const baseUnit = resolveCartLineUnitPrice(p, item.variant, salesActive);
          const unit = round2(mk(baseUnit, productId));
          computedSubtotal += unit * item.quantity;
          const prodMeta = p.metadata;
          orderItemsPayload.push({
            product_id: productId,
            product_name: item.name,
            variant_name: item.variant,
            quantity: item.quantity,
            unit_price: unit,
            total_price: unit * item.quantity,
            // The shop that owns this line; a DB trigger rolls it into vendor_orders.
            vendor_id: p.vendor_id || null,
            metadata: {
              image: item.image,
              slug: item.slug,
              base_unit_price: baseUnit,
              preorder_shipping: prodMeta?.preorder_shipping || null,
            },
          });
        }

        const checkoutSubtotal = computedSubtotal;
        const liveCoupon = appliedCoupon || readStoredCoupon();
        const liveDiscount = liveCoupon
          ? computeCouponDiscount(liveCoupon, checkoutSubtotal, shippingCost)
          : null;
        const checkoutDiscount = liveDiscount?.ok ? liveDiscount.discount : 0;
        const checkoutTotal = Math.max(0, checkoutSubtotal + shippingCost + tax - checkoutDiscount);

        if (activePlan === 'half' && !halfAllowedNow) {
          refuseHalfPayment(checkoutTotal);
          return;
        }
        // Half only when the shopper chose it and the owner still allows it.
        const checkoutPlan: PaymentPlan = activePlan === 'half' && halfAllowedNow ? 'half' : 'full';
        // Charged for this attempt. The payment routes verify against
        // metadata.payable_now, so the deposit must be recorded there.
        const checkoutPayableNow = amountDueAtCheckout(checkoutTotal, checkoutPlan);

        // 1. Create the order (totals from DB-resolved prices)
        const { data: order, error: orderError } = await supabase
          .from('orders')
          .insert([
            {
              order_number: orderNumber,
              user_id: user?.id || null,
              email: shippingAddressForOrder.email,
              phone: shippingAddressForOrder.phone,
              status: 'pending',
              payment_status: 'pending',
              currency: 'GHS',
              subtotal: checkoutSubtotal,
              tax_total: tax,
              shipping_total: shippingCost,
              discount_total: checkoutDiscount,
              total: checkoutTotal,
              coupon_code: liveDiscount?.ok && liveCoupon ? liveCoupon.code : null,
              shipping_method: deliveryMethod,
              payment_method: 'zoepay',
              payment_plan: checkoutPlan,
              shipping_address: shippingAddressForOrder,
              billing_address: shippingAddressForOrder,
              metadata: {
                guest_checkout: !user,
                first_name: shippingAddressForOrder.firstName,
                last_name: shippingAddressForOrder.lastName,
                tracking_number: trackingNumber,
                payable_now: checkoutPayableNow,
                ...(affiliate?.code
                  ? {
                      affiliate: {
                        code: affiliate.code,
                        commission_pct: commissionPct,
                        base_subtotal: round2(
                          orderItemsPayload.reduce((sum, row) => {
                            const meta = row.metadata as { base_unit_price?: number };
                            return sum + Number(meta.base_unit_price || 0) * Number(row.quantity || 0);
                          }, 0)
                        ),
                        commission_amount: round2(
                          orderItemsPayload.reduce((sum, row) => {
                            const meta = row.metadata as { base_unit_price?: number };
                            const base = Number(meta.base_unit_price || 0) * Number(row.quantity || 0);
                            return sum + (Number(row.total_price || 0) - base);
                          }, 0)
                        ),
                      },
                    }
                  : {}),
              },
            },
          ])
          .select()
          .single();

        if (orderError) throw orderError;

        const orderItems = orderItemsPayload.map((row) => ({
          ...row,
          order_id: order.id,
        }));

        const { error: itemsError } = await supabase
          .from('order_items')
          .insert(orderItems);

        if (itemsError) throw itemsError;

        if (liveDiscount?.ok && liveCoupon?.code) {
          await supabase.rpc('redeem_coupon', { p_code: liveCoupon.code });
          storeCoupon(null);
        }

        // Note: stock reduction happens in mark_order_paid when payment is confirmed

        // 2. Upsert the customer record (guest and registered shoppers alike)
        const fullName = `${shippingAddressForOrder.firstName} ${shippingAddressForOrder.lastName}`.trim();
        await supabase.rpc('upsert_customer_from_order', {
          p_email: shippingAddressForOrder.email,
          p_phone: shippingAddressForOrder.phone,
          p_full_name: fullName,
          p_first_name: shippingAddressForOrder.firstName,
          p_last_name: shippingAddressForOrder.lastName,
          p_user_id: user?.id || null,
          // Pickup has no address; null keeps any address already saved for this customer.
          p_address: isPickup ? null : shippingAddressForOrder,
        });

        pendingOrderRef.current = { signature, orderNumber };

        if (checkoutSessionRef.current) {
          fetch('/api/storefront/abandoned-carts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionKey: checkoutSessionRef.current,
              status: 'recovered',
              recoveredOrderId: order.id,
            }),
          }).catch(() => {});
          try {
            const nextKey = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
            localStorage.setItem('ktu_checkout_session_key', nextKey);
            checkoutSessionRef.current = nextKey;
          } catch {}
        }
      }
    } catch (err: any) {
      console.error('Checkout error:', err);
      const detail = typeof err?.message === 'string' && err.message.startsWith('Product not found')
        ? err.message
        : 'Please check your connection and try again.';
      showSubmitError(`We could not save your order. ${detail}`);
      setIsLoading(false);
      return;
    }

    // 3. Hand over to the payment page (a payment link reminder is sent
    // automatically after 15 minutes if the order is still unpaid).
    try {
      await startPayment(orderNumber);
    } catch (paymentErr: any) {
      console.error('Payment error:', paymentErr);
      const reason = typeof paymentErr?.message === 'string' ? paymentErr.message : '';
      showSubmitError(
        `We could not open the payment page. ${reason} Your details are saved, so tap Pay to try again.`.replace(/\s+/g, ' ')
      );
      setIsLoading(false);
    }
  };

  if (!ready) {
    return <main className="co min-h-screen bg-white" aria-busy="true" />;
  }

  if (cart.length === 0 && !isLoading) {
    return (
      <main className="co min-h-screen bg-white">
        <div className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center">
          <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-[#f7f3e9] text-[#0B2D71]">
            <i className="ri-shopping-bag-3-line text-2xl" aria-hidden="true" />
          </div>
          <h1 className="font-serif text-3xl italic text-[#0F172A]">Your cart is empty</h1>
          <p className="mt-3 text-[0.9375rem] leading-relaxed text-[#5f5b58]">
            Add something to your cart and come back here to pay.
          </p>
          <Link href="/shop" className="co-btn mt-8 max-w-xs">
            Go to the shop
          </Link>
        </div>
      </main>
    );
  }

  const summary = (
    <OrderSummary
      items={cart.map((item) => ({ ...item, price: mk(item.price, item.id) }))}
      subtotal={subtotal}
      total={total}
      discount={couponDiscount}
      couponCode={appliedCoupon?.code}
      deliveryLabel={isPickup ? 'Free' : 'We will confirm'}
      deliveryQuotedLater={!isPickup}
      dueNow={dueNow}
      balanceDue={balanceAfterDeposit}
    />
  );

  const payLabel = isLoading ? (
    <>
      <span className="co-spinner" aria-hidden="true" />
      Opening payment page
    </>
  ) : (
    <>
      <i className="ri-lock-2-line text-lg" aria-hidden="true" />
      <span className="co-tabular">Pay {formatGhs(dueNow)}</span>
    </>
  );

  return (
    <main className="co min-h-screen bg-white">
      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 lg:px-8 lg:pb-24 lg:pt-10">
        <Link href="/cart" className="co-link inline-flex min-h-[44px] items-center gap-1.5 text-sm">
          <i className="ri-arrow-left-line" aria-hidden="true" />
          Back to cart
        </Link>

        <h1 className="mt-2 font-serif text-3xl italic text-[#0F172A] sm:text-4xl">Checkout</h1>
        <p className="mt-2 text-[0.9375rem] text-[#5f5b58]">
          {user ? (
            <>Signed in as {user.email}</>
          ) : (
            <>
              No account needed. Already have one?{' '}
              <Link href="/auth/login" className="co-link">
                Sign in
              </Link>
            </>
          )}
        </p>

        {/* Order summary: collapsible strip on phones, side panel on desktop */}
        <div className="mt-6 rounded-2xl border border-[#e6dfcf] bg-[#f7f3e9] lg:hidden">
          <button
            type="button"
            onClick={() => setSummaryOpen((open) => !open)}
            aria-expanded={summaryOpen}
            aria-controls="co-summary-panel"
            className="flex min-h-[56px] w-full touch-manipulation select-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B2D71]"
          >
            <span className="flex items-center gap-2 text-[0.9375rem] font-semibold text-[#0F172A]">
              {summaryOpen ? 'Hide' : 'Show'} order ({itemCount} {itemCount === 1 ? 'item' : 'items'})
              <i className="co-chevron ri-arrow-down-s-line text-lg" data-open={summaryOpen} aria-hidden="true" />
            </span>
            <span className="co-tabular text-base font-bold text-[#0B2D71]">{formatGhs(total)}</span>
          </button>
          <div id="co-summary-panel" className="co-collapse" data-open={summaryOpen} inert={!summaryOpen}>
            <div>
              <div className="border-t border-[#e6dfcf] px-4 pb-5 pt-5">{summary}</div>
            </div>
          </div>
        </div>

        <div className="lg:mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-16">
          <form
            id="checkout-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              handlePlaceOrder();
            }}
          >
            {/* ── How to get the order ─────────────────────── */}
            <section aria-labelledby="co-delivery-heading" className="pt-8 lg:pt-0">
              <h2 id="co-delivery-heading" className="text-xl font-semibold text-[#0F172A]">
                How do you want to get your order?
              </h2>

              <div role="radiogroup" aria-labelledby="co-delivery-heading" className="mt-4 space-y-3">
                {DELIVERY_OPTIONS.map((option) => (
                  <Option
                    key={option.value}
                    name="delivery"
                    value={option.value}
                    checked={deliveryMethod === option.value}
                    onSelect={() => chooseDelivery(option.value)}
                    title={option.title}
                    detail={option.detail}
                    aside={option.aside}
                  />
                ))}
              </div>

              {!outsideGhana && (
                <p className="mt-4 text-sm text-[#5f5b58]">
                  Not in Ghana?{' '}
                  <button type="button" className="co-link" onClick={() => chooseDelivery('international')}>
                    Send to another country
                  </button>
                </p>
              )}

              {deliveryMethod === 'pickup' && (
                <div key="pickup" className="co-reveal mt-6 space-y-4">
                  <h3 className="text-base font-semibold text-[#0F172A]">Choose your pickup point</h3>
                  <div role="radiogroup" aria-label="Pickup point" className="space-y-3">
                    <Option
                      name="pickupPoint"
                      value="campus"
                      checked={pickupPoint === 'campus'}
                      onSelect={() => {
                        setPickupPoint('campus');
                        setErrors((prev) => ({
                          ...prev,
                          hostelName: undefined,
                          hostelLocation: undefined,
                          floorNumber: undefined,
                          roomNumber: undefined,
                        }));
                      }}
                      title="On Campus — Ceremony Ground"
                      detail="Pick up your order at the KTU Ceremony Ground. Enter your full name, phone number, and email below."
                      aside="Free"
                    />
                    <Option
                      name="pickupPoint"
                      value="hostel"
                      checked={pickupPoint === 'hostel'}
                      onSelect={() => setPickupPoint('hostel')}
                      title="Hostel"
                      detail="Receive at your hostel. Enter your hostel name, location, floor number, and room number."
                      aside="Free"
                    />
                  </div>

                  {pickupPoint === 'hostel' && (
                    <div className="co-reveal mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-2xl border border-[#e6dfcf] bg-[#f7f3e9]/60 p-4 sm:p-5">
                      <Field id="co-hostelName" label="Hostel name" error={errors.hostelName}>
                        <input
                          {...control('hostelName')}
                          type="text"
                          value={shippingData.hostelName}
                          onChange={(e) => setField('hostelName', e.target.value)}
                          placeholder="e.g. GetFund Hostel"
                          className="co-input"
                        />
                      </Field>
                      <Field id="co-hostelLocation" label="Hostel location" error={errors.hostelLocation}>
                        <input
                          {...control('hostelLocation')}
                          type="text"
                          value={shippingData.hostelLocation}
                          onChange={(e) => setField('hostelLocation', e.target.value)}
                          placeholder="e.g. Okorase / Poly Junction"
                          className="co-input"
                        />
                      </Field>
                      <Field id="co-floorNumber" label="Floor number" error={errors.floorNumber}>
                        <input
                          {...control('floorNumber')}
                          type="text"
                          value={shippingData.floorNumber}
                          onChange={(e) => setField('floorNumber', e.target.value)}
                          placeholder="e.g. 2nd Floor"
                          className="co-input"
                        />
                      </Field>
                      <Field id="co-roomNumber" label="Room number" error={errors.roomNumber}>
                        <input
                          {...control('roomNumber')}
                          type="text"
                          value={shippingData.roomNumber}
                          onChange={(e) => setField('roomNumber', e.target.value)}
                          placeholder="e.g. Room 204"
                          className="co-input"
                        />
                      </Field>
                    </div>
                  )}
                </div>
              )}

              {deliveryMethod === 'doorstep' && (
                <div key="doorstep" className="co-reveal mt-6 space-y-4">
                  <h3 className="text-base font-semibold text-[#0F172A]">Where in Accra?</h3>
                  <Field id="co-city" label="Area" error={errors.city}>
                    <select
                      {...control('city')}
                      value={shippingData.city}
                      onChange={(e) => {
                        setCustomCity('');
                        setField('city', e.target.value);
                      }}
                      autoComplete="address-level2"
                      className="co-input"
                    >
                      <option value="">Choose your area</option>
                      {ACCRA_AREAS.map((area) => (
                        <option key={area} value={area}>{area}</option>
                      ))}
                      <option value={OTHER_CITY}>My area is not listed</option>
                    </select>
                  </Field>
                  {cityIsOther && (
                    <Field id="co-customCity" label="Your area" error={errors.customCity}>
                      <input
                        {...control('customCity')}
                        type="text"
                        value={customCity}
                        onChange={(e) => {
                          setCustomCity(e.target.value);
                          if (errors.customCity) setErrors((prev) => ({ ...prev, customCity: undefined }));
                        }}
                        className="co-input"
                      />
                    </Field>
                  )}
                  <Field
                    id="co-address"
                    label="Street address or landmark"
                    error={errors.address}
                    hint="House number and street, or a landmark close to you."
                  >
                    <input
                      {...control('address', true)}
                      type="text"
                      value={shippingData.address}
                      onChange={(e) => setField('address', e.target.value)}
                      autoComplete="street-address"
                      className="co-input"
                    />
                  </Field>
                </div>
              )}

              {deliveryMethod === 'outside-accra' && (
                <div key="outside-accra" className="co-reveal mt-6 space-y-4">
                  <h3 className="text-base font-semibold text-[#0F172A]">Where should we send it?</h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field id="co-region" label="Region" error={errors.region}>
                      <select
                        {...control('region')}
                        value={shippingData.region}
                        onChange={(e) => {
                          setCustomCity('');
                          setShippingData((prev) => ({ ...prev, region: e.target.value, city: '' }));
                          setErrors((prev) => ({ ...prev, region: undefined, city: undefined, customCity: undefined }));
                        }}
                        autoComplete="address-level1"
                        className="co-input"
                      >
                        <option value="">Choose your region</option>
                        {GHANA_REGIONS.map((region) => (
                          <option key={region} value={region}>{region}</option>
                        ))}
                      </select>
                    </Field>
                    <Field id="co-city" label="Town" error={errors.city}>
                      <select
                        {...control('city')}
                        value={shippingData.city}
                        onChange={(e) => {
                          setCustomCity('');
                          setField('city', e.target.value);
                        }}
                        disabled={!shippingData.region}
                        autoComplete="address-level2"
                        className="co-input"
                      >
                        <option value="">
                          {shippingData.region ? 'Choose your town' : 'Choose a region first'}
                        </option>
                        {townsForRegion.map((town) => (
                          <option key={town} value={town}>{town}</option>
                        ))}
                        {shippingData.region && <option value={OTHER_CITY}>My town is not listed</option>}
                      </select>
                    </Field>
                  </div>
                  {cityIsOther && (
                    <Field id="co-customCity" label="Your town" error={errors.customCity}>
                      <input
                        {...control('customCity')}
                        type="text"
                        value={customCity}
                        onChange={(e) => {
                          setCustomCity(e.target.value);
                          if (errors.customCity) setErrors((prev) => ({ ...prev, customCity: undefined }));
                        }}
                        className="co-input"
                      />
                    </Field>
                  )}
                  <Field
                    id="co-address"
                    label="Bus station or landmark"
                    error={errors.address}
                    hint="The station you prefer, or a landmark in your town."
                  >
                    <input
                      {...control('address', true)}
                      type="text"
                      value={shippingData.address}
                      onChange={(e) => setField('address', e.target.value)}
                      className="co-input"
                    />
                  </Field>
                </div>
              )}

              {outsideGhana && (
                <div key="international" className="co-reveal mt-6 space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h3 className="text-base font-semibold text-[#0F172A]">Sending outside Ghana</h3>
                    <button type="button" className="co-link text-sm" onClick={() => chooseDelivery('pickup')}>
                      I am in Ghana
                    </button>
                  </div>
                  <p className="text-sm text-[#5f5b58]">
                    We will message you with the shipping cost before your order leaves.
                  </p>
                  <Field id="co-country" label="Country" error={errors.country}>
                    <select
                      {...control('country')}
                      value={shippingData.country}
                      onChange={(e) => {
                        const picked = INTERNATIONAL_COUNTRIES.find((c) => c.name === e.target.value);
                        setShippingData((prev) => ({
                          ...prev,
                          country: e.target.value,
                          countryCode: picked?.code || '',
                          countryOther: '',
                        }));
                        setErrors((prev) => ({ ...prev, country: undefined, countryOther: undefined }));
                      }}
                      autoComplete="country-name"
                      className="co-input"
                    >
                      <option value="">Choose your country</option>
                      {INTERNATIONAL_COUNTRIES.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name === 'Other' ? 'Another country' : c.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {shippingData.country === 'Other' && (
                    <Field id="co-countryOther" label="Country name" error={errors.countryOther}>
                      <input
                        {...control('countryOther')}
                        type="text"
                        value={shippingData.countryOther}
                        onChange={(e) => setField('countryOther', e.target.value)}
                        className="co-input"
                      />
                    </Field>
                  )}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field id="co-region" label="State or region" error={errors.region}>
                      <input
                        {...control('region')}
                        type="text"
                        value={shippingData.region}
                        onChange={(e) => setField('region', e.target.value)}
                        autoComplete="address-level1"
                        className="co-input"
                      />
                    </Field>
                    <Field id="co-city" label="City" error={errors.city}>
                      <input
                        {...control('city')}
                        type="text"
                        value={shippingData.city}
                        onChange={(e) => setField('city', e.target.value)}
                        autoComplete="address-level2"
                        className="co-input"
                      />
                    </Field>
                  </div>
                  <Field id="co-address" label="Street address" error={errors.address}>
                    <input
                      {...control('address')}
                      type="text"
                      value={shippingData.address}
                      onChange={(e) => setField('address', e.target.value)}
                      autoComplete="street-address"
                      className="co-input"
                    />
                  </Field>
                </div>
              )}
            </section>

            {/* ── Contact details ──────────────────────────── */}
            <section aria-labelledby="co-details-heading" className="mt-10 border-t border-[#e6dfcf] pt-8">
              <h2 id="co-details-heading" className="text-xl font-semibold text-[#0F172A]">
                Your details
              </h2>

              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                  <Field id="co-firstName" label="First name" error={errors.firstName}>
                    <input
                      {...control('firstName')}
                      type="text"
                      value={shippingData.firstName}
                      onChange={(e) => setField('firstName', e.target.value)}
                      autoComplete="given-name"
                      autoCapitalize="words"
                      className="co-input"
                    />
                  </Field>
                  <Field id="co-lastName" label="Last name" error={errors.lastName}>
                    <input
                      {...control('lastName')}
                      type="text"
                      value={shippingData.lastName}
                      onChange={(e) => setField('lastName', e.target.value)}
                      autoComplete="family-name"
                      autoCapitalize="words"
                      className="co-input"
                    />
                  </Field>
                </div>

                <Field
                  id="co-phone"
                  label="Phone number"
                  error={errors.phone}
                  hint="We call or text this number about your order."
                >
                  <input
                    {...control('phone', true)}
                    type="tel"
                    inputMode="tel"
                    value={shippingData.phone}
                    onChange={(e) => setField('phone', e.target.value)}
                    autoComplete="tel"
                    placeholder="024 123 4567"
                    className="co-input"
                  />
                </Field>

                <Field
                  id="co-email"
                  label="Email address"
                  error={errors.email}
                  hint={user ? 'This is the email on your account.' : 'Your receipt goes here.'}
                >
                  <input
                    {...control('email', true)}
                    type="email"
                    inputMode="email"
                    value={shippingData.email}
                    readOnly={!!user}
                    onChange={(e) => setField('email', e.target.value)}
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="co-input"
                  />
                </Field>
              </div>
            </section>

            {/* ── Payment ──────────────────────────────────── */}
            <section aria-labelledby="co-payment-heading" className="mt-10 border-t border-[#e6dfcf] pt-8">
              <h2 id="co-payment-heading" className="text-xl font-semibold text-[#0F172A]">
                Payment
              </h2>

              {/* Shown only while the owner has "pay half at checkout" switched on. */}
              {halfPaymentEnabled && (
                <div className="co-reveal">
                  <h3 id="co-plan-heading" className="mt-5 text-base font-semibold text-[#0F172A]">
                    How much do you want to pay now?
                  </h3>
                  <div role="radiogroup" aria-labelledby="co-plan-heading" className="mt-3 space-y-3">
                    <Option
                      name="paymentPlan"
                      value="full"
                      checked={paymentPlan === 'full'}
                      onSelect={() => setPaymentPlan('full')}
                      title="Pay in full"
                      detail="Nothing left to pay later."
                      aside={formatGhs(total)}
                    />
                    <Option
                      name="paymentPlan"
                      value="half"
                      checked={paymentPlan === 'half'}
                      onSelect={() => setPaymentPlan('half')}
                      title="Pay half now"
                      detail={`Pay the other ${formatGhs(halfLater)} on delivery, or online any time.`}
                      aside={formatGhs(halfNow)}
                    />
                  </div>
                  {paymentPlan === 'half' && (
                    <p className="co-reveal mt-3 text-sm leading-relaxed text-[#5f5b58]">
                      Your items are reserved as soon as you pay. To pay the balance online, open the{' '}
                      <Link href="/pay" className="co-link">Pay Balance</Link>{' '}
                      page and enter your order number.
                    </p>
                  )}
                </div>
              )}

              <h3 className={`${halfPaymentEnabled ? 'mt-8' : 'mt-5'} text-base font-semibold text-[#0F172A]`}>How you pay</h3>
              <p className="mt-2 text-[0.9375rem] leading-relaxed text-[#5f5b58]">
                You pay on Zoe Pay&apos;s secure page with Mobile Money (MTN, Telecel or AirtelTigo) or a
                Visa or Mastercard. Zoe Pay adds its small processing fee there.
              </p>
            </section>

            {/* ── Pay ──────────────────────────────────────── */}
            <div className="mt-8">
              <div ref={alertRef} role="alert" aria-live="assertive">
                {submitError && (
                  <div className="mb-4 flex items-start gap-3 rounded-xl border border-[#b3261e]/40 bg-[#fdf3f2] px-4 py-3.5 text-[0.9375rem] leading-snug text-[#8c1d18]">
                    <i className="ri-error-warning-fill mt-0.5 text-lg" aria-hidden="true" />
                    <p>{submitError}</p>
                  </div>
                )}
              </div>

              {/* Phones use the fixed Pay bar below instead. */}
              <div className="hidden lg:block">
                <button type="submit" disabled={isLoading} className="co-btn">
                  {payLabel}
                </button>
              </div>

              <p className="text-sm leading-relaxed text-[#5f5b58] lg:mt-4 lg:text-center">
                Need help?{' '}
                <a href={BRAND.contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="co-link">
                  Chat with us on WhatsApp
                </a>
              </p>
            </div>
          </form>

          <aside className="hidden lg:block lg:sticky lg:top-28" aria-label="Your order">
            <div className="rounded-2xl border border-[#e6dfcf] bg-[#f7f3e9] p-7">
              <h2 className="mb-5 text-lg font-semibold text-[#0F172A]">Your order</h2>
              {summary}
              {!appliedCoupon && (
                <p className="mt-5 border-t border-[#e6dfcf] pt-5 text-sm text-[#5f5b58]">
                  Have a coupon?{' '}
                  <Link href="/cart" className="co-link">Add it in your cart</Link>
                </p>
              )}
            </div>
          </aside>
        </div>
      </div>

      {/* Pay bar: always within thumb reach on phones */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#e6dfcf] bg-white px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3 shadow-[0_-10px_24px_-14px_rgba(41,37,36,0.28)] lg:hidden">
        <button type="submit" form="checkout-form" disabled={isLoading} className="co-btn">
          {payLabel}
        </button>
      </div>
    </main>
  );
}

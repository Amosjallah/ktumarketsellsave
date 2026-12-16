'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  computeCouponDiscount,
  isCouponLive,
  normalizeCouponCode,
  toAppliedCoupon,
  type AppliedCoupon,
  type CouponRow,
} from '@/lib/coupons';

interface AdvancedCouponSystemProps {
  subtotal: number;
  shipping?: number;
  onApply: (coupon: AppliedCoupon) => void;
  onRemove: () => void;
  appliedCoupon: AppliedCoupon | null;
}

export default function AdvancedCouponSystem({
  subtotal,
  shipping = 0,
  onApply,
  onRemove,
  appliedCoupon,
}: AdvancedCouponSystemProps) {
  const [couponCode, setCouponCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleApply = async () => {
    const code = normalizeCouponCode(couponCode);
    setError('');
    if (!code) {
      setError('Enter a coupon code');
      return;
    }
    setBusy(true);
    try {
      const { data, error: fetchError } = await supabase
        .from('coupons')
        .select('*')
        .ilike('code', code)
        .maybeSingle();
      if (fetchError) throw fetchError;
      if (!data) {
        setError('Invalid coupon code');
        return;
      }
      const row = data as CouponRow;
      if (!isCouponLive(row)) {
        setError('This coupon is not available');
        return;
      }
      const computed = computeCouponDiscount(row, subtotal, shipping);
      if (!computed.ok) {
        setError(computed.error);
        return;
      }
      onApply(toAppliedCoupon(row));
      setCouponCode('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not apply coupon');
    } finally {
      setBusy(false);
    }
  };

  // Sits on the dark order summary panel in the cart.
  return (
    <div className="space-y-3">
      {appliedCoupon ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-gold/40 bg-white/10 pl-4 pr-1 py-1">
          <div className="min-w-0 py-2">
            <p className="font-mono font-bold text-white truncate">{appliedCoupon.code}</p>
            <p className="text-xs text-brand-cream/80">{appliedCoupon.description || 'Discount applied'}</p>
          </div>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove coupon ${appliedCoupon.code}`}
            className="flex-shrink-0 min-h-[44px] px-3 rounded-lg text-xs font-bold text-brand-gold underline underline-offset-4 active:scale-[0.97] transition-transform"
          >
            Remove
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleApply();
          }}
          noValidate
        >
          <div className="flex gap-2">
            <input
              value={couponCode}
              onChange={(e) => {
                setCouponCode(e.target.value.toUpperCase());
                if (error) setError('');
              }}
              placeholder="Coupon code"
              aria-label="Coupon code"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'coupon-error' : undefined}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-slate-200 bg-white text-brand-ink text-base font-mono placeholder:text-ui-500"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-11 px-4 rounded-xl border border-brand-gold/60 text-white text-xs font-bold uppercase tracking-wider disabled:opacity-50 active:scale-[0.97] transition-transform"
            >
              {busy ? 'Checking' : 'Apply'}
            </button>
          </div>
          {error && (
            <p id="coupon-error" role="alert" className="flex items-center gap-1.5 text-sm text-brand-ivory mt-2">
              <i className="ri-error-warning-line" aria-hidden="true" />
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

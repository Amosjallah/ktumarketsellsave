'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  CHECKOUT_SETTINGS_CATEGORY,
  CHECKOUT_SETTINGS_KEY,
  parseCheckoutSettings,
} from '@/lib/checkout-settings';

/**
 * One settings row: lets the owner switch "pay half at checkout" on or off.
 * Renders only the row content, so place it inside a card.
 */
export default function PayHalfSwitch() {
  const titleId = useId();
  const descId = useId();

  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const mounted = useRef(true);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    setError(null);
    try {
      const { data, error: readError } = await supabase
        .from('site_settings')
        .select('value')
        .eq('key', CHECKOUT_SETTINGS_KEY)
        .maybeSingle();
      if (readError) throw readError;
      if (!mounted.current) return;
      setEnabled(parseCheckoutSettings(data?.value).half_payment_enabled);
    } catch {
      if (!mounted.current) return;
      setLoadFailed(true);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
      if (savedTimer.current) clearTimeout(savedTimer.current);
    };
  }, [load]);

  const toggle = async () => {
    if (loading || saving || loadFailed) return;
    const previous = enabled;
    const next = !previous;

    // Show the new state straight away; put it back if the save fails.
    setEnabled(next);
    setSaving(true);
    setError(null);
    setSaved(false);
    if (savedTimer.current) clearTimeout(savedTimer.current);

    try {
      const { error: saveError } = await supabase.from('site_settings').upsert(
        {
          key: CHECKOUT_SETTINGS_KEY,
          value: { half_payment_enabled: next },
          category: CHECKOUT_SETTINGS_CATEGORY,
        },
        { onConflict: 'key' }
      );
      if (saveError) throw saveError;
      if (!mounted.current) return;
      setSaved(true);
      savedTimer.current = setTimeout(() => {
        if (mounted.current) setSaved(false);
      }, 2500);
    } catch {
      if (!mounted.current) return;
      setEnabled(previous);
      setError(
        `That did not save, so paying half is still ${previous ? 'on' : 'off'}. Check your connection and try again.`
      );
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const unavailable = loading || loadFailed;

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 id={titleId} className="text-base font-semibold text-ui-900">
            Pay half at checkout
          </h3>
          <p id={descId} className="mt-1 text-sm leading-relaxed text-ui-600">
            {loading
              ? 'Checking the current setting.'
              : loadFailed
                ? 'We could not check this setting.'
                : enabled
                  ? 'Shoppers can pay 50% now and the rest on delivery or online.'
                  : 'Shoppers pay the full amount when they order.'}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {!unavailable && (
            <span aria-hidden="true" className="text-sm font-semibold tabular-nums text-ui-600">
              {enabled ? 'On' : 'Off'}
            </span>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-labelledby={titleId}
            aria-describedby={descId}
            disabled={unavailable || saving}
            onClick={toggle}
            className={`relative inline-flex h-11 w-[68px] shrink-0 touch-manipulation rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-forest focus-visible:ring-offset-2 motion-reduce:transition-none ${
              enabled ? 'bg-brand-forest' : 'bg-ui-300'
            } ${unavailable ? 'cursor-not-allowed opacity-50' : saving ? 'cursor-wait' : 'cursor-pointer'}`}
          >
            <span
              aria-hidden="true"
              className={`absolute left-0 top-1 h-9 w-9 rounded-full bg-white shadow transition-transform duration-200 ease-out motion-reduce:transition-none ${
                enabled ? 'translate-x-7' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-ui-500">
        Orders that are already part paid are not affected. Customers can still pay their balance.
      </p>

      <p aria-live="polite" className="text-sm font-medium text-brand-forest">
        {saved && <span className="mt-2 block">Saved</span>}
      </p>

      {error && (
        <p role="alert" className="mt-2 text-sm leading-relaxed text-red-700">
          {error}
        </p>
      )}

      {loadFailed && (
        <div className="mt-1">
          <p role="alert" className="text-sm leading-relaxed text-red-700">
            Check your connection and try again.
          </p>
          <button
            type="button"
            onClick={load}
            className="mt-1 inline-flex min-h-[44px] items-center rounded-lg text-sm font-semibold text-brand-forest underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-forest focus-visible:ring-offset-2"
          >
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

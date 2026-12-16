'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertError,
  alertSupport,
  currentSubscription,
  disableOrderAlerts,
  enableOrderAlerts,
  fetchAlertConfig,
  isIos,
  sendTestAlert,
  type AlertSupport,
} from '@/lib/order-alerts-client';

type Phase = 'loading' | 'not-configured' | 'unsupported' | 'ios-needs-install' | 'blocked' | 'off' | 'on';

type Notice = { tone: 'ok' | 'error'; text: string } | null;

const PHASE_TEXT: Record<Exclude<Phase, 'loading'>, string> = {
  on: 'Alerts are on for this device. You get one for every paid website order, even when the admin is closed.',
  off: 'Get an alert on this device for every paid website order, even when the admin is closed.',
  blocked:
    'Notifications are blocked for this site on this device. Allow them in your browser or phone settings, then come back to this page.',
  unsupported: 'This browser cannot show order alerts. Open the admin in Chrome, Edge or Safari, or use the installed admin app.',
  'ios-needs-install': 'On iPhone and iPad, alerts only work from the admin app on your Home Screen.',
  'not-configured': 'Order alerts are not set up on this site yet.',
};

export default function OrderAlertsCard() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState<'toggle' | 'test' | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const refresh = useCallback(async () => {
    const support: AlertSupport = alertSupport();
    if (support !== 'ready') {
      setPhase(support);
      return;
    }
    try {
      const config = await fetchAlertConfig();
      if (!config.configured || !config.publicKey) {
        setPhase('not-configured');
        return;
      }
      setPublicKey(config.publicKey);
      if (Notification.permission === 'denied') {
        setPhase('blocked');
        return;
      }
      const subscription = Notification.permission === 'granted' ? await currentSubscription() : null;
      setPhase(subscription ? 'on' : 'off');
    } catch {
      setPhase('off');
      setNotice({ tone: 'error', text: 'Could not check alerts on this device. Check your connection and reload.' });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const turnOn = async () => {
    if (!publicKey || busy) return;
    setBusy('toggle');
    setNotice(null);
    try {
      await enableOrderAlerts(publicKey);
      setPhase('on');
      setNotice({ tone: 'ok', text: 'Alerts are on. Send a test to see how one looks.' });
    } catch (err) {
      if (err instanceof AlertError && err.code === 'blocked') {
        setPhase('blocked');
      } else {
        setNotice({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Could not turn alerts on. Please try again.',
        });
      }
    } finally {
      setBusy(null);
    }
  };

  const turnOff = async () => {
    if (busy) return;
    setBusy('toggle');
    setNotice(null);
    try {
      await disableOrderAlerts();
      setPhase('off');
      setNotice({ tone: 'ok', text: 'Alerts are off for this device.' });
    } catch {
      setNotice({ tone: 'error', text: 'Could not turn alerts off. Please try again.' });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    if (busy) return;
    setBusy('test');
    setNotice(null);
    try {
      await sendTestAlert();
      setNotice({ tone: 'ok', text: 'Test sent. It should appear on this device in a few seconds.' });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'The test could not be sent. Please try again.',
      });
    } finally {
      setBusy(null);
    }
  };

  const isOn = phase === 'on';
  const canToggle = phase === 'on' || phase === 'off';

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-ui-900">Order alerts on this device</h2>
          <p className="mt-1 text-sm leading-relaxed text-ui-600">
            {phase === 'loading' ? 'Checking this device…' : PHASE_TEXT[phase]}
          </p>
        </div>

        {canToggle && (
          <button
            type="button"
            role="switch"
            aria-checked={isOn}
            aria-label="Order alerts on this device"
            disabled={busy !== null}
            onClick={isOn ? turnOff : turnOn}
            className="admin-switch group relative -my-1 flex h-11 w-16 shrink-0 cursor-pointer items-center justify-center rounded-full focus:outline-none disabled:cursor-wait disabled:opacity-60"
          >
            <span
              className={`relative block h-8 w-14 rounded-full transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-brand-forest group-focus-visible:ring-offset-2 ${
                isOn ? 'bg-brand-forest' : 'bg-ui-300'
              }`}
            >
              <span
                className={`absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-150 ease-out ${
                  isOn ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        )}
      </div>

      {phase === 'ios-needs-install' && (
        <ol className="mt-4 space-y-2 text-sm leading-relaxed text-ui-700">
          <li className="flex gap-3">
            <span className="font-bold tabular-nums text-ui-900">1.</span>
            <span>Open this page in Safari and tap the Share button.</span>
          </li>
          <li className="flex gap-3">
            <span className="font-bold tabular-nums text-ui-900">2.</span>
            <span>Choose Add to Home Screen, then Add.</span>
          </li>
          <li className="flex gap-3">
            <span className="font-bold tabular-nums text-ui-900">3.</span>
            <span>Open HB Admin from your Home Screen, come back to Shop settings and turn alerts on.</span>
          </li>
        </ol>
      )}

      {phase === 'unsupported' && isIos() && (
        <p className="mt-3 text-sm leading-relaxed text-ui-600">
          Alerts need iOS 16.4 or newer. Update this device in Settings, General, Software Update.
        </p>
      )}

      {isOn && (
        <div className="mt-4">
          <button
            type="button"
            onClick={test}
            disabled={busy !== null}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-ui-300 bg-white px-4 text-sm font-semibold text-ui-800 transition-colors hover:bg-ui-50 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60"
          >
            <i className={`${busy === 'test' ? 'ri-loader-4-line animate-spin' : 'ri-send-plane-line'} text-base`} aria-hidden="true" />
            {busy === 'test' ? 'Sending…' : 'Send a test alert'}
          </button>
        </div>
      )}

      {phase !== 'loading' && phase !== 'not-configured' && (
        <figure className="mt-5">
          <figcaption className="text-xs font-semibold text-ui-500">What an alert looks like</figcaption>
          <div className="mt-2 flex max-w-sm items-start gap-3 rounded-2xl bg-brand-deep p-3.5 text-brand-ivory">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/admin-icon-192.png" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <p className="truncate text-sm font-bold">New order: GH₵350.00</p>
                <span className="shrink-0 text-[11px] text-brand-gold">now</span>
              </div>
              <p className="mt-0.5 text-[13px] leading-snug text-brand-ivory/85">Ama Mensah · 2 items · Doorstep delivery</p>
              <p className="text-[13px] leading-snug text-brand-ivory/85">Paid in full · ORD-1024</p>
            </div>
          </div>
        </figure>
      )}

      <p
        aria-live="polite"
        className={`mt-3 min-h-[1.25rem] text-sm ${notice?.tone === 'error' ? 'text-red-700' : 'text-brand-forest'}`}
      >
        {notice?.text || ''}
      </p>

      <p className="text-sm leading-relaxed text-ui-500">
        Each phone or computer is switched on separately. Turn it on here on every device that should get alerts.
      </p>
    </div>
  );
}

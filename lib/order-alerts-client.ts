import { supabase } from '@/lib/supabase';

/**
 * Browser side of the order alerts: asks the phone for permission, gets its
 * alert address from the browser and hands it to the server (lib/push.ts).
 */

/** Set while alerts are on for this device, so other screens can tell without asking the browser. */
export const ALERTS_FLAG = 'hb.orderAlerts.on';
const SYNCED_FLAG = 'hb.orderAlerts.synced';

export type AlertSupport =
  /** Everything needed is here. */
  | 'ready'
  /** iPhone or iPad in a normal browser tab: alerts only work from the installed app. */
  | 'ios-needs-install'
  /** This browser cannot do alerts at all. */
  | 'unsupported';

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function alertSupport(): AlertSupport {
  if (typeof window === 'undefined') return 'unsupported';
  const capable = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (capable) return 'ready';
  return isIos() && !isInstalledApp() ? 'ios-needs-install' : 'unsupported';
}

export function alertsFlagOn(): boolean {
  try {
    return localStorage.getItem(ALERTS_FLAG) === '1';
  } catch {
    return false;
  }
}

function setFlag(on: boolean) {
  try {
    if (on) localStorage.setItem(ALERTS_FLAG, '1');
    else localStorage.removeItem(ALERTS_FLAG);
    sessionStorage.removeItem(SYNCED_FLAG);
  } catch {
    /* private browsing: the alerts still work, only the shortcut flag is lost */
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  return headers;
}

async function api(method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown) {
  const res = await fetch('/api/admin/push', {
    method,
    headers: await authHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'Something went wrong. Please try again.');
  return json;
}

export async function fetchAlertConfig(): Promise<{ configured: boolean; publicKey: string | null }> {
  return api('GET');
}

function keyBytes(base64Url: string): Uint8Array {
  const padded = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function waitForState(worker: ServiceWorker, state: ServiceWorkerState, ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (worker.state === state) return resolve();
    const timer = setTimeout(resolve, ms);
    worker.addEventListener('statechange', () => {
      if (worker.state === state) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

/**
 * Makes sure the newest service worker is the one in charge. An older copy
 * knows nothing about alerts, and a new one normally waits for a page to
 * invite it in.
 */
async function readyWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register('/service-worker.js', { scope: '/' });
  await registration.update().catch(() => undefined);

  const pending = registration.installing || registration.waiting;
  if (pending) {
    if (pending.state !== 'installed') await waitForState(pending, 'installed', 8000);
    if (registration.active) pending.postMessage({ type: 'SKIP_WAITING' });
    await waitForState(pending, 'activated', 8000);
  }
  return navigator.serviceWorker.ready;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac/.test(ua)
            ? 'Mac'
            : 'Device';
  return isInstalledApp() ? `${device} app` : `${device} browser`;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (alertSupport() !== 'ready') return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

export class AlertError extends Error {
  code: 'blocked' | 'dismissed' | 'failed';
  constructor(code: 'blocked' | 'dismissed' | 'failed', message: string) {
    super(message);
    this.code = code;
  }
}

/** Turns alerts on for this device. Must be called from a tap, or the browser refuses to ask. */
export async function enableOrderAlerts(publicKey: string): Promise<PushSubscription> {
  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    throw new AlertError('blocked', 'Notifications are blocked for this site on this device.');
  }
  if (permission !== 'granted') {
    throw new AlertError('dismissed', 'You closed the question without allowing notifications.');
  }

  let subscription: PushSubscription;
  try {
    const registration = await readyWorker();
    const existing = await registration.pushManager.getSubscription();
    subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey) as BufferSource,
      }));
  } catch (err) {
    throw new AlertError(
      'failed',
      err instanceof Error && err.message ? `This device could not turn alerts on (${err.message}).` : 'This device could not turn alerts on.'
    );
  }

  await api('POST', { subscription: subscription.toJSON(), label: deviceLabel() });
  setFlag(true);
  return subscription;
}

export async function disableOrderAlerts(): Promise<void> {
  const subscription = await currentSubscription();
  if (subscription) {
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe().catch(() => undefined);
    await api('DELETE', { endpoint }).catch(() => undefined);
  }
  setFlag(false);
}

export async function sendTestAlert(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) throw new Error('Turn alerts on for this device first.');
  await api('PUT', { endpoint: subscription.endpoint });
}

/**
 * Quiet upkeep, run once per visit from the admin top bar. A browser may
 * renew or drop its alert address on its own; this hands the server the
 * current one so alerts keep arriving.
 */
export async function keepOrderAlertsFresh(): Promise<void> {
  try {
    if (!alertsFlagOn() || alertSupport() !== 'ready') return;
    if (Notification.permission !== 'granted') return;
    if (sessionStorage.getItem(SYNCED_FLAG) === '1') return;

    let subscription = await currentSubscription();
    if (!subscription) {
      const config = await fetchAlertConfig();
      if (!config.configured || !config.publicKey) return;
      const registration = await readyWorker();
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(config.publicKey) as BufferSource,
      });
    }
    await api('POST', { subscription: subscription.toJSON(), label: deviceLabel() });
    sessionStorage.setItem(SYNCED_FLAG, '1');
  } catch {
    /* tried again on the next visit */
  }
}

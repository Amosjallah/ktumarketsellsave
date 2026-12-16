import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import {
  ownsSubscription,
  parseSubscription,
  pushConfigured,
  removeSubscription,
  saveSubscription,
  sendPushToEndpoint,
  vapidPublicKey,
} from '@/lib/push';

export const dynamic = 'force-dynamic';

/**
 * Order alerts for the signed-in staff member's own device.
 *
 *   GET     is the site set up for alerts, and with which public key
 *   POST    save this device (or re-save it, the browser may renew its address)
 *   PUT     send one test alert to this device only
 *   DELETE  stop alerts on this device
 */

async function staff(request: NextRequest) {
  const auth = await verifyAuth(request, { requireAdmin: true });
  if (!auth.authenticated || !auth.user?.id) return null;
  return auth.user.id as string;
}

const unauthorized = () => NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });

export async function GET(request: NextRequest) {
  if (!(await staff(request))) return unauthorized();
  return NextResponse.json({ configured: pushConfigured(), publicKey: pushConfigured() ? vapidPublicKey() : null });
}

export async function POST(request: NextRequest) {
  const userId = await staff(request);
  if (!userId) return unauthorized();
  if (!pushConfigured()) {
    return NextResponse.json({ error: 'Order alerts are not set up on this site yet.' }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const subscription = parseSubscription(body?.subscription);
  if (!subscription) {
    return NextResponse.json({ error: 'This browser did not give a usable alert address.' }, { status: 400 });
  }
  const label = typeof body?.label === 'string' ? body.label : null;

  try {
    await saveSubscription(userId, subscription, label);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[push] save failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not save this device. Please try again.' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const userId = await staff(request);
  if (!userId) return unauthorized();
  if (!pushConfigured()) {
    return NextResponse.json({ error: 'Order alerts are not set up on this site yet.' }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : '';
  try {
    if (!endpoint || !(await ownsSubscription(userId, endpoint))) {
      return NextResponse.json({ error: 'Turn alerts on for this device first.' }, { status: 404 });
    }
    const result = await sendPushToEndpoint(endpoint, {
      title: 'Test alert from KTU MARKET',
      body: 'Order alerts are working on this device.',
      url: '/admin/orders',
      tag: 'ktumarket-test',
    });
    if (!result.sent) {
      return NextResponse.json(
        { error: 'The alert could not be sent. Turn alerts off and on again, then retry.' },
        { status: 502 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[push] test failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'The alert could not be sent. Please try again.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const userId = await staff(request);
  if (!userId) return unauthorized();

  const body = await request.json().catch(() => null);
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : '';
  if (!endpoint) return NextResponse.json({ error: 'Missing device address.' }, { status: 400 });

  try {
    await removeSubscription(userId, endpoint);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[push] remove failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not turn alerts off. Please try again.' }, { status: 500 });
  }
}

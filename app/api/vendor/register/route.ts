import { NextRequest, NextResponse } from 'next/server';
import { registerVendor, signInWithPassword } from '@/lib/db/auth-server';
import { checkRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/vendor/register
 * Creates a vendor login (role 'vendor') and a pending shop record, then signs
 * the new vendor in so they land on their dashboard awaiting approval.
 */
export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const limit = checkRateLimit(`vendor-register:${ip}`, { maxRequests: 5, windowSeconds: 60 });
  if (!limit.success) {
    return NextResponse.json({ error: 'Too many attempts. Please try again shortly.' }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const email = typeof body.email === 'string' ? body.email : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const shopName = typeof body.shopName === 'string' ? body.shopName : '';

  const result = await registerVendor({
    email,
    password,
    shopName,
    phone: typeof body.phone === 'string' ? body.phone : undefined,
    faculty: typeof body.faculty === 'string' ? body.faculty : undefined,
    description: typeof body.description === 'string' ? body.description : undefined,
  });

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  // Sign the vendor straight in so they can see their pending dashboard.
  const session = await signInWithPassword(email, password);
  if ('error' in session) {
    return NextResponse.json({ vendorId: result.vendorId, session: null }, { status: 201 });
  }
  return NextResponse.json({ vendorId: result.vendorId, session: session.session, user: session.user }, { status: 201 });
}

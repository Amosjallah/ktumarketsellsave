import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { slugifyShop } from '@/lib/vendor-session';
import { checkRateLimit } from '@/lib/rate-limit';
import { getSellerWhatsAppChannelUrl, normalizePhoneForWhatsApp } from '@/lib/escrow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/vendor/register
 * Creates a Supabase Auth user (role 'vendor' in profiles) and an active
 * vendor shop record so the seller can immediately access /vendor and
 * upload/manage products.
 */
export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const limit = checkRateLimit(`vendor-register:${ip}`, { maxRequests: 10, windowSeconds: 60 });
  if (!limit.success) {
    return NextResponse.json({ error: 'Too many attempts. Please try again shortly.' }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const email = (typeof body.email === 'string' ? body.email : '').trim().toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const ownerName = (typeof body.ownerName === 'string' ? body.ownerName : '').trim();
  const shopName = (typeof body.shopName === 'string' ? body.shopName : '').trim();
  const phoneRaw = typeof body.phone === 'string' ? body.phone.trim() : '';
  const phoneDigits = normalizePhoneForWhatsApp(phoneRaw);
  const whatsappRaw = typeof body.whatsappPhone === 'string' ? body.whatsappPhone.trim() : '';
  const whatsappDigits = normalizePhoneForWhatsApp(whatsappRaw);
  const faculty = typeof body.faculty === 'string' ? body.faculty.trim() || null : null;
  const description = typeof body.description === 'string' ? body.description.trim() || null : null;

  if (!ownerName) {
    return NextResponse.json({ error: 'Enter your full name.' }, { status: 400 });
  }
  if (!email || !password) {
    return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
  }
  if (!shopName) {
    return NextResponse.json({ error: 'Enter a shop name.' }, { status: 400 });
  }
  if (!phoneDigits || phoneDigits.length < 9) {
    return NextResponse.json({ error: 'Enter your phone / MoMo number for calls and order payouts.' }, { status: 400 });
  }
  if (!whatsappDigits || whatsappDigits.length < 9) {
    return NextResponse.json({ error: 'Enter your WhatsApp number so we can add you to the Sellers WhatsApp Channel.' }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
  }

  // Create Supabase Auth user (auto-confirmed so seller can sign in immediately).
  const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: ownerName,
      shop_name: shopName,
      phone: phoneRaw,
      momo_number: phoneRaw,
      whatsapp_phone: whatsappDigits,
      whatsapp_channel_pending: true,
      account_type: 'vendor',
    },
  });

  if (createError || !created?.user) {
    const msg = createError?.message || 'Could not create seller account.';
    const friendly = /already.*registered|exists/i.test(msg)
      ? 'An account with this email already exists. Please sign in instead.'
      : msg;
    return NextResponse.json({ error: friendly }, { status: 400 });
  }

  const userId = created.user.id;

  // Ensure profile has role = 'vendor'.
  const { error: profileError } = await supabaseAdmin
    .from('profiles')
    .upsert(
      {
        id: userId,
        email,
        role: 'vendor',
        full_name: ownerName,
        phone: phoneRaw,
      },
      { onConflict: 'id' }
    );

  if (profileError) {
    await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    return NextResponse.json({ error: profileError.message }, { status: 400 });
  }

  // Build unique shop slug.
  const base = slugifyShop(shopName);
  let slug = base;
  for (let i = 0; i < 20; i++) {
    const { data: clash } = await supabaseAdmin
      .from('vendors')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (!clash) break;
    slug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
  }

  const { data: vendor, error: vendorError } = await supabaseAdmin
    .from('vendors')
    .insert({
      user_id: userId,
      shop_name: shopName,
      slug,
      email,
      phone: phoneRaw,
      faculty,
      description,
      status: 'approved',
      approved_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (vendorError || !vendor) {
    await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    return NextResponse.json({ error: vendorError?.message || 'Could not create shop.' }, { status: 400 });
  }

  const whatsappChannelUrl = await getSellerWhatsAppChannelUrl();

  return NextResponse.json({ vendorId: vendor.id, userId, whatsappChannelUrl }, { status: 201 });
}

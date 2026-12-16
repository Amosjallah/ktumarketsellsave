import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const { data, error } = await supabaseAdmin
    .from('vendors')
    .select('id, shop_name, slug, description, logo_url, banner_url, phone, email, faculty, status, rejection_reason, created_at')
    .eq('id', auth.vendor.vendorId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ vendor: data ?? null });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const updates: Record<string, any> = { updated_at: new Date().toISOString() };
  let hasField = false;

  if (typeof body.shop_name === 'string' && body.shop_name.trim()) {
    updates.shop_name = body.shop_name.trim();
    hasField = true;
  }
  if (typeof body.description === 'string') {
    updates.description = body.description.trim() || null;
    hasField = true;
  }
  if (typeof body.phone === 'string') {
    updates.phone = body.phone.trim() || null;
    hasField = true;
  }
  if (typeof body.faculty === 'string') {
    updates.faculty = body.faculty.trim() || null;
    hasField = true;
  }
  if (typeof body.logo_url === 'string') {
    updates.logo_url = body.logo_url.trim() || null;
    hasField = true;
  }
  if (typeof body.banner_url === 'string') {
    updates.banner_url = body.banner_url.trim() || null;
    hasField = true;
  }

  if (!hasField) {
    return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  }

  const { error } = await supabaseAdmin
    .from('vendors')
    .update(updates)
    .eq('id', auth.vendor.vendorId);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireScreen, logActivity, clientIp } from '@/lib/admin-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES = ['pending', 'approved', 'suspended', 'rejected'];

/** GET /api/admin/vendors — every shop with the numbers the admin needs to manage it. */
export async function GET(request: NextRequest) {
  const auth = await requireScreen(request, 'vendors');
  if (auth.error) return auth.error;

  const { data: vendors, error } = await supabaseAdmin
    .from('vendors')
    .select('id, shop_name, slug, email, phone, faculty, description, status, rejection_reason, approved_at, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const [{ data: products }, { data: vendorOrders }] = await Promise.all([
    supabaseAdmin
      .from('products')
      .select('vendor_id, status')
      .not('vendor_id', 'is', null)
      .neq('status', 'archived'),
    supabaseAdmin
      .from('vendor_orders')
      .select('vendor_id, subtotal, status'),
  ]);

  const productCountByVendor: Record<string, number> = {};
  for (const p of products || []) {
    if (p.vendor_id) productCountByVendor[p.vendor_id] = (productCountByVendor[p.vendor_id] || 0) + 1;
  }

  const orderCountByVendor: Record<string, number> = {};
  const revenueByVendor: Record<string, number> = {};
  for (const vo of vendorOrders || []) {
    if (!vo.vendor_id) continue;
    orderCountByVendor[vo.vendor_id] = (orderCountByVendor[vo.vendor_id] || 0) + 1;
    if (vo.status !== 'cancelled') {
      revenueByVendor[vo.vendor_id] = (revenueByVendor[vo.vendor_id] || 0) + Number(vo.subtotal || 0);
    }
  }

  const rows = (vendors || [])
    .map((v: any) => ({
      ...v,
      owner_email: v.email,
      product_count: productCountByVendor[v.id] || 0,
      order_count: orderCountByVendor[v.id] || 0,
      revenue: revenueByVendor[v.id] || 0,
    }))
    .sort((a: any, b: any) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

  return NextResponse.json({ vendors: rows });
}

/** PATCH /api/admin/vendors — approve, reject, or suspend a shop. */
export async function PATCH(request: NextRequest) {
  const auth = await requireScreen(request, 'vendors');
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id : '';
  const status = typeof body.status === 'string' ? body.status : '';
  if (!id) return NextResponse.json({ error: 'Vendor id is required.' }, { status: 400 });
  if (!STATUSES.includes(status)) return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });

  const rejection =
    status === 'rejected' && typeof body.rejection_reason === 'string'
      ? body.rejection_reason.trim() || null
      : null;

  const { data: existing } = await supabaseAdmin
    .from('vendors')
    .select('id, approved_at')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return NextResponse.json({ error: 'Vendor not found.' }, { status: 404 });

  const updates: Record<string, any> = {
    status,
    rejection_reason: rejection,
    updated_at: new Date().toISOString(),
  };
  if (status === 'approved' && !existing.approved_at) {
    updates.approved_at = new Date().toISOString();
  }

  const { error } = await supabaseAdmin.from('vendors').update(updates).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await logActivity({
    userId: auth.member.id,
    action: `vendor.${status}`,
    entityType: 'vendor',
    entityId: id,
    details: rejection ? { rejection_reason: rejection } : {},
    ip: clientIp(request),
  });

  return NextResponse.json({ ok: true });
}

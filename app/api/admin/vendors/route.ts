import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { requireScreen, logActivity, clientIp } from '@/lib/admin-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES = ['pending', 'approved', 'suspended', 'rejected'];

/** GET /api/admin/vendors — every shop with the numbers the admin needs to approve it. */
export async function GET(request: NextRequest) {
  const auth = await requireScreen(request, 'vendors');
  if (auth.error) return auth.error;

  const { rows } = await query(
    `SELECT v.id, v.shop_name, v.slug, v.email, v.phone, v.faculty, v.description,
            v.status::text AS status, v.rejection_reason, v.approved_at, v.created_at,
            u.email AS owner_email,
            (SELECT count(*) FROM products p WHERE p.vendor_id = v.id AND p.status <> 'archived') AS product_count,
            (SELECT count(*) FROM vendor_orders vo WHERE vo.vendor_id = v.id) AS order_count,
            (SELECT COALESCE(sum(vo.subtotal), 0) FROM vendor_orders vo
              WHERE vo.vendor_id = v.id AND vo.status <> 'cancelled') AS revenue
       FROM vendors v
       LEFT JOIN users u ON u.id = v.user_id
      ORDER BY
        CASE v.status WHEN 'pending' THEN 0 ELSE 1 END,
        v.created_at DESC`
  );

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

  const rejection = status === 'rejected' && typeof body.rejection_reason === 'string'
    ? body.rejection_reason.trim() || null
    : null;

  const { rows } = await query<{ id: string }>(
    `UPDATE vendors
        SET status = $1::vendor_status,
            rejection_reason = $2,
            approved_at = CASE WHEN $1 = 'approved' THEN COALESCE(approved_at, now()) ELSE approved_at END,
            updated_at = now()
      WHERE id = $3
      RETURNING id`,
    [status, rejection, id]
  );
  if (!rows.length) return NextResponse.json({ error: 'Vendor not found.' }, { status: 404 });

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

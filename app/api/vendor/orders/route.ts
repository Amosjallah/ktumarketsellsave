import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Orders that include at least one item from the signed-in vendor. */
export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;
  const { vendorId } = auth.vendor;

  const { rows } = await query(
    `SELECT vo.id, vo.status::text AS status, vo.subtotal::float AS subtotal, vo.item_count,
            vo.fulfilled_at, vo.created_at,
            o.id AS order_id, o.order_number, o.email, o.phone,
            o.payment_status::text AS payment_status,
            o.shipping_address, o.customer_confirmed_at, o.created_at AS order_created_at,
            COALESCE((
              SELECT json_agg(json_build_object(
                'name', oi.product_name,
                'variant', oi.variant_name,
                'quantity', oi.quantity,
                'unit_price', oi.unit_price,
                'total_price', oi.total_price
              ))
              FROM order_items oi
              WHERE oi.order_id = vo.order_id AND oi.vendor_id = $1
            ), '[]'::json) AS items
       FROM vendor_orders vo
       JOIN orders o ON o.id = vo.order_id
      WHERE vo.vendor_id = $1
      ORDER BY vo.created_at DESC
      LIMIT 200`,
    [vendorId]
  );

  return NextResponse.json({ orders: rows });
}

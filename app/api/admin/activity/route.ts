import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { requireScreen } from '@/lib/admin-session';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 50;

export async function GET(request: NextRequest) {
  const auth = await requireScreen(request, 'activity');
  if (auth.error) return auth.error;

  const params = request.nextUrl.searchParams;
  const user = params.get('user');
  const view = params.get('view') === 'sales' ? 'sales' : 'activity';
  const page = Math.max(0, Number(params.get('page')) || 0);
  const userFilter = user && UUID.test(user) ? user : null;

  const team = await query(
    `SELECT id, COALESCE(NULLIF(full_name, ''), email) AS name, role::text AS role
       FROM profiles WHERE role IN ('admin', 'staff') ORDER BY name`
  );

  if (view === 'sales') {
    const { rows } = await query(
      `SELECT oi.id, oi.product_name, oi.variant_name, oi.quantity, oi.total_price::float AS total,
              o.id AS order_id, o.order_number, o.created_at, o.payment_status, o.payment_method,
              COALESCE(o.metadata->>'sold_by_name', oi.metadata->>'sold_by', 'Unassigned') AS sold_by
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
        WHERE (o.metadata->>'pos_sale') = 'true'
          AND ($1::uuid IS NULL OR o.metadata->>'sold_by_id' = $1::text)
        ORDER BY o.created_at DESC
        LIMIT $2 OFFSET $3`,
      [userFilter, PAGE_SIZE + 1, page * PAGE_SIZE]
    );
    return NextResponse.json({
      team: team.rows,
      sales: rows.slice(0, PAGE_SIZE),
      hasMore: rows.length > PAGE_SIZE,
    });
  }

  const { rows } = await query(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at,
            COALESCE(NULLIF(p.full_name, ''), p.email, 'Removed user') AS who,
            p.role::text AS role
       FROM audit_logs a
       LEFT JOIN profiles p ON p.id = a.user_id
      WHERE ($1::uuid IS NULL OR a.user_id = $1::uuid)
      ORDER BY a.created_at DESC
      LIMIT $2 OFFSET $3`,
    [userFilter, PAGE_SIZE + 1, page * PAGE_SIZE]
  );
  return NextResponse.json({
    team: team.rows,
    activity: rows.slice(0, PAGE_SIZE),
    hasMore: rows.length > PAGE_SIZE,
  });
}

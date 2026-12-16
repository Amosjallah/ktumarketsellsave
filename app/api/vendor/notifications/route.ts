import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/vendor/notifications — seller notifications + unread count. */
export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const summaryOnly = request.nextUrl.searchParams.get('summary') === '1';

  const { count } = await supabaseAdmin
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', auth.vendor.userId)
    .is('read_at', null);

  if (summaryOnly) {
    return NextResponse.json({ unreadCount: count || 0 });
  }

  const { data, error } = await supabaseAdmin
    .from('notifications')
    .select('id, type, title, message, data, read_at, created_at')
    .eq('user_id', auth.vendor.userId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    notifications: data || [],
    unreadCount: count || 0,
  });
}

/** PATCH /api/vendor/notifications — mark one or all notifications as read. */
export async function PATCH(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const now = new Date().toISOString();

  if (body.markAll) {
    const { error } = await supabaseAdmin
      .from('notifications')
      .update({ read_at: now })
      .eq('user_id', auth.vendor.userId)
      .is('read_at', null);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) {
    return NextResponse.json({ error: 'Notification id is required.' }, { status: 400 });
  }

  const { error } = await supabaseAdmin
    .from('notifications')
    .update({ read_at: now })
    .eq('id', id)
    .eq('user_id', auth.vendor.userId);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

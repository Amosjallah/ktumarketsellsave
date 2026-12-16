import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { clientIp, logActivity, requireScreen } from '@/lib/admin-session';
import { ADMIN_SCREENS, STAFF_PERMISSIONS_KEY, parseStaffPermissions } from '@/lib/admin-permissions';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireScreen(request, 'roles');
  if (auth.error) return auth.error;

  const { rows } = await query<{ value: unknown }>(`SELECT value FROM site_settings WHERE key = $1`, [
    STAFF_PERMISSIONS_KEY,
  ]);
  return NextResponse.json({ permissions: parseStaffPermissions(rows[0]?.value) });
}

export async function PUT(request: NextRequest) {
  const auth = await requireScreen(request, 'roles');
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const permissions = parseStaffPermissions({ screens: body?.permissions });
  const grantable = ADMIN_SCREENS.filter((s) => !s.adminOnly).map((s) => s.key);
  if (!grantable.some((key) => permissions[key])) {
    return NextResponse.json({ error: 'Give staff at least one screen, or remove them from the team instead.' }, { status: 400 });
  }

  await query(
    `INSERT INTO site_settings (key, value, category)
     VALUES ($1, $2::jsonb, 'team')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [STAFF_PERMISSIONS_KEY, JSON.stringify({ screens: permissions })]
  );
  await logActivity({
    userId: auth.member.id,
    action: 'update',
    entityType: 'roles',
    details: { label: 'Staff screen access', fields: grantable.filter((k) => permissions[k]) },
    ip: clientIp(request),
  });
  return NextResponse.json({ permissions, message: 'Staff access saved. It applies the next time they open a page.' });
}

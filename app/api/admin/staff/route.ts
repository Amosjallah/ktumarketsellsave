import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { query } from '@/lib/db/pool';
import { createTeamMember } from '@/lib/db/auth-server';
import { clientIp, logActivity, requireScreen } from '@/lib/admin-session';
import { parseStaffPermissions, permissionsFromProfile, type StaffPermissions } from '@/lib/admin-permissions';

export const dynamic = 'force-dynamic';

const ROLES = new Set(['admin', 'staff']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clean(value: unknown, max = 120): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function screensFromBody(value: unknown): StaffPermissions | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return parseStaffPermissions({ screens: value });
}

async function saveScreens(userId: string, screens: StaffPermissions) {
  await query(
    `UPDATE profiles
        SET preferences = jsonb_set(COALESCE(preferences, '{}'::jsonb), '{screens}', $2::jsonb, true),
            updated_at = now()
      WHERE id = $1`,
    [userId, JSON.stringify(screens)]
  );
}

export async function GET(request: NextRequest) {
  const auth = await requireScreen(request, 'staff');
  if (auth.error) return auth.error;

  const { rows } = await query(
    `SELECT p.id, p.email, p.full_name, p.phone, p.role::text AS role, p.created_at, p.preferences,
            u.last_sign_in_at,
            COALESCE(s.sales, 0)::int AS sales,
            COALESCE(s.revenue, 0)::float AS revenue,
            COALESCE(a.actions, 0)::int AS actions_today
       FROM profiles p
       LEFT JOIN users u ON u.id = p.id
       LEFT JOIN (
         SELECT metadata->>'sold_by_id' AS staff_id, COUNT(*) AS sales, SUM(total) AS revenue
           FROM orders
          WHERE payment_status = 'paid' AND metadata->>'sold_by_id' IS NOT NULL
          GROUP BY 1
       ) s ON s.staff_id = p.id::text
       LEFT JOIN (
         SELECT user_id, COUNT(*) AS actions FROM audit_logs
          WHERE created_at >= date_trunc('day', now()) GROUP BY user_id
       ) a ON a.user_id = p.id
      WHERE p.role IN ('admin', 'staff')
      ORDER BY (p.role = 'admin') DESC, p.created_at ASC`
  );
  return NextResponse.json({
    staff: rows.map((row) => {
      const record = row as { preferences?: unknown };
      return { ...record, screens: permissionsFromProfile(record.preferences), preferences: undefined };
    }),
    me: auth.member.id,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireScreen(request, 'staff');
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const email = clean(body.email, 160).toLowerCase();
  const fullName = clean(body.fullName);
  const phone = clean(body.phone, 30);
  const role = clean(body.role, 10);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!EMAIL.test(email)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  if (!fullName) return NextResponse.json({ error: 'Enter their full name.' }, { status: 400 });
  if (!ROLES.has(role)) return NextResponse.json({ error: 'Choose Admin or Staff.' }, { status: 400 });

  const existing = await query<{ id: string; role: string }>(
    `SELECT id, role::text AS role FROM profiles WHERE lower(email) = $1 LIMIT 1`,
    [email]
  );

  let userId: string;
  let promoted = false;
  if (existing.rows[0]) {
    if (ROLES.has(existing.rows[0].role)) {
      return NextResponse.json({ error: 'This person is already on the team.' }, { status: 409 });
    }
    userId = existing.rows[0].id;
    promoted = true;
  } else {
    const created = await createTeamMember(email, password, role as 'admin' | 'staff', fullName);
    if (created.error || !created.userId) {
      return NextResponse.json({ error: created.error || 'Could not create the account.' }, { status: 400 });
    }
    userId = created.userId;
  }

  await query(
    `UPDATE profiles SET role = $2::user_role, full_name = $3, phone = NULLIF($4, ''), updated_at = now() WHERE id = $1`,
    [userId, role, fullName, phone]
  );
  const screens = screensFromBody(body.permissions);
  if (role === 'staff' && screens) await saveScreens(userId, screens);
  await logActivity({
    userId: auth.member.id,
    action: promoted ? 'promote' : 'invite',
    entityType: 'staff',
    entityId: userId,
    details: { label: fullName, changes: { role } },
    ip: clientIp(request),
  });

  return NextResponse.json({
    message: promoted
      ? `${fullName} already had a customer account and can now sign in to the admin as ${role}.`
      : `${fullName} can now sign in at /admin/login with ${email}.`,
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireScreen(request, 'staff');
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const userId = clean(body.userId, 40);
  const role = clean(body.role, 10);
  const fullName = clean(body.fullName);
  const phone = clean(body.phone, 30);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!userId) return NextResponse.json({ error: 'Missing team member.' }, { status: 400 });
  if (role && !ROLES.has(role)) return NextResponse.json({ error: 'Choose Admin or Staff.' }, { status: 400 });
  if (userId === auth.member.id && role && role !== 'admin') {
    return NextResponse.json({ error: 'You cannot remove your own admin access.' }, { status: 403 });
  }
  if (password && password.length < 8) {
    return NextResponse.json({ error: 'New password must be at least 8 characters.' }, { status: 400 });
  }

  const target = await query<{ role: string }>(`SELECT role::text AS role FROM profiles WHERE id = $1`, [userId]);
  if (!target.rows[0] || !ROLES.has(target.rows[0].role)) {
    return NextResponse.json({ error: 'That person is not on the team.' }, { status: 404 });
  }

  await query(
    `UPDATE profiles
        SET role = COALESCE(NULLIF($2, '')::user_role, role),
            full_name = COALESCE(NULLIF($3, ''), full_name),
            phone = CASE WHEN $5::boolean THEN NULLIF($4, '') ELSE phone END,
            updated_at = now()
      WHERE id = $1`,
    [userId, role, fullName, phone, typeof body.phone === 'string']
  );
  const screens = screensFromBody(body.permissions);
  const nextRole = role || target.rows[0].role;
  if (nextRole === 'staff' && screens) await saveScreens(userId, screens);
  if (password) {
    await query(`UPDATE users SET encrypted_password = $2, updated_at = now() WHERE id = $1`, [
      userId,
      bcrypt.hashSync(password, 10),
    ]);
  }
  await logActivity({
    userId: auth.member.id,
    action: 'update',
    entityType: 'staff',
    entityId: userId,
    details: { label: fullName || null, changes: { ...(role ? { role } : {}), ...(password ? { password: 'reset' } : {}) } },
    ip: clientIp(request),
  });

  return NextResponse.json({ message: password ? 'Saved. Their new password works from now.' : 'Saved.' });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireScreen(request, 'staff');
  if (auth.error) return auth.error;

  const userId = clean(request.nextUrl.searchParams.get('userId'), 40);
  if (!userId) return NextResponse.json({ error: 'Missing team member.' }, { status: 400 });
  if (userId === auth.member.id) {
    return NextResponse.json({ error: 'You cannot remove yourself.' }, { status: 403 });
  }

  const { rows } = await query<{ full_name: string | null }>(
    `UPDATE profiles SET role = 'customer', updated_at = now()
      WHERE id = $1 AND role IN ('admin', 'staff')
      RETURNING full_name`,
    [userId]
  );
  if (!rows[0]) return NextResponse.json({ error: 'That person is not on the team.' }, { status: 404 });

  await logActivity({
    userId: auth.member.id,
    action: 'remove',
    entityType: 'staff',
    entityId: userId,
    details: { label: rows[0].full_name },
    ip: clientIp(request),
  });
  return NextResponse.json({ message: 'Admin access removed. Their past sales stay on record.' });
}

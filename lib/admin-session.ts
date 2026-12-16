import { NextResponse } from 'next/server';
import { verifyToken } from '@/lib/db/jwt';
import { query } from '@/lib/db/pool';
import {
  ADMIN_SCREENS,
  STAFF_PERMISSIONS_KEY,
  canOpen,
  hasSavedScreens,
  parseStaffPermissions,
  permissionsFromProfile,
  type StaffPermissions,
} from '@/lib/admin-permissions';

export type TeamMember = {
  id: string;
  role: 'admin' | 'staff';
  name: string;
  email: string;
  screens: StaffPermissions;
};

function readToken(request: Request): string | null {
  const header = request.headers.get('authorization') || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim() || null;
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)sb-access-token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export async function getTeamMember(request: Request): Promise<TeamMember | null> {
  const token = readToken(request);
  if (!token) return null;
  const verified = await verifyToken(token);
  if (!verified?.sub || verified.type === 'recovery') return null;
  const { rows } = await query<{
    id: string;
    role: string;
    full_name: string | null;
    email: string | null;
    preferences: unknown;
  }>(
    `SELECT id, role::text AS role, full_name, email, preferences FROM profiles WHERE id = $1 LIMIT 1`,
    [verified.sub]
  );
  const row = rows[0];
  if (!row || (row.role !== 'admin' && row.role !== 'staff')) return null;

  let screens = permissionsFromProfile(row.preferences);
  if (row.role === 'staff' && !hasSavedScreens(row.preferences)) {
    const settings = await query<{ value: unknown }>(
      `SELECT value FROM site_settings WHERE key = $1 LIMIT 1`,
      [STAFF_PERMISSIONS_KEY]
    );
    if (settings.rows[0]?.value) screens = parseStaffPermissions(settings.rows[0].value);
  }

  return {
    id: row.id,
    role: row.role,
    name: row.full_name?.trim() || row.email || 'Staff',
    email: row.email || '',
    screens,
  };
}

export async function requireScreen(
  request: Request,
  screenKey: string
): Promise<{ member: TeamMember; error?: never } | { member?: never; error: NextResponse }> {
  const member = await getTeamMember(request);
  if (!member) {
    return { error: NextResponse.json({ error: 'Please sign in again.' }, { status: 401 }) };
  }
  const screen = ADMIN_SCREENS.find((s) => s.key === screenKey);
  const permissions = member.role === 'staff' ? member.screens : {};
  if (!canOpen(member.role, screen, permissions)) {
    return { error: NextResponse.json({ error: 'You do not have access to this screen.' }, { status: 403 }) };
  }
  return { member };
}

export async function logActivity(entry: {
  userId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
  ip?: string | null;
}) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  try {
    await query(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [
        entry.userId,
        entry.action,
        entry.entityType,
        entry.entityId && uuid.test(entry.entityId) ? entry.entityId : null,
        JSON.stringify(entry.details ?? {}),
        entry.ip ?? null,
      ]
    );
  } catch (err) {
    console.error('[activity] could not record', entry.action, entry.entityType, err);
  }
}

export function clientIp(request: Request): string | null {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    null
  );
}

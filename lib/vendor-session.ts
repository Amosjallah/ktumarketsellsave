import { NextResponse } from 'next/server';
import { verifyToken } from '@/lib/db/jwt';
import { query } from '@/lib/db/pool';

/**
 * Server-side helpers for the vendor area.
 *
 * A vendor signs in with the same JWT sessions as everyone else; the token's
 * `role` is 'vendor'. These helpers resolve the vendor record that belongs to
 * the signed-in user so every vendor route can scope its queries to that shop.
 */

export type VendorStatus = 'pending' | 'approved' | 'suspended' | 'rejected';

export interface VendorSession {
  userId: string;
  vendorId: string;
  shopName: string;
  slug: string;
  status: VendorStatus;
  email: string;
}

function readToken(request: Request): string | null {
  const header = request.headers.get('authorization') || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim() || null;
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)sb-access-token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export async function getVendor(request: Request): Promise<VendorSession | null> {
  return getVendorByToken(readToken(request));
}

/** Same as getVendor but for server components that already hold the token. */
export async function getVendorByToken(token: string | null | undefined): Promise<VendorSession | null> {
  if (!token) return null;

  const claims = await verifyToken(token);
  if (!claims?.sub || claims.type !== 'access') return null;

  const { rows } = await query<{
    id: string;
    user_id: string;
    shop_name: string;
    slug: string;
    status: VendorStatus;
    email: string | null;
  }>(
    `SELECT id, user_id, shop_name, slug, status::text AS status, email
       FROM vendors WHERE user_id = $1 LIMIT 1`,
    [claims.sub]
  );
  const row = rows[0];
  if (!row) return null;

  return {
    userId: row.user_id,
    vendorId: row.id,
    shopName: row.shop_name,
    slug: row.slug,
    status: row.status,
    email: row.email || claims.email || '',
  };
}

export async function requireVendor(
  request: Request,
  options: { approvedOnly?: boolean } = {}
): Promise<{ vendor: VendorSession; error?: never } | { vendor?: never; error: NextResponse }> {
  const vendor = await getVendor(request);
  if (!vendor) {
    return { error: NextResponse.json({ error: 'Please sign in as a vendor.' }, { status: 401 }) };
  }
  if (options.approvedOnly && vendor.status !== 'approved') {
    return {
      error: NextResponse.json(
        { error: 'Your shop is not approved yet.', status: vendor.status },
        { status: 403 }
      ),
    };
  }
  return { vendor };
}

/** URL-safe slug for a shop name; uniqueness is handled by the caller. */
export function slugifyShop(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return base || 'shop';
}

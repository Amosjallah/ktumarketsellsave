import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';

/**
 * Server-side helpers for the vendor area.
 *
 * A vendor signs in with Supabase Auth (`role = 'vendor'` in profiles) and has
 * a row in `public.vendors`. These helpers verify the Supabase access token and
 * resolve the vendor record that belongs to the signed-in user.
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

  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;

  const { data: row, error: vendorError } = await supabaseAdmin
    .from('vendors')
    .select('id, user_id, shop_name, slug, status, email')
    .eq('user_id', user.id)
    .maybeSingle();

  if (vendorError || !row) return null;

  return {
    userId: row.user_id,
    vendorId: row.id,
    shopName: row.shop_name,
    slug: row.slug,
    status: row.status as VendorStatus,
    email: row.email || user.email || '',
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
        { error: 'Your shop is currently suspended or not approved.', status: vendor.status },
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

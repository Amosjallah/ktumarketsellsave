import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const { rows } = await query(
    `SELECT id, shop_name, slug, description, logo_url, banner_url, phone, email, faculty,
            status::text AS status, rejection_reason, created_at
       FROM vendors WHERE id = $1`,
    [auth.vendor.vendorId]
  );
  return NextResponse.json({ vendor: rows[0] ?? null });
}

export async function PATCH(request: NextRequest) {
  // A pending vendor may still edit their own shop details.
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const sets: string[] = [];
  const values: any[] = [];
  const add = (v: any) => {
    values.push(v);
    return `$${values.length}`;
  };

  if (typeof body.shop_name === 'string' && body.shop_name.trim()) sets.push(`shop_name = ${add(body.shop_name.trim())}`);
  if (typeof body.description === 'string') sets.push(`description = ${add(body.description.trim() || null)}`);
  if (typeof body.phone === 'string') sets.push(`phone = ${add(body.phone.trim() || null)}`);
  if (typeof body.faculty === 'string') sets.push(`faculty = ${add(body.faculty.trim() || null)}`);
  if (typeof body.logo_url === 'string') sets.push(`logo_url = ${add(body.logo_url.trim() || null)}`);
  if (typeof body.banner_url === 'string') sets.push(`banner_url = ${add(body.banner_url.trim() || null)}`);

  if (!sets.length) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });

  values.push(auth.vendor.vendorId);
  await query(`UPDATE vendors SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length}`, values);
  return NextResponse.json({ ok: true });
}

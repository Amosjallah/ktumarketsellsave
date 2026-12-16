import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Confirm a product belongs to the caller's shop; returns null when it does not. */
async function ownedProduct(productId: string, vendorId: string) {
  const { rows } = await query<{ id: string }>(
    'SELECT id FROM products WHERE id = $1 AND vendor_id = $2',
    [productId, vendorId]
  );
  return rows[0]?.id ?? null;
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireVendor(request, { approvedOnly: true });
  if (auth.error) return auth.error;
  const { id } = await params;

  if (!(await ownedProduct(id, auth.vendor.vendorId))) {
    return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
  }

  const body = await request.json().catch(() => ({}));
  const sets: string[] = [];
  const values: any[] = [];
  const add = (v: any) => {
    values.push(v);
    return `$${values.length}`;
  };

  if (typeof body.name === 'string' && body.name.trim()) sets.push(`name = ${add(body.name.trim())}`);
  if (typeof body.description === 'string') sets.push(`description = ${add(body.description.trim() || null)}`);
  if (body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 0) return NextResponse.json({ error: 'Enter a valid price.' }, { status: 400 });
    sets.push(`price = ${add(price)}`);
  }
  if (body.compare_at_price !== undefined) {
    const compareAt = body.compare_at_price === '' || body.compare_at_price == null ? null : Number(body.compare_at_price);
    if (compareAt != null && (!Number.isFinite(compareAt) || compareAt < 0)) {
      return NextResponse.json({ error: 'Enter a valid compare-at price.' }, { status: 400 });
    }
    sets.push(`compare_at_price = ${add(compareAt)}`);
  }
  if (body.quantity !== undefined) {
    sets.push(`quantity = ${add(Math.max(0, Math.floor(Number(body.quantity) || 0)))}`);
  }
  if (body.category_id !== undefined) {
    sets.push(`category_id = ${add(body.category_id || null)}`);
  }
  if (body.status !== undefined) {
    if (!['active', 'draft', 'archived'].includes(body.status)) {
      return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
    }
    sets.push(`status = ${add(body.status)}::product_status`);
  }

  if (!sets.length) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });

  values.push(id);
  await query(`UPDATE products SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length}`, values);

  // Replace the single image when one is supplied.
  if (typeof body.image_url === 'string') {
    const imageUrl = body.image_url.trim();
    await query('DELETE FROM product_images WHERE product_id = $1', [id]);
    if (imageUrl) {
      await query(
        'INSERT INTO product_images (product_id, url, position) VALUES ($1, $2, 0)',
        [id, imageUrl]
      );
    }
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireVendor(request, { approvedOnly: true });
  if (auth.error) return auth.error;
  const { id } = await params;

  if (!(await ownedProduct(id, auth.vendor.vendorId))) {
    return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
  }

  // Archive rather than delete so past order lines keep their product reference.
  await query(`UPDATE products SET status = 'archived'::product_status, updated_at = now() WHERE id = $1`, [id]);
  return NextResponse.json({ ok: true });
}

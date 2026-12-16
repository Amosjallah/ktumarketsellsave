import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Build a URL-safe, unique product slug for a vendor. */
function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'product'
  );
}

export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const { rows } = await query(
    `SELECT p.id, p.name, p.slug, p.price::float AS price,
            p.compare_at_price::float AS compare_at_price,
            p.quantity, p.status::text AS status, p.featured, p.category_id,
            c.name AS category_name,
            (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY position LIMIT 1) AS image_url,
            p.created_at
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.vendor_id = $1
      ORDER BY p.created_at DESC`,
    [auth.vendor.vendorId]
  );
  return NextResponse.json({ products: rows });
}

export async function POST(request: NextRequest) {
  const auth = await requireVendor(request, { approvedOnly: true });
  if (auth.error) return auth.error;
  const { vendorId } = auth.vendor;

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const price = Number(body.price);
  const compareAt = body.compare_at_price === '' || body.compare_at_price == null ? null : Number(body.compare_at_price);
  const quantity = Number.isFinite(Number(body.quantity)) ? Math.max(0, Math.floor(Number(body.quantity))) : 0;
  const categoryId = typeof body.category_id === 'string' && body.category_id ? body.category_id : null;
  const imageUrl = typeof body.image_url === 'string' ? body.image_url.trim() : '';
  const status = body.status === 'draft' ? 'draft' : 'active';

  if (!name) return NextResponse.json({ error: 'Enter a product name.' }, { status: 400 });
  if (!Number.isFinite(price) || price < 0) {
    return NextResponse.json({ error: 'Enter a valid price.' }, { status: 400 });
  }
  if (compareAt != null && (!Number.isFinite(compareAt) || compareAt < 0)) {
    return NextResponse.json({ error: 'Enter a valid compare-at price.' }, { status: 400 });
  }

  const base = slugify(name);
  let slug = base;
  for (let i = 0; i < 20; i++) {
    const clash = await query('SELECT 1 FROM products WHERE slug = $1', [slug]);
    if (!clash.rows.length) break;
    slug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
  }

  const { rows } = await query<{ id: string }>(
    `INSERT INTO products (name, slug, description, price, compare_at_price, quantity, category_id, vendor_id, status, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::product_status, '{"source":"vendor"}'::jsonb)
     RETURNING id`,
    [name, slug, description || null, price, compareAt, quantity, categoryId, vendorId, status]
  );
  const productId = rows[0].id;

  if (imageUrl) {
    await query(
      `INSERT INTO product_images (product_id, url, alt_text, position) VALUES ($1, $2, $3, 0)`,
      [productId, imageUrl, name]
    );
  }

  return NextResponse.json({ id: productId, slug }, { status: 201 });
}

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'category'
  );
}

/** GET /api/vendor/categories — marketplace categories with this seller's product counts. */
export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const [{ data: categories, error }, { data: products }] = await Promise.all([
    supabaseAdmin
      .from('categories')
      .select('id, name, slug, description, image_url, status, position')
      .order('position', { ascending: true }),
    supabaseAdmin
      .from('products')
      .select('category_id')
      .eq('vendor_id', auth.vendor.vendorId)
      .neq('status', 'archived'),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const counts: Record<string, number> = {};
  for (const p of products || []) {
    if (p.category_id) counts[p.category_id] = (counts[p.category_id] || 0) + 1;
  }

  const rows = (categories || []).map((c: any) => ({
    ...c,
    vendor_product_count: counts[c.id] || 0,
  }));

  return NextResponse.json({ categories: rows });
}

/** POST /api/vendor/categories — allow approved sellers to add a category when needed. */
export async function POST(request: NextRequest) {
  const auth = await requireVendor(request, { approvedOnly: true });
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() || null : null;

  if (!name) {
    return NextResponse.json({ error: 'Category name is required.' }, { status: 400 });
  }

  const base = slugify(name);
  let slug = base;
  for (let i = 0; i < 15; i++) {
    const { data: clash } = await supabaseAdmin.from('categories').select('id').eq('slug', slug).maybeSingle();
    if (!clash) break;
    slug = `${base}-${Math.random().toString(36).slice(2, 5)}`;
  }

  const { data, error } = await supabaseAdmin
    .from('categories')
    .insert({ name, slug, description, status: 'active' })
    .select('id, name, slug')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: error?.message || 'Could not create category.' }, { status: 400 });
  }

  return NextResponse.json({ category: data }, { status: 201 });
}

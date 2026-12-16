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
      .slice(0, 60) || 'product'
  );
}

export async function GET(request: NextRequest) {
  const auth = await requireVendor(request);
  if (auth.error) return auth.error;

  const { data, error } = await supabaseAdmin
    .from('products')
    .select(`
      id, name, slug, description, price, compare_at_price, quantity, status, featured, category_id, created_at,
      categories ( name ),
      product_images ( url, position )
    `)
    .eq('vendor_id', auth.vendor.vendorId)
    .neq('status', 'archived')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const products = (data || []).map((p: any) => {
    const imgs = Array.isArray(p.product_images)
      ? [...p.product_images].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      : [];
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      description: p.description || '',
      price: Number(p.price),
      compare_at_price: p.compare_at_price != null ? Number(p.compare_at_price) : null,
      quantity: Number(p.quantity ?? 0),
      status: p.status,
      featured: Boolean(p.featured),
      category_id: p.category_id,
      category_name: p.categories?.name ?? null,
      image_url: imgs[0]?.url ?? null,
      created_at: p.created_at,
    };
  });

  return NextResponse.json({ products });
}

export async function POST(request: NextRequest) {
  const auth = await requireVendor(request, { approvedOnly: true });
  if (auth.error) return auth.error;
  const { vendorId, shopName } = auth.vendor;

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const price = Number(body.price);
  const compareAt =
    body.compare_at_price === '' || body.compare_at_price == null ? null : Number(body.compare_at_price);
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
    const { data: clash } = await supabaseAdmin
      .from('products')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (!clash) break;
    slug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
  }

  const { data: inserted, error: insertError } = await supabaseAdmin
    .from('products')
    .insert({
      name,
      slug,
      description: description || null,
      short_description: description ? description.slice(0, 140) : `${name} by ${shopName}`,
      price,
      compare_at_price: compareAt,
      quantity,
      category_id: categoryId,
      vendor_id: vendorId,
      vendor: shopName,
      status,
      metadata: { source: 'vendor' },
    })
    .select('id')
    .single();

  if (insertError || !inserted) {
    return NextResponse.json({ error: insertError?.message || 'Could not create product.' }, { status: 400 });
  }

  if (imageUrl) {
    await supabaseAdmin.from('product_images').insert({
      product_id: inserted.id,
      url: imageUrl,
      alt_text: name,
      position: 0,
    });
  }

  return NextResponse.json({ id: inserted.id, slug }, { status: 201 });
}

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireVendor } from '@/lib/vendor-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function ownedProduct(productId: string, vendorId: string) {
  const { data } = await supabaseAdmin
    .from('products')
    .select('id')
    .eq('id', productId)
    .eq('vendor_id', vendorId)
    .maybeSingle();
  return data?.id ?? null;
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireVendor(request, { approvedOnly: true });
  if (auth.error) return auth.error;
  const { id } = await params;

  if (!(await ownedProduct(id, auth.vendor.vendorId))) {
    return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
  }

  const body = await request.json().catch(() => ({}));
  const updates: Record<string, any> = { updated_at: new Date().toISOString() };
  let hasField = false;

  if (typeof body.name === 'string' && body.name.trim()) {
    updates.name = body.name.trim();
    hasField = true;
  }
  if (typeof body.description === 'string') {
    updates.description = body.description.trim() || null;
    hasField = true;
  }
  if (body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 0) {
      return NextResponse.json({ error: 'Enter a valid price.' }, { status: 400 });
    }
    updates.price = price;
    hasField = true;
  }
  if (body.compare_at_price !== undefined) {
    const compareAt =
      body.compare_at_price === '' || body.compare_at_price == null ? null : Number(body.compare_at_price);
    if (compareAt != null && (!Number.isFinite(compareAt) || compareAt < 0)) {
      return NextResponse.json({ error: 'Enter a valid compare-at price.' }, { status: 400 });
    }
    updates.compare_at_price = compareAt;
    hasField = true;
  }
  if (body.quantity !== undefined) {
    updates.quantity = Math.max(0, Math.floor(Number(body.quantity) || 0));
    hasField = true;
  }
  if (body.category_id !== undefined) {
    updates.category_id = body.category_id || null;
    hasField = true;
  }
  if (body.status !== undefined) {
    if (!['active', 'draft', 'archived'].includes(body.status)) {
      return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
    }
    updates.status = body.status;
    hasField = true;
  }

  if (!hasField && typeof body.image_url !== 'string') {
    return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  }

  if (hasField) {
    const { error } = await supabaseAdmin.from('products').update(updates).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (typeof body.image_url === 'string') {
    const imageUrl = body.image_url.trim();
    await supabaseAdmin.from('product_images').delete().eq('product_id', id);
    if (imageUrl) {
      await supabaseAdmin.from('product_images').insert({
        product_id: id,
        url: imageUrl,
        alt_text: updates.name || 'Product image',
        position: 0,
      });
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

  const { error } = await supabaseAdmin
    .from('products')
    .update({ status: 'archived', updated_at: new Date().toISOString() })
    .eq('id', id);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

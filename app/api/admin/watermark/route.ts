import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { clientIp, logActivity, requireScreen } from '@/lib/admin-session';
import { parseWatermarkSettings, usesLogo } from '@/lib/watermark/settings';
import { loadLogo, readWatermarkSettings, saveWatermarkSettings } from '@/lib/watermark/store';

export const dynamic = 'force-dynamic';

const SAMPLE_LIMIT = 8;

export async function GET(request: NextRequest) {
  const auth = await requireScreen(request, 'watermark');
  if (auth.error) return auth.error;

  try {
    const [settings, samples] = await Promise.all([
      readWatermarkSettings(),
      query<{ url: string }>(
        `SELECT url FROM (
           SELECT url, max(created_at) AS latest FROM product_images
           WHERE url ~* '^(/api/storage/(products|blog|media|reviews)|/products)/[^?]+\\.(jpe?g|png|webp|avif)(\\?.*)?$'
           GROUP BY url
         ) t ORDER BY latest DESC NULLS LAST LIMIT $1`,
        [SAMPLE_LIMIT]
      ),
    ]);
    return NextResponse.json({ settings, samples: samples.rows.map((r) => r.url) });
  } catch (err) {
    console.error('[watermark] load settings failed', err);
    return NextResponse.json({ error: 'Could not load watermark settings.' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireScreen(request, 'watermark');
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body.settings !== 'object') {
    return NextResponse.json({ error: 'Send the watermark settings to save.' }, { status: 400 });
  }
  const settings = parseWatermarkSettings(body.settings);

  if (settings.enabled && usesLogo(settings) && !(await loadLogo(settings.logoUrl))) {
    return NextResponse.json({ error: 'The logo file could not be found. Upload the logo again.' }, { status: 400 });
  }
  if (settings.enabled && settings.mode !== 'logo' && !settings.text) {
    return NextResponse.json({ error: 'Type the watermark text, or switch to logo only.' }, { status: 400 });
  }
  if (settings.enabled && settings.buckets.length === 0 && !settings.includeCatalog) {
    return NextResponse.json({ error: 'Pick at least one kind of image to watermark.' }, { status: 400 });
  }

  try {
    await saveWatermarkSettings(settings);
  } catch (err) {
    console.error('[watermark] save failed', err);
    return NextResponse.json({ error: 'Could not save watermark settings.' }, { status: 500 });
  }

  await logActivity({
    userId: auth.member.id,
    action: 'update',
    entityType: 'site_settings',
    details: { label: 'Image watermark', enabled: settings.enabled, mode: settings.mode, position: settings.position },
    ip: clientIp(request),
  });

  return NextResponse.json({
    settings,
    message: settings.enabled
      ? 'Watermark saved. Product photos now show it across the website.'
      : 'Saved. The watermark is off, so product photos show without it.',
  });
}

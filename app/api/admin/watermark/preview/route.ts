import { NextRequest, NextResponse } from 'next/server';
import { requireScreen } from '@/lib/admin-session';
import { applyWatermark, isWatermarkableExt, WATERMARKABLE_FORMATS } from '@/lib/watermark/render';
import { parseWatermarkSettings } from '@/lib/watermark/settings';
import { buildActiveWatermark, loadImageBytes } from '@/lib/watermark/store';

export const dynamic = 'force-dynamic';

const SAMPLE_PATH = /^\/(?:api\/storage\/(?:products|blog|media|reviews)|products)\//;

/** Renders a product photo with draft (unsaved) watermark settings. */
export async function POST(request: NextRequest) {
  const auth = await requireScreen(request, 'watermark');
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const sample = typeof body?.sample === 'string' ? body.sample.split('?')[0] : '';
  const ext = sample.split('.').pop()?.toLowerCase() || '';
  if (!SAMPLE_PATH.test(sample) || !isWatermarkableExt(ext)) {
    return NextResponse.json({ error: 'Pick a product photo to preview.' }, { status: 400 });
  }

  const settings = { ...parseWatermarkSettings(body?.settings), enabled: true, minImageWidth: 0 };
  try {
    const { logo } = await buildActiveWatermark(settings);
    const original = await loadImageBytes(sample);
    if (!original) return NextResponse.json({ error: 'That product photo could not be opened.' }, { status: 404 });
    const output = (await applyWatermark(original, ext, settings, logo)) ?? original;
    return new NextResponse(new Uint8Array(output), {
      headers: { 'Content-Type': WATERMARKABLE_FORMATS[ext], 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    console.error('[watermark] preview failed', sample, err);
    return NextResponse.json({ error: 'Could not draw the preview for this photo.' }, { status: 500 });
  }
}

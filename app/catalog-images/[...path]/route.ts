import { NextRequest } from 'next/server';
import path from 'path';
import { serveLocalFile } from '@/lib/watermark/serve';
import { getActiveWatermark } from '@/lib/watermark/store';

export const dynamic = 'force-dynamic';

/** Built-in catalogue photos in public/products, reached via the /products/* rewrite in next.config.ts. */
const CATALOG_ROOT = path.join(process.cwd(), 'public', 'products');

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const parts = (await params).path || [];
  const { settings } = await getActiveWatermark();
  return serveLocalFile(request, CATALOG_ROOT, parts, { watermark: settings.includeCatalog });
}

import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db/pool';
import { verifyStorageUploadToken } from '@/lib/db/jwt';
import { watermarkStoredImage } from '@/lib/watermark/serve';
import { prepareUploadForStorage } from '@/lib/video-compress';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const ALLOWED_BUCKETS = new Set(['products', 'avatars', 'blog', 'media', 'reviews']);
const PATH_RE = /^[a-zA-Z0-9._\/-]+$/;

/**
 * Public file serving from the storage_objects table.
 * GET /api/storage/<bucket>/<path...>
 */
export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ bucket: string; path: string[] }> }
) {
    const { bucket, path } = await params;
    const objectPath = (path || []).join('/');

    if (!bucket || !objectPath) {
        return new NextResponse('Not found', { status: 404 });
    }

    try {
        const res = await pool.query(
            'SELECT content_type, data FROM public.storage_objects WHERE bucket = $1 AND path = $2',
            [bucket, objectPath]
        );
        if (!res.rows.length) {
            return new NextResponse('Not found', { status: 404 });
        }
        const row = res.rows[0];
        const body: Buffer = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
        const watermarked = await watermarkStoredImage(_request, bucket, objectPath, body);
        if (watermarked) return watermarked;
        const contentType = row.content_type || 'application/octet-stream';
        const range = _request.headers.get('range');
        const headers: Record<string, string> = {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Accept-Ranges': 'bytes',
        };

        if (range) {
            const match = range.match(/bytes=(\d*)-(\d*)/);
            if (match) {
                const start = match[1] ? parseInt(match[1], 10) : 0;
                const end = match[2] ? parseInt(match[2], 10) : body.length - 1;
                if (start <= end && start < body.length) {
                    const sliceEnd = Math.min(end, body.length - 1);
                    headers['Content-Range'] = `bytes ${start}-${sliceEnd}/${body.length}`;
                    headers['Content-Length'] = String(sliceEnd - start + 1);
                    return new NextResponse(new Uint8Array(body.subarray(start, sliceEnd + 1)), {
                        status: 206,
                        headers,
                    });
                }
            }
        }

        headers['Content-Length'] = String(body.length);
        return new NextResponse(new Uint8Array(body), { status: 200, headers });
    } catch (err) {
        console.error('[storage/serve] error:', err);
        return new NextResponse('Storage error', { status: 500 });
    }
}

/**
 * Signed PUT from the admin media uploader.
 * PUT /api/storage/<bucket>/<path...>?token=<storage-upload JWT>
 */
export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ bucket: string; path: string[] }> }
) {
    const { bucket, path } = await params;
    const objectPath = (path || []).join('/');
    const token = request.nextUrl.searchParams.get('token') || '';
    const claims = token ? await verifyStorageUploadToken(token) : null;

    if (!claims || claims.bucket !== bucket || claims.path !== objectPath) {
        return NextResponse.json({ error: { message: 'Invalid or expired upload token' } }, { status: 401 });
    }
    if (!ALLOWED_BUCKETS.has(bucket) || !PATH_RE.test(objectPath) || objectPath.includes('..')) {
        return NextResponse.json({ error: { message: 'Invalid file path' } }, { status: 400 });
    }

    const uploaded = Buffer.from(await request.arrayBuffer());
    if (!uploaded.length) {
        return NextResponse.json({ error: { message: 'Missing file' } }, { status: 400 });
    }
    if (uploaded.length > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: { message: 'File too large (max 50 MB)' } }, { status: 413 });
    }
    // A cut-off upload must be refused, not saved as a video that stops early.
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > 0 && uploaded.length < declared) {
        return NextResponse.json(
            { error: { message: 'The upload was cut off before it finished. Please try again.' } },
            { status: 400 }
        );
    }

    const uploadedType = request.headers.get('content-type') || 'application/octet-stream';
    // Videos are shrunk to a phone-friendly MP4 first; everything else is stored as it came.
    const { buffer, contentType } = await prepareUploadForStorage(objectPath, uploadedType, uploaded);

    try {
        await pool.query(
            `INSERT INTO public.storage_objects (bucket, path, content_type, size, data)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (bucket, path)
             DO UPDATE SET content_type = EXCLUDED.content_type, size = EXCLUDED.size, data = EXCLUDED.data`,
            [bucket, objectPath, contentType, buffer.length, buffer]
        );
        return NextResponse.json({ data: { path: objectPath }, error: null });
    } catch (err) {
        console.error('[storage/put] error:', err);
        return NextResponse.json({ error: { message: 'Upload failed' } }, { status: 500 });
    }
}

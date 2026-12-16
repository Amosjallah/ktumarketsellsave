import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';

/** Per-IP throttle for unauthenticated write endpoints. Returns a 429 response when exceeded, otherwise null. */
export function enforceIpLimit(req: Request, bucket: string, maxRequests: number, windowSeconds: number): NextResponse | null {
    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
    const r = checkRateLimit(`public:${bucket}:${ip}`, { maxRequests, windowSeconds });
    if (r.success) return null;
    return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: { 'Retry-After': String(r.resetIn) } });
}

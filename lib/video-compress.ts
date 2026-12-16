import 'server-only';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Shrinks an uploaded product video to a phone-friendly MP4 before it is stored.
 *
 * Product videos are uploaded straight from a phone camera: 1080p or 4K at 60
 * frames a second, 5 to 10 MB for ten seconds. Shoppers watch them in a card or
 * a product gallery on a phone, so we store H.264 at 540 px on the short side,
 * 30 frames a second at most. That is usually five to twenty times smaller.
 *
 * Nothing here may ever fail an upload. If FFmpeg is missing, too slow, or the
 * result is not clearly smaller, the caller stores the file it was given.
 */

const VIDEO_EXT_RE = /\.(mp4|mov|m4v|webm|avi|mpe?g)$/i;

/** Clips smaller than this are already light enough to leave alone. */
const MIN_BYTES_WORTH_COMPRESSING = 700 * 1024;
/** The result must be at least this much smaller, or we keep the original. */
const KEEP_IF_UNDER_RATIO = 0.85;
/** A stuck or very slow encode must not hold the upload request open for long. */
const ENCODE_TIMEOUT_MS = 90_000;
const PROBE_TIMEOUT_MS = 10_000;

const SIZE_FILTER = "scale='if(lt(iw,ih),min(540,iw),-2)':'if(lt(iw,ih),-2,min(540,ih))'";
const FPS_FILTER = "fps=fps='min(30,source_fps)'";

/** iPhone and newer Android cameras record HDR by default; these are its two transfer curves. */
const HDR_TRANSFERS = new Set(['smpte2084', 'arib-std-b67']);

export function isVideoUpload(path: string, contentType: string): boolean {
    return contentType.toLowerCase().startsWith('video/') || VIDEO_EXT_RE.test(path);
}

function run(command: string, args: string[], timeoutMs: number): Promise<{ code: number | null; stdout: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'] });
        let stdout = '';
        const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
        child.stdout.on('data', (chunk: Buffer) => {
            if (stdout.length < 4096) stdout += chunk.toString();
        });
        child.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({ code, stdout });
        });
    });
}

/** Without tone mapping, HDR footage comes out grey and washed on normal screens. */
function videoFilter(colorTransfer: string): string {
    if (!HDR_TRANSFERS.has(colorTransfer)) {
        return `${SIZE_FILTER},${FPS_FILTER}`;
    }
    return [
        SIZE_FILTER,
        `zscale=tin=${colorTransfer}:min=bt2020nc:pin=bt2020:t=linear:npl=100`,
        'format=gbrpf32le',
        'zscale=p=bt709',
        'tonemap=tonemap=hable:desat=0',
        'zscale=t=bt709:m=bt709:r=tv',
        'format=yuv420p',
        FPS_FILTER,
    ].join(',');
}

async function compress(input: Buffer): Promise<Buffer | null> {
    const dir = await mkdtemp(join(tmpdir(), 'hb-video-'));
    const source = join(dir, 'source');
    const output = join(dir, 'output.mp4');
    try {
        await writeFile(source, input);

        const probe = await run(
            'ffprobe',
            ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=color_transfer', '-of', 'csv=p=0', source],
            PROBE_TIMEOUT_MS
        );
        if (probe.code !== 0) return null;
        const colorTransfer = probe.stdout.trim().split(/\s+/)[0] || '';

        const encode = await run(
            'ffmpeg',
            [
                '-v', 'error', '-y',
                '-i', source,
                '-map', '0:v:0', '-map', '0:a:0?',
                '-vf', videoFilter(colorTransfer),
                '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28',
                '-profile:v', 'high', '-pix_fmt', 'yuv420p',
                '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
                '-c:a', 'aac', '-b:a', '64k', '-ac', '1',
                '-movflags', '+faststart',
                // The server runs several shops; two threads keeps an encode from starving them.
                '-threads', '2',
                '-f', 'mp4', output,
            ],
            ENCODE_TIMEOUT_MS
        );
        if (encode.code !== 0) return null;

        const result = await readFile(output);
        if (!result.length || result.length > input.length * KEEP_IF_UNDER_RATIO) return null;
        return result;
    } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}

// One encode at a time: a product form can send ten videos in a row.
let queue: Promise<unknown> = Promise.resolve();
let warnedMissing = false;

/**
 * Returns a smaller MP4, or null when the caller should store the original.
 * Never throws.
 */
export function compressVideoForWeb(input: Buffer): Promise<Buffer | null> {
    if (input.length < MIN_BYTES_WORTH_COMPRESSING) return Promise.resolve(null);

    const job = queue.then(() => compress(input)).catch((err: NodeJS.ErrnoException) => {
        if (err?.code === 'ENOENT') {
            if (!warnedMissing) {
                warnedMissing = true;
                console.warn('[video-compress] ffmpeg is not installed; videos are stored as uploaded');
            }
        } else {
            console.error('[video-compress] failed, storing the original:', err?.message || err);
        }
        return null;
    });
    // Keep only the ordering, not the finished video, in memory.
    queue = job.then(() => undefined);
    return job;
}

/** What to store for an upload: the compressed MP4 for a video when it is smaller, else the upload as it came. */
export async function prepareUploadForStorage(
    path: string,
    contentType: string,
    buffer: Buffer
): Promise<{ buffer: Buffer; contentType: string }> {
    if (!isVideoUpload(path, contentType)) return { buffer, contentType };
    const smaller = await compressVideoForWeb(buffer);
    return smaller ? { buffer: smaller, contentType: 'video/mp4' } : { buffer, contentType };
}

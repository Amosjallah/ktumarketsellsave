'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { WatermarkSettings } from '@/lib/watermark/settings';

const DEBOUNCE_MS = 350;

type Props = {
  settings: WatermarkSettings;
  samples: string[];
};

export default function WatermarkPreview({ settings, samples }: Props) {
  const [sample, setSample] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Photos whose file is missing are dropped from the picker instead of showing a broken thumbnail.
  const [broken, setBroken] = useState<string[]>([]);
  const usable = useMemo(() => samples.filter((url) => !broken.includes(url)), [samples, broken]);

  useEffect(() => {
    if (usable.length === 0) return;
    if (!sample || broken.includes(sample)) setSample(usable[0]);
  }, [sample, usable, broken]);

  const urlRef = useRef<string | null>(null);
  useEffect(() => {
    if (urlRef.current && urlRef.current !== previewUrl) URL.revokeObjectURL(urlRef.current);
    urlRef.current = previewUrl;
  }, [previewUrl]);
  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  useEffect(() => {
    if (!sample) return;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/admin/watermark/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ settings, sample }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json?.error || 'Could not draw the preview.');
        }
        setPreviewUrl(URL.createObjectURL(await res.blob()));
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Could not draw the preview.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [settings, sample]);

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4 lg:sticky lg:top-6">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-gray-900">Preview</h2>
        {loading && <span className="text-xs text-gray-500">Updating…</span>}
      </div>

      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-gray-100">
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewUrl} alt="Product photo with the watermark" className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-gray-500">
            {samples.length === 0 ? 'Add a product photo to see a preview.' : 'Drawing preview…'}
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}

      {usable.length > 1 && (
        <div>
          <p className="mb-2 text-xs font-medium text-gray-500">Try another product photo</p>
          <div className="grid grid-cols-4 gap-2">
            {usable.map((url) => (
              <button
                key={url}
                type="button"
                onClick={() => setSample(url)}
                aria-label="Preview this photo"
                aria-pressed={url === sample}
                className={`aspect-square overflow-hidden rounded-lg border-2 bg-gray-50 ${url === sample ? 'border-slate-700' : 'border-transparent hover:border-gray-300'}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt=""
                  className="h-full w-full object-cover"
                  loading="lazy"
                  onError={() => setBroken((prev) => (prev.includes(url) ? prev : [...prev, url]))}
                />
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="text-xs text-gray-500">
        Your original photos are never changed. The watermark is added when a photo is shown, so you can change or
        remove it at any time.
      </p>
    </section>
  );
}

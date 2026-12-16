'use client';

import { useEffect, useRef, useState } from 'react';
import { adminFetch } from '@/lib/admin-fetch';
import { supabase } from '@/lib/supabase';
import WatermarkPreview from '@/components/admin/WatermarkPreview';
import {
  DEFAULT_WATERMARK_SETTINGS,
  WATERMARK_LIMITS,
  type WatermarkBucket,
  type WatermarkMode,
  type WatermarkPosition,
  type WatermarkSettings,
} from '@/lib/watermark/settings';

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const LOGO_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

const MODES: { value: WatermarkMode; label: string; icon: string }[] = [
  { value: 'logo', label: 'Logo', icon: 'ri-image-line' },
  { value: 'text', label: 'Text', icon: 'ri-text' },
  { value: 'logo_text', label: 'Logo + text', icon: 'ri-layout-top-2-line' },
];

const GRID: WatermarkPosition[] = [
  'top-left', 'top-center', 'top-right',
  'center-left', 'center', 'center-right',
  'bottom-left', 'bottom-center', 'bottom-right',
];

const BUCKETS: { value: WatermarkBucket; label: string }[] = [
  { value: 'products', label: 'Product photos you upload' },
  { value: 'reviews', label: 'Customer review photos' },
  { value: 'blog', label: 'Blog images' },
  { value: 'media', label: 'Other media uploads' },
];

function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="flex justify-between text-sm font-medium text-gray-700">
        {props.label}
        <span className="tabular-nums text-gray-500">{props.display}</span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="mt-2 w-full accent-slate-700"
      />
    </label>
  );
}

export default function WatermarkPage() {
  const [settings, setSettings] = useState<WatermarkSettings | null>(null);
  const [saved, setSaved] = useState<WatermarkSettings | null>(null);
  const [samples, setSamples] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    adminFetch<{ settings: WatermarkSettings; samples: string[] }>('/api/admin/watermark')
      .then((data) => {
        setSettings(data.settings);
        setSaved(data.settings);
        setSamples(data.samples);
      })
      .catch((err) => setNotice({ kind: 'error', text: err.message }));
  }, []);

  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);
  const update = (patch: Partial<WatermarkSettings>) => setSettings((s) => (s ? { ...s, ...patch } : s));

  async function save() {
    if (!settings) return;
    setSaving(true);
    setNotice(null);
    try {
      const data = await adminFetch<{ settings: WatermarkSettings; message: string }>('/api/admin/watermark', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });
      setSettings(data.settings);
      setSaved(data.settings);
      setNotice({ kind: 'ok', text: data.message });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save.' });
    } finally {
      setSaving(false);
    }
  }

  async function uploadLogo(file: File) {
    const ext = LOGO_TYPES[file.type];
    if (!ext) {
      setNotice({ kind: 'error', text: 'Use a PNG, JPG or WebP logo. A PNG with a see-through background looks best.' });
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setNotice({ kind: 'error', text: 'That logo is over 5 MB. Please use a smaller file.' });
      return;
    }
    setUploading(true);
    setNotice(null);
    try {
      const path = `watermark-logo-${Date.now()}.${ext}`;
      const result = await supabase.storage.from('media').upload(path, file, { contentType: file.type });
      if (result.error || !result.data?.path) throw new Error(result.error?.message || 'Logo upload failed.');
      update({ logoUrl: supabase.storage.from('media').getPublicUrl(result.data.path).data.publicUrl });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Logo upload failed.' });
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  if (!settings) {
    return (
      <div className="max-w-6xl space-y-4">
        <h1 className="text-3xl font-bold text-gray-900">Image watermark</h1>
        {notice ? <p className="text-sm text-red-700">{notice.text}</p> : <p className="py-12 text-center text-gray-500">Loading…</p>}
      </div>
    );
  }

  const showLogo = settings.mode !== 'text';
  const showText = settings.mode !== 'logo';
  const L = WATERMARK_LIMITS;

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Image watermark</h1>
          <p className="mt-1 text-gray-600">Put your logo or store name on product photos, so copied photos still point back to you.</p>
        </div>
        <button
          onClick={save}
          disabled={!dirty || saving}
          className="self-start rounded-lg bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {saving ? 'Saving…' : dirty ? 'Save watermark' : 'Saved'}
        </button>
      </div>

      {notice && (
        <div className={`rounded-lg border p-4 text-sm ${notice.kind === 'ok' ? 'border-green-100 bg-green-50 text-green-800' : 'border-red-100 bg-red-50 text-red-800'}`}>
          {notice.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <section className="flex items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5">
            <div>
              <p className="font-semibold text-gray-900">Show watermark on the website</p>
              <p className="text-sm text-gray-500">
                {settings.enabled ? 'On. Every matching photo gets the watermark automatically.' : 'Off. Photos show exactly as uploaded.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.enabled}
              aria-label="Show watermark on the website"
              onClick={() => update({ enabled: !settings.enabled })}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${settings.enabled ? 'bg-slate-700' : 'bg-gray-300'}`}
            >
              <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${settings.enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </button>
          </section>

          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5">
            <div>
              <p className="mb-2 text-sm font-medium text-gray-700">What to show</p>
              <div className="grid grid-cols-3 gap-2">
                {MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => update({ mode: m.value })}
                    aria-pressed={settings.mode === m.value}
                    className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium ${settings.mode === m.value ? 'border-slate-700 bg-slate-700 text-white' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}
                  >
                    <i className={m.icon} /> {m.label}
                  </button>
                ))}
              </div>
            </div>

            {showLogo && (
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-24 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-[repeating-conic-gradient(#f3f4f6_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={settings.logoUrl} alt="Watermark logo" className="max-h-full max-w-full object-contain" />
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])}
                  />
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    disabled={uploading}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    <i className="ri-upload-2-line mr-1" />
                    {uploading ? 'Uploading…' : 'Upload a different logo'}
                  </button>
                  {settings.logoUrl !== DEFAULT_WATERMARK_SETTINGS.logoUrl && (
                    <button
                      type="button"
                      onClick={() => update({ logoUrl: DEFAULT_WATERMARK_SETTINGS.logoUrl })}
                      className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
                    >
                      Use store logo
                    </button>
                  )}
                </div>
              </div>
            )}

            {showText && (
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <label className="block">
                  <span className="text-sm font-medium text-gray-700">Watermark text</span>
                  <input
                    className="input mt-1"
                    value={settings.text}
                    maxLength={L.textMaxLength}
                    placeholder="e.g. KTU MARKET"
                    onChange={(e) => update({ text: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-gray-700">Colour</span>
                  <input
                    type="color"
                    value={settings.textColor}
                    onChange={(e) => update({ textColor: e.target.value })}
                    className="mt-1 h-[42px] w-16 cursor-pointer rounded-lg border border-gray-300 bg-white p-1"
                  />
                </label>
              </div>
            )}
          </section>

          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5">
            <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)]">
              <div>
                <p className="mb-2 text-sm font-medium text-gray-700">Position</p>
                <div className="grid w-32 grid-cols-3 gap-1.5 rounded-lg bg-gray-100 p-1.5">
                  {GRID.map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => update({ position: pos })}
                      aria-label={`Place watermark ${pos.replace('-', ' ')}`}
                      aria-pressed={settings.position === pos}
                      className={`aspect-square rounded ${settings.position === pos ? 'bg-slate-700' : 'bg-white hover:bg-gray-200'}`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => update({ position: 'tiled' })}
                  aria-pressed={settings.position === 'tiled'}
                  className={`mt-2 w-32 rounded-lg border px-2 py-1.5 text-xs font-medium ${settings.position === 'tiled' ? 'border-slate-700 bg-slate-700 text-white' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}
                >
                  <i className="ri-grid-line mr-1" /> Repeat across photo
                </button>
              </div>

              <div className="space-y-4">
                <Slider
                  label="See-through"
                  value={settings.opacity}
                  min={L.opacity.min}
                  max={L.opacity.max}
                  step={0.05}
                  display={`${Math.round(settings.opacity * 100)}% visible`}
                  onChange={(opacity) => update({ opacity })}
                />
                <Slider
                  label="Size"
                  value={settings.size}
                  min={L.size.min}
                  max={L.size.max}
                  step={1}
                  display={`${settings.size}% of photo width`}
                  onChange={(size) => update({ size })}
                />
                {settings.position !== 'tiled' && (
                  <Slider
                    label="Space from edge"
                    value={settings.margin}
                    min={L.margin.min}
                    max={L.margin.max}
                    step={0.5}
                    display={`${settings.margin}%`}
                    onChange={(margin) => update({ margin })}
                  />
                )}
              </div>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5">
            <p className="text-sm font-medium text-gray-700">Which photos get the watermark</p>
            <label className="flex items-center gap-3 text-sm text-gray-800">
              <input
                type="checkbox"
                checked={settings.includeCatalog}
                onChange={(e) => update({ includeCatalog: e.target.checked })}
                className="h-4 w-4 accent-slate-700"
              />
              Built-in catalogue product photos
            </label>
            {BUCKETS.map((b) => (
              <label key={b.value} className="flex items-center gap-3 text-sm text-gray-800">
                <input
                  type="checkbox"
                  checked={settings.buckets.includes(b.value)}
                  onChange={(e) =>
                    update({
                      buckets: e.target.checked
                        ? [...settings.buckets, b.value]
                        : settings.buckets.filter((x) => x !== b.value),
                    })
                  }
                  className="h-4 w-4 accent-slate-700"
                />
                {b.label}
              </label>
            ))}
            <label className="block pt-2">
              <span className="text-sm font-medium text-gray-700">Skip photos narrower than</span>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="number"
                  className="input shrink-0"
                  style={{ width: '7rem' }}
                  min={L.minImageWidth.min}
                  max={L.minImageWidth.max}
                  value={settings.minImageWidth}
                  onChange={(e) => update({ minImageWidth: Number(e.target.value) || 0 })}
                />
                <span className="text-sm text-gray-500">pixels (keeps tiny icons clean)</span>
              </div>
            </label>
          </section>
        </div>

        <WatermarkPreview settings={settings} samples={samples} />
      </div>
    </div>
  );
}

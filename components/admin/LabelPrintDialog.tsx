'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  LABEL_PRESETS,
  detectPlatform,
  loadSettings,
  printerSupport,
  saveSettings,
  type LabelPrinterSettings,
  type PrintMethod,
} from '@/lib/label-printer/settings';
import {
  barcodeIsThin,
  drawDeliveryLabel,
  drawProductLabel,
  drawReceipt,
  drawTestLabel,
  type DeliveryLabel,
  type ProductLabel,
  type Receipt,
} from '@/lib/label-printer/render';
import { printDirect, printWithSystem, shareOrSave, type PrintPage } from '@/lib/label-printer/print';
import {
  PrinterError,
  connectPrinter,
  connectedPrinter,
  disconnectPrinter,
  reconnectPrinter,
  type DirectMethod,
} from '@/lib/label-printer/transport';

export type LabelJob =
  | { kind: 'delivery'; labels: DeliveryLabel[] }
  | { kind: 'product'; labels: ProductLabel[] }
  | { kind: 'receipt'; receipt: Receipt };

type Notice = { tone: 'ok' | 'error' | 'info'; text: string };

const isDirect = (method: PrintMethod): method is DirectMethod =>
  method === 'usb' || method === 'bluetooth' || method === 'serial';

const METHOD_TEXT: Record<PrintMethod, { title: string; hint: string }> = {
  usb: { title: 'USB cable', hint: 'Straight to the printer from Chrome. Works on Android and Mac.' },
  bluetooth: { title: 'Bluetooth', hint: 'Straight to the printer from Chrome on Android or a computer.' },
  serial: { title: 'Paired Bluetooth', hint: "For a printer already paired in this device's Bluetooth settings." },
  system: { title: 'Print window', hint: "Uses Xprinter's driver on this computer. Best on Windows." },
  share: { title: 'Printer app', hint: "Hands the label to Xprinter's app as a picture. The way to print from an iPhone or iPad." },
};

/** Renders nothing until there is something to print. */
export default function LabelPrintDialog({ job, onClose }: { job: LabelJob | null; onClose: () => void }) {
  if (!job) return null;
  return <Dialog job={job} onClose={onClose} />;
}

function Dialog({ job, onClose }: { job: LabelJob; onClose: () => void }) {
  const [settings, setSettings] = useState<LabelPrinterSettings>(() => loadSettings());
  const support = useMemo(() => printerSupport(), []);
  const platform = useMemo(() => detectPlatform(), []);
  const count = job.kind === 'receipt' ? 1 : job.labels.length;
  const [copies, setCopies] = useState<number[]>(() => Array.from({ length: count }, () => 1));
  const [withBarcode, setWithBarcode] = useState(true);
  const [active, setActive] = useState(0);
  const [setupOpen, setSetupOpen] = useState(false);
  const [linkName, setLinkName] = useState<string | null>(() => connectedPrinter()?.name ?? null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [offerAllUsb, setOfferAllUsb] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const update = (patch: Partial<LabelPrinterSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  // Close on Escape, keep the page behind from scrolling, and move focus in.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKey);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = before;
    };
  }, [busy, onClose]);

  const { labelWidthMm, labelHeightMm, receiptWidthMm } = settings;

  // The drawings only change with the content and the paper size, not the number of copies.
  const drawn = useMemo(() => {
    if (job.kind === 'receipt') {
      const r = drawReceipt(job.receipt, receiptWidthMm);
      return [{ canvas: r.canvas, widthMm: r.widthMm, heightMm: r.heightMm, stickers: false, name: `receipt-${job.receipt.orderNumber}` }];
    }
    if (job.kind === 'delivery') {
      return job.labels.map((label) => ({
        canvas: drawDeliveryLabel(label, labelWidthMm, labelHeightMm),
        widthMm: labelWidthMm,
        heightMm: labelHeightMm,
        stickers: true,
        name: `label-${label.orderNumber}`,
      }));
    }
    return job.labels.map((label) => ({
      canvas: drawProductLabel({ ...label, showBarcode: withBarcode }, labelWidthMm, labelHeightMm),
      widthMm: labelWidthMm,
      heightMm: labelHeightMm,
      stickers: true,
      name: `price-${label.sku || label.name}`,
    }));
  }, [job, labelWidthMm, labelHeightMm, receiptWidthMm, withBarcode]);

  const previews = useMemo(() => drawn.map((d) => d.canvas.toDataURL('image/png')), [drawn]);
  const pages: PrintPage[] = drawn.map((d, i) => ({ ...d, copies: copies[i] ?? 1 }));
  const total = pages.reduce((n, p) => n + p.copies, 0);
  const shown = Math.min(active, drawn.length - 1);

  const anySku = job.kind === 'product' && job.labels.some((l) => l.sku);
  const thinBars = useMemo(
    () => job.kind === 'product' && withBarcode && job.labels.some((l) => l.sku && barcodeIsThin(l.sku, labelWidthMm)),
    [job, withBarcode, labelWidthMm]
  );

  const methods = (['usb', 'bluetooth', 'serial', 'system', 'share'] as PrintMethod[]).filter(
    (m) => m === 'system' || m === 'share' || support[m]
  );

  async function send(toPrint: PrintPage[]) {
    if (busy) return;
    setNotice(null);
    setOfferAllUsb(false);
    const method = settings.method;
    try {
      if (isDirect(method)) {
        setBusy(true);
        setProgress(0);
        let link = connectedPrinter()?.method === method ? connectedPrinter() : await reconnectPrinter(method);
        if (!link) link = await connectPrinter(method, { showAllUsb: offerAllUsb });
        if (!link) {
          setNotice({ tone: 'info', text: 'No printer was chosen.' });
          if (method === 'usb') setOfferAllUsb(true);
          return;
        }
        setLinkName(link.name);
        await printDirect(toPrint, settings, setProgress);
        setNotice({ tone: 'ok', text: 'Sent to the printer.' });
      } else if (method === 'system') {
        printWithSystem(toPrint);
        const first = toPrint[0];
        setNotice({
          tone: 'info',
          text: `In the print window choose the Xprinter, and set the paper size to ${first.widthMm} × ${first.heightMm} mm with no margins.`,
        });
      } else {
        setBusy(true);
        const result = await shareOrSave(toPrint);
        if (result === 'shared') setNotice({ tone: 'ok', text: "Choose Xprinter's app in the list to print it." });
        if (result === 'saved') setNotice({ tone: 'ok', text: "Saved to this device. Open the picture in Xprinter's app to print it." });
      }
    } catch (err) {
      setLinkName(connectedPrinter()?.name ?? null);
      setNotice({
        tone: 'error',
        text: err instanceof PrinterError ? err.message : 'Printing did not work. Check the printer and try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  const printTest = () =>
    send([
      {
        canvas: drawTestLabel(labelWidthMm, labelHeightMm),
        widthMm: labelWidthMm,
        heightMm: labelHeightMm,
        copies: 1,
        stickers: true,
        name: 'test-label',
      },
    ]);

  const title =
    job.kind === 'receipt' ? 'Print receipt'
    : job.kind === 'delivery' ? (count > 1 ? `Print ${count} delivery labels` : 'Print delivery label')
    : count > 1 ? `Print ${count} price labels` : 'Print price label';

  const primary =
    settings.method === 'system' ? 'Open print window'
    : settings.method === 'share' ? "Send to printer app"
    : job.kind === 'receipt' ? (total > 1 ? `Print ${total} receipts` : 'Print receipt')
    : `Print ${total} label${total === 1 ? '' : 's'}`;

  const rowName = (i: number) => {
    if (job.kind === 'delivery') return { main: job.labels[i].name, sub: job.labels[i].orderNumber };
    if (job.kind === 'product') {
      const l = job.labels[i];
      return { main: l.name, sub: [l.detail, l.sku].filter(Boolean).join(' · ') };
    }
    return { main: 'Receipt', sub: job.receipt.orderNumber };
  };

  const setCopy = (i: number, value: number) =>
    setCopies((prev) => prev.map((c, at) => (at === i ? Math.max(0, Math.min(99, value)) : c)));

  // On the page body, so it covers the admin side menu as well.
  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 sm:p-4 label-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="label-dialog-title"
        tabIndex={-1}
        className="label-dialog-panel bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col outline-none shadow-xl"
      >
        <div className="px-5 py-4 border-b border-ui-100 flex items-center justify-between gap-3 shrink-0">
          <h2 id="label-dialog-title" className="font-bold text-lg text-ui-900 truncate">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="w-10 h-10 shrink-0 rounded-full bg-ui-100 text-ui-700 flex items-center justify-center transition-transform active:scale-95 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-900"
          >
            <i className="ri-close-line text-xl" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
          {/* Preview: the picture below is exactly what the printer gets. */}
          <div className="rounded-xl bg-ui-100 p-4 flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previews[shown]}
              alt={job.kind === 'receipt' ? 'Receipt preview' : 'Label preview'}
              className={`bg-white shadow-sm rounded-[3px] h-auto ${job.kind === 'receipt' ? 'w-56 max-h-72 object-cover object-top' : 'w-full max-w-[18rem]'}`}
              style={{ imageRendering: 'pixelated' }}
            />
            <p className="text-sm text-ui-600 text-center">
              {job.kind === 'receipt'
                ? `Plain ${receiptWidthMm} mm paper roll, ${drawn[0].heightMm} mm long`
                : `Sticker size ${labelWidthMm} × ${labelHeightMm} mm`}
              {' · '}
              <button
                type="button"
                onClick={() => setSetupOpen(true)}
                className="font-semibold text-ui-900 underline underline-offset-2"
              >
                Change
              </button>
            </p>
          </div>

          {job.kind === 'receipt' && (
            <p className="text-sm text-ui-600">
              A receipt needs a plain paper roll in the printer. On a sticker roll it will print across several stickers.
            </p>
          )}

          {/* What to print and how many of each. */}
          <ul className="divide-y divide-ui-100 border border-ui-200 rounded-xl overflow-hidden">
            {drawn.map((_, i) => {
              const row = rowName(i);
              return (
                <li key={i} className={`flex items-center gap-3 pl-3 pr-2 py-2 ${i === shown && count > 1 ? 'bg-ui-50' : ''}`}>
                  <button
                    type="button"
                    onClick={() => setActive(i)}
                    className="min-w-0 flex-1 text-left py-1"
                    aria-label={`Show ${row.main}`}
                  >
                    <span className="block font-semibold text-ui-900 truncate">{row.main}</span>
                    {row.sub && <span className="block text-xs text-ui-500 truncate">{row.sub}</span>}
                  </button>
                  <Stepper value={copies[i] ?? 1} onChange={(v) => setCopy(i, v)} label={`Copies of ${row.main}`} />
                </li>
              );
            })}
          </ul>

          {anySku && (
            <div>
              <label className="flex items-center gap-3 text-ui-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={withBarcode}
                  onChange={(e) => setWithBarcode(e.target.checked)}
                  className="w-5 h-5 accent-ui-900"
                />
                <span>Print the barcode (scans into the POS search)</span>
              </label>
              {thinBars && (
                <p className="mt-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  On this sticker width the barcode lines are very thin and some scanners may not read them. A wider sticker gives thicker lines.
                </p>
              )}
            </div>
          )}

          {/* Printer status and set-up. */}
          <div className="border border-ui-200 rounded-xl">
            <div className="flex items-center gap-3 px-3 py-3">
              <span className="w-10 h-10 shrink-0 rounded-full bg-ui-100 flex items-center justify-center text-ui-700">
                <i className="ri-printer-line text-xl" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ui-900">{METHOD_TEXT[settings.method].title}</p>
                <p className="text-xs text-ui-500 truncate">
                  {isDirect(settings.method)
                    ? linkName ? `Connected: ${linkName}` : 'Not connected yet. You choose the printer when you print.'
                    : METHOD_TEXT[settings.method].hint}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSetupOpen((v) => !v)}
                aria-expanded={setupOpen}
                className="shrink-0 px-3 py-3 rounded-lg border border-ui-300 text-sm font-semibold text-ui-800 transition-transform active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-900"
              >
                {setupOpen ? 'Hide set-up' : 'Set up'}
              </button>
            </div>

            {setupOpen && (
              <div className="border-t border-ui-100 px-3 py-4 space-y-5">
                <fieldset>
                  <legend className="text-sm font-bold text-ui-900 mb-2">Sticker size (mm)</legend>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {LABEL_PRESETS.map((p) => {
                      const on = p.w === labelWidthMm && p.h === labelHeightMm;
                      return (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => update({ labelWidthMm: p.w, labelHeightMm: p.h })}
                          aria-pressed={on}
                          className={`px-3 py-2 rounded-lg text-sm font-semibold border transition-transform active:scale-[0.97] ${on ? 'bg-ui-900 border-ui-900 text-white' : 'bg-white border-ui-300 text-ui-800'}`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <MmField label="Width" value={labelWidthMm} min={20} max={82} onCommit={(v) => update({ labelWidthMm: v })} />
                    <MmField label="Height" value={labelHeightMm} min={10} max={200} onCommit={(v) => update({ labelHeightMm: v })} />
                    <MmField label="Gap" value={settings.gapMm} min={0} max={10} onCommit={(v) => update({ gapMm: v })} />
                  </div>
                  <p className="mt-2 text-xs text-ui-500">
                    Measure one sticker with a ruler. The gap is the space between two stickers, usually 2 mm.
                  </p>
                </fieldset>

                <fieldset>
                  <legend className="text-sm font-bold text-ui-900 mb-2">Receipt paper roll</legend>
                  <div className="flex gap-2">
                    {[58, 80].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => update({ receiptWidthMm: w })}
                        aria-pressed={receiptWidthMm === w}
                        className={`px-3 py-2 rounded-lg text-sm font-semibold border transition-transform active:scale-[0.97] ${receiptWidthMm === w ? 'bg-ui-900 border-ui-900 text-white' : 'bg-white border-ui-300 text-ui-800'}`}
                      >
                        {w} mm
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="text-sm font-bold text-ui-900 mb-2">How this device prints</legend>
                  <div className="space-y-2">
                    {methods.map((m) => (
                      <label
                        key={m}
                        className={`flex items-start gap-3 px-3 py-2.5 rounded-lg border cursor-pointer ${settings.method === m ? 'border-ui-900 bg-ui-50' : 'border-ui-200'}`}
                      >
                        <input
                          type="radio"
                          name="label-print-method"
                          checked={settings.method === m}
                          onChange={() => {
                            update({ method: m });
                            setNotice(null);
                          }}
                          className="mt-1 w-4 h-4 shrink-0 accent-ui-900"
                        />
                        <span className="min-w-0">
                          <span className="block font-semibold text-ui-900">{METHOD_TEXT[m].title}</span>
                          <span className="block text-xs text-ui-600">{METHOD_TEXT[m].hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {platform === 'ios' && (
                    <p className="mt-2 text-xs text-ui-500">
                      Websites on an iPhone or iPad cannot reach a printer directly, so the label goes through the printer's app.
                    </p>
                  )}
                  {isDirect(settings.method) && linkName && (
                    <button
                      type="button"
                      onClick={async () => {
                        await disconnectPrinter();
                        setLinkName(null);
                      }}
                      className="mt-2 text-sm font-semibold text-ui-700 underline underline-offset-2"
                    >
                      Disconnect {linkName}
                    </button>
                  )}
                </fieldset>

                {isDirect(settings.method) && (
                  <fieldset>
                    <legend className="text-sm font-bold text-ui-900 mb-2">Print quality</legend>
                    <label className="block text-sm text-ui-700">
                      Darkness: {settings.density} of 15
                      <input
                        type="range"
                        min={1}
                        max={15}
                        step={1}
                        value={settings.density}
                        onChange={(e) => update({ density: Number(e.target.value) })}
                        className="block w-full mt-1 accent-ui-900"
                      />
                    </label>
                    <label className="mt-3 flex items-center gap-3 text-sm text-ui-800 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={settings.flip}
                        onChange={(e) => update({ flip: e.target.checked })}
                        className="w-5 h-5 accent-ui-900"
                      />
                      <span>Turn the print upside down</span>
                    </label>
                  </fieldset>
                )}

                <button
                  type="button"
                  onClick={printTest}
                  disabled={busy}
                  className="w-full py-2.5 rounded-lg border border-ui-300 font-semibold text-ui-800 transition-transform active:scale-[0.97] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-900"
                >
                  Print a test sticker
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-ui-100 shrink-0 space-y-3">
          <div aria-live="polite">
            {notice && (
              <p
                className={`text-sm rounded-lg px-3 py-2 ${
                  notice.tone === 'error' ? 'bg-red-50 text-red-800 border border-red-200'
                  : notice.tone === 'ok' ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                  : 'bg-ui-100 text-ui-800'
                }`}
              >
                {notice.text}
                {offerAllUsb && (
                  <>
                    {' '}
                    Printer not in the list? Press Print again to see every USB device.
                  </>
                )}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => send(pages)}
            disabled={busy || total === 0}
            className="relative w-full py-3.5 rounded-xl bg-ui-900 text-white font-bold overflow-hidden transition-transform active:scale-[0.98] disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-900"
          >
            {busy && isDirect(settings.method) && (
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 bg-white/20"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            )}
            <span className="relative">
              {busy ? (isDirect(settings.method) ? 'Printing…' : 'Getting ready…') : total === 0 ? 'Nothing to print' : primary}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const button =
    'w-10 h-10 flex items-center justify-center rounded-lg border border-ui-300 text-ui-800 transition-transform active:scale-95 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-900';
  return (
    <div className="flex items-center gap-1 shrink-0" role="group" aria-label={label}>
      <button type="button" className={button} onClick={() => onChange(value - 1)} disabled={value <= 0} aria-label="One fewer">
        <i className="ri-subtract-line" aria-hidden="true" />
      </button>
      <span className="w-8 text-center font-bold text-ui-900 tabular-nums" aria-live="polite">{value}</span>
      <button type="button" className={button} onClick={() => onChange(value + 1)} disabled={value >= 99} aria-label="One more">
        <i className="ri-add-line" aria-hidden="true" />
      </button>
    </div>
  );
}

/** A millimetre box that lets you type freely and only takes sensible numbers. */
function MmField({
  label,
  value,
  min,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <label className="block text-xs font-semibold text-ui-600">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step="0.5"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v) && v >= min && v <= max) onCommit(v);
        }}
        onBlur={() => setText(String(value))}
        className="mt-1 block w-full rounded-lg border border-ui-300 bg-white px-3 py-2 text-base text-ui-900 focus:outline-none focus:border-ui-900 focus:ring-2 focus:ring-ui-900/15"
      />
    </label>
  );
}

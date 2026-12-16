/**
 * Label printer set-up (Xprinter XP-D362B and other 203 dpi TSPL label printers).
 *
 * The printer belongs to one device (the shop laptop, a phone), so the set-up
 * is kept in that browser, not in the database.
 */

/** 203 dpi print head: 8 dots for every millimetre. */
export const DOTS_PER_MM = 8;
/** Widest line the print head can print, in millimetres. */
export const MAX_PRINT_WIDTH_MM = 72;

export type PrintMethod = 'usb' | 'bluetooth' | 'serial' | 'system' | 'share';

export type LabelPrinterSettings = {
  /** One sticker, in millimetres. */
  labelWidthMm: number;
  labelHeightMm: number;
  /** Space between two stickers on the roll. */
  gapMm: number;
  /** Width of the plain paper roll used for receipts. */
  receiptWidthMm: number;
  /** 1 (light) to 15 (dark). */
  density: number;
  /** Turns the print upside down, for rolls that feed the other way. */
  flip: boolean;
  method: PrintMethod;
};

export const LABEL_PRESETS: { label: string; w: number; h: number }[] = [
  { label: '40 × 30', w: 40, h: 30 },
  { label: '50 × 30', w: 50, h: 30 },
  { label: '60 × 40', w: 60, h: 40 },
  { label: '70 × 50', w: 70, h: 50 },
  { label: '80 × 60', w: 80, h: 60 },
];

const STORAGE_KEY = 'hb.labelPrinter.v1';

type Platform = 'ios' | 'android' | 'windows' | 'mac' | 'other';

export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  // An iPad reports itself as a Mac, but a Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
  return 'other';
}

/** What this browser is able to do. */
export function printerSupport() {
  const nav = typeof navigator === 'undefined' ? undefined : (navigator as any);
  return {
    usb: !!nav?.usb,
    bluetooth: !!nav?.bluetooth,
    serial: !!nav?.serial,
    share: !!nav?.share && !!nav?.canShare,
  };
}

/** The way of printing that is most likely to work on this device. */
export function defaultMethod(): PrintMethod {
  const support = printerSupport();
  switch (detectPlatform()) {
    case 'ios':
      return 'share';
    case 'android':
      return support.bluetooth ? 'bluetooth' : support.usb ? 'usb' : 'share';
    case 'windows':
      // Xprinter's Windows driver holds the USB port, so the browser prints through it.
      return 'system';
    default:
      return support.usb ? 'usb' : 'system';
  }
}

export function defaultSettings(): LabelPrinterSettings {
  return {
    labelWidthMm: 50,
    labelHeightMm: 30,
    gapMm: 2,
    receiptWidthMm: 80,
    density: 8,
    flip: false,
    method: defaultMethod(),
  };
}

const clamp = (n: unknown, min: number, max: number, fallback: number) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
};

export function loadSettings(): LabelPrinterSettings {
  const base = defaultSettings();
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<LabelPrinterSettings>;
    const methods: PrintMethod[] = ['usb', 'bluetooth', 'serial', 'system', 'share'];
    return {
      labelWidthMm: clamp(saved.labelWidthMm, 20, 82, base.labelWidthMm),
      labelHeightMm: clamp(saved.labelHeightMm, 10, 200, base.labelHeightMm),
      gapMm: clamp(saved.gapMm, 0, 10, base.gapMm),
      receiptWidthMm: clamp(saved.receiptWidthMm, 40, 82, base.receiptWidthMm),
      density: Math.round(clamp(saved.density, 1, 15, base.density)),
      flip: !!saved.flip,
      method: methods.includes(saved.method as PrintMethod) ? (saved.method as PrintMethod) : base.method,
    };
  } catch {
    return base;
  }
}

export function saveSettings(settings: LabelPrinterSettings) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing: the set-up lasts for this visit only.
  }
}

export const mmToDots = (mm: number) => Math.round(mm * DOTS_PER_MM);

/** The part of a sticker or roll the print head can reach. */
export function printableWidthMm(paperWidthMm: number) {
  return Math.min(paperWidthMm, MAX_PRINT_WIDTH_MM);
}

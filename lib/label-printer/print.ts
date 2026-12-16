/**
 * Sends drawn labels out in one of three ways: straight to the printer, through
 * the computer's normal print window, or as pictures handed to another app.
 */
import { MAX_PRINT_WIDTH_MM, type LabelPrinterSettings } from './settings';
import { buildTspl, concatBytes, toMonoBitmap } from './tspl';
import { sendToPrinter } from './transport';

export type PrintPage = {
  canvas: HTMLCanvasElement;
  /** Size of the paper this page is printed on. */
  widthMm: number;
  heightMm: number;
  copies: number;
  /** False for a receipt on a plain roll. */
  stickers: boolean;
  /** Used for the file name when shared or saved. */
  name: string;
};

/** Straight to the connected printer. */
export async function printDirect(
  pages: PrintPage[],
  settings: LabelPrinterSettings,
  onProgress?: (fraction: number) => void
) {
  const jobs = pages
    .filter((p) => p.copies > 0)
    .map((page) => {
      const ctx = page.canvas.getContext('2d') as CanvasRenderingContext2D;
      const pixels = ctx.getImageData(0, 0, page.canvas.width, page.canvas.height);
      return buildTspl({
        bitmap: toMonoBitmap(pixels),
        widthMm: Math.min(page.widthMm, MAX_PRINT_WIDTH_MM),
        heightMm: page.heightMm,
        gapMm: page.stickers ? settings.gapMm : 0,
        density: settings.density,
        flip: settings.flip,
        copies: page.copies,
      });
    });
  if (!jobs.length) return;
  await sendToPrinter(concatBytes(jobs), (sent, total) => onProgress?.(sent / total));
}

/** Through the browser's print window, one label per page at the label's real size. */
export function printWithSystem(pages: PrintPage[]) {
  const wanted = pages.filter((p) => p.copies > 0);
  if (!wanted.length) return;
  const first = wanted[0];

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const doc = frame.contentDocument as Document;

  const style = doc.createElement('style');
  style.textContent = `
    @page { size: ${first.widthMm}mm ${first.heightMm}mm; margin: 0; }
    html, body { margin: 0; padding: 0; background: #fff; }
    .page { width: ${first.widthMm}mm; height: ${first.heightMm}mm; overflow: hidden; break-after: page; page-break-after: always; }
    .page:last-child { break-after: auto; page-break-after: auto; }
    img { display: block; width: 100%; height: 100%; object-fit: contain; object-position: left top; image-rendering: pixelated; }
  `;
  doc.head.appendChild(style);

  const loads: Promise<void>[] = [];
  for (const page of wanted) {
    const src = page.canvas.toDataURL('image/png');
    for (let i = 0; i < page.copies; i++) {
      const holder = doc.createElement('div');
      holder.className = 'page';
      const img = doc.createElement('img');
      loads.push(new Promise((resolve) => { img.onload = () => resolve(); img.onerror = () => resolve(); }));
      img.src = src;
      holder.appendChild(img);
      doc.body.appendChild(holder);
    }
  }

  const cleanUp = () => setTimeout(() => frame.remove(), 1000);
  void Promise.all(loads).then(() => {
    const win = frame.contentWindow as Window;
    win.addEventListener('afterprint', cleanUp, { once: true });
    win.focus();
    win.print();
    // Browsers that never fire afterprint: remove the frame after a while.
    setTimeout(() => frame.isConnected && frame.remove(), 5 * 60 * 1000);
  });
}

const canvasToFile = (canvas: HTMLCanvasElement, name: string) =>
  new Promise<File>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], `${name}.png`, { type: 'image/png' }));
      else reject(new Error('Could not make the picture.'));
    }, 'image/png');
  });

const safeName = (name: string) => name.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'label';

/**
 * Hands the labels to another app as pictures (the phone's share sheet), or
 * saves them when sharing files is not possible. Returns what happened.
 */
export async function shareOrSave(pages: PrintPage[]): Promise<'shared' | 'saved' | 'cancelled'> {
  const wanted = pages.filter((p) => p.copies > 0);
  if (!wanted.length) return 'cancelled';
  const files = await Promise.all(wanted.map((p, i) => canvasToFile(p.canvas, `${safeName(p.name)}${wanted.length > 1 ? `-${i + 1}` : ''}`)));

  const nav = navigator as any;
  if (nav.share && nav.canShare?.({ files })) {
    try {
      await nav.share({ files });
      return 'shared';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'cancelled';
      // Fall through to saving.
    }
  }
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return 'saved';
}

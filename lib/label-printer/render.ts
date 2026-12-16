/**
 * Draws delivery labels, product price labels and POS receipts onto a canvas
 * at the printer's own resolution (8 dots per millimetre), in pure black and
 * white. The same picture is used for the preview, for printing straight to
 * the printer, for the normal print window and for sharing to a phone app.
 */
import JsBarcode from 'jsbarcode';
import { BRAND } from '@/lib/brand';
import { mmToDots, printableWidthMm } from './settings';

export type DeliveryLabel = {
  orderNumber: string;
  name: string;
  phone: string;
  /** Street, then town and region. Empty for a pickup with no address. */
  addressLines: string[];
  /** "Delivery", "Pickup" and so on. */
  method: string;
  itemCount: number;
  /** What the rider still has to collect. 0 when the order is fully paid. */
  balanceDue: number;
};

export type ProductLabel = {
  name: string;
  /** The variant, such as 12". */
  detail?: string;
  price: number;
  sku?: string;
  showBarcode: boolean;
};

export type ReceiptLine = { name: string; quantity: number; total: number };

export type Receipt = {
  orderNumber: string;
  soldAt: string;
  customerName?: string;
  soldBy?: string;
  lines: ReceiptLine[];
  total: number;
  paidBy: string;
  tendered?: number;
  changeDue?: number;
};

const FONT = 'Arial, Helvetica, "Liberation Sans", Roboto, sans-serif';
const THRESHOLD = 150;

type Ctx = CanvasRenderingContext2D;
type Weight = 'normal' | 'bold';

const setFont = (ctx: Ctx, size: number, weight: Weight = 'bold') => {
  ctx.font = `${weight} ${Math.round(size)}px ${FONT}`;
};

export const money = (n: number) =>
  `GHS ${Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A price for a tag: no pesewas when there are none. */
const tagPrice = (n: number) =>
  Number.isInteger(Number(n)) ? `GHS ${Number(n).toLocaleString('en-GB')}` : money(n);

function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(8, Math.round(width));
  canvas.height = Math.max(8, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  return { canvas, ctx };
}

/** Makes every pixel pure black or pure white, exactly as the printer will. */
function toBlackAndWhite(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d') as Ctx;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = lum < THRESHOLD ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Breaks text into lines that fit, ending the last line with … when cut. */
function wrap(ctx: Ctx, text: string, maxWidth: number, maxLines: number): string[] {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  const pushLong = (word: string) => {
    // One word wider than the label: cut it by letters.
    let part = '';
    for (const ch of word) {
      if (ctx.measureText(part + ch).width > maxWidth && part) {
        lines.push(part);
        part = ch;
      } else part += ch;
    }
    return part;
  };
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = ctx.measureText(word).width > maxWidth ? pushLong(word) : word;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
}

/** The largest size, from `max` down to `min`, at which the text fits on one line. */
function fitSize(ctx: Ctx, text: string, maxWidth: number, max: number, min: number, weight: Weight = 'bold') {
  let size = max;
  while (size > min) {
    setFont(ctx, size, weight);
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 1;
  }
  return size;
}

type Block = { lines: string[]; size: number; weight: Weight; gap: number };

const blocksHeight = (blocks: Block[]) =>
  blocks.reduce((h, b) => h + b.lines.length * Math.round(b.size * 1.18) + b.gap, 0);

function drawBlocks(ctx: Ctx, blocks: Block[], x: number, y: number, width: number, align: 'left' | 'center') {
  ctx.textAlign = align;
  const at = align === 'center' ? x + width / 2 : x;
  for (const block of blocks) {
    setFont(ctx, block.size, block.weight);
    const lineHeight = Math.round(block.size * 1.18);
    for (const line of block.lines) {
      y += lineHeight;
      ctx.fillText(line, at, y - Math.round(block.size * 0.24));
    }
    y += block.gap;
  }
  ctx.textAlign = 'left';
  return y;
}

// ---------------------------------------------------------------- Delivery label

export function drawDeliveryLabel(label: DeliveryLabel, widthMm: number, heightMm: number): HTMLCanvasElement {
  const W = mmToDots(printableWidthMm(widthMm));
  const H = mmToDots(heightMm);
  const { canvas, ctx } = newCanvas(W, H);
  const pad = Math.max(10, Math.round(W * 0.035));
  const inner = W - pad * 2;
  const base = Math.min(W / 400, H / 240);

  // Top row: shop on the left, order number on the right, a line under both.
  const headSize = Math.max(15, Math.round(19 * base));
  setFont(ctx, headSize, 'bold');
  const shop = BRAND.name.toUpperCase();
  const shopWidth = ctx.measureText(shop).width;
  const orderSize = fitSize(ctx, label.orderNumber, inner - shopWidth - pad, headSize, 12, 'bold');
  const headBottom = pad + Math.round(headSize * 1.15);
  setFont(ctx, headSize, 'bold');
  ctx.fillText(shop, pad, headBottom - Math.round(headSize * 0.22));
  setFont(ctx, orderSize, 'bold');
  ctx.textAlign = 'right';
  ctx.fillText(label.orderNumber, W - pad, headBottom - Math.round(headSize * 0.22));
  ctx.textAlign = 'left';
  ctx.fillRect(pad, headBottom + 3, inner, 2);

  // Bottom band: what the rider has to collect, or PAID.
  const bandH = Math.max(30, Math.round(42 * base));
  const bandY = H - pad - bandH;
  const collect = label.balanceDue > 0.005;
  const bandText = collect ? `COLLECT ${money(label.balanceDue)}` : 'PAID';
  const bandSize = fitSize(ctx, bandText, inner - 16, Math.round(bandH * 0.62), 14, 'bold');
  if (collect) {
    ctx.fillRect(pad, bandY, inner, bandH);
    ctx.fillStyle = '#fff';
  } else {
    ctx.lineWidth = 3;
    ctx.strokeRect(pad + 1.5, bandY + 1.5, inner - 3, bandH - 3);
  }
  setFont(ctx, bandSize, 'bold');
  ctx.textAlign = 'center';
  ctx.fillText(bandText, W / 2, bandY + bandH / 2 + Math.round(bandSize * 0.36));
  ctx.textAlign = 'left';
  ctx.fillStyle = '#000';

  // Middle: who it is for. Shrink the text until everything fits.
  const top = headBottom + 3 + 2 + Math.round(6 * base);
  const room = bandY - Math.round(5 * base) - top;
  const info = [label.method, `${label.itemCount} item${label.itemCount === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
  const address = label.addressLines.filter(Boolean).join(', ');

  const build = (scale: number, nameLines: number, addressLines: number): Block[] => {
    const blocks: Block[] = [];
    const nameSize = Math.max(18, Math.round(34 * scale));
    setFont(ctx, nameSize, 'bold');
    blocks.push({ lines: wrap(ctx, label.name || 'Customer', inner, nameLines), size: nameSize, weight: 'bold', gap: Math.round(2 * scale) });
    if (label.phone) {
      const phoneSize = Math.max(17, Math.round(28 * scale));
      blocks.push({ lines: [label.phone], size: phoneSize, weight: 'bold', gap: Math.round(3 * scale) });
    }
    if (address) {
      const addressSize = Math.max(15, Math.round(22 * scale));
      setFont(ctx, addressSize, 'bold');
      blocks.push({ lines: wrap(ctx, address, inner, addressLines), size: addressSize, weight: 'bold', gap: Math.round(3 * scale) });
    }
    if (info) {
      const infoSize = Math.max(14, Math.round(18 * scale));
      setFont(ctx, infoSize, 'normal');
      blocks.push({ lines: wrap(ctx, info, inner, 1), size: infoSize, weight: 'normal', gap: 0 });
    }
    return blocks;
  };

  let blocks: Block[] = [];
  let done = false;
  // Start large so a short label fills its sticker, then try smaller text,
  // then fewer lines of address and name.
  for (const [nameLines, addressLines] of [[2, 3], [1, 2], [1, 1]] as const) {
    for (let scale = base * 1.4; scale >= base * 0.5; scale *= 0.94) {
      blocks = build(scale, nameLines, addressLines);
      if (blocksHeight(blocks) <= room) {
        done = true;
        break;
      }
    }
    if (done) break;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, W, Math.max(0, room));
  ctx.clip();
  drawBlocks(ctx, blocks, pad, top, inner, 'left');
  ctx.restore();

  return toBlackAndWhite(canvas);
}

// ---------------------------------------------------------------- Product price label

/** A Code 128 barcode with bars a whole number of dots wide, or null when the text cannot be coded. */
function barcodeCanvas(text: string, maxWidth: number, height: number): HTMLCanvasElement | null {
  try {
    const probe = document.createElement('canvas');
    JsBarcode(probe, text, { format: 'CODE128', width: 1, height: 10, displayValue: false, margin: 0 });
    const modules = probe.width;
    if (!modules || modules > maxWidth) return null;
    const bar = Math.max(1, Math.min(3, Math.floor(maxWidth / modules)));
    const out = document.createElement('canvas');
    JsBarcode(out, text, { format: 'CODE128', width: bar, height: Math.round(height), displayValue: false, margin: 0 });
    return out;
  } catch {
    return null;
  }
}

/** True when the barcode's bars are only one dot wide, which some scanners cannot read. */
export function barcodeIsThin(sku: string, widthMm: number): boolean {
  const W = mmToDots(printableWidthMm(widthMm));
  const quiet = Math.max(16, Math.round(W * 0.05));
  const code = barcodeCanvas(sku, W - quiet * 2, 10);
  if (!code) return false;
  try {
    const probe = document.createElement('canvas');
    JsBarcode(probe, sku, { format: 'CODE128', width: 1, height: 10, displayValue: false, margin: 0 });
    return code.width === probe.width;
  } catch {
    return false;
  }
}

export function drawProductLabel(label: ProductLabel, widthMm: number, heightMm: number): HTMLCanvasElement {
  const W = mmToDots(printableWidthMm(widthMm));
  const H = mmToDots(heightMm);
  const { canvas, ctx } = newCanvas(W, H);
  const pad = Math.max(10, Math.round(W * 0.04));
  const inner = W - pad * 2;
  const base = Math.min(W / 400, H / 240);

  // Barcode and its number sit at the bottom.
  const quiet = Math.max(16, Math.round(W * 0.05));
  const wantsCode = label.showBarcode && !!label.sku;
  const codeH = Math.round(Math.min(H * 0.26, 70 * base));
  const code = wantsCode ? barcodeCanvas(label.sku as string, W - quiet * 2, codeH) : null;
  const skuSize = Math.max(13, Math.round(15 * base));
  let bottom = H - pad;
  if (code) {
    setFont(ctx, skuSize, 'normal');
    ctx.textAlign = 'center';
    ctx.fillText(label.sku as string, W / 2, bottom - 2);
    ctx.textAlign = 'left';
    bottom -= Math.round(skuSize * 1.15);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(code, Math.round((W - code.width) / 2), bottom - code.height);
    bottom -= code.height + Math.round(5 * base);
  }

  const room = bottom - pad;
  const price = tagPrice(label.price);
  const build = (scale: number, nameLines: number): Block[] => {
    const blocks: Block[] = [];
    const nameSize = Math.max(15, Math.round((code ? 24 : 28) * scale));
    setFont(ctx, nameSize, 'bold');
    blocks.push({ lines: wrap(ctx, label.name, inner, nameLines), size: nameSize, weight: 'bold', gap: Math.round(1 * scale) });
    if (label.detail) {
      const detailSize = Math.max(14, Math.round(20 * scale));
      setFont(ctx, detailSize, 'normal');
      blocks.push({ lines: wrap(ctx, label.detail, inner, 1), size: detailSize, weight: 'normal', gap: Math.round(1 * scale) });
    }
    const priceSize = fitSize(ctx, price, inner, Math.max(22, Math.round((code ? 50 : 72) * scale)), 18, 'bold');
    blocks.push({ lines: [price], size: priceSize, weight: 'bold', gap: 0 });
    return blocks;
  };

  let blocks: Block[] = [];
  let done = false;
  for (const nameLines of [2, 1]) {
    for (let scale = base * 1.4; scale >= base * 0.5; scale *= 0.94) {
      blocks = build(scale, nameLines);
      if (blocksHeight(blocks) <= room) {
        done = true;
        break;
      }
    }
    if (done) break;
  }
  // Centre the text in the space above the barcode.
  const offset = Math.max(0, Math.floor((room - blocksHeight(blocks)) / 2));
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, pad, W, Math.max(0, room));
  ctx.clip();
  drawBlocks(ctx, blocks, pad, pad + offset, inner, 'center');
  ctx.restore();

  return toBlackAndWhite(canvas);
}

// ---------------------------------------------------------------- POS receipt

/** A receipt as long as it needs to be, for a plain paper roll. Returns its height in millimetres too. */
export function drawReceipt(receipt: Receipt, rollWidthMm: number): { canvas: HTMLCanvasElement; widthMm: number; heightMm: number } {
  const widthMm = Math.min(rollWidthMm - 8, 72);
  const W = mmToDots(widthMm);
  const pad = 4;
  const inner = W - pad * 2;
  const k = W / 576;
  const body = Math.max(18, Math.round(24 * k));
  const small = Math.max(16, Math.round(20 * k));
  const measure = newCanvas(8, 8).ctx;

  type Op =
    | { kind: 'text'; text: string; size: number; weight: Weight; align: 'left' | 'center' }
    | { kind: 'pair'; left: string[]; right: string; size: number; weight: Weight }
    | { kind: 'rule' }
    | { kind: 'space'; h: number };
  const ops: Op[] = [];

  const centered = (text: string, size: number, weight: Weight = 'normal') => {
    setFont(measure, size, weight);
    for (const line of wrap(measure, text, inner, 6)) ops.push({ kind: 'text', text: line, size, weight, align: 'center' });
  };
  const pair = (left: string, right: string, size = body, weight: Weight = 'normal') => {
    setFont(measure, size, weight);
    const rightWidth = measure.measureText(right).width;
    ops.push({ kind: 'pair', left: wrap(measure, left, inner - rightWidth - 16, 3), right, size, weight });
  };

  centered(BRAND.name, Math.round(40 * k), 'bold');
  centered(BRAND.contact.store, small);
  centered(BRAND.contact.phoneDisplay, small);
  ops.push({ kind: 'rule' });
  centered(`Order ${receipt.orderNumber}`, body, 'bold');
  centered(
    new Date(receipt.soldAt || Date.now()).toLocaleString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }),
    small
  );
  if (receipt.customerName) centered(`Customer: ${receipt.customerName}`, small);
  if (receipt.soldBy) centered(`Served by: ${receipt.soldBy}`, small);
  ops.push({ kind: 'rule' });
  for (const line of receipt.lines) pair(`${line.quantity} x ${line.name}`, line.total.toFixed(2));
  ops.push({ kind: 'rule' });
  pair('Total (GHS)', receipt.total.toFixed(2), Math.round(30 * k), 'bold');
  pair('Paid by', receipt.paidBy);
  if (receipt.tendered && receipt.tendered > 0) pair('Cash given', receipt.tendered.toFixed(2));
  if (receipt.changeDue && receipt.changeDue > 0) pair('Change', receipt.changeDue.toFixed(2));
  ops.push({ kind: 'rule' });
  centered(BRAND.policies.returns, small);
  ops.push({ kind: 'space', h: 6 });
  centered('Thank you for shopping with us.', body, 'bold');

  const lineH = (size: number) => Math.round(size * 1.3);
  const opHeight = (op: Op) =>
    op.kind === 'text' ? lineH(op.size)
    : op.kind === 'pair' ? lineH(op.size) * op.left.length
    : op.kind === 'rule' ? 18
    : op.h;

  const topMargin = mmToDots(3);
  // Extra paper at the end so the last line clears the tear bar.
  const bottomMargin = mmToDots(10);
  const H = topMargin + ops.reduce((h, op) => h + opHeight(op), 0) + bottomMargin;
  const { canvas, ctx } = newCanvas(W, H);

  let y = topMargin;
  for (const op of ops) {
    if (op.kind === 'space') {
      y += op.h;
    } else if (op.kind === 'rule') {
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pad, y + 9);
      ctx.lineTo(W - pad, y + 9);
      ctx.stroke();
      ctx.setLineDash([]);
      y += 18;
    } else if (op.kind === 'text') {
      setFont(ctx, op.size, op.weight);
      ctx.textAlign = op.align;
      ctx.fillText(op.text, op.align === 'center' ? W / 2 : pad, y + Math.round(op.size * 1.02));
      ctx.textAlign = 'left';
      y += lineH(op.size);
    } else {
      setFont(ctx, op.size, op.weight);
      op.left.forEach((line, i) => ctx.fillText(line, pad, y + lineH(op.size) * i + Math.round(op.size * 1.02)));
      ctx.textAlign = 'right';
      ctx.fillText(op.right, W - pad, y + Math.round(op.size * 1.02));
      ctx.textAlign = 'left';
      y += lineH(op.size) * op.left.length;
    }
  }

  toBlackAndWhite(canvas);
  return { canvas, widthMm, heightMm: Math.ceil(H / 8) };
}

// ---------------------------------------------------------------- Test label

/** A label that shows whether the size and position are set right. */
export function drawTestLabel(widthMm: number, heightMm: number): HTMLCanvasElement {
  const W = mmToDots(printableWidthMm(widthMm));
  const H = mmToDots(heightMm);
  const { canvas, ctx } = newCanvas(W, H);
  ctx.lineWidth = 3;
  ctx.strokeRect(5.5, 5.5, W - 11, H - 11);
  const base = Math.min(W / 400, H / 240);
  const blocks: Block[] = [
    { lines: [BRAND.name], size: Math.round(34 * base), weight: 'bold', gap: 4 },
    { lines: ['Test label'], size: Math.round(24 * base), weight: 'normal', gap: 4 },
    { lines: [`${widthMm} × ${heightMm} mm`], size: Math.round(24 * base), weight: 'bold', gap: 0 },
  ];
  drawBlocks(ctx, blocks, 0, Math.max(8, Math.floor((H - blocksHeight(blocks)) / 2)), W, 'center');
  return toBlackAndWhite(canvas);
}

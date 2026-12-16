import {
  PDFDocument,
  StandardFonts,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  moveTo,
  appendBezierCurve,
  closePath,
  clip,
  endPath,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { getPaper } from './paper';

// ---------------------------------------------------------------------------
// Sizes
// ---------------------------------------------------------------------------

/** How a piece of artwork is placed on the button. */
export type ArtworkFit =
  /** Art fills the whole cut circle; the outer ring wraps around the edge. */
  | 'cut'
  /** Art fills only the visible front; the wrap-around ring is filled separately. */
  | 'face';

/** What goes in the wrap-around ring when art is fitted to the front face. */
export type WrapFill = 'white' | 'color' | 'extend';

export const BUTTON_PRESETS = [1, 1.25, 1.5, 2.25, 3] as const;

// The paper circle you cut is larger than the button's front face, because the
// outer ring wraps around the edge of the shell. Typical cut diameters per
// button size (they vary slightly by machine brand, so the value stays editable).
const CUT_SIZES: Record<string, number> = {
  '1': 1.313,
  '1.25': 1.629,
  '1.5': 1.837,
  '2.25': 2.629,
  '3': 3.469,
};

export function suggestCutSize(faceSize: number): number {
  return CUT_SIZES[faceSize.toString()] ?? Math.round((faceSize + 0.375) * 1000) / 1000;
}

export const BLEED_INCHES = 0.125;
/** Keep text this far inside the front edge, where the face starts to curve. */
export const SAFE_ZONE_INSET_INCHES = 0.125;

const PTS_PER_INCH = 72;
const SHEET_MARGIN = 36; // 0.5"
const BUTTON_GAP = 18; // 0.25" between neighbouring buttons
const MAX_ART_DPI = 600; // higher adds file size without visible benefit

/** Diameter of the printed artwork circle: the cut circle plus optional bleed. */
export function artDiameterInches(cutSize: number, bleed: boolean): number {
  return cutSize + (bleed ? BLEED_INCHES * 2 : 0);
}

// ---------------------------------------------------------------------------
// Sheet layout
// ---------------------------------------------------------------------------

export interface Point {
  x: number;
  y: number;
}

export interface SheetLayout {
  /** Button centres on one page, in PDF points (origin bottom-left). */
  centers: Point[];
  staggered: boolean;
}

function gridLayout(paperW: number, paperH: number, diameter: number): Point[] {
  const pitch = diameter + BUTTON_GAP;
  const usableW = paperW - SHEET_MARGIN * 2;
  const usableH = paperH - SHEET_MARGIN * 2;
  const cols = Math.max(1, Math.floor((usableW + BUTTON_GAP) / pitch));
  const rows = Math.max(1, Math.floor((usableH + BUTTON_GAP) / pitch));

  const blockW = cols * diameter + (cols - 1) * BUTTON_GAP;
  const left = SHEET_MARGIN + Math.max(0, (usableW - blockW) / 2);
  const top = paperH - SHEET_MARGIN;

  const centers: Point[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      centers.push({
        x: left + diameter / 2 + c * pitch,
        y: top - diameter / 2 - r * pitch,
      });
    }
  }
  return centers;
}

/** Honeycomb packing: every other row shifted by half a button and tucked in closer. */
function staggeredLayout(paperW: number, paperH: number, diameter: number): Point[] {
  const pitch = diameter + BUTTON_GAP;
  const rowStep = pitch * Math.sqrt(3) / 2;
  const usableW = paperW - SHEET_MARGIN * 2;
  const usableH = paperH - SHEET_MARGIN * 2;
  if (usableW < diameter || usableH < diameter) return [];

  const rows = Math.floor((usableH - diameter) / rowStep) + 1;
  const evenCols = Math.floor((usableW - diameter) / pitch) + 1;
  const oddCols = Math.max(0, Math.floor((usableW - diameter - pitch / 2) / pitch) + 1);

  const evenSpan = (evenCols - 1) * pitch;
  const oddSpan = rows > 1 && oddCols > 0 ? pitch / 2 + (oddCols - 1) * pitch : 0;
  const blockW = Math.max(evenSpan, oddSpan) + diameter;
  const left = SHEET_MARGIN + (usableW - blockW) / 2;
  const top = paperH - SHEET_MARGIN;

  const centers: Point[] = [];
  for (let r = 0; r < rows; r++) {
    const isOdd = r % 2 === 1;
    const count = isOdd ? oddCols : evenCols;
    const offset = isOdd ? pitch / 2 : 0;
    for (let c = 0; c < count; c++) {
      centers.push({
        x: left + diameter / 2 + offset + c * pitch,
        y: top - diameter / 2 - r * rowStep,
      });
    }
  }
  return centers;
}

/**
 * Positions for one page of buttons. With tight packing, staggered rows are
 * used only when they actually fit more buttons than a plain grid.
 */
export function computeSheetLayout(paperSize: string, diameterPts: number, tightPacking: boolean): SheetLayout {
  const paper = getPaper(paperSize);
  const grid = gridLayout(paper.width, paper.height, diameterPts);
  if (tightPacking) {
    const staggered = staggeredLayout(paper.width, paper.height, diameterPts);
    if (staggered.length > grid.length) return { centers: staggered, staggered: true };
  }
  return { centers: grid, staggered: false };
}

// ---------------------------------------------------------------------------
// Artwork preparation (browser canvas)
// ---------------------------------------------------------------------------

export interface ArtOptions {
  fit: ArtworkFit;
  faceSize: number;
  cutSize: number;
  bleed: boolean;
  wrapFill: WrapFill;
  wrapColor: string;
}

// Prepared JPEGs per file and settings, so live-preview updates stay fast.
// Keyed weakly by File, so entries go away once an image is removed.
const artCache = new WeakMap<File, Map<string, Promise<Uint8Array>>>();

/**
 * Returns a square JPEG covering the whole printed circle (cut + bleed) for
 * one piece of artwork.
 */
export function getButtonArt(file: File, opts: ArtOptions): Promise<Uint8Array> {
  const diameter = artDiameterInches(opts.cutSize, opts.bleed);
  const key = opts.fit === 'cut'
    ? `cut|${diameter}`
    : `face|${diameter}|${opts.faceSize}|${opts.wrapFill}|${opts.wrapFill === 'color' ? opts.wrapColor : ''}`;

  let perFile = artCache.get(file);
  if (!perFile) {
    perFile = new Map();
    artCache.set(file, perFile);
  }
  let art = perFile.get(key);
  if (!art) {
    art = renderArt(file, opts);
    perFile.set(key, art);
    art.catch(() => perFile.delete(key));
  }
  return art;
}

function makeCanvas(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not supported in this browser');
  return { canvas, ctx };
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0; // free the backing store right away
      canvas.height = 0;
      if (!blob) return reject(new Error('Could not encode image'));
      blob.arrayBuffer().then(buf => resolve(new Uint8Array(buf))).catch(reject);
    }, 'image/jpeg', 0.95);
  });
}

async function renderArt(file: File, opts: ArtOptions): Promise<Uint8Array> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();

    // Centre-crop the source to a square
    const srcSize = Math.min(img.naturalWidth, img.naturalHeight);
    if (!srcSize) throw new Error('Image has no size');
    const sx = (img.naturalWidth - srcSize) / 2;
    const sy = (img.naturalHeight - srcSize) / 2;

    const diameter = artDiameterInches(opts.cutSize, opts.bleed);
    const maxPx = Math.round(diameter * MAX_ART_DPI);

    if (opts.fit === 'cut') {
      // The square picture always spans exactly the cut circle, so turning
      // bleed on or off never changes how the picture is framed. Bleed is an
      // extra border made by stretching the picture's outer edge.
      const cutPx = Math.max(1, Math.min(srcSize, Math.round(opts.cutSize * MAX_ART_DPI)));
      const bleedPx = opts.bleed ? Math.max(1, Math.round(cutPx * BLEED_INCHES / opts.cutSize)) : 0;
      const n = cutPx + bleedPx * 2;
      const { canvas, ctx } = makeCanvas(n);
      ctx.fillStyle = '#ffffff'; // JPEG has no transparency
      ctx.fillRect(0, 0, n, n);
      ctx.drawImage(img, sx, sy, srcSize, srcSize, bleedPx, bleedPx, cutPx, cutPx);
      if (bleedPx > 0) extendSquareEdges(ctx, canvas, bleedPx, cutPx);
      return canvasToJpeg(canvas);
    }

    // Fit to the front face: the whole square picture is placed at the face
    // size, centred. The art keeps its full resolution across the face.
    const n = Math.max(1, Math.min(maxPx, Math.round(srcSize * diameter / opts.faceSize)));
    const facePx = Math.max(1, Math.round(n * opts.faceSize / diameter));

    // Keeps transparency, so transparent corners (e.g. a circle design saved
    // as PNG) show the wrap fill instead of white
    const face = makeCanvas(facePx);
    face.ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, facePx, facePx);

    const { canvas, ctx } = makeCanvas(n);
    ctx.fillStyle = opts.wrapFill === 'color' ? opts.wrapColor : '#ffffff';
    ctx.fillRect(0, 0, n, n);
    if (opts.wrapFill === 'extend') {
      extendEdge(ctx, face.canvas, n);
    }

    const offset = (n - facePx) / 2;
    ctx.drawImage(face.canvas, offset, offset);

    face.canvas.width = 0;
    face.canvas.height = 0;
    return canvasToJpeg(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Fills a border of `pad` pixels around a `size` square (drawn at pad,pad)
 * by stretching its outermost rows/columns outwards.
 */
function extendSquareEdges(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, pad: number, size: number) {
  const far = pad + size - 1; // last row/column of the picture
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // Sides
  ctx.drawImage(canvas, pad, pad, size, 1, pad, 0, size, pad); // top
  ctx.drawImage(canvas, pad, far, size, 1, pad, far + 1, size, pad); // bottom
  ctx.drawImage(canvas, pad, pad, 1, size, 0, pad, pad, size); // left
  ctx.drawImage(canvas, far, pad, 1, size, far + 1, pad, pad, size); // right
  // Corners
  ctx.drawImage(canvas, pad, pad, 1, 1, 0, 0, pad, pad);
  ctx.drawImage(canvas, far, pad, 1, 1, far + 1, 0, pad, pad);
  ctx.drawImage(canvas, pad, far, 1, 1, 0, far + 1, pad, pad);
  ctx.drawImage(canvas, far, far, 1, 1, far + 1, far + 1, pad, pad);
  ctx.restore();
}

/**
 * Fills the wrap-around ring by stretching the colours at the edge of the
 * front face straight outwards, so a border colour continues around the side.
 */
function extendEdge(ctx: CanvasRenderingContext2D, face: HTMLCanvasElement, n: number) {
  const f = face.width;
  const faceCtx = face.getContext('2d');
  if (!faceCtx) return;
  const src = faceCtx.getImageData(0, 0, f, f).data;
  const out = ctx.createImageData(n, n);
  const dst = out.data;

  const center = n / 2;
  const faceCenter = f / 2;
  // Sample slightly inside the edge to skip anti-aliased pixels
  const sampleR = Math.max(0, faceCenter - Math.max(2, f * 0.01));

  for (let y = 0; y < n; y++) {
    const dy = y + 0.5 - center;
    for (let x = 0; x < n; x++) {
      const dx = x + 0.5 - center;
      const r = Math.hypot(dx, dy);
      let fx: number;
      let fy: number;
      if (r <= sampleR) {
        fx = faceCenter + dx;
        fy = faceCenter + dy;
      } else {
        fx = faceCenter + (dx / r) * sampleR;
        fy = faceCenter + (dy / r) * sampleR;
      }
      const ix = Math.min(f - 1, Math.max(0, Math.floor(fx)));
      const iy = Math.min(f - 1, Math.max(0, Math.floor(fy)));
      const si = (iy * f + ix) * 4;
      const di = (y * n + x) * 4;
      // Blend transparent pixels onto white
      const a = src[si + 3] / 255;
      dst[di] = src[si] * a + 255 * (1 - a);
      dst[di + 1] = src[si + 1] * a + 255 * (1 - a);
      dst[di + 2] = src[si + 2] * a + 255 * (1 - a);
      dst[di + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
}

// ---------------------------------------------------------------------------
// PDF sheet
// ---------------------------------------------------------------------------

export interface SheetItem {
  file: File;
  copies: number;
  fit: ArtworkFit;
}

export interface SheetOptions {
  paperSize: string;
  faceSize: number;
  cutSize: number;
  bleed: boolean;
  wrapFill: WrapFill;
  wrapColor: string;
  tightPacking: boolean;
  cutLine: boolean;
  /** Prints a 1-inch ruler in the bottom margin to check the print scale. */
  scaleCheck: boolean;
  /** Dashed circle showing the visible front. Meant for on-screen preview only. */
  faceGuide: boolean;
}

/** Restricts drawing to a circle until popGraphicsState() is pushed. */
function pushCircleClip(page: PDFPage, cx: number, cy: number, r: number) {
  const k = 0.5522847498 * r; // Bezier approximation of a quarter circle
  page.pushOperators(
    pushGraphicsState(),
    moveTo(cx + r, cy),
    appendBezierCurve(cx + r, cy + k, cx + k, cy + r, cx, cy + r),
    appendBezierCurve(cx - k, cy + r, cx - r, cy + k, cx - r, cy),
    appendBezierCurve(cx - r, cy - k, cx - k, cy - r, cx, cy - r),
    appendBezierCurve(cx + k, cy - r, cx + r, cy - k, cx + r, cy),
    closePath(),
    clip(),
    endPath(),
  );
}

function drawScaleCheck(page: PDFPage, font: PDFFont) {
  const x0 = SHEET_MARGIN;
  const y = 26;
  const black = rgb(0, 0, 0);
  page.drawLine({ start: { x: x0, y }, end: { x: x0 + PTS_PER_INCH, y }, thickness: 0.75, color: black });
  // Tick marks every 1/4"
  for (let i = 0; i <= 4; i++) {
    const x = x0 + i * (PTS_PER_INCH / 4);
    const h = i % 4 === 0 ? 4 : 2;
    page.drawLine({ start: { x, y: y - h }, end: { x, y: y + h }, thickness: 0.75, color: black });
  }
  page.drawText('Scale check: this line should measure exactly 1 inch. If it doesn\'t, print at 100% / "Actual size".', {
    x: x0 + PTS_PER_INCH + 8,
    y: y - 2.5,
    size: 7,
    font,
    color: rgb(0.35, 0.35, 0.35),
  });
}

export async function generateButtonSheet(items: SheetItem[], o: SheetOptions): Promise<Uint8Array | null> {
  const total = items.reduce((sum, item) => sum + item.copies, 0);
  if (total === 0) return null;

  const pdf = await PDFDocument.create();
  const paper = getPaper(o.paperSize);
  const facePts = o.faceSize * PTS_PER_INCH;
  const cutPts = Math.max(o.cutSize, o.faceSize) * PTS_PER_INCH;
  const artPts = artDiameterInches(o.cutSize, o.bleed) * PTS_PER_INCH;
  const { centers, staggered } = computeSheetLayout(o.paperSize, artPts, o.tightPacking);
  const font = o.scaleCheck ? await pdf.embedFont(StandardFonts.Helvetica) : null;

  let page: PDFPage | null = null;
  let slot = 0;
  const embedded = new Map<Uint8Array, PDFImage>();

  for (const item of items) {
    if (item.copies <= 0) continue;
    const bytes = await getButtonArt(item.file, {
      fit: item.fit,
      faceSize: o.faceSize,
      cutSize: o.cutSize,
      bleed: o.bleed,
      wrapFill: o.wrapFill,
      wrapColor: o.wrapColor,
    });
    let image = embedded.get(bytes);
    if (!image) {
      image = await pdf.embedJpg(bytes);
      embedded.set(bytes, image);
    }

    for (let i = 0; i < item.copies; i++) {
      if (!page || slot >= centers.length) {
        page = pdf.addPage([paper.width, paper.height]);
        if (font) drawScaleCheck(page, font);
        slot = 0;
      }
      const { x, y } = centers[slot++];

      const imageBox = { x: x - artPts / 2, y: y - artPts / 2, width: artPts, height: artPts };
      if (staggered) {
        // Staggered rows sit closer together, so the square corners would
        // cover the neighbouring buttons: trim each picture to its circle.
        pushCircleClip(page, x, y, artPts / 2);
        page.drawImage(image, imageBox);
        page.pushOperators(popGraphicsState());
      } else {
        page.drawImage(image, imageBox);
      }

      if (o.faceGuide) {
        page.drawCircle({
          x, y,
          size: facePts / 2,
          borderWidth: 1,
          borderColor: rgb(1, 0, 0.6),
          borderDashArray: [4, 3],
        });
      }

      if (o.cutLine) {
        // Black + white double stroke stays visible on any background
        page.drawCircle({ x, y, size: cutPts / 2, borderWidth: 2, borderColor: rgb(0, 0, 0) });
        page.drawCircle({ x, y, size: cutPts / 2 - 1, borderWidth: 1, borderColor: rgb(1, 1, 1) });
      }
    }
  }

  return pdf.save();
}

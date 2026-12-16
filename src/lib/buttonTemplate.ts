import { SAFE_ZONE_INSET_INCHES, artDiameterInches } from './buttons';

export const TEMPLATE_DPI = 300;

/** Width/height in pixels of the template at TEMPLATE_DPI. */
export function templateSizePx(cutSize: number): number {
  return Math.round(artDiameterInches(cutSize, true) * TEMPLATE_DPI);
}

/**
 * A design template the size of one button's artwork (cut circle + bleed),
 * with transparent background. Colours match the app: black = cut line,
 * dashed pink = visible front, dotted green = safe zone for text.
 */
export function buildTemplateSvg(faceSize: number, cutSize: number): string {
  const dpi = TEMPLATE_DPI;
  const sizeIn = artDiameterInches(cutSize, true);
  const s = templateSizePx(cutSize);
  const c = s / 2;
  const rCut = (cutSize / 2) * dpi;
  const rFace = (faceSize / 2) * dpi;
  const rSafe = Math.max(0, faceSize / 2 - SAFE_ZONE_INSET_INCHES) * dpi;
  const rBleed = c; // the template square's edge
  const stroke = Math.max(2, Math.round(dpi * 0.01));
  const fontSize = Math.round(dpi * 0.05);
  const cross = dpi * 0.06;

  // Each label sits centred in the band just inside its circle
  const labelY = (outer: number, inner: number) => c - (outer + inner) / 2 + fontSize * 0.35;
  const label = (text: string, y: number, color: string) =>
    `<text x="${c}" y="${y.toFixed(1)}" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" text-anchor="middle">${text}</text>`;

  const fmt = (n: number) => `${Number(n.toFixed(3))}&quot;`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${sizeIn}in" height="${sizeIn}in" viewBox="0 0 ${s} ${s}">
  <title>${faceSize}" button template (cut ${cutSize}")</title>
  <!-- Bleed edge: extend background colour all the way to here -->
  <rect x="${stroke / 2}" y="${stroke / 2}" width="${s - stroke}" height="${s - stroke}" fill="none" stroke="#9ca3af" stroke-width="${stroke}" stroke-dasharray="${stroke * 3} ${stroke * 3}"/>
  <!-- Cut line -->
  <circle cx="${c}" cy="${c}" r="${rCut}" fill="none" stroke="#000000" stroke-width="${stroke}"/>
  <!-- Visible front of the button -->
  <circle cx="${c}" cy="${c}" r="${rFace}" fill="none" stroke="#ff0099" stroke-width="${stroke}" stroke-dasharray="${stroke * 4} ${stroke * 3}"/>
  <!-- Safe zone for text and important details -->
  <circle cx="${c}" cy="${c}" r="${rSafe}" fill="none" stroke="#00a651" stroke-width="${stroke}" stroke-dasharray="${stroke} ${stroke * 2}"/>
  <line x1="${c - cross}" y1="${c}" x2="${c + cross}" y2="${c}" stroke="#9ca3af" stroke-width="${stroke / 2}"/>
  <line x1="${c}" y1="${c - cross}" x2="${c}" y2="${c + cross}" stroke="#9ca3af" stroke-width="${stroke / 2}"/>
  ${label(`BLEED ${fmt(sizeIn)}`, labelY(rBleed, rCut), '#6b7280')}
  ${label(`CUT LINE ${fmt(cutSize)}`, labelY(rCut, rFace), '#000000')}
  ${label(`FRONT ${fmt(faceSize)}`, labelY(rFace, rSafe), '#ff0099')}
  ${label('KEEP TEXT INSIDE', c - rSafe + fontSize * 1.4, '#00a651')}
</svg>
`;
}

/** Renders the SVG template to a transparent PNG tagged as 300 DPI. */
export async function buildTemplatePng(faceSize: number, cutSize: number): Promise<Blob> {
  const svg = buildTemplateSvg(faceSize, cutSize);
  const size = templateSizePx(cutSize);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not supported in this browser');
    ctx.drawImage(img, 0, 0, size, size);
    const png = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not encode PNG'))), 'image/png'),
    );
    return withPngDpi(png, TEMPLATE_DPI);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// --- PNG DPI tag -----------------------------------------------------------
// Canvas PNGs carry no physical size, so design apps open them at 72/96 DPI.
// Adding a pHYs chunk makes them open at the real print size.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function withPngDpi(png: Blob, dpi: number): Promise<Blob> {
  const bytes = new Uint8Array(await png.arrayBuffer());
  const IHDR_END = 8 + 4 + 4 + 13 + 4; // signature + IHDR (length, type, data, crc)
  const pixelsPerMeter = Math.round(dpi / 0.0254);

  const chunk = new Uint8Array(4 + 4 + 9 + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, pixelsPerMeter);
  view.setUint32(12, pixelsPerMeter);
  chunk[16] = 1; // unit: metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));

  return new Blob(
    [bytes.subarray(0, IHDR_END), chunk, bytes.subarray(IHDR_END)],
    { type: 'image/png' },
  );
}

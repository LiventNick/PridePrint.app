// Paper sizes in PDF points (72 points = 1 inch), portrait orientation.
export const PAPER_SIZES = {
  Letter: { width: 612, height: 792, name: 'Letter (8.5" x 11")' },
  Legal: { width: 612, height: 1008, name: 'Legal (8.5" x 14")' },
  A4: { width: 595.28, height: 841.89, name: 'A4 (210 x 297mm)' },
} as const;

export type PaperSize = keyof typeof PAPER_SIZES;

/** Looks up a paper size, falling back to Letter for unknown keys (e.g. stale saved settings). */
export function getPaper(size: string) {
  return PAPER_SIZES[size as PaperSize] ?? PAPER_SIZES.Letter;
}

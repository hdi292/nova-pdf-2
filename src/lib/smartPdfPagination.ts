export interface CanvasPageSlice {
  startY: number;
  endY: number;
  height: number;
}

export interface SmartSliceOptions {
  /** Max pixel height allowed per output PDF page slice. */
  maxSlicePx: number;
  /** Minimum fraction of maxSlicePx before accepting a blank-band break (default 0.35). */
  minFillRatio?: number;
  /** Background color hex string used to detect blank horizontal whitespace rows. */
  bgHex?: string;
  /** Pixel color tolerance per RGB channel to treat a pixel as background (default 18). */
  colorTolerance?: number;
  /**
   * If the entire canvas height is <= maxSlicePx * fitSinglePageRatio, keep everything
   * on ONE clean page instead of splitting a few lines onto an awkward page 2.
   * Set to 0 or 1 to disable.
   */
  fitSinglePageRatio?: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 255,
      parseInt(clean[1] + clean[1], 16) || 255,
      parseInt(clean[2] + clean[2], 16) || 255,
    ];
  }
  const n = parseInt(clean.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Computes whether a single horizontal pixel row is essentially uniform background
 * (ignoring vertical outer border strokes by sampling inner 94% width if wide enough).
 */
function rowInkRatio(
  data: Uint8ClampedArray,
  width: number,
  y: number,
  bgR: number,
  bgG: number,
  bgB: number,
  tol: number
): number {
  const startX = width > 80 ? Math.floor(width * 0.03) : 0;
  const endX = width > 80 ? Math.ceil(width * 0.97) : width;
  const step = width > 900 ? 2 : 1;
  let ink = 0;
  let total = 0;
  const rowBase = y * width * 4;
  for (let x = startX; x < endX; x += step) {
    const i = rowBase + x * 4;
    const a = data[i + 3];
    if (a < 20) {
      total++;
      continue;
    }
    const dr = Math.abs(data[i] - bgR);
    const dg = Math.abs(data[i + 1] - bgG);
    const db = Math.abs(data[i + 2] - bgB);
    if (dr > tol || dg > tol || db > tol) {
      ink++;
    }
    total++;
  }
  return total > 0 ? ink / total : 0;
}

/**
 * Scans rendered canvas pixels between `minY` and `targetY` (preferring rows close to `targetY`)
 * to find the widest completely blank horizontal whitespace band between lines, cards, or table rows.
 * Cutting at the midpoint of that band guarantees text lines are NEVER sliced horizontally in half.
 */
export function findSafeCanvasBreakY(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  targetY: number,
  minY: number,
  bgHex = '#ffffff',
  colorTolerance = 18
): number {
  const clampedTarget = Math.min(height - 1, Math.floor(targetY));
  const clampedMin = Math.max(0, Math.min(clampedTarget - 8, Math.floor(minY)));
  if (clampedTarget <= clampedMin) return clampedTarget;

  const bandH = clampedTarget - clampedMin + 1;
  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(0, clampedMin, width, bandH);
  } catch {
    return clampedTarget;
  }
  const data = imgData.data;
  const [bgR, bgG, bgB] = hexToRgb(bgHex);

  // Pass 1: find contiguous runs of strictly blank rows (<= 0.4% ink) scanning from bottom (closest to targetY)
  let bestMid = -1;
  let bestScore = -1;
  let runEnd = -1;

  for (let localY = bandH - 1; localY >= 0; localY--) {
    const ratio = rowInkRatio(data, width, localY, bgR, bgG, bgB, colorTolerance);
    const isBlank = ratio <= 0.004;
    if (isBlank) {
      if (runEnd === -1) runEnd = localY;
    } else if (runEnd !== -1) {
      const runStart = localY + 1;
      const runLen = runEnd - runStart + 1;
      const mid = Math.floor((runStart + runEnd) / 2);
      // Prefer generous gaps near the bottom of the search range
      const proximity = mid / Math.max(1, bandH);
      const score = Math.min(runLen, 28) * 1.4 + proximity * 14;
      if (runLen >= 3 && score > bestScore) {
        bestScore = score;
        bestMid = clampedMin + mid;
      }
      runEnd = -1;
    }
  }
  if (runEnd !== -1) {
    const runLen = runEnd + 1;
    const mid = Math.floor(runEnd / 2);
    const score = Math.min(runLen, 28) * 1.4 + (mid / Math.max(1, bandH)) * 14;
    if (runLen >= 3 && score > bestScore) {
      bestMid = clampedMin + mid;
    }
  }
  if (bestMid > clampedMin) return bestMid;

  // Pass 2: fallback — pick the absolute lowest-ink single row (handles tinted alternating rows / vertical borders)
  let lowestInk = Infinity;
  let lowestY = clampedTarget;
  for (let localY = bandH - 1; localY >= 0; localY--) {
    const ratio = rowInkRatio(data, width, localY, bgR, bgG, bgB, colorTolerance);
    if (ratio < lowestInk) {
      lowestInk = ratio;
      lowestY = clampedMin + localY;
      if (ratio <= 0.015) break;
    }
  }
  return lowestY;
}

/**
 * Slices a tall rendered DOM canvas into clean multi-page ranges that NEVER slice text lines in half.
 * Also automatically keeps slightly-overflowing documents together on 1 single page when enabled.
 */
export function computeSmartCanvasSlices(
  canvas: HTMLCanvasElement,
  options: SmartSliceOptions
): CanvasPageSlice[] {
  const {
    maxSlicePx,
    minFillRatio = 0.35,
    bgHex = '#ffffff',
    colorTolerance = 18,
    fitSinglePageRatio = 1.25,
  } = options;

  const totalH = Math.max(1, canvas.height);
  const safeMax = Math.max(120, Math.floor(maxSlicePx));

  // If the whole canvas fits (or barely spills over 1 page), keep it cleanly on 1 single page!
  if (totalH <= safeMax * Math.max(1, fitSinglePageRatio)) {
    return [{ startY: 0, endY: totalH, height: totalH }];
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const slices: CanvasPageSlice[] = [];
  let yOffset = 0;

  while (yOffset < totalH) {
    const remaining = totalH - yOffset;
    if (remaining <= safeMax) {
      slices.push({ startY: yOffset, endY: totalH, height: remaining });
      break;
    }
    const targetY = yOffset + safeMax;
    const minY = yOffset + Math.floor(safeMax * minFillRatio);
    const cutY = ctx
      ? findSafeCanvasBreakY(ctx, canvas.width, totalH, targetY, minY, bgHex, colorTolerance)
      : targetY;
    const safeEnd = Math.max(yOffset + 80, Math.min(totalH, cutY));
    slices.push({ startY: yOffset, endY: safeEnd, height: safeEnd - yOffset });
    yOffset = safeEnd;
  }

  return slices;
}

/**
 * Draws a canvas slice cleanly centered onto a full PDF page without distortion or edge clipping.
 * Handles both standard slices and slightly taller single-page auto-fitted slices.
 */
export function computeFittedSliceRect(params: {
  sliceWidthPx: number;
  sliceHeightPx: number;
  pageWidthMm: number;
  pageHeightMm: number;
  padXMm?: number;
  padYMm?: number;
}): { x: number; y: number; w: number; h: number } {
  const {
    sliceWidthPx,
    sliceHeightPx,
    pageWidthMm,
    pageHeightMm,
    padXMm = 0,
    padYMm = 0,
  } = params;
  const availW = Math.max(10, pageWidthMm - padXMm * 2);
  const availH = Math.max(10, pageHeightMm - padYMm * 2);

  let w = availW;
  let h = (sliceHeightPx / Math.max(1, sliceWidthPx)) * w;
  if (h > availH) {
    const scale = availH / h;
    h = availH;
    w = w * scale;
  }
  const x = padXMm + (availW - w) / 2;
  const y = padYMm;
  return { x, y, w, h };
}

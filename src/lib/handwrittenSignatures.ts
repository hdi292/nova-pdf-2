export type HandwrittenCategory = 'all' | 'sharp' | 'flowing' | 'layered' | 'calligraphic';
export type SignaturePenType = 'qalam' | 'fountain' | 'ballpoint';

type TatweelMode = 'none' | 'end' | 'middle' | 'double' | 'lead' | 'heavy';
type WordLayout =
  | 'single'
  | 'nested'
  | 'overlap'
  | 'contracted'
  | 'first-initial'
  | 'cascade';
type StrokeBehavior =
  | 'blade-return'
  | 'stem-cross'
  | 'speed-slash'
  | 'dual-bar'
  | 'ruqaa-tail'
  | 'wrap-loop'
  | 'figure-exit'
  | 'upward-whip'
  | 'bridge-nested'
  | 'dense-merge'
  | 'tail-sweep'
  | 'compact-flick'
  | 'nastaliq-hairline'
  | 'cradle-arc'
  | 'reed-extend'
  | 'scribe-underline';

export interface SignatureStyleDef {
  id: string;
  label: string;
  category: Exclude<HandwrittenCategory, 'all'>;
  arabicFont: string;
  latinFont: string;
  fontWeight: number;
  italic?: boolean;
  baseSize: number;
  tiltDeg: number;
  skewXDeg: number;
  scaleX?: number;
  tatweel: TatweelMode;
  layout: WordLayout;
  stroke: StrokeBehavior;
  /** Default pen feel matching this signature style */
  defaultPen?: SignaturePenType;
  /** Relative vertical tightness for stroke width */
  strokeFactor?: number;
  /** Drop last word diacritics/dots subtlety? No, keeps real letters authentic. */
  extendStems?: number; // 0..2 real vertical stems detected in the name pixels
  /** Whether to draw authentic slight baseline drop on word endings */
  wordRise?: number;
}

export interface RenderSignatureOptions {
  name: string;
  style: SignatureStyleDef;
  color: string;
  strokeWeight?: number; // 1.6 (thin) .. 3.4 (bold)
  penType?: SignaturePenType;
  includeFlourish?: boolean;
  extraTiltDeg?: number;
  variationSeed?: number;
}

interface Point2D {
  x: number;
  y: number;
}

interface InkAnalysis {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  baselineY: number;
  midY: number;
  rightEdge: Point2D; // rightmost ink point (Arabic entry / Latin exit)
  leftEdge: Point2D; // leftmost ink point (Arabic exit / Latin entry)
  lowerLeft: Point2D; // lowest ink point in left 35% of the name
  lowerRight: Point2D; // lowest ink point in right 35% of the name
  topPeak: Point2D; // highest ink pixel
  stems: { x: number; topY: number; bottomY: number; span: number }[];
}

/** Deterministic PRNG so shuffling produces organic repeatable variations per name */
function createSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Letters that genuinely connect to the following letter on the left in Arabic script */
const ARABIC_DUAL_JOIN = new Set([
  'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ',
  'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'ي', 'ئ', 'پ', 'چ', 'گ', 'ڤ', 'ک', 'ی', 'ھ',
]);

const ARABIC_LETTER_RE = /[\u0621-\u064A\u0671-\u06D3]/;
const ARABIC_DIACRITIC_RE = /[\u064B-\u065F\u0670]/;
const HAS_ARABIC_RE = /[\u0600-\u06FF]/;

/**
 * Authentically elongates connectable Arabic letters using real tatweel (كشيدة)
 * so the name itself takes a flowing hand-signed calligraphic silhouette.
 */
function applyArabicTatweel(
  word: string,
  mode: TatweelMode,
  rng: () => number,
  extraStretch = 0
): string {
  if (mode === 'none' || !HAS_ARABIC_RE.test(word)) return word;
  const clean = word.replace(/\u0640/g, '').trim();
  const chars = Array.from(clean);

  const validSlots: number[] = [];
  for (let i = 0; i < chars.length - 1; i++) {
    const ch = chars[i];
    if (!ARABIC_DUAL_JOIN.has(ch)) continue;
    let j = i + 1;
    while (j < chars.length && ARABIC_DIACRITIC_RE.test(chars[j])) j++;
    if (j >= chars.length) continue;
    const next = chars[j];
    // Avoid stretching right before alef-lam ligature edge ugliness or non-Arabic chars
    if (!ARABIC_LETTER_RE.test(next)) continue;
    // Skip stretching right after lam before alef (creates broken لا ligature)
    if (ch === 'ل' && (next === 'ا' || next === 'أ' || next === 'إ' || next === 'آ')) continue;
    validSlots.push(i);
  }

  if (validSlots.length === 0) return clean;

  const stretchCounts = new Map<number, number>();
  const addStretch = (slotIdx: number, count: number) => {
    const c = Math.max(0, Math.min(7, count + extraStretch));
    if (c > 0) stretchCounts.set(slotIdx, c);
  };

  if (mode === 'end') {
    const slot = validSlots[validSlots.length - 1];
    addStretch(slot, 3);
  } else if (mode === 'lead') {
    addStretch(validSlots[0], 3);
  } else if (mode === 'middle') {
    const mid = validSlots[Math.floor(validSlots.length / 2)];
    addStretch(mid, 3);
  } else if (mode === 'double') {
    const first = validSlots[0];
    const last = validSlots[validSlots.length - 1];
    addStretch(first, 2);
    if (last !== first) addStretch(last, 3);
  } else if (mode === 'heavy') {
    const last = validSlots[validSlots.length - 1];
    const mid = validSlots[Math.floor(validSlots.length / 2)];
    addStretch(last, 4 + Math.floor(rng() * 2));
    if (mid !== last) addStretch(mid, 2);
  }

  let out = '';
  for (let i = 0; i < chars.length; i++) {
    out += chars[i];
    const count = stretchCounts.get(i);
    if (count) out += '\u0640'.repeat(count);
  }
  return out;
}

/** Smoothly sample a polyline through control points using Catmull-Rom spline */
function sampleSmoothCurve(pts: Point2D[], segmentsPerSpan = 26): Point2D[] {
  if (pts.length < 2) return pts;
  if (pts.length === 2) {
    const res: Point2D[] = [];
    for (let i = 0; i <= segmentsPerSpan; i++) {
      const t = i / segmentsPerSpan;
      res.push({
        x: pts[0].x + (pts[1].x - pts[0].x) * t,
        y: pts[0].y + (pts[1].y - pts[0].y) * t,
      });
    }
    return res;
  }

  const out: Point2D[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const steps = segmentsPerSpan;
    for (let s = 0; s < (i === pts.length - 2 ? steps + 1 : steps); s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y:
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  return out;
}

/**
 * Draw an authentic variable-width calligraphic/fountain-pen stroke directly
 * with angled reed-pen nib geometry and velocity-based pressure tapering.
 */
function drawNibStroke(
  ctx: CanvasRenderingContext2D,
  controlPoints: Point2D[],
  color: string,
  baseWidth: number,
  penType: SignaturePenType,
  opts?: {
    startTaper?: number; // 0..0.45
    endTaper?: number; // 0..0.75
    minRatio?: number;
    alpha?: number;
    rng?: () => number;
    jitter?: number;
    segments?: number;
  }
): void {
  const samples = sampleSmoothCurve(controlPoints, opts?.segments ?? 28);
  if (samples.length < 2) return;

  const startTaper = opts?.startTaper ?? 0.14;
  const endTaper = opts?.endTaper ?? 0.42;
  const minRatio = opts?.minRatio ?? 0.18;
  const jitter = opts?.jitter ?? 0.35;
  const rng = opts?.rng;

  // Pen nib ellipse angle & flatness create real handwritten calligraphic contrast
  const nibAngle =
    penType === 'qalam' ? -0.68 : penType === 'fountain' ? -0.45 : -0.15;
  const nibFlatness =
    penType === 'qalam' ? 0.38 : penType === 'fountain' ? 0.62 : 0.92;
  const widthScale =
    penType === 'qalam' ? 1.18 : penType === 'fountain' ? 1.0 : 0.8;

  const cosA = Math.cos(nibAngle);
  const sinA = Math.sin(nibAngle);

  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = opts?.alpha ?? 1;

  let prevX = samples[0].x;
  let prevY = samples[0].y;
  let prevR = baseWidth * widthScale * minRatio * 0.5;

  for (let i = 0; i < samples.length; i++) {
    const t = i / (samples.length - 1);
    let px = samples[i].x;
    let py = samples[i].y;

    if (rng && i > 0 && i < samples.length - 1 && jitter > 0) {
      px += (rng() - 0.5) * jitter;
      py += (rng() - 0.5) * jitter;
    }

    // Compute smooth direction tangent for calligraphic nib modulation
    const pPrev = samples[Math.max(0, i - 1)];
    const pNext = samples[Math.min(samples.length - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;

    // Cross-product with nib axis gives authentic thick downstrokes & crisp hairlines
    const cross = Math.abs(tx * sinA - ty * cosA);
    const nibFactor = nibFlatness + (1 - nibFlatness) * cross;

    // Pressure envelope (quick attack, natural body, sharp velocity exit flick)
    let pressure = 1;
    if (t < startTaper && startTaper > 0) {
      pressure = minRatio + (1 - minRatio) * Math.sin((t / startTaper) * (Math.PI / 2));
    } else if (t > 1 - endTaper && endTaper > 0) {
      const u = (1 - t) / endTaper;
      pressure = minRatio + (1 - minRatio) * Math.pow(Math.max(0, u), 0.72);
    }

    const r = Math.max(0.35, baseWidth * widthScale * nibFactor * pressure * 0.52);

    // Fill sub-steps between consecutive samples to prevent dotted seams on fast curves
    const dist = Math.hypot(px - prevX, py - prevY);
    const subSteps = Math.max(1, Math.ceil(dist / Math.max(0.55, r * 0.55)));
    for (let s = 1; s <= subSteps; s++) {
      const f = s / subSteps;
      const ix = prevX + (px - prevX) * f;
      const iy = prevY + (py - prevY) * f;
      const ir = prevR + (r - prevR) * f;
      ctx.beginPath();
      ctx.ellipse(
        ix,
        iy,
        ir * (penType === 'qalam' ? 1.25 : 1.08),
        ir * (penType === 'qalam' ? 0.52 : nibFlatness * 0.92 + 0.08),
        nibAngle,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    prevX = px;
    prevY = py;
    prevR = r;
  }

  ctx.restore();
}

/**
 * Scan the actual rendered name's alpha pixels to anchor every signature stroke,
 * stem extension, return slash, and sweeping loop DIRECTLY to real ink edges!
 */
function analyzeInkCanvas(canvas: HTMLCanvasElement): InkAnalysis | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { width, height } = canvas;
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let topPeak: Point2D = { x: width / 2, y: height };

  const rowCounts = new Int32Array(height);
  const colCounts = new Int32Array(width);
  const colTop = new Int32Array(width).fill(height);
  const colBottom = new Int32Array(width).fill(-1);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOff + x * 4 + 3] > 55) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) {
          minY = y;
          topPeak = { x, y };
        }
        if (y > maxY) maxY = y;
        rowCounts[y]++;
        colCounts[x]++;
        if (y < colTop[x]) colTop[x] = y;
        if (y > colBottom[x]) colBottom[x] = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const boxW = Math.max(1, maxX - minX);
  const boxH = Math.max(1, maxY - minY);

  // Baseline = row with highest ink density in the lower 58% of the name bounding box
  let baselineY = Math.round(minY + boxH * 0.72);
  let bestRowHits = -1;
  const baseStart = Math.round(minY + boxH * 0.38);
  const baseEnd = Math.round(minY + boxH * 0.9);
  for (let y = baseStart; y <= Math.min(height - 1, baseEnd); y++) {
    if (rowCounts[y] > bestRowHits) {
      bestRowHits = rowCounts[y];
      baselineY = y;
    }
  }

  // Exact rightmost and leftmost ink contact points (averaging y inside 6px edge slice)
  const findEdgeAnchor = (fromRight: boolean): Point2D => {
    const band = Math.max(4, Math.round(boxW * 0.04));
    const xStart = fromRight ? Math.max(minX, maxX - band) : minX;
    const xEnd = fromRight ? maxX : Math.min(maxX, minX + band);
    let sumY = 0;
    let count = 0;
    let edgeX = fromRight ? maxX : minX;
    for (let x = xStart; x <= xEnd; x++) {
      for (let y = minY; y <= maxY; y++) {
        if (data[(y * width + x) * 4 + 3] > 65) {
          sumY += y;
          count++;
        }
      }
    }
    return {
      x: edgeX,
      y: count > 0 ? Math.round(sumY / count) : baselineY,
    };
  };

  // Lowest points inside left & right thirds (for authentic descending letter exits)
  const findLowerThirdAnchor = (isLeft: boolean): Point2D => {
    const xStart = isLeft ? minX : Math.round(minX + boxW * 0.65);
    const xEnd = isLeft ? Math.round(minX + boxW * 0.35) : maxX;
    let bestY = baselineY;
    let bestX = isLeft ? minX : maxX;
    for (let x = xStart; x <= xEnd; x++) {
      if (colBottom[x] > bestY) {
        bestY = colBottom[x];
        bestX = x;
      }
    }
    return { x: bestX, y: bestY };
  };

  // Detect tall real vertical ink stems (like ا ، ل ، ك ، ط ، ح ، h ، t ، l ، f) inside the user's name
  const candidates: { x: number; topY: number; bottomY: number; span: number; score: number }[] = [];
  const margin = Math.round(boxW * 0.06);
  for (let x = minX + margin; x <= maxX - margin; x++) {
    if (colCounts[x] < 10) continue;
    const span = colBottom[x] - colTop[x];
    if (span < boxH * 0.56) continue;
    const density = colCounts[x] / Math.max(1, span);
    // Genuine vertical strokes have strong vertical ink density
    if (density >= 0.42) {
      candidates.push({
        x,
        topY: colTop[x],
        bottomY: colBottom[x],
        span,
        score: span * (0.6 + density),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const stems: InkAnalysis['stems'] = [];
  const minStemGap = Math.max(18, boxW * 0.16);
  for (const c of candidates) {
    if (stems.every((s) => Math.abs(s.x - c.x) >= minStemGap)) {
      stems.push({ x: c.x, topY: c.topY, bottomY: c.bottomY, span: c.span });
      if (stems.length >= 3) break;
    }
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    width: boxW,
    height: boxH,
    baselineY,
    midY: Math.round((minY + maxY) / 2),
    rightEdge: findEdgeAnchor(true),
    leftEdge: findEdgeAnchor(false),
    lowerLeft: findLowerThirdAnchor(true),
    lowerRight: findLowerThirdAnchor(false),
    topPeak,
    stems,
  };
}

/**
 * 16 genuine signature styles crafted directly from the letters of the user's name.
 * Zero pasted clipart, zero stars, zero faded background letters!
 */
export const SIGNATURE_STYLE_DEFS: SignatureStyleDef[] = [
  // --- SHARP & INTERSECTING (inspired by the bold blue executive Arabic signature) ---
  {
    id: 'sharp-blade-return',
    label: 'السيف الحاد الممتد',
    category: 'sharp',
    arabicFont: "'Aref Ruqaa', 'Amiri', serif",
    latinFont: "'Herr Von Muellerhoff', 'Great Vibes', cursive",
    fontWeight: 700,
    baseSize: 56,
    tiltDeg: -7,
    skewXDeg: -10,
    scaleX: 0.96,
    tatweel: 'heavy',
    layout: 'single',
    stroke: 'blade-return',
    defaultPen: 'qalam',
    extendStems: 2,
    strokeFactor: 1.0,
  },
  {
    id: 'sharp-tower-cross',
    label: 'الأعمدة المتقاطعة',
    category: 'sharp',
    arabicFont: "'Aref Ruqaa', 'Lateef', serif",
    latinFont: "'Mrs Saint Delafield', 'Allura', cursive",
    fontWeight: 700,
    baseSize: 58,
    tiltDeg: -9,
    skewXDeg: -12,
    scaleX: 0.92,
    tatweel: 'end',
    layout: 'contracted',
    stroke: 'stem-cross',
    defaultPen: 'qalam',
    extendStems: 2,
    strokeFactor: 1.05,
  },
  {
    id: 'sharp-speed-slash',
    label: 'الضربة السريعة',
    category: 'sharp',
    arabicFont: "'Markazi Text', 'Aref Ruqaa', serif",
    latinFont: "'Dancing Script', cursive",
    fontWeight: 700,
    baseSize: 60,
    tiltDeg: -12,
    skewXDeg: -16,
    scaleX: 1.04,
    tatweel: 'double',
    layout: 'single',
    stroke: 'speed-slash',
    defaultPen: 'ballpoint',
    extendStems: 1,
    strokeFactor: 0.9,
  },
  {
    id: 'sharp-dual-bar',
    label: 'التوقيع الرسمي المزدوج',
    category: 'sharp',
    arabicFont: "'Katibeh', 'Amiri', serif",
    latinFont: "'Great Vibes', cursive",
    fontWeight: 400,
    baseSize: 58,
    tiltDeg: -6,
    skewXDeg: -10,
    scaleX: 0.95,
    tatweel: 'middle',
    layout: 'single',
    stroke: 'dual-bar',
    defaultPen: 'fountain',
    extendStems: 1,
    strokeFactor: 0.95,
  },

  // --- FLOWING & CONNECTED LOOPS (like classic handwritten pen signatures) ---
  {
    id: 'flow-wrap-loop',
    label: 'القوس المتصل',
    category: 'flowing',
    arabicFont: "'Aref Ruqaa', 'Amiri', serif",
    latinFont: "'Herr Von Muellerhoff', 'Allura', cursive",
    fontWeight: 700,
    baseSize: 52,
    tiltDeg: -6,
    skewXDeg: -9,
    scaleX: 0.96,
    tatweel: 'heavy',
    layout: 'single',
    stroke: 'wrap-loop',
    defaultPen: 'fountain',
    strokeFactor: 0.85,
  },
  {
    id: 'flow-ruqaa-tail',
    label: 'الرقعة المنسابة',
    category: 'flowing',
    arabicFont: "'Aref Ruqaa', 'Amiri', serif",
    latinFont: "'Allura', cursive",
    fontWeight: 700,
    baseSize: 56,
    tiltDeg: -5,
    skewXDeg: -8,
    scaleX: 1.02,
    tatweel: 'end',
    layout: 'single',
    stroke: 'ruqaa-tail',
    defaultPen: 'qalam',
    strokeFactor: 0.95,
  },
  {
    id: 'flow-figure-exit',
    label: 'الالتفاف الانسيابي',
    category: 'flowing',
    arabicFont: "'Lateef', 'Aref Ruqaa', serif",
    latinFont: "'Great Vibes', cursive",
    fontWeight: 700,
    baseSize: 64,
    tiltDeg: -7,
    skewXDeg: -11,
    scaleX: 0.98,
    tatweel: 'double',
    layout: 'single',
    stroke: 'figure-exit',
    defaultPen: 'fountain',
    strokeFactor: 0.9,
  },
  {
    id: 'flow-upward-whip',
    label: 'الانطلاقة المائلة',
    category: 'flowing',
    arabicFont: "'Amiri', Georgia, serif",
    latinFont: "'Mrs Saint Delafield', 'Dancing Script', cursive",
    fontWeight: 700,
    italic: true,
    baseSize: 56,
    tiltDeg: -10,
    skewXDeg: -14,
    scaleX: 1.0,
    tatweel: 'lead',
    layout: 'single',
    stroke: 'upward-whip',
    defaultPen: 'ballpoint',
    strokeFactor: 0.88,
  },

  // --- LAYERED & EXECUTIVE (how real CEOs/doctors fold multi-word names) ---
  {
    id: 'layer-nested',
    label: 'المتداخل التنفيذي',
    category: 'layered',
    arabicFont: "'Aref Ruqaa', 'Amiri', serif",
    latinFont: "'Allura', cursive",
    fontWeight: 700,
    baseSize: 54,
    tiltDeg: -6,
    skewXDeg: -10,
    tatweel: 'end',
    layout: 'nested',
    stroke: 'bridge-nested',
    defaultPen: 'qalam',
    strokeFactor: 0.9,
  },
  {
    id: 'layer-overlap',
    label: 'المركب المتراكب',
    category: 'layered',
    arabicFont: "'Aref Ruqaa', 'Markazi Text', serif",
    latinFont: "'Herr Von Muellerhoff', cursive",
    fontWeight: 700,
    baseSize: 52,
    tiltDeg: -8,
    skewXDeg: -12,
    tatweel: 'middle',
    layout: 'overlap',
    stroke: 'dense-merge',
    defaultPen: 'fountain',
    extendStems: 1,
    strokeFactor: 0.95,
  },
  {
    id: 'layer-cascade',
    label: 'التدرج المائل',
    category: 'layered',
    arabicFont: "'Lateef', 'Amiri', serif",
    latinFont: "'Great Vibes', cursive",
    fontWeight: 700,
    baseSize: 60,
    tiltDeg: -5,
    skewXDeg: -9,
    tatweel: 'double',
    layout: 'cascade',
    stroke: 'tail-sweep',
    defaultPen: 'qalam',
    strokeFactor: 0.92,
  },
  {
    id: 'layer-compact-mark',
    label: 'الاختصار الشخصي',
    category: 'layered',
    arabicFont: "'Aref Ruqaa', 'Amiri', serif",
    latinFont: "'Mrs Saint Delafield', 'Allura', cursive",
    fontWeight: 700,
    baseSize: 58,
    tiltDeg: -9,
    skewXDeg: -13,
    tatweel: 'heavy',
    layout: 'first-initial',
    stroke: 'compact-flick',
    defaultPen: 'qalam',
    extendStems: 2,
    strokeFactor: 1.0,
  },

  // --- CALLIGRAPHIC ARABIC MASTERY ---
  {
    id: 'cal-nastaliq',
    label: 'النستعليق الفارسي',
    category: 'calligraphic',
    arabicFont: "'Gulzar', 'Amiri', serif",
    latinFont: "'Great Vibes', cursive",
    fontWeight: 400,
    baseSize: 44,
    tiltDeg: -4,
    skewXDeg: -6,
    scaleX: 0.98,
    tatweel: 'end',
    layout: 'single',
    stroke: 'nastaliq-hairline',
    defaultPen: 'qalam',
    strokeFactor: 0.85,
  },
  {
    id: 'cal-diwani-amiri',
    label: 'النسخ الملكي الممدود',
    category: 'calligraphic',
    arabicFont: "'Amiri', Georgia, serif",
    latinFont: "'Allura', cursive",
    fontWeight: 700,
    italic: true,
    baseSize: 52,
    tiltDeg: -4,
    skewXDeg: -9,
    scaleX: 1.04,
    tatweel: 'heavy',
    layout: 'single',
    stroke: 'cradle-arc',
    defaultPen: 'fountain',
    strokeFactor: 0.92,
  },
  {
    id: 'cal-reed-qalam',
    label: 'القلم المقطوط',
    category: 'calligraphic',
    arabicFont: "'Katibeh', 'Aref Ruqaa', serif",
    latinFont: "'Dancing Script', cursive",
    fontWeight: 400,
    baseSize: 58,
    tiltDeg: -6,
    skewXDeg: -11,
    scaleX: 0.96,
    tatweel: 'double',
    layout: 'single',
    stroke: 'reed-extend',
    defaultPen: 'qalam',
    extendStems: 1,
    strokeFactor: 1.02,
  },
  {
    id: 'cal-classic-scribe',
    label: 'التوقيع الكلاسيكي',
    category: 'calligraphic',
    arabicFont: "'Scheherazade New', 'Amiri', serif",
    latinFont: "'Herr Von Muellerhoff', 'Great Vibes', cursive",
    fontWeight: 700,
    baseSize: 58,
    tiltDeg: -3,
    skewXDeg: -7,
    scaleX: 1.0,
    tatweel: 'middle',
    layout: 'single',
    stroke: 'scribe-underline',
    defaultPen: 'fountain',
    strokeFactor: 0.88,
  },
];

let fontsPromiseCache: Promise<void> | null = null;
let lastFontSample = '';

/** Load calligraphic Google Fonts once so canvas renders exact handwritten glyph shapes */
export async function ensureSignatureFontsLoaded(sampleText: string): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const key = HAS_ARABIC_RE.test(sampleText) ? 'ar' : 'en';
  if (fontsPromiseCache && lastFontSample === key) return fontsPromiseCache;
  lastFontSample = key;

  const families = [
    "700 48px 'Aref Ruqaa'",
    "400 48px 'Gulzar'",
    "italic 700 48px 'Amiri'",
    "700 48px 'Lateef'",
    "400 48px 'Katibeh'",
    "700 48px 'Markazi Text'",
    "700 48px 'Scheherazade New'",
    "400 48px 'Herr Von Muellerhoff'",
    "400 48px 'Mrs Saint Delafield'",
    "400 48px 'Great Vibes'",
    "400 48px 'Allura'",
    "700 48px 'Dancing Script'",
  ];

  const sample = sampleText.trim() || 'محمد علي Ahmed';
  fontsPromiseCache = Promise.allSettled(
    families.map((desc) => document.fonts.load(desc, sample))
  )
    .then(() => document.fonts.ready)
    .then(() => undefined)
    .catch(() => undefined);

  return fontsPromiseCache;
}

/** Build the transformed words directly from the user's actual typed name */
function prepareWords(
  rawName: string,
  style: SignatureStyleDef,
  rng: () => number,
  variationSeed: number
): { words: string[]; isRtl: boolean } {
  const cleaned = rawName.replace(/\s+/g, ' ').trim() || 'أحمد علي';
  const isRtl = HAS_ARABIC_RE.test(cleaned);
  const rawParts = cleaned.split(' ').filter(Boolean);
  const extraStretch = variationSeed === 0 ? 0 : Math.floor(rng() * 3) - 1;

  if (style.layout === 'first-initial' && rawParts.length >= 2) {
    const first = applyArabicTatweel(rawParts[0], style.tatweel, rng, extraStretch);
    const secondClean = rawParts[rawParts.length - 1].replace(/[\u064B-\u065F\u0670]/g, '');
    const secondInit = Array.from(secondClean)[0] ?? '';
    return {
      words: isRtl ? [first, secondInit] : [first, `${secondInit}.`],
      isRtl,
    };
  }

  const maxWords = style.layout === 'contracted' ? 3 : 4;
  const trimmedParts = rawParts.slice(0, maxWords);

  const styled = trimmedParts.map((part, idx) => {
    if (!isRtl) return part;
    // Stretch primary/last word gracefully; keep middle words compact & authentic
    if (trimmedParts.length === 1) {
      return applyArabicTatweel(part, style.tatweel, rng, extraStretch);
    }
    if (idx === trimmedParts.length - 1) {
      return applyArabicTatweel(part, style.tatweel === 'lead' ? 'end' : style.tatweel, rng, extraStretch);
    }
    if (idx === 0 && (style.tatweel === 'double' || style.tatweel === 'lead' || style.tatweel === 'heavy')) {
      return applyArabicTatweel(part, 'end', rng, Math.max(0, extraStretch));
    }
    return part;
  });

  return { words: styled, isRtl };
}

/**
 * Core renderer: draws the user's actual handwritten name onto an internal canvas,
 * analyzes the real inked pixel edges & vertical stems, then weaves seamless
 * variable-width reed-pen strokes directly out of those exact coordinates!
 */
function renderMasterAtScale(
  opts: RenderSignatureOptions,
  pixelScale = 1
): HTMLCanvasElement {
  const { style, color } = opts;
  const penType = opts.penType ?? style.defaultPen ?? 'qalam';
  const strokeWeight = opts.strokeWeight ?? 2.6;
  const includeFlourish = opts.includeFlourish ?? true;
  const seed = opts.variationSeed ?? 0;
  const extraTilt = opts.extraTiltDeg ?? 0;

  const fullNameRaw = opts.name.replace(/\s+/g, ' ').trim() || 'أحمد علي';
  const rng = createSeededRng(`${fullNameRaw}|${style.id}|${seed}`);

  // Logical workspace generous enough for sweeping real-pen strokes & tails
  const W = 520;
  const H = 220;

  const { words, isRtl } = prepareWords(fullNameRaw, style, rng, seed);
  const fontStack = isRtl ? style.arabicFont : style.latinFont;
  const buildFont = (sz: number) =>
    `${style.italic ? 'italic ' : ''}${style.fontWeight} ${sz}px ${fontStack}`;

  const jitterTilt = seed === 0 ? 0 : (rng() - 0.5) * 4.5;
  const totalTilt = style.tiltDeg + extraTilt + jitterTilt;
  const skewRad = (style.skewXDeg * Math.PI) / 180;

  // Adjust baseline size dynamically for long names so everything stays bold & legible
  const joinedLen = words.join(' ').replace(/\u0640/g, '').length;
  let baseFontSize = style.baseSize;
  if (!isRtl) baseFontSize = Math.round(baseFontSize * 1.12);
  if (joinedLen > 20) baseFontSize = Math.round(baseFontSize * 0.62);
  else if (joinedLen > 14) baseFontSize = Math.round(baseFontSize * 0.76);
  else if (joinedLen > 10) baseFontSize = Math.round(baseFontSize * 0.88);
  else if (words.length === 1 && joinedLen <= 4) baseFontSize = Math.round(baseFontSize * 1.16);

  const cx = W / 2;
  const cy = H * 0.49;

  const drawTextLayer = (targetCtx: CanvasRenderingContext2D) => {
    const drawStyledText = (
      text: string,
      x: number,
      y: number,
      size: number,
      tiltDeg: number,
      sx = style.scaleX ?? 1,
      alpha = 1
    ) => {
      targetCtx.save();
      targetCtx.translate(x, y);
      targetCtx.rotate((tiltDeg * Math.PI) / 180);
      targetCtx.transform(sx, 0, Math.tan(skewRad), 1, 0, 0);
      targetCtx.font = buildFont(size);
      targetCtx.direction = isRtl ? 'rtl' : 'ltr';
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      targetCtx.globalAlpha = alpha;
      targetCtx.fillStyle = color;
      targetCtx.fillText(text, 0, 0);
      if (penType === 'qalam' && style.fontWeight <= 400) {
        targetCtx.lineWidth = 0.7;
        targetCtx.strokeStyle = color;
        targetCtx.lineJoin = 'round';
        targetCtx.strokeText(text, 0, 0);
      }
      targetCtx.restore();
    };

    const dirSign = isRtl ? -1 : 1;
    if (
      words.length >= 2 &&
      (style.layout === 'nested' ||
        style.layout === 'overlap' ||
        style.layout === 'cascade' ||
        style.layout === 'first-initial')
    ) {
      const firstWord = words[0];
      const restText = words.slice(1).join(' ');

      const w1Size =
        style.layout === 'first-initial'
          ? Math.round(baseFontSize * 1.18)
          : Math.round(baseFontSize * 1.06);
      const w2Size =
        style.layout === 'first-initial'
          ? Math.round(baseFontSize * 0.92)
          : style.layout === 'nested'
          ? Math.round(baseFontSize * 0.72)
          : style.layout === 'overlap'
          ? Math.round(baseFontSize * 0.82)
          : Math.round(baseFontSize * 0.84);

      targetCtx.font = buildFont(w1Size);
      const w1W = Math.min(280, targetCtx.measureText(firstWord).width);
      targetCtx.font = buildFont(w2Size);
      const w2W = Math.min(240, targetCtx.measureText(restText).width);

      if (style.layout === 'nested') {
        drawStyledText(firstWord, cx - dirSign * (w2W * 0.14), cy - 18, w1Size, totalTilt, 0.98);
        drawStyledText(restText, cx + dirSign * (w1W * 0.16), cy + 16, w2Size, totalTilt + 3, 0.96);
      } else if (style.layout === 'overlap') {
        drawStyledText(firstWord, cx - dirSign * 22, cy - 9, w1Size, totalTilt - 2, 0.94);
        drawStyledText(restText, cx + dirSign * 28, cy + 9, w2Size, totalTilt + 4, 0.95);
      } else if (style.layout === 'cascade') {
        drawStyledText(firstWord, cx - dirSign * (w2W * 0.28), cy - 15, w1Size, totalTilt, 0.98);
        drawStyledText(restText, cx + dirSign * (w1W * 0.26), cy + 14, w2Size, totalTilt - 2, 0.98);
      } else {
        drawStyledText(firstWord, cx - dirSign * (w2W * 0.34), cy - 2, w1Size, totalTilt, 0.94);
        drawStyledText(restText, cx + dirSign * (w1W * 0.44 + 8), cy + 4, w2Size, totalTilt - 5, 0.98);
      }
    } else {
      const singleLine = words.join(' ');
      let sz = baseFontSize;
      targetCtx.font = buildFont(sz);
      let measured = targetCtx.measureText(singleLine).width;
      while (measured > 330 && sz > 26) {
        sz -= 2;
        targetCtx.font = buildFont(sz);
        measured = targetCtx.measureText(singleLine).width;
      }

      if (style.layout === 'contracted') {
        drawStyledText(singleLine, cx, cy, sz, totalTilt, 0.82);
      } else {
        drawStyledText(singleLine, cx, cy, sz, totalTilt, style.scaleX ?? 1);
      }
    }
  };

  // Fast 1× logical analysis canvas (exact pixel anchors)
  const analyzeCanvas = document.createElement('canvas');
  analyzeCanvas.width = W;
  analyzeCanvas.height = H;
  drawTextLayer(analyzeCanvas.getContext('2d')!);

  // True high-DPI output canvas (zero blurry bitmap upscaling!)
  const master = document.createElement('canvas');
  master.width = Math.round(W * pixelScale);
  master.height = Math.round(H * pixelScale);
  const ctx = master.getContext('2d')!;
  ctx.scale(pixelScale, pixelScale);
  drawTextLayer(ctx);

  if (!includeFlourish) {
    analyzeCanvas.width = 0;
    analyzeCanvas.height = 0;
    return master;
  }

  const ink = analyzeInkCanvas(analyzeCanvas);
  analyzeCanvas.width = 0;
  analyzeCanvas.height = 0;
  if (!ink) return master;

  const dirSign = isRtl ? -1 : 1;
  const basePenW = Math.max(1.8, strokeWeight * 1.32 * (style.strokeFactor ?? 1));
  const exitPt = isRtl ? ink.leftEdge : ink.rightEdge;
  const entryPt = isRtl ? ink.rightEdge : ink.leftEdge;
  const lowerExit = isRtl ? ink.lowerLeft : ink.lowerRight;
  const lowerEntry = isRtl ? ink.lowerRight : ink.lowerLeft;
  const d = dirSign;
  const span = Math.max(120, ink.width);
  const tailReach = Math.min(88, Math.max(46, span * 0.34));
  const vVar = seed === 0 ? 0 : (rng() - 0.5) * 14;
  const strokeOpts = { rng, jitter: 0.28 };

  const extendRealStems = (maxStems: number, upLen: number, downLen: number, widthRatio = 0.92) => {
    const stems = ink.stems.slice(0, maxStems);
    for (let i = 0; i < stems.length; i++) {
      const s = stems[i];
      const lean = Math.tan(((totalTilt + style.skewXDeg * 0.5) * Math.PI) / 180);
      const topX = Math.max(24, Math.min(W - 24, s.x - lean * upLen * 0.38));
      const botX = Math.max(24, Math.min(W - 24, s.x + lean * downLen * 0.35));
      drawNibStroke(
        ctx,
        [
          { x: topX, y: Math.max(16, s.topY - upLen) },
          { x: s.x, y: (s.topY + s.bottomY) / 2 },
          { x: botX, y: Math.min(H - 16, s.bottomY + downLen) },
        ],
        color,
        basePenW * widthRatio,
        penType,
        { ...strokeOpts, startTaper: 0.22, endTaper: 0.34, minRatio: 0.16 }
      );
    }
  };

  switch (style.stroke) {
    case 'blade-return': {
      extendRealStems(style.extendStems ?? 2, 24 + vVar * 0.25, 28 + Math.abs(vVar) * 0.4, 1.0);
      const y1 = Math.min(H - 36, ink.baselineY + 11);
      const y2 = Math.min(H - 22, y1 + 13);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x + d * 4, y: exitPt.y },
          { x: exitPt.x + d * (tailReach * 0.72), y: y1 + 2 },
          { x: (ink.minX + ink.maxX) / 2, y: y1 - 3 + vVar * 0.15 },
          { x: entryPt.x - d * 18, y: y1 - 7 },
        ],
        color,
        basePenW * 1.12,
        penType,
        { ...strokeOpts, startTaper: 0.08, endTaper: 0.48, minRatio: 0.14 }
      );
      drawNibStroke(
        ctx,
        [
          { x: entryPt.x - d * 14, y: y1 - 6 },
          { x: (ink.minX + ink.maxX) / 2, y: y2 - 2 },
          { x: exitPt.x + d * (tailReach * 0.92), y: y2 + 3 },
        ],
        color,
        basePenW * 0.92,
        penType,
        { ...strokeOpts, startTaper: 0.18, endTaper: 0.6, minRatio: 0.1 }
      );
      break;
    }

    case 'stem-cross': {
      extendRealStems(style.extendStems ?? 2, 30, 34, 0.98);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x + d * (tailReach * 0.8), y: ink.baselineY + 16 },
          { x: (ink.minX + ink.maxX) / 2, y: ink.baselineY + 4 + vVar * 0.2 },
          { x: entryPt.x - d * 24, y: ink.baselineY - 12 },
        ],
        color,
        basePenW * 0.96,
        penType,
        { ...strokeOpts, startTaper: 0.14, endTaper: 0.52, minRatio: 0.12 }
      );
      break;
    }

    case 'speed-slash': {
      extendRealStems(1, 18, 22, 0.78);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x + d * 2, y: exitPt.y + 4 },
          { x: exitPt.x + d * (tailReach * 0.65), y: ink.maxY + 10 },
          { x: entryPt.x - d * (tailReach * 0.45), y: ink.baselineY - 14 + vVar * 0.25 },
        ],
        color,
        basePenW * 0.9,
        penType,
        { ...strokeOpts, startTaper: 0.06, endTaper: 0.62, minRatio: 0.1 }
      );
      break;
    }

    case 'dual-bar': {
      extendRealStems(1, 18, 16, 0.85);
      const bY = Math.min(H - 30, ink.maxY + 7);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x + d * 6, y: lowerExit.y },
          { x: exitPt.x + d * 36, y: bY },
          { x: (ink.minX + ink.maxX) / 2, y: bY - 4 },
          { x: entryPt.x - d * 12, y: bY - 2 },
        ],
        color,
        basePenW * 0.95,
        penType,
        { ...strokeOpts, startTaper: 0.1, endTaper: 0.45 }
      );
      drawNibStroke(
        ctx,
        [
          { x: entryPt.x - d * 6, y: bY + 9 },
          { x: (ink.minX + ink.maxX) / 2, y: bY + 7 },
          { x: exitPt.x + d * (tailReach * 0.65), y: bY + 5 },
        ],
        color,
        basePenW * 0.62,
        penType,
        { ...strokeOpts, startTaper: 0.16, endTaper: 0.56, minRatio: 0.1 }
      );
      break;
    }

    case 'wrap-loop': {
      const topY = Math.max(18, ink.minY - 26 + vVar * 0.3);
      const botY = Math.min(H - 22, ink.maxY + 22);
      const outerEntryX = Math.max(20, Math.min(W - 20, entryPt.x - d * 34));
      const outerExitX = Math.max(20, Math.min(W - 20, exitPt.x + d * 56));
      drawNibStroke(
        ctx,
        [
          { x: entryPt.x, y: entryPt.y },
          { x: entryPt.x - d * 24, y: ink.minY - 12 },
          { x: (ink.minX + ink.maxX) / 2 - d * (span * 0.12), y: topY },
          { x: outerExitX - d * 6, y: ink.midY },
          { x: exitPt.x + d * 34, y: botY },
          { x: (ink.minX + ink.maxX) / 2, y: botY - 8 },
          { x: outerEntryX, y: ink.baselineY + 8 },
        ],
        color,
        basePenW * 0.78,
        penType,
        { ...strokeOpts, startTaper: 0.08, endTaper: 0.58, minRatio: 0.12, segments: 34 }
      );
      break;
    }

    case 'ruqaa-tail': {
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x - d * 4, y: exitPt.y },
          { x: exitPt.x + d * (tailReach * 0.45), y: exitPt.y + 10 },
          { x: (ink.minX + ink.maxX) / 2, y: Math.min(H - 22, ink.maxY + 14) },
          { x: entryPt.x - d * 18, y: Math.min(H - 26, ink.maxY + 6 + vVar * 0.25) },
        ],
        color,
        basePenW * 0.96,
        penType,
        { ...strokeOpts, startTaper: 0.05, endTaper: 0.52, minRatio: 0.14 }
      );
      break;
    }

    case 'figure-exit': {
      const lx = Math.max(20, Math.min(W - 20, exitPt.x + d * 54));
      const lyTop = Math.max(26, ink.midY - 26);
      const lyBot = Math.min(H - 24, ink.maxY + 18);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x - d * 2, y: exitPt.y },
          { x: exitPt.x + d * 32, y: lyBot },
          { x: lx, y: ink.midY + 4 },
          { x: exitPt.x + d * 18, y: lyTop },
          { x: (ink.minX + ink.maxX) / 2, y: lyBot - 4 },
          { x: entryPt.x - d * 16, y: lyBot - 10 },
        ],
        color,
        basePenW * 0.78,
        penType,
        { ...strokeOpts, startTaper: 0.06, endTaper: 0.54, minRatio: 0.12, segments: 32 }
      );
      break;
    }

    case 'upward-whip': {
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x - d * 2, y: exitPt.y },
          { x: exitPt.x + d * (tailReach * 0.45), y: exitPt.y + 8 },
          { x: exitPt.x + d * (tailReach * 0.95), y: ink.minY - 8 + vVar * 0.25 },
        ],
        color,
        basePenW * 0.85,
        penType,
        { ...strokeOpts, startTaper: 0.05, endTaper: 0.65, minRatio: 0.08 }
      );
      drawNibStroke(
        ctx,
        [
          { x: lowerEntry.x, y: lowerEntry.y + 6 },
          { x: (ink.minX + ink.maxX) / 2, y: Math.min(H - 22, ink.maxY + 10) },
          { x: lowerExit.x + d * 22, y: Math.min(H - 26, ink.maxY + 2) },
        ],
        color,
        basePenW * 0.56,
        penType,
        { ...strokeOpts, startTaper: 0.18, endTaper: 0.58, minRatio: 0.12 }
      );
      break;
    }

    case 'bridge-nested': {
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x - d * 3, y: exitPt.y },
          { x: exitPt.x + d * 38, y: Math.min(H - 24, ink.maxY + 10) },
          { x: (ink.minX + ink.maxX) / 2, y: Math.min(H - 22, ink.maxY + 14) },
          { x: entryPt.x - d * 20, y: ink.baselineY + 12 },
        ],
        color,
        basePenW * 0.92,
        penType,
        { ...strokeOpts, startTaper: 0.06, endTaper: 0.52, minRatio: 0.14 }
      );
      break;
    }

    case 'dense-merge': {
      extendRealStems(1, 20, 24, 0.95);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x - d * 2, y: lowerExit.y },
          { x: exitPt.x + d * 30, y: ink.baselineY + 14 },
          { x: (ink.minX + ink.maxX) / 2 + d * 12, y: ink.midY + 6 },
          { x: entryPt.x - d * 26, y: Math.min(H - 24, ink.maxY + 10) },
        ],
        color,
        basePenW * 0.88,
        penType,
        { ...strokeOpts, startTaper: 0.06, endTaper: 0.52, minRatio: 0.12 }
      );
      break;
    }

    case 'tail-sweep': {
      drawNibStroke(
        ctx,
        [
          { x: lowerExit.x, y: lowerExit.y + 1 },
          { x: exitPt.x + d * 34, y: Math.min(H - 26, ink.maxY + 12) },
          { x: (ink.minX + ink.maxX) / 2, y: Math.min(H - 20, ink.maxY + 16) },
          { x: entryPt.x - d * 26, y: ink.baselineY + 8 },
        ],
        color,
        basePenW * 0.88,
        penType,
        { ...strokeOpts, startTaper: 0.05, endTaper: 0.58, minRatio: 0.12 }
      );
      break;
    }

    case 'compact-flick': {
      extendRealStems(style.extendStems ?? 2, 22, 26, 0.92);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x + d * 2, y: exitPt.y + 3 },
          { x: exitPt.x + d * (tailReach * 0.7), y: ink.maxY + 12 },
          { x: entryPt.x - d * 24, y: ink.maxY - 2 },
        ],
        color,
        basePenW * 0.98,
        penType,
        { ...strokeOpts, startTaper: 0.08, endTaper: 0.56, minRatio: 0.12 }
      );
      break;
    }

    case 'nastaliq-hairline': {
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x - d * 2, y: exitPt.y + 2 },
          { x: exitPt.x + d * 42, y: Math.min(H - 24, ink.maxY + 11) },
          { x: (ink.minX + ink.maxX) / 2, y: Math.min(H - 22, ink.maxY + 12) },
          { x: entryPt.x - d * 8, y: ink.maxY + 2 },
        ],
        color,
        basePenW * 0.68,
        penType,
        { ...strokeOpts, startTaper: 0.06, endTaper: 0.66, minRatio: 0.08 }
      );
      break;
    }

    case 'cradle-arc': {
      const yArc = Math.min(H - 22, ink.maxY + 16);
      drawNibStroke(
        ctx,
        [
          { x: entryPt.x - d * 10, y: lowerEntry.y + 6 },
          { x: (ink.minX + ink.maxX) / 2, y: yArc },
          { x: exitPt.x + d * 44, y: ink.baselineY + 8 },
          { x: exitPt.x + d * 28, y: ink.minY + 14 },
        ],
        color,
        basePenW * 0.82,
        penType,
        { ...strokeOpts, startTaper: 0.18, endTaper: 0.62, minRatio: 0.1 }
      );
      break;
    }

    case 'reed-extend': {
      extendRealStems(1, 20, 20, 0.96);
      const yLine = Math.min(H - 26, ink.maxY + 8);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x - d * 4, y: lowerExit.y + 2 },
          { x: exitPt.x + d * (tailReach * 0.72), y: yLine + 2 },
          { x: entryPt.x - d * 22, y: yLine - 3 },
        ],
        color,
        basePenW * 1.06,
        penType,
        { ...strokeOpts, startTaper: 0.06, endTaper: 0.5, minRatio: 0.14 }
      );
      break;
    }

    case 'scribe-underline': {
      const yS = Math.min(H - 24, ink.maxY + 10);
      drawNibStroke(
        ctx,
        [
          { x: exitPt.x + d * 18, y: yS - 2 },
          { x: (ink.minX + ink.maxX) / 2, y: yS + 4 },
          { x: entryPt.x - d * 18, y: yS - 4 },
        ],
        color,
        basePenW * 0.8,
        penType,
        { ...strokeOpts, startTaper: 0.2, endTaper: 0.45, minRatio: 0.14 }
      );
      break;
    }
  }

  return master;
}

/** Find tight inked bounding box so previews & PDF PNGs have zero wasted empty margins */
function cropCanvasToInk(src: HTMLCanvasElement, pad = 16): HTMLCanvasElement {
  const ctx = src.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOff + x * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return src;

  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + pad * 2);

  const out = document.createElement('canvas');
  out.width = Math.max(1, sw);
  out.height = Math.max(1, sh);
  out.getContext('2d')!.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

/**
 * Render a signature crisply inside a target preview `<canvas>` (100% WYSIWYG with PDF export).
 */
export function renderSignatureToCanvas(
  target: HTMLCanvasElement,
  opts: RenderSignatureOptions,
  pixelScale = 1.5
): void {
  const master = renderMasterAtScale(opts, pixelScale);
  const cropped = cropCanvasToInk(master, Math.round(14 * pixelScale));
  master.width = 0;
  master.height = 0;

  const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const logicalW = Math.max(1, target.clientWidth || 260);
  const logicalH = Math.max(1, target.clientHeight || 110);
  target.width = Math.round(logicalW * dpr);
  target.height = Math.round(logicalH * dpr);

  const ctx = target.getContext('2d');
  if (!ctx) {
    cropped.width = 0;
    cropped.height = 0;
    return;
  }
  ctx.clearRect(0, 0, target.width, target.height);

  const padX = target.width * 0.08;
  const padY = target.height * 0.12;
  const availW = Math.max(1, target.width - padX * 2);
  const availH = Math.max(1, target.height - padY * 2);
  const scale = Math.min(availW / cropped.width, availH / cropped.height);
  const dw = cropped.width * scale;
  const dh = cropped.height * scale;
  const dx = (target.width - dw) / 2;
  const dy = (target.height - dh) / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cropped, dx, dy, dw, dh);

  cropped.width = 0;
  cropped.height = 0;
}

/**
 * Render the exact selected signature natively at true high resolution (tightly cropped,
 * transparent PNG) for razor-sharp 300+ DPI PDF embedding.
 */
export async function renderSignatureToPngBytes(
  opts: RenderSignatureOptions,
  exportScale = 2.6
): Promise<Uint8Array> {
  await ensureSignatureFontsLoaded(opts.name);

  const master = renderMasterAtScale(opts, exportScale);
  const cropped = cropCanvasToInk(master, Math.round(18 * exportScale));
  master.width = 0;
  master.height = 0;

  const blob = await new Promise<Blob>((resolve, reject) => {
    cropped.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('تعذر تصدير التوقيع كصورة PNG.'))),
      'image/png'
    );
  });
  cropped.width = 0;
  cropped.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

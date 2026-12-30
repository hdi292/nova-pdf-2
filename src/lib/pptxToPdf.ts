import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import {
  canvasToBytes,
  ensureArabicFontLoaded,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  assertSafeZipArchive,
  isSafeRasterMediaBytes,
  resolveSafeZipEntryPath,
} from '@/src/lib/sanitizeHtml';

const EMU_PER_INCH = 914400;
const EMU_PER_MM = 36000;
const EMU_PER_PT = 12700;
const MAX_PPTX_SLIDES = 250;
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

export interface PptxToPdfOptions {
  dirOverride?: 'auto' | 'rtl' | 'ltr';
  quality?: 'standard' | 'high';
  includeMaster?: boolean;
  fitSingleImage?: boolean;
  showSlideNumber?: boolean;
  onProgress?: (pct: number, label?: string) => void;
}

export interface PptxToPdfResult {
  bytes: Uint8Array;
  slideCount: number;
  aspectLabel: string;
  fallbackPages: string[];
  widthMm: number;
  heightMm: number;
}

interface ColorScheme {
  [key: string]: string;
}

interface ColorMap {
  [key: string]: string;
}

interface FillStyle {
  type: 'none' | 'solid' | 'gradient' | 'image';
  color?: string;
  alpha?: number;
  gradStops?: Array<{ pos: number; color: string; alpha: number }>;
  gradAngleDeg?: number;
  imageUrl?: string;
  tile?: boolean;
}

interface LineStyle {
  color: string;
  widthEmu: number;
  alpha: number;
  dash?: 'solid' | 'dash' | 'dot';
  hasHeadArrow?: boolean;
  hasTailArrow?: boolean;
}

interface Transform {
  x: number;
  y: number;
  w: number;
  h: number;
  rotDeg: number;
  flipH: boolean;
  flipV: boolean;
}

interface PlaceholderKey {
  type: string;
  idx: string;
}

interface PlaceholderInfo {
  xfrm?: Transform;
  txDefaults?: {
    szPt?: number;
    align?: 'l' | 'r' | 'ctr' | 'just';
    color?: string;
    bold?: boolean;
    anchor?: 't' | 'ctr' | 'b';
  };
}

interface SlideContext {
  zip: JSZip;
  rels: Map<string, { type: string; target: string }>;
  baseDir: string;
  themeColors: ColorScheme;
  colorMap: ColorMap;
  imageCache: Map<string, HTMLImageElement | null>;
  createdUrls: string[];
  placeholders: Map<string, PlaceholderInfo>;
  defaultFontRtl: string;
  defaultFontLtr: string;
}

function getLocalChildren(el: Element | Document): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const n = el.childNodes[i];
    if (n.nodeType === 1) out.push(n as Element);
  }
  return out;
}

function findChild(el: Element, localName: string): Element | null {
  for (let i = 0; i < el.childNodes.length; i++) {
    const n = el.childNodes[i];
    if (n.nodeType === 1 && (n as Element).localName === localName) {
      return n as Element;
    }
  }
  return null;
}

function findChildren(el: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const n = el.childNodes[i];
    if (n.nodeType === 1 && (n as Element).localName === localName) {
      out.push(n as Element);
    }
  }
  return out;
}

function getAttr(el: Element, name: string): string | null {
  return el.getAttribute(name) ?? el.getAttribute(`r:${name}`) ?? el.getAttribute(`a:${name}`);
}

function numAttr(el: Element | null, name: string, fallback = 0): number {
  if (!el) return fallback;
  const v = el.getAttribute(name);
  if (v === null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const n = parseInt(clean.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

const PRESET_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  gray: '#808080',
  grey: '#808080',
  ltGray: '#d3d3d3',
  dkGray: '#404040',
  darkBlue: '#00008b',
  navy: '#000080',
  teal: '#008080',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  orange: '#ffa500',
  purple: '#800080',
  brown: '#a52a2a',
};

function resolveColorNode(
  colorContainer: Element | null,
  themeColors: ColorScheme,
  colorMap: ColorMap
): { color: string; alpha: number } | null {
  if (!colorContainer) return null;

  let baseHex: string | null = null;
  let colorEl: Element | null = null;

  const srgb = findChild(colorContainer, 'srgbClr');
  const scheme = findChild(colorContainer, 'schemeClr');
  const prst = findChild(colorContainer, 'prstClr');
  const sys = findChild(colorContainer, 'sysClr');

  if (srgb) {
    baseHex = `#${srgb.getAttribute('val') || '000000'}`;
    colorEl = srgb;
  } else if (scheme) {
    const rawKey = scheme.getAttribute('val') || 'tx1';
    const mapped = colorMap[rawKey] || rawKey;
    baseHex =
      themeColors[mapped] ||
      themeColors[rawKey] ||
      (rawKey === 'bg1' || rawKey === 'lt1' ? '#ffffff' : '#0f172a');
    colorEl = scheme;
  } else if (prst) {
    const name = prst.getAttribute('val') || 'black';
    baseHex = PRESET_COLORS[name] || '#000000';
    colorEl = prst;
  } else if (sys) {
    baseHex = `#${sys.getAttribute('lastClr') || '000000'}`;
    colorEl = sys;
  }

  if (!baseHex || !colorEl) return null;

  let [r, g, b] = parseHexColor(baseHex);
  let alpha = 1;

  for (const mod of getLocalChildren(colorEl)) {
    const val = numAttr(mod, 'val', 0) / 100000;
    if (mod.localName === 'alpha') {
      alpha = Math.max(0, Math.min(1, val));
    } else if (mod.localName === 'tint') {
      r = r + (255 - r) * (1 - val);
      g = g + (255 - g) * (1 - val);
      b = b + (255 - b) * (1 - val);
    } else if (mod.localName === 'shade') {
      r = r * val;
      g = g * val;
      b = b * val;
    } else if (mod.localName === 'lumMod') {
      const [h, s, l] = rgbToHsl(r, g, b);
      [r, g, b] = hslToRgb(h, s, Math.max(0, Math.min(1, l * val)));
    } else if (mod.localName === 'lumOff') {
      const [h, s, l] = rgbToHsl(r, g, b);
      [r, g, b] = hslToRgb(h, s, Math.max(0, Math.min(1, l + val)));
    }
  }

  return { color: rgbToHex(r, g, b), alpha };
}

function rgbaCss(hex: string, alpha: number): string {
  if (alpha >= 0.999) return hex;
  const [r, g, b] = parseHexColor(hex);
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

async function parseRels(zip: JSZip, relsPath: string): Promise<Map<string, { type: string; target: string }>> {
  const map = new Map<string, { type: string; target: string }>();
  const file = zip.file(relsPath);
  if (!file) return map;
  const xmlStr = await file.async('string');
  const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
  const rels = Array.from(doc.getElementsByTagName('Relationship'));
  for (const r of rels) {
    const id = r.getAttribute('Id');
    const type = r.getAttribute('Type') || '';
    const target = r.getAttribute('Target') || '';
    if (id && target) map.set(id, { type, target });
  }
  return map;
}

function relsPathFor(partPath: string): string {
  const parts = partPath.split('/');
  const fileName = parts.pop() || '';
  const dir = parts.join('/');
  return `${dir}/_rels/${fileName}.rels`;
}

function dirOf(partPath: string): string {
  const idx = partPath.lastIndexOf('/');
  return idx >= 0 ? partPath.slice(0, idx) : '';
}

async function parseThemeColors(zip: JSZip, themePath: string): Promise<ColorScheme> {
  const defaults: ColorScheme = {
    dk1: '#000000',
    lt1: '#ffffff',
    dk2: '#1f2937',
    lt2: '#f1f5f9',
    accent1: '#0f766e',
    accent2: '#0284c7',
    accent3: '#d97706',
    accent4: '#7c3aed',
    accent5: '#059669',
    accent6: '#dc2626',
    hlink: '#0284c7',
    folHlink: '#7c3aed',
  };
  const file = zip.file(themePath);
  if (!file) return { ...defaults, tx1: defaults.dk1, bg1: defaults.lt1, tx2: defaults.dk2, bg2: defaults.lt2 };
  const doc = new DOMParser().parseFromString(await file.async('string'), 'application/xml');
  const scheme = doc.getElementsByTagNameNS('*', 'clrScheme')[0];
  if (scheme) {
    for (const child of getLocalChildren(scheme)) {
      const srgb = findChild(child, 'srgbClr');
      const sys = findChild(child, 'sysClr');
      const val = srgb?.getAttribute('val') || sys?.getAttribute('lastClr');
      if (val) {
        defaults[child.localName] = `#${val}`;
      }
    }
  }
  return {
    ...defaults,
    tx1: defaults.dk1,
    bg1: defaults.lt1,
    tx2: defaults.dk2,
    bg2: defaults.lt2,
  };
}

function parseColorMap(doc: Document | null): ColorMap {
  const base: ColorMap = {
    bg1: 'lt1',
    tx1: 'dk1',
    bg2: 'lt2',
    tx2: 'dk2',
    accent1: 'accent1',
    accent2: 'accent2',
    accent3: 'accent3',
    accent4: 'accent4',
    accent5: 'accent5',
    accent6: 'accent6',
    hlink: 'hlink',
    folHlink: 'folHlink',
  };
  if (!doc) return base;
  const cm = doc.getElementsByTagNameNS('*', 'clrMap')[0];
  if (cm) {
    for (const attr of Array.from(cm.attributes)) {
      base[attr.name] = attr.value;
    }
  }
  return base;
}

function parseTransform(xfrm: Element | null): Transform | null {
  if (!xfrm) return null;
  const off = findChild(xfrm, 'off');
  const ext = findChild(xfrm, 'ext');
  if (!off || !ext) return null;
  return {
    x: numAttr(off, 'x', 0),
    y: numAttr(off, 'y', 0),
    w: numAttr(ext, 'cx', 0),
    h: numAttr(ext, 'cy', 0),
    rotDeg: numAttr(xfrm, 'rot', 0) / 60000,
    flipH: xfrm.getAttribute('flipH') === '1' || xfrm.getAttribute('flipH') === 'true',
    flipV: xfrm.getAttribute('flipV') === '1' || xfrm.getAttribute('flipV') === 'true',
  };
}

function getPlaceholderKey(sp: Element): PlaceholderKey | null {
  const nvSpPr = findChild(sp, 'nvSpPr');
  const nvPr = nvSpPr ? findChild(nvSpPr, 'nvPr') : null;
  const ph = nvPr ? findChild(nvPr, 'ph') : null;
  if (!ph) return null;
  return {
    type: ph.getAttribute('type') || 'body',
    idx: ph.getAttribute('idx') || '',
  };
}

function phMapKey(type: string, idx: string): string {
  return idx ? `${type}#${idx}` : type;
}

function collectPlaceholders(doc: Document | null, target: Map<string, PlaceholderInfo>, themeColors: ColorScheme, colorMap: ColorMap) {
  if (!doc) return;
  const spNodes = Array.from(doc.getElementsByTagNameNS('*', 'sp'));
  for (const sp of spNodes) {
    const key = getPlaceholderKey(sp);
    if (!key) continue;
    const spPr = findChild(sp, 'spPr');
    const xfrm = spPr ? parseTransform(findChild(spPr, 'xfrm')) : null;
    const info: PlaceholderInfo = target.get(phMapKey(key.type, key.idx)) || {};
    if (xfrm && !info.xfrm) info.xfrm = xfrm;

    // Extract default text style from lstStyle
    const txBody = findChild(sp, 'txBody');
    const lstStyle = txBody ? findChild(txBody, 'lstStyle') : null;
    const bodyPr = txBody ? findChild(txBody, 'bodyPr') : null;
    const lvl1pPr = lstStyle ? findChild(lstStyle, 'lvl1pPr') : null;
    const defRPr = lvl1pPr ? findChild(lvl1pPr, 'defRPr') : null;
    if (defRPr || lvl1pPr || bodyPr) {
      info.txDefaults = info.txDefaults || {};
      if (defRPr) {
        const sz = numAttr(defRPr, 'sz', 0);
        if (sz > 0 && !info.txDefaults.szPt) info.txDefaults.szPt = sz / 100;
        const b = defRPr.getAttribute('b');
        if (b === '1' && info.txDefaults.bold === undefined) info.txDefaults.bold = true;
        const fill = findChild(defRPr, 'solidFill');
        const clr = fill ? resolveColorNode(fill, themeColors, colorMap) : null;
        if (clr && !info.txDefaults.color) info.txDefaults.color = clr.color;
      }
      if (lvl1pPr) {
        const algn = lvl1pPr.getAttribute('algn') as 'l' | 'r' | 'ctr' | 'just' | null;
        if (algn && !info.txDefaults.align) info.txDefaults.align = algn;
      }
      if (bodyPr) {
        const anch = bodyPr.getAttribute('anchor') as 't' | 'ctr' | 'b' | null;
        if (anch && !info.txDefaults.anchor) info.txDefaults.anchor = anch;
      }
    }
    target.set(phMapKey(key.type, key.idx), info);
    if (!target.has(key.type)) target.set(key.type, info);
  }
}

async function loadZipImage(ctx: SlideContext, rId: string): Promise<HTMLImageElement | null> {
  const rel = ctx.rels.get(rId);
  if (!rel || !rel.type.includes('/image')) return null;
  const resolved = resolveSafeZipEntryPath(ctx.baseDir, rel.target);
  if (!resolved) return null;
  if (ctx.imageCache.has(resolved)) return ctx.imageCache.get(resolved) || null;

  const entry = ctx.zip.file(resolved);
  if (!entry) {
    ctx.imageCache.set(resolved, null);
    return null;
  }
  const bytes = await entry.async('uint8array');
  const mime = isSafeRasterMediaBytes(resolved, bytes);
  if (!mime) {
    ctx.imageCache.set(resolved, null);
    return null;
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mime }));
  ctx.createdUrls.push(url);

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = url;
  });
  ctx.imageCache.set(resolved, img);
  return img;
}

async function parseFillStyle(container: Element | null, ctx: SlideContext): Promise<FillStyle> {
  if (!container) return { type: 'none' };
  if (findChild(container, 'noFill')) return { type: 'none' };

  const solid = findChild(container, 'solidFill');
  if (solid) {
    const clr = resolveColorNode(solid, ctx.themeColors, ctx.colorMap);
    if (clr) return { type: 'solid', color: clr.color, alpha: clr.alpha };
  }

  const grad = findChild(container, 'gradFill');
  if (grad) {
    const gsLst = findChild(grad, 'gsLst');
    const stops: Array<{ pos: number; color: string; alpha: number }> = [];
    if (gsLst) {
      for (const gs of findChildren(gsLst, 'gs')) {
        const pos = numAttr(gs, 'pos', 0) / 100000;
        const clr = resolveColorNode(gs, ctx.themeColors, ctx.colorMap);
        if (clr) stops.push({ pos: Math.max(0, Math.min(1, pos)), color: clr.color, alpha: clr.alpha });
      }
    }
    stops.sort((a, b) => a.pos - b.pos);
    const lin = findChild(grad, 'lin');
    const angleDeg = lin ? numAttr(lin, 'ang', 0) / 60000 : 90;
    if (stops.length >= 2) {
      return { type: 'gradient', gradStops: stops, gradAngleDeg: angleDeg };
    }
    if (stops.length === 1) {
      return { type: 'solid', color: stops[0].color, alpha: stops[0].alpha };
    }
  }

  const blipFill = findChild(container, 'blipFill');
  if (blipFill) {
    const blip = findChild(blipFill, 'blip');
    const rId = blip ? getAttr(blip, 'embed') : null;
    if (rId) {
      const img = await loadZipImage(ctx, rId);
      if (img) {
        return {
          type: 'image',
          imageUrl: img.src,
          tile: Boolean(findChild(blipFill, 'tile')),
        };
      }
    }
  }

  return { type: 'none' };
}

function parseLineStyle(spPr: Element | null, ctx: SlideContext): LineStyle | null {
  if (!spPr) return null;
  const ln = findChild(spPr, 'ln');
  if (!ln) return null;
  if (findChild(ln, 'noFill')) return null;
  const solid = findChild(ln, 'solidFill');
  if (!solid) return null;
  const clr = resolveColorNode(solid, ctx.themeColors, ctx.colorMap);
  if (!clr) return null;
  const prstDash = findChild(ln, 'prstDash')?.getAttribute('val') || 'solid';
  const headEnd = findChild(ln, 'headEnd');
  const tailEnd = findChild(ln, 'tailEnd');
  return {
    color: clr.color,
    alpha: clr.alpha,
    widthEmu: numAttr(ln, 'w', 12700), // default 1pt
    dash: prstDash.includes('dot') ? 'dot' : prstDash.includes('dash') ? 'dash' : 'solid',
    hasHeadArrow: Boolean(headEnd && headEnd.getAttribute('type') && headEnd.getAttribute('type') !== 'none'),
    hasTailArrow: Boolean(tailEnd && tailEnd.getAttribute('type') && tailEnd.getAttribute('type') !== 'none'),
  };
}

function applyFillToRect(
  c: CanvasRenderingContext2D,
  fill: FillStyle,
  x: number,
  y: number,
  w: number,
  h: number
) {
  if (fill.type === 'solid' && fill.color) {
    c.fillStyle = rgbaCss(fill.color, fill.alpha ?? 1);
    c.fill();
  } else if (fill.type === 'gradient' && fill.gradStops && fill.gradStops.length >= 2) {
    const rad = ((fill.gradAngleDeg ?? 90) * Math.PI) / 180;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const len = Math.abs(Math.cos(rad)) * w + Math.abs(Math.sin(rad)) * h;
    const dx = Math.cos(rad) * (len / 2);
    const dy = Math.sin(rad) * (len / 2);
    const grad = c.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    for (const s of fill.gradStops) {
      grad.addColorStop(s.pos, rgbaCss(s.color, s.alpha));
    }
    c.fillStyle = grad;
    c.fill();
  }
}

function buildShapePath(c: CanvasRenderingContext2D, prst: string, x: number, y: number, w: number, h: number) {
  c.beginPath();
  if (prst === 'ellipse') {
    c.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
  } else if (prst === 'roundRect') {
    const r = Math.min(w, h) * 0.14;
    c.roundRect(x, y, w, h, r);
  } else if (prst === 'triangle') {
    c.moveTo(x + w / 2, y);
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    c.closePath();
  } else if (prst === 'rtTriangle') {
    c.moveTo(x, y);
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    c.closePath();
  } else if (prst === 'diamond') {
    c.moveTo(x + w / 2, y);
    c.lineTo(x + w, y + h / 2);
    c.lineTo(x + w / 2, y + h);
    c.lineTo(x, y + h / 2);
    c.closePath();
  } else if (prst === 'parallelogram') {
    const skew = w * 0.18;
    c.moveTo(x + skew, y);
    c.lineTo(x + w, y);
    c.lineTo(x + w - skew, y + h);
    c.lineTo(x, y + h);
    c.closePath();
  } else if (prst === 'chevron') {
    const d = Math.min(w * 0.25, h * 0.5);
    c.moveTo(x, y);
    c.lineTo(x + w - d, y);
    c.lineTo(x + w, y + h / 2);
    c.lineTo(x + w - d, y + h);
    c.lineTo(x, y + h);
    c.lineTo(x + d, y + h / 2);
    c.closePath();
  } else if (prst === 'rightArrow') {
    const head = Math.min(w * 0.35, h * 0.6);
    c.moveTo(x, y + h * 0.25);
    c.lineTo(x + w - head, y + h * 0.25);
    c.lineTo(x + w - head, y);
    c.lineTo(x + w, y + h / 2);
    c.lineTo(x + w - head, y + h);
    c.lineTo(x + w - head, y + h * 0.75);
    c.lineTo(x, y + h * 0.75);
    c.closePath();
  } else if (prst === 'leftArrow') {
    const head = Math.min(w * 0.35, h * 0.6);
    c.moveTo(x + w, y + h * 0.25);
    c.lineTo(x + head, y + h * 0.25);
    c.lineTo(x + head, y);
    c.lineTo(x, y + h / 2);
    c.lineTo(x + head, y + h);
    c.lineTo(x + head, y + h * 0.75);
    c.lineTo(x + w, y + h * 0.75);
    c.closePath();
  } else {
    c.rect(x, y, w, h);
  }
}

interface TextRun {
  text: string;
  fontSizePx: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  alpha: number;
  fontFamily: string;
}

interface StyledParagraph {
  runs: TextRun[];
  align: 'l' | 'r' | 'ctr' | 'just';
  isRtl: boolean;
  bulletChar?: string;
  spaceBeforePx: number;
  spaceAfterPx: number;
  lineSpacingMult: number;
}

function resolveFontStack(latinName: string | null, csName: string | null, isRtl: boolean): string {
  const raw = (isRtl ? csName || latinName : latinName || csName) || '';
  const lower = raw.toLowerCase();
  if (lower.includes('amiri') || lower.includes('traditional') || lower.includes('times') || lower.includes('georgia')) {
    return '"Amiri", "Cairo", Georgia, serif';
  }
  return '"Cairo", "Segoe UI", system-ui, sans-serif';
}

function parseParagraphs(
  txBody: Element,
  ctx: SlideContext,
  emuToPx: number,
  phDefaults: PlaceholderInfo['txDefaults'] | undefined,
  dirOverride: 'auto' | 'rtl' | 'ltr',
  fallbackColor: string
): StyledParagraph[] {
  const result: StyledParagraph[] = [];
  const pNodes = findChildren(txBody, 'p');
  const defaultSzPt = phDefaults?.szPt ?? 16;

  for (const pNode of pNodes) {
    const pPr = findChild(pNode, 'pPr');
    const runsRaw = getLocalChildren(pNode).filter(
      (ch) => ch.localName === 'r' || ch.localName === 'br' || ch.localName === 'fld'
    );
    const fullText = runsRaw.map((el) => findChild(el, 't')?.textContent || '').join('');
    const xmlRtl = pPr?.getAttribute('rtl');
    const isRtl =
      dirOverride === 'rtl'
        ? true
        : dirOverride === 'ltr'
        ? false
        : xmlRtl === '1' || xmlRtl === 'true'
        ? true
        : xmlRtl === '0' || xmlRtl === 'false'
        ? false
        : RTL_RE.test(fullText);

    const rawAlgn = (pPr?.getAttribute('algn') || phDefaults?.align || (isRtl ? 'r' : 'l')) as
      | 'l'
      | 'r'
      | 'ctr'
      | 'just';

    // Line spacing
    let lineSpacingMult = 1.28;
    const lnSpc = pPr ? findChild(pPr, 'lnSpc') : null;
    const spcPct = lnSpc ? findChild(lnSpc, 'spcPct') : null;
    if (spcPct) {
      const pct = numAttr(spcPct, 'val', 100000) / 100000;
      if (pct >= 0.6 && pct <= 3.0) lineSpacingMult = pct * 1.18;
    }

    const spcBef = pPr ? findChild(pPr, 'spcBef') : null;
    const spcAft = pPr ? findChild(pPr, 'spcAft') : null;
    const befPts = spcBef ? numAttr(findChild(spcBef, 'spcPts'), 'val', 0) / 100 : 0;
    const aftPts = spcAft ? numAttr(findChild(spcAft, 'spcPts'), 'val', 0) / 100 : 4;

    // Bullets
    let bulletChar: string | undefined;
    if (pPr && !findChild(pPr, 'buNone')) {
      const buChar = findChild(pPr, 'buChar');
      if (buChar) {
        bulletChar = buChar.getAttribute('char') || '•';
      } else if (findChild(pPr, 'buAutoNum')) {
        bulletChar = '•';
      }
    }

    const runs: TextRun[] = [];
    for (const item of runsRaw) {
      if (item.localName === 'br') {
        runs.push({
          text: '\n',
          fontSizePx: defaultSzPt * EMU_PER_PT * emuToPx,
          bold: Boolean(phDefaults?.bold),
          italic: false,
          underline: false,
          color: phDefaults?.color || fallbackColor,
          alpha: 1,
          fontFamily: resolveFontStack(null, null, isRtl),
        });
        continue;
      }
      const text = findChild(item, 't')?.textContent || '';
      if (!text) continue;
      const rPr = findChild(item, 'rPr');
      const szPt = rPr && rPr.getAttribute('sz') ? numAttr(rPr, 'sz', defaultSzPt * 100) / 100 : defaultSzPt;
      const bold = rPr?.getAttribute('b') === '1' || (rPr?.getAttribute('b') === null && Boolean(phDefaults?.bold));
      const italic = rPr?.getAttribute('i') === '1';
      const underline = Boolean(rPr?.getAttribute('u') && rPr.getAttribute('u') !== 'none');
      const fillEl = rPr ? findChild(rPr, 'solidFill') : null;
      const clrObj = fillEl ? resolveColorNode(fillEl, ctx.themeColors, ctx.colorMap) : null;
      const latin = rPr ? findChild(rPr, 'latin')?.getAttribute('typeface') || null : null;
      const cs = rPr ? findChild(rPr, 'cs')?.getAttribute('typeface') || null : null;

      runs.push({
        text,
        fontSizePx: Math.max(8, szPt * EMU_PER_PT * emuToPx),
        bold,
        italic,
        underline,
        color: clrObj?.color || phDefaults?.color || fallbackColor,
        alpha: clrObj?.alpha ?? 1,
        fontFamily: resolveFontStack(latin, cs, isRtl || RTL_RE.test(text)),
      });
    }

    if (runs.length > 0) {
      result.push({
        runs,
        align: rawAlgn,
        isRtl,
        bulletChar,
        spaceBeforePx: befPts * EMU_PER_PT * emuToPx,
        spaceAfterPx: aftPts * EMU_PER_PT * emuToPx,
        lineSpacingMult,
      });
    }
  }
  return result;
}

function drawTextBody(
  c: CanvasRenderingContext2D,
  txBody: Element,
  x: number,
  y: number,
  w: number,
  h: number,
  ctx: SlideContext,
  emuToPx: number,
  phDefaults: PlaceholderInfo['txDefaults'] | undefined,
  dirOverride: 'auto' | 'rtl' | 'ltr',
  fallbackColor: string
) {
  const bodyPr = findChild(txBody, 'bodyPr');
  const padL = (bodyPr && bodyPr.getAttribute('lIns') !== null ? numAttr(bodyPr, 'lIns', 91440) : 91440) * emuToPx;
  const padR = (bodyPr && bodyPr.getAttribute('rIns') !== null ? numAttr(bodyPr, 'rIns', 91440) : 91440) * emuToPx;
  const padT = (bodyPr && bodyPr.getAttribute('tIns') !== null ? numAttr(bodyPr, 'tIns', 45720) : 45720) * emuToPx;
  const padB = (bodyPr && bodyPr.getAttribute('bIns') !== null ? numAttr(bodyPr, 'bIns', 45720) : 45720) * emuToPx;

  const anchor = (bodyPr?.getAttribute('anchor') || phDefaults?.anchor || 't') as 't' | 'ctr' | 'b';
  const maxW = Math.max(16, w - padL - padR);
  const paras = parseParagraphs(txBody, ctx, emuToPx, phDefaults, dirOverride, fallbackColor);
  if (paras.length === 0) return;

  // Wrap each paragraph into visual lines preserving run styling & line heights
  interface WrappedLine {
    runs: Array<TextRun & { text: string; width: number }>;
    height: number;
    maxFont: number;
    align: 'l' | 'r' | 'ctr' | 'just';
    isRtl: boolean;
    totalWidth: number;
    isFirstOfPara: boolean;
    bulletChar?: string;
    spaceBeforePx: number;
    spaceAfterPx: number;
  }

  const lines: WrappedLine[] = [];
  for (const para of paras) {
    const bulletPrefix = para.bulletChar ? `${para.bulletChar}  ` : '';
    const paraLines: WrappedLine[] = [];
    let currentRuns: Array<TextRun & { text: string; width: number }> = [];
    let currentWidth = 0;
    let currentMaxFont = 12;

    const flushLine = (isLastInPara: boolean) => {
      if (currentRuns.length === 0 && !isLastInPara) return;
      const lineMaxFont = Math.max(8, currentMaxFont);
      paraLines.push({
        runs: currentRuns,
        height: lineMaxFont * para.lineSpacingMult,
        maxFont: lineMaxFont,
        align: para.align,
        isRtl: para.isRtl,
        totalWidth: currentWidth,
        isFirstOfPara: paraLines.length === 0,
        bulletChar: paraLines.length === 0 ? para.bulletChar : undefined,
        spaceBeforePx: paraLines.length === 0 ? para.spaceBeforePx : 0,
        spaceAfterPx: isLastInPara ? para.spaceAfterPx : 0,
      });
      currentRuns = [];
      currentWidth = 0;
      currentMaxFont = 12;
    };

    let bulletPending = Boolean(bulletPrefix);
    for (const run of para.runs) {
      if (run.text === '\n') {
        flushLine(false);
        continue;
      }
      const weight = run.bold ? '700' : '400';
      const style = run.italic ? 'italic' : 'normal';
      c.font = `${style} ${weight} ${run.fontSizePx}px ${run.fontFamily}`;

      const textToWrap = bulletPending ? `${bulletPrefix}${run.text}` : run.text;
      bulletPending = false;
      const tokens = textToWrap.split(/(\s+)/);
      for (const tok of tokens) {
        if (!tok) continue;
        const tokW = c.measureText(tok).width;
        if (currentWidth + tokW > maxW && currentWidth > 0 && tok.trim() !== '') {
          flushLine(false);
          if (tok.trim() === '') continue;
        }
        currentRuns.push({ ...run, text: tok, width: tokW });
        currentWidth += tokW;
        if (run.fontSizePx > currentMaxFont) currentMaxFont = run.fontSizePx;
      }
    }
    flushLine(true);
    lines.push(...paraLines);
  }

  const totalTextH = lines.reduce((acc, ln) => acc + ln.spaceBeforePx + ln.height + ln.spaceAfterPx, 0);
  let cursorY = y + padT;
  const innerH = Math.max(10, h - padT - padB);
  if (anchor === 'ctr') cursorY += (innerH - totalTextH) / 2;
  else if (anchor === 'b') cursorY += innerH - totalTextH;

  c.save();
  // Soft clip to box edges with a small vertical tolerance for Arabic descenders
  c.beginPath();
  c.rect(x - 4, y - 4, w + 8, h + 8);
  c.clip();

  for (const ln of lines) {
    cursorY += ln.spaceBeforePx;
    const baselineY = cursorY + ln.height * 0.78;

    // For single-style Arabic paragraphs, drawing the full joined string preserves perfect ligature shaping!
    const allPlainText = ln.runs.map((r) => r.text).join('').trim();
    if (!allPlainText) {
      cursorY += ln.height + ln.spaceAfterPx;
      continue;
    }

    const sameStyle = ln.runs.every(
      (r) =>
        r.bold === ln.runs[0].bold &&
        r.italic === ln.runs[0].italic &&
        r.color === ln.runs[0].color &&
        Math.abs(r.fontSizePx - ln.runs[0].fontSizePx) < 0.8
    );

    c.textBaseline = 'alphabetic';
    c.direction = ln.isRtl ? 'rtl' : 'ltr';

    if (sameStyle && ln.runs[0]) {
      const r0 = ln.runs[0];
      c.font = `${r0.italic ? 'italic' : 'normal'} ${r0.bold ? '700' : '400'} ${r0.fontSizePx}px ${r0.fontFamily}`;
      c.fillStyle = rgbaCss(r0.color, r0.alpha);
      let drawX = x + padL;
      if (ln.align === 'ctr') {
        c.textAlign = 'center';
        drawX = x + w / 2;
      } else if (ln.align === 'r' || (ln.align === 'just' && ln.isRtl)) {
        c.textAlign = 'right';
        drawX = x + w - padR;
      } else {
        c.textAlign = 'left';
        drawX = x + padL;
      }
      c.fillText(allPlainText, drawX, baselineY, maxW);
      if (r0.underline) {
        const mw = Math.min(maxW, c.measureText(allPlainText).width);
        const ux = c.textAlign === 'center' ? drawX - mw / 2 : c.textAlign === 'right' ? drawX - mw : drawX;
        c.strokeStyle = rgbaCss(r0.color, r0.alpha);
        c.lineWidth = Math.max(1, r0.fontSizePx * 0.06);
        c.beginPath();
        c.moveTo(ux, baselineY + 2);
        c.lineTo(ux + mw, baselineY + 2);
        c.stroke();
      }
    } else {
      // Multi-run paragraph line
      let drawX =
        ln.align === 'ctr'
          ? x + (w - ln.totalWidth) / 2
          : ln.align === 'r' || ln.isRtl
          ? x + w - padR
          : x + padL;
      const orderedRuns = ln.isRtl ? [...ln.runs] : ln.runs;
      for (const run of orderedRuns) {
        c.font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? '700' : '400'} ${run.fontSizePx}px ${run.fontFamily}`;
        c.fillStyle = rgbaCss(run.color, run.alpha);
        c.textAlign = ln.isRtl ? 'right' : 'left';
        c.fillText(run.text, drawX, baselineY);
        drawX += ln.isRtl ? -run.width : run.width;
      }
    }

    cursorY += ln.height + ln.spaceAfterPx;
  }

  c.restore();
}

async function renderPictureNode(
  c: CanvasRenderingContext2D,
  pic: Element,
  ctx: SlideContext,
  emuToPx: number,
  isOnlyFullBleedImage?: boolean
) {
  const spPr = findChild(pic, 'spPr');
  const xfrm = spPr ? parseTransform(findChild(spPr, 'xfrm')) : null;
  const blipFill = findChild(pic, 'blipFill');
  const blip = blipFill ? findChild(blipFill, 'blip') : null;
  const rId = blip ? getAttr(blip, 'embed') : null;
  if (!rId) return;
  const img = await loadZipImage(ctx, rId);
  if (!img) return;

  // Source crop (in 1/100000)
  const srcRect = blipFill ? findChild(blipFill, 'srcRect') : null;
  const cropL = numAttr(srcRect, 'l', 0) / 100000;
  const cropT = numAttr(srcRect, 't', 0) / 100000;
  const cropR = numAttr(srcRect, 'r', 0) / 100000;
  const cropB = numAttr(srcRect, 'b', 0) / 100000;
  const sx = img.naturalWidth * cropL;
  const sy = img.naturalHeight * cropT;
  const sw = Math.max(1, img.naturalWidth * (1 - cropL - cropR));
  const sh = Math.max(1, img.naturalHeight * (1 - cropT - cropB));

  if (isOnlyFullBleedImage) {
    // Fit cleanly inside entire slide canvas while preserving exact aspect ratio
    const cw = c.canvas.width;
    const ch = c.canvas.height;
    const scale = Math.min(cw / sw, ch / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    c.drawImage(img, sx, sy, sw, sh, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    return;
  }

  if (!xfrm || xfrm.w <= 0 || xfrm.h <= 0) return;
  const x = xfrm.x * emuToPx;
  const y = xfrm.y * emuToPx;
  const w = xfrm.w * emuToPx;
  const h = xfrm.h * emuToPx;

  c.save();
  if (xfrm.rotDeg || xfrm.flipH || xfrm.flipV) {
    c.translate(x + w / 2, y + h / 2);
    if (xfrm.rotDeg) c.rotate((xfrm.rotDeg * Math.PI) / 180);
    if (xfrm.flipH || xfrm.flipV) c.scale(xfrm.flipH ? -1 : 1, xfrm.flipV ? -1 : 1);
    c.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  } else {
    c.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }
  c.restore();
}

async function renderTableFrame(
  c: CanvasRenderingContext2D,
  frame: Element,
  ctx: SlideContext,
  emuToPx: number,
  dirOverride: 'auto' | 'rtl' | 'ltr'
) {
  const xfrm = parseTransform(findChild(frame, 'xfrm'));
  const graphic = findChild(frame, 'graphic');
  const graphicData = graphic ? findChild(graphic, 'graphicData') : null;
  const tbl = graphicData ? findChild(graphicData, 'tbl') : null;
  if (!xfrm || !tbl) return;

  const tblGrid = findChild(tbl, 'tblGrid');
  const colWidths = tblGrid
    ? findChildren(tblGrid, 'gridCol').map((gc) => numAttr(gc, 'w', 0) * emuToPx)
    : [];
  const rows = findChildren(tbl, 'tr');
  if (rows.length === 0) return;

  const startX = xfrm.x * emuToPx;
  const startY = xfrm.y * emuToPx;
  const tblW = xfrm.w * emuToPx;
  const totalColW = colWidths.reduce((a, b) => a + b, 0) || tblW;
  const scaleX = tblW / Math.max(1, totalColW);

  let currY = startY;
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const tr = rows[rIdx];
    const rowH = Math.max(20, numAttr(tr, 'h', 370840) * emuToPx);
    const cells = findChildren(tr, 'tc');
    let currX = startX;

    for (let cIdx = 0; cIdx < cells.length; cIdx++) {
      const tc = cells[cIdx];
      const cellW = (colWidths[cIdx] ?? tblW / Math.max(1, cells.length)) * scaleX;
      const tcPr = findChild(tc, 'tcPr');
      const fill = tcPr ? await parseFillStyle(tcPr, ctx) : { type: 'none' as const };

      c.beginPath();
      c.rect(currX, currY, cellW, rowH);
      if (fill.type !== 'none') {
        applyFillToRect(c, fill, currX, currY, cellW, rowH);
      } else if (rIdx === 0) {
        c.fillStyle = ctx.themeColors.accent1 || '#0f766e';
        c.fill();
      } else if (rIdx % 2 === 1) {
        c.fillStyle = 'rgba(241, 245, 249, 0.7)';
        c.fill();
      }
      c.strokeStyle = '#cbd5e1';
      c.lineWidth = Math.max(1, emuToPx * 9525);
      c.stroke();

      const txBody = findChild(tc, 'txBody');
      if (txBody) {
        drawTextBody(
          c,
          txBody,
          currX,
          currY,
          cellW,
          rowH,
          ctx,
          emuToPx,
          { szPt: 11, bold: rIdx === 0, anchor: 'ctr' },
          dirOverride,
          rIdx === 0 && fill.type === 'none' ? '#ffffff' : ctx.themeColors.tx1 || '#0f172a'
        );
      }
      currX += cellW;
    }
    currY += rowH;
  }
}

async function renderSpTreeChildren(
  c: CanvasRenderingContext2D,
  spTree: Element,
  ctx: SlideContext,
  emuToPx: number,
  dirOverride: 'auto' | 'rtl' | 'ltr',
  fallbackTextColor: string,
  skipPlaceholders = false
) {
  for (const child of getLocalChildren(spTree)) {
    const tag = child.localName;
    if (tag === 'sp') {
      const phKey = getPlaceholderKey(child);
      if (skipPlaceholders && phKey) continue;

      const spPr = findChild(child, 'spPr');
      const phInfo = phKey
        ? ctx.placeholders.get(phMapKey(phKey.type, phKey.idx)) || ctx.placeholders.get(phKey.type)
        : undefined;
      const xfrm = (spPr ? parseTransform(findChild(spPr, 'xfrm')) : null) || phInfo?.xfrm || null;
      if (!xfrm || xfrm.w <= 0 || xfrm.h <= 0) continue;

      const x = xfrm.x * emuToPx;
      const y = xfrm.y * emuToPx;
      const w = xfrm.w * emuToPx;
      const h = xfrm.h * emuToPx;

      const prstGeom = spPr ? findChild(spPr, 'prstGeom') : null;
      const prst = prstGeom?.getAttribute('prst') || 'rect';
      const fill = spPr ? await parseFillStyle(spPr, ctx) : { type: 'none' as const };
      const line = parseLineStyle(spPr, ctx);

      c.save();
      if (xfrm.rotDeg) {
        c.translate(x + w / 2, y + h / 2);
        c.rotate((xfrm.rotDeg * Math.PI) / 180);
        c.translate(-(x + w / 2), -(y + h / 2));
      }

      if (fill.type !== 'none' || line) {
        buildShapePath(c, prst, x, y, w, h);
        if (fill.type === 'image' && fill.imageUrl) {
          const im = Array.from(ctx.imageCache.values()).find((i) => i && i.src === fill.imageUrl);
          if (im) {
            c.save();
            c.clip();
            c.drawImage(im, x, y, w, h);
            c.restore();
          }
        } else if (fill.type !== 'none') {
          applyFillToRect(c, fill, x, y, w, h);
        }
        if (line) {
          c.strokeStyle = rgbaCss(line.color, line.alpha);
          c.lineWidth = Math.max(0.75, line.widthEmu * emuToPx);
          if (line.dash === 'dash') c.setLineDash([6, 4]);
          else if (line.dash === 'dot') c.setLineDash([2, 3]);
          c.stroke();
          c.setLineDash([]);
        }
      }

      const txBody = findChild(child, 'txBody');
      if (txBody) {
        drawTextBody(
          c,
          txBody,
          x,
          y,
          w,
          h,
          ctx,
          emuToPx,
          phInfo?.txDefaults,
          dirOverride,
          fill.type === 'solid' && fill.color && isDarkHex(fill.color) ? '#ffffff' : fallbackTextColor
        );
      }
      c.restore();
    } else if (tag === 'pic') {
      await renderPictureNode(c, child, ctx, emuToPx);
    } else if (tag === 'cxnSp') {
      const spPr = findChild(child, 'spPr');
      const xfrm = spPr ? parseTransform(findChild(spPr, 'xfrm')) : null;
      const line = parseLineStyle(spPr, ctx);
      if (!xfrm || !line) continue;
      const x1 = xfrm.flipH ? (xfrm.x + xfrm.w) * emuToPx : xfrm.x * emuToPx;
      const y1 = xfrm.flipV ? (xfrm.y + xfrm.h) * emuToPx : xfrm.y * emuToPx;
      const x2 = xfrm.flipH ? xfrm.x * emuToPx : (xfrm.x + xfrm.w) * emuToPx;
      const y2 = xfrm.flipV ? xfrm.y * emuToPx : (xfrm.y + xfrm.h) * emuToPx;
      c.save();
      c.strokeStyle = rgbaCss(line.color, line.alpha);
      c.lineWidth = Math.max(0.8, line.widthEmu * emuToPx);
      if (line.dash === 'dash') c.setLineDash([6, 4]);
      else if (line.dash === 'dot') c.setLineDash([2, 3]);
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
      c.restore();
    } else if (tag === 'graphicFrame') {
      await renderTableFrame(c, child, ctx, emuToPx, dirOverride);
    } else if (tag === 'grpSp') {
      const grpSpPr = findChild(child, 'grpSpPr');
      const xfrmEl = grpSpPr ? findChild(grpSpPr, 'xfrm') : null;
      const off = xfrmEl ? findChild(xfrmEl, 'off') : null;
      const ext = xfrmEl ? findChild(xfrmEl, 'ext') : null;
      const chOff = xfrmEl ? findChild(xfrmEl, 'chOff') : null;
      const chExt = xfrmEl ? findChild(xfrmEl, 'chExt') : null;
      c.save();
      if (off && ext && chOff && chExt) {
        const ox = numAttr(off, 'x', 0) * emuToPx;
        const oy = numAttr(off, 'y', 0) * emuToPx;
        const ow = numAttr(ext, 'cx', 1) * emuToPx;
        const oh = numAttr(ext, 'cy', 1) * emuToPx;
        const cx = numAttr(chOff, 'x', 0) * emuToPx;
        const cy = numAttr(chOff, 'y', 0) * emuToPx;
        const cw = Math.max(1, numAttr(chExt, 'cx', 1) * emuToPx);
        const ch = Math.max(1, numAttr(chExt, 'cy', 1) * emuToPx);
        c.translate(ox, oy);
        c.scale(ow / cw, oh / ch);
        c.translate(-cx, -cy);
      }
      await renderSpTreeChildren(c, child, ctx, emuToPx, dirOverride, fallbackTextColor, skipPlaceholders);
      c.restore();
    }
  }
}

function isDarkHex(hex: string): boolean {
  const [r, g, b] = parseHexColor(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.45;
}

async function resolveSlideBackground(
  doc: Document | null,
  ctx: SlideContext
): Promise<FillStyle | null> {
  if (!doc) return null;
  const cSld = doc.getElementsByTagNameNS('*', 'cSld')[0];
  const bg = cSld ? findChild(cSld, 'bg') : null;
  if (!bg) return null;
  const bgPr = findChild(bg, 'bgPr');
  if (bgPr) {
    const f = await parseFillStyle(bgPr, ctx);
    if (f.type !== 'none') return f;
  }
  const bgRef = findChild(bg, 'bgRef');
  if (bgRef) {
    const clr = resolveColorNode(bgRef, ctx.themeColors, ctx.colorMap);
    if (clr) return { type: 'solid', color: clr.color, alpha: clr.alpha };
  }
  return null;
}

export async function convertPptxToPdf(file: File, options: PptxToPdfOptions = {}): Promise<PptxToPdfResult> {
  const {
    dirOverride = 'auto',
    quality = 'high',
    includeMaster = true,
    fitSingleImage = true,
    showSlideNumber = false,
    onProgress,
  } = options;

  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  assertSafeZipArchive(zip, { maxEntries: 3000, maxUncompressedBytes: 180 * 1024 * 1024 });

  // Load fonts early so Arabic ligatures render cleanly onto Canvas 2D
  await ensureArabicFontLoaded('Cairo');
  await ensureArabicFontLoaded('Amiri');

  const parser = new DOMParser();

  // 1. Read slide dimensions & canonical slide order from ppt/presentation.xml
  let slideWemu = 12192000; // default 16:9 (13.333 in)
  let slideHemu = 6858000; // 7.5 in
  const presPath = 'ppt/presentation.xml';
  const presRels = await parseRels(zip, relsPathFor(presPath));
  let slidePaths: string[] = [];

  if (zip.file(presPath)) {
    const presDoc = parser.parseFromString(await zip.file(presPath)!.async('string'), 'application/xml');
    const sldSz = presDoc.getElementsByTagNameNS('*', 'sldSz')[0];
    if (sldSz) {
      const cx = numAttr(sldSz, 'cx', 0);
      const cy = numAttr(sldSz, 'cy', 0);
      if (cx > 100000 && cy > 100000) {
        slideWemu = cx;
        slideHemu = cy;
      }
    }
    const sldIds = Array.from(presDoc.getElementsByTagNameNS('*', 'sldId'));
    for (const sldId of sldIds) {
      const rId =
        sldId.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
        sldId.getAttribute('r:id');
      const rel = rId ? presRels.get(rId) : undefined;
      if (rel) {
        const resolved = resolveSafeZipEntryPath('ppt', rel.target);
        if (resolved && zip.file(resolved)) {
          slidePaths.push(resolved);
        }
      }
    }
  }

  // Fallback to numeric filename sort if presentation.xml didn't yield slide list
  if (slidePaths.length === 0) {
    slidePaths = Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)/i)?.[1] || '0', 10);
        const nb = parseInt(b.match(/slide(\d+)/i)?.[1] || '0', 10);
        return na - nb;
      });
  }
  slidePaths = slidePaths.slice(0, MAX_PPTX_SLIDES);
  if (slidePaths.length === 0) {
    throw new Error('لم يتم العثور على شرائح داخل ملف PowerPoint.');
  }

  // 2. Theme colors
  const themeEntry = Object.keys(zip.files).find((p) => /^ppt\/theme\/theme1\.xml$/i.test(p)) ||
    Object.keys(zip.files).find((p) => /^ppt\/theme\/theme\d+\.xml$/i.test(p));
  const themeColors = themeEntry ? await parseThemeColors(zip, themeEntry) : await parseThemeColors(zip, '');

  // Exact PDF page dimensions matching PowerPoint slide size!
  const widthMm = slideWemu / EMU_PER_MM;
  const heightMm = slideHemu / EMU_PER_MM;
  const orient: 'l' | 'p' = widthMm >= heightMm ? 'l' : 'p';
  const ratio = widthMm / Math.max(1, heightMm);
  const aspectLabel =
    Math.abs(ratio - 16 / 9) < 0.08
      ? '16:9'
      : Math.abs(ratio - 4 / 3) < 0.08
      ? '4:3'
      : Math.abs(ratio - 16 / 10) < 0.08
      ? '16:10'
      : orient === 'p'
      ? `${widthMm.toFixed(0)}×${heightMm.toFixed(0)} mm`
      : `${widthMm.toFixed(0)}×${heightMm.toFixed(0)} mm`;

  // Adaptive canvas resolution: ultra-sharp while keeping mobile memory safe
  const baseCanvasW = quality === 'high' ? (slidePaths.length > 40 ? 1280 : 1600) : 1120;
  const canvasW = Math.max(640, Math.min(1800, orient === 'p' ? Math.round(baseCanvasW * 0.78) : baseCanvasW));
  const canvasH = Math.max(360, Math.round(canvasW * (slideHemu / slideWemu)));
  const emuToPx = canvasW / slideWemu;

  const pdf = new jsPDF({
    orientation: orient,
    unit: 'mm',
    format: [Math.max(widthMm, heightMm), Math.min(widthMm, heightMm)],
    compress: true,
  });

  const createdUrls: string[] = [];
  const fallbackPages: string[] = [];
  const imageCache = new Map<string, HTMLImageElement | null>();

  try {
    for (let idx = 0; idx < slidePaths.length; idx++) {
      const sPath = slidePaths[idx];
      const slideXmlStr = await zip.file(sPath)!.async('string');
      const slideDoc = parser.parseFromString(slideXmlStr, 'application/xml');
      const slideRels = await parseRels(zip, relsPathFor(sPath));

      // Follow slide -> slideLayout -> slideMaster
      let layoutPath: string | null = null;
      let layoutDoc: Document | null = null;
      let layoutRels = new Map<string, { type: string; target: string }>();
      let masterPath: string | null = null;
      let masterDoc: Document | null = null;
      let masterRels = new Map<string, { type: string; target: string }>();

      for (const rel of slideRels.values()) {
        if (rel.type.includes('/slideLayout')) {
          layoutPath = resolveSafeZipEntryPath(dirOf(sPath), rel.target);
          break;
        }
      }
      if (layoutPath && zip.file(layoutPath)) {
        layoutDoc = parser.parseFromString(await zip.file(layoutPath)!.async('string'), 'application/xml');
        layoutRels = await parseRels(zip, relsPathFor(layoutPath));
        for (const rel of layoutRels.values()) {
          if (rel.type.includes('/slideMaster')) {
            masterPath = resolveSafeZipEntryPath(dirOf(layoutPath), rel.target);
            break;
          }
        }
      }
      if (masterPath && zip.file(masterPath)) {
        masterDoc = parser.parseFromString(await zip.file(masterPath)!.async('string'), 'application/xml');
        masterRels = await parseRels(zip, relsPathFor(masterPath));
      }

      const colorMap = parseColorMap(masterDoc);
      const placeholders = new Map<string, PlaceholderInfo>();
      collectPlaceholders(masterDoc, placeholders, themeColors, colorMap);
      collectPlaceholders(layoutDoc, placeholders, themeColors, colorMap);

      const makeCtx = (baseDir: string, rels: Map<string, { type: string; target: string }>): SlideContext => ({
        zip,
        rels,
        baseDir,
        themeColors,
        colorMap,
        imageCache,
        createdUrls,
        placeholders,
        defaultFontRtl: '"Cairo", system-ui, sans-serif',
        defaultFontLtr: '"Cairo", system-ui, sans-serif',
      });

      const slideCtx = makeCtx(dirOf(sPath), slideRels);
      const layoutCtx = layoutPath ? makeCtx(dirOf(layoutPath), layoutRels) : slideCtx;
      const masterCtx = masterPath ? makeCtx(dirOf(masterPath), masterRels) : slideCtx;

      // Prepare crisp high-DPI canvas
      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const c = canvas.getContext('2d')!;
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, canvasW, canvasH);

      // Determine slide background (slide > layout > master > white)
      const bgFill =
        (await resolveSlideBackground(slideDoc, slideCtx)) ||
        (includeMaster ? await resolveSlideBackground(layoutDoc, layoutCtx) : null) ||
        (includeMaster ? await resolveSlideBackground(masterDoc, masterCtx) : null);

      let isDarkBg = false;
      if (bgFill) {
        if (bgFill.type === 'image' && bgFill.imageUrl) {
          const im = Array.from(imageCache.values()).find((i) => i && i.src === bgFill.imageUrl);
          if (im) c.drawImage(im, 0, 0, canvasW, canvasH);
        } else {
          c.beginPath();
          c.rect(0, 0, canvasW, canvasH);
          applyFillToRect(c, bgFill, 0, 0, canvasW, canvasH);
          if (bgFill.type === 'solid' && bgFill.color) isDarkBg = isDarkHex(bgFill.color);
          else if (bgFill.type === 'gradient' && bgFill.gradStops?.[0]) isDarkBg = isDarkHex(bgFill.gradStops[0].color);
        }
      }

      const fallbackTextColor = isDarkBg ? '#f8fafc' : themeColors.tx1 || '#0f172a';

      // Inspect slide spTree to detect "single dominant image slide" (e.g., scanned page / exported PDF slide)
      const slideSpTree = slideDoc.getElementsByTagNameNS('*', 'spTree')[0];
      const slideChildren = slideSpTree ? getLocalChildren(slideSpTree) : [];
      const picChildren = slideChildren.filter((el) => el.localName === 'pic');
      const nonEmptyTextCount = Array.from(slideDoc.getElementsByTagNameNS('*', 't'))
        .map((n) => (n.textContent || '').trim())
        .filter(Boolean).length;
      const isSingleImageSlide =
        fitSingleImage && picChildren.length === 1 && nonEmptyTextCount === 0 && slideChildren.filter((e) => e.localName === 'graphicFrame').length === 0;

      if (isSingleImageSlide) {
        // Fill entire PDF page cleanly with the single image (sharp, centered, edge-to-edge, NO fake chrome!)
        await renderPictureNode(c, picChildren[0], slideCtx, emuToPx, true);
      } else {
        // Draw Master & Layout decorative shapes behind slide content
        if (includeMaster) {
          const masterTree = masterDoc?.getElementsByTagNameNS('*', 'spTree')[0];
          if (masterTree) {
            await renderSpTreeChildren(c, masterTree, masterCtx, emuToPx, dirOverride, fallbackTextColor, true);
          }
          const layoutTree = layoutDoc?.getElementsByTagNameNS('*', 'spTree')[0];
          if (layoutTree) {
            await renderSpTreeChildren(c, layoutTree, layoutCtx, emuToPx, dirOverride, fallbackTextColor, true);
          }
        }
        // Draw actual slide elements in exact XML z-order!
        if (slideSpTree) {
          await renderSpTreeChildren(c, slideSpTree, slideCtx, emuToPx, dirOverride, fallbackTextColor, false);
        }
      }

      // Optional subtle corner slide number
      if (showSlideNumber) {
        c.save();
        c.font = `700 ${Math.round(canvasH * 0.022)}px "Cairo", system-ui, sans-serif`;
        c.fillStyle = isDarkBg ? 'rgba(255,255,255,0.65)' : 'rgba(71,85,105,0.75)';
        c.textAlign = 'right';
        c.textBaseline = 'bottom';
        c.fillText(`${idx + 1} / ${slidePaths.length}`, canvasW - Math.round(canvasW * 0.025), canvasH - Math.round(canvasH * 0.022));
        c.restore();
      }

      const jpgBytes = await canvasToBytes(canvas, 'image/jpeg', quality === 'high' ? 0.96 : 0.88);
      releaseCanvas(canvas);

      const copy = new Uint8Array(jpgBytes.byteLength);
      copy.set(jpgBytes);
      fallbackPages.push(URL.createObjectURL(new Blob([copy], { type: 'image/jpeg' })));

      if (idx > 0) pdf.addPage([Math.max(widthMm, heightMm), Math.min(widthMm, heightMm)], orient);
      pdf.addImage(jpgBytes, 'JPEG', 0, 0, widthMm, heightMm, undefined, 'FAST');

      if (onProgress) {
        onProgress(
          Math.round(12 + ((idx + 1) / slidePaths.length) * 84),
          `${idx + 1} / ${slidePaths.length}`
        );
      }
      await yieldToMain();
    }

    const outBytes = new Uint8Array(pdf.output('arraybuffer'));
    if (outBytes.length < 100 || outBytes[0] !== 0x25 || outBytes[1] !== 0x50) {
      throw new Error('فشل التحقق من سلامة ملف PDF الناتج.');
    }

    return {
      bytes: outBytes,
      slideCount: slidePaths.length,
      aspectLabel,
      fallbackPages,
      widthMm,
      heightMm,
    };
  } finally {
    // Only revoke temporary slide media URLs — keep fallbackPages alive for the caller's preview!
    createdUrls.forEach((u) => URL.revokeObjectURL(u));
  }
}

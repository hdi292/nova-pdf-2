import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type * as pdfjsLib from 'pdfjs-dist';
import JSZip from 'jszip';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Link2,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  Unlink2,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { EmaProgressTracker, type EtaSnapshot } from '@/src/lib/etaTracker';
import { baseName, releaseCanvas, yieldToMain } from '@/src/lib/pdf';
import { destroyPdfJsDocument, loadPdfJsDocument } from '@/src/lib/pdfWorker';
import { parsePageRangeFilter } from '@/src/lib/tableExtractor';

type SizeUnit = 'mm' | 'cm' | 'in' | 'pt';
type OrientationMode = 'auto' | 'portrait' | 'landscape';
type FitMode = 'contain' | 'cover' | 'stretch' | 'original';
type AlignPos =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';
type PageScopeMode = 'all' | 'custom' | 'odd' | 'even';
type UnselectedAction = 'keep' | 'drop';
type BgColorMode = 'white' | 'cream' | 'dark' | 'transparent' | 'custom';
type BorderStyle = 'none' | 'thin' | 'medium' | 'thick';
type RotationDeg = 0 | 90 | 180 | 270;
type SizeProfileId = 'a4-print' | 'a5-booklet' | 'slide-16x9' | 'social-sq' | 'match-first' | 'scale-pct';

const PT_PER_MM = 72 / 25.4;

const PRESET_SIZES: Array<{
  id: string;
  labelAr: string;
  labelEn: string;
  wPt: number;
  hPt: number;
}> = [
  { id: 'A4', labelAr: 'A4 (210 × 297 mm)', labelEn: 'A4 (210 × 297 mm)', wPt: 595.28, hPt: 841.89 },
  { id: 'A3', labelAr: 'A3 (297 × 420 mm)', labelEn: 'A3 (297 × 420 mm)', wPt: 841.89, hPt: 1190.55 },
  { id: 'A5', labelAr: 'A5 (148 × 210 mm)', labelEn: 'A5 (148 × 210 mm)', wPt: 419.53, hPt: 595.28 },
  { id: 'A6', labelAr: 'A6 (105 × 148 mm)', labelEn: 'A6 (105 × 148 mm)', wPt: 297.64, hPt: 419.53 },
  { id: 'A2', labelAr: 'A2 (420 × 594 mm)', labelEn: 'A2 (420 × 594 mm)', wPt: 1190.55, hPt: 1683.78 },
  { id: 'A1', labelAr: 'A1 (594 × 841 mm)', labelEn: 'A1 (594 × 841 mm)', wPt: 1683.78, hPt: 2383.94 },
  { id: 'A0', labelAr: 'A0 (841 × 1189 mm)', labelEn: 'A0 (841 × 1189 mm)', wPt: 2383.94, hPt: 3370.39 },
  { id: 'B4', labelAr: 'B4 (250 × 353 mm)', labelEn: 'B4 (250 × 353 mm)', wPt: 708.66, hPt: 1000.63 },
  { id: 'B5', labelAr: 'B5 (176 × 250 mm)', labelEn: 'B5 (176 × 250 mm)', wPt: 498.9, hPt: 708.66 },
  { id: 'Letter', labelAr: 'Letter (8.5 × 11 in)', labelEn: 'Letter (8.5 × 11 in)', wPt: 612, hPt: 792 },
  { id: 'Legal', labelAr: 'Legal (8.5 × 14 in)', labelEn: 'Legal (8.5 × 14 in)', wPt: 612, hPt: 1008 },
  { id: 'Tabloid', labelAr: 'Tabloid (11 × 17 in)', labelEn: 'Tabloid (11 × 17 in)', wPt: 792, hPt: 1224 },
  { id: 'Executive', labelAr: 'Executive (7.25 × 10.5 in)', labelEn: 'Executive (7.25 × 10.5 in)', wPt: 522, hPt: 756 },
  { id: 'Slide16x9', labelAr: 'شرائح 16:9 (338 × 190 mm)', labelEn: 'Slides 16:9 (338 × 190 mm)', wPt: 960, hPt: 540 },
  { id: 'Slide4x3', labelAr: 'شرائح 4:3 (254 × 190 mm)', labelEn: 'Slides 4:3 (254 × 190 mm)', wPt: 720, hPt: 540 },
  { id: 'Square', labelAr: 'مربع 1:1 (210 × 210 mm)', labelEn: 'Square 1:1 (210 × 210 mm)', wPt: 595.28, hPt: 595.28 },
  { id: 'match-first', labelAr: 'مطابقة مقاس الصفحة الأولى', labelEn: 'Match first page size', wPt: 595.28, hPt: 841.89 },
  { id: 'match-max', labelAr: 'مطابقة أكبر صفحة في الملف', labelEn: 'Match largest page', wPt: 595.28, hPt: 841.89 },
  { id: 'match-min', labelAr: 'مطابقة أصغر صفحة في الملف', labelEn: 'Match smallest page', wPt: 595.28, hPt: 841.89 },
  { id: 'scale-pct', labelAr: 'نسبة مئوية (تكبير / تصغير)', labelEn: 'Scale by percentage (%)', wPt: 595.28, hPt: 841.89 },
  { id: 'Custom', labelAr: 'مقاس مخصص (Custom)', labelEn: 'Custom dimensions', wPt: 595.28, hPt: 841.89 },
];

const ALIGN_CELLS: AlignPos[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

function toPoints(value: number, unit: SizeUnit): number {
  const safe = Math.max(1, Number.isFinite(value) ? value : 10);
  if (unit === 'mm') return safe * PT_PER_MM;
  if (unit === 'cm') return safe * 10 * PT_PER_MM;
  if (unit === 'in') return safe * 72;
  return safe;
}

function ptToMm(pt: number): number {
  return Math.round(pt / PT_PER_MM);
}

function ptToIn(pt: number): string {
  return (pt / 72).toFixed(2);
}

function hexToRgbTuple(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return { r: 1, g: 1, b: 1 };
  const n = parseInt(full, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

function computePlacement(
  sw: number,
  sh: number,
  availX: number,
  availY: number,
  availW: number,
  availH: number,
  fitMode: FitMode,
  align: AlignPos
): { x: number; y: number; w: number; h: number; scaleX: number; scaleY: number } {
  let dw = availW;
  let dh = availH;

  if (fitMode === 'contain') {
    const scale = Math.min(availW / sw, availH / sh);
    dw = sw * scale;
    dh = sh * scale;
  } else if (fitMode === 'cover') {
    const scale = Math.max(availW / sw, availH / sh);
    dw = sw * scale;
    dh = sh * scale;
  } else if (fitMode === 'original') {
    dw = sw;
    dh = sh;
  }

  let x = availX + (availW - dw) / 2;
  if (align.endsWith('left')) x = availX;
  else if (align.endsWith('right')) x = availX + (availW - dw);

  let y = availY + (availH - dh) / 2;
  if (align.startsWith('top')) y = availY + (availH - dh);
  else if (align.startsWith('bottom')) y = availY;

  return { x, y, w: dw, h: dh, scaleX: dw / Math.max(1, sw), scaleY: dh / Math.max(1, sh) };
}

function resolveTargetForPage(
  paperSize: string,
  customW: number,
  customH: number,
  unit: SizeUnit,
  scalePercent: number,
  orientation: OrientationMode,
  pageW: number,
  pageH: number,
  docInfo: DocSizeInfo | null
): { tw: number; th: number } {
  if (paperSize === 'scale-pct') {
    const factor = Math.max(0.2, Math.min(4, scalePercent / 100));
    const baseW = pageW * factor;
    const baseH = pageH * factor;
    if (orientation === 'portrait' && baseW > baseH) return { tw: baseH, th: baseW };
    if (orientation === 'landscape' && baseH > baseW) return { tw: baseH, th: baseW };
    return { tw: Math.max(36, baseW), th: Math.max(36, baseH) };
  }

  let rawW = 595.28;
  let rawH = 841.89;
  if (paperSize === 'Custom') {
    rawW = Math.max(36, Math.min(14400, toPoints(customW, unit)));
    rawH = Math.max(36, Math.min(14400, toPoints(customH, unit)));
  } else if (paperSize === 'match-first' && docInfo) {
    rawW = docInfo.firstW;
    rawH = docInfo.firstH;
  } else if (paperSize === 'match-max' && docInfo) {
    rawW = docInfo.maxWPt;
    rawH = docInfo.maxHPt;
  } else if (paperSize === 'match-min' && docInfo) {
    rawW = docInfo.minWPt;
    rawH = docInfo.minHPt;
  } else {
    const found = PRESET_SIZES.find((s) => s.id === paperSize) || PRESET_SIZES[0];
    rawW = found.wPt;
    rawH = found.hPt;
  }

  const isSrcLandscape = pageW > pageH;
  if (orientation === 'landscape' || (orientation === 'auto' && isSrcLandscape)) {
    return { tw: Math.max(rawW, rawH), th: Math.min(rawW, rawH) };
  }
  return { tw: Math.min(rawW, rawH), th: Math.max(rawW, rawH) };
}

function getBorderWidthPt(style: BorderStyle): number {
  if (style === 'thin') return 0.75;
  if (style === 'medium') return 1.5;
  if (style === 'thick') return 2.5;
  return 0;
}

interface DocSizeInfo {
  pageCount: number;
  firstW: number;
  firstH: number;
  minWPt: number;
  maxWPt: number;
  minHPt: number;
  maxHPt: number;
  sizes: Array<{ w: number; h: number }>;
  isMixed: boolean;
}

export function ResizePdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { lang, x } = useLanguage();
  const { consumeHandoffFile } = useWorkflow();
  const ar = lang === 'ar';

  const [files, setFiles] = useState<File[]>([]);
  const [docInfo, setDocInfo] = useState<DocSizeInfo | null>(null);

  // Live thumbnail preview state
  const pdfProxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [previewThumbUrl, setPreviewThumbUrl] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewSide, setPreviewSide] = useState<'odd' | 'even'>('odd');

  // Size, profile & orientation
  const [activeProfile, setActiveProfile] = useState<SizeProfileId | null>('a4-print');
  const [paperSize, setPaperSize] = useState('A4');
  const [unit, setUnit] = useState<SizeUnit>('mm');
  const [customW, setCustomW] = useState(210);
  const [customH, setCustomH] = useState(297);
  const [scalePercent, setScalePercent] = useState(100);
  const [orientation, setOrientation] = useState<OrientationMode>('auto');
  const [fitMode, setFitMode] = useState<FitMode>('contain');
  const [align, setAlign] = useState<AlignPos>('center');
  const [rotation, setRotation] = useState<RotationDeg>(0);

  // Margins (linked or independent 4-sided) & gutter
  const [marginsLinked, setMarginsLinked] = useState(true);
  const [marginTop, setMarginTop] = useState(0);
  const [marginBottom, setMarginBottom] = useState(0);
  const [marginLeft, setMarginLeft] = useState(0);
  const [marginRight, setMarginRight] = useState(0);
  const [gutterMm, setGutterMm] = useState(0);
  const [alternateGutter, setAlternateGutter] = useState(true);

  // Background, framing & print marks
  const [bgColor, setBgColor] = useState<BgColorMode>('white');
  const [customBgHex, setCustomBgHex] = useState('#f8fafc');
  const [borderStyle, setBorderStyle] = useState<BorderStyle>('none');
  const [borderHex, setBorderHex] = useState('#64748b');
  const [drawCropMarks, setDrawCropMarks] = useState(false);
  const [drawPrintSlug, setDrawPrintSlug] = useState(false);

  // Page scope
  const [scope, setScope] = useState<PageScopeMode>('all');
  const [pageRange, setPageRange] = useState('');
  const [unselectedAction, setUnselectedAction] = useState<UnselectedAction>('keep');

  // Runtime
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMeta, setProgressMeta] = useState<EtaSnapshot | null>(null);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`${x.receivedFile}: "${incoming.name}"`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load metadata + PDF.js proxy for live page preview
  useEffect(() => {
    setError('');
    setDocInfo(null);
    setPreviewThumbUrl(null);
    setPreviewPage(1);
    let cancelled = false;

    const cleanupPrev = async () => {
      if (pdfProxyRef.current) {
        await destroyPdfJsDocument(pdfProxyRef.current);
        pdfProxyRef.current = null;
      }
    };

    if (!files[0]) {
      void cleanupPrev();
      return;
    }

    (async () => {
      try {
        await cleanupPrev();
        const buf = await files[0].arrayBuffer();
        if (cancelled) return;
        const [pdfLibDoc, proxy] = await Promise.all([
          PDFDocument.load(buf.slice(0), { ignoreEncryption: true }),
          loadPdfJsDocument(buf.slice(0)).catch(() => null),
        ]);
        if (cancelled) {
          await destroyPdfJsDocument(proxy);
          return;
        }
        pdfProxyRef.current = proxy;

        const pages = pdfLibDoc.getPages();
        if (pages.length === 0) return;
        const sizes = pages.map((p) => {
          const s = p.getSize();
          return { w: s.width, h: s.height };
        });
        const first = sizes[0];
        const minWPt = Math.min(...sizes.map((s) => s.w));
        const maxWPt = Math.max(...sizes.map((s) => s.w));
        const minHPt = Math.min(...sizes.map((s) => s.h));
        const maxHPt = Math.max(...sizes.map((s) => s.h));
        setDocInfo({
          pageCount: pages.length,
          firstW: first.w,
          firstH: first.h,
          minWPt,
          maxWPt,
          minHPt,
          maxHPt,
          sizes,
          isMixed: ptToMm(maxWPt) - ptToMm(minWPt) > 3 || ptToMm(maxHPt) - ptToMm(minHPt) > 3,
        });
      } catch {
        // handled on submit
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files]);

  // Cleanup PDF.js proxy on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      void destroyPdfJsDocument(pdfProxyRef.current);
      pdfProxyRef.current = null;
    };
  }, []);

  // Render thumbnail of selected preview page (memory-safe)
  useEffect(() => {
    let cancelled = false;
    const proxy = pdfProxyRef.current;
    if (!proxy || !docInfo) {
      setPreviewThumbUrl(null);
      return;
    }
    const safePage = Math.max(1, Math.min(docInfo.pageCount, previewPage));
    setPreviewBusy(true);
    (async () => {
      let page: pdfjsLib.PDFPageProxy | null = null;
      let canvas: HTMLCanvasElement | null = null;
      try {
        page = await proxy.getPage(safePage);
        if (cancelled) return;
        const baseVp = page.getViewport({ scale: 1 });
        const maxSide = 440;
        const scale = Math.max(0.25, Math.min(1.4, maxSide / Math.max(baseVp.width, baseVp.height)));
        const vp = page.getViewport({ scale });
        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
          if (!cancelled) {
            setPreviewThumbUrl(canvas.toDataURL('image/jpeg', 0.78));
          }
        }
      } catch {
        if (!cancelled) setPreviewThumbUrl(null);
      } finally {
        releaseCanvas(canvas);
        try {
          page?.cleanup();
        } catch {
          // ignore
        }
        if (!cancelled) setPreviewBusy(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [docInfo, previewPage]);

  const applyProfile = (profile: SizeProfileId) => {
    setActiveProfile(profile);
    if (profile === 'a4-print') {
      setPaperSize('A4');
      setOrientation('portrait');
      setFitMode('contain');
      setMarginsLinked(true);
      setMarginTop(6);
      setMarginBottom(6);
      setMarginLeft(6);
      setMarginRight(6);
      setGutterMm(0);
      setBgColor('white');
      setRotation(0);
    } else if (profile === 'a5-booklet') {
      setPaperSize('A5');
      setOrientation('portrait');
      setFitMode('contain');
      setMarginsLinked(true);
      setMarginTop(5);
      setMarginBottom(5);
      setMarginLeft(5);
      setMarginRight(5);
      setGutterMm(8);
      setAlternateGutter(true);
      setBgColor('white');
      setRotation(0);
    } else if (profile === 'slide-16x9') {
      setPaperSize('Slide16x9');
      setOrientation('landscape');
      setFitMode('contain');
      setMarginsLinked(true);
      setMarginTop(0);
      setMarginBottom(0);
      setMarginLeft(0);
      setMarginRight(0);
      setGutterMm(0);
      setBgColor('white');
      setRotation(0);
    } else if (profile === 'social-sq') {
      setPaperSize('Square');
      setOrientation('portrait');
      setFitMode('contain');
      setMarginsLinked(true);
      setMarginTop(8);
      setMarginBottom(8);
      setMarginLeft(8);
      setMarginRight(8);
      setGutterMm(0);
      setBgColor('white');
      setRotation(0);
    } else if (profile === 'match-first') {
      setPaperSize('match-first');
      setOrientation('auto');
      setFitMode('contain');
      setMarginsLinked(true);
      setMarginTop(0);
      setMarginBottom(0);
      setMarginLeft(0);
      setMarginRight(0);
      setGutterMm(0);
      setRotation(0);
    } else if (profile === 'scale-pct') {
      setPaperSize('scale-pct');
      setScalePercent(75);
      setOrientation('auto');
      setFitMode('contain');
      setMarginsLinked(true);
      setMarginTop(0);
      setMarginBottom(0);
      setMarginLeft(0);
      setMarginRight(0);
      setGutterMm(0);
      setRotation(0);
    }
  };

  const setUniformMargin = (val: number) => {
    setMarginTop(val);
    setMarginBottom(val);
    setMarginLeft(val);
    setMarginRight(val);
  };

  // Current preview source page dimensions (accounting for content rotation)
  const previewSrc = useMemo(() => {
    const raw = docInfo?.sizes[Math.min(Math.max(0, previewPage - 1), (docInfo?.sizes.length || 1) - 1)] || {
      w: 595.28,
      h: 841.89,
    };
    const swapped = rotation === 90 || rotation === 270;
    return { rawW: raw.w, rawH: raw.h, w: swapped ? raw.h : raw.w, h: swapped ? raw.w : raw.h };
  }, [docInfo, previewPage, rotation]);

  const previewGeometry = useMemo(() => {
    const { tw, th } = resolveTargetForPage(
      paperSize,
      customW,
      customH,
      unit,
      scalePercent,
      orientation,
      previewSrc.w,
      previewSrc.h,
      docInfo
    );
    const mt = marginTop * PT_PER_MM;
    const mb = marginBottom * PT_PER_MM;
    const ml = marginLeft * PT_PER_MM;
    const mr = marginRight * PT_PER_MM;
    const gPt = gutterMm * PT_PER_MM;
    const isEven = previewSide === 'even';
    const leftGutter = alternateGutter && isEven ? 0 : gPt;
    const rightGutter = alternateGutter && isEven ? gPt : 0;

    const availX = ml + leftGutter;
    const availY = mb;
    const availW = Math.max(10, tw - ml - mr - leftGutter - rightGutter);
    const availH = Math.max(10, th - mt - mb);
    const placed = computePlacement(
      previewSrc.w,
      previewSrc.h,
      availX,
      availY,
      availW,
      availH,
      fitMode,
      align
    );
    const scalePct = Math.round(((placed.scaleX + placed.scaleY) / 2) * 100);
    return {
      tw,
      th,
      leftGutter,
      rightGutter,
      mt,
      mb,
      ml,
      mr,
      placed,
      scalePct,
    };
  }, [
    paperSize,
    customW,
    customH,
    unit,
    scalePercent,
    orientation,
    previewSrc,
    docInfo,
    marginTop,
    marginBottom,
    marginLeft,
    marginRight,
    gutterMm,
    alternateGutter,
    previewSide,
    fitMode,
    align,
  ]);

  const resolvedBgHex =
    bgColor === 'white'
      ? '#ffffff'
      : bgColor === 'cream'
      ? '#fffbf0'
      : bgColor === 'dark'
      ? '#111827'
      : bgColor === 'custom'
      ? customBgHex
      : null;

  const resizeSingleFile = async (
    file: File,
    signal: AbortSignal,
    onStep: (done: number, total: number) => void
  ): Promise<{
    filename: string;
    bytes: Uint8Array;
    pageCount: number;
    resizedCount: number;
    firstTargetMm: string;
    avgScalePct: number;
  }> => {
    const buf = await file.arrayBuffer();
    const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
    const outDoc = await PDFDocument.create();
    const srcPages = srcDoc.getPages();
    const total = srcPages.length;
    const customSet = scope === 'custom' ? parsePageRangeFilter(pageRange, total) : null;

    // Build per-file DocSizeInfo so batch files match their own sizes properly
    const allSizes = srcPages.map((p) => {
      const s = p.getSize();
      return { w: s.width, h: s.height };
    });
    const localDocInfo: DocSizeInfo | null =
      allSizes.length > 0
        ? {
            pageCount: total,
            firstW: allSizes[0].w,
            firstH: allSizes[0].h,
            minWPt: Math.min(...allSizes.map((s) => s.w)),
            maxWPt: Math.max(...allSizes.map((s) => s.w)),
            minHPt: Math.min(...allSizes.map((s) => s.h)),
            maxHPt: Math.max(...allSizes.map((s) => s.h)),
            sizes: allSizes,
            isMixed: false,
          }
        : null;

    const mtPt = Math.max(0, marginTop) * PT_PER_MM;
    const mbPt = Math.max(0, marginBottom) * PT_PER_MM;
    const mlPt = Math.max(0, marginLeft) * PT_PER_MM;
    const mrPt = Math.max(0, marginRight) * PT_PER_MM;
    const gutterPt = Math.max(0, gutterMm) * PT_PER_MM;
    const bWidth = getBorderWidthPt(borderStyle);
    const borderRgb = hexToRgbTuple(borderHex);
    const bgRgb = resolvedBgHex ? hexToRgbTuple(resolvedBgHex) : null;
    const slugFont = drawPrintSlug ? await outDoc.embedFont(StandardFonts.Helvetica) : null;

    let resizedCount = 0;
    let firstTargetMm = '';
    let scaleSum = 0;

    for (let i = 0; i < total; i++) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const pNum = i + 1;
      const inScope =
        scope === 'all' ||
        (scope === 'odd' && pNum % 2 === 1) ||
        (scope === 'even' && pNum % 2 === 0) ||
        (scope === 'custom' && (!customSet || customSet.has(pNum)));

      if (!inScope) {
        if (unselectedAction === 'keep') {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
        }
        onStep(pNum, total);
        continue;
      }

      const sp = srcPages[i];
      const { width: rawSw, height: rawSh } = sp.getSize();
      const swapped = rotation === 90 || rotation === 270;
      const effSw = swapped ? rawSh : rawSw;
      const effSh = swapped ? rawSw : rawSh;

      const { tw, th } = resolveTargetForPage(
        paperSize,
        customW,
        customH,
        unit,
        scalePercent,
        orientation,
        effSw,
        effSh,
        localDocInfo
      );

      if (!firstTargetMm) {
        firstTargetMm = `${ptToMm(tw)}×${ptToMm(th)} mm`;
      }

      const page = outDoc.addPage([tw, th]);

      if (bgRgb) {
        page.drawRectangle({
          x: 0,
          y: 0,
          width: tw,
          height: th,
          color: rgb(bgRgb.r, bgRgb.g, bgRgb.b),
        });
      }

      const isEven = pNum % 2 === 0;
      const leftGutter = alternateGutter && isEven ? 0 : gutterPt;
      const rightGutter = alternateGutter && isEven ? gutterPt : 0;

      const availX = mlPt + leftGutter;
      const availY = mbPt;
      const availW = Math.max(20, tw - mlPt - mrPt - leftGutter - rightGutter);
      const availH = Math.max(20, th - mtPt - mbPt);

      const placed = computePlacement(effSw, effSh, availX, availY, availW, availH, fitMode, align);
      scaleSum += ((placed.scaleX + placed.scaleY) / 2) * 100;

      // Map desired visual box [placed.x, placed.y, placed.w, placed.h] to pdf-lib CCW rotation anchor
      let drawX = placed.x;
      let drawY = placed.y;
      let drawW = placed.w;
      let drawH = placed.h;
      if (rotation === 90) {
        drawW = placed.h;
        drawH = placed.w;
        drawX = placed.x + placed.w;
        drawY = placed.y;
      } else if (rotation === 180) {
        drawX = placed.x + placed.w;
        drawY = placed.y + placed.h;
      } else if (rotation === 270) {
        drawW = placed.h;
        drawH = placed.w;
        drawX = placed.x;
        drawY = placed.y + placed.h;
      }

      const embedded = await outDoc.embedPage(sp);
      page.drawPage(embedded, {
        x: drawX,
        y: drawY,
        width: drawW,
        height: drawH,
        ...(rotation !== 0 ? { rotate: degrees(rotation) } : {}),
      });

      if (bWidth > 0) {
        page.drawRectangle({
          x: Math.max(bWidth / 2, placed.x),
          y: Math.max(bWidth / 2, placed.y),
          width: Math.min(tw - bWidth, placed.w),
          height: Math.min(th - bWidth, placed.h),
          borderColor: rgb(borderRgb.r, borderRgb.g, borderRgb.b),
          borderWidth: bWidth,
        });
      }

      if (drawCropMarks) {
        const len = 10;
        const inset = 4;
        const col = bgColor === 'dark' ? rgb(0.85, 0.88, 0.9) : rgb(0.22, 0.27, 0.3);
        const corners = [
          [inset, inset, 1, 1],
          [tw - inset, inset, -1, 1],
          [inset, th - inset, 1, -1],
          [tw - inset, th - inset, -1, -1],
        ];
        for (const [cx, cy, dx, dy] of corners) {
          page.drawLine({
            start: { x: cx, y: cy },
            end: { x: cx + dx * len, y: cy },
            thickness: 0.5,
            color: col,
          });
          page.drawLine({
            start: { x: cx, y: cy },
            end: { x: cx, y: cy + dy * len },
            thickness: 0.5,
            color: col,
          });
        }
      }

      if (drawPrintSlug && slugFont) {
        const textCol = bgColor === 'dark' ? rgb(0.75, 0.8, 0.85) : rgb(0.4, 0.45, 0.5);
        const slugText = `${ptToMm(tw)}x${ptToMm(th)} mm  |  p.${pNum}/${total}`;
        page.drawText(slugText, {
          x: Math.max(16, tw / 2 - 44),
          y: 5,
          size: 6,
          font: slugFont,
          color: textCol,
        });
      }

      resizedCount++;
      if (i % 4 === 0 || i === total - 1) {
        onStep(pNum, total);
        await yieldToMain();
      }
    }

    if (outDoc.getPageCount() === 0) {
      throw new Error(
        ar
          ? 'لم تتطابق أي صفحة مع النطاق المحدد. يرجى مراجعة أرقام الصفحات.'
          : 'No pages matched the selected range.'
      );
    }

    const bytes = await outDoc.save({ useObjectStreams: true });
    const tag =
      paperSize === 'Custom'
        ? `${ptToMm(toPoints(customW, unit))}x${ptToMm(toPoints(customH, unit))}mm`
        : paperSize === 'scale-pct'
        ? `${scalePercent}pct`
        : paperSize;
    return {
      filename: `${baseName(file.name)}-${tag}.pdf`,
      bytes,
      pageCount: outDoc.getPageCount(),
      resizedCount,
      firstTargetMm: firstTargetMm || `${ptToMm(previewGeometry.tw)}×${ptToMm(previewGeometry.th)} mm`,
      avgScalePct: resizedCount > 0 ? Math.round(scaleSum / resizedCount) : 100,
    };
  };

  const handleRun = async () => {
    if (!files[0]) {
      setError(ar ? 'يرجى اختيار ملف PDF أولاً.' : 'Please select a PDF file first.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(4);
    setProgressMeta(null);
    setProgressLabel('');

    try {
      if (files.length === 1) {
        let tracker: EmaProgressTracker | null = null;
        const res = await resizeSingleFile(files[0], controller.signal, (done, total) => {
          if (!tracker) {
            tracker = new EmaProgressTracker(total, { unitLabel: ar ? 'صفحة/ث' : 'p/s' });
          }
          setProgressMeta(tracker.record(done));
          setProgress(Math.max(4, Math.round((done / Math.max(1, total)) * 96)));
          setProgressLabel(
            ar ? `تغيير مقاس صفحة ${done} من ${total}...` : `Resizing page ${done} of ${total}...`
          );
        });
        setProgress(100);
        setSuccess(
          ar
            ? `تم توحيد ${res.resizedCount} صفحة إلى ${res.firstTargetMm} (مقياس التحجيم: ${res.avgScalePct}%) بدقة متجهية كاملة.`
            : `Resized ${res.resizedCount} pages to ${res.firstTargetMm} (scale: ${res.avgScalePct}%) with vector fidelity.`
        );
        onPreview({
          kind: 'pdf',
          bytes: res.bytes,
          filename: res.filename,
          mime: 'application/pdf',
          originalSize: files[0].size,
          originalPages: docInfo?.pageCount || res.pageCount,
        });
        return;
      }

      const zip = new JSZip();
      const entries: { name: string; bytes: Uint8Array; mime: string }[] = [];
      let totalOrigSize = 0;
      const batchTracker = new EmaProgressTracker(files.length, { unitLabel: ar ? 'ملف/ث' : 'file/s' });

      for (let idx = 0; idx < files.length; idx++) {
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const f = files[idx];
        totalOrigSize += f.size;
        setProgressLabel(
          ar
            ? `تغيير مقاس ملف ${idx + 1} من ${files.length}: ${f.name}`
            : `Resizing ${idx + 1}/${files.length}: ${f.name}`
        );
        const res = await resizeSingleFile(f, controller.signal, (done, total) => {
          setProgress(Math.round(((idx + done / Math.max(1, total)) / files.length) * 95));
        });
        zip.file(res.filename, res.bytes);
        entries.push({ name: res.filename, bytes: res.bytes, mime: 'application/pdf' });
        setProgressMeta(batchTracker.record(idx + 1));
        await yieldToMain();
      }

      const zipBytes = await zip.generateAsync({ type: 'uint8array' });
      setProgress(100);
      setSuccess(
        ar
          ? `تم تغيير مقاس ${files.length} ملفات دفعة واحدة في أرشيف ZIP.`
          : `Resized ${files.length} PDFs in a batch ZIP.`
      );
      onPreview({
        kind: 'zip',
        bytes: zipBytes,
        filename: `nova-${paperSize}-${files.length}-files.zip`,
        mime: 'application/zip',
        originalSize: totalOrigSize,
        summaryNote: ar
          ? `توحيد مقاس ${files.length} ملفات (${paperSize})`
          : `Batch resize (${files.length} PDFs)`,
        zipEntries: entries,
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setError(ar ? 'تم إلغاء العملية.' : 'Operation cancelled.');
      } else {
        setError((e as Error).message);
      }
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const resetAll = () => {
    setActiveProfile('a4-print');
    setPaperSize('A4');
    setUnit('mm');
    setCustomW(210);
    setCustomH(297);
    setScalePercent(100);
    setOrientation('auto');
    setFitMode('contain');
    setAlign('center');
    setRotation(0);
    setMarginsLinked(true);
    setUniformMargin(0);
    setGutterMm(0);
    setAlternateGutter(true);
    setBgColor('white');
    setBorderStyle('none');
    setDrawCropMarks(false);
    setDrawPrintSlug(false);
    setScope('all');
    setPageRange('');
    setUnselectedAction('keep');
  };

  const profiles: Array<{ id: SizeProfileId; label: string }> = [
    { id: 'a4-print', label: ar ? 'A4 طباعة' : 'A4 Print' },
    { id: 'a5-booklet', label: ar ? 'A5 كتيّب' : 'A5 Booklet' },
    { id: 'slide-16x9', label: ar ? 'شرائح 16:9' : '16:9 Slides' },
    { id: 'social-sq', label: ar ? 'مربع 1:1' : '1:1 Square' },
    { id: 'match-first', label: ar ? 'مطابقة الأولى' : 'Match p.1' },
    { id: 'scale-pct', label: ar ? 'تحجيم %' : 'Scale %' },
  ];

  const isRotSwapped = rotation === 90 || rotation === 270;

  return (
    <div className="space-y-5 min-w-0">
      <FileDrop
        accept="application/pdf,.pdf"
        multiple
        files={files}
        onFilesChange={setFiles}
        label={
          ar
            ? 'اسحب ملف PDF أو عدة ملفات لتغيير مقاسها دفعة واحدة'
            : 'Drop one or multiple PDFs to resize together'
        }
      />

      {docInfo && (
        <div className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
          <span>
            {x.totalPages}: {docInfo.pageCount}
          </span>
          <span>·</span>
          <span>
            {ar ? 'المقاس الأصلي' : 'Source'}: {ptToMm(previewSrc.rawW)} × {ptToMm(previewSrc.rawH)} mm
          </span>
          <span>→</span>
          <span>
            {ar ? 'الجديد' : 'Target'}: {ptToMm(previewGeometry.tw)} × {ptToMm(previewGeometry.th)} mm (
            {ptToIn(previewGeometry.tw)}×{ptToIn(previewGeometry.th)} in)
          </span>
          <span>·</span>
          <span className="text-slate-600 dark:text-slate-300">
            {ar ? 'مقياس التحجيم' : 'Scale'}: {previewGeometry.scalePct}%
          </span>
          {docInfo.isMixed && (
            <span className="text-amber-700 dark:text-amber-300">
              · {ar ? 'مقاسات مختلطة في الملف' : 'Mixed page sizes detected'}
            </span>
          )}
        </div>
      )}

      {/* Quick One-Tap Profiles */}
      <div className="flex flex-wrap gap-2">
        {profiles.map((p) => {
          const active = activeProfile === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => applyProfile(p.id)}
              className={`min-h-[38px] px-3 rounded-lg border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0f766e] border-[#0f766e] text-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0f766e]'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Main Split: Controls + Live Real-Page Geometry Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch min-w-0">
        <div className="lg:col-span-2 p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
          {/* Row 1: Size, Orientation, Fit Mode */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'المقاس القياسي أو الذكي' : 'Target Size'}
              </span>
              <select
                value={paperSize}
                onChange={(e) => {
                  setPaperSize(e.target.value);
                  setActiveProfile(null);
                }}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                {PRESET_SIZES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {ar ? s.labelAr : s.labelEn}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'اتجاه الصفحة' : 'Orientation'}
              </span>
              <select
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as OrientationMode)}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="auto">{ar ? 'تلقائي حسب كل صفحة' : 'Auto per page'}</option>
                <option value="portrait">{ar ? 'عمودي (Portrait)' : 'Portrait'}</option>
                <option value="landscape">{ar ? 'أفقي (Landscape)' : 'Landscape'}</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'ملاءمة المحتوى' : 'Fit Mode'}
              </span>
              <select
                value={fitMode}
                onChange={(e) => setFitMode(e.target.value as FitMode)}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="contain">{ar ? 'احتواء كامل بدون قص' : 'Contain (no crop)'}</option>
                <option value="cover">{ar ? 'ملء الصفحة بالكامل' : 'Cover (fill sheet)'}</option>
                <option value="stretch">{ar ? 'تمديد لتطابق الأبعاد' : 'Stretch to fit'}</option>
                <option value="original">{ar ? 'الحجم الأصلي مع هوامش' : 'Original size (margins)'}</option>
              </select>
            </label>
          </div>

          {/* Conditional Scale Percentage Slider */}
          {paperSize === 'scale-pct' && (
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                <span>{ar ? 'نسبة التكبير / التصغير' : 'Scale Percentage'}</span>
                <span className="text-[#0f766e] dark:text-[#2dd4bf]">{scalePercent}%</span>
              </div>
              <input
                type="range"
                min={25}
                max={300}
                step={5}
                value={scalePercent}
                onChange={(e) => setScalePercent(Number(e.target.value))}
                className="w-full accent-[#0f766e]"
              />
              <div className="flex flex-wrap gap-1.5">
                {[50, 70, 75, 100, 125, 150, 200].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setScalePercent(v)}
                    className={`min-h-[32px] px-2.5 rounded-md text-[11px] font-bold tabular-nums border cursor-pointer ${
                      scalePercent === v
                        ? 'bg-[#0f766e] border-[#0f766e] text-white'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {v}%
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Conditional Custom Dimensions */}
          {paperSize === 'Custom' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end pt-1">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {ar ? 'العرض' : 'Width'}
                </span>
                <input
                  type="number"
                  min={1}
                  value={customW}
                  onChange={(e) => setCustomW(Number(e.target.value) || 1)}
                  className="nova-input py-1.5 text-xs tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {ar ? 'الارتفاع' : 'Height'}
                </span>
                <input
                  type="number"
                  min={1}
                  value={customH}
                  onChange={(e) => setCustomH(Number(e.target.value) || 1)}
                  className="nova-input py-1.5 text-xs tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {ar ? 'الوحدة' : 'Unit'}
                </span>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as SizeUnit)}
                  className="nova-input py-1.5 text-xs font-semibold"
                >
                  <option value="mm">mm</option>
                  <option value="cm">cm</option>
                  <option value="in">inch</option>
                  <option value="pt">pt</option>
                </select>
              </label>
              <button
                type="button"
                onClick={() => {
                  setCustomW(customH);
                  setCustomH(customW);
                }}
                className="nova-btn-secondary py-1.5 px-3 text-xs min-h-[44px]"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>{ar ? 'عكس الأبعاد' : 'Swap'}</span>
              </button>
            </div>
          )}

          {/* Margins (Linked / Independent) + Binding Gutter + Rotation */}
          <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'الهوامش الداخلية (mm)' : 'Padding Margins (mm)'}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (!marginsLinked) setUniformMargin(marginTop);
                  setMarginsLinked(!marginsLinked);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer"
              >
                {marginsLinked ? <Link2 className="w-3.5 h-3.5" /> : <Unlink2 className="w-3.5 h-3.5" />}
                <span>
                  {marginsLinked
                    ? ar
                      ? 'فصل كل جهة'
                      : 'Unlink sides'
                    : ar
                    ? 'توحيد الهوامش'
                    : 'Link all sides'}
                </span>
              </button>
            </div>

            {marginsLinked ? (
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex justify-between tabular-nums">
                  <span>{ar ? 'الجميع' : 'All sides'}</span>
                  <span>{marginTop} mm</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={40}
                  value={marginTop}
                  onChange={(e) => setUniformMargin(Number(e.target.value))}
                  className="w-full accent-[#0f766e]"
                />
              </label>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: ar ? 'أعلى' : 'Top', val: marginTop, set: setMarginTop },
                  { label: ar ? 'أسفل' : 'Bottom', val: marginBottom, set: setMarginBottom },
                  { label: ar ? 'يسار' : 'Left', val: marginLeft, set: setMarginLeft },
                  { label: ar ? 'يمين' : 'Right', val: marginRight, set: setMarginRight },
                ].map((m) => (
                  <label key={m.label} className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex justify-between tabular-nums">
                      <span>{m.label}</span>
                      <span>{m.val}</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={m.val}
                      onChange={(e) => m.set(Number(e.target.value))}
                      className="w-full accent-[#0f766e]"
                    />
                  </label>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
                  <span>{ar ? 'هامش التجليد (mm)' : 'Binding Gutter (mm)'}</span>
                  <span>{gutterMm} mm</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={30}
                  value={gutterMm}
                  onChange={(e) => setGutterMm(Number(e.target.value))}
                  className="w-full accent-[#0f766e]"
                />
              </label>

              <div className="space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>{ar ? 'تدوير المحتوى' : 'Content Rotation'}</span>
                </span>
                <div className="grid grid-cols-4 gap-1.5" dir="ltr">
                  {([0, 90, 180, 270] as RotationDeg[]).map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => setRotation(deg)}
                      className={`min-h-[36px] rounded-md text-xs font-bold tabular-nums border cursor-pointer ${
                        rotation === deg
                          ? 'bg-[#0f766e] border-[#0f766e] text-white'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Background & Border Styling */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                {ar ? 'لون خلفية الصفحة' : 'Page Background'}
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value as BgColorMode)}
                  className="nova-input py-1.5 text-xs font-semibold flex-1"
                >
                  <option value="white">{ar ? 'أبيض نقي' : 'Pure white'}</option>
                  <option value="cream">{ar ? 'كريمي مريح للقراءة' : 'Warm cream'}</option>
                  <option value="dark">{ar ? 'داكن (#111827)' : 'Dark (#111827)'}</option>
                  <option value="transparent">{ar ? 'شفاف' : 'Transparent'}</option>
                  <option value="custom">{ar ? 'لون مخصص...' : 'Custom color...'}</option>
                </select>
                {bgColor === 'custom' && (
                  <input
                    type="color"
                    value={customBgHex}
                    onChange={(e) => setCustomBgHex(e.target.value)}
                    aria-label={ar ? 'اختر لون الخلفية' : 'Pick background color'}
                    className="h-10 w-11 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                  />
                )}
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                {ar ? 'إطار حول المحتوى' : 'Content Border'}
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={borderStyle}
                  onChange={(e) => setBorderStyle(e.target.value as BorderStyle)}
                  className="nova-input py-1.5 text-xs font-semibold flex-1"
                >
                  <option value="none">{ar ? 'بدون إطار' : 'No border'}</option>
                  <option value="thin">{ar ? 'إطار رفيع (0.75pt)' : 'Thin (0.75pt)'}</option>
                  <option value="medium">{ar ? 'إطار متوسط (1.5pt)' : 'Medium (1.5pt)'}</option>
                  <option value="thick">{ar ? 'إطار سميك (2.5pt)' : 'Thick (2.5pt)'}</option>
                </select>
                {borderStyle !== 'none' && (
                  <input
                    type="color"
                    value={borderHex}
                    onChange={(e) => setBorderHex(e.target.value)}
                    aria-label={ar ? 'اختر لون الإطار' : 'Pick border color'}
                    className="h-10 w-11 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Scope & Unselected Pages */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'تطبيق على' : 'Apply to'}
              </span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as PageScopeMode)}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="all">{ar ? 'كل الصفحات' : 'All pages'}</option>
                <option value="custom">{ar ? 'نطاق مخصص' : 'Custom range'}</option>
                <option value="odd">{ar ? 'الصفحات الفردية فقط' : 'Odd pages only'}</option>
                <option value="even">{ar ? 'الصفحات الزوجية فقط' : 'Even pages only'}</option>
              </select>
            </label>

            {scope === 'custom' && (
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {ar ? 'أرقام الصفحات' : 'Page range'}
                </span>
                <input
                  value={pageRange}
                  onChange={(e) => setPageRange(e.target.value)}
                  placeholder={ar ? 'مثال: 1-5, 9' : 'e.g. 1-5, 9'}
                  className="nova-input py-1.5 text-xs"
                />
              </label>
            )}

            {scope !== 'all' && (
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {ar ? 'بقية الصفحات' : 'Other pages'}
                </span>
                <select
                  value={unselectedAction}
                  onChange={(e) => setUnselectedAction(e.target.value as UnselectedAction)}
                  className="nova-input py-1.5 text-xs font-semibold"
                >
                  <option value="keep">{ar ? 'إبقاؤها بمقاسها الأصلي' : 'Keep original size'}</option>
                  <option value="drop">{ar ? 'حذفها من الملف' : 'Drop unselected'}</option>
                </select>
              </label>
            )}
          </div>

          {/* Print Options & Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={drawCropMarks}
                  onChange={(e) => setDrawCropMarks(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'علامات قص للطباعة' : 'Print crop marks'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={drawPrintSlug}
                  onChange={(e) => setDrawPrintSlug(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'طباعة الأبعاد ورقم الصفحة' : 'Print size footer'}</span>
              </label>
              {gutterMm > 0 && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alternateGutter}
                    onChange={(e) => setAlternateGutter(e.target.checked)}
                    className="accent-[#0f766e]"
                  />
                  <span>{ar ? 'تناوب الهامش (وجهين)' : 'Mirror gutter (duplex)'}</span>
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={resetAll}
              className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-[#0f766e] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{ar ? 'إعادة ضبط' : 'Reset'}</span>
            </button>
          </div>
        </div>

        {/* Live Real-Page Geometry Preview + 9-Point Alignment */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4 min-w-0">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                {ar ? 'معاينة حيّة للصفحة' : 'Live Preview'}
              </span>
              {docInfo && docInfo.pageCount > 1 && (
                <div className="inline-flex items-center gap-1 text-[11px] font-bold tabular-nums text-slate-600 dark:text-slate-300">
                  <button
                    type="button"
                    aria-label={ar ? 'الصفحة السابقة' : 'Previous page'}
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    disabled={previewPage <= 1}
                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <span>
                    {previewPage}/{docInfo.pageCount}
                  </span>
                  <button
                    type="button"
                    aria-label={ar ? 'الصفحة التالية' : 'Next page'}
                    onClick={() => setPreviewPage((p) => Math.min(docInfo.pageCount, p + 1))}
                    disabled={previewPage >= docInfo.pageCount}
                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {gutterMm > 0 && alternateGutter && (
              <div className="grid grid-cols-2 gap-1 text-[11px] font-bold">
                {(['odd', 'even'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setPreviewSide(side)}
                    className={`min-h-[28px] rounded border cursor-pointer ${
                      previewSide === side
                        ? 'bg-[#0f766e] border-[#0f766e] text-white'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {side === 'odd' ? (ar ? 'وجه فردي' : 'Odd side') : ar ? 'وجه زوجي' : 'Even side'}
                  </button>
                ))}
              </div>
            )}

            <div className="h-48 flex items-center justify-center">
              <div
                className={`relative rounded-sm border border-slate-300 dark:border-slate-600 overflow-hidden ${
                  bgColor === 'transparent' ? 'bg-slate-100/60 dark:bg-slate-800/60' : ''
                }`}
                style={{
                  backgroundColor: resolvedBgHex || undefined,
                  aspectRatio: `${previewGeometry.tw} / ${previewGeometry.th}`,
                  height: previewGeometry.th >= previewGeometry.tw ? '100%' : 'auto',
                  width: previewGeometry.tw > previewGeometry.th ? '100%' : 'auto',
                  maxHeight: '100%',
                  maxWidth: '100%',
                }}
              >
                {/* Gutter shading */}
                {previewGeometry.leftGutter > 0 && (
                  <div
                    className="absolute top-0 bottom-0 left-0 bg-amber-400/25 border-r border-dashed border-amber-500/60 pointer-events-none"
                    style={{ width: `${(previewGeometry.leftGutter / previewGeometry.tw) * 100}%` }}
                  />
                )}
                {previewGeometry.rightGutter > 0 && (
                  <div
                    className="absolute top-0 bottom-0 right-0 bg-amber-400/25 border-l border-dashed border-amber-500/60 pointer-events-none"
                    style={{ width: `${(previewGeometry.rightGutter / previewGeometry.tw) * 100}%` }}
                  />
                )}

                {/* Crop marks preview */}
                {drawCropMarks && (
                  <>
                    <div className="absolute top-1 left-1 w-2.5 h-2.5 border-t border-l border-slate-500/80 pointer-events-none" />
                    <div className="absolute top-1 right-1 w-2.5 h-2.5 border-t border-r border-slate-500/80 pointer-events-none" />
                    <div className="absolute bottom-1 left-1 w-2.5 h-2.5 border-b border-l border-slate-500/80 pointer-events-none" />
                    <div className="absolute bottom-1 right-1 w-2.5 h-2.5 border-b border-r border-slate-500/80 pointer-events-none" />
                  </>
                )}

                {/* Placed PDF Content */}
                <div
                  className="absolute flex items-center justify-center overflow-hidden"
                  style={{
                    left: `${(previewGeometry.placed.x / previewGeometry.tw) * 100}%`,
                    bottom: `${(previewGeometry.placed.y / previewGeometry.th) * 100}%`,
                    width: `${(previewGeometry.placed.w / previewGeometry.tw) * 100}%`,
                    height: `${(previewGeometry.placed.h / previewGeometry.th) * 100}%`,
                    border:
                      borderStyle !== 'none'
                        ? `${Math.max(1, getBorderWidthPt(borderStyle))}px solid ${borderHex}`
                        : '1px dashed rgba(15,118,110,0.65)',
                    backgroundColor: previewThumbUrl ? '#ffffff' : 'rgba(20,184,166,0.14)',
                  }}
                >
                  {previewThumbUrl ? (
                    <img
                      src={previewThumbUrl}
                      alt={ar ? 'معاينة الصفحة' : 'Page preview'}
                      referrerPolicy="no-referrer"
                      className="max-w-none pointer-events-none select-none"
                      style={{
                        width: isRotSwapped
                          ? `${(previewGeometry.placed.h / Math.max(1, previewGeometry.placed.w)) * 100}%`
                          : '100%',
                        height: isRotSwapped
                          ? `${(previewGeometry.placed.w / Math.max(1, previewGeometry.placed.h)) * 100}%`
                          : '100%',
                        objectFit: 'fill',
                        transform: rotation ? `rotate(${-rotation}deg)` : undefined,
                      }}
                    />
                  ) : (
                    <span className="text-[9px] font-bold text-[#0f766e] tabular-nums opacity-90 px-1 text-center">
                      {previewBusy ? '...' : `${ptToMm(previewSrc.w)}×${ptToMm(previewSrc.h)}`}
                    </span>
                  )}
                </div>

                {/* Print slug preview */}
                {drawPrintSlug && (
                  <div className="absolute bottom-0.5 inset-x-0 text-center text-[6px] font-mono text-slate-500 pointer-events-none">
                    {ptToMm(previewGeometry.tw)}×{ptToMm(previewGeometry.th)} mm · p.{previewPage}
                  </div>
                )}
              </div>
            </div>

            <p className="text-[11px] font-bold text-center text-slate-500 dark:text-slate-400 tabular-nums">
              {ptToMm(previewGeometry.tw)} × {ptToMm(previewGeometry.th)} mm · {previewGeometry.scalePct}%
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block text-center">
              {ar ? 'موضع المحتوى داخل الصفحة' : 'Content Alignment'}
            </span>
            <div className="grid grid-cols-3 gap-1.5 max-w-[126px] mx-auto" dir="ltr">
              {ALIGN_CELLS.map((cell) => {
                const active = align === cell;
                return (
                  <button
                    key={cell}
                    type="button"
                    aria-label={cell}
                    onClick={() => setAlign(cell)}
                    className={`h-9 rounded-md border transition-colors cursor-pointer flex items-center justify-center ${
                      active
                        ? 'bg-[#0f766e] border-[#0f766e] text-white'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-[#0f766e]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        active ? 'bg-white' : 'bg-slate-400'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <StatusAlert error={error} success={success} />

      {loading && (
        <ProgressBar
          value={progress}
          label={progressLabel || (ar ? 'جارٍ تغيير مقاس الصفحات...' : 'Resizing pages...')}
          currentStep={progressMeta?.currentStep}
          totalSteps={progressMeta?.totalSteps}
          elapsedSeconds={progressMeta?.elapsedSeconds}
          estimatedSecondsRemaining={progressMeta?.estimatedSecondsRemaining}
          speedText={progressMeta?.speedText}
          onCancel={() => abortRef.current?.abort()}
        />
      )}

      <button
        type="button"
        disabled={loading || !files[0]}
        onClick={() => void handleRun()}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Maximize2 className="w-4 h-4" />}
        <span>
          {files.length > 1
            ? ar
              ? `تغيير مقاس ${files.length} ملفات`
              : `Resize ${files.length} PDFs`
            : ar
            ? 'تغيير المقاس ومعاينة'
            : 'Resize & Preview PDF'}
        </span>
      </button>
    </div>
  );
}

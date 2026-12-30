import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type * as pdfjsLib from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Loader2,
  RotateCcw,
  Scissors,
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

type SheetSizeId = 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal' | 'Tabloid';
type SheetOrientation = 'auto' | 'landscape' | 'portrait';
type FlowOrder = 'rtl-row' | 'ltr-row' | 'rtl-col' | 'ltr-col';
type CellBorderStyle = 'none' | 'thin' | 'medium' | 'dashed';
type CellFitMode = 'contain' | 'cover' | 'stretch';
type SheetBgMode = 'white' | 'cream' | 'custom';
type PageScopeMode = 'all' | 'custom' | 'odd' | 'even';
type PresetId = 'study-4' | 'slides-2' | 'eco-6' | 'cards-8' | 'compact-9' | 'grid-16';

const PT_PER_MM = 72 / 25.4;

const SHEET_SIZES: Record<SheetSizeId, { label: string; w: number; h: number }> = {
  A4: { label: 'A4 (210 × 297 mm)', w: 595.28, h: 841.89 },
  A3: { label: 'A3 (297 × 420 mm)', w: 841.89, h: 1190.55 },
  A5: { label: 'A5 (148 × 210 mm)', w: 419.53, h: 595.28 },
  Letter: { label: 'Letter (8.5 × 11 in)', w: 612, h: 792 },
  Legal: { label: 'Legal (8.5 × 14 in)', w: 612, h: 1008 },
  Tabloid: { label: 'Tabloid (11 × 17 in)', w: 792, h: 1224 },
};

const GRID_OPTIONS: Array<{ id: string; count: number; cols: number; rows: number; labelAr: string; labelEn: string }> = [
  { id: '2h', count: 2, cols: 2, rows: 1, labelAr: '2 (2×1 أفقي)', labelEn: '2-up (2×1)' },
  { id: '2v', count: 2, cols: 1, rows: 2, labelAr: '2 (1×2 عمودي)', labelEn: '2-up (1×2)' },
  { id: '4', count: 4, cols: 2, rows: 2, labelAr: '4 (2×2)', labelEn: '4-up (2×2)' },
  { id: '6h', count: 6, cols: 3, rows: 2, labelAr: '6 (3×2)', labelEn: '6-up (3×2)' },
  { id: '6v', count: 6, cols: 2, rows: 3, labelAr: '6 (2×3)', labelEn: '6-up (2×3)' },
  { id: '8', count: 8, cols: 4, rows: 2, labelAr: '8 (4×2)', labelEn: '8-up (4×2)' },
  { id: '9', count: 9, cols: 3, rows: 3, labelAr: '9 (3×3)', labelEn: '9-up (3×3)' },
  { id: '12', count: 12, cols: 4, rows: 3, labelAr: '12 (4×3)', labelEn: '12-up (4×3)' },
  { id: '16', count: 16, cols: 4, rows: 4, labelAr: '16 (4×4)', labelEn: '16-up (4×4)' },
];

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

/**
 * Returns ordered (col, row) positions where row 0 is the TOP row on the sheet.
 */
function buildSlotOrder(cols: number, rows: number, order: FlowOrder): Array<{ col: number; row: number }> {
  const slots: Array<{ col: number; row: number }> = [];
  if (order === 'rtl-row') {
    for (let r = 0; r < rows; r++) {
      for (let c = cols - 1; c >= 0; c--) slots.push({ col: c, row: r });
    }
  } else if (order === 'ltr-row') {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) slots.push({ col: c, row: r });
    }
  } else if (order === 'rtl-col') {
    for (let c = cols - 1; c >= 0; c--) {
      for (let r = 0; r < rows; r++) slots.push({ col: c, row: r });
    }
  } else {
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) slots.push({ col: c, row: r });
    }
  }
  return slots;
}

function resolveSheetDims(
  sheetSize: SheetSizeId,
  orientation: SheetOrientation,
  cols: number,
  rows: number,
  samplePageW: number,
  samplePageH: number
): { sheetW: number; sheetH: number } {
  const base = SHEET_SIZES[sheetSize];
  const small = Math.min(base.w, base.h);
  const large = Math.max(base.w, base.h);
  if (orientation === 'landscape') return { sheetW: large, sheetH: small };
  if (orientation === 'portrait') return { sheetW: small, sheetH: large };

  // Auto: choose orientation that maximizes rendered scale of samplePage inside a grid cell
  const landCellW = large / cols;
  const landCellH = small / rows;
  const landScale = Math.min(landCellW / samplePageW, landCellH / samplePageH);

  const portCellW = small / cols;
  const portCellH = large / rows;
  const portScale = Math.min(portCellW / samplePageW, portCellH / samplePageH);

  return landScale >= portScale
    ? { sheetW: large, sheetH: small }
    : { sheetW: small, sheetH: large };
}

export function FourUpPdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { lang, isRtl, x } = useLanguage();
  const { consumeHandoffFile } = useWorkflow();
  const ar = lang === 'ar';

  const [files, setFiles] = useState<File[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [firstPageDims, setFirstPageDims] = useState<{ w: number; h: number }>({ w: 595.28, h: 841.89 });

  // Preview state
  const pdfProxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const [previewSheet, setPreviewSheet] = useState(1);
  const [previewThumbs, setPreviewThumbs] = useState<Record<number, string>>({});
  const [previewBusy, setPreviewBusy] = useState(false);

  // Grid & layout options
  const [activePreset, setActivePreset] = useState<PresetId | null>('study-4');
  const [gridId, setGridId] = useState('4');
  const [sheetSize, setSheetSize] = useState<SheetSizeId>('A4');
  const [orientation, setOrientation] = useState<SheetOrientation>('auto');
  const [flowOrder, setFlowOrder] = useState<FlowOrder>(isRtl ? 'rtl-row' : 'ltr-row');
  const [fitMode, setFitMode] = useState<CellFitMode>('contain');

  // Spacing & gutter
  const [outerMarginMm, setOuterMarginMm] = useState(6);
  const [cellGapMm, setCellGapMm] = useState(4);
  const [gutterMm, setGutterMm] = useState(0);
  const [alternateGutter, setAlternateGutter] = useState(true);

  // Framing & print guides
  const [borderStyle, setBorderStyle] = useState<CellBorderStyle>('thin');
  const [borderHex, setBorderHex] = useState('#94a3b8');
  const [drawCutLines, setDrawCutLines] = useState(false);
  const [drawCellNumbers, setDrawCellNumbers] = useState(false);
  const [drawSheetFooter, setDrawSheetFooter] = useState(false);
  const [bgMode, setBgMode] = useState<SheetBgMode>('white');
  const [customBgHex, setCustomBgHex] = useState('#ffffff');

  // Page scope
  const [scope, setScope] = useState<PageScopeMode>('all');
  const [pageRange, setPageRange] = useState('');

  // Runtime
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMeta, setProgressMeta] = useState<EtaSnapshot | null>(null);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setFlowOrder(isRtl ? 'rtl-row' : 'ltr-row');
  }, [isRtl]);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`${x.receivedFile}: "${incoming.name}"`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load metadata + PDF.js proxy for preview
  useEffect(() => {
    setError('');
    setTotalPages(0);
    setPreviewThumbs({});
    setPreviewSheet(1);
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
        const proxy = await loadPdfJsDocument(buf.slice(0));
        if (cancelled) {
          await destroyPdfJsDocument(proxy);
          return;
        }
        pdfProxyRef.current = proxy;
        setTotalPages(proxy.numPages);
        const firstPage = await proxy.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        setFirstPageDims({ w: vp.width, h: vp.height });
        try {
          firstPage.cleanup();
        } catch {
          // ignore
        }
      } catch {
        // fallback when running
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      void destroyPdfJsDocument(pdfProxyRef.current);
      pdfProxyRef.current = null;
    };
  }, []);

  const gridConfig = useMemo(
    () => GRID_OPTIONS.find((g) => g.id === gridId) || GRID_OPTIONS[2],
    [gridId]
  );

  // Selected source page numbers (1-indexed)
  const selectedPageNumbers = useMemo(() => {
    if (totalPages <= 0) return Array.from({ length: gridConfig.count }, (_, i) => i + 1);
    const customSet = scope === 'custom' ? parsePageRangeFilter(pageRange, totalPages) : null;
    const list: number[] = [];
    for (let p = 1; p <= totalPages; p++) {
      if (scope === 'odd' && p % 2 === 0) continue;
      if (scope === 'even' && p % 2 !== 0) continue;
      if (scope === 'custom' && customSet && !customSet.has(p)) continue;
      list.push(p);
    }
    return list;
  }, [totalPages, scope, pageRange, gridConfig.count]);

  const totalSheets = Math.max(1, Math.ceil(selectedPageNumbers.length / gridConfig.count));
  const safeSheet = Math.max(1, Math.min(totalSheets, previewSheet));
  const paperSavingsPct =
    selectedPageNumbers.length > 0 && totalPages > 0
      ? Math.max(0, Math.round((1 - totalSheets / selectedPageNumbers.length) * 100))
      : Math.round((1 - 1 / gridConfig.count) * 100);

  const previewSlice = useMemo(() => {
    const start = (safeSheet - 1) * gridConfig.count;
    return selectedPageNumbers.slice(start, start + gridConfig.count);
  }, [safeSheet, gridConfig.count, selectedPageNumbers]);

  // Render thumbnails only for the pages visible on the currently previewed sheet
  useEffect(() => {
    const proxy = pdfProxyRef.current;
    if (!proxy || totalPages === 0 || previewSlice.length === 0) return;
    let cancelled = false;
    setPreviewBusy(true);

    (async () => {
      const next: Record<number, string> = {};
      const maxSide = gridConfig.count >= 9 ? 160 : gridConfig.count >= 6 ? 210 : 280;
      for (const pNum of previewSlice) {
        if (cancelled) return;
        if (previewThumbs[pNum]) {
          next[pNum] = previewThumbs[pNum];
          continue;
        }
        let page: pdfjsLib.PDFPageProxy | null = null;
        let canvas: HTMLCanvasElement | null = null;
        try {
          page = await proxy.getPage(pNum);
          const baseVp = page.getViewport({ scale: 1 });
          const scale = Math.max(0.18, Math.min(0.9, maxSide / Math.max(baseVp.width, baseVp.height)));
          const vp = page.getViewport({ scale });
          canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(vp.width));
          canvas.height = Math.max(1, Math.floor(vp.height));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
            if (!cancelled) next[pNum] = canvas.toDataURL('image/jpeg', 0.72);
          }
        } catch {
          // leave blank placeholder
        } finally {
          releaseCanvas(canvas);
          try {
            page?.cleanup();
          } catch {
            // ignore
          }
        }
      }
      if (!cancelled) {
        setPreviewThumbs((prev) => ({ ...prev, ...next }));
        setPreviewBusy(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalPages, previewSlice.join(','), gridConfig.count]);

  const applyPreset = (id: PresetId) => {
    setActivePreset(id);
    if (id === 'study-4') {
      setGridId('4');
      setSheetSize('A4');
      setOrientation('landscape');
      setOuterMarginMm(6);
      setCellGapMm(4);
      setBorderStyle('thin');
      setDrawCutLines(false);
      setDrawCellNumbers(true);
    } else if (id === 'slides-2') {
      setGridId('2v');
      setSheetSize('A4');
      setOrientation('portrait');
      setOuterMarginMm(8);
      setCellGapMm(6);
      setBorderStyle('thin');
      setDrawCutLines(false);
      setDrawCellNumbers(true);
    } else if (id === 'eco-6') {
      setGridId('6h');
      setSheetSize('A4');
      setOrientation('landscape');
      setOuterMarginMm(4);
      setCellGapMm(2.5);
      setBorderStyle('thin');
      setDrawCutLines(false);
      setDrawCellNumbers(false);
    } else if (id === 'cards-8') {
      setGridId('8');
      setSheetSize('A4');
      setOrientation('landscape');
      setOuterMarginMm(5);
      setCellGapMm(5);
      setBorderStyle('dashed');
      setDrawCutLines(true);
      setDrawCellNumbers(false);
    } else if (id === 'compact-9') {
      setGridId('9');
      setSheetSize('A4');
      setOrientation('auto');
      setOuterMarginMm(4);
      setCellGapMm(2.5);
      setBorderStyle('thin');
      setDrawCutLines(false);
      setDrawCellNumbers(true);
    } else if (id === 'grid-16') {
      setGridId('16');
      setSheetSize('A3');
      setOrientation('landscape');
      setOuterMarginMm(5);
      setCellGapMm(2.5);
      setBorderStyle('thin');
      setDrawCutLines(false);
      setDrawCellNumbers(true);
    }
    setPreviewSheet(1);
  };

  const resetAll = () => {
    setActivePreset('study-4');
    setGridId('4');
    setSheetSize('A4');
    setOrientation('auto');
    setFlowOrder(isRtl ? 'rtl-row' : 'ltr-row');
    setFitMode('contain');
    setOuterMarginMm(6);
    setCellGapMm(4);
    setGutterMm(0);
    setAlternateGutter(true);
    setBorderStyle('thin');
    setBorderHex('#94a3b8');
    setDrawCutLines(false);
    setDrawCellNumbers(false);
    setDrawSheetFooter(false);
    setBgMode('white');
    setScope('all');
    setPageRange('');
    setPreviewSheet(1);
  };

  const previewSheetDims = useMemo(
    () =>
      resolveSheetDims(
        sheetSize,
        orientation,
        gridConfig.cols,
        gridConfig.rows,
        firstPageDims.w,
        firstPageDims.h
      ),
    [sheetSize, orientation, gridConfig.cols, gridConfig.rows, firstPageDims]
  );

  const slotOrder = useMemo(
    () => buildSlotOrder(gridConfig.cols, gridConfig.rows, flowOrder),
    [gridConfig.cols, gridConfig.rows, flowOrder]
  );

  // Map grid cell (row, col) -> slot index for visual preview
  const previewCellMap = useMemo(() => {
    const map = new Map<string, { slotIdx: number; pageNum: number | undefined }>();
    slotOrder.forEach((pos, idx) => {
      map.set(`${pos.row}-${pos.col}`, { slotIdx: idx, pageNum: previewSlice[idx] });
    });
    return map;
  }, [slotOrder, previewSlice]);

  const resolvedBgHex =
    bgMode === 'white' ? '#ffffff' : bgMode === 'cream' ? '#fffbf0' : customBgHex;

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
      const buf = await files[0].arrayBuffer();
      const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const srcPages = srcDoc.getPages();
      const docTotal = srcPages.length;

      const customSet = scope === 'custom' ? parsePageRangeFilter(pageRange, docTotal) : null;
      const chosenIndices: number[] = [];
      for (let i = 0; i < docTotal; i++) {
        const pNum = i + 1;
        if (scope === 'odd' && pNum % 2 === 0) continue;
        if (scope === 'even' && pNum % 2 !== 0) continue;
        if (scope === 'custom' && customSet && !customSet.has(pNum)) continue;
        chosenIndices.push(i);
      }

      if (chosenIndices.length === 0) {
        throw new Error(
          ar
            ? 'لم تتطابق أي صفحة مع النطاق المحدد. يرجى مراجعة أرقام الصفحات.'
            : 'No pages matched the selected range.'
        );
      }

      const firstSize = srcPages[chosenIndices[0]].getSize();
      const { sheetW, sheetH } = resolveSheetDims(
        sheetSize,
        orientation,
        gridConfig.cols,
        gridConfig.rows,
        firstSize.width,
        firstSize.height
      );

      const padPt = Math.max(0, outerMarginMm) * PT_PER_MM;
      const gapPt = Math.max(0, cellGapMm) * PT_PER_MM;
      const gutterPt = Math.max(0, gutterMm) * PT_PER_MM;
      const footerSpacePt = drawSheetFooter ? 12 : 0;
      const bgRgb = hexToRgbTuple(resolvedBgHex);
      const bRgb = hexToRgbTuple(borderHex);
      const bWidth = borderStyle === 'medium' ? 1.4 : borderStyle === 'none' ? 0 : 0.7;
      const font =
        drawCellNumbers || drawSheetFooter
          ? await outDoc.embedFont(StandardFonts.Helvetica)
          : null;

      const outSheetCount = Math.ceil(chosenIndices.length / gridConfig.count);
      const tracker = new EmaProgressTracker(outSheetCount, { unitLabel: ar ? 'ورقة/ث' : 'sh/s' });
      const orderedSlots = buildSlotOrder(gridConfig.cols, gridConfig.rows, flowOrder);

      for (let s = 0; s < outSheetCount; s++) {
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const sheetNum = s + 1;
        const isEvenSheet = sheetNum % 2 === 0;
        const leftGutter = alternateGutter && isEvenSheet ? 0 : gutterPt;
        const rightGutter = alternateGutter && isEvenSheet ? gutterPt : 0;

        const availW = Math.max(
          40,
          sheetW - padPt * 2 - leftGutter - rightGutter - gapPt * (gridConfig.cols - 1)
        );
        const availH = Math.max(
          40,
          sheetH - padPt * 2 - footerSpacePt - gapPt * (gridConfig.rows - 1)
        );
        const cellW = availW / gridConfig.cols;
        const cellH = availH / gridConfig.rows;
        const originX = padPt + leftGutter;
        const originY = padPt + footerSpacePt;

        const sheet = outDoc.addPage([sheetW, sheetH]);
        sheet.drawRectangle({
          x: 0,
          y: 0,
          width: sheetW,
          height: sheetH,
          color: rgb(bgRgb.r, bgRgb.g, bgRgb.b),
        });

        // Draw dashed scissor cut lines between rows & columns
        if (drawCutLines) {
          const cutCol = rgb(0.45, 0.5, 0.55);
          for (let c = 1; c < gridConfig.cols; c++) {
            const xMid = originX + c * cellW + (c - 0.5) * gapPt;
            sheet.drawLine({
              start: { x: xMid, y: 8 },
              end: { x: xMid, y: sheetH - 8 },
              thickness: 0.6,
              color: cutCol,
              dashArray: [5, 4],
            });
          }
          for (let r = 1; r < gridConfig.rows; r++) {
            const yMid = originY + r * cellH + (r - 0.5) * gapPt;
            sheet.drawLine({
              start: { x: 8, y: yMid },
              end: { x: sheetW - 8, y: yMid },
              thickness: 0.6,
              color: cutCol,
              dashArray: [5, 4],
            });
          }
        }

        const sliceStart = s * gridConfig.count;
        for (let k = 0; k < gridConfig.count; k++) {
          const srcIdx = chosenIndices[sliceStart + k];
          if (srcIdx === undefined) break;
          const sp = srcPages[srcIdx];
          const embedded = await outDoc.embedPage(sp);
          const { width: sw, height: sh } = sp.getSize();
          const slot = orderedSlots[k];
          const x = originX + slot.col * (cellW + gapPt);
          const y = originY + (gridConfig.rows - 1 - slot.row) * (cellH + gapPt);

          const innerPad = drawCellNumbers ? 2 : 0;
          const innerW = Math.max(10, cellW - innerPad * 2);
          const innerH = Math.max(10, cellH - innerPad * 2);

          if (fitMode === 'stretch') {
            sheet.drawPage(embedded, { x: x + innerPad, y: y + innerPad, width: innerW, height: innerH });
          } else {
            const scale =
              fitMode === 'cover'
                ? Math.max(innerW / sw, innerH / sh)
                : Math.min(innerW / sw, innerH / sh);
            const dw = sw * scale;
            const dh = sh * scale;
            sheet.drawPage(embedded, {
              x: x + (cellW - dw) / 2,
              y: y + (cellH - dh) / 2,
              width: dw,
              height: dh,
            });
          }

          if (bWidth > 0) {
            sheet.drawRectangle({
              x,
              y,
              width: cellW,
              height: cellH,
              borderColor: rgb(bRgb.r, bRgb.g, bRgb.b),
              borderWidth: bWidth,
              ...(borderStyle === 'dashed' ? { borderDashArray: [4, 3] } : {}),
            });
          }

          if (drawCellNumbers && font) {
            const label = String(srcIdx + 1);
            const boxW = Math.max(12, label.length * 5.2 + 6);
            sheet.drawRectangle({
              x: x + 3,
              y: y + cellH - 13,
              width: boxW,
              height: 10,
              color: rgb(0.06, 0.46, 0.43),
            });
            sheet.drawText(label, {
              x: x + 6,
              y: y + cellH - 10.5,
              size: 6.5,
              font,
              color: rgb(1, 1, 1),
            });
          }
        }

        if (drawSheetFooter && font) {
          const footerText = `${sheetNum} / ${outSheetCount}`;
          sheet.drawText(footerText, {
            x: sheetW / 2 - footerText.length * 2.2,
            y: Math.max(4, padPt * 0.45),
            size: 7.5,
            font,
            color: rgb(0.35, 0.42, 0.47),
          });
        }

        setProgressMeta(tracker.record(sheetNum));
        setProgress(Math.max(4, Math.round((sheetNum / outSheetCount) * 96)));
        setProgressLabel(
          ar ? `تجميع ورقة ${sheetNum} من ${outSheetCount}...` : `Building sheet ${sheetNum} of ${outSheetCount}...`
        );
        await yieldToMain();
      }

      const bytes = await outDoc.save({ useObjectStreams: true });
      const savedPct = Math.max(0, Math.round((1 - outSheetCount / chosenIndices.length) * 100));
      setProgress(100);
      setSuccess(
        ar
          ? `تم تجميع ${chosenIndices.length} صفحة في ${outSheetCount} ورقة (${gridConfig.count} في ورقة) — توفير ${savedPct}% من الورق.`
          : `Imposed ${chosenIndices.length} pages into ${outSheetCount} sheets (${savedPct}% paper saved).`
      );
      onPreview({
        kind: 'pdf',
        bytes,
        filename: `${baseName(files[0].name)}-${gridConfig.count}up.pdf`,
        mime: 'application/pdf',
        originalSize: files[0].size,
        originalPages: totalPages || chosenIndices.length,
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

  const presets: Array<{ id: PresetId; label: string }> = [
    { id: 'study-4', label: ar ? 'مذاكرة 2×2' : 'Study 2×2' },
    { id: 'slides-2', label: ar ? 'شرائح 1×2' : 'Slides 1×2' },
    { id: 'eco-6', label: ar ? 'توفير 3×2' : 'Eco 3×2' },
    { id: 'cards-8', label: ar ? 'بطاقات قص 4×2' : 'Cut cards 4×2' },
    { id: 'compact-9', label: ar ? 'مضغوط 3×3' : 'Compact 3×3' },
    { id: 'grid-16', label: ar ? 'شبكة 4×4' : 'Grid 4×4' },
  ];

  return (
    <div className="space-y-5 min-w-0">
      <FileDrop
        accept="application/pdf,.pdf"
        files={files}
        onFilesChange={setFiles}
        label={
          ar
            ? 'اسحب ملف PDF لتجميع عدة صفحات في ورقة واحدة'
            : 'Drop a PDF to arrange multiple pages per sheet'
        }
      />

      {totalPages > 0 && (
        <div className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
          <span>
            {x.totalPages}: {selectedPageNumbers.length}
          </span>
          <span>→</span>
          <span>
            {totalSheets} {ar ? 'ورقة ناتجة' : 'output sheets'}
          </span>
          <span>·</span>
          <span className="text-emerald-700 dark:text-emerald-300">
            {ar ? `توفير ${paperSavingsPct}% من الورق` : `${paperSavingsPct}% paper saved`}
          </span>
        </div>
      )}

      {/* One-Tap Presets */}
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => {
          const active = activePreset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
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

      {/* Main Split: Controls + Live Interactive Sheet Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch min-w-0">
        <div className="lg:col-span-2 p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
          {/* Row 1: Grid, Sheet Size, Orientation */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'عدد الصفحات بالورقة' : 'Pages per sheet'}
              </span>
              <select
                value={gridId}
                onChange={(e) => {
                  setGridId(e.target.value);
                  setActivePreset(null);
                  setPreviewSheet(1);
                }}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                {GRID_OPTIONS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {ar ? g.labelAr : g.labelEn}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'مقاس الورقة' : 'Sheet size'}
              </span>
              <select
                value={sheetSize}
                onChange={(e) => {
                  setSheetSize(e.target.value as SheetSizeId);
                  setActivePreset(null);
                }}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                {(Object.keys(SHEET_SIZES) as SheetSizeId[]).map((k) => (
                  <option key={k} value={k}>
                    {SHEET_SIZES[k].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'اتجاه الورقة' : 'Orientation'}
              </span>
              <select
                value={orientation}
                onChange={(e) => {
                  setOrientation(e.target.value as SheetOrientation);
                  setActivePreset(null);
                }}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="auto">{ar ? 'تلقائي لأكبر حجم' : 'Auto (largest fit)'}</option>
                <option value="landscape">{ar ? 'أفقي (Landscape)' : 'Landscape'}</option>
                <option value="portrait">{ar ? 'عمودي (Portrait)' : 'Portrait'}</option>
              </select>
            </label>
          </div>

          {/* Row 2: Order, Fit Mode, Border Style */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'ترتيب توزيع الصفحات' : 'Reading Order'}
              </span>
              <select
                value={flowOrder}
                onChange={(e) => setFlowOrder(e.target.value as FlowOrder)}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="rtl-row">{ar ? 'يمين ← يسار (صفوف)' : 'RTL rows'}</option>
                <option value="ltr-row">{ar ? 'يسار ← يمين (صفوف)' : 'LTR rows'}</option>
                <option value="rtl-col">{ar ? 'يمين ← يسار (أعمدة)' : 'RTL columns'}</option>
                <option value="ltr-col">{ar ? 'يسار ← يمين (أعمدة)' : 'LTR columns'}</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'ملاءمة المحتوى' : 'Fit mode'}
              </span>
              <select
                value={fitMode}
                onChange={(e) => setFitMode(e.target.value as CellFitMode)}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="contain">{ar ? 'احتواء كامل بدون قص' : 'Contain (no crop)'}</option>
                <option value="cover">{ar ? 'ملء الخلية' : 'Cover cell'}</option>
                <option value="stretch">{ar ? 'تمديد' : 'Stretch'}</option>
              </select>
            </label>

            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                {ar ? 'إطار الخلايا' : 'Cell border'}
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={borderStyle}
                  onChange={(e) => setBorderStyle(e.target.value as CellBorderStyle)}
                  className="nova-input py-1.5 text-xs font-semibold flex-1"
                >
                  <option value="none">{ar ? 'بدون' : 'None'}</option>
                  <option value="thin">{ar ? 'رفيع' : 'Thin'}</option>
                  <option value="medium">{ar ? 'متوسط' : 'Medium'}</option>
                  <option value="dashed">{ar ? 'متقطع للقص' : 'Dashed'}</option>
                </select>
                {borderStyle !== 'none' && (
                  <input
                    type="color"
                    value={borderHex}
                    onChange={(e) => setBorderHex(e.target.value)}
                    aria-label={ar ? 'لون الإطار' : 'Border color'}
                    className="h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Row 3: Outer Margin, Gap, Binding Gutter */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
                <span>{ar ? 'هامش الورقة' : 'Outer margin'}</span>
                <span>{outerMarginMm} mm</span>
              </span>
              <input
                type="range"
                min={0}
                max={25}
                step={0.5}
                value={outerMarginMm}
                onChange={(e) => setOuterMarginMm(Number(e.target.value))}
                className="w-full accent-[#0f766e]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
                <span>{ar ? 'المسافة بين الصفحات' : 'Cell gap'}</span>
                <span>{cellGapMm} mm</span>
              </span>
              <input
                type="range"
                min={0}
                max={15}
                step={0.5}
                value={cellGapMm}
                onChange={(e) => setCellGapMm(Number(e.target.value))}
                className="w-full accent-[#0f766e]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
                <span>{ar ? 'هامش التجليد' : 'Binding gutter'}</span>
                <span>{gutterMm} mm</span>
              </span>
              <input
                type="range"
                min={0}
                max={20}
                value={gutterMm}
                onChange={(e) => setGutterMm(Number(e.target.value))}
                className="w-full accent-[#0f766e]"
              />
            </label>
          </div>

          {/* Row 4: Scope & Sheet Background */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'الصفحات المضمّنة' : 'Page scope'}
              </span>
              <select
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value as PageScopeMode);
                  setPreviewSheet(1);
                }}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="all">{ar ? 'كل الصفحات' : 'All pages'}</option>
                <option value="custom">{ar ? 'نطاق مخصص' : 'Custom range'}</option>
                <option value="odd">{ar ? 'الفردية فقط' : 'Odd only'}</option>
                <option value="even">{ar ? 'الزوجية فقط' : 'Even only'}</option>
              </select>
            </label>

            {scope === 'custom' && (
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {ar ? 'أرقام الصفحات' : 'Range'}
                </span>
                <input
                  value={pageRange}
                  onChange={(e) => {
                    setPageRange(e.target.value);
                    setPreviewSheet(1);
                  }}
                  placeholder={ar ? 'مثال: 1-12, 15' : 'e.g. 1-12, 15'}
                  className="nova-input py-1.5 text-xs"
                />
              </label>
            )}

            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                {ar ? 'خلفية الورقة' : 'Sheet background'}
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={bgMode}
                  onChange={(e) => setBgMode(e.target.value as SheetBgMode)}
                  className="nova-input py-1.5 text-xs font-semibold flex-1"
                >
                  <option value="white">{ar ? 'أبيض نقي' : 'White'}</option>
                  <option value="cream">{ar ? 'كريمي هادئ' : 'Warm cream'}</option>
                  <option value="custom">{ar ? 'مخصص...' : 'Custom...'}</option>
                </select>
                {bgMode === 'custom' && (
                  <input
                    type="color"
                    value={customBgHex}
                    onChange={(e) => setCustomBgHex(e.target.value)}
                    aria-label={ar ? 'لون الخلفية' : 'Sheet background color'}
                    className="h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Toggles & Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={drawCutLines}
                  onChange={(e) => setDrawCutLines(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <Scissors className="w-3.5 h-3.5 text-slate-500" />
                <span>{ar ? 'خطوط قص متقطعة' : 'Cut lines'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={drawCellNumbers}
                  onChange={(e) => setDrawCellNumbers(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'ترقيم كل صفحة مصغّرة' : 'Label mini pages'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={drawSheetFooter}
                  onChange={(e) => setDrawSheetFooter(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'ترقيم الأوراق بالأسفل' : 'Sheet numbers'}</span>
              </label>
              {gutterMm > 0 && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alternateGutter}
                    onChange={(e) => setAlternateGutter(e.target.checked)}
                    className="accent-[#0f766e]"
                  />
                  <span>{ar ? 'تناوب الهامش (وجهين)' : 'Mirror gutter'}</span>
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

        {/* Live Sheet Preview */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
              {ar ? 'معاينة الورقة الناتجة' : 'Sheet Preview'}
            </span>
            {totalSheets > 1 && (
              <div className="inline-flex items-center gap-1 text-[11px] font-bold tabular-nums text-slate-600 dark:text-slate-300">
                <button
                  type="button"
                  aria-label={ar ? 'الورقة السابقة' : 'Previous sheet'}
                  onClick={() => setPreviewSheet((s) => Math.max(1, s - 1))}
                  disabled={safeSheet <= 1}
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <span>
                  {safeSheet}/{totalSheets}
                </span>
                <button
                  type="button"
                  aria-label={ar ? 'الورقة التالية' : 'Next sheet'}
                  onClick={() => setPreviewSheet((s) => Math.min(totalSheets, s + 1))}
                  disabled={safeSheet >= totalSheets}
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="h-52 flex items-center justify-center">
            <div
              className="relative rounded-sm border border-slate-300 dark:border-slate-600 overflow-hidden grid"
              dir="ltr"
              style={{
                backgroundColor: resolvedBgHex,
                aspectRatio: `${previewSheetDims.sheetW} / ${previewSheetDims.sheetH}`,
                height: previewSheetDims.sheetH >= previewSheetDims.sheetW ? '100%' : 'auto',
                width: previewSheetDims.sheetW > previewSheetDims.sheetH ? '100%' : 'auto',
                maxHeight: '100%',
                maxWidth: '100%',
                padding: `${Math.min(12, outerMarginMm * 0.7)}%`,
                gap: `${Math.min(10, cellGapMm * 0.7)}%`,
                paddingBottom: drawSheetFooter ? '12px' : undefined,
                gridTemplateColumns: `repeat(${gridConfig.cols}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${gridConfig.rows}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: gridConfig.rows }).map((_, r) =>
                Array.from({ length: gridConfig.cols }).map((__, c) => {
                  const info = previewCellMap.get(`${r}-${c}`);
                  const pNum = info?.pageNum;
                  const thumb = pNum ? previewThumbs[pNum] : undefined;
                  return (
                    <div
                      key={`${r}-${c}`}
                      className="relative flex items-center justify-center overflow-hidden min-w-0 min-h-0"
                      style={{
                        backgroundColor: pNum ? (thumb ? '#ffffff' : 'rgba(20,184,166,0.12)') : 'transparent',
                        border:
                          pNum && borderStyle !== 'none'
                            ? `${borderStyle === 'medium' ? 1.5 : 1}px ${
                                borderStyle === 'dashed' ? 'dashed' : 'solid'
                              } ${borderHex}`
                            : pNum
                            ? '1px dashed rgba(15,118,110,0.35)'
                            : undefined,
                      }}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={pNum ? `${pNum}` : ''}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full pointer-events-none select-none ${
                            fitMode === 'cover'
                              ? 'object-cover'
                              : fitMode === 'stretch'
                              ? 'object-fill'
                              : 'object-contain'
                          }`}
                        />
                      ) : pNum ? (
                        <span className="text-[10px] font-extrabold text-[#0f766e] tabular-nums">
                          {previewBusy && totalPages > 0 ? '...' : pNum}
                        </span>
                      ) : null}

                      {drawCellNumbers && pNum && (
                        <span className="absolute top-0.5 left-0.5 bg-[#0f766e] text-white text-[8px] font-bold leading-none px-1 py-0.5 rounded-[2px] tabular-nums">
                          {pNum}
                        </span>
                      )}
                    </div>
                  );
                })
              )}

              {/* Cut line overlay */}
              {drawCutLines && (
                <>
                  {Array.from({ length: gridConfig.cols - 1 }).map((_, idx) => (
                    <div
                      key={`cv-${idx}`}
                      className="absolute top-1 bottom-1 border-l border-dashed border-slate-500/70 pointer-events-none"
                      style={{ left: `${((idx + 1) / gridConfig.cols) * 100}%` }}
                    />
                  ))}
                  {Array.from({ length: gridConfig.rows - 1 }).map((_, idx) => (
                    <div
                      key={`ch-${idx}`}
                      className="absolute left-1 right-1 border-t border-dashed border-slate-500/70 pointer-events-none"
                      style={{ top: `${((idx + 1) / gridConfig.rows) * 100}%` }}
                    />
                  ))}
                </>
              )}

              {drawSheetFooter && (
                <span className="absolute bottom-0.5 inset-x-0 text-center text-[7px] font-mono text-slate-500 pointer-events-none">
                  {safeSheet} / {totalSheets}
                </span>
              )}
            </div>
          </div>

          <p className="text-[11px] font-bold text-center text-slate-500 dark:text-slate-400 tabular-nums">
            {gridConfig.cols}×{gridConfig.rows} · {sheetSize}{' '}
            {previewSheetDims.sheetW >= previewSheetDims.sheetH
              ? ar
                ? 'أفقي'
                : 'Landscape'
              : ar
              ? 'عمودي'
              : 'Portrait'}{' '}
            · {ar ? `توفير ${paperSavingsPct}%` : `-${paperSavingsPct}% sheets`}
          </p>
        </div>
      </div>

      <StatusAlert error={error} success={success} />

      {loading && (
        <ProgressBar
          value={progress}
          label={progressLabel || (ar ? 'جارٍ تجميع الأوراق...' : 'Imposing sheets...')}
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
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LayoutGrid className="w-4 h-4" />}
        <span>
          {ar
            ? `تجميع ${gridConfig.count} صفحات في ورقة ومعاينة`
            : `Create ${gridConfig.count}-up PDF & Preview`}
        </span>
      </button>
    </div>
  );
}

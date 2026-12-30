import { useEffect, useMemo, useState } from 'react';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { Eye, Grid2x2, Loader2, RotateCcw } from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { getCachedToolFiles, setCachedToolFiles } from '@/src/lib/fileCache';
import { baseName, parsePageSelection, yieldToMain } from '@/src/lib/pdf';
import { getPdfPageCount } from '@/src/lib/pdfWorker';

type NupPreset = '2' | '4' | '6' | '8' | '9' | '16' | 'all' | 'custom';
type NupDirection = 'rtl-row' | 'ltr-row' | 'rtl-col' | 'ltr-col';
type NupPaper = 'a4' | 'a3' | 'letter';
type NupOrientation = 'auto' | 'landscape' | 'portrait';
type DividerStyle = 'solid' | 'dashed';

const PAPER_SIZES: Record<NupPaper, { short: number; long: number; label: string }> = {
  a4: { short: 595.28, long: 841.89, label: 'A4' },
  a3: { short: 841.89, long: 1190.55, label: 'A3' },
  letter: { short: 612, long: 792, label: 'Letter' },
};

function computeOptimalGrid(
  count: number,
  sheetAspect: number,
  pageAspect: number
): { cols: number; rows: number } {
  if (count <= 1) return { cols: 1, rows: 1 };
  if (count === 2) {
    return sheetAspect >= 1 ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
  }
  const maxC = Math.min(count, 10);
  let best = { cols: Math.ceil(Math.sqrt(count)), rows: Math.ceil(count / Math.ceil(Math.sqrt(count))) };
  let bestScore = -1;

  for (let cols = 1; cols <= maxC; cols++) {
    const rows = Math.ceil(count / cols);
    const cellW = sheetAspect / cols;
    const cellH = 1 / rows;
    const fitScale = Math.min(cellW / pageAspect, cellH);
    const usedArea = fitScale * fitScale * pageAspect;
    // Slight preference for grids without lots of empty trailing slots
    const fillRatio = count / (cols * rows);
    const score = usedArea * (0.92 + 0.08 * fillRatio);
    if (score > bestScore) {
      bestScore = score;
      best = { cols, rows };
    }
  }
  return best;
}

function slotToRowCol(
  slotIdx: number,
  cols: number,
  rows: number,
  direction: NupDirection
): { row: number; col: number } {
  switch (direction) {
    case 'rtl-row':
      return { row: Math.floor(slotIdx / cols), col: cols - 1 - (slotIdx % cols) };
    case 'ltr-row':
      return { row: Math.floor(slotIdx / cols), col: slotIdx % cols };
    case 'rtl-col':
      return { row: slotIdx % rows, col: cols - 1 - Math.floor(slotIdx / rows) };
    case 'ltr-col':
      return { row: slotIdx % rows, col: Math.floor(slotIdx / rows) };
  }
}

export function NupPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { isRtl } = useLanguage();
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFilesState] = useState<File[]>(() => getCachedToolFiles('two-up'));
  const setFiles = (newFiles: File[]) => {
    setFilesState(newFiles);
    setCachedToolFiles('two-up', newFiles);
  };

  const [totalPages, setTotalPages] = useState(0);
  const [pageRatio, setPageRatio] = useState(0.707); // A4 portrait default

  // Layout & customization state
  const [preset, setPreset] = useState<NupPreset>('2');
  const [customCols, setCustomCols] = useState(2);
  const [customRows, setCustomRows] = useState(2);
  const [direction, setDirection] = useState<NupDirection>(isRtl ? 'rtl-row' : 'ltr-row');
  const [paper, setPaper] = useState<NupPaper>('a4');
  const [orientation, setOrientation] = useState<NupOrientation>('auto');

  // Range & order options
  const [pageRange, setPageRange] = useState('');
  const [repeatCount, setRepeatCount] = useState<number>(1);
  const [reverseOrder, setReverseOrder] = useState(false);

  // Visual print aids
  const [marginPt, setMarginPt] = useState(16);
  const [gapPt, setGapPt] = useState(10);
  const [showDividers, setShowDividers] = useState(true);
  const [dividerStyle, setDividerStyle] = useState<DividerStyle>('dashed');
  const [showPageBorders, setShowPageBorders] = useState(false);
  const [showMiniPageNums, setShowMiniPageNums] = useState(false);
  const [showSheetFooter, setShowSheetFooter] = useState(false);
  const [customFilename, setCustomFilename] = useState('');

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة وجاهز للتجميع.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setError('');
    setSuccess('');
    setTotalPages(0);
    setPageRange('');
    if (!files[0]) return;

    setCustomFilename(`${baseName(files[0].name)}-multi`);

    let cancelled = false;
    (async () => {
      try {
        const count = await getPdfPageCount(files[0]);
        if (cancelled) return;
        setTotalPages(count);

        // Read first page aspect ratio for smarter auto orientation & "All in 1" grid
        const buf = await files[0].arrayBuffer();
        const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
        if (cancelled) return;
        if (doc.getPageCount() > 0) {
          const p0 = doc.getPage(0);
          const sz = p0.getSize();
          const rot = ((Math.round(p0.getRotation().angle) % 360) + 360) % 360;
          const effW = rot === 90 || rot === 270 ? sz.height : sz.width;
          const effH = rot === 90 || rot === 270 ? sz.width : sz.height;
          if (effW > 0 && effH > 0) setPageRatio(effW / effH);
        }
      } catch {
        if (!cancelled) setError('تعذر قراءة عدد صفحات الملف. تأكد أنه PDF صالح.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files]);

  const selectedPages = useMemo(() => {
    if (totalPages <= 0) return [];
    const base = parsePageSelection(totalPages, 1, totalPages, pageRange);
    const list = base.length > 0 ? base : Array.from({ length: totalPages }, (_, i) => i + 1);
    const ordered = reverseOrder ? [...list].reverse() : list;
    if (repeatCount <= 1) return ordered;
    const expanded: number[] = [];
    for (const p of ordered) {
      for (let r = 0; r < repeatCount; r++) expanded.push(p);
    }
    return expanded;
  }, [totalPages, pageRange, reverseOrder, repeatCount]);

  const gridConfig = useMemo(() => {
    const pSize = PAPER_SIZES[paper];
    const isPortraitPref = orientation === 'portrait';
    let cols = 2;
    let rows = 1;

    switch (preset) {
      case '2':
        cols = isPortraitPref ? 1 : 2;
        rows = isPortraitPref ? 2 : 1;
        break;
      case '4':
        cols = 2;
        rows = 2;
        break;
      case '6':
        cols = isPortraitPref ? 2 : 3;
        rows = isPortraitPref ? 3 : 2;
        break;
      case '8':
        cols = isPortraitPref ? 2 : 4;
        rows = isPortraitPref ? 4 : 2;
        break;
      case '9':
        cols = 3;
        rows = 3;
        break;
      case '16':
        cols = 4;
        rows = 4;
        break;
      case 'custom':
        cols = Math.max(1, Math.min(6, customCols));
        rows = Math.max(1, Math.min(6, customRows));
        break;
      case 'all': {
        const count = Math.max(1, selectedPages.length || totalPages || 4);
        const testLandscape = orientation === 'landscape' || (orientation === 'auto' && pageRatio < 1);
        const sheetAspect = testLandscape ? pSize.long / pSize.short : pSize.short / pSize.long;
        const opt = computeOptimalGrid(count, sheetAspect, pageRatio);
        cols = opt.cols;
        rows = opt.rows;
        break;
      }
    }

    let landscape: boolean;
    if (orientation === 'landscape') {
      landscape = true;
    } else if (orientation === 'portrait') {
      landscape = false;
    } else if (cols > rows) {
      landscape = true;
    } else if (rows > cols) {
      landscape = false;
    } else {
      landscape = pageRatio > 1.05;
    }

    const sheetW = landscape ? pSize.long : pSize.short;
    const sheetH = landscape ? pSize.short : pSize.long;
    const perSheet = cols * rows;
    const totalOutSheets =
      selectedPages.length > 0 ? Math.ceil(selectedPages.length / perSheet) : 1;
    const paperSavedPct =
      selectedPages.length > 0
        ? Math.max(0, Math.round((1 - totalOutSheets / Math.max(1, selectedPages.length)) * 100))
        : 0;

    return { cols, rows, perSheet, sheetW, sheetH, landscape, totalOutSheets, paperSavedPct };
  }, [preset, customCols, customRows, paper, orientation, pageRatio, selectedPages.length, totalPages]);

  const previewCells = useMemo(() => {
    const { cols, rows, perSheet } = gridConfig;
    const matrix: (number | null)[][] = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => null)
    );
    const sampleCount = Math.min(perSheet, selectedPages.length || perSheet);
    for (let s = 0; s < sampleCount; s++) {
      const { row, col } = slotToRowCol(s, cols, rows, direction);
      if (row >= 0 && row < rows && col >= 0 && col < cols) {
        matrix[row][col] = selectedPages[s] ?? s + 1;
      }
    }
    return matrix;
  }, [gridConfig, direction, selectedPages]);

  const handleResetOptions = () => {
    setPreset('2');
    setCustomCols(2);
    setCustomRows(2);
    setDirection(isRtl ? 'rtl-row' : 'ltr-row');
    setPaper('a4');
    setOrientation('auto');
    setPageRange('');
    setRepeatCount(1);
    setReverseOrder(false);
    setMarginPt(16);
    setGapPt(10);
    setShowDividers(true);
    setDividerStyle('dashed');
    setShowPageBorders(false);
    setShowMiniPageNums(false);
    setShowSheetFooter(false);
  };

  const runNup = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    if (selectedPages.length === 0) return setError('نطاق الصفحات المحدد فارغ. راجع الأرقام المدخلة.');

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(0);

    try {
      const srcBytes = await files[0].arrayBuffer();
      const src = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const font = showMiniPageNums || showSheetFooter
        ? await outDoc.embedFont(StandardFonts.Helvetica)
        : null;

      const { cols, rows, perSheet, sheetW, sheetH } = gridConfig;
      const footerReserve = showSheetFooter ? 16 : 0;
      const cellLabelReserve = showMiniPageNums ? 11 : 0;
      const safeMargin = Math.max(0, Math.min(marginPt, Math.min(sheetW, sheetH) * 0.12));
      const safeGap = Math.max(0, Math.min(gapPt, 36));

      const usableW = Math.max(40, sheetW - safeMargin * 2 - safeGap * (cols - 1));
      const usableH = Math.max(40, sheetH - safeMargin * 2 - footerReserve - safeGap * (rows - 1));
      const slotW = usableW / cols;
      const slotH = usableH / rows;

      // Cache embedded pages so repeat mode doesn't re-embed the same page multiple times
      const embeddedCache = new Map<
        number,
        { embedded: Awaited<ReturnType<typeof outDoc.embedPage>>; angle: number }
      >();

      const getEmbeddedPage = async (pageNum1Based: number) => {
        const cached = embeddedCache.get(pageNum1Based);
        if (cached) return cached;
        const srcPage = src.getPage(pageNum1Based - 1);
        const embedded = await outDoc.embedPage(srcPage);
        const item = { embedded, angle: srcPage.getRotation().angle };
        embeddedCache.set(pageNum1Based, item);
        return item;
      };

      const totalItems = selectedPages.length;
      const totalSheets = Math.ceil(totalItems / perSheet);
      const borderInset = showPageBorders ? 2 : 0;

      for (let sheetIdx = 0; sheetIdx < totalSheets; sheetIdx++) {
        const sheet = outDoc.addPage([sheetW, sheetH]);
        const start = sheetIdx * perSheet;
        const chunk = selectedPages.slice(start, start + perSheet);

        for (let slotIdx = 0; slotIdx < chunk.length; slotIdx++) {
          const pageNum = chunk[slotIdx];
          const { embedded, angle } = await getEmbeddedPage(pageNum);
          const { row, col } = slotToRowCol(slotIdx, cols, rows, direction);

          const slotX = safeMargin + col * (slotW + safeGap);
          const slotY = sheetH - safeMargin - (row + 1) * slotH - row * safeGap;

          const drawAreaX = slotX + borderInset;
          const drawAreaY = slotY + cellLabelReserve + borderInset;
          const drawAreaW = Math.max(10, slotW - borderInset * 2);
          const drawAreaH = Math.max(10, slotH - cellLabelReserve - borderInset * 2);

          const rot = ((Math.round(angle) % 360) + 360) % 360;
          const swapped = rot === 90 || rot === 270;
          const effW = swapped ? embedded.height : embedded.width;
          const effH = swapped ? embedded.width : embedded.height;
          const scale = Math.min(drawAreaW / effW, drawAreaH / effH);
          const w = embedded.width * scale;
          const h = embedded.height * scale;

          // Keep rotated PDF pages upright
          const drawAngle = -rot;
          const rad = (drawAngle * Math.PI) / 180;
          const cx = drawAreaX + drawAreaW / 2;
          const cy = drawAreaY + drawAreaH / 2;
          const x = cx - ((w / 2) * Math.cos(rad) - (h / 2) * Math.sin(rad));
          const y = cy - ((w / 2) * Math.sin(rad) + (h / 2) * Math.cos(rad));

          sheet.drawPage(embedded, {
            x,
            y,
            width: w,
            height: h,
            rotate: rot === 0 ? undefined : degrees(drawAngle),
          });

          if (showPageBorders) {
            const boxW = effW * scale;
            const boxH = effH * scale;
            sheet.drawRectangle({
              x: cx - boxW / 2,
              y: cy - boxH / 2,
              width: boxW,
              height: boxH,
              borderWidth: 0.65,
              borderColor: rgb(0.7, 0.75, 0.79),
            });
          }

          if (showMiniPageNums && font) {
            const label = String(pageNum);
            const fontSize = Math.max(6.5, Math.min(9, cellLabelReserve - 2));
            const tw = font.widthOfTextAtSize(label, fontSize);
            sheet.drawText(label, {
              x: slotX + (slotW - tw) / 2,
              y: slotY + 2,
              size: fontSize,
              font,
              color: rgb(0.38, 0.44, 0.48),
            });
          }
        }

        if (showDividers) {
          const lineOpts = {
            thickness: 0.65,
            color: rgb(0.74, 0.79, 0.83),
            ...(dividerStyle === 'dashed' ? { dashArray: [4, 3] } : {}),
          };

          for (let c = 1; c < cols; c++) {
            const lx = safeMargin + c * slotW + (c - 0.5) * safeGap;
            sheet.drawLine({
              start: { x: lx, y: safeMargin + footerReserve },
              end: { x: lx, y: sheetH - safeMargin },
              ...lineOpts,
            });
          }
          for (let r = 1; r < rows; r++) {
            const ly = sheetH - safeMargin - r * slotH - (r - 0.5) * safeGap;
            sheet.drawLine({
              start: { x: safeMargin, y: ly },
              end: { x: sheetW - safeMargin, y: ly },
              ...lineOpts,
            });
          }
        }

        if (showSheetFooter && font) {
          const footerText = `${sheetIdx + 1} / ${totalSheets}`;
          const fSize = 8.5;
          const tw = font.widthOfTextAtSize(footerText, fSize);
          sheet.drawText(footerText, {
            x: (sheetW - tw) / 2,
            y: Math.max(5, safeMargin * 0.4),
            size: fSize,
            font,
            color: rgb(0.42, 0.48, 0.52),
          });
        }

        setProgress(Math.round(((sheetIdx + 1) / totalSheets) * 100));
        if (sheetIdx % 3 === 0) await yieldToMain();
      }

      const outBytes = await outDoc.save({ useObjectStreams: true });
      const cleanName = customFilename.trim().replace(/\.pdf$/i, '') || `${baseName(files[0].name)}-multi`;
      const sheetWord = totalSheets === 1 ? 'ورقة واحدة' : totalSheets === 2 ? 'ورقتين' : `${totalSheets} ورقات`;
      const summary =
        totalSheets === 1
          ? `تم جمع ${totalItems} صفحة في ورقة واحدة (${cols}×${rows})`
          : `${totalItems} صفحة ← ${totalSheets} ورقات (${cols}×${rows})`;

      onPreview({
        kind: 'pdf',
        filename: `${cleanName}.pdf`,
        bytes: outBytes,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: summary,
      });
      setSuccess(`تم تجميع ${totalItems} صفحة في ${sheetWord} بنجاح. راجع المعاينة بالأسفل قبل التحميل.`);
    } catch (err) {
      console.error('N-Up failed:', err);
      setError('تعذر تجميع الصفحات. تأكد أن الملف غير تالف وجرّب مرة أخرى.');
    } finally {
      setLoading(false);
    }
  };

  const presetButtons: { id: NupPreset; label: string; sub: string }[] = [
    { id: '2', label: '2 في 1', sub: 'صفحتان' },
    { id: '4', label: '4 في 1', sub: '2×2' },
    { id: '6', label: '6 في 1', sub: '3×2' },
    { id: '8', label: '8 في 1', sub: '4×2' },
    { id: '9', label: '9 في 1', sub: '3×3' },
    { id: '16', label: '16 في 1', sub: '4×4' },
    { id: 'all', label: 'الكل في صفحة', sub: 'ذكي' },
    { id: 'custom', label: 'مخصص', sub: 'أعمدة×صفوف' },
  ];

  const directionButtons: { id: NupDirection; label: string }[] = [
    { id: 'rtl-row', label: 'أفقي يمين ← يسار (عربي)' },
    { id: 'ltr-row', label: 'أفقي يسار → يمين (إنجليزي)' },
    { id: 'rtl-col', label: 'عمودي يمين ← يسار' },
    { id: 'ltr-col', label: 'عمودي يسار → يمين' },
  ];

  return (
    <div className="space-y-5">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        label="اسحب وأفلت ملف PDF لتجميع عدة صفحات في ورقة واحدة"
      />

      {totalPages > 0 && (
        <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* Quick Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47]">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0f766e] dark:text-[#2dd4bf]">
              <Grid2x2 className="w-4 h-4 shrink-0" />
              <span className="tabular-nums">
                {selectedPages.length} صفحة ← {gridConfig.totalOutSheets}{' '}
                {gridConfig.totalOutSheets === 1 ? 'ورقة واحدة' : gridConfig.totalOutSheets === 2 ? 'ورقتان' : 'ورقات'} ({gridConfig.cols}×{gridConfig.rows})
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs font-semibold">
              {gridConfig.paperSavedPct > 0 && (
                <span className="text-emerald-700 dark:text-emerald-300 tabular-nums">
                  توفير {gridConfig.paperSavedPct}% من الورق
                </span>
              )}
              <button
                type="button"
                onClick={handleResetOptions}
                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-[#0f766e] cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة الضبط</span>
              </button>
            </div>
          </div>

          {/* 1. Pages per Sheet Presets */}
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">عدد الصفحات في الورقة الواحدة</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {presetButtons.map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setPreset(btn.id)}
                  className={`min-h-[52px] px-3 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    preset === btn.id
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0f766e]/60'
                  }`}
                >
                  <div className="text-sm font-extrabold whitespace-nowrap">{btn.label}</div>
                  <div className={`text-[11px] mt-0.5 ${preset === btn.id ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'}`}>
                    {btn.sub}
                  </div>
                </button>
              ))}
            </div>

            {preset === 'custom' && (
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <label className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">عدد الأعمدة (1–6)</span>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={customCols}
                    onChange={(e) => setCustomCols(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                    className="nova-input tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">عدد الصفوف (1–6)</span>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={customRows}
                    onChange={(e) => setCustomRows(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                    className="nova-input tabular-nums"
                  />
                </label>
              </div>
            )}
          </div>

          {/* 2. Live Miniature Grid Preview + Direction */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">اتجاه ترتيب الصفحات</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {directionButtons.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDirection(d.id)}
                      className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        direction === d.id
                          ? 'bg-[#0f766e] border-[#0f766e] text-white'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">حجم الورقة</span>
                  <select
                    value={paper}
                    onChange={(e) => setPaper(e.target.value as NupPaper)}
                    className="nova-input text-sm font-semibold"
                  >
                    <option value="a4">A4 (قياسي)</option>
                    <option value="a3">A3 (كبير)</option>
                    <option value="letter">Letter</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">اتجاه الورقة</span>
                  <select
                    value={orientation}
                    onChange={(e) => setOrientation(e.target.value as NupOrientation)}
                    className="nova-input text-sm font-semibold"
                  >
                    <option value="auto">تلقائي ذكي</option>
                    <option value="landscape">أفقي (عرضي)</option>
                    <option value="portrait">عمودي (طولي)</option>
                  </select>
                </label>
              </div>
            </div>

            {/* Live Miniature Sheet Preview */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                <span>معاينة التوزيع (الورقة الأولى)</span>
                <span className="tabular-nums">
                  {PAPER_SIZES[paper].label} · {gridConfig.landscape ? 'أفقي' : 'عمودي'}
                </span>
              </div>
              <div className="flex items-center justify-center py-2">
                <div
                  dir="ltr"
                  className="bg-white shadow-sm border border-slate-300 relative overflow-hidden"
                  style={{
                    width: gridConfig.landscape ? '220px' : '156px',
                    height: gridConfig.landscape ? '156px' : '220px',
                    padding: `${Math.max(3, Math.round(marginPt * 0.32))}px`,
                    display: 'grid',
                    gridTemplateColumns: `repeat(${gridConfig.cols}, 1fr)`,
                    gridTemplateRows: `repeat(${gridConfig.rows}, 1fr)`,
                    gap: `${Math.max(2, Math.round(gapPt * 0.35))}px`,
                  }}
                >
                  {previewCells.flatMap((rowArr, rIdx) =>
                    rowArr.map((cellPage, cIdx) => (
                      <div
                        key={`${rIdx}-${cIdx}`}
                        className={`flex flex-col items-center justify-center text-[11px] font-extrabold tabular-nums ${
                          cellPage !== null
                            ? showPageBorders
                              ? 'bg-[#f0fdfa] text-[#0f766e] border border-slate-400'
                              : 'bg-[#f0fdfa] text-[#0f766e]'
                            : 'bg-slate-100/70 text-slate-300'
                        } ${
                          showDividers && !showPageBorders
                            ? dividerStyle === 'dashed'
                              ? 'border border-dashed border-slate-300'
                              : 'border border-slate-300'
                            : ''
                        }`}
                      >
                        {cellPage !== null ? cellPage : '—'}
                      </div>
                    ))
                  )}
                </div>
              </div>
              {showSheetFooter && (
                <p className="text-center text-[10px] font-semibold text-slate-400 tabular-nums">
                  1 / {gridConfig.totalOutSheets}
                </p>
              )}
            </div>
          </div>

          {/* 3. Range, Repeat & Order */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                نطاق الصفحات (اتركه فارغاً لتجميع جميع الصفحات: 1–{totalPages})
              </span>
              <input
                value={pageRange}
                onChange={(e) => setPageRange(e.target.value)}
                placeholder="مثال: 1-4, 6, 8-10"
                className="nova-input text-sm tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">تكرار كل صفحة</span>
              <select
                value={repeatCount}
                onChange={(e) => setRepeatCount(Number(e.target.value))}
                className="nova-input text-sm font-semibold tabular-nums"
              >
                <option value={1}>مرة واحدة (طبيعي)</option>
                <option value={2}>مرتان لكل صفحة</option>
                <option value={4}>4 مرات (بطاقات/منشور)</option>
                <option value={6}>6 مرات</option>
                <option value={9}>9 مرات</option>
              </select>
            </label>
          </div>

          {/* 4. Spacing Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                <span>هامش الورقة الخارجي</span>
                <span className="tabular-nums text-[#0f766e] dark:text-[#2dd4bf]">{marginPt} pt</span>
              </div>
              <input
                type="range"
                min={0}
                max={40}
                step={2}
                value={marginPt}
                onChange={(e) => setMarginPt(Number(e.target.value))}
                className="w-full accent-[#0f766e] cursor-pointer"
              />
            </label>
            <label className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                <span>المسافة بين الصفحات</span>
                <span className="tabular-nums text-[#0f766e] dark:text-[#2dd4bf]">{gapPt} pt</span>
              </div>
              <input
                type="range"
                min={0}
                max={28}
                step={2}
                value={gapPt}
                onChange={(e) => setGapPt(Number(e.target.value))}
                className="w-full accent-[#0f766e] cursor-pointer"
              />
            </label>
          </div>

          {/* 5. Print Aids & Visual Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-sm font-medium">
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={showDividers}
                onChange={(e) => setShowDividers(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>خطوط فاصلة بين الصفحات</span>
            </label>
            {showDividers && (
              <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setDividerStyle('dashed')}
                  className={`flex-1 min-h-[32px] rounded-lg text-xs font-bold cursor-pointer ${
                    dividerStyle === 'dashed' ? 'bg-[#0f766e] text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  متقطع (للقص)
                </button>
                <button
                  type="button"
                  onClick={() => setDividerStyle('solid')}
                  className={`flex-1 min-h-[32px] rounded-lg text-xs font-bold cursor-pointer ${
                    dividerStyle === 'solid' ? 'bg-[#0f766e] text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  متصل
                </button>
              </div>
            )}
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={showPageBorders}
                onChange={(e) => setShowPageBorders(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>إطار حول كل صفحة</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={showMiniPageNums}
                onChange={(e) => setShowMiniPageNums(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>إظهار رقم كل صفحة</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={showSheetFooter}
                onChange={(e) => setShowSheetFooter(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>ترقيم الورقة (1 / N)</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={reverseOrder}
                onChange={(e) => setReverseOrder(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>عكس ترتيب الصفحات</span>
            </label>
          </div>

          {/* 6. Custom Output Filename */}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">اسم الملف الناتج</span>
            <input
              value={customFilename}
              onChange={(e) => setCustomFilename(e.target.value)}
              placeholder="nova-multi-page"
              className="nova-input text-sm"
            />
          </label>
        </div>
      )}

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0 || selectedPages.length === 0}
        onClick={runNup}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        <span>
          {totalPages > 0
            ? `تجميع ومعاينة (${gridConfig.cols}×${gridConfig.rows})`
            : 'تجميع ومعاينة الصفحات'}
        </span>
      </button>
    </div>
  );
}

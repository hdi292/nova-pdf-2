import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import {
  ChevronLeft,
  ChevronRight,
  Contrast,
  Eye,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { EmaProgressTracker, type EtaSnapshot } from '@/src/lib/etaTracker';
import {
  baseName,
  canvasToBytes,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  getPdfPageCount,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';
import { parsePageRangeFilter } from '@/src/lib/tableExtractor';

type GrayscalePresetId = 'balanced' | 'eco' | 'scan-clean' | 'bw' | 'invert-dark';
type PageScopeMode = 'all' | 'custom' | 'odd' | 'even';
type NonSelectedBehavior = 'keep-color' | 'drop';

interface GrayscaleConfig {
  preset: GrayscalePresetId;
  brightness: number; // 60 - 160
  contrast: number; // 70 - 230
  threshold: number; // 80 - 225 (used for bw)
  whitenBg: boolean;
  whitenCutoff: number; // 180 - 245
  invert: boolean;
}

const PRESETS: Array<{
  id: GrayscalePresetId;
  labelAr: string;
  labelEn: string;
  hintAr: string;
  hintEn: string;
  cfg: Omit<GrayscaleConfig, 'preset'>;
}> = [
  {
    id: 'balanced',
    labelAr: 'رمادي ناعم',
    labelEn: 'Balanced Gray',
    hintAr: 'مثالي للصور والشرائح والكتب',
    hintEn: 'Best for slides & photos',
    cfg: { brightness: 102, contrast: 115, threshold: 165, whitenBg: false, whitenCutoff: 225, invert: false },
  },
  {
    id: 'eco',
    labelAr: 'توفير الحبر',
    labelEn: 'Ink Saver',
    hintAr: 'يبيّض الخلفيات الرمادية لتقليل استهلاك الحبر',
    hintEn: 'Whitens tinted backgrounds',
    cfg: { brightness: 112, contrast: 140, threshold: 170, whitenBg: true, whitenCutoff: 215, invert: false },
  },
  {
    id: 'scan-clean',
    labelAr: 'تنظيف المسح الضوئي',
    labelEn: 'Scan Clean',
    hintAr: 'يزيل ظلال الورق ويبرز النص الأسود بحدة',
    hintEn: 'Removes shadows & sharpens text',
    cfg: { brightness: 118, contrast: 165, threshold: 168, whitenBg: true, whitenCutoff: 205, invert: false },
  },
  {
    id: 'bw',
    labelAr: 'أبيض وأسود حاد',
    labelEn: 'Pure B&W',
    hintAr: 'مناسب للمستندات النصية والفواتير والأرشفة',
    hintEn: 'Crisp binary text & receipts',
    cfg: { brightness: 105, contrast: 180, threshold: 165, whitenBg: false, whitenCutoff: 220, invert: false },
  },
  {
    id: 'invert-dark',
    labelAr: 'وضع القراءة الليلية',
    labelEn: 'Night Invert',
    hintAr: 'يعكس الخلفية البيضاء إلى داكنة مريحة للعين',
    hintEn: 'Inverts light pages to dark',
    cfg: { brightness: 100, contrast: 120, threshold: 160, whitenBg: false, whitenCutoff: 225, invert: true },
  },
];

function applyGrayscaleFilterToImageData(
  imgData: ImageData,
  cfg: GrayscaleConfig
): { avgLumaBefore: number; avgLumaAfter: number } {
  const d = imgData.data;
  const brightOffset = (cfg.brightness - 100) * 2.55;
  const contrastFactor = Math.max(0.4, Math.min(2.8, cfg.contrast / 100));
  const isBw = cfg.preset === 'bw';
  const totalPixels = Math.max(1, d.length / 4);
  let sumBefore = 0;
  let sumAfter = 0;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const rawLuma = (77 * r + 150 * g + 29 * b) >> 8;
    sumBefore += rawLuma;

    let v = (rawLuma + brightOffset - 128) * contrastFactor + 128;
    if (v < 0) v = 0;
    else if (v > 255) v = 255;

    if (isBw) {
      v = v < cfg.threshold ? 0 : 255;
    } else if (cfg.whitenBg && v >= cfg.whitenCutoff) {
      v = 255;
    }

    if (cfg.invert) {
      v = 255 - v;
    }

    const finalVal = v | 0;
    sumAfter += finalVal;
    d[i] = finalVal;
    d[i + 1] = finalVal;
    d[i + 2] = finalVal;
  }

  return {
    avgLumaBefore: sumBefore / totalPixels,
    avgLumaAfter: sumAfter / totalPixels,
  };
}

function shouldConvertPage(
  pageNumber: number,
  scope: PageScopeMode,
  customSet: Set<number> | null,
  keepCoverColor: boolean
): boolean {
  if (keepCoverColor && pageNumber === 1) return false;
  if (scope === 'odd') return pageNumber % 2 === 1;
  if (scope === 'even') return pageNumber % 2 === 0;
  if (scope === 'custom') return customSet ? customSet.has(pageNumber) : true;
  return true;
}

export function GrayscalePdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { lang, isRtl, x } = useLanguage();
  const { consumeHandoffFile } = useWorkflow();
  const ar = lang === 'ar';

  const [files, setFiles] = useState<File[]>([]);
  const [totalPages, setTotalPages] = useState(0);

  // Filter settings
  const [preset, setPreset] = useState<GrayscalePresetId>('eco');
  const [brightness, setBrightness] = useState(112);
  const [contrast, setContrast] = useState(140);
  const [threshold, setThreshold] = useState(170);
  const [whitenBg, setWhitenBg] = useState(true);
  const [whitenCutoff, setWhitenCutoff] = useState(215);
  const [invert, setInvert] = useState(false);

  // Output quality & page scope
  const [dpiScale, setDpiScale] = useState(1.6);
  const [jpegQuality, setJpegQuality] = useState(0.84);
  const [scope, setScope] = useState<PageScopeMode>('all');
  const [pageRange, setPageRange] = useState('');
  const [nonSelectedMode, setNonSelectedMode] = useState<NonSelectedBehavior>('keep-color');
  const [keepCoverColor, setKeepCoverColor] = useState(false);

  // Live preview state
  const [previewPageNum, setPreviewPageNum] = useState(1);
  const [splitPercent, setSplitPercent] = useState(50);
  const [beforeUrl, setBeforeUrl] = useState('');
  const [afterUrl, setAfterUrl] = useState('');
  const [inkSavingsPct, setInkSavingsPct] = useState<number | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const origPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Runtime state
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMeta, setProgressMeta] = useState<EtaSnapshot | null>(null);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const cfg: GrayscaleConfig = useMemo(
    () => ({ preset, brightness, contrast, threshold, whitenBg, whitenCutoff, invert }),
    [preset, brightness, contrast, threshold, whitenBg, whitenCutoff, invert]
  );

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`${x.receivedFile}: "${incoming.name}"`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setError('');
    setTotalPages(0);
    setPreviewPageNum(1);
    setBeforeUrl('');
    setAfterUrl('');
    setInkSavingsPct(null);
    releaseCanvas(origPreviewCanvasRef.current);
    origPreviewCanvasRef.current = null;
    if (!files[0]) return;
    let cancelled = false;
    getPdfPageCount(files[0])
      .then((c) => {
        if (!cancelled) setTotalPages(c);
      })
      .catch(() => {
        if (!cancelled) setTotalPages(0);
      });
    return () => {
      cancelled = true;
    };
  }, [files]);

  // Render raw preview page whenever file or previewPageNum changes
  useEffect(() => {
    const f = files[0];
    if (!f) return;
    let cancelled = false;
    let localDoc: Awaited<ReturnType<typeof loadPdfJsDocument>> | null = null;
    (async () => {
      setPreviewBusy(true);
      try {
        const buf = await f.arrayBuffer();
        if (cancelled) return;
        localDoc = await loadPdfJsDocument(buf);
        const target = Math.max(1, Math.min(previewPageNum, localDoc.numPages));
        const canvas = await renderPageToCanvas(localDoc, target, 1.05);
        if (cancelled) {
          releaseCanvas(canvas);
          return;
        }
        releaseCanvas(origPreviewCanvasRef.current);
        origPreviewCanvasRef.current = canvas;
        setBeforeUrl(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        // ignore preview failure for encrypted/invalid files
      } finally {
        await destroyPdfJsDocument(localDoc);
        if (!cancelled) setPreviewBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [files, previewPageNum]);

  // Re-apply grayscale filter instantly on cached preview canvas whenever slider/preset changes
  useEffect(() => {
    const src = origPreviewCanvasRef.current;
    if (!src || src.width === 0 || src.height === 0) return;
    const temp = document.createElement('canvas');
    temp.width = src.width;
    temp.height = src.height;
    const ctx = temp.getContext('2d');
    if (!ctx) {
      releaseCanvas(temp);
      return;
    }
    ctx.drawImage(src, 0, 0);
    const imgData = ctx.getImageData(0, 0, temp.width, temp.height);
    const stats = applyGrayscaleFilterToImageData(imgData, cfg);
    ctx.putImageData(imgData, 0, 0);
    setAfterUrl(temp.toDataURL('image/jpeg', 0.86));
    releaseCanvas(temp);

    if (cfg.invert) {
      setInkSavingsPct(null);
    } else {
      const inkBefore = Math.max(1, 255 - stats.avgLumaBefore);
      const inkAfter = Math.max(0, 255 - stats.avgLumaAfter);
      const saved = Math.round(((inkBefore - inkAfter) / inkBefore) * 100);
      setInkSavingsPct(Math.max(0, Math.min(90, saved)));
    }
  }, [beforeUrl, cfg]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      releaseCanvas(origPreviewCanvasRef.current);
    };
  }, []);

  const applyPreset = (id: GrayscalePresetId) => {
    const found = PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPreset(id);
    setBrightness(found.cfg.brightness);
    setContrast(found.cfg.contrast);
    setThreshold(found.cfg.threshold);
    setWhitenBg(found.cfg.whitenBg);
    setWhitenCutoff(found.cfg.whitenCutoff);
    setInvert(found.cfg.invert);
  };

  const processSingleFile = async (
    file: File,
    signal: AbortSignal,
    onPage: (done: number, total: number) => void
  ): Promise<{ filename: string; bytes: Uint8Array; pageCount: number; convertedCount: number }> => {
    let pdfJsDoc: Awaited<ReturnType<typeof loadPdfJsDocument>> | null = null;
    try {
      const buf = await file.arrayBuffer();
      const [loadedPdfJs, loadedLib] = await Promise.all([
        loadPdfJsDocument(buf),
        PDFDocument.load(buf, { ignoreEncryption: true }),
      ]);
      pdfJsDoc = loadedPdfJs;
      const outDoc = await PDFDocument.create();
      const numPages = pdfJsDoc.numPages;
      const customSet = scope === 'custom' ? parsePageRangeFilter(pageRange, numPages) : null;
      let convertedCount = 0;

      for (let i = 1; i <= numPages; i++) {
        if (signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const doConvert = shouldConvertPage(i, scope, customSet, keepCoverColor);

        if (!doConvert) {
          if (nonSelectedMode === 'keep-color' && i - 1 < loadedLib.getPageCount()) {
            const [copied] = await outDoc.copyPages(loadedLib, [i - 1]);
            outDoc.addPage(copied);
          }
          onPage(i, numPages);
          continue;
        }

        const page = await pdfJsDoc.getPage(i);
        try {
          const baseVp = page.getViewport({ scale: 1 });
          const canvas = await renderPageToCanvas(pdfJsDoc, i, dpiScale);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            applyGrayscaleFilterToImageData(imgData, cfg);
            ctx.putImageData(imgData, 0, 0);
          }
          const jpgBytes = await canvasToBytes(canvas, 'image/jpeg', jpegQuality);
          releaseCanvas(canvas);
          const embedded = await outDoc.embedJpg(jpgBytes);
          const outPage = outDoc.addPage([baseVp.width, baseVp.height]);
          outPage.drawImage(embedded, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });
          convertedCount++;
        } finally {
          try {
            page.cleanup();
          } catch {
            // ignore cleanup errors
          }
        }

        onPage(i, numPages);
        await yieldToMain();
      }

      if (outDoc.getPageCount() === 0) {
        throw new Error(ar ? 'لم تتطابق أي صفحة مع النطاق المحدد.' : 'No pages matched the selected scope.');
      }

      const bytes = await outDoc.save({ useObjectStreams: true });
      return {
        filename: `${baseName(file.name)}-${preset}.pdf`,
        bytes,
        pageCount: outDoc.getPageCount(),
        convertedCount,
      };
    } finally {
      await destroyPdfJsDocument(pdfJsDoc);
    }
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
    setProgress(2);
    setProgressMeta(null);
    setProgressLabel('');

    try {
      if (files.length === 1) {
        let tracker: EmaProgressTracker | null = null;
        const res = await processSingleFile(files[0], controller.signal, (done, total) => {
          if (!tracker) {
            tracker = new EmaProgressTracker(total, { unitLabel: ar ? 'صفحة/ث' : 'p/s' });
          }
          const snap = tracker.record(done);
          setProgressMeta(snap);
          setProgress(Math.max(2, Math.round((done / Math.max(1, total)) * 96)));
          setProgressLabel(
            ar ? `تحويل صفحة ${done} من ${total}...` : `Converting page ${done} of ${total}...`
          );
        });
        setProgress(100);
        setSuccess(
          ar
            ? `تم تحويل ${res.convertedCount} صفحة بنجاح (${res.pageCount} صفحة في الملف الناتج).`
            : `Converted ${res.convertedCount} pages (${res.pageCount} total in output).`
        );
        onPreview({
          kind: 'pdf',
          bytes: res.bytes,
          filename: res.filename,
          mime: 'application/pdf',
          originalSize: files[0].size,
          originalPages: totalPages || res.pageCount,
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
          ar ? `معالجة ملف ${idx + 1} من ${files.length}: ${f.name}` : `Processing ${idx + 1}/${files.length}: ${f.name}`
        );
        const res = await processSingleFile(f, controller.signal, (done, total) => {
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
          ? `تم تحويل ${files.length} ملفات بنجاح في أرشيف ZIP.`
          : `Converted ${files.length} files into a ZIP archive.`
      );
      onPreview({
        kind: 'zip',
        bytes: zipBytes,
        filename: `nova-${preset}-${files.length}-files.zip`,
        mime: 'application/zip',
        originalSize: totalOrigSize,
        summaryNote: ar ? `أبيض وأسود لـ ${files.length} ملفات` : `Batch grayscale (${files.length} PDFs)`,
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

  return (
    <div className="space-y-5 min-w-0">
      <FileDrop
        accept="application/pdf,.pdf"
        multiple
        files={files}
        onFilesChange={setFiles}
        label={
          ar
            ? 'اسحب ملف PDF أو عدة ملفات لتحويلها دفعة واحدة'
            : 'Drop one or multiple PDFs for batch grayscale conversion'
        }
      />

      {totalPages > 0 && (
        <p className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">
          {files.length > 1
            ? ar
              ? `عدد الملفات المحددة: ${files.length} · صفحات الملف الأول: ${totalPages}`
              : `Selected files: ${files.length} · First file pages: ${totalPages}`
            : `${x.totalPages}: ${totalPages}`}
        </p>
      )}

      {/* Smart Mode Presets */}
      <div className="space-y-2">
        <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block">
          {ar ? 'وضع المعالجة والطباعة' : 'Processing & Print Mode'}
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {PRESETS.map((p) => {
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`p-3 rounded-xl border text-start transition-colors cursor-pointer min-h-[44px] ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/50 border-[#0f766e] dark:border-[#2dd4bf] text-[#0f766e] dark:text-[#2dd4bf]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0f766e]/60'
                }`}
              >
                <div className="text-xs font-extrabold">{ar ? p.labelAr : p.labelEn}</div>
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  {ar ? p.hintAr : p.hintEn}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Before / After Preview */}
      {files[0] && (beforeUrl || previewBusy) && (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-100">
              <Eye className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
              <span>{ar ? 'معاينة فورية (قبل / بعد)' : 'Live Before / After Preview'}</span>
              {inkSavingsPct !== null && (
                <span className="text-[#0f766e] dark:text-[#2dd4bf] tabular-nums font-bold">
                  · {ar ? `توفير تقديري للحبر ~${inkSavingsPct}%` : `Est. ink reduction ~${inkSavingsPct}%`}
                </span>
              )}
            </div>

            {totalPages > 1 && (
              <div className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums">
                <button
                  type="button"
                  disabled={previewPageNum <= 1 || previewBusy}
                  onClick={() => setPreviewPageNum((n) => Math.max(1, n - 1))}
                  aria-label={ar ? 'الصفحة السابقة' : 'Previous page'}
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  {isRtl ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                </button>
                <span className="text-slate-600 dark:text-slate-300 px-1">
                  {previewPageNum} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={previewPageNum >= totalPages || previewBusy}
                  onClick={() => setPreviewPageNum((n) => Math.min(totalPages, n + 1))}
                  aria-label={ar ? 'الصفحة التالية' : 'Next page'}
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  {isRtl ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              </div>
            )}
          </div>

          <div className="relative mx-auto max-w-md rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-white">
            {previewBusy && !beforeUrl ? (
              <div className="h-56 flex items-center justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#0f766e]" />
              </div>
            ) : (
              <>
                <img
                  src={afterUrl || beforeUrl}
                  alt={ar ? 'معاينة بعد التحويل' : 'Converted preview'}
                  referrerPolicy="no-referrer"
                  className="w-full h-auto block select-none"
                />
                {beforeUrl && (
                  <div
                    className="absolute inset-0 overflow-hidden pointer-events-none"
                    style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                  >
                    <img
                      src={beforeUrl}
                      alt={ar ? 'معاينة الأصل قبل التحويل' : 'Original preview'}
                      referrerPolicy="no-referrer"
                      className="w-full h-auto block select-none"
                    />
                  </div>
                )}
                <div
                  className="absolute inset-y-0 w-0.5 bg-[#0f766e] dark:bg-[#2dd4bf] pointer-events-none"
                  style={{ left: `${splitPercent}%` }}
                />
              </>
            )}
          </div>

          <div className="max-w-md mx-auto space-y-1">
            <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
              <span>{ar ? 'الأصل الملوّن' : 'Original'}</span>
              <span>{ar ? 'المعاينة المعدّلة' : 'Processed'}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={splitPercent}
              onChange={(e) => setSplitPercent(Number(e.target.value))}
              aria-label={ar ? 'مقارنة قبل وبعد' : 'Before and after split'}
              className="w-full accent-[#0f766e] cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Precision Controls Deck */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
              <span>{ar ? 'السطوع (Brightness)' : 'Brightness'}</span>
              <span>{brightness}%</span>
            </span>
            <input
              type="range"
              min={60}
              max={160}
              step={2}
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="w-full accent-[#0f766e]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
              <span>{ar ? 'التباين (Contrast)' : 'Contrast'}</span>
              <span>{contrast}%</span>
            </span>
            <input
              type="range"
              min={70}
              max={230}
              step={5}
              value={contrast}
              onChange={(e) => setContrast(Number(e.target.value))}
              className="w-full accent-[#0f766e]"
            />
          </label>

          {preset === 'bw' ? (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
                <span>{ar ? 'حدّة السواد (Threshold)' : 'B&W Threshold'}</span>
                <span>{threshold}</span>
              </span>
              <input
                type="range"
                min={80}
                max={225}
                step={2}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="w-full accent-[#0f766e]"
              />
            </label>
          ) : (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
                <span>{ar ? 'قوة تبييض الخلفية' : 'Background Whiten'}</span>
                <span>{whitenBg ? whitenCutoff : ar ? 'معطّل' : 'Off'}</span>
              </span>
              <input
                type="range"
                disabled={!whitenBg}
                min={180}
                max={245}
                step={2}
                value={whitenCutoff}
                onChange={(e) => setWhitenCutoff(Number(e.target.value))}
                className="w-full accent-[#0f766e] disabled:opacity-40"
              />
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'دقة التصيير (DPI)' : 'Render Quality'}
            </span>
            <select
              value={dpiScale}
              onChange={(e) => setDpiScale(Number(e.target.value))}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value={1.2}>{ar ? 'سريع وحجم صغير (1.2x)' : 'Fast & Compact (1.2x)'}</option>
              <option value={1.6}>{ar ? 'متوازن (1.6x — موصى به)' : 'Balanced (1.6x)'}</option>
              <option value={2.1}>{ar ? 'طباعة عالية (2.1x)' : 'High Print (2.1x)'}</option>
              <option value={2.6}>{ar ? 'فائق الدقة (2.6x)' : 'Ultra Sharp (2.6x)'}</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'ضغط الصور' : 'JPEG Compression'}
            </span>
            <select
              value={jpegQuality}
              onChange={(e) => setJpegQuality(Number(e.target.value))}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value={0.68}>{ar ? 'حجم صغير جداً (68%)' : 'Small File (68%)'}</option>
              <option value={0.84}>{ar ? 'متوازن (84%)' : 'Balanced (84%)'}</option>
              <option value={0.94}>{ar ? 'حدة فائقة (94%)' : 'High Crisp (94%)'}</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'الصفحات المستهدفة' : 'Target Pages'}
            </span>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as PageScopeMode)}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="all">{ar ? 'جميع الصفحات' : 'All pages'}</option>
              <option value="custom">{ar ? 'نطاق مخصص' : 'Custom range'}</option>
              <option value="odd">{ar ? 'الصفحات الفردية فقط' : 'Odd pages only'}</option>
              <option value="even">{ar ? 'الصفحات الزوجية فقط' : 'Even pages only'}</option>
            </select>
          </label>

          {scope !== 'all' && (
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'الصفحات غير المحددة' : 'Other pages'}
              </span>
              <select
                value={nonSelectedMode}
                onChange={(e) => setNonSelectedMode(e.target.value as NonSelectedBehavior)}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="keep-color">{ar ? 'إبقاؤها ملوّنة' : 'Keep in color'}</option>
                <option value="drop">{ar ? 'تصدير المحددة فقط' : 'Export selected only'}</option>
              </select>
            </label>
          )}
        </div>

        {scope === 'custom' && (
          <label className="block space-y-1 max-w-sm">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'اكتب أرقام الصفحات' : 'Page range'}
            </span>
            <input
              value={pageRange}
              onChange={(e) => setPageRange(e.target.value)}
              placeholder={ar ? 'مثال: 2-8, 12' : 'e.g. 2-8, 12'}
              className="nova-input py-1.5 text-xs"
            />
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={whitenBg}
                onChange={(e) => setWhitenBg(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{ar ? 'تبييض الخلفيات الفاتحة تلقائياً' : 'Auto whiten light backgrounds'}</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={keepCoverColor}
                onChange={(e) => setKeepCoverColor(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{ar ? 'إبقاء صفحة الغلاف (1) ملوّنة' : 'Keep cover page (1) in color'}</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={invert}
                onChange={(e) => setInvert(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{ar ? 'عكس الألوان (ليلي)' : 'Invert colors'}</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => applyPreset('eco')}
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-[#0f766e] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{ar ? 'إعادة ضبط' : 'Reset'}</span>
          </button>
        </div>
      </div>

      <StatusAlert error={error} success={success} />

      {loading && (
        <ProgressBar
          value={progress}
          label={progressLabel || (ar ? 'جارٍ تحويل الصفحات...' : 'Converting pages...')}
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
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Contrast className="w-4 h-4" />}
        <span>
          {files.length > 1
            ? ar
              ? `تحويل ${files.length} ملفات دفعة واحدة`
              : `Convert ${files.length} PDFs`
            : ar
            ? 'تحويل ومعاينة الملف'
            : 'Convert & Preview PDF'}
        </span>
      </button>
    </div>
  );
}

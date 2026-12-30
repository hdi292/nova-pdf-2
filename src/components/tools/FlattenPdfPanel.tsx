import { useEffect, useMemo, useState } from 'react';
import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import {
  CheckCircle2,
  FileSearch,
  Layers3,
  Loader2,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { getCachedToolFiles, setCachedToolFiles } from '@/src/lib/fileCache';
import {
  baseName,
  canvasToBytes,
  parsePageSelection,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';

type FlattenMode = 'fields' | 'visual' | 'sanitize-only';
type VisualDpi = 150 | 220 | 300;
type VisualColorMode = 'color' | 'grayscale' | 'bw';
type VisualFormat = 'jpeg' | 'png';

interface PdfAuditReport {
  pageCount: number;
  formFields: number;
  commentsCount: number;
  linksCount: number;
  hasJavaScript: boolean;
  hasLayers: boolean;
  hasAttachments: boolean;
  hasBookmarks: boolean;
  hasMetadata: boolean;
}

function getDictSafely(doc: PDFDocument, refOrObj: unknown): PDFDict | null {
  if (!refOrObj) return null;
  try {
    const looked = doc.context.lookup(refOrObj as Parameters<PDFDocument['context']['lookup']>[0]);
    return looked instanceof PDFDict ? looked : null;
  } catch {
    return null;
  }
}

function getArraySafely(doc: PDFDocument, refOrObj: unknown): PDFArray | null {
  if (!refOrObj) return null;
  try {
    const looked = doc.context.lookup(refOrObj as Parameters<PDFDocument['context']['lookup']>[0]);
    return looked instanceof PDFArray ? looked : null;
  } catch {
    return null;
  }
}

function inspectPdf(doc: PDFDocument): PdfAuditReport {
  let formFields = 0;
  try {
    formFields = doc.getForm().getFields().length;
  } catch {
    formFields = 0;
  }

  let commentsCount = 0;
  let linksCount = 0;
  let pageHasAA = false;

  const pages = doc.getPages();
  for (const page of pages) {
    if (page.node.get(PDFName.of('AA'))) pageHasAA = true;
    const annots = getArraySafely(doc, page.node.get(PDFName.of('Annots')));
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const dict = getDictSafely(doc, annots.get(i));
      if (!dict) continue;
      const subtype = dict.get(PDFName.of('Subtype'))?.toString() ?? '';
      if (subtype === '/Link') {
        linksCount += 1;
      } else if (subtype !== '/Widget') {
        commentsCount += 1;
      }
    }
  }

  const namesDict = getDictSafely(doc, doc.catalog.get(PDFName.of('Names')));
  const hasJsInNames = Boolean(namesDict?.get(PDFName.of('JavaScript')));
  const hasOpenAction = Boolean(doc.catalog.get(PDFName.of('OpenAction')));
  const hasCatalogAA = Boolean(doc.catalog.get(PDFName.of('AA')));
  const hasJavaScript = hasJsInNames || hasOpenAction || hasCatalogAA || pageHasAA;
  const hasLayers = Boolean(doc.catalog.get(PDFName.of('OCProperties')));
  const hasAttachments = Boolean(namesDict?.get(PDFName.of('EmbeddedFiles')));
  const hasBookmarks = Boolean(doc.catalog.get(PDFName.of('Outlines')));

  const hasXmp = Boolean(doc.catalog.get(PDFName.of('Metadata')));
  const hasInfo = Boolean(
    doc.getTitle() || doc.getAuthor() || doc.getSubject() || doc.getKeywords() || doc.getCreator()
  );

  return {
    pageCount: pages.length,
    formFields,
    commentsCount,
    linksCount,
    hasJavaScript,
    hasLayers,
    hasAttachments,
    hasBookmarks,
    hasMetadata: hasXmp || hasInfo,
  };
}

function applyCanvasColorFilter(canvas: HTMLCanvasElement, mode: VisualColorMode) {
  if (mode === 'color') return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const val = mode === 'bw' ? (lum > 182 ? 255 : lum < 92 ? 0 : Math.round((lum - 92) * 2.83)) : lum;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
  }
  ctx.putImageData(imgData, 0, 0);
}

function stripDocumentElements(
  doc: PDFDocument,
  opts: {
    flattenFields: boolean;
    stripComments: boolean;
    stripLinks: boolean;
    stripJavaScript: boolean;
    stripAttachments: boolean;
    stripLayers: boolean;
    stripBookmarks: boolean;
    stripMetadata: boolean;
  }
): string[] {
  const actions: string[] = [];

  if (opts.flattenFields) {
    let hadFields = false;
    try {
      const form = doc.getForm();
      hadFields = form.getFields().length > 0;
      form.flatten();
    } catch {
      // Document may have no AcroForm
    }
    try {
      if (doc.catalog.get(PDFName.of('AcroForm'))) {
        doc.catalog.delete(PDFName.of('AcroForm'));
      }
    } catch {
      // ignore
    }
    if (hadFields) actions.push('تسطيح الحقول');
  }

  if (opts.stripComments || opts.stripLinks) {
    let removed = 0;
    for (const page of doc.getPages()) {
      const annots = getArraySafely(doc, page.node.get(PDFName.of('Annots')));
      if (!annots) continue;
      for (let i = annots.size() - 1; i >= 0; i--) {
        const dict = getDictSafely(doc, annots.get(i));
        if (!dict) continue;
        const subtype = dict.get(PDFName.of('Subtype'))?.toString() ?? '';
        const shouldRemove =
          (opts.stripLinks && subtype === '/Link') ||
          (opts.stripComments && subtype !== '/Link' && subtype !== '/Widget');
        if (shouldRemove) {
          annots.remove(i);
          removed += 1;
        }
      }
      if (annots.size() === 0) {
        page.node.delete(PDFName.of('Annots'));
      }
    }
    if (removed > 0) actions.push(`إزالة ${removed} تعليق/رابط`);
  }

  if (opts.stripJavaScript) {
    let cleaned = false;
    for (const key of ['OpenAction', 'AA']) {
      if (doc.catalog.get(PDFName.of(key))) {
        doc.catalog.delete(PDFName.of(key));
        cleaned = true;
      }
    }
    const namesDict = getDictSafely(doc, doc.catalog.get(PDFName.of('Names')));
    if (namesDict?.get(PDFName.of('JavaScript'))) {
      namesDict.delete(PDFName.of('JavaScript'));
      cleaned = true;
    }
    for (const page of doc.getPages()) {
      if (page.node.get(PDFName.of('AA'))) {
        page.node.delete(PDFName.of('AA'));
        cleaned = true;
      }
    }
    if (cleaned) actions.push('إزالة السكريبتات');
  }

  if (opts.stripAttachments) {
    const namesDict = getDictSafely(doc, doc.catalog.get(PDFName.of('Names')));
    if (namesDict?.get(PDFName.of('EmbeddedFiles'))) {
      namesDict.delete(PDFName.of('EmbeddedFiles'));
      actions.push('إزالة المرفقات');
    }
  }

  if (opts.stripLayers && doc.catalog.get(PDFName.of('OCProperties'))) {
    doc.catalog.delete(PDFName.of('OCProperties'));
    actions.push('دمج بيانات الطبقات');
  }

  if (opts.stripBookmarks && doc.catalog.get(PDFName.of('Outlines'))) {
    doc.catalog.delete(PDFName.of('Outlines'));
    actions.push('إزالة الإشارات المرجعية');
  }

  if (opts.stripMetadata) {
    try {
      doc.setTitle('');
      doc.setAuthor('');
      doc.setSubject('');
      doc.setKeywords([]);
      doc.setProducer('');
      doc.setCreator('');
      doc.catalog.delete(PDFName.of('Metadata'));
      actions.push('مسح البيانات الوصفية');
    } catch {
      // ignore
    }
  }

  return actions;
}

export function FlattenPdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFilesState] = useState<File[]>(() => getCachedToolFiles('flatten-pdf'));
  const setFiles = (newFiles: File[]) => {
    setFilesState(newFiles);
    setCachedToolFiles('flatten-pdf', newFiles);
  };

  const [audit, setAudit] = useState<PdfAuditReport | null>(null);
  const [inspecting, setInspecting] = useState(false);

  // Core mode
  const [flattenMode, setFlattenMode] = useState<FlattenMode>('fields');

  // Granular element controls
  const [flattenFields, setFlattenFields] = useState(true);
  const [stripComments, setStripComments] = useState(false);
  const [stripLinks, setStripLinks] = useState(false);
  const [stripJavaScript, setStripJavaScript] = useState(true);
  const [stripAttachments, setStripAttachments] = useState(false);
  const [stripLayers, setStripLayers] = useState(true);
  const [stripBookmarks, setStripBookmarks] = useState(false);
  const [stripMetadata, setStripMetadata] = useState(false);

  // Visual flatten settings
  const [visualDpi, setVisualDpi] = useState<VisualDpi>(220);
  const [visualColor, setVisualColor] = useState<VisualColorMode>('color');
  const [visualFormat, setVisualFormat] = useState<VisualFormat>('jpeg');
  const [jpegQuality, setJpegQuality] = useState(88);
  const [visualPageRange, setVisualPageRange] = useState('');

  const [customFilename, setCustomFilename] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة وجاهز للتسطيح والتأمين.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setError('');
    setSuccess('');
    setAudit(null);
    setVisualPageRange('');
    onPreview(null);

    if (!files[0]) return;
    setCustomFilename(`${baseName(files[0].name)}-flattened`);

    let cancelled = false;
    setInspecting(true);
    (async () => {
      try {
        const buf = await files[0].arrayBuffer();
        const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
        if (cancelled) return;
        setAudit(inspectPdf(doc));
      } catch {
        if (!cancelled) setError('تعذر قراءة الملف. تأكد أنه ملف PDF صالح.');
      } finally {
        if (!cancelled) setInspecting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  const applyPreset = (preset: 'contract' | 'print' | 'privacy' | 'light') => {
    if (preset === 'contract') {
      setFlattenMode('visual');
      setVisualDpi(220);
      setVisualColor('color');
      setVisualFormat('jpeg');
      setJpegQuality(90);
      setStripJavaScript(true);
      setStripMetadata(true);
      setStripAttachments(true);
      setStripComments(true);
      setStripLinks(false);
      setStripLayers(true);
      setStripBookmarks(false);
      setFlattenFields(true);
    } else if (preset === 'print') {
      setFlattenMode('fields');
      setFlattenFields(true);
      setStripJavaScript(true);
      setStripLayers(true);
      setStripComments(false);
      setStripLinks(false);
      setStripAttachments(false);
      setStripBookmarks(false);
      setStripMetadata(false);
    } else if (preset === 'privacy') {
      setFlattenMode('fields');
      setFlattenFields(true);
      setStripComments(true);
      setStripLinks(false);
      setStripJavaScript(true);
      setStripAttachments(true);
      setStripLayers(true);
      setStripBookmarks(true);
      setStripMetadata(true);
    } else if (preset === 'light') {
      setFlattenMode('visual');
      setVisualDpi(150);
      setVisualColor('color');
      setVisualFormat('jpeg');
      setJpegQuality(78);
      setStripJavaScript(true);
      setStripMetadata(true);
      setStripAttachments(true);
      setStripComments(true);
      setStripLinks(false);
      setStripLayers(true);
      setStripBookmarks(false);
      setFlattenFields(true);
    }
  };

  const handleReset = () => {
    setFlattenMode('fields');
    setFlattenFields(true);
    setStripComments(false);
    setStripLinks(false);
    setStripJavaScript(true);
    setStripAttachments(false);
    setStripLayers(true);
    setStripBookmarks(false);
    setStripMetadata(false);
    setVisualDpi(220);
    setVisualColor('color');
    setVisualFormat('jpeg');
    setJpegQuality(88);
    setVisualPageRange('');
  };

  const totalFindings = useMemo(() => {
    if (!audit) return 0;
    return (
      audit.formFields +
      audit.commentsCount +
      audit.linksCount +
      (audit.hasJavaScript ? 1 : 0) +
      (audit.hasLayers ? 1 : 0) +
      (audit.hasAttachments ? 1 : 0) +
      (audit.hasBookmarks ? 1 : 0) +
      (audit.hasMetadata ? 1 : 0)
    );
  }, [audit]);

  const runFlattenPdf = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(8);

    try {
      const origBuf = await files[0].arrayBuffer();
      const cleanName =
        customFilename.trim().replace(/\.pdf$/i, '') || `${baseName(files[0].name)}-flattened`;

      const stripOpts = {
        flattenFields: flattenMode === 'fields' ? true : flattenFields,
        stripComments,
        stripLinks,
        stripJavaScript,
        stripAttachments,
        stripLayers,
        stripBookmarks,
        stripMetadata,
      };

      // Mode 1 & 3: Vector / selective strip without rasterizing
      if (flattenMode === 'fields' || flattenMode === 'sanitize-only') {
        const doc = await PDFDocument.load(origBuf, { ignoreEncryption: true });
        setProgress(40);
        const applied = stripDocumentElements(doc, stripOpts);
        setProgress(85);
        const out = await doc.save({ useObjectStreams: true });
        setProgress(100);
        const note =
          applied.length > 0
            ? `${flattenMode === 'fields' ? 'تسطيح متجه (يحفظ النص)' : 'تنظيف انتقائي'} · ${applied.join('، ')}`
            : 'تم فحص الملف وإعادة حفظه بشكل نظيف (يحفظ النص)';
        onPreview({
          kind: 'pdf',
          filename: `${cleanName}.pdf`,
          bytes: out,
          mime: 'application/pdf',
          originalSize: files[0].size,
          summaryNote: note,
        });
        setSuccess('تمت المعالجة بنجاح. راجع المعاينة بالأسفل قبل التحميل.');
        return;
      }

      // Mode 2: Full or selective-range visual raster flatten
      const pdfJsDoc = await loadPdfJsDocument(origBuf);
      let srcLibDoc: PDFDocument | null = null;
      try {
        const count = pdfJsDoc.numPages;
        const targetPages = visualPageRange.trim()
          ? new Set(parsePageSelection(count, 1, count, visualPageRange))
          : null;

        if (targetPages && targetPages.size === 0) {
          setError('نطاق الصفحات المحدد غير صالح. مثال: 1-3, 5');
          return;
        }

        const outDoc = await PDFDocument.create();
        const isPartial = targetPages !== null && targetPages.size < count;
        if (isPartial) {
          srcLibDoc = await PDFDocument.load(origBuf, { ignoreEncryption: true });
          // Pre-clean the source doc before copying untouched pages
          stripDocumentElements(srcLibDoc, stripOpts);
        }

        const baseScale = visualDpi / 72;
        const countToRaster = targetPages ? targetPages.size : count;
        // Safety cap for mobile memory on very large PDFs
        const maxScale = countToRaster > 40 ? Math.min(baseScale, 2.2) : countToRaster > 20 ? Math.min(baseScale, 2.8) : baseScale;

        for (let i = 1; i <= count; i++) {
          const shouldFlatten = !targetPages || targetPages.has(i);
          if (!shouldFlatten && srcLibDoc) {
            const [copied] = await outDoc.copyPages(srcLibDoc, [i - 1]);
            outDoc.addPage(copied);
          } else {
            const origPage = await pdfJsDoc.getPage(i);
            const vp = origPage.getViewport({ scale: 1 });
            // Clamp huge single-page posters so canvas never hits browser limit
            const maxDimPx = 3600;
            const dimScaleCap = Math.min(maxDimPx / Math.max(1, vp.width), maxDimPx / Math.max(1, vp.height));
            const finalScale = Math.max(0.75, Math.min(maxScale, dimScaleCap));

            const canvas = await renderPageToCanvas(pdfJsDoc, i, finalScale);
            applyCanvasColorFilter(canvas, visualColor);
            const mimeType = visualFormat === 'png' ? 'image/png' : 'image/jpeg';
            const imgBytes = await canvasToBytes(canvas, mimeType, jpegQuality / 100);
            releaseCanvas(canvas);

            const embedded =
              visualFormat === 'png'
                ? await outDoc.embedPng(imgBytes)
                : await outDoc.embedJpg(imgBytes);
            const page = outDoc.addPage([vp.width, vp.height]);
            page.drawImage(embedded, { x: 0, y: 0, width: vp.width, height: vp.height });
          }

          setProgress(Math.round(12 + (i / count) * 80));
          await yieldToMain();
        }

        if (stripMetadata) {
          stripDocumentElements(outDoc, {
            flattenFields: false,
            stripComments: false,
            stripLinks: false,
            stripJavaScript: false,
            stripAttachments: false,
            stripLayers: false,
            stripBookmarks: false,
            stripMetadata: true,
          });
        }

        const out = await outDoc.save({ useObjectStreams: true });
        setProgress(100);

        const colorLabel =
          visualColor === 'grayscale' ? 'رمادي' : visualColor === 'bw' ? 'أبيض وأسود' : 'ملوّن';
        const scopeLabel = targetPages ? `صفحات محددة (${targetPages.size}/${count})` : `كامل (${count} صفحة)`;
        onPreview({
          kind: 'pdf',
          filename: `${cleanName}.pdf`,
          bytes: out,
          mime: 'application/pdf',
          originalSize: files[0].size,
          summaryNote: `تسطيح بصري · ${visualDpi} DPI · ${colorLabel} · ${scopeLabel}`,
        });
        setSuccess('تم تسطيح الملف بصرياً وتأمينه بنجاح. راجع المعاينة بالأسفل قبل التحميل.');
      } finally {
        await destroyPdfJsDocument(pdfJsDoc);
      }
    } catch (e) {
      console.error('Flatten PDF failed:', e);
      setError(e instanceof Error ? e.message : 'تعذر تسطيح الملف. تأكد أنه PDF غير تالف.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        accept="application/pdf,.pdf"
        multiple={false}
        label="اسحب وأفلت ملف PDF لفحصه وتسطيحه وتأمينه"
      />

      {/* Instant Pre-Flatten Security & Elements Inspection */}
      {inspecting && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-[#0f766e]" />
          <span>جاري فحص النماذج والتعليقات والسكريبتات داخل الملف...</span>
        </div>
      )}

      {audit && (
        <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* Audit Report Card */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                <FileSearch className="w-4 h-4 text-[#0f766e]" />
                <span className="tabular-nums">نتائج الفحص الفوري ({audit.pageCount} صفحة)</span>
              </div>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0f766e] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة الضبط</span>
              </button>
            </div>

            {totalFindings === 0 ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>لم يُعثر على حقول نماذج أو تعليقات أو سكريبتات نشطة. يمكنك التسطيح البصري الكامل لمنع التعديل.</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">حقول النماذج</div>
                  <div className={`font-extrabold tabular-nums mt-0.5 ${audit.formFields > 0 ? 'text-amber-600' : 'text-slate-700 dark:text-slate-300'}`}>
                    {audit.formFields}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">تعليقات / ملاحظات</div>
                  <div className={`font-extrabold tabular-nums mt-0.5 ${audit.commentsCount > 0 ? 'text-amber-600' : 'text-slate-700 dark:text-slate-300'}`}>
                    {audit.commentsCount}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">روابط قابلة للنقر</div>
                  <div className="font-extrabold tabular-nums mt-0.5 text-slate-700 dark:text-slate-300">
                    {audit.linksCount}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">سكريبتات / إجراءات</div>
                  <div className={`font-extrabold mt-0.5 ${audit.hasJavaScript ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {audit.hasJavaScript ? 'موجودة ⚠️' : 'غير موجودة'}
                  </div>
                </div>
              </div>
            )}

            {(audit.hasLayers || audit.hasAttachments || audit.hasBookmarks || audit.hasMetadata) && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400 pt-0.5">
                {audit.hasMetadata && <span>• يحتوي على بيانات وصفية (مؤلف/برنامج)</span>}
                {audit.hasLayers && <span>• يحتوي على طبقات (Layers)</span>}
                {audit.hasAttachments && <span>• يحتوي على ملفات مرفقة</span>}
                {audit.hasBookmarks && <span>• يحتوي على فهرس/إشارات مرجعية</span>}
              </div>
            )}
          </div>

          {/* Quick Security Presets */}
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#0f766e]" />
              <span>قوالب سريعة جاهزة</span>
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'contract' as const, label: 'قفل عقد أو توقيع', desc: 'أعلى حماية بصرياً' },
                { id: 'print' as const, label: 'تجهيز للطباعة', desc: 'تثبيت الحقول بدقة' },
                { id: 'privacy' as const, label: 'تنظيف للخصوصية', desc: 'مسح تعليقات وبيانات' },
                { id: 'light' as const, label: 'مشاركة خفيفة', desc: 'حجم أصغر + مقفل' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className="min-h-[48px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#0f766e] text-center transition-colors cursor-pointer"
                >
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 leading-tight">{p.label}</div>
                  <div className="text-[10.5px] text-slate-500 mt-0.5">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 1. Core Flattening Mode */}
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-[#0f766e]" />
              <span>مستوى التسطيح والحماية</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    id: 'fields',
                    title: 'تسطيح ذكي للحقول',
                    desc: 'يثبّت النماذج ويحافظ على دقة النص والبحث وحجم الملف الصغير.',
                  },
                  {
                    id: 'visual',
                    title: 'تسطيح كامل بصرياً',
                    desc: 'يحوّل الصفحات إلى صور عالية الدقة لمنع أي تعديل أو استخراج للطمس.',
                  },
                  {
                    id: 'sanitize-only',
                    title: 'تنظيف انتقائي فقط',
                    desc: 'يزيل التعليقات أو السكريبتات أو البيانات الخفية حسب اختيارك.',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFlattenMode(opt.id)}
                  className={`p-3 rounded-xl border text-start transition-colors cursor-pointer ${
                    flattenMode === opt.id
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0f766e]/60'
                  }`}
                >
                  <div className="text-xs sm:text-sm font-extrabold">{opt.title}</div>
                  <div className={`text-[11px] mt-1 leading-relaxed ${flattenMode === opt.id ? 'text-white/90' : 'text-slate-500'}`}>
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 2. Visual Mode Specific Options */}
          {flattenMode === 'visual' && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">دقة التسطيح البصري</span>
                  <select
                    value={visualDpi}
                    onChange={(e) => setVisualDpi(Number(e.target.value) as VisualDpi)}
                    className="nova-input text-sm font-semibold tabular-nums"
                  >
                    <option value={150}>150 DPI (خفيف للمشاركة)</option>
                    <option value={220}>220 DPI (متوازن — موصى به)</option>
                    <option value={300}>300 DPI (فائق للطباعة)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">نمط الألوان</span>
                  <select
                    value={visualColor}
                    onChange={(e) => setVisualColor(e.target.value as VisualColorMode)}
                    className="nova-input text-sm font-semibold"
                  >
                    <option value="color">ملوّن أصلي</option>
                    <option value="grayscale">تدرج رمادي</option>
                    <option value="bw">أبيض وأسود حاد (كمستند ممسوح)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">صيغة التضمين</span>
                  <select
                    value={visualFormat}
                    onChange={(e) => setVisualFormat(e.target.value as VisualFormat)}
                    className="nova-input text-sm font-semibold"
                  >
                    <option value="jpeg">JPEG (حجم أصغر)</option>
                    <option value="png">PNG (دقة بدون فقدان)</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                {visualFormat === 'jpeg' && (
                  <label className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                      <span>جودة الضغط (JPEG)</span>
                      <span className="tabular-nums text-[#0f766e] dark:text-[#2dd4bf]">{jpegQuality}%</span>
                    </div>
                    <input
                      type="range"
                      min={60}
                      max={96}
                      step={2}
                      value={jpegQuality}
                      onChange={(e) => setJpegQuality(Number(e.target.value))}
                      className="w-full accent-[#0f766e] cursor-pointer"
                    />
                  </label>
                )}

                <label className="space-y-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    تسطيح صفحات محددة فقط (اختياري — اتركه فارغاً للكل)
                  </span>
                  <input
                    value={visualPageRange}
                    onChange={(e) => setVisualPageRange(e.target.value)}
                    placeholder={`مثال: 1 أو 2-${Math.min(4, audit.pageCount)}`}
                    className="nova-input text-sm tabular-nums"
                  />
                </label>
              </div>

              <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5 rounded-lg leading-relaxed">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {visualPageRange.trim()
                    ? 'الصفحات المحددة فقط ستتحول إلى صور مقفلة، بينما باقي الصفحات تبقى نصاً قابلاً للبحث والتحديد.'
                    : 'التسطيح البصري الكامل يجعل النص غير قابل للتحديد أو البحث ويضمن عدم إمكانية فك الطمس أو التعديل على التوقيع.'}
                </span>
              </div>
            </div>
          )}

          {/* 3. Selective Cleanup Toggles */}
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0f766e]" />
              <span>خيارات التنظيف والأمان الإضافية</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-sm font-medium">
              {flattenMode === 'sanitize-only' && (
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={flattenFields}
                    onChange={(e) => setFlattenFields(e.target.checked)}
                    className="w-4 h-4 accent-[#0f766e]"
                  />
                  <span>تسطيح حقول النماذج</span>
                </label>
              )}

              {(flattenMode !== 'visual' || Boolean(visualPageRange.trim())) && (
                <>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stripComments}
                      onChange={(e) => setStripComments(e.target.checked)}
                      className="w-4 h-4 accent-[#0f766e]"
                    />
                    <span>إزالة التعليقات والملاحظات</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stripLinks}
                      onChange={(e) => setStripLinks(e.target.checked)}
                      className="w-4 h-4 accent-[#0f766e]"
                    />
                    <span>إزالة الروابط التشعبية</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stripJavaScript}
                      onChange={(e) => setStripJavaScript(e.target.checked)}
                      className="w-4 h-4 accent-[#0f766e]"
                    />
                    <span>حذف السكريبتات التلقائية (JS)</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stripAttachments}
                      onChange={(e) => setStripAttachments(e.target.checked)}
                      className="w-4 h-4 accent-[#0f766e]"
                    />
                    <span>إزالة الملفات المرفقة</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stripLayers}
                      onChange={(e) => setStripLayers(e.target.checked)}
                      className="w-4 h-4 accent-[#0f766e]"
                    />
                    <span>إزالة بيانات الطبقات (Layers)</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stripBookmarks}
                      onChange={(e) => setStripBookmarks(e.target.checked)}
                      className="w-4 h-4 accent-[#0f766e]"
                    />
                    <span>إزالة الفهرس والإشارات</span>
                  </label>
                </>
              )}

              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stripMetadata}
                  onChange={(e) => setStripMetadata(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>مسح البيانات الوصفية (المؤلف/XMP)</span>
              </label>
            </div>
          </div>

          {/* 4. Output Filename */}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">اسم الملف الناتج</span>
            <input
              value={customFilename}
              onChange={(e) => setCustomFilename(e.target.value)}
              placeholder="nova-flattened"
              className="nova-input text-sm"
            />
          </label>
        </div>
      )}

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0}
        onClick={runFlattenPdf}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers3 className="w-4 h-4" />}
        <span>
          {flattenMode === 'visual'
            ? 'تسطيح بصري ومعاينة PDF'
            : flattenMode === 'sanitize-only'
              ? 'تنظيف ومعاينة PDF'
              : 'تسطيح الحقول ومعاينة PDF'}
        </span>
      </button>
    </div>
  );
}

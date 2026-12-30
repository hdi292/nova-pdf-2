import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { computeFittedSliceRect, computeSmartCanvasSlices } from '@/src/lib/smartPdfPagination';
import { jsPDF } from 'jspdf';
import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import { createWorker } from 'tesseract.js';
import {
  AlertTriangle,
  AlignLeft,
  AlignRight,
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Loader2,
  RotateCw,
  Search,
  Sparkles,
  StopCircle,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { PdfToExcelPanel } from '@/src/components/tools/PdfToExcelPanel';
import { PdfToHtmlPanel } from '@/src/components/tools/PdfToHtmlPanel';
import { repairArabicBlocksViaApi } from '@/src/lib/arabicRepairClient';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import {
  baseName,
  canvasToBlob,
  canvasToBytes,
  detectGarbledPdfText,
  downloadBlob,
  downloadText,
  embedAmiriFont,
  ensureArabicFontLoaded,
  fixArabicText,
  getAdaptiveRenderScale,
  isJpegFile,
  isPngFile,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  extractPdfPagesText,
  getPdfPageCount,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';
import { escapeHtml, sanitizeHtmlFragment } from '@/src/lib/sanitizeHtml';

const TEXT_FONT_OPTIONS = [
  { id: 'cairo', label: 'القاهرة — واضح وعصري (Cairo)', css: 'Cairo, sans-serif' },
  { id: 'tajawal', label: 'تجوال — أنيق ومرتب (Tajawal)', css: 'Tajawal, sans-serif' },
  { id: 'amiri', label: 'أميري — نسخ كلاسيكي (Amiri)', css: 'Amiri, serif' },
  { id: 'almarai', label: 'المراعي — رسمي حديث (Almarai)', css: 'Almarai, sans-serif' },
  { id: 'scheherazade', label: 'شهرزاد — نسخ كتابي مريح (Scheherazade)', css: '"Scheherazade New", serif' },
  { id: 'markazi', label: 'مركزي — مقروء ومتزن (Markazi)', css: '"Markazi Text", serif' },
  { id: 'kufi', label: 'نوتو كوفي — كوفي هندسي (Noto Kufi)', css: '"Noto Kufi Arabic", sans-serif' },
  { id: 'reem', label: 'ريم كوفي — كوفي فني (Reem Kufi)', css: '"Reem Kufi", sans-serif' },
  { id: 'ruqaa', label: 'عارف رقعة — خط الرقعة (Aref Ruqaa)', css: '"Aref Ruqaa", serif' },
  { id: 'changa', label: 'تشانغا — عريض بارز (Changa)', css: 'Changa, sans-serif' },
  { id: 'lalezar', label: 'لاليزار — عناوين سميكة (Lalezar)', css: 'Lalezar, serif' },
  { id: 'mono', label: 'أحادي — تقني وأرقام (IBM Plex Mono)', css: '"IBM Plex Mono", monospace' },
] as const;

const DEFAULT_HTML = `<div dir="rtl" style="font-family: Cairo, sans-serif; padding: 32px; color: #0f172a; line-height: 1.8;">
  <h1 style="color: #0f766e; margin: 0 0 12px;">تقرير عرض سريع</h1>
  <p>هذا مستند HTML عربي متكامل يدعم الاتجاه من اليمين إلى اليسار والتنسيق الاحترافي.</p>
  <ul>
    <li>معالجة محلية 100% داخل متصفحك.</li>
    <li>دعم كامل للخطوط العربية والهوامش.</li>
    <li>جاهز للطباعة والتحويل إلى PDF.</li>
  </ul>
</div>`;

const HTML_INVOICE_TPL = `<div dir="rtl" style="font-family: Cairo, sans-serif; padding: 32px; color: #0f172a; line-height: 1.7;">
  <div style="display:flex;justify-content:space-between;border-bottom:2px solid #0f766e;padding-bottom:12px;margin-bottom:20px;">
    <div><h1 style="color:#0f766e;margin:0;font-size:24px;">فاتورة ضريبية مبسطة</h1><p style="margin:4px 0 0;color:#475569;">رقم الفاتورة: #INV-2026-01</p></div>
    <div style="text-align:left;"><strong>Nova Business</strong><br/>التاريخ: 2026-12-24</div>
  </div>
  <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
    <thead><tr style="background:#f1f5f9;"><th style="padding:10px;border:1px solid #cbd5e1;text-align:right;">البند</th><th style="padding:10px;border:1px solid #cbd5e1;">الكمية</th><th style="padding:10px;border:1px solid #cbd5e1;">المبلغ</th></tr></thead>
    <tbody>
      <tr><td style="padding:10px;border:1px solid #cbd5e1;">تجهيز وتصميم المستندات</td><td style="padding:10px;border:1px solid #cbd5e1;text-align:center;">1</td><td style="padding:10px;border:1px solid #cbd5e1;text-align:center;">1,200</td></tr>
      <tr><td style="padding:10px;border:1px solid #cbd5e1;">خدمات أرشفة رقمية</td><td style="padding:10px;border:1px solid #cbd5e1;text-align:center;">2</td><td style="padding:10px;border:1px solid #cbd5e1;text-align:center;">800</td></tr>
    </tbody>
  </table>
  <p style="font-size:18px;font-weight:bold;color:#0f766e;">الإجمالي المستحق: 2,000</p>
</div>`;

const HTML_LETTER_TPL = `<div dir="rtl" style="font-family: Cairo, sans-serif; padding: 40px; color: #0f172a; line-height: 1.9;">
  <p style="color:#475569;">التاريخ: 2026-12-24</p>
  <h2 style="color:#0f766e;margin:16px 0;">السادة / إدارة الشؤون الإدارية المحترمين</h2>
  <p>السلام عليكم ورحمة الله وبركاته،،،</p>
  <p>نرفع لكم هذا الخطاب الرسمي بخصوص اعتماد خطة التحول الرقمي وأرشفة الملفات إلكترونياً للربع القادم، مع الالتزام الكامل بمعايير الجودة والأمان.</p>
  <p style="margin-top:36px;">وتفضلوا بقبول فائق الاحترام والتقدير،<br/><strong>المدير التنفيذي</strong></p>
</div>`;

export function ConvertTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  const { consumeHandoffFile } = useWorkflow();
  const { lang, isRtl, x } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];
  const [files, setFiles] = useState<File[]>([]);
  const [idFront, setIdFront] = useState<File[]>([]);
  const [idBack, setIdBack] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [copied, setCopied] = useState(false);

  const [imgFormat, setImgFormat] = useState<'jpeg' | 'png'>('png');
  const [imgScale, setImgScale] = useState(2.5);
  const [rangeMode, setRangeMode] = useState<'all' | 'custom'>('all');
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [fromPage, setFromPage] = useState(1);
  const [toPage, setToPage] = useState(1);
  const [renderedImages, setRenderedImages] = useState<{ name: string; url: string; blob: Blob }[]>([]);
  const renderedUrlsRef = useRef<string[]>([]);

  const [pageMode, setPageMode] = useState<'a4' | 'fit'>('a4');
  const [imgMargin, setImgMargin] = useState<0 | 18 | 36>(18);
  const [imgOrient, setImgOrient] = useState<'auto' | 'portrait' | 'landscape'>('auto');

  const [extractedText, setExtractedText] = useState('');
  const [includePageHeaders, setIncludePageHeaders] = useState(true);
  const [textExtractMode, setTextExtractMode] = useState<'smart' | 'reverse-fix' | 'ocr'>('smart');
  const [textAutoFormat, setTextAutoFormat] = useState(true);
  const [textMergeParagraphs, setTextMergeParagraphs] = useState(false);
  const [textRemoveTashkeel, setTextRemoveTashkeel] = useState(false);
  const [textFont, setTextFont] = useState<string>('cairo');
  const [textFontSize, setTextFontSize] = useState(16);
  const [textLineHeight, setTextLineHeight] = useState(1.9);
  const [textDir, setTextDir] = useState<'rtl' | 'ltr' | 'auto'>(isRtl ? 'rtl' : 'auto');
  const [textViewMode, setTextViewMode] = useState<'formatted' | 'editor'>('formatted');
  const [textUndoVal, setTextUndoVal] = useState<string | null>(null);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [textFind, setTextFind] = useState('');
  const [textReplace, setTextReplace] = useState('');
  const [garbledNotice, setGarbledNotice] = useState('');
  const [textExportName, setTextExportName] = useState('nova-text');
  const [copiedPageIdx, setCopiedPageIdx] = useState<number | null>(null);
  const [wordFontSize, setWordFontSize] = useState<20 | 24 | 28 | 32>(24);
  const [wordFontFamily, setWordFontFamily] = useState<string>('Cairo');
  const [wordPageBreak, setWordPageBreak] = useState(true);
  const [excelSplitSheets, setExcelSplitSheets] = useState(false);

  const [ocrLang, setOcrLang] = useState<string>(isRtl ? 'ara+eng' : 'eng');
  const [ocrOutputMode, setOcrOutputMode] = useState<'txt' | 'searchable-pdf'>('searchable-pdf');
  const [rtlDoc, setRtlDoc] = useState(isRtl);
  const [htmlMode, setHtmlMode] = useState<'text' | 'images'>('text');
  const [htmlInput, setHtmlInput] = useState(DEFAULT_HTML);
  const htmlPreviewRef = useRef<HTMLDivElement>(null);
  const safeHtmlPreview = useMemo(
    () => sanitizeHtmlFragment(htmlInput, { allowStyle: true }),
    [htmlInput]
  );

  const [idSizeMode, setIdSizeMode] = useState<'standard' | 'large'>('standard');
  const [idGrayscale, setIdGrayscale] = useState(false);
  const [idBorder, setIdBorder] = useState(true);

  const activeTextFont =
    TEXT_FONT_OPTIONS.find((item) => item.id === textFont) ?? TEXT_FONT_OPTIONS[0];

  const textStats = useMemo(() => {
    const clean = extractedText.replace(/---\s*صفحة\s*\d+\s*---/g, '').trim();
    const words = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
    const chars = clean.length;
    const paragraphs = clean ? clean.split(/\n+/).filter((l) => l.trim().length > 0).length : 0;
    const pages = Math.max(1, (extractedText.match(/---\s*صفحة\s*\d+\s*---/g) || []).length);
    const readMin = Math.max(1, Math.ceil(words / 180));
    return { words, chars, paragraphs, pages, readMin };
  }, [extractedText]);

  const parsedFormattedSections = useMemo(() => {
    if (!extractedText) return [];
    const lines = extractedText.split('\n');
    const sections: { title: string; items: string[] }[] = [];
    let current = { title: '', items: [] as string[] };
    for (const rawLine of lines) {
      const m = rawLine.trim().match(/^---\s*صفحة\s*(\d+)\s*---$/);
      if (m) {
        if (current.title || current.items.length > 0) sections.push(current);
        current = { title: `صفحة ${m[1]}`, items: [] };
      } else {
        current.items.push(rawLine);
      }
    }
    if (current.title || current.items.length > 0) sections.push(current);
    return sections;
  }, [extractedText]);

  useEffect(() => {
    setRtlDoc(isRtl);
  }, [isRtl]);

  useEffect(() => {
    setPdfTotalPages(0);
    setFromPage(1);
    setToPage(1);
    setGarbledNotice('');
    const first = files[0];
    setTextExportName(first ? `${baseName(first.name)}-text` : 'nova-text');
    if (!first) return;
    if (slug !== 'pdf-to-images' && slug !== 'ocr' && slug !== 'pdf-to-text' && slug !== 'pdf-to-word') return;
    if (first.type !== 'application/pdf' && !first.name.toLowerCase().endsWith('.pdf')) return;
    let cancelled = false;
    getPdfPageCount(first)
      .then((count) => {
        if (cancelled) return;
        setPdfTotalPages(count);
        setFromPage(1);
        setToPage(slug === 'ocr' ? Math.min(count, 10) : count);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [files, slug]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [scans, setScans] = useState<{ url: string; blob: Blob }[]>([]);
  const scansUrlsRef = useRef<string[]>([]);
  const [bwFilter, setBwFilter] = useState(false);

  const revokeRenderedImages = () => {
    renderedUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    renderedUrlsRef.current = [];
  };

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming && slug !== 'images-to-pdf' && slug !== 'html-to-pdf' && slug !== 'id-card-to-pdf' && slug !== 'scan-to-pdf') {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      revokeRenderedImages();
      scansUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const copyOut = async (txt: string) => {
    await navigator.clipboard.writeText(txt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const runPdfToImages = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    revokeRenderedImages();
    setRenderedImages([]);
    setProgress(0);
    try {
      const pdfDoc = await loadPdfJsDocument(await files[0].arrayBuffer());
      try {
        const out: { name: string; url: string; blob: Blob }[] = [];
        const ext = imgFormat === 'png' ? 'png' : 'jpg';
        const mime = imgFormat === 'png' ? 'image/png' : 'image/jpeg';
        const name = baseName(files[0].name);
        const startP = rangeMode === 'custom' ? Math.max(1, Math.min(pdfDoc.numPages, fromPage)) : 1;
        const endP = rangeMode === 'custom' ? Math.max(startP, Math.min(pdfDoc.numPages, toPage)) : pdfDoc.numPages;
        const totalOut = endP - startP + 1;
        for (let i = startP; i <= endP; i++) {
          const canvas = await renderPageToCanvas(pdfDoc, i, imgScale);
          const blob = await canvasToBlob(canvas, mime, imgFormat === 'png' ? undefined : 0.98);
          releaseCanvas(canvas);
          const url = URL.createObjectURL(blob);
          renderedUrlsRef.current.push(url);
          out.push({ name: `${name}-page-${i}.${ext}`, url, blob });
          setProgress(Math.round(((i - startP + 1) / totalOut) * 100));
          await yieldToMain();
        }
        setRenderedImages(out);
        setSuccess(`تم تحويل ${out.length} صفحة إلى صور ${ext.toUpperCase()}. راجع الصور بالأسفل ثم حمّل ما تريد.`);
      } finally {
        await destroyPdfJsDocument(pdfDoc);
      }
    } catch {
      setError('تعذر تحويل الملف إلى صور.');
    } finally {
      setLoading(false);
    }
  };

  const downloadImagesZip = async () => {
    const zip = new JSZip();
    renderedImages.forEach((im) => {
      zip.file(im.name, im.blob);
    });
    const blob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(blob, `${files[0] ? baseName(files[0].name) : 'nova'}-images.zip`);
  };

  const runImagesToPdf = async () => {
    if (files.length === 0) return setError('ارفع صورة واحدة على الأقل.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(0);
    try {
      const outDoc = await PDFDocument.create();
      let totalIn = 0;
      for (let i = 0; i < files.length; i++) {
        const fItem = files[i];
        totalIn += fItem.size;
        const isPng = isPngFile(fItem);
        const isJpg = isJpegFile(fItem);
        let embed;
        if (isPng || isJpg) {
          const bytes = new Uint8Array(await fItem.arrayBuffer());
          embed = isPng ? await outDoc.embedPng(bytes) : await outDoc.embedJpg(bytes);
        } else {
          const objUrl = URL.createObjectURL(fItem);
          try {
            const imgEl = await loadImg(objUrl);
            const canvas = document.createElement('canvas');
            canvas.width = imgEl.naturalWidth;
            canvas.height = imgEl.naturalHeight;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(imgEl, 0, 0);
            const bytes = await canvasToBytes(canvas, 'image/jpeg', 0.98);
            releaseCanvas(canvas);
            embed = await outDoc.embedJpg(bytes);
          } finally {
            URL.revokeObjectURL(objUrl);
          }
        }

        if (pageMode === 'a4') {
          const isLandscape =
            imgOrient === 'landscape' ||
            (imgOrient === 'auto' && embed.width > embed.height * 1.15);
          const pageW = isLandscape ? 841.89 : 595.28;
          const pageH = isLandscape ? 595.28 : 841.89;
          const page = outDoc.addPage([pageW, pageH]);
          const availW = Math.max(40, pageW - imgMargin * 2);
          const availH = Math.max(40, pageH - imgMargin * 2);
          const scale = Math.min(availW / embed.width, availH / embed.height);
          const w = embed.width * scale;
          const h = embed.height * scale;
          page.drawImage(embed, { x: (pageW - w) / 2, y: (pageH - h) / 2, width: w, height: h });
        } else {
          const page = outDoc.addPage([embed.width + imgMargin * 2, embed.height + imgMargin * 2]);
          page.drawImage(embed, { x: imgMargin, y: imgMargin, width: embed.width, height: embed.height });
        }
        setProgress(Math.round(((i + 1) / files.length) * 100));
        await yieldToMain();
      }
      onPreview({
        kind: 'pdf',
        filename: `nova-images-${files.length}.pdf`,
        bytes: await outDoc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: totalIn,
        summaryNote: `${files.length} صور`,
      });
      setSuccess(`تم دمج ${files.length} صورة. راجع ملف PDF بالأسفل قبل التحميل.`);
    } catch {
      setError('تعذر تحويل الصور إلى PDF.');
    } finally {
      setLoading(false);
    }
  };

  const applyTextTransform = (fn: (cur: string) => string) => {
    setTextUndoVal(extractedText);
    setExtractedText((cur) => fn(cur));
  };

  const applyLineSafeTransform = (cur: string, lineFn: (line: string) => string) =>
    cur
      .split('\n')
      .map((ln) => (/^---\s*صفحة\s*\d+\s*---$/.test(ln.trim()) ? ln : lineFn(ln)))
      .join('\n');

  const runPdfToText = async (overrideMode?: 'smart' | 'reverse-fix' | 'raw-fast' | 'ocr') => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    const mode = overrideMode ?? (textExtractMode as 'smart' | 'reverse-fix' | 'raw-fast' | 'ocr');
    if (overrideMode) setTextExtractMode(overrideMode as typeof textExtractMode);
    setLoading(true);
    setError('');
    setSuccess('');
    setGarbledNotice('');
    setProgress(5);
    setProgressLabel('');
    setTextUndoVal(null);
    onPreview(null);

    const runOcrPass = async (buf: ArrayBuffer, autoTriggered: boolean) => {
      const pdfDoc = await loadPdfJsDocument(buf);
      const startP = rangeMode === 'custom' ? Math.max(1, Math.min(pdfDoc.numPages, fromPage)) : 1;
      const endP =
        rangeMode === 'custom'
          ? Math.max(startP, Math.min(pdfDoc.numPages, toPage))
          : pdfDoc.numPages;
      const totalOut = Math.max(1, endP - startP + 1);
      const ocrLangChoice = ocrLang || 'ara+eng';
      setProgressLabel(
        autoTriggered
          ? 'تم رصد تلف في ترميز خط الملف — جاري القراءة البصرية الدقيقة (OCR) لإصلاح الحروف تلقائياً...'
          : 'جاري تهيئة محرك القراءة البصرية الدقيق (OCR)...'
      );
      const worker = await createWorker(ocrLangChoice, 1, {
        logger: (m: { status?: string; progress?: number }) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            setProgressLabel(`قراءة وتجميع الأحرف العربية بدقة (${Math.round(m.progress * 100)}%)`);
          }
        },
      });
      const chunks: string[] = [];
      try {
        for (let i = startP; i <= endP; i++) {
          setProgressLabel(`القراءة البصرية لصفحة ${i} من ${endP}...`);
          const canvas = await renderPageToCanvas(pdfDoc, i, getAdaptiveRenderScale(totalOut, 2.5));
          const res = await worker.recognize(canvas);
          releaseCanvas(canvas);
          let pageTxt = (res.data.text || '').trim();
          if (textAutoFormat || textMergeParagraphs || textRemoveTashkeel) {
            pageTxt = fixArabicText(pageTxt, {
              fixSpaces: textAutoFormat,
              fixPunctuation: textAutoFormat,
              removeTatweel: textAutoFormat,
              prettifyBullets: textAutoFormat,
              mergeLines: textMergeParagraphs,
              removeDiacritics: textRemoveTashkeel,
            });
          }
          chunks.push(includePageHeaders ? `--- صفحة ${i} ---\n${pageTxt}` : pageTxt);
          setProgress(Math.round(((i - startP + 1) / totalOut) * 100));
          await yieldToMain();
        }
      } finally {
        await worker.terminate();
        await destroyPdfJsDocument(pdfDoc);
      }

      const finalOcrText = chunks.join('\n\n');
      setExtractedText(finalOcrText);
      if (autoTriggered) {
        setGarbledNotice(
          'تم اكتشاف خلل في ترميز خط ملف PDF الأصلي (خطوط معكوسة أو تالفة)، فتم إصلاح النص تلقائياً عبر القراءة البصرية الدقيقة (OCR).'
        );
      }
      setSuccess(
        autoTriggered
          ? `تم اكتشاف تلف خط الملف وإصلاح النص تلقائياً عبر OCR لـ ${totalOut} صفحة. اختر الخط والتنسيق بالأسفل.`
          : `تم استخراج النص بصرياً بدقة عالية من ${totalOut} صفحة. يمكنك اختيار الخط والتنسيق بالأسفل.`
      );
    };

    try {
      const buf = await files[0].arrayBuffer();

      if (mode === 'ocr') {
        await runOcrPass(buf, false);
        return;
      }

      const pages = await extractPdfPagesText(buf, (p) => setProgress(Math.round(p * 0.4)));
      const startP = rangeMode === 'custom' ? Math.max(1, Math.min(pages.length, fromPage)) : 1;
      const endP = rangeMode === 'custom' ? Math.max(startP, Math.min(pages.length, toPage)) : pages.length;
      const selectedPages = pages.slice(startP - 1, endP);

      const textChunks = selectedPages.map((p) => {
        let content = p.text;
        if (mode === 'reverse-fix') {
          content = applyLineSafeTransform(content, (ln) =>
            ln.replace(/[\u0621-\u064A\u064B-\u0652]+/g, (tok) =>
              Array.from(tok).reverse().join('')
            )
          );
        }
        if (textAutoFormat || textMergeParagraphs || textRemoveTashkeel) {
          content = fixArabicText(content, {
            fixSpaces: textAutoFormat,
            fixPunctuation: textAutoFormat,
            removeTatweel: textAutoFormat,
            prettifyBullets: textAutoFormat,
            mergeLines: textMergeParagraphs,
            removeDiacritics: textRemoveTashkeel,
          });
        }
        return includePageHeaders ? `--- صفحة ${p.pageNumber} ---\n${content}` : content;
      });

      const finalText = textChunks.join('\n\n');
      const check = detectGarbledPdfText(finalText);

      // In smart mode, NEVER dump corrupted CMap garbage — automatically run OCR to read real Arabic letters!
      if (mode === 'smart' && check.isGarbled) {
        await runOcrPass(buf, true);
        return;
      }

      setExtractedText(finalText);
      if (check.isGarbled) {
        setGarbledNotice(check.reason);
      }

      setProgress(100);
      setSuccess(
        `تم استخراج النص من ${selectedPages.length} صفحة. اختر الخط المناسب واستمتع بالعرض المنظّم أو التحرير.`
      );
    } catch {
      setError('تعذر استخراج النص من الملف.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const getExportBaseName = () => {
    const raw = textExportName.trim();
    if (raw) return raw.replace(/\.(txt|docx|md|html|pdf)$/i, '');
    return files[0] ? `${baseName(files[0].name)}-text` : 'nova-text';
  };

  const exportExtractedTextAsTxt = () => {
    if (!extractedText.trim()) return;
    downloadText(extractedText, `${getExportBaseName()}.txt`);
    setSuccess('تم بدء تحميل النص بصيغة TXT.');
  };

  const exportExtractedTextAsMd = () => {
    if (!extractedText.trim()) return;
    const md = extractedText.replace(/^---\s*صفحة\s*(\d+)\s*---$/gm, '## صفحة $1');
    downloadText(md, `${getExportBaseName()}.md`, 'text/markdown;charset=utf-8');
    setSuccess('تم بدء تحميل النص بصيغة Markdown.');
  };

  const exportExtractedTextAsWord = async () => {
    if (!extractedText.trim()) return;
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(25);
    setProgressLabel('جاري تجهيز ملف Word (.docx)...');
    try {
      const isRtlDoc =
        textDir === 'rtl' ||
        (textDir === 'auto' && /[\u0590-\u08FF]/.test(extractedText));
      const docxSize = Math.max(20, Math.round(textFontSize * 1.5));
      const lines = extractedText.split('\n');
      const children: Paragraph[] = [];
      let seenHeader = false;

      const wordFontAttrs = {
        ascii: 'Cairo',
        hAnsi: 'Cairo',
        cs: 'Cairo',
        eastAsia: 'Cairo',
        hint: 'cs',
      };

      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        const headerMatch = trimmed.match(/^---\s*صفحة\s*(\d+)\s*---$/);
        if (headerMatch) {
          children.push(
            new Paragraph({
              bidirectional: isRtlDoc,
              alignment: isRtlDoc ? AlignmentType.RIGHT : AlignmentType.LEFT,
              pageBreakBefore: seenHeader,
              spacing: { before: 120, after: 140 },
              children: [
                new TextRun({
                  text: `صفحة ${headerMatch[1]}`,
                  bold: true,
                  size: docxSize + 6,
                  font: wordFontAttrs,
                  color: '0F766E',
                  rightToLeft: isRtlDoc,
                }),
              ],
            })
          );
          seenHeader = true;
        } else if (!trimmed) {
          children.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
        } else {
          const lineRtl =
            textDir === 'rtl'
              ? true
              : textDir === 'ltr'
              ? false
              : /[\u0590-\u08FF]/.test(trimmed);
          children.push(
            new Paragraph({
              bidirectional: lineRtl,
              alignment: lineRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
              spacing: { after: 100 },
              children: [
                new TextRun({
                  text: trimmed,
                  size: docxSize,
                  font: wordFontAttrs,
                  rightToLeft: lineRtl,
                }),
              ],
            })
          );
        }
      }

      const wordDoc = new Document({
        sections: [
          {
            properties: {
              page: {
                margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
              },
            },
            children,
          },
        ],
      });
      const blob = await Packer.toBlob(wordDoc);
      downloadBlob(blob, `${getExportBaseName()}.docx`);
      setProgress(100);
      setSuccess('تم تحميل النص بصيغة Word (.docx) بنجاح.');
    } catch {
      setError('تعذر تصدير النص بصيغة Word.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const exportFormattedTextAsPdf = async () => {
    if (!extractedText.trim()) return;
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    setProgressLabel('جاري تجهيز ملف PDF منسق بالخط المختار...');
    try {
      await ensureArabicFontLoaded(activeTextFont.css);
      const doc = await PDFDocument.create();

      const pageW = 1190;
      const pageH = 1684;
      const marginX = 96;
      const marginTop = 104;
      const marginBot = 96;
      const usableW = pageW - marginX * 2;
      const pxSize = Math.round(textFontSize * 1.9);
      const lineH = Math.round(pxSize * textLineHeight);

      const createA4Canvas = () => {
        const c = document.createElement('canvas');
        c.width = pageW;
        c.height = pageH;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageW, pageH);
        // Subtle top accent bar
        ctx.fillStyle = '#0f766e';
        ctx.fillRect(marginX, 56, usableW, 4);
        return { canvas: c, ctx };
      };

      const isRtlDoc =
        textDir === 'rtl' ||
        (textDir === 'auto' && /[\u0590-\u08FF]/.test(extractedText));

      const probeCanvas = document.createElement('canvas');
      const pCtx = probeCanvas.getContext('2d')!;
      pCtx.font = `${pxSize}px ${activeTextFont.css}`;

      type RenderBlock = { kind: 'header' | 'bullet' | 'line' | 'space'; text: string };
      const blocks: RenderBlock[] = [];

      for (const rawLine of extractedText.split('\n')) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          blocks.push({ kind: 'space', text: '' });
          continue;
        }
        const hMatch = trimmed.match(/^---\s*صفحة\s*(\d+)\s*---$/);
        if (hMatch) {
          blocks.push({ kind: 'header', text: `صفحة ${hMatch[1]}` });
          continue;
        }
        const isBullet = /^(?:•|\*|-)\s+/.test(trimmed);
        const words = trimmed.split(/\s+/);
        let cur = '';
        for (const w of words) {
          const test = cur ? `${cur} ${w}` : w;
          if (pCtx.measureText(test).width > usableW - 24 && cur) {
            blocks.push({ kind: isBullet ? 'bullet' : 'line', text: cur });
            cur = w;
          } else {
            cur = test;
          }
        }
        if (cur) blocks.push({ kind: isBullet ? 'bullet' : 'line', text: cur });
      }
      releaseCanvas(probeCanvas);

      const pageCanvases: HTMLCanvasElement[] = [];
      let current = createA4Canvas();
      let cursorY = marginTop;

      const pushPage = () => {
        pageCanvases.push(current.canvas);
        current = createA4Canvas();
        cursorY = marginTop;
      };

      for (const blk of blocks) {
        if (blk.kind === 'space') {
          cursorY += Math.round(lineH * 0.45);
          if (cursorY > pageH - marginBot) pushPage();
          continue;
        }
        if (blk.kind === 'header') {
          if (cursorY > marginTop + 20) cursorY += 18;
          if (cursorY + 64 > pageH - marginBot) pushPage();
          const { ctx } = current;
          ctx.fillStyle = '#f0fdfa';
          ctx.strokeStyle = '#99f6e4';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(marginX, cursorY, usableW, 52, 12);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#0f766e';
          ctx.font = `bold ${Math.round(pxSize * 0.92)}px ${activeTextFont.css}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.direction = 'rtl';
          ctx.fillText(blk.text, pageW / 2, cursorY + 26);
          cursorY += 74;
          continue;
        }

        if (cursorY + lineH > pageH - marginBot) pushPage();
        const { ctx } = current;
        const lineRtl =
          textDir === 'rtl'
            ? true
            : textDir === 'ltr'
            ? false
            : /[\u0590-\u08FF]/.test(blk.text);
        ctx.font = `${blk.kind === 'bullet' ? '600 ' : ''}${pxSize}px ${activeTextFont.css}`;
        ctx.fillStyle = '#0f172a';
        ctx.textBaseline = 'top';
        ctx.direction = lineRtl ? 'rtl' : 'ltr';
        ctx.textAlign = lineRtl ? 'right' : 'left';
        const drawX = lineRtl ? pageW - marginX - 8 : marginX + 8;
        ctx.fillText(blk.text, drawX, cursorY);
        cursorY += lineH;
      }

      pageCanvases.push(current.canvas);

      for (let idx = 0; idx < pageCanvases.length; idx++) {
        const c = pageCanvases[idx];
        const ctx = c.getContext('2d')!;
        ctx.font = `600 22px ${activeTextFont.css}`;
        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.direction = isRtlDoc ? 'rtl' : 'ltr';
        ctx.fillText(`${idx + 1} / ${pageCanvases.length}`, pageW / 2, pageH - 44);

        const jpgBytes = await canvasToBytes(c, 'image/jpeg', 0.92);
        releaseCanvas(c);
        const jpg = await doc.embedJpg(jpgBytes);
        const page = doc.addPage([595.28, 841.89]);
        page.drawImage(jpg, { x: 0, y: 0, width: 595.28, height: 841.89 });
        setProgress(Math.round(((idx + 1) / pageCanvases.length) * 100));
        await yieldToMain();
      }

      onPreview({
        kind: 'pdf',
        filename: `${getExportBaseName()}.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0]?.size,
        summaryNote: `${pageCanvases.length} صفحة بخط ${activeTextFont.id.toUpperCase()}`,
      });
      setSuccess('تم إنشاء ملف PDF منسّق وجميل بالخط المختار! راجعه بالأسفل قبل التحميل.');
    } catch {
      setError('تعذر تصدير النص كملف PDF منسّق.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const exportFormattedHtml = () => {
    const dir = textDir === 'ltr' ? 'ltr' : 'rtl';
    const html = `<!doctype html>
<html lang="${dir === 'rtl' ? 'ar' : 'en'}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${files[0] ? escapeHtml(baseName(files[0].name)) : 'Nova PDF Text'}</title>
  <link href="https://fonts.googleapis.com/css2?family=Almarai:wght@400;700&family=Amiri:wght@400;700&family=Aref+Ruqaa:wght@400;700&family=Cairo:wght@400;600;700&family=Changa:wght@400;700&family=IBM+Plex+Mono:wght@400;700&family=Lalezar&family=Markazi+Text:wght@400;700&family=Noto+Kufi+Arabic:wght@400;700&family=Reem+Kufi:wght@400;700&family=Scheherazade+New:wght@400;700&family=Tajawal:wght@400;700&display=swap" rel="stylesheet" />
  <style>
    body { font-family: ${activeTextFont.css}; font-size: ${textFontSize}px; line-height: ${textLineHeight}; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px 16px; }
    .sheet { max-width: 820px; margin: auto; background: #fff; padding: 40px; border-radius: 16px; box-shadow: 0 4px 20px rgba(15,23,42,.08); }
    .page-tag { background: #f0fdfa; color: #0f766e; border: 1px solid #99f6e4; padding: 6px 14px; border-radius: 10px; font-weight: 700; margin: 22px 0 12px; display: inline-block; }
    p { margin: 0 0 10px; }
    @media print { body { background: #fff; padding: 0; } .sheet { box-shadow: none; padding: 20px; } }
  </style>
</head>
<body>
  <div class="sheet">
    ${extractedText
      .split('\n')
      .map((ln) => {
        const m = ln.trim().match(/^---\s*صفحة\s*(\d+)\s*---$/);
        if (m) return `<div class="page-tag">صفحة ${escapeHtml(m[1])}</div>`;
        if (!ln.trim()) return '<div style="height:8px"></div>';
        return `<p>${escapeHtml(ln)}</p>`;
      })
      .join('\n    ')}
  </div>
</body>
</html>`;
    downloadBlob(
      new Blob([html], { type: 'text/html;charset=utf-8' }),
      `${getExportBaseName()}.html`
    );
    setSuccess('تم بدء تحميل صفحة النص المنسقة HTML.');
  };

  const runPdfToWord = async (overrideMode?: 'smart' | 'reverse-fix' | 'ocr') => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    const mode = overrideMode ?? textExtractMode;
    if (overrideMode) setTextExtractMode(overrideMode);
    setLoading(true);
    setError('');
    setSuccess('');
    setGarbledNotice('');
    setProgress(5);
    setProgressLabel('');
    onPreview(null);

    const buildAndPreviewDocx = async (
      pageChunks: { pageNumber: number; lines: string[] }[],
      autoTriggered: boolean
    ) => {
      const wordFontAttrs = {
        ascii: wordFontFamily,
        hAnsi: wordFontFamily,
        cs: wordFontFamily,
        eastAsia: wordFontFamily,
        hint: 'cs',
      };
      const children: Paragraph[] = [];
      const textPreview: string[] = [];
      pageChunks.forEach((p, pageIdx) => {
        textPreview.push(`=== صفحة ${p.pageNumber} ===`);
        children.push(
          new Paragraph({
            bidirectional: rtlDoc,
            alignment: rtlDoc ? AlignmentType.RIGHT : AlignmentType.LEFT,
            pageBreakBefore: wordPageBreak && pageIdx > 0,
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: `صفحة ${p.pageNumber}`,
                bold: true,
                size: wordFontSize + 6,
                font: wordFontAttrs,
                color: '0F766E',
                rightToLeft: rtlDoc,
              }),
            ],
          })
        );
        if (p.lines.length === 0) {
          children.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
        }
        p.lines.forEach((lineText) => {
          const trimmed = lineText.trim();
          if (!trimmed) {
            children.push(new Paragraph({ spacing: { after: 60 }, children: [] }));
            return;
          }
          textPreview.push(trimmed);
          const lineRtl = rtlDoc || /[\u0590-\u08FF]/.test(trimmed);
          children.push(
            new Paragraph({
              bidirectional: lineRtl,
              alignment: lineRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
              spacing: { after: 90 },
              children: [
                new TextRun({
                  text: trimmed,
                  size: wordFontSize,
                  font: wordFontAttrs,
                  rightToLeft: lineRtl,
                }),
              ],
            })
          );
        });
      });

      const wordDoc = new Document({
        sections: [
          {
            properties: {
              page: {
                margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
              },
            },
            children,
          },
        ],
      });
      const buf = await Packer.toBlob(wordDoc);
      const bytes = new Uint8Array(await buf.arrayBuffer());
      onPreview({
        kind: 'docx',
        filename: `${baseName(files[0].name)}.docx`,
        bytes,
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalSize: files[0].size,
        textContent: textPreview.join('\n'),
        summaryNote: `${pageChunks.length} صفحة كاملة إلى Word`,
      });
      if (autoTriggered) {
        setGarbledNotice(
          'تم اكتشاف تلف أو عكس في ترميز خط ملف PDF الأصلي، فتمت قراءة الصفحات بصرياً (OCR) وإصلاح النص تلقائياً داخل ملف Word.'
        );
        setSuccess(`تم إصلاح الخطوط التالفة تلقائياً عبر OCR وتجهيز مستند Word كامل (${pageChunks.length} صفحة). اضغط «تأكيد وتحميل الملف» بالأسفل.`);
      } else {
        setSuccess(`تم تجهيز مستند Word (DOCX) كامل لـ ${pageChunks.length} صفحة بنجاح. اضغط «تأكيد وتحميل الملف» بالأسفل.`);
      }
    };

    const runWordOcrPass = async (
      buf: ArrayBuffer,
      autoTriggered: boolean,
      targetPages?: number[],
      existingChunks?: { pageNumber: number; lines: string[] }[]
    ) => {
      const pdfDoc = await loadPdfJsDocument(buf);
      const startP = rangeMode === 'custom' ? Math.max(1, Math.min(pdfDoc.numPages, fromPage)) : 1;
      const endP =
        rangeMode === 'custom'
          ? Math.max(startP, Math.min(pdfDoc.numPages, toPage))
          : pdfDoc.numPages;
      const pageList =
        targetPages && targetPages.length > 0
          ? targetPages
          : Array.from({ length: endP - startP + 1 }, (_, k) => startP + k);
      const totalOut = Math.max(1, pageList.length);
      const ocrLangChoice = ocrLang || 'ara+eng';
      setProgressLabel(
        autoTriggered
          ? 'تم رصد تلف في ترميز خط الملف — جاري القراءة البصرية الدقيقة (OCR) لبناء ملف Word سليم...'
          : 'جاري تهيئة محرك القراءة البصرية (OCR) لبناء مستند Word...'
      );
      const worker = await createWorker(ocrLangChoice, 1, {
        logger: (m: { status?: string; progress?: number }) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            setProgressLabel(`قراءة وتجميع النص العربي بدقة (${Math.round(m.progress * 100)}%)`);
          }
        },
      });
      const ocrByPage = new Map<number, string[]>();
      try {
        for (let idx = 0; idx < pageList.length; idx++) {
          const pNum = pageList[idx];
          setProgressLabel(`القراءة البصرية لصفحة ${pNum} (${idx + 1} من ${totalOut})...`);
          const canvas = await renderPageToCanvas(pdfDoc, pNum, getAdaptiveRenderScale(totalOut, 2.5));
          const res = await worker.recognize(canvas);
          releaseCanvas(canvas);
          const cleaned = fixArabicText((res.data.text || '').trim(), {
            fixSpaces: true,
            fixPunctuation: true,
            removeTatweel: true,
            prettifyBullets: true,
            mergeLines: textMergeParagraphs,
          });
          ocrByPage.set(
            pNum,
            cleaned.split('\n').map((ln) => ln.trim()).filter(Boolean)
          );
          setProgress(Math.round(((idx + 1) / totalOut) * 100));
          await yieldToMain();
        }
      } finally {
        await worker.terminate();
        await destroyPdfJsDocument(pdfDoc);
      }

      const finalChunks = existingChunks
        ? existingChunks.map((ch) => ({
            pageNumber: ch.pageNumber,
            lines: ocrByPage.get(ch.pageNumber) ?? ch.lines,
          }))
        : pageList.map((pNum) => ({
            pageNumber: pNum,
            lines: ocrByPage.get(pNum) ?? [],
          }));
      await buildAndPreviewDocx(finalChunks, autoTriggered);
    };

    try {
      const buf = await files[0].arrayBuffer();

      if (mode === 'ocr') {
        await runWordOcrPass(buf, false);
        return;
      }

      const pages = await extractPdfPagesText(buf, (p) => setProgress(Math.round(p * 0.6)));
      const startP = rangeMode === 'custom' ? Math.max(1, Math.min(pages.length, fromPage)) : 1;
      const endP = rangeMode === 'custom' ? Math.max(startP, Math.min(pages.length, toPage)) : pages.length;
      const selectedPages = pages.slice(startP - 1, endP);

      const rawCombined = selectedPages.map((p) => p.text).join('\n\n');
      const rawCheck = detectGarbledPdfText(rawCombined);

      const pageChunks = selectedPages.map((p) => {
        let content = p.text;
        if (mode === 'reverse-fix') {
          content = applyLineSafeTransform(content, (ln) =>
            ln.replace(/[\u0621-\u064A\u064B-\u0652]+/g, (tok) =>
              Array.from(tok).reverse().join('')
            )
          );
        }
        content = fixArabicText(content, {
          fixSpaces: true,
          fixPunctuation: true,
          removeTatweel: true,
          prettifyBullets: true,
          mergeLines: textMergeParagraphs,
        });
        return {
          pageNumber: p.pageNumber,
          lines: content.split('\n').map((ln) => ln.trim()).filter(Boolean),
        };
      });

      const combinedText = pageChunks.map((p) => p.lines.join('\n')).join('\n\n');
      const check = rawCheck.isGarbled ? rawCheck : detectGarbledPdfText(combinedText);

      if (mode === 'smart') {
        const brokenPages = pageChunks
          .filter((p, idx) => {
            const rawP = selectedPages[idx]?.text || '';
            return detectGarbledPdfText(rawP).isGarbled || detectGarbledPdfText(p.lines.join('\n')).isGarbled;
          })
          .map((p) => p.pageNumber);

        if (check.isGarbled || brokenPages.length > 0) {
          try {
            if (check.isGarbled) {
              await runWordOcrPass(buf, true);
            } else {
              await runWordOcrPass(buf, true, brokenPages, pageChunks);
            }
            return;
          } catch {
            // If OCR fails (e.g., slow mobile connection blocking Tesseract data), restore Arabic via /api/repair-arabic
            setProgressLabel('تعذر تحميل OCR — جاري ترميم وإصلاح الكلمات العربية تلقائياً...');
            const repairedChunks = [];
            for (let ci = 0; ci < pageChunks.length; ci++) {
              const ch = pageChunks[ci];
              if (ch.lines.length > 0) {
                try {
                  const fixedLines = await repairArabicBlocksViaApi(ch.lines);
                  repairedChunks.push({ pageNumber: ch.pageNumber, lines: fixedLines });
                } catch {
                  repairedChunks.push(ch);
                }
              } else {
                repairedChunks.push(ch);
              }
            }
            await buildAndPreviewDocx(repairedChunks, true);
            setProgress(100);
            return;
          }
        }
      }

      if (check.isGarbled) {
        setGarbledNotice(check.reason);
      }
      await buildAndPreviewDocx(pageChunks, false);
      setProgress(100);
    } catch {
      setError('تعذر تحويل الملف إلى Word.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const runPdfToExcel = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const pages = await extractPdfPagesText(await files[0].arrayBuffer(), setProgress);
      const wb = XLSX.utils.book_new();
      const allRows: string[][] = [];
      let sheetCount = 0;

      for (const page of pages) {
        const pageRows: string[][] = [];
        for (const line of page.lines) {
          const cells: string[] = [];
          if (line.items.length > 0) {
            let current = line.items[0].text;
            let lastX = line.items[0].x;
            for (let i = 1; i < line.items.length; i++) {
              const prev = line.items[i - 1];
              const it = line.items[i];
              const gap =
                prev.w !== undefined && it.w !== undefined
                  ? Math.max(it.x - (prev.x + prev.w), prev.x - (it.x + it.w))
                  : Math.abs(it.x - lastX);
              const threshold = prev.w !== undefined && it.w !== undefined ? 18 : 36;
              if (gap > threshold) {
                cells.push(current.trim());
                current = it.text;
              } else {
                current += ' ' + it.text;
              }
              lastX = it.x;
            }
            cells.push(current.trim());
          }
          if (cells.length > 0) {
            pageRows.push(cells);
            allRows.push(cells);
          }
        }
        if (excelSplitSheets && pageRows.length > 0) {
          const wsPage = XLSX.utils.aoa_to_sheet(pageRows);
          if (/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(pageRows.flat().join(' '))) {
            wsPage['!views'] = [{ rightToLeft: true }];
          }
          XLSX.utils.book_append_sheet(wb, wsPage, `Page ${page.pageNumber}`);
          sheetCount++;
        }
      }

      if (!excelSplitSheets || sheetCount === 0) {
        const ws = XLSX.utils.aoa_to_sheet(allRows);
        if (/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(allRows.flat().join(' '))) {
          ws['!views'] = [{ rightToLeft: true }];
        }
        XLSX.utils.book_append_sheet(wb, ws, 'Data');
      }

      const arr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
      onPreview({
        kind: 'xlsx',
        filename: `${baseName(files[0].name)}.xlsx`,
        bytes: new Uint8Array(arr),
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        originalSize: files[0].size,
        tableRows: allRows,
        summaryNote: `${allRows.length} صف`,
      });
      setSuccess(`تم تحليل ${allRows.length} صفاً. راجع الجدول بالأسفل قبل التحميل.`);
    } catch {
      setError('تعذر تحويل الملف إلى Excel.');
    } finally {
      setLoading(false);
    }
  };

  const runPdfToHtml = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(0);
    try {
      const buf = await files[0].arrayBuffer();
      let body = '';
      if (htmlMode === 'text') {
        const pages = await extractPdfPagesText(buf, setProgress);
        body = pages
          .map(
            (p) =>
              `<section style="margin-bottom:24px;padding:16px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;"><h2>صفحة ${p.pageNumber}</h2>${p.lines
                .map((l) => `<p>${escapeHtml(l.text)}</p>`)
                .join('')}</section>`
          )
          .join('\n');
      } else {
        const pdfDoc = await loadPdfJsDocument(buf);
        try {
          const imgs: string[] = [];
          const htmlScale = getAdaptiveRenderScale(pdfDoc.numPages, 2.2);
          for (let i = 1; i <= pdfDoc.numPages; i++) {
            const canvas = await renderPageToCanvas(pdfDoc, i, htmlScale);
            const url = canvas.toDataURL('image/jpeg', 0.9);
            releaseCanvas(canvas);
            imgs.push(`<img src="${url}" alt="صفحة ${i}" style="max-width:100%;display:block;margin:16px auto;border:1px solid #ddd;"/>`);
            setProgress(Math.round((i / pdfDoc.numPages) * 100));
            await yieldToMain();
          }
          body = imgs.join('\n');
        } finally {
          await destroyPdfJsDocument(pdfDoc);
        }
      }
      const fullHtml = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(baseName(files[0].name))}</title><style>body{font-family:Cairo,sans-serif;max-width:860px;margin:24px auto;padding:16px;background:#f8fafc;color:#0f172a;line-height:1.8}</style></head><body>${body}</body></html>`;
      onPreview({
        kind: 'html',
        filename: `${baseName(files[0].name)}.html`,
        bytes: new TextEncoder().encode(fullHtml),
        mime: 'text/html;charset=utf-8',
        originalSize: files[0].size,
        htmlContent: fullHtml,
        summaryNote: 'صفحة HTML متجاوبة',
      });
      setSuccess('تم إنشاء صفحة HTML. استعرضها بالأسفل قبل التحميل.');
    } catch {
      setError('تعذر تحويل الملف إلى HTML.');
    } finally {
      setLoading(false);
    }
  };

  const runHtmlToPdf = async () => {
    const el = htmlPreviewRef.current;
    if (!el) return;
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(35);
    try {
      await ensureArabicFontLoaded();
      const estHeight = Math.max(1, el.scrollHeight || 1000);
      const safeScale = Math.max(1, Math.min(2.4, 13800 / estHeight));
      const elW = Math.max(320, el.scrollWidth || el.offsetWidth || 794);
      const canvas = await safeHtml2Canvas(el, {
        scale: safeScale,
        width: elW,
        windowWidth: elW,
        x: 0,
        y: 0,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const pxPerMm = canvas.width / pageW;
      const maxSlicePx = Math.max(160, Math.floor((pageH - 6) * pxPerMm));
      const slices = computeSmartCanvasSlices(canvas, {
        maxSlicePx,
        bgHex: '#ffffff',
        minFillRatio: 0.35,
        fitSinglePageRatio: 1.28,
      });
      let pageIdx = 0;

      for (const sl of slices) {
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = Math.max(1, sl.height);
        const pCtx = pageCanvas.getContext('2d')!;
        pCtx.fillStyle = '#ffffff';
        pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pCtx.drawImage(canvas, 0, sl.startY, canvas.width, sl.height, 0, 0, canvas.width, sl.height);
        const sliceBytes = await canvasToBytes(pageCanvas, 'image/jpeg', 0.96);
        releaseCanvas(pageCanvas);
        const rect = computeFittedSliceRect({
          sliceWidthPx: canvas.width,
          sliceHeightPx: sl.height,
          pageWidthMm: pageW,
          pageHeightMm: pageH,
          padXMm: 0,
          padYMm: 3,
        });
        if (pageIdx > 0) pdf.addPage();
        pdf.addImage(sliceBytes, 'JPEG', rect.x, rect.y, rect.w, rect.h, undefined, 'FAST');
        pageIdx += 1;
        await yieldToMain();
      }
      releaseCanvas(canvas);
      const pdfBytes = new Uint8Array(pdf.output('arraybuffer'));
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: 'nova-html-document.pdf',
        bytes: pdfBytes,
        mime: 'application/pdf',
        summaryNote: 'محوّل من HTML',
      });
      setSuccess('تم تجهيز ملف PDF. راجعه بالأسفل قبل التحميل.');
    } catch {
      setError('تعذر تصدير HTML إلى PDF.');
    } finally {
      setLoading(false);
    }
  };

  const runOcr = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setExtractedText('');
    setProgress(5);
    setProgressLabel('OCR...');
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker(ocrLang, 1, {
        logger: (m) => {
          if (typeof m.progress === 'number') setProgress(Math.round(m.progress * 100));
          if (m.status === 'recognizing text') setProgressLabel('OCR...');
        },
      });

      const chunks: string[] = [];
      let scannedPages = 0;

      const outDoc = ocrOutputMode === 'searchable-pdf' ? await PDFDocument.create() : null;
      const textFont = outDoc
        ? await embedAmiriFont(outDoc).catch(() => outDoc.embedFont(StandardFonts.Helvetica))
        : null;

      type OcrWord = { text?: string; bbox?: { x0: number; y0: number; x1: number; y1: number } };
      const collectWords = (data: unknown): OcrWord[] => {
        const d = data as {
          words?: OcrWord[];
          blocks?: { paragraphs?: { lines?: { words?: OcrWord[] }[] }[] }[];
        };
        if (Array.isArray(d.words) && d.words.length > 0) return d.words;
        const collected: OcrWord[] = [];
        for (const blk of d.blocks || []) {
          for (const para of blk.paragraphs || []) {
            for (const ln of para.lines || []) {
              for (const wd of ln.words || []) {
                collected.push(wd);
              }
            }
          }
        }
        return collected;
      };

      const appendSearchablePage = async (
        imgBytes: Uint8Array,
        imgType: 'png' | 'jpg',
        canvasW: number,
        canvasH: number,
        pageW: number,
        pageH: number,
        words: OcrWord[]
      ) => {
        if (!outDoc || !textFont) return;
        const img = imgType === 'png' ? await outDoc.embedPng(imgBytes) : await outDoc.embedJpg(imgBytes);
        const page = outDoc.addPage([pageW, pageH]);
        page.drawImage(img, { x: 0, y: 0, width: pageW, height: pageH });
        const sx = pageW / Math.max(1, canvasW);
        const sy = pageH / Math.max(1, canvasH);
        for (const w of words) {
          const txt = (w.text || '').trim();
          if (!txt || !w.bbox) continue;
          const bx0 = w.bbox.x0 * sx;
          const by1 = pageH - w.bbox.y1 * sy;
          const bh = Math.max(6, (w.bbox.y1 - w.bbox.y0) * sy);
          try {
            page.drawText(txt, {
              x: Math.max(0, bx0),
              y: Math.max(0, by1),
              size: Math.min(36, Math.max(6, bh * 0.85)),
              font: textFont,
              color: rgb(0, 0, 0),
              opacity: 0,
            });
          } catch {
            // Ignore characters unsupported by fallback WinAnsi font when offline
          }
        }
      };

      if (files[0].type === 'application/pdf' || files[0].name.toLowerCase().endsWith('.pdf')) {
        const pdfDoc = await loadPdfJsDocument(await files[0].arrayBuffer());
        try {
          const startP = rangeMode === 'custom' ? Math.max(1, Math.min(pdfDoc.numPages, fromPage)) : 1;
          const rawEnd = rangeMode === 'custom' ? Math.max(startP, Math.min(pdfDoc.numPages, toPage)) : pdfDoc.numPages;
          const endP = Math.min(rawEnd, startP + 14);
          scannedPages = endP - startP + 1;
          for (let i = startP; i <= endP; i++) {
            setProgressLabel(`${i - startP + 1}/${scannedPages}`);
            const pdfPage = await pdfDoc.getPage(i);
            const vp = pdfPage.getViewport({ scale: 1 });
            const ocrScale = getAdaptiveRenderScale(scannedPages, 2.3);
            const canvas = await renderPageToCanvas(pdfDoc, i, ocrScale);
            const cw = canvas.width;
            const ch = canvas.height;
            const pngBlob = await canvasToBlob(canvas, 'image/png');
            const jpgBytes = outDoc ? await canvasToBytes(canvas, 'image/jpeg', 0.92) : null;
            releaseCanvas(canvas);

            const res = await worker.recognize(pngBlob);
            chunks.push(`--- ${x.pageLabel} ${i} ---\n${res.data.text}`);
            if (outDoc && jpgBytes) {
              await appendSearchablePage(
                jpgBytes,
                'jpg',
                cw,
                ch,
                vp.width,
                vp.height,
                collectWords(res.data)
              );
            }
            await yieldToMain();
          }
        } finally {
          await destroyPdfJsDocument(pdfDoc);
        }
      } else {
        scannedPages = 1;
        const imgUrl = URL.createObjectURL(files[0]);
        try {
          const img = await loadImg(imgUrl);
          const res = await worker.recognize(files[0]);
          chunks.push(`--- ${x.pageLabel} 1 ---\n${res.data.text}`);
          if (outDoc) {
            let embedBytes: Uint8Array;
            let embedType: 'png' | 'jpg';
            if (isPngFile(files[0])) {
              embedBytes = new Uint8Array(await files[0].arrayBuffer());
              embedType = 'png';
            } else if (isJpegFile(files[0])) {
              embedBytes = new Uint8Array(await files[0].arrayBuffer());
              embedType = 'jpg';
            } else {
              const cv = document.createElement('canvas');
              cv.width = Math.max(1, img.naturalWidth || img.width);
              cv.height = Math.max(1, img.naturalHeight || img.height);
              const ctx = cv.getContext('2d')!;
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, cv.width, cv.height);
              ctx.drawImage(img, 0, 0);
              embedBytes = await canvasToBytes(cv, 'image/jpeg', 0.92);
              releaseCanvas(cv);
              embedType = 'jpg';
            }
            await appendSearchablePage(
              embedBytes,
              embedType,
              img.width,
              img.height,
              img.width * 0.75,
              img.height * 0.75,
              collectWords(res.data)
            );
          }
        } finally {
          URL.revokeObjectURL(imgUrl);
        }
      }

      setExtractedText(chunks.join('\n\n'));
      if (outDoc && outDoc.getPageCount() > 0) {
        const pdfBytes = await outDoc.save({ useObjectStreams: true });
        onPreview({
          kind: 'pdf',
          filename: `${baseName(files[0].name)}-searchable.pdf`,
          bytes: pdfBytes,
          mime: 'application/pdf',
          originalSize: files[0].size,
          summaryNote: `OCR · ${scannedPages} ${x.pagesWord}`,
        });
      }
      setSuccess(x.processSuccess);
    } catch {
      setError(
        lang === 'ar'
          ? 'تعذر تشغيل محرك OCR. تأكد من الاتصال بالإنترنت عند أول استخدام لتحميل حزمة اللغة، أو جرّب تقسيم الملف لصفحات أقل.'
          : 'Unable to run OCR. Make sure you are online on first use to download the language pack, or try fewer pages.'
      );
    } finally {
      if (worker) await worker.terminate();
      setLoading(false);
      setProgressLabel('');
    }
  };

  const runIdCard = async () => {
    if (!idFront[0] && !idBack[0]) return setError('ارفع صورة الوجه الأمامي والخلفي للبطاقة.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const pdfDoc = await PDFDocument.create();
      const A4W = 595.28;
      const A4H = 841.89;
      const page = pdfDoc.addPage([A4W, A4H]);
      const cardW = idSizeMode === 'large' ? 440 : 340;
      const cardH = idSizeMode === 'large' ? 280 : 215;
      const list = [idFront[0], idBack[0]].filter(Boolean);
      for (let i = 0; i < list.length; i++) {
        const fItem = list[i];
        const isPng = isPngFile(fItem);
        const isJpg = isJpegFile(fItem);
        let img;
        if (!idGrayscale && (isPng || isJpg)) {
          const bytes = new Uint8Array(await fItem.arrayBuffer());
          img = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
        } else {
          const objUrl = URL.createObjectURL(fItem);
          try {
            const imgEl = await loadImg(objUrl);
            const canvas = document.createElement('canvas');
            canvas.width = imgEl.naturalWidth;
            canvas.height = imgEl.naturalHeight;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            if (idGrayscale) ctx.filter = 'grayscale(100%) contrast(135%)';
            ctx.drawImage(imgEl, 0, 0);
            const pngBytes = await canvasToBytes(canvas, 'image/png');
            releaseCanvas(canvas);
            img = await pdfDoc.embedPng(pngBytes);
          } finally {
            URL.revokeObjectURL(objUrl);
          }
        }
        const scale = Math.min(cardW / img.width, cardH / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const y = i === 0 ? A4H - 110 - h : A4H - 110 - cardH - 48 - h;
        const xPos = (A4W - w) / 2;
        page.drawImage(img, { x: xPos, y, width: w, height: h });
        if (idBorder) {
          page.drawRectangle({
            x: xPos,
            y,
            width: w,
            height: h,
            borderWidth: 0.75,
            borderColor: rgb(0.55, 0.6, 0.65),
          });
        }
      }
      onPreview({
        kind: 'pdf',
        filename: 'nova-id-card-a4.pdf',
        bytes: await pdfDoc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        summaryNote: 'ورقة A4 للطباعة',
      });
      setSuccess('تم تجهيز ورقة A4. عاينها بالأسفل قبل الطباعة أو التحميل.');
    } catch {
      setError('تعذر إنشاء ملف البطاقة.');
    } finally {
      setLoading(false);
    }
  };

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 2560 },
          height: { ideal: 1920 },
        },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
    } catch {
      setError('تعذر تشغيل الكاميرا. اسمح بالوصول للكاميرا أو ارفع الصور مباشرة.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  };

  const captureScan = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1920;
    canvas.height = video.videoHeight || 1080;
    const ctx = canvas.getContext('2d')!;
    if (bwFilter) ctx.filter = 'grayscale(100%) contrast(145%)';
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.98);
    releaseCanvas(canvas);
    const url = URL.createObjectURL(blob);
    scansUrlsRef.current.push(url);
    setScans((prev) => [...prev, { url, blob }]);
  };

  const exportScansPdf = async () => {
    if (scans.length === 0) return setError('التقط أو أضف صورة واحدة على الأقل.');
    setLoading(true);
    setError('');
    try {
      const doc = await PDFDocument.create();
      for (const s of scans) {
        const isPng = s.blob.type.includes('png');
        const isJpg = s.blob.type.includes('jpeg') || s.blob.type.includes('jpg');
        let img;
        if (isJpg) {
          img = await doc.embedJpg(new Uint8Array(await s.blob.arrayBuffer()));
        } else if (isPng) {
          img = await doc.embedPng(new Uint8Array(await s.blob.arrayBuffer()));
        } else {
          const objUrl = URL.createObjectURL(s.blob);
          try {
            const imgEl = await loadImg(objUrl);
            const c = document.createElement('canvas');
            c.width = imgEl.naturalWidth;
            c.height = imgEl.naturalHeight;
            c.getContext('2d')!.drawImage(imgEl, 0, 0);
            const jpgBytes = await canvasToBytes(c, 'image/jpeg', 0.98);
            releaseCanvas(c);
            img = await doc.embedJpg(jpgBytes);
          } finally {
            URL.revokeObjectURL(objUrl);
          }
        }
        const A4W = 595.28;
        const A4H = 841.89;
        const p = doc.addPage([A4W, A4H]);
        const scale = Math.min((A4W - 24) / img.width, (A4H - 24) / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        p.drawImage(img, { x: (A4W - w) / 2, y: (A4H - h) / 2, width: w, height: h });
        await yieldToMain();
      }
      onPreview({
        kind: 'pdf',
        filename: `nova-scan-${scans.length}-pages.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        summaryNote: `${scans.length} صفحة ممسوحة`,
      });
      setSuccess(`تم تجهيز ${scans.length} صفحة ممسوحة ضوئياً. عاينها بالأسفل قبل التحميل.`);
    } catch {
      setError('تعذر تصدير المسح الضوئي.');
    } finally {
      setLoading(false);
    }
  };

  const rotateScan = async (idx: number) => {
    const target = scans[idx];
    if (!target) return;
    try {
      const imgEl = await loadImg(target.url);
      const canvas = document.createElement('canvas');
      canvas.width = imgEl.naturalHeight;
      canvas.height = imgEl.naturalWidth;
      const ctx = canvas.getContext('2d')!;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(imgEl, -imgEl.naturalWidth / 2, -imgEl.naturalHeight / 2);
      const nextBlob = await canvasToBlob(canvas, 'image/jpeg', 0.98);
      releaseCanvas(canvas);
      const nextUrl = URL.createObjectURL(nextBlob);
      scansUrlsRef.current.push(nextUrl);
      URL.revokeObjectURL(target.url);
      setScans((prev) => prev.map((item, i) => (i === idx ? { url: nextUrl, blob: nextBlob } : item)));
    } catch {
      setError('تعذر تدوير الصورة.');
    }
  };

  if (slug === 'pdf-to-excel') {
    return <PdfToExcelPanel onPreview={onPreview} />;
  }

  if (slug === 'pdf-to-html') {
    return <PdfToHtmlPanel onPreview={onPreview} />;
  }

  if (slug === 'html-to-pdf') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{f.htmlTemplateLabel}:</span>
          {[
            { label: f.tplBlank, html: DEFAULT_HTML },
            { label: f.tplInvoice, html: HTML_INVOICE_TPL },
            { label: f.tplLetter, html: HTML_LETTER_TPL },
          ].map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => setHtmlInput(tpl.html)}
              className="min-h-[36px] px-3 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              {tpl.label}
            </button>
          ))}
        </div>
        <div>
          <label className="block text-sm font-bold mb-1.5">{x.htmlCodeLabel}</label>
          <textarea
            rows={8}
            dir="ltr"
            value={htmlInput}
            onChange={(e) => setHtmlInput(e.target.value)}
            className="nova-input font-mono text-xs text-left resize-y"
          />
        </div>
        <div>
          <p className="text-sm font-bold mb-1.5">{x.livePreview}</p>
          <div
            ref={htmlPreviewRef}
            className="rounded-xl border border-slate-200 bg-white text-slate-900 min-h-[160px] overflow-auto"
            dangerouslySetInnerHTML={{ __html: safeHtmlPreview }}
          />
        </div>
        {loading && <ProgressBar value={progress} />}
        <StatusAlert error={error} success={success} />
        <button type="button" disabled={loading} onClick={runHtmlToPdf} className="nova-btn-primary">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          <span>{x.startPreview}</span>
        </button>
      </div>
    );
  }

  if (slug === 'id-card-to-pdf') {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FileDrop files={idFront} onFilesChange={setIdFront} accept="image/*" label={x.idFront} />
          <FileDrop files={idBack} onFilesChange={setIdBack} accept="image/*" label={x.idBack} />
        </div>
        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{f.idSizeLabel}:</span>
            <button
              type="button"
              onClick={() => setIdSizeMode('standard')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                idSizeMode === 'standard' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.idStandard}
            </button>
            <button
              type="button"
              onClick={() => setIdSizeMode('large')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                idSizeMode === 'large' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.idLarge}
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input type="checkbox" checked={idGrayscale} onChange={(e) => setIdGrayscale(e.target.checked)} className="accent-[#0f766e]" />
            <span>{f.idGrayscale}</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input type="checkbox" checked={idBorder} onChange={(e) => setIdBorder(e.target.checked)} className="accent-[#0f766e]" />
            <span>{f.idBorder}</span>
          </label>
        </div>
        <StatusAlert error={error} success={success} />
        <button type="button" disabled={loading || (!idFront[0] && !idBack[0])} onClick={runIdCard} className="nova-btn-primary">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          <span>{x.createA4}</span>
        </button>
      </div>
    );
  }

  if (slug === 'scan-to-pdf') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2">
          {!cameraOn ? (
            <button type="button" onClick={startCamera} className="nova-btn-primary">
              <Camera className="w-4 h-4" />
              <span>{x.startCamera}</span>
            </button>
          ) : (
            <>
              <button type="button" onClick={captureScan} className="nova-btn-primary">
                <Camera className="w-4 h-4" />
                <span>{x.capturePage}</span>
              </button>
              <button type="button" onClick={stopCamera} className="nova-btn-secondary">
                <StopCircle className="w-4 h-4" />
                <span>{x.stopCamera}</span>
              </button>
            </>
          )}
          <label className="nova-btn-secondary">
            <input type="checkbox" checked={bwFilter} onChange={(e) => setBwFilter(e.target.checked)} className="accent-[#0f766e]" />
            <span>{x.bwFilter}</span>
          </label>
          {scans.length > 0 && (
            <button
              type="button"
              onClick={() => {
                scans.forEach((s) => URL.revokeObjectURL(s.url));
                setScans([]);
              }}
              className="nova-btn-secondary"
            >
              <Trash2 className="w-4 h-4" />
              <span>{f.scanClearAll}</span>
            </button>
          )}
        </div>

        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full max-w-xl rounded-2xl border border-slate-300 bg-slate-950 ${cameraOn ? 'block' : 'hidden'}`}
        />

        <FileDrop
          files={[]}
          onFilesChange={(fs) => {
            const added = fs.map((fItem) => {
              const url = URL.createObjectURL(fItem);
              scansUrlsRef.current.push(url);
              return { url, blob: fItem as Blob };
            });
            setScans((prev) => [...prev, ...added]);
          }}
          accept="image/*"
          multiple
          label={x.uploadScans}
        />

        {scans.length > 0 && (
          <div className="space-y-3">
            <p className="text-sm font-bold tabular-nums">{x.capturedPages} ({scans.length})</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {scans.map((s, idx) => (
                <div key={s.url} className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                  <img src={s.url} alt={`${idx + 1}`} loading="lazy" decoding="async" className="w-full h-36 object-cover" />
                  <div className="absolute top-1.5 end-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      title={f.scanRotate}
                      onClick={() => rotateScan(idx)}
                      className="p-1.5 rounded-lg bg-slate-900/80 text-white cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(s.url);
                        setScans((p) => p.filter((_, i) => i !== idx));
                      }}
                      className="p-1.5 rounded-lg bg-rose-600 text-white cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <StatusAlert error={error} success={success} />
        <button type="button" disabled={loading || scans.length === 0} onClick={exportScansPdf} className="nova-btn-primary">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          <span>{x.createPdf}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        accept={
          slug === 'images-to-pdf'
            ? 'image/*'
            : slug === 'ocr'
            ? 'application/pdf,.pdf,image/*'
            : 'application/pdf,.pdf'
        }
        multiple={slug === 'images-to-pdf'}
        allowReorder={slug === 'images-to-pdf'}
      />

      {slug === 'pdf-to-images' && (
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap gap-3">
            <select value={imgFormat} onChange={(e) => setImgFormat(e.target.value as 'jpeg' | 'png')} className="nova-input w-48">
              <option value="png">{x.pngLossless}</option>
              <option value="jpeg">{x.jpgHigh}</option>
            </select>
            <select value={imgScale} onChange={(e) => setImgScale(Number(e.target.value))} className="nova-input w-56">
              <option value={1.6}>{x.dpiMed}</option>
              <option value={2.5}>{x.dpiHigh}</option>
              <option value={3.0}>{x.dpiUltra}</option>
            </select>
          </div>
          {pdfTotalPages > 1 && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setRangeMode('all')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  rangeMode === 'all' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.pageRangeAll} ({pdfTotalPages})
              </button>
              <button
                type="button"
                onClick={() => setRangeMode('custom')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  rangeMode === 'custom' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.pageRangeCustom}
              </button>
              {rangeMode === 'custom' && (
                <div className="flex items-center gap-2">
                  <input type="number" min={1} max={pdfTotalPages} value={fromPage} onChange={(e) => setFromPage(Math.max(1, Number(e.target.value)))} className="nova-input w-20 tabular-nums" />
                  <span className="text-xs text-slate-500">→</span>
                  <input type="number" min={1} max={pdfTotalPages} value={toPage} onChange={(e) => setToPage(Math.max(1, Number(e.target.value)))} className="nova-input w-20 tabular-nums" />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {slug === 'images-to-pdf' && (
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setPageMode('a4')} className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${pageMode === 'a4' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
              {x.a4Standard}
            </button>
            <button type="button" onClick={() => setPageMode('fit')} className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${pageMode === 'fit' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
              {x.fitImage}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              {[
                { v: 0 as const, label: f.marginNone },
                { v: 18 as const, label: f.marginSmall },
                { v: 36 as const, label: f.marginStandard },
              ].map((m) => (
                <button
                  key={m.v}
                  type="button"
                  onClick={() => setImgMargin(m.v)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    imgMargin === m.v ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {pageMode === 'a4' && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-500">{f.imgOrientLabel}:</span>
                <select value={imgOrient} onChange={(e) => setImgOrient(e.target.value as typeof imgOrient)} className="nova-input w-36">
                  <option value="auto">Auto</option>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {slug === 'pdf-to-text' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label className="block text-xs font-semibold mb-1.5">وضع الاستخراج الذكي</label>
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'smart', label: 'تلقائي ذكي (يكتشف تلف الخطوط ويُصلحها تلقائياً)' },
                { id: 'ocr', label: 'مسح بصري دقيق OCR مباشرة' },
                { id: 'reverse-fix', label: 'تصحيح عكس الأحرف' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTextExtractMode(m.id as typeof textExtractMode)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
                    textExtractMode === m.id
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-slate-700'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">لغة القراءة البصرية:</span>
            {[
              { id: 'ara+eng', label: 'العربية + English' },
              { id: 'ara', label: 'العربية فقط' },
              { id: 'eng', label: 'English' },
            ].map((lg) => (
              <button
                key={lg.id}
                type="button"
                onClick={() => setOcrLang(lg.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  ocrLang === lg.id
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {lg.label}
              </button>
            ))}
          </div>

          {pdfTotalPages > 1 && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setRangeMode('all')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  rangeMode === 'all' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.pageRangeAll} ({pdfTotalPages})
              </button>
              <button
                type="button"
                onClick={() => setRangeMode('custom')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  rangeMode === 'custom' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.pageRangeCustom}
              </button>
              {rangeMode === 'custom' && (
                <div className="flex items-center gap-2">
                  <input type="number" min={1} max={pdfTotalPages} value={fromPage} onChange={(e) => setFromPage(Math.max(1, Number(e.target.value)))} className="nova-input w-20 tabular-nums" />
                  <span className="text-xs text-slate-500">→</span>
                  <input type="number" min={1} max={pdfTotalPages} value={toPage} onChange={(e) => setToPage(Math.max(1, Number(e.target.value)))} className="nova-input w-20 tabular-nums" />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer">
              <input type="checkbox" checked={includePageHeaders} onChange={(e) => setIncludePageHeaders(e.target.checked)} className="accent-[#0f766e]" />
              <span>{f.includePageHeaders}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer">
              <input type="checkbox" checked={textAutoFormat} onChange={(e) => setTextAutoFormat(e.target.checked)} className="accent-[#0f766e]" />
              <span>تنظيف المسافات والترقيم والنقاط (•)</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer">
              <input type="checkbox" checked={textMergeParagraphs} onChange={(e) => setTextMergeParagraphs(e.target.checked)} className="accent-[#0f766e]" />
              <span>دمج الأسطر المقطوعة في فقرات مرتبة</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer">
              <input type="checkbox" checked={textRemoveTashkeel} onChange={(e) => setTextRemoveTashkeel(e.target.checked)} className="accent-[#0f766e]" />
              <span>إزالة التشكيل والحركات</span>
            </label>
          </div>
        </div>
      )}

      {slug === 'pdf-to-word' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label className="block text-xs font-semibold mb-1.5">وضع استخراج النص لملف Word</label>
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'smart', label: 'تلقائي ذكي (يكتشف تلف الخطوط ويُصلحها تلقائياً)' },
                { id: 'ocr', label: 'مسح بصري دقيق OCR مباشرة' },
                { id: 'reverse-fix', label: 'تصحيح عكس الأحرف' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTextExtractMode(m.id as typeof textExtractMode)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
                    textExtractMode === m.id
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-slate-700'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">لغة القراءة البصرية:</span>
            {[
              { id: 'ara+eng', label: 'العربية + English' },
              { id: 'ara', label: 'العربية فقط' },
              { id: 'eng', label: 'English' },
            ].map((lg) => (
              <button
                key={lg.id}
                type="button"
                onClick={() => setOcrLang(lg.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  ocrLang === lg.id
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {lg.label}
              </button>
            ))}
          </div>

          {pdfTotalPages > 1 && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setRangeMode('all')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  rangeMode === 'all' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.pageRangeAll} ({pdfTotalPages})
              </button>
              <button
                type="button"
                onClick={() => setRangeMode('custom')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  rangeMode === 'custom' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.pageRangeCustom}
              </button>
              {rangeMode === 'custom' && (
                <div className="flex items-center gap-2">
                  <input type="number" min={1} max={pdfTotalPages} value={fromPage} onChange={(e) => setFromPage(Math.max(1, Number(e.target.value)))} className="nova-input w-20 tabular-nums" />
                  <span className="text-xs text-slate-500">→</span>
                  <input type="number" min={1} max={pdfTotalPages} value={toPage} onChange={(e) => setToPage(Math.max(1, Number(e.target.value)))} className="nova-input w-20 tabular-nums" />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input type="checkbox" checked={rtlDoc} onChange={(e) => setRtlDoc(e.target.checked)} className="accent-[#0f766e]" />
              <span>{x.rtlDocOption}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input type="checkbox" checked={wordPageBreak} onChange={(e) => setWordPageBreak(e.target.checked)} className="accent-[#0f766e]" />
              <span>{f.wordPageBreak}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input type="checkbox" checked={textMergeParagraphs} onChange={(e) => setTextMergeParagraphs(e.target.checked)} className="accent-[#0f766e]" />
              <span>دمج الأسطر في فقرات مرتبة</span>
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{f.wordFontSizeLabel}:</span>
              <select value={wordFontSize} onChange={(e) => setWordFontSize(Number(e.target.value) as 20 | 24 | 28 | 32)} className="nova-input w-28 tabular-nums">
                <option value={20}>10 pt</option>
                <option value={24}>12 pt</option>
                <option value={28}>14 pt</option>
                <option value={32}>16 pt</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">خط Word:</span>
              <select value={wordFontFamily} onChange={(e) => setWordFontFamily(e.target.value)} className="nova-input w-40">
                <option value="Cairo">Cairo (عصري)</option>
                <option value="Amiri">Amiri (نسخ)</option>
                <option value="Traditional Arabic">Traditional Arabic</option>
                <option value="Tajawal">Tajawal (مرتب)</option>
                <option value="Arial">Arial</option>
              </select>
            </div>
          </div>

          {garbledNotice && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
                <AlertTriangle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{garbledNotice}</span>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => runPdfToWord('ocr')}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#0f766e] hover:bg-[#0d655e] text-white text-xs font-bold shrink-0 cursor-pointer whitespace-nowrap"
              >
                إعادة القراءة عبر OCR
              </button>
            </div>
          )}
        </div>
      )}

      {slug === 'pdf-to-excel' && (
        <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input type="checkbox" checked={excelSplitSheets} onChange={(e) => setExcelSplitSheets(e.target.checked)} className="accent-[#0f766e]" />
          <span>{f.excelSplitSheets}</span>
        </label>
      )}

      {slug === 'pdf-to-html' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setHtmlMode('text')} className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${htmlMode === 'text' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
            {x.htmlTextMode}
          </button>
          <button type="button" onClick={() => setHtmlMode('images')} className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${htmlMode === 'images' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
            {x.htmlImagesMode}
          </button>
        </div>
      )}

      {slug === 'ocr' && (
        <div className="space-y-3">
          <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
            {x.ocrLanguageLabel}
          </label>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'ara+eng', label: 'العربية + English' },
              { id: 'ara', label: 'العربية (ara)' },
              { id: 'eng', label: 'English (eng)' },
              { id: 'chi_sim', label: '中文简体 (chi_sim)' },
              { id: 'hin', label: 'हिन्दी (hin)' },
              { id: 'spa', label: 'Español (spa)' },
              { id: 'fra', label: 'Français (fra)' },
              { id: 'ben', label: 'বাংলা (ben)' },
              { id: 'por', label: 'Português (por)' },
              { id: 'rus', label: 'Русский (rus)' },
              { id: 'urd', label: 'اردو (urd)' },
            ].map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setOcrLang(l.id)}
                className={`min-h-[38px] px-3 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${ocrLang === l.id ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'}`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <div className="space-y-2 pt-1">
            <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
              {f.ocrOutputModeLabel}
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setOcrOutputMode('searchable-pdf')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
                  ocrOutputMode === 'searchable-pdf'
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.ocrModeSearchablePdf}
              </button>
              <button
                type="button"
                onClick={() => setOcrOutputMode('txt')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
                  ocrOutputMode === 'txt'
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.ocrModeTxt}
              </button>
            </div>
          </div>

          {pdfTotalPages > 1 && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setRangeMode('all')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  rangeMode === 'all' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.pageRangeAll} ({Math.min(pdfTotalPages, 15)} max)
              </button>
              <button
                type="button"
                onClick={() => setRangeMode('custom')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  rangeMode === 'custom' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.pageRangeCustom}
              </button>
              {rangeMode === 'custom' && (
                <div className="flex items-center gap-2">
                  <input type="number" min={1} max={pdfTotalPages} value={fromPage} onChange={(e) => setFromPage(Math.max(1, Number(e.target.value)))} className="nova-input w-20 tabular-nums" />
                  <span className="text-xs text-slate-500">→</span>
                  <input type="number" min={1} max={pdfTotalPages} value={toPage} onChange={(e) => setToPage(Math.max(1, Number(e.target.value)))} className="nova-input w-20 tabular-nums" />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {loading && <ProgressBar value={progress} label={progressLabel} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0}
        onClick={() => {
          if (slug === 'pdf-to-images') return runPdfToImages();
          if (slug === 'images-to-pdf') return runImagesToPdf();
          if (slug === 'pdf-to-text') return runPdfToText();
          if (slug === 'pdf-to-word') return runPdfToWord();
          if (slug === 'pdf-to-excel') return runPdfToExcel();
          if (slug === 'pdf-to-html') return runPdfToHtml();
          if (slug === 'ocr') return runOcr();
        }}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        <span>{x.startPreview}</span>
      </button>

      {renderedImages.length > 0 && (
        <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={downloadImagesZip} className="nova-btn-primary">
            <Download className="w-4 h-4" />
            <span>{x.downloadAllZip}</span>
          </button>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {renderedImages.map((im) => (
              <div key={im.name} className="rounded-xl border border-slate-200 dark:border-slate-800 p-2 space-y-2 bg-white dark:bg-slate-900">
                <img src={im.url} alt={im.name} loading="lazy" decoding="async" className="w-full aspect-[3/4] object-contain rounded-lg bg-slate-50" />
                <button type="button" onClick={() => downloadBlob(im.blob, im.name)} className="w-full text-xs font-semibold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer truncate">
                  {im.name}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {extractedText && slug === 'ocr' && (
        <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => copyOut(extractedText)} className="nova-btn-secondary">
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? x.linkCopied : x.copyText}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setExtractedText((t) =>
                  fixArabicText(t, { fixSpaces: true, fixPunctuation: true, removeTatweel: true })
                )
              }
              className="nova-btn-secondary"
            >
              <Sparkles className="w-4 h-4" />
              <span>{f.autoFixArabicBtn}</span>
            </button>
            <button type="button" onClick={() => downloadText(extractedText, `${files[0] ? baseName(files[0].name) : 'nova'}-text.txt`)} className="nova-btn-primary">
              <Download className="w-4 h-4" />
              <span>{x.downloadTxt}</span>
            </button>
          </div>
          <p className="text-xs text-slate-500">{x.editTextHint}</p>
          <textarea
            rows={10}
            dir="auto"
            value={extractedText}
            onChange={(e) => setExtractedText(e.target.value)}
            className="nova-input resize-y leading-relaxed"
          />
        </div>
      )}

      {extractedText && slug === 'pdf-to-text' && (
        <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          {/* Garbled font CMap notice */}
          {garbledNotice && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
                <AlertTriangle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <span>{garbledNotice}</span>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => runPdfToText('ocr')}
                className="min-h-[38px] px-4 rounded-xl bg-[#0f766e] hover:bg-[#0d655e] text-white text-xs sm:text-sm font-bold shrink-0 cursor-pointer"
              >
                إعادة المسح البصري (OCR)
              </button>
            </div>
          )}

          {/* Live document stats */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              { label: 'الصفحات', val: textStats.pages },
              { label: 'الكلمات', val: textStats.words.toLocaleString('ar-EG') },
              { label: 'الأحرف', val: textStats.chars.toLocaleString('ar-EG') },
              { label: 'الفقرات', val: textStats.paragraphs },
              { label: 'وقت القراءة', val: `${textStats.readMin} د` },
            ].map((st) => (
              <div
                key={st.label}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-center"
              >
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{st.label}</p>
                <p className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">{st.val}</p>
              </div>
            ))}
          </div>

          {/* Primary Top Download & Export Bar (immediately visible on mobile & desktop) */}
          <div className="rounded-2xl border border-[#0f766e]/30 bg-[#f2fbf9] dark:bg-[#112224] p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <Download className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold text-[#0f1f24] dark:text-white">
                  تحميل وحفظ النص المستخرج
                </span>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto sm:min-w-[240px]">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                  اسم الملف:
                </label>
                <input
                  type="text"
                  value={textExportName}
                  onChange={(e) => setTextExportName(e.target.value)}
                  placeholder="nova-text"
                  className="nova-input py-1.5 min-h-[34px] text-xs flex-1"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={exportExtractedTextAsTxt}
                className="nova-btn-primary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>{x.downloadTxt}</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={exportExtractedTextAsWord}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                <span>تحميل Word (.docx)</span>
              </button>

              <button
                type="button"
                onClick={() => copyOut(extractedText)}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? x.linkCopied : x.copyText}</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={exportFormattedTextAsPdf}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4" />
                <span>تصدير PDF مرتب</span>
              </button>

              <button
                type="button"
                onClick={exportFormattedHtml}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تصدير HTML</span>
              </button>

              <button
                type="button"
                onClick={exportExtractedTextAsMd}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تحميل Markdown</span>
              </button>
            </div>
          </div>

          {/* Font, Size, Spacing, Alignment & View Mode Bar */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">
                  <Type className="w-3.5 h-3.5 text-[#0f766e]" />
                  <span>اختر الخط المفضل للعرض والتصدير</span>
                </label>
                <select
                  value={textFont}
                  onChange={(e) => setTextFont(e.target.value)}
                  className="nova-input"
                  style={{ fontFamily: activeTextFont.css }}
                >
                  {TEXT_FONT_OPTIONS.map((ft) => (
                    <option key={ft.id} value={ft.id} style={{ fontFamily: ft.css }}>
                      {ft.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1 tabular-nums text-slate-700 dark:text-slate-200">
                  حجم الخط: {textFontSize}px
                </label>
                <input
                  type="range"
                  min={13}
                  max={26}
                  value={textFontSize}
                  onChange={(e) => setTextFontSize(Number(e.target.value))}
                  className="w-full accent-[#0f766e] mt-2"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-800">
                  {[
                    { id: 'formatted', label: 'عرض منظّم' },
                    { id: 'editor', label: 'محرر حر' },
                  ].map((vm) => (
                    <button
                      key={vm.id}
                      type="button"
                      onClick={() => setTextViewMode(vm.id as typeof textViewMode)}
                      className={`px-3 py-1.5 text-xs font-bold cursor-pointer ${
                        textViewMode === vm.id
                          ? 'bg-[#0f766e] text-white'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {vm.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setTextDir('rtl')}
                    aria-label="اتجاه عربي RTL"
                    className={`p-2 cursor-pointer ${textDir === 'rtl' ? 'bg-[#0f766e] text-white' : 'text-slate-600 dark:text-slate-300'}`}
                  >
                    <AlignRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTextDir('ltr')}
                    aria-label="اتجاه LTR"
                    className={`p-2 cursor-pointer ${textDir === 'ltr' ? 'bg-[#0f766e] text-white' : 'text-slate-600 dark:text-slate-300'}`}
                  >
                    <AlignLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Line spacing & quick fix toolbar */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="inline-flex items-center gap-1 ml-2">
                <span className="text-[11px] font-semibold text-slate-500">التباعد:</span>
                {[
                  { v: 1.5, label: 'مضغوط' },
                  { v: 1.9, label: 'مريح' },
                  { v: 2.3, label: 'واسع' },
                ].map((lh) => (
                  <button
                    key={lh.v}
                    type="button"
                    onClick={() => setTextLineHeight(lh.v)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      textLineHeight === lh.v
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {lh.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  applyTextTransform((t) =>
                    fixArabicText(t, {
                      fixSpaces: true,
                      fixPunctuation: true,
                      removeTatweel: true,
                      prettifyBullets: true,
                    })
                  )
                }
                className="nova-btn-secondary text-xs py-1.5 min-h-[34px]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>إصلاح العربية والتنسيق</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  applyTextTransform((t) =>
                    applyLineSafeTransform(t, (ln) => Array.from(ln).reverse().join(''))
                  )
                }
                className="nova-btn-secondary text-xs py-1.5 min-h-[34px]"
              >
                <span>عكس الأحرف</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  applyTextTransform((t) =>
                    applyLineSafeTransform(t, (ln) => ln.split(/\s+/).reverse().join(' '))
                  )
                }
                className="nova-btn-secondary text-xs py-1.5 min-h-[34px]"
              >
                <span>عكس الكلمات</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  applyTextTransform((t) =>
                    fixArabicText(t, { mergeLines: true, fixSpaces: true, prettifyBullets: true })
                  )
                }
                className="nova-btn-secondary text-xs py-1.5 min-h-[34px]"
              >
                <span>تنظيم الفقرات</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  applyTextTransform((t) => fixArabicText(t, { removeDiacritics: true }))
                }
                className="nova-btn-secondary text-xs py-1.5 min-h-[34px]"
              >
                <span>إزالة التشكيل</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFindReplace((v) => !v)}
                className="nova-btn-secondary text-xs py-1.5 min-h-[34px]"
              >
                <Search className="w-3.5 h-3.5" />
                <span>بحث واستبدال</span>
              </button>

              {textUndoVal !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setExtractedText(textUndoVal);
                    setTextUndoVal(null);
                  }}
                  className="nova-btn-secondary text-xs py-1.5 min-h-[34px] text-amber-700 dark:text-amber-300"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>تراجع</span>
                </button>
              )}
            </div>

            {/* Find & Replace Drawer */}
            {showFindReplace && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <input
                  value={textFind}
                  onChange={(e) => setTextFind(e.target.value)}
                  placeholder="ابحث عن كلمة أو عبارة..."
                  className="nova-input text-xs"
                />
                <input
                  value={textReplace}
                  onChange={(e) => setTextReplace(e.target.value)}
                  placeholder="استبدلها بـ..."
                  className="nova-input text-xs"
                />
                <button
                  type="button"
                  disabled={!textFind}
                  onClick={() =>
                    applyTextTransform((t) => t.split(textFind).join(textReplace))
                  }
                  className="nova-btn-primary text-xs min-h-[38px]"
                >
                  <span>استبدال الكل</span>
                </button>
              </div>
            )}
          </div>

          {/* Display Area: Organized Card Reader OR Live Editor */}
          {textViewMode === 'formatted' ? (
            <div
              dir={textDir}
              className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 sm:p-6 shadow-xs max-h-[540px] overflow-y-auto"
              style={{
                fontFamily: activeTextFont.css,
                fontSize: `${textFontSize}px`,
                lineHeight: textLineHeight,
              }}
            >
              {parsedFormattedSections.map((sec, sIdx) => (
                <div
                  key={sIdx}
                  className="rounded-xl border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2"
                >
                  {sec.title && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 mb-2">
                      <span className="inline-flex items-center gap-1.5 text-[#0f766e] dark:text-[#2dd4bf] text-xs font-extrabold">
                        <FileText className="w-3.5 h-3.5" />
                        {sec.title}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(sec.items.join('\n').trim());
                            setCopiedPageIdx(sIdx);
                            setTimeout(() => setCopiedPageIdx(null), 1600);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer whitespace-nowrap"
                        >
                          {copiedPageIdx === sIdx ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedPageIdx === sIdx ? 'تم النسخ' : 'نسخ'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const pageContent = sec.items.join('\n').trim();
                            downloadText(
                              pageContent,
                              `${getExportBaseName()}-${sec.title.replace(/\s+/g, '-')}.txt`
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] text-[11px] font-semibold text-[#0f766e] dark:text-[#2dd4bf] hover:border-[#0f766e] cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          <span>تحميل الصفحة .txt</span>
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="space-y-1.5 text-slate-800 dark:text-slate-100">
                    {sec.items.map((ln, lIdx) => {
                      const trimmed = ln.trim();
                      if (!trimmed) return <div key={lIdx} className="h-2" />;
                      const isBullet = /^(?:•|\*|-)\s+/.test(trimmed);
                      return (
                        <p
                          key={lIdx}
                          className={
                            isBullet
                              ? 'ps-3 border-s-2 border-[#0f766e]/40 font-medium'
                              : ''
                          }
                        >
                          {trimmed}
                        </p>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div>
              <p className="text-xs text-slate-500 mb-1.5">{x.editTextHint}</p>
              <textarea
                rows={12}
                dir={textDir}
                value={extractedText}
                onChange={(e) => setExtractedText(e.target.value)}
                className="nova-input resize-y"
                style={{
                  fontFamily: activeTextFont.css,
                  fontSize: `${textFontSize}px`,
                  lineHeight: textLineHeight,
                }}
              />
            </div>
          )}

          {/* Bottom Quick Export Bar */}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={exportExtractedTextAsTxt}
              className="nova-btn-primary whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>{x.downloadTxt}</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={exportExtractedTextAsWord}
              className="nova-btn-secondary whitespace-nowrap shrink-0"
            >
              <FileText className="w-4 h-4" />
              <span>تحميل Word (.docx)</span>
            </button>
            <button
              type="button"
              onClick={() => copyOut(extractedText)}
              className="nova-btn-secondary whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? x.linkCopied : x.copyText}</span>
            </button>
            <button
              type="button"
              onClick={exportFormattedHtml}
              className="nova-btn-secondary whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>تصدير صفحة منظمة HTML</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={exportFormattedTextAsPdf}
              className="nova-btn-secondary whitespace-nowrap shrink-0"
            >
              <FileText className="w-4 h-4" />
              <span>تصدير PDF مرتب بالخط المختار</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذرت قراءة الصورة.'));
    img.src = url;
  });
}

import { useEffect, useState } from 'react';
import { PDFDocument, rgb } from 'pdf-lib';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { computeFittedSliceRect, computeSmartCanvasSlices } from '@/src/lib/smartPdfPagination';
import {
  BarChart3,
  Contrast,
  Crop,
  Download,
  FilePlus2,
  LayoutGrid,
  Loader2,
  Maximize2,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { GrayscalePdfPanel } from '@/src/components/tools/GrayscalePdfPanel';
import { ResizePdfPanel } from '@/src/components/tools/ResizePdfPanel';
import { FourUpPdfPanel } from '@/src/components/tools/FourUpPdfPanel';
import { TextToPdfPanel } from '@/src/components/tools/TextToPdfPanel';
import { PdfStatsPanel } from '@/src/components/tools/PdfStatsPanel';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { GROWTH_STRINGS } from '@/src/i18n/growthStrings';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import {
  baseName,
  canvasToBytes,
  downloadText,
  ensureArabicFontLoaded,
  formatBytes,
  localSummarizeText,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  extractPdfPagesText,
  getPdfPageCount,
  loadPdfJsDocument,
  renderPageGrayscaleToCanvas,
} from '@/src/lib/pdfWorker';
import { escapeCsvCell, escapeHtml } from '@/src/lib/sanitizeHtml';

const PAPER_SIZES: Record<string, { label: string; w: number; h: number }> = {
  A4: { label: 'A4 (210 × 297 mm)', w: 595.28, h: 841.89 },
  A3: { label: 'A3 (297 × 420 mm)', w: 841.89, h: 1190.55 },
  A5: { label: 'A5 (148 × 210 mm)', w: 419.53, h: 595.28 },
  Letter: { label: 'Letter (8.5 × 11 in)', w: 612, h: 792 },
  Legal: { label: 'Legal (8.5 × 14 in)', w: 612, h: 1008 },
};

function renderInlineBold(escaped: string): string {
  return escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function markdownToSafeHtml(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    if (trimmed.startsWith('### ')) {
      closeList();
      out.push(
        `<h3 style="font-size:15px;font-weight:700;color:#0f766e;margin:14px 0 6px;">${renderInlineBold(escapeHtml(trimmed.slice(4)))}</h3>`
      );
    } else if (trimmed.startsWith('## ')) {
      closeList();
      out.push(
        `<h2 style="font-size:18px;font-weight:800;color:#0f292e;margin:18px 0 8px;border-bottom:1px solid #d6e4e1;padding-bottom:4px;">${renderInlineBold(escapeHtml(trimmed.slice(3)))}</h2>`
      );
    } else if (trimmed.startsWith('# ')) {
      closeList();
      out.push(
        `<h1 style="font-size:24px;font-weight:900;color:#0f1f24;margin:0 0 12px;">${renderInlineBold(escapeHtml(trimmed.slice(2)))}</h1>`
      );
    } else if (trimmed.startsWith('> ')) {
      closeList();
      out.push(
        `<blockquote style="margin:10px 0;padding:8px 14px;border-inline-start:3px solid #0f766e;background:#f2f8f7;color:#334e54;font-size:13.5px;border-radius:4px;">${renderInlineBold(escapeHtml(trimmed.slice(2)))}</blockquote>`
      );
    } else if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) {
        out.push('<ul style="margin:8px 0;padding-inline-start:22px;list-style-type:disc;">');
        inList = true;
      }
      out.push(
        `<li style="font-size:13.5px;line-height:1.8;color:#1e293b;margin:2px 0;">${renderInlineBold(escapeHtml(trimmed.replace(/^[-*•]\s+/, '')))}</li>`
      );
    } else {
      closeList();
      out.push(
        `<p style="font-size:13.5px;line-height:1.85;color:#1e293b;margin:0 0 10px;">${renderInlineBold(escapeHtml(trimmed))}</p>`
      );
    }
  }
  closeList();
  return out.join('');
}

interface PdfStatsResult {
  fileName: string;
  fileSize: number;
  pages: number;
  words: number;
  chars: number;
  readMinutes: number;
  firstWidthMm: number;
  firstHeightMm: number;
  metaTitle: string;
  metaAuthor: string;
  metaSubject: string;
  metaKeywords: string;
  topKeywords: string[];
  topPages: { page: number; words: number }[];
}

export function GrowthTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  if (slug === 'grayscale-pdf') {
    return <GrayscalePdfPanel onPreview={onPreview} />;
  }
  if (slug === 'resize-pdf') {
    return <ResizePdfPanel onPreview={onPreview} />;
  }
  if (slug === 'four-up') {
    return <FourUpPdfPanel onPreview={onPreview} />;
  }
  if (slug === 'text-to-pdf') {
    return <TextToPdfPanel onPreview={onPreview} />;
  }
  if (slug === 'pdf-stats') {
    return <PdfStatsPanel onPreview={onPreview} />;
  }
  return <LegacyGrowthTools slug={slug} onPreview={onPreview} />;
}

function LegacyGrowthTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  const { lang, isRtl, x } = useLanguage();
  const g = GROWTH_STRINGS[lang];
  const f = TOOL_FEATURE_STRINGS[lang];
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFiles] = useState<File[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Grayscale options
  const [contrast, setContrast] = useState(125);
  const [dpiScale, setDpiScale] = useState(2.5);
  const [bwMode, setBwMode] = useState(false);

  // Resize options
  const [paperSize, setPaperSize] = useState('A4');
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [fitMode, setFitMode] = useState<'contain' | 'stretch'>('contain');

  // Crop options (%)
  const [cropTop, setCropTop] = useState(5);
  const [cropBottom, setCropBottom] = useState(5);
  const [cropLeft, setCropLeft] = useState(5);
  const [cropRight, setCropRight] = useState(5);
  const [cropScope, setCropScope] = useState<'all' | 'odd' | 'even'>('all');

  // 4-up options
  const [fourUpRtl, setFourUpRtl] = useState(isRtl);
  const [drawBorders, setDrawBorders] = useState(true);

  // Text / Markdown to PDF
  const [mdTitle, setMdTitle] = useState('');
  const [mdContent, setMdContent] = useState('');
  const [mdRtl, setMdRtl] = useState(isRtl);
  const [mdTheme, setMdTheme] = useState<'teal' | 'classic' | 'warm'>('teal');

  // Stats result
  const [stats, setStats] = useState<PdfStatsResult | null>(null);

  useEffect(() => {
    setFourUpRtl(isRtl);
    setMdRtl(isRtl);
  }, [isRtl]);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming && slug !== 'text-to-pdf') {
      setFiles([incoming]);
      setSuccess(`${x.receivedFile}: "${incoming.name}"`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    setError('');
    setStats(null);
    setTotalPages(0);
    if (!files[0] || slug === 'text-to-pdf') return;
    let cancelled = false;
    (async () => {
      try {
        const count = await getPdfPageCount(files[0]);
        if (!cancelled) setTotalPages(count);
      } catch {
        // handled when running tool
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [files, slug]);

  const grayscaleSingleFile = async (
    file: File,
    onStepProgress: (pct: number) => void
  ): Promise<{ filename: string; bytes: Uint8Array; pageCount: number }> => {
    let pdfDoc: Awaited<ReturnType<typeof loadPdfJsDocument>> | null = null;
    try {
      const buf = await file.arrayBuffer();
      pdfDoc = await loadPdfJsDocument(buf);
      const outDoc = await PDFDocument.create();
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const canvas = await renderPageGrayscaleToCanvas(
          pdfDoc,
          i,
          dpiScale,
          bwMode ? 220 : contrast
        );
        if (bwMode) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const d = imgData.data;
            for (let p = 0; p < d.length; p += 4) {
              const v = d[p] < 165 ? 0 : 255;
              d[p] = v;
              d[p + 1] = v;
              d[p + 2] = v;
            }
            ctx.putImageData(imgData, 0, 0);
          }
        }
        const jpgBytes = await canvasToBytes(canvas, 'image/jpeg', 0.96);
        releaseCanvas(canvas);
        const embedded = await outDoc.embedJpg(jpgBytes);
        const srcPage = await pdfDoc.getPage(i);
        const vp = srcPage.getViewport({ scale: 1 });
        const page = outDoc.addPage([vp.width, vp.height]);
        page.drawImage(embedded, { x: 0, y: 0, width: vp.width, height: vp.height });
        onStepProgress(Math.round((i / pdfDoc.numPages) * 95));
        await yieldToMain();
      }
      const bytes = await outDoc.save({ useObjectStreams: true });
      return {
        filename: `${baseName(file.name)}-grayscale.pdf`,
        bytes,
        pageCount: outDoc.getPageCount(),
      };
    } finally {
      await destroyPdfJsDocument(pdfDoc);
    }
  };

  const handleGrayscale = async () => {
    if (!files[0]) {
      setError(g.gtNeedFile);
      return;
    }
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(5);
    setProgressLabel('');
    try {
      if (files.length === 1) {
        const res = await grayscaleSingleFile(files[0], (p) => setProgress(p));
        setProgress(100);
        setSuccess(g.gtDoneSuccess);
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

      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        totalOrigSize += file.size;
        setProgressLabel(
          lang === 'ar'
            ? `تحويل ملف ${idx + 1} من ${files.length}: ${file.name}`
            : `Converting ${idx + 1} of ${files.length}: ${file.name}`
        );
        const res = await grayscaleSingleFile(file, (subPct) => {
          setProgress(Math.round(((idx + subPct / 100) / files.length) * 95));
        });
        zip.file(res.filename, res.bytes);
        entries.push({ name: res.filename, bytes: res.bytes, mime: 'application/pdf' });
        await yieldToMain();
      }

      const zipBytes = await zip.generateAsync({ type: 'uint8array' });
      setProgress(100);
      setSuccess(
        lang === 'ar'
          ? `تم تحويل ${files.length} ملفات إلى أبيض وأسود دفعة واحدة في أرشيف ZIP.`
          : `Converted ${files.length} PDFs to grayscale in batch ZIP.`
      );
      onPreview({
        kind: 'zip',
        bytes: zipBytes,
        filename: `nova-grayscale-${files.length}-files.zip`,
        mime: 'application/zip',
        originalSize: totalOrigSize,
        summaryNote:
          lang === 'ar'
            ? `أبيض وأسود لـ ${files.length} ملفات`
            : `Batch grayscale (${files.length} PDFs)`,
        zipEntries: entries,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const resizeSingleFile = async (
    file: File,
    onStepProgress: (pct: number) => void
  ): Promise<{ filename: string; bytes: Uint8Array; pageCount: number }> => {
    const buf = await file.arrayBuffer();
    const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
    const outDoc = await PDFDocument.create();
    const target = PAPER_SIZES[paperSize] || PAPER_SIZES.A4;
    const srcPages = srcDoc.getPages();

    for (let i = 0; i < srcPages.length; i++) {
      const sp = srcPages[i];
      const { width: sw, height: sh } = sp.getSize();
      const isSrcLandscape = sw > sh;
      let tw = target.w;
      let th = target.h;
      if (orientation === 'landscape' || (orientation === 'auto' && isSrcLandscape)) {
        tw = Math.max(target.w, target.h);
        th = Math.min(target.w, target.h);
      } else {
        tw = Math.min(target.w, target.h);
        th = Math.max(target.w, target.h);
      }

      const embedded = await outDoc.embedPage(sp);
      const page = outDoc.addPage([tw, th]);

      if (fitMode === 'stretch') {
        page.drawPage(embedded, { x: 0, y: 0, width: tw, height: th });
      } else {
        const scale = Math.min(tw / sw, th / sh);
        const dw = sw * scale;
        const dh = sh * scale;
        page.drawPage(embedded, {
          x: (tw - dw) / 2,
          y: (th - dh) / 2,
          width: dw,
          height: dh,
        });
      }
      if (i % 10 === 0 || i === srcPages.length - 1) {
        onStepProgress(Math.round(((i + 1) / srcPages.length) * 95));
        await yieldToMain();
      }
    }

    const bytes = await outDoc.save({ useObjectStreams: true });
    return {
      filename: `${baseName(file.name)}-${paperSize}.pdf`,
      bytes,
      pageCount: srcPages.length,
    };
  };

  const handleResize = async () => {
    if (!files[0]) {
      setError(g.gtNeedFile);
      return;
    }
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    setProgressLabel('');
    try {
      if (files.length === 1) {
        const res = await resizeSingleFile(files[0], (p) => setProgress(p));
        setProgress(100);
        setSuccess(g.gtDoneSuccess);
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

      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        totalOrigSize += file.size;
        setProgressLabel(
          lang === 'ar'
            ? `تغيير مقاس ملف ${idx + 1} من ${files.length}: ${file.name}`
            : `Resizing ${idx + 1} of ${files.length}: ${file.name}`
        );
        const res = await resizeSingleFile(file, (subPct) => {
          setProgress(Math.round(((idx + subPct / 100) / files.length) * 95));
        });
        zip.file(res.filename, res.bytes);
        entries.push({ name: res.filename, bytes: res.bytes, mime: 'application/pdf' });
        await yieldToMain();
      }

      const zipBytes = await zip.generateAsync({ type: 'uint8array' });
      setProgress(100);
      setSuccess(
        lang === 'ar'
          ? `تم تغيير مقاس ${files.length} ملفات إلى ${paperSize} في حزمة ZIP.`
          : `Resized ${files.length} PDFs to ${paperSize} in batch ZIP.`
      );
      onPreview({
        kind: 'zip',
        bytes: zipBytes,
        filename: `nova-${paperSize}-${files.length}-files.zip`,
        mime: 'application/zip',
        originalSize: totalOrigSize,
        summaryNote:
          lang === 'ar'
            ? `توحيد مقاس ${files.length} ملفات (${paperSize})`
            : `Batch resize ${files.length} PDFs (${paperSize})`,
        zipEntries: entries,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const handleCrop = async () => {
    if (!files[0]) {
      setError(g.gtNeedFile);
      return;
    }
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(20);
    const originalSize = files[0].size;
    try {
      const buf = await files[0].arrayBuffer();
      const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
      const pages = doc.getPages();
      const topPct = Math.max(0, Math.min(40, cropTop)) / 100;
      const bottomPct = Math.max(0, Math.min(40, cropBottom)) / 100;
      const leftPct = Math.max(0, Math.min(40, cropLeft)) / 100;
      const rightPct = Math.max(0, Math.min(40, cropRight)) / 100;

      for (let i = 0; i < pages.length; i++) {
        const pageNum = i + 1;
        if (cropScope === 'odd' && pageNum % 2 === 0) continue;
        if (cropScope === 'even' && pageNum % 2 !== 0) continue;
        const page = pages[i];
        const box = page.getMediaBox();
        const x0 = box.x + box.width * leftPct;
        const y0 = box.y + box.height * bottomPct;
        const newW = Math.max(50, box.width * (1 - leftPct - rightPct));
        const newH = Math.max(50, box.height * (1 - topPct - bottomPct));
        page.setCropBox(x0, y0, newW, newH);
        page.setMediaBox(x0, y0, newW, newH);
      }

      setProgress(90);
      const bytes = await doc.save();
      setProgress(100);
      setSuccess(g.gtDoneSuccess);
      onPreview({
        kind: 'pdf',
        bytes,
        filename: `${baseName(files[0].name)}-cropped.pdf`,
        mime: 'application/pdf',
        originalSize,
        originalPages: totalPages || pages.length,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleFourUp = async () => {
    if (!files[0]) {
      setError(g.gtNeedFile);
      return;
    }
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    const originalSize = files[0].size;
    try {
      const buf = await files[0].arrayBuffer();
      const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const srcPages = srcDoc.getPages();
      const sheetW = 841.89; // A4 landscape
      const sheetH = 595.28;
      const gap = 14;
      const pad = 18;
      const cellW = (sheetW - pad * 2 - gap) / 2;
      const cellH = (sheetH - pad * 2 - gap) / 2;

      for (let i = 0; i < srcPages.length; i += 4) {
        const sheet = outDoc.addPage([sheetW, sheetH]);
        // Slot positions: top row then bottom row; RTL swaps left/right columns
        const slots = fourUpRtl
          ? [
              { x: pad + cellW + gap, y: pad + cellH + gap },
              { x: pad, y: pad + cellH + gap },
              { x: pad + cellW + gap, y: pad },
              { x: pad, y: pad },
            ]
          : [
              { x: pad, y: pad + cellH + gap },
              { x: pad + cellW + gap, y: pad + cellH + gap },
              { x: pad, y: pad },
              { x: pad + cellW + gap, y: pad },
            ];

        for (let k = 0; k < 4; k++) {
          const sp = srcPages[i + k];
          if (!sp) break;
          const embedded = await outDoc.embedPage(sp);
          const { width: sw, height: sh } = sp.getSize();
          const scale = Math.min(cellW / sw, cellH / sh);
          const dw = sw * scale;
          const dh = sh * scale;
          const slot = slots[k];
          sheet.drawPage(embedded, {
            x: slot.x + (cellW - dw) / 2,
            y: slot.y + (cellH - dh) / 2,
            width: dw,
            height: dh,
          });
          if (drawBorders) {
            sheet.drawRectangle({
              x: slot.x,
              y: slot.y,
              width: cellW,
              height: cellH,
              borderColor: rgb(0.75, 0.8, 0.82),
              borderWidth: 0.7,
            });
          }
        }
        setProgress(Math.round(((i + 4) / Math.max(4, srcPages.length)) * 95));
        await yieldToMain();
      }

      const bytes = await outDoc.save({ useObjectStreams: true });
      setProgress(100);
      setSuccess(g.gtDoneSuccess);
      onPreview({
        kind: 'pdf',
        bytes,
        filename: `${baseName(files[0].name)}-4up.pdf`,
        mime: 'application/pdf',
        originalSize,
        originalPages: totalPages || srcPages.length,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleTextToPdf = async () => {
    const content = mdContent.trim();
    if (!content) {
      setError(g.gtNeedText);
      return;
    }
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(15);
    let container: HTMLDivElement | null = null;
    try {
      await ensureArabicFontLoaded();
      container = document.createElement('div');
      container.dir = mdRtl ? 'rtl' : 'ltr';
      container.style.position = 'fixed';
      container.style.left = '-9999px';
      container.style.top = '0';
      const themePalette =
        mdTheme === 'classic'
          ? { bg: '#ffffff', text: '#111827', border: '#1e293b', title: '#111827' }
          : mdTheme === 'warm'
          ? { bg: '#fffdf7', text: '#292524', border: '#9a3412', title: '#7c2d12' }
          : { bg: '#ffffff', text: '#0f1f24', border: '#0f766e', title: '#0f292e' };

      container.style.width = '794px'; // A4 at 96 dpi
      container.style.background = themePalette.bg;
      container.style.padding = '52px 58px';
      container.style.boxSizing = 'border-box';
      container.style.fontFamily = mdRtl
        ? 'Cairo, Amiri, "Noto Sans Arabic", system-ui, sans-serif'
        : 'system-ui, -apple-system, "Segoe UI", Cairo, sans-serif';
      container.style.color = themePalette.text;
      const titleBlock = mdTitle.trim()
        ? `<div style="border-bottom:2px solid ${themePalette.border};padding-bottom:10px;margin-bottom:20px;font-size:22px;font-weight:900;color:${themePalette.title};">${escapeHtml(mdTitle.trim())}</div>`
        : '';
      container.innerHTML = `${titleBlock}${markdownToSafeHtml(content)}`;
      document.body.appendChild(container);

      setProgress(45);
      const estHeight = Math.max(1, container.scrollHeight || 1000);
      const safeScale = Math.max(1, Math.min(2, 13800 / estHeight));
      const canvas = await safeHtml2Canvas(container, {
        scale: safeScale,
        width: 794,
        windowWidth: 794,
        x: 0,
        y: 0,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: themePalette.bg,
        useCORS: true,
        logging: false,
      });

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const pxPerMm = canvas.width / pageW;
      const maxSlicePx = Math.max(160, Math.floor((pageH - 4) * pxPerMm));
      const slices = computeSmartCanvasSlices(canvas, {
        maxSlicePx,
        bgHex: themePalette.bg,
        minFillRatio: 0.35,
        fitSinglePageRatio: 1.28,
      });
      let pageCount = 0;

      for (const sl of slices) {
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = Math.max(1, sl.height);
        const pCtx = pageCanvas.getContext('2d')!;
        pCtx.fillStyle = themePalette.bg;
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
          padYMm: 2,
        });
        if (pageCount > 0) pdf.addPage();
        pdf.addImage(sliceBytes, 'JPEG', rect.x, rect.y, rect.w, rect.h, undefined, 'FAST');
        pageCount += 1;
        await yieldToMain();
      }
      releaseCanvas(canvas);

      const arrayBuf = pdf.output('arraybuffer');
      const bytes = new Uint8Array(arrayBuf);
      setProgress(100);
      setSuccess(g.gtDoneSuccess);
      onPreview({
        kind: 'pdf',
        bytes,
        filename: `${(mdTitle.trim() || g.gtMdTitleDefault).replace(/[\\/:*?"<>|]/g, '-')}.pdf`,
        mime: 'application/pdf',
        originalPages: pageCount,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (container && container.parentNode) container.parentNode.removeChild(container);
      setLoading(false);
    }
  };

  const handleAnalyze = async () => {
    if (!files[0]) {
      setError(g.gtNeedFile);
      return;
    }
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    try {
      const buf = await files[0].arrayBuffer();
      const [pagesText, pdfDoc] = await Promise.all([
        extractPdfPagesText(buf, (pct) => setProgress(Math.round(10 + pct * 0.7))),
        PDFDocument.load(buf, { ignoreEncryption: true }),
      ]);
      const fullText = pagesText.map((p) => p.text).join('\n');
      const { wordCount, keywords } = localSummarizeText(fullText, 0.2);
      const topPages = pagesText
        .map((p) => ({
          page: p.pageNumber,
          words: p.text.trim() ? p.text.trim().split(/\s+/).filter(Boolean).length : 0,
        }))
        .filter((p) => p.words > 0)
        .sort((a, b) => b.words - a.words)
        .slice(0, 5);
      const hasCjk = /[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/.test(fullText);
      const readMinutes = Math.max(1, Math.ceil(wordCount / (hasCjk ? 320 : 200)));
      const firstPage = pdfDoc.getPage(0);
      const { width, height } = firstPage.getSize();
      const ptToMm = 25.4 / 72;
      setStats({
        fileName: files[0].name,
        fileSize: files[0].size,
        pages: pdfDoc.getPageCount(),
        words: wordCount,
        chars: fullText.replace(/\s/g, '').length,
        readMinutes,
        firstWidthMm: Math.round(width * ptToMm),
        firstHeightMm: Math.round(height * ptToMm),
        metaTitle: pdfDoc.getTitle() || '',
        metaAuthor: pdfDoc.getAuthor() || '',
        metaSubject: pdfDoc.getSubject() || '',
        metaKeywords: pdfDoc.getKeywords() || '',
        topKeywords: keywords.slice(0, 12),
        topPages,
      });
      setProgress(100);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const exportStatsReport = (format: 'txt' | 'csv') => {
    if (!stats) return;
    const rows: [string, string][] = [
      [g.gtMetaTitle, stats.fileName],
      [g.gtStatSize, formatBytes(stats.fileSize)],
      [g.gtStatPages, String(stats.pages)],
      [g.gtStatWords, String(stats.words)],
      [g.gtStatChars, String(stats.chars)],
      [g.gtStatReadMin, `${stats.readMinutes} ${g.gtMinWord}`],
      [g.gtStatDims, `${stats.firstWidthMm} x ${stats.firstHeightMm} mm`],
      [g.gtMetaAuthor, stats.metaAuthor || g.gtEmptyValue],
      [g.gtMetaSubject, stats.metaSubject || g.gtEmptyValue],
      [g.gtMetaKeywords, stats.metaKeywords || g.gtEmptyValue],
      [g.gtTopKeywords, stats.topKeywords.join(', ')],
    ];
    if (format === 'csv') {
      const csv = rows
        .map(([k, v]) => `${escapeCsvCell(k)},${escapeCsvCell(v)}`)
        .join('\n');
      downloadText(csv, `${baseName(stats.fileName)}-stats.csv`, 'text/csv;charset=utf-8');
    } else {
      const txt = rows.map(([k, v]) => `${k}: ${v}`).join('\n');
      downloadText(txt, `${baseName(stats.fileName)}-stats.txt`);
    }
  };

  return (
    <div className="space-y-6">
      {slug !== 'text-to-pdf' && (
        <FileDrop
          accept="application/pdf,.pdf"
          multiple={slug === 'grayscale-pdf' || slug === 'resize-pdf'}
          files={files}
          onFilesChange={setFiles}
          label={
            slug === 'grayscale-pdf' || slug === 'resize-pdf'
              ? lang === 'ar'
                ? 'اسحب ملف PDF أو عدة ملفات للمعالجة دفعة واحدة'
                : 'Drop one or multiple PDFs for batch processing'
              : undefined
          }
        />
      )}

      {slug !== 'text-to-pdf' && totalPages > 0 && (
        <p className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">
          {files.length > 1
            ? lang === 'ar'
              ? `عدد الملفات المحددة: ${files.length}`
              : `Selected files: ${files.length}`
            : `${x.totalPages}: ${totalPages}`}
        </p>
      )}

      <StatusAlert error={error} success={success} />
      {loading && <ProgressBar value={progress} label={progressLabel || undefined} />}

      {/* 1. Grayscale / Ink-Saver PDF */}
      {slug === 'grayscale-pdf' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">{g.gtInkSaverHint}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between">
                <span>{g.gtContrastLabel}</span>
                <span className="tabular-nums">{bwMode ? 220 : contrast}%</span>
              </span>
              <input
                type="range"
                disabled={bwMode}
                min={80}
                max={200}
                step={5}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="w-full accent-[#0f766e] disabled:opacity-50"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {g.gtDpiLabel}
              </span>
              <select
                value={dpiScale}
                onChange={(e) => setDpiScale(Number(e.target.value))}
                className="nova-input"
              >
                <option value={1.4}>{x.dpiMed}</option>
                <option value={1.8}>{x.dpiHigh}</option>
                <option value={2.3}>{x.dpiUltra}</option>
              </select>
            </label>
          </div>
          <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={bwMode}
              onChange={(e) => setBwMode(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>{f.grayscaleBwMode}</span>
          </label>
          <button
            type="button"
            disabled={loading || !files[0]}
            onClick={handleGrayscale}
            className="nova-btn-primary block"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Contrast className="w-4 h-4" />}
            <span>{g.gtRunGrayscale}</span>
          </button>
        </div>
      )}

      {/* 2. Resize PDF */}
      {slug === 'resize-pdf' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {g.gtPaperSizeLabel}
              </span>
              <select
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value)}
                className="nova-input"
              >
                {Object.entries(PAPER_SIZES).map(([key, info]) => (
                  <option key={key} value={key}>
                    {info.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {g.gtOrientationLabel}
              </span>
              <select
                value={orientation}
                onChange={(e) =>
                  setOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')
                }
                className="nova-input"
              >
                <option value="auto">{g.gtOrientAuto}</option>
                <option value="portrait">{g.gtOrientPortrait}</option>
                <option value="landscape">{g.gtOrientLandscape}</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {g.gtFitModeLabel}
              </span>
              <select
                value={fitMode}
                onChange={(e) => setFitMode(e.target.value as 'contain' | 'stretch')}
                className="nova-input"
              >
                <option value="contain">{g.gtFitContain}</option>
                <option value="stretch">{g.gtFitStretch}</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            disabled={loading || !files[0]}
            onClick={handleResize}
            className="nova-btn-primary"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Maximize2 className="w-4 h-4" />}
            <span>{g.gtRunResize}</span>
          </button>
        </div>
      )}

      {/* 3. Crop PDF Margins */}
      {slug === 'crop-pdf' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">{g.gtMarginHint}</p>
          <div className="flex flex-wrap gap-2">
            {[
              { label: g.gtPresetLight, val: 5 },
              { label: g.gtPresetMedium, val: 10 },
              { label: g.gtPresetStrong, val: 15 },
              { label: g.gtResetMargins, val: 0 },
            ].map((p) => (
              <button
                key={p.val}
                type="button"
                onClick={() => {
                  setCropTop(p.val);
                  setCropBottom(p.val);
                  setCropLeft(p.val);
                  setCropRight(p.val);
                }}
                className="nova-btn-secondary text-xs min-h-[36px] px-3"
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: g.gtTop, val: cropTop, set: setCropTop },
              { label: g.gtBottom, val: cropBottom, set: setCropBottom },
              { label: g.gtLeft, val: cropLeft, set: setCropLeft },
              { label: g.gtRight, val: cropRight, set: setCropRight },
            ].map((m) => (
              <label key={m.label} className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between">
                  <span>{m.label}</span>
                  <span className="tabular-nums">{m.val}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={35}
                  value={m.val}
                  onChange={(e) => m.set(Number(e.target.value))}
                  className="w-full accent-[#0f766e]"
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{f.cropScopeLabel}:</span>
            {([
              { id: 'all', label: f.pageFilterAll },
              { id: 'odd', label: f.pageFilterOdd },
              { id: 'even', label: f.pageFilterEven },
            ] as const).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setCropScope(sc.id)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  cropScope === sc.id ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={loading || !files[0]}
            onClick={handleCrop}
            className="nova-btn-primary"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crop className="w-4 h-4" />}
            <span>{g.gtRunCrop}</span>
          </button>
        </div>
      )}

      {/* 4. 4 Pages per Sheet */}
      {slug === 'four-up' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {g.gtFourUpOrder}
              </span>
              <select
                value={fourUpRtl ? 'rtl' : 'ltr'}
                onChange={(e) => setFourUpRtl(e.target.value === 'rtl')}
                className="nova-input"
              >
                <option value="rtl">{g.gtOrderRtl}</option>
                <option value="ltr">{g.gtOrderLtr}</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-2.5 min-h-[44px] text-sm font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={drawBorders}
                onChange={(e) => setDrawBorders(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>{g.gtDrawBorders}</span>
            </label>
          </div>
          <button
            type="button"
            disabled={loading || !files[0]}
            onClick={handleFourUp}
            className="nova-btn-primary"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LayoutGrid className="w-4 h-4" />}
            <span>{g.gtRunFourUp}</span>
          </button>
        </div>
      )}

      {/* 5. Text / Markdown to PDF */}
      {slug === 'text-to-pdf' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {g.gtMdTitleLabel}
              </span>
              <input
                type="text"
                dir="auto"
                value={mdTitle}
                onChange={(e) => setMdTitle(e.target.value)}
                placeholder={g.gtMdTitleDefault}
                className="nova-input"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {g.gtMdDirLabel}
              </span>
              <select
                value={mdRtl ? 'rtl' : 'ltr'}
                onChange={(e) => setMdRtl(e.target.value === 'rtl')}
                className="nova-input"
              >
                <option value="rtl">{g.gtMdRtl}</option>
                <option value="ltr">{g.gtMdLtr}</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{f.mdThemeLabel}:</span>
              {(['teal', 'classic', 'warm'] as const).map((th) => (
                <button
                  key={th}
                  type="button"
                  onClick={() => setMdTheme(th)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                    mdTheme === th ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {th}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                if (mdRtl) {
                  setMdTitle('ملخص خطة المشروع');
                  setMdContent(
                    `# أهداف المرحلة الأولى\n\nهذا نموذج **جاهز للتعديل** يدعم اللغة العربية بشكل كامل.\n\n## المهام الرئيسية\n- توحيد المستندات بصيغة PDF\n- مراجعة الجودة والخطوط\n\n> ملاحظة: يمكنك تصدير المستند مباشرة عبر زر الإنشاء بالأسفل.`
                  );
                } else {
                  setMdTitle('Project Summary Brief');
                  setMdContent(
                    `# Phase 1 Goals\n\nThis **ready-to-edit** Markdown sample renders crisp vector-styled PDF pages.\n\n## Action Items\n- Standardize all team documents\n- Verify layout and print margins\n\n> Note: Customize the theme above before exporting.`
                  );
                }
              }}
              className="nova-btn-secondary text-xs min-h-[34px] px-3"
            >
              {f.mdSampleBtn}
            </button>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {g.gtMdInputLabel}
            </span>
            <textarea
              dir={mdRtl ? 'rtl' : 'ltr'}
              rows={10}
              value={mdContent}
              onChange={(e) => setMdContent(e.target.value)}
              placeholder={g.gtMdPlaceholder}
              className="nova-input min-h-[220px] font-sans leading-relaxed"
            />
          </label>
          <button
            type="button"
            disabled={loading || !mdContent.trim()}
            onClick={handleTextToPdf}
            className="nova-btn-primary"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FilePlus2 className="w-4 h-4" />}
            <span>{g.gtRunTextToPdf}</span>
          </button>
        </div>
      )}

      {/* 6. PDF Stats & Analyzer */}
      {slug === 'pdf-stats' && (
        <div className="space-y-5">
          <button
            type="button"
            disabled={loading || !files[0]}
            onClick={handleAnalyze}
            className="nova-btn-primary"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BarChart3 className="w-4 h-4" />}
            <span>{g.gtAnalyzeBtn}</span>
          </button>

          {stats && (
            <div className="space-y-5 pt-2">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { label: g.gtStatPages, val: stats.pages.toLocaleString() },
                  { label: g.gtStatWords, val: stats.words.toLocaleString() },
                  { label: g.gtStatChars, val: stats.chars.toLocaleString() },
                  { label: g.gtStatReadMin, val: `${stats.readMinutes} ${g.gtMinWord}` },
                  { label: g.gtStatSize, val: formatBytes(stats.fileSize) },
                  { label: g.gtStatDims, val: `${stats.firstWidthMm}×${stats.firstHeightMm} mm` },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619] p-4"
                  >
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      {item.label}
                    </p>
                    <p className="mt-1 text-xl font-black text-[#0f1f24] dark:text-white tabular-nums">
                      {item.val}
                    </p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-2">
                <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white">
                  {g.gtMetaSection}
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400 inline">{g.gtMetaTitle}: </dt>
                    <dd dir="auto" className="font-bold text-[#0f1f24] dark:text-slate-100 inline">
                      {stats.metaTitle || g.gtEmptyValue}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400 inline">{g.gtMetaAuthor}: </dt>
                    <dd dir="auto" className="font-bold text-[#0f1f24] dark:text-slate-100 inline">
                      {stats.metaAuthor || g.gtEmptyValue}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400 inline">{g.gtMetaSubject}: </dt>
                    <dd dir="auto" className="font-bold text-[#0f1f24] dark:text-slate-100 inline">
                      {stats.metaSubject || g.gtEmptyValue}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400 inline">{g.gtMetaKeywords}: </dt>
                    <dd dir="auto" className="font-bold text-[#0f1f24] dark:text-slate-100 inline">
                      {stats.metaKeywords || g.gtEmptyValue}
                    </dd>
                  </div>
                </dl>
              </div>

              {stats.topKeywords.length > 0 && (
                <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-1.5">
                  <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white">
                    {g.gtTopKeywords}
                  </h3>
                  <p dir="auto" className="text-xs sm:text-sm font-semibold text-[#0f766e] dark:text-[#2dd4bf] leading-7">
                    {stats.topKeywords.join(' · ')}
                  </p>
                </div>
              )}

              {stats.topPages.length > 0 && (
                <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-2">
                  <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white">
                    {f.statsTopPagesTitle}
                  </h3>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
                    {stats.topPages.map((tp) => (
                      <div key={tp.page} className="flex items-center justify-between py-1.5 tabular-nums">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          #{tp.page}
                        </span>
                        <span className="font-bold text-[#0f766e] dark:text-[#2dd4bf]">
                          {tp.words.toLocaleString()} {g.gtStatWords}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => exportStatsReport('txt')}
                  className="nova-btn-secondary text-xs"
                >
                  <Download className="w-4 h-4" />
                  <span>{g.gtExportReportTxt}</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportStatsReport('csv')}
                  className="nova-btn-secondary text-xs"
                >
                  <Download className="w-4 h-4" />
                  <span>{g.gtExportReportCsv}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

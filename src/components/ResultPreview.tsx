import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileText,
  Grid,
  Loader2,
  Maximize2,
  Minimize2,
  Printer,
  RotateCcw,
  Share2,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { AdSlot } from '@/src/components/AdSlot';
import { ToolBadge } from '@/src/components/ToolIcon';
import { canvasToBlob, downloadBlob, formatBytes, releaseCanvas, yieldToMain } from '@/src/lib/pdf';
import { destroyPdfJsDocument, loadPdfJsDocument, renderPageToCanvas } from '@/src/lib/pdfWorker';
import { getToolBySlug } from '@/src/lib/toolsRegistry';
import { getRecommendedNextTools } from '@/src/lib/workflows';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';

export interface PreviewZipEntry {
  name: string;
  bytes: Uint8Array;
  mime?: string;
}

export interface PreviewPayload {
  kind: 'pdf' | 'zip' | 'docx' | 'xlsx' | 'pptx' | 'markdown' | 'html' | 'image' | 'text';
  filename: string;
  bytes: Uint8Array;
  mime: string;
  originalSize?: number;
  originalPages?: number;
  summaryNote?: string;
  zipEntries?: PreviewZipEntry[];
  htmlContent?: string;
  textContent?: string;
  imageUrl?: string;
  tableRows?: string[][];
  fallbackPages?: string[];
}

const HANDOFF_TARGET_SLUGS = [
  'compress-pdf',
  'edit-pdf',
  'pdf-forms',
  'watermark',
  'sign-pdf',
  'page-numbers',
  'header-footer',
  'add-text',
  'add-image',
  'comments-pdf',
  'add-qr-pdf',
  'flatten-pdf',
  'protect-pdf',
  'unlock-pdf',
  'hide-info',
  'rotate-pdf',
  'resize-pdf',
  'crop-pdf',
  'grayscale-pdf',
  'extract-pages',
  'delete-pages',
  'reorder-pages',
  'reverse-pdf',
  'merge-pdf',
  'split-pdf',
  'two-up',
  'four-up',
  'booklet-pdf',
  'repair-pdf',
  'pdf-to-pdfa',
  'pdf-to-word',
  'pdf-to-excel',
  'pdf-to-powerpoint',
  'pdf-to-html',
  'pdf-to-markdown',
  'pdf-to-text',
  'pdf-to-images',
  'translate-pdf',
  'ocr',
  'ai-summarize',
  'extract-tables',
  'generate-questions',
  'pdf-stats',
];

export function ResultPreview({
  result,
  toolSlug,
  toolName,
  onClose,
}: {
  result: PreviewPayload;
  toolSlug: string;
  toolName: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { setHandoffFile, addHistory, autoDownload, setAutoDownload } = useWorkflow();
  const { isRtl, lang, t, x, toolDisplayName } = useLanguage();

  const [filename, setFilename] = useState(result.filename);
  const [fullscreen, setFullscreen] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [zoom, setZoom] = useState(1.0);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageImage, setPageImage] = useState('');
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState('');
  const [renderErrorKind, setRenderErrorKind] = useState<'encrypted' | 'load' | ''>('');
  const [useFallbackPages, setUseFallbackPages] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [nativeViewerUrl, setNativeViewerUrl] = useState('');
  const [activeZipEntry, setActiveZipEntry] = useState<PreviewZipEntry | null>(null);
  const [shareNote, setShareNote] = useState('');
  const recommendedSteps = useMemo(
    () => getRecommendedNextTools(toolSlug, result.kind),
    [toolSlug, result.kind]
  );
  const [handoffSlug, setHandoffSlug] = useState(
    () => recommendedSteps[0]?.slug || (toolSlug === 'compress-pdf' ? 'sign-pdf' : 'compress-pdf')
  );
  const [sha256, setSha256] = useState('');
  const [hashing, setHashing] = useState(false);
  const [hashCopied, setHashCopied] = useState(false);
  const [textCopied, setTextCopied] = useState(false);
  const loggedRef = useRef<string>('');
  const pageUrlRef = useRef<string>('');
  const thumbUrlsRef = useRef<string[]>([]);

  const updatePageImageUrl = (nextUrl: string) => {
    if (pageUrlRef.current && pageUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(pageUrlRef.current);
    }
    pageUrlRef.current = nextUrl;
    setPageImage(nextUrl);
  };

  const clearThumbUrls = () => {
    thumbUrlsRef.current.forEach((u) => {
      if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
    thumbUrlsRef.current = [];
  };

  useEffect(() => {
    if (fullscreen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [fullscreen]);

  useEffect(() => {
    return () => {
      document.body.style.overflow = '';
      if (pageUrlRef.current && pageUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(pageUrlRef.current);
      }
      clearThumbUrls();
    };
  }, []);

  // Reset state whenever a new result comes in
  useEffect(() => {
    setFilename(result.filename);
    setPageNum(1);
    setZoom(1.0);
    setShowGrid(false);
    setActiveZipEntry(null);
    setShareNote('');
    setSha256('');
    setHashCopied(false);
    setTextCopied(false);
    clearThumbUrls();
    setThumbs([]);
    setRenderError('');
    setRenderErrorKind('');
    setUseFallbackPages(false);
    setNativeViewerUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
    setPdfDoc(null);
    updatePageImageUrl('');
  }, [result]);

  const activePdfBytes = useMemo(() => {
    if (result.kind === 'pdf') return result.bytes;
    if (result.kind === 'zip' && activeZipEntry?.name.toLowerCase().endsWith('.pdf')) {
      return activeZipEntry.bytes;
    }
    return null;
  }, [result, activeZipEntry]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (e.key === 'Escape' && fullscreen) {
        setFullscreen(false);
        return;
      }
      if (inInput || !activePdfBytes || numPages <= 1) return;
      if (e.key === 'ArrowRight') {
        setPageNum((p) => (isRtl ? Math.max(1, p - 1) : Math.min(numPages, p + 1)));
      } else if (e.key === 'ArrowLeft') {
        setPageNum((p) => (isRtl ? Math.min(numPages, p + 1) : Math.max(1, p - 1)));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen, numPages, isRtl, activePdfBytes]);

  // Load PDF document for preview
  useEffect(() => {
    if (!activePdfBytes) {
      setPdfDoc(null);
      setNumPages(0);
      setPageImage('');
      return;
    }
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    setRendering(true);
    setRenderError('');
    setRenderErrorKind('');
    setUseFallbackPages(false);
    (async () => {
      try {
        const doc = await loadPdfJsDocument(activePdfBytes);
        if (cancelled) {
          await destroyPdfJsDocument(doc);
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setPageNum(1);

        // Log metadata once per new result
        const sig = `${toolSlug}-${result.filename}-${result.bytes.byteLength}`;
        if (loggedRef.current !== sig && !activeZipEntry) {
          loggedRef.current = sig;
          addHistory({
            toolSlug,
            toolName,
            fileName: result.filename,
            sizeBytes: result.bytes.byteLength,
            pageCount: doc.numPages,
          });
        }
      } catch (err) {
        if (!cancelled) {
          const e = err as { name?: string; message?: string };
          const isEncrypted =
            toolSlug === 'protect-pdf' ||
            e?.name === 'PasswordException' ||
            /password|encrypted/i.test(String(e?.message || ''));

          const fallbacks = !activeZipEntry ? result.fallbackPages : undefined;
          if (!isEncrypted && fallbacks && fallbacks.length > 0) {
            setUseFallbackPages(true);
            setNumPages(fallbacks.length);
            setPageNum(1);
            setRendering(false);
            const sig = `${toolSlug}-${result.filename}-${result.bytes.byteLength}`;
            if (loggedRef.current !== sig) {
              loggedRef.current = sig;
              addHistory({
                toolSlug,
                toolName,
                fileName: result.filename,
                sizeBytes: result.bytes.byteLength,
                pageCount: fallbacks.length,
              });
            }
            return;
          }

          setRenderErrorKind(isEncrypted ? 'encrypted' : 'load');
          setRenderError(
            isEncrypted
              ? x.previewErrorEncrypted
              : lang === 'ar'
              ? 'تعذر تحميل محرك المعاينة مؤقتاً (قد يكون بسبب ضعف الاتصال). يمكنك إعادة المحاولة أو تحميل الملف مباشرة.'
              : 'Could not load the preview engine right now (possibly a slow connection). Retry or download the file directly.'
          );
          setRendering(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (loadedDoc) {
        void destroyPdfJsDocument(loadedDoc);
      }
    };
  }, [activePdfBytes, activeZipEntry, addHistory, lang, result.bytes.byteLength, result.fallbackPages, result.filename, retryTick, toolName, toolSlug, x.previewErrorEncrypted]);

  // Log non-PDF results once
  useEffect(() => {
    if (result.kind === 'pdf') return;
    const sig = `${toolSlug}-${result.filename}-${result.bytes.byteLength}`;
    if (loggedRef.current !== sig) {
      loggedRef.current = sig;
      addHistory({
        toolSlug,
        toolName,
        fileName: result.filename,
        sizeBytes: result.bytes.byteLength,
      });
    }
  }, [addHistory, result.bytes.byteLength, result.filename, result.kind, toolName, toolSlug]);

  // Render active page at current zoom
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    setRendering(true);
    (async () => {
      try {
        const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        const dpr = Math.min(2.2, rawDpr);
        const scale = Math.max(1.4, Math.min(3.0, 1.8 * zoom * dpr));
        const canvas = await renderPageToCanvas(pdfDoc, pageNum, scale);
        const blob = await canvasToBlob(canvas, 'image/webp', 0.95);
        releaseCanvas(canvas);
        const url = URL.createObjectURL(blob);
        if (!cancelled) {
          updatePageImageUrl(url);
        } else {
          URL.revokeObjectURL(url);
        }
      } catch {
        if (!cancelled) setRenderError(x.renderPageError);
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNum, zoom, x.renderPageError]);

  // Lazy-render thumbnails grid when opened
  useEffect(() => {
    if (!showGrid || !pdfDoc || thumbs.length > 0) return;
    let cancelled = false;
    (async () => {
      const limit = Math.min(pdfDoc.numPages, 36);
      const list: string[] = [];
      for (let i = 1; i <= limit; i++) {
        const canvas = await renderPageToCanvas(pdfDoc, i, 0.4);
        const blob = await canvasToBlob(canvas, 'image/jpeg', 0.82);
        releaseCanvas(canvas);
        const url = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        thumbUrlsRef.current.push(url);
        list.push(url);
        setThumbs([...list]);
        if (i % 3 === 0) await yieldToMain();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showGrid, pdfDoc, thumbs.length]);

  // Keyboard navigation in preview
  useEffect(() => {
    if (!pdfDoc) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') setPageNum((p) => Math.min(numPages, p + 1));
      if (e.key === 'ArrowRight') setPageNum((p) => Math.max(1, p - 1));
      if (e.key === 'Escape' && fullscreen) setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pdfDoc, numPages, fullscreen]);

  const toBlob = (bytes: Uint8Array, mime: string) => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Blob([copy], { type: mime });
  };

  const ensureExpectedExt = (rawName: string) => {
    const trimmed = rawName.trim() || result.filename;
    const extMatch = result.filename.match(/\.[a-z0-9]+$/i);
    const expectedExt =
      extMatch?.[0] ??
      (result.kind === 'docx'
        ? '.docx'
        : result.kind === 'xlsx'
        ? '.xlsx'
        : result.kind === 'pptx'
        ? '.pptx'
        : result.kind === 'zip'
        ? '.zip'
        : result.kind === 'html'
        ? '.html'
        : result.kind === 'markdown'
        ? '.md'
        : result.kind === 'text'
        ? '.txt'
        : '.pdf');
    return trimmed.toLowerCase().endsWith(expectedExt.toLowerCase())
      ? trimmed
      : `${trimmed}${expectedExt}`;
  };

  const handleDownload = () => {
    downloadBlob(toBlob(result.bytes, result.mime), ensureExpectedExt(filename));
  };

  const handleShare = async () => {
    const safeName = filename.trim() || result.filename;
    const blob = toBlob(result.bytes, result.mime);
    const file = new File([blob], safeName, { type: result.mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title: safeName, files: [file] });
        return;
      } catch {
        // cancelled
      }
    }
    setShareNote(x.shareUnsupported);
    setTimeout(() => setShareNote(''), 3500);
  };

  const handlePrint = () => {
    if (!activePdfBytes) return;
    const url = URL.createObjectURL(toBlob(activePdfBytes, 'application/pdf'));
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        setShareNote(x.printFallback);
      }
      setTimeout(() => {
        iframe.remove();
        URL.revokeObjectURL(url);
      }, 60000);
    };
  };

  const handleSendToTool = (targetSlug?: string) => {
    const bytes = activePdfBytes;
    if (!bytes) return;
    const chosenSlug = targetSlug || handoffSlug;
    const safeName =
      (activeZipEntry ? activeZipEntry.name : filename.trim() || result.filename).replace(/\.pdf$/i, '') +
      '.pdf';
    const file = new File([toBlob(bytes, 'application/pdf')], safeName, {
      type: 'application/pdf',
    });
    setHandoffFile(file);
    setFullscreen(false);
    navigate(`/${chosenSlug}`);
  };

  const handleComputeSha256 = async () => {
    if (sha256) {
      try {
        await navigator.clipboard.writeText(sha256);
        setHashCopied(true);
        setTimeout(() => setHashCopied(false), 2000);
      } catch {
        // ignore
      }
      return;
    }
    if (typeof crypto === 'undefined' || !crypto.subtle) return;
    setHashing(true);
    try {
      const copy = new Uint8Array(result.bytes.byteLength);
      copy.set(result.bytes);
      const digest = await crypto.subtle.digest('SHA-256', copy);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      setSha256(hex);
    } catch {
      // ignore hashing errors
    } finally {
      setHashing(false);
    }
  };

  const appendDateToFilename = () => {
    const today = new Date().toISOString().slice(0, 10);
    const current = filename.trim() || result.filename;
    const dotIdx = current.lastIndexOf('.');
    if (dotIdx > 0) {
      const stem = current.slice(0, dotIdx);
      const ext = current.slice(dotIdx);
      if (!stem.includes(today)) {
        setFilename(`${stem}-${today}${ext}`);
      }
    } else if (!current.includes(today)) {
      setFilename(`${current}-${today}`);
    }
  };

  const handleCopyTextContent = async () => {
    const content = result.textContent || result.htmlContent || '';
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setTextCopied(true);
      setTimeout(() => setTextCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const sizeDiffPct =
    result.originalSize && result.originalSize > 0
      ? Math.round(((result.bytes.byteLength - result.originalSize) / result.originalSize) * 100)
      : null;

  const wrapperClass = fullscreen
    ? 'fixed inset-0 z-50 bg-[#081012]/90 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto flex flex-col'
    : 'mt-6 pt-6 border-t border-[#dce8e5] dark:border-[#213136] space-y-4';

  const cardClass = fullscreen
    ? 'max-w-6xl w-full mx-auto bg-white dark:bg-[#131d20] rounded-2xl border border-[#dce8e5] dark:border-[#213136] shadow-2xl p-4 sm:p-6 flex flex-col gap-4 flex-1'
    : 'rounded-2xl bg-[#f4f8f7] dark:bg-[#0e1619] border border-[#dce8e5] dark:border-[#213136] p-4 sm:p-5 space-y-4';

  return (
    <div className={wrapperClass} role="region" aria-label={x.previewTitle}>
      <div className={cardClass}>
        {/* Top bar: title + stats + fullscreen/close */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-extrabold text-[#0f1f24] dark:text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#0f766e] dark:text-[#2dd4bf]" />
              <span>{x.previewTitle}</span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums">
              {x.sizeLabel}: <strong dir="ltr" className="text-slate-900 dark:text-white inline-block">{formatBytes(result.bytes.byteLength)}</strong>
              {result.originalSize !== undefined && (
                <>
                  {' '}· {x.beforeEdit}: <span dir="ltr" className="inline-block">{formatBytes(result.originalSize)}</span>
                  {sizeDiffPct !== null && (
                    <span
                      className={`font-bold ms-1 ${
                        sizeDiffPct < 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : sizeDiffPct > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-500'
                      }`}
                    >
                      ({sizeDiffPct < 0 ? `${x.savedPct} ${Math.abs(sizeDiffPct)}%` : sizeDiffPct > 0 ? `+${sizeDiffPct}%` : x.sameSize})
                    </span>
                  )}
                </>
              )}
              {numPages > 0 && <> · {x.pageCountLabel}: <strong>{numPages}</strong></>}
              {result.summaryNote && <> · {result.summaryNote}</>}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFullscreen((v) => !v)}
              aria-label={x.toggleFullscreen}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
            >
              {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setFullscreen(false);
                onClose();
              }}
              aria-label={x.closePreview}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Non-intrusive reserved AdSense slot after completion & before download button */}
        <AdSlot placement="beforeDownload" />

        {/* Editable filename + primary action buttons */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1 flex items-center gap-1">
              <Edit3 className="w-3.5 h-3.5" />
              <span>{x.filenameLabel}</span>
            </label>
            <input
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              dir="auto"
              className="nova-input text-sm"
            />
            <div className="flex flex-wrap items-center gap-2 mt-1.5">
              <button
                type="button"
                onClick={appendDateToFilename}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
              >
                <Calendar className="w-3 h-3" />
                <span>{lang === 'ar' ? 'إضافة التاريخ' : 'Add date'}</span>
              </button>
              <button
                type="button"
                onClick={() => setFilename(result.filename)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{lang === 'ar' ? 'استعادة الاسم' : 'Reset'}</span>
              </button>
              <button
                type="button"
                onClick={handleComputeSha256}
                disabled={hashing}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#0f766e] dark:hover:text-[#2dd4bf] cursor-pointer"
              >
                <ShieldCheck className="w-3 h-3" />
                <span>
                  {hashing
                    ? '...'
                    : sha256
                    ? hashCopied
                      ? lang === 'ar'
                        ? 'تم نسخ SHA-256'
                        : 'Hash copied'
                      : lang === 'ar'
                      ? 'نسخ SHA-256'
                      : 'Copy SHA-256'
                    : lang === 'ar'
                    ? 'بصمة التحقق SHA-256'
                    : 'SHA-256 checksum'}
                </span>
              </button>
            </div>
            {sha256 && (
              <p
                dir="ltr"
                className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400 break-all bg-white dark:bg-slate-900 rounded-md px-2 py-1 border border-slate-200 dark:border-slate-800"
              >
                SHA-256: {sha256}
              </p>
            )}
          </div>

          <div className="lg:col-span-7 flex flex-wrap items-center gap-2">
            <button type="button" onClick={handleDownload} className="nova-btn-primary">
              <Download className="w-4 h-4" />
              <span>{x.confirmDownload}</span>
            </button>
            <button type="button" onClick={handleShare} className="nova-btn-secondary">
              <Share2 className="w-4 h-4" />
              <span>{t.share}</span>
            </button>
            {activePdfBytes && (
              <button type="button" onClick={handlePrint} className="nova-btn-secondary">
                <Printer className="w-4 h-4" />
                <span>{x.printLabel}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setFullscreen(false);
                onClose();
              }}
              className="nova-btn-secondary"
            >
              <span>{x.editSettings}</span>
            </button>
          </div>
        </div>

        {shareNote && (
          <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{shareNote}</p>
        )}

        {/* Auto-download preference toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#dce8e5] dark:border-[#213136] text-xs">
          <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoDownload}
              onChange={(e) => setAutoDownload(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>{x.autoDownloadHint}</span>
          </label>

          {/* Continue editing in another tool (Handoff dropdown) */}
          {activePdfBytes && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-1">
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                {x.continueWithTool}
              </span>
              <select
                value={handoffSlug}
                onChange={(e) => setHandoffSlug(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                {HANDOFF_TARGET_SLUGS.filter((slugItem) => slugItem !== toolSlug).map((slugItem) => {
                  const def = getToolBySlug(slugItem);
                  return (
                    <option key={slugItem} value={slugItem}>
                      {toolDisplayName(slugItem, def?.name ?? slugItem)}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                onClick={() => handleSendToTool()}
                className="h-9 px-3 rounded-lg bg-[#0f292e] dark:bg-[#0f766e] text-white text-xs font-bold hover:opacity-90 cursor-pointer"
              >
                {x.sendResult}
              </button>
            </div>
          )}
        </div>

        {/* Smart Chained Workflows: 1-click logical next steps with automatic file handoff */}
        {activePdfBytes && recommendedSteps.length > 0 && (
          <div className="pt-3 border-t border-[#dce8e5] dark:border-[#213136] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-[#0f1f24] dark:text-white flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                <span>
                  {lang === 'ar'
                    ? 'الخطوة التالية الذكية — أكمل مباشرة على نفس الملف:'
                    : 'Smart Next Step — Continue directly with this file:'}
                </span>
              </p>
              {activeZipEntry && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? `الملف المحدد: ${activeZipEntry.name}` : `Selected: ${activeZipEntry.name}`}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {recommendedSteps.map((step) => {
                const def = getToolBySlug(step.slug);
                if (!def) return null;
                return (
                  <button
                    key={step.slug}
                    type="button"
                    onClick={() => handleSendToTool(step.slug)}
                    className="group flex items-center gap-2.5 p-2.5 rounded-xl bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#24363c] hover:border-[#0f766e] dark:hover:border-[#2dd4bf] text-start transition-all cursor-pointer min-w-0"
                  >
                    <ToolBadge
                      slug={def.slug}
                      category={def.category}
                      iconName={def.iconName}
                      size="xs"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-[#0f1f24] dark:text-white group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] truncate">
                        {toolDisplayName(def.slug, def.name)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {lang === 'ar' ? step.reasonAr : step.reasonEn}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ZIP Entries picker */}
        {result.kind === 'zip' && result.zipEntries && result.zipEntries.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#213136]">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {x.zipContents} ({result.zipEntries.length} {x.filesWord})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
              {result.zipEntries.map((entry, idx) => (
                <div
                  key={`${entry.name}-${idx}`}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                    activeZipEntry?.name === entry.name
                      ? 'bg-[#0f766e] text-white border-[#0f766e]'
                      : 'bg-white dark:bg-[#131d20] border-slate-200 dark:border-[#24363c] text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveZipEntry(entry)}
                    dir="auto"
                    className="truncate text-start font-semibold flex-1 cursor-pointer"
                  >
                    {entry.name} ({formatBytes(entry.bytes.byteLength)})
                  </button>
                  <button
                    type="button"
                    aria-label={entry.name}
                    onClick={() => downloadBlob(toBlob(entry.bytes, entry.mime || 'application/pdf'), entry.name)}
                    className="p-1 hover:opacity-75 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PDF Interactive Viewer */}
        {activePdfBytes && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl px-3 py-2 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={pageNum <= 1}
                  onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                  aria-label={x.prevPage}
                  className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                >
                  {isRtl ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                </button>
                <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold tabular-nums px-1 text-slate-800 dark:text-slate-100">
                  <span>{x.pageOf}</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, numPages)}
                    value={pageNum}
                    aria-label={x.pageOf}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 1 && v <= Math.max(1, numPages)) {
                        setPageNum(Math.floor(v));
                      }
                    }}
                    className="w-12 h-7 text-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold tabular-nums"
                  />
                  <span>/ {numPages || 1}</span>
                </span>
                <button
                  type="button"
                  disabled={pageNum >= numPages}
                  onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                  aria-label={x.nextPage}
                  className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                >
                  {isRtl ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
                  aria-label={x.zoomOut}
                  className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-semibold tabular-nums w-12 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.2).toFixed(2))))}
                  aria-label={x.zoomIn}
                  className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowGrid((g) => !g)}
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    showGrid
                      ? 'bg-[#0f292e] dark:bg-[#0f766e] text-white'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Grid className="w-3.5 h-3.5" />
                  <span>{x.allPagesBtn}</span>
                </button>
              </div>
            </div>

            {renderError ? (
              <div
                className={`text-sm rounded-xl p-4 font-medium space-y-3 ${
                  toolSlug === 'protect-pdf'
                    ? 'text-[#0f766e] dark:text-[#2dd4bf] bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800'
                    : 'text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60'
                }`}
              >
                <p>
                  {toolSlug === 'protect-pdf'
                    ? lang === 'ar'
                      ? 'تم قفل الملف بكلمة مرور بنجاح — لا يمكن فتحه أو معاينته في أي برنامج بدون كلمتك السرية. اضغط «تأكيد وتحميل الملف» أعلاه لحفظه.'
                      : 'PDF locked successfully — it cannot be opened or previewed without your password. Click "Confirm & Download" above to save it.'
                    : renderError}
                </p>
                {renderErrorKind === 'load' && toolSlug !== 'protect-pdf' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRetryTick((n) => n + 1)}
                      className="min-h-[36px] px-3.5 rounded-lg bg-[#0f766e] text-white text-xs font-bold hover:opacity-90 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إعادة المحاولة' : 'Retry preview'}
                    </button>
                    {activePdfBytes && (
                      <button
                        type="button"
                        onClick={() => {
                          setNativeViewerUrl((prev) => {
                            if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
                            return URL.createObjectURL(toBlob(activePdfBytes, 'application/pdf'));
                          });
                        }}
                        className="min-h-[36px] px-3.5 rounded-lg bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'عرض عبر المتصفح' : 'Open inline viewer'}
                      </button>
                    )}
                  </div>
                )}
                {nativeViewerUrl && (
                  <iframe
                    src={nativeViewerUrl}
                    title={x.previewTitle}
                    className="w-full h-[460px] rounded-lg bg-white border border-slate-300 dark:border-slate-700"
                  />
                )}
              </div>
            ) : useFallbackPages && result.fallbackPages && result.fallbackPages.length > 0 ? (
              showGrid ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 max-h-[520px] overflow-y-auto p-2 bg-slate-100 dark:bg-slate-950/70 rounded-xl">
                  {result.fallbackPages.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setPageNum(idx + 1);
                        setShowGrid(false);
                      }}
                      className={`rounded-lg overflow-hidden border-2 bg-white p-1 transition-all cursor-pointer ${
                        pageNum === idx + 1 ? 'border-[#0f766e] shadow-md' : 'border-slate-200 hover:border-[#0f766e]/60'
                      }`}
                    >
                      <img src={url} alt={`${x.pageOf} ${idx + 1}`} loading="lazy" decoding="async" className="w-full aspect-[3/4] object-contain" />
                      <span className="block text-[11px] font-bold text-slate-700 mt-1 tabular-nums">
                        {idx + 1}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div
                  className={`relative bg-slate-200/70 dark:bg-slate-950/80 rounded-xl p-3 sm:p-5 overflow-auto flex justify-center items-start border border-slate-300/70 dark:border-slate-800 ${
                    fullscreen ? 'min-h-[60vh] flex-1' : 'max-h-[560px]'
                  }`}
                >
                  <img
                    src={result.fallbackPages[Math.min(result.fallbackPages.length - 1, Math.max(0, pageNum - 1))]}
                    alt={`${x.pageOf} ${pageNum}`}
                    className="max-w-full shadow-lg rounded bg-white"
                    style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom <= 1 ? '100%' : 'none' }}
                  />
                </div>
              )
            ) : showGrid ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 max-h-[520px] overflow-y-auto p-2 bg-slate-100 dark:bg-slate-950/70 rounded-xl">
                {thumbs.length === 0 ? (
                  <p className="col-span-full text-center text-xs text-slate-500 py-6">
                    {x.preparingThumbs}
                  </p>
                ) : (
                  thumbs.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setPageNum(idx + 1);
                        setShowGrid(false);
                      }}
                      className={`rounded-lg overflow-hidden border-2 bg-white p-1 transition-all cursor-pointer ${
                        pageNum === idx + 1 ? 'border-[#0f766e] shadow-md' : 'border-slate-200 hover:border-[#0f766e]/60'
                      }`}
                    >
                      <img src={url} alt={`${x.pageOf} ${idx + 1}`} loading="lazy" decoding="async" className="w-full aspect-[3/4] object-contain" />
                      <span className="block text-[11px] font-bold text-slate-700 mt-1 tabular-nums">
                        {idx + 1}
                      </span>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div
                className={`relative bg-slate-200/70 dark:bg-slate-950/80 rounded-xl p-3 sm:p-5 overflow-auto flex justify-center items-start border border-slate-300/70 dark:border-slate-800 ${
                  fullscreen ? 'min-h-[60vh] flex-1' : 'max-h-[560px]'
                }`}
              >
                {rendering && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/60 dark:bg-slate-950/60 z-10">
                    <Loader2 className="w-6 h-6 animate-spin text-[#0f766e] dark:text-[#2dd4bf]" />
                  </div>
                )}
                {pageImage && (
                  <img
                    src={pageImage}
                    alt={`${x.pageOf} ${pageNum}`}
                    className="max-w-full shadow-lg rounded bg-white"
                    style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom <= 1 ? '100%' : 'none' }}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* Non-PDF Inline Previews */}
        {result.kind === 'image' && result.imageUrl && (
          <div className="bg-slate-100 dark:bg-slate-950 rounded-xl p-4 flex justify-center border border-slate-200 dark:border-slate-800">
            <img src={result.imageUrl} alt={x.previewTitle} className="max-h-[480px] rounded-lg shadow" />
          </div>
        )}

        {result.kind === 'html' && result.htmlContent && (
          <iframe
            title={x.livePreview}
            sandbox=""
            srcDoc={result.htmlContent}
            className="w-full h-96 bg-white rounded-xl border border-slate-300"
          />
        )}

        {result.kind === 'xlsx' && result.tableRows && result.tableRows.length > 0 && (
          <div className="overflow-x-auto max-h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-xs text-right">
              <tbody>
                {result.tableRows.slice(0, 40).map((row, ri) => (
                  <tr key={ri} className={ri === 0 ? 'bg-slate-100 dark:bg-slate-800 font-bold' : 'border-t border-slate-200 dark:border-slate-800'}>
                    {row.map((c, ci) => (
                      <td key={ci} className="px-3 py-2 whitespace-nowrap">{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {result.kind === 'docx' && (
          <div className="space-y-2">
            {result.textContent && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCopyTextContent}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#213136] text-xs font-bold text-[#0f1f24] dark:text-slate-100 hover:border-[#0f766e] cursor-pointer"
                >
                  {textCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{textCopied ? x.linkCopied : x.copyText}</span>
                </button>
              </div>
            )}
            <div dir="auto" className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-sm text-slate-700 dark:text-slate-300 max-h-64 overflow-y-auto whitespace-pre-line leading-7">
              {result.textContent || x.docxReady}
            </div>
          </div>
        )}

        {result.kind === 'pptx' && (
          <div dir="auto" className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-sm text-slate-700 dark:text-slate-300 max-h-60 overflow-y-auto whitespace-pre-line leading-7">
            {result.textContent || x.pptxReady}
          </div>
        )}

        {(result.kind === 'markdown' || result.kind === 'text') && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              {result.kind === 'markdown' ? (
                <p className="text-xs font-semibold text-[#0f766e] dark:text-[#2dd4bf]">
                  {x.markdownReady}
                </p>
              ) : (
                <span />
              )}
              {result.textContent && (
                <button
                  type="button"
                  onClick={handleCopyTextContent}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer"
                >
                  {textCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{textCopied ? t.copied : lang === 'ar' ? 'نسخ المحتوى' : 'Copy text'}</span>
                </button>
              )}
            </div>
            <pre
              dir="auto"
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-xs sm:text-sm font-mono text-slate-700 dark:text-slate-300 max-h-72 overflow-y-auto whitespace-pre-wrap leading-6"
            >
              {result.textContent || ''}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, rgb } from 'pdf-lib';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { getCachedToolFiles, setCachedToolFiles } from '@/src/lib/fileCache';
import {
  baseName,
  canvasToBlob,
  canvasToBytes,
  getAdaptiveRenderScale,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';

type RedactStyle = 'solid' | 'blur' | 'pixelate';
type DetectKind = 'email' | 'phone' | 'id_iban' | 'url';

interface RedactBox {
  id: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  style: RedactStyle;
  color: string;
  label?: string;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150;
}

/** Irreversible pixelation by downscaling and nearest-neighbor upscaling. */
function applyPixelateToRect(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number
) {
  const x = Math.max(0, Math.floor(rx));
  const y = Math.max(0, Math.floor(ry));
  const w = Math.min(canvas.width - x, Math.ceil(rw));
  const h = Math.min(canvas.height - y, Math.ceil(rh));
  if (w < 2 || h < 2) return;

  const blockSize = Math.max(8, Math.round(Math.min(w, h) / 6));
  const smallW = Math.max(2, Math.floor(w / blockSize));
  const smallH = Math.max(2, Math.floor(h / blockSize));

  const tmp = document.createElement('canvas');
  tmp.width = smallW;
  tmp.height = smallH;
  const tCtx = tmp.getContext('2d');
  if (!tCtx) return;

  tCtx.imageSmoothingEnabled = true;
  tCtx.drawImage(canvas, x, y, w, h, 0, 0, smallW, smallH);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, 0, 0, smallW, smallH, x, y, w, h);
  ctx.restore();
  releaseCanvas(tmp);
}

/** Irreversible blur compatible with Chrome, Safari, Firefox, and Android WebView. */
function applyBlurToRect(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number
) {
  const x = Math.max(0, Math.floor(rx));
  const y = Math.max(0, Math.floor(ry));
  const w = Math.min(canvas.width - x, Math.ceil(rw));
  const h = Math.min(canvas.height - y, Math.ceil(rh));
  if (w < 2 || h < 2) return;

  const divisor = Math.max(8, Math.round(Math.min(w, h) / 5));
  const smallW = Math.max(3, Math.floor(w / divisor));
  const smallH = Math.max(3, Math.floor(h / divisor));

  const tmp1 = document.createElement('canvas');
  tmp1.width = smallW;
  tmp1.height = smallH;
  const t1 = tmp1.getContext('2d');
  const tmp2 = document.createElement('canvas');
  tmp2.width = Math.max(2, Math.floor(smallW * 0.7));
  tmp2.height = Math.max(2, Math.floor(smallH * 0.7));
  const t2 = tmp2.getContext('2d');
  if (!t1 || !t2) return;

  t1.imageSmoothingEnabled = true;
  t1.imageSmoothingQuality = 'high';
  t1.drawImage(canvas, x, y, w, h, 0, 0, tmp1.width, tmp1.height);

  t2.imageSmoothingEnabled = true;
  t2.imageSmoothingQuality = 'high';
  t2.drawImage(tmp1, 0, 0, tmp1.width, tmp1.height, 0, 0, tmp2.width, tmp2.height);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(tmp2, 0, 0, tmp2.width, tmp2.height, x, y, w, h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  releaseCanvas(tmp1);
  releaseCanvas(tmp2);
}

const SMART_PATTERNS: Record<DetectKind, { label: string; regex: RegExp }> = {
  email: {
    label: 'الإيميلات',
    regex: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
  },
  phone: {
    label: 'أرقام الهواتف',
    regex: /(?:\+?\d[\d\s\-().]{7,}\d)/g,
  },
  id_iban: {
    label: 'الهوية / IBAN / البطاقات',
    regex: /(?:[A-Z]{2}\d{2}[A-Z0-9\s]{10,30}|\b\d{10,16}\b)/g,
  },
  url: {
    label: 'الروابط',
    regex: /(?:https?:\/\/|www\.)[^\s]+/gi,
  },
};

export function RedactPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();
  const [files, setFilesState] = useState<File[]>(() => getCachedToolFiles('hide-info'));
  const setFiles = (newFiles: File[]) => {
    setFilesState(newFiles);
    setCachedToolFiles('hide-info', newFiles);
  };

  const [numPages, setNumPages] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [pagePreview, setPagePreview] = useState('');
  const [boxes, setBoxes] = useState<RedactBox[]>([]);

  // Active brush / box style
  const [activeStyle, setActiveStyle] = useState<RedactStyle>('solid');
  const [redactColor, setRedactColor] = useState('#000000');
  const [stampLabel, setStampLabel] = useState('');

  // Smart search & auto-detect
  const [searchTerm, setSearchTerm] = useState('');
  const [scanScope, setScanScope] = useState<'all' | 'current'>('all');
  const [scanning, setScanning] = useState(false);

  // Security export options
  const [stripMetadata, setStripMetadata] = useState(true);
  const [flattenAllPages, setFlattenAllPages] = useState(false);
  const [customFilename, setCustomFilename] = useState('');

  // Pointer drag state
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewUrlRef = useRef('');

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const setPreviewObjectUrl = (nextUrl: string) => {
    if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = nextUrl;
    setPagePreview(nextUrl);
  };

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة وجاهز لطمس المعلومات.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setError('');
    setSuccess('');
    setBoxes([]);
    setPreviewObjectUrl('');
    setNumPages(0);
    if (!files[0]) return;

    setCustomFilename(`${baseName(files[0].name)}-redacted`);

    let cancelled = false;
    (async () => {
      try {
        const buf = await files[0].arrayBuffer();
        const doc = await loadPdfJsDocument(buf);
        try {
          if (cancelled) return;
          setNumPages(doc.numPages);
          setActivePage(1);
          const canvas = await renderPageToCanvas(doc, 1, 1.5);
          const blob = await canvasToBlob(canvas, 'image/webp', 0.9);
          releaseCanvas(canvas);
          const url = URL.createObjectURL(blob);
          if (!cancelled) setPreviewObjectUrl(url);
          else URL.revokeObjectURL(url);
        } finally {
          await destroyPdfJsDocument(doc);
        }
      } catch {
        if (!cancelled) setError('تعذر قراءة ملف PDF.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files]);

  const switchRedactPage = async (p: number) => {
    if (!files[0]) return;
    setActivePage(p);
    setError('');
    try {
      const buf = await files[0].arrayBuffer();
      const doc = await loadPdfJsDocument(buf);
      try {
        const canvas = await renderPageToCanvas(doc, p, 1.5);
        const blob = await canvasToBlob(canvas, 'image/webp', 0.9);
        releaseCanvas(canvas);
        setPreviewObjectUrl(URL.createObjectURL(blob));
      } finally {
        await destroyPdfJsDocument(doc);
      }
    } catch {
      setError('تعذر تحميل الصفحة المطلوبة.');
    }
  };

  const getRelPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = previewRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const activeBoxes = useMemo(
    () => boxes.filter((b) => b.page === activePage),
    [boxes, activePage]
  );

  const countByPage = useMemo(() => {
    const map = new Map<number, number>();
    for (const b of boxes) {
      map.set(b.page, (map.get(b.page) ?? 0) + 1);
    }
    return map;
  }, [boxes]);

  const handleApplyCurrentToAllPages = () => {
    if (activeBoxes.length === 0 || numPages <= 1) return;
    setBoxes((prev) => {
      const additions: RedactBox[] = [];
      for (let p = 1; p <= numPages; p++) {
        if (p === activePage) continue;
        for (const b of activeBoxes) {
          additions.push({ ...b, id: crypto.randomUUID(), page: p });
        }
      }
      return [...prev, ...additions];
    });
    setSuccess(`تم نسخ ${activeBoxes.length} منطقة طمس إلى جميع صفحات الملف (${numPages} صفحة).`);
  };

  const scanAndRedact = async (kind: DetectKind | 'custom') => {
    if (!files[0]) return;
    if (kind === 'custom' && !searchTerm.trim()) {
      setError('اكتب الكلمة أو الرقم المطلوب البحث عنه وطمسه أولاً.');
      return;
    }

    setScanning(true);
    setError('');
    setSuccess('');

    try {
      const buf = await files[0].arrayBuffer();
      const doc = await loadPdfJsDocument(buf);
      const newBoxes: RedactBox[] = [];
      const startPage = scanScope === 'current' ? activePage : 1;
      const endPage = scanScope === 'current' ? activePage : doc.numPages;

      try {
        for (let p = startPage; p <= endPage; p++) {
          const page = await doc.getPage(p);
          const vp = page.getViewport({ scale: 1 });
          const textContent = await page.getTextContent();

          for (const rawItem of textContent.items) {
            if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
            const str = rawItem.str;
            const hasArabic = /[\u0600-\u06FF]/.test(str);
            const matches: { start: number; end: number }[] = [];

            if (kind === 'custom') {
              const needle = searchTerm.trim().toLowerCase();
              const hay = str.toLowerCase();
              let idx = hay.indexOf(needle);
              while (idx !== -1) {
                matches.push({ start: idx, end: idx + needle.length });
                idx = hay.indexOf(needle, idx + needle.length);
              }
            } else {
              const pattern = new RegExp(SMART_PATTERNS[kind].regex.source, SMART_PATTERNS[kind].regex.flags);
              let m: RegExpExecArray | null;
              while ((m = pattern.exec(str)) !== null) {
                matches.push({ start: m.index, end: m.index + m[0].length });
                if (m[0].length === 0) break;
              }
            }

            if (matches.length === 0) continue;

            const tx = rawItem.transform[4];
            const ty = rawItem.transform[5];
            const itemW = Math.max(4, rawItem.width || 8);
            const itemH = Math.max(
              7,
              Math.hypot(rawItem.transform[2], rawItem.transform[3]) || rawItem.height || 10
            );
            const [ta, tb, tc, td, te, tf] = vp.transform;
            const p1x = ta * tx + tc * ty + te;
            const p1y = tb * tx + td * ty + tf;
            const p2x = ta * (tx + itemW) + tc * (ty + itemH) + te;
            const p2y = tb * (tx + itemW) + td * (ty + itemH) + tf;
            const x0 = Math.min(p1x, p2x) / vp.width;
            const y0 = Math.min(p1y, p2y) / vp.height;
            const x1 = Math.max(p1x, p2x) / vp.width;
            const y1 = Math.max(p1y, p2y) / vp.height;
            const fullW = x1 - x0;
            const fullH = y1 - y0;

            if (hasArabic || matches.length === 1 && matches[0].start === 0 && matches[0].end === str.length) {
              const bx = Math.max(0, x0 - 0.004);
              const by = Math.max(0, y0 - 0.003);
              const bw = Math.min(1 - bx, fullW + 0.008);
              const bh = Math.min(1 - by, fullH + 0.006);
              if (bw > 0.004 && bh > 0.004) {
                newBoxes.push({
                  id: crypto.randomUUID(),
                  page: p,
                  x: bx,
                  y: by,
                  w: bw,
                  h: bh,
                  style: activeStyle,
                  color: redactColor,
                  label: activeStyle === 'solid' && stampLabel.trim() ? stampLabel.trim() : undefined,
                });
              }
            } else {
              for (const mt of matches) {
                const startRatio = mt.start / Math.max(1, str.length);
                const endRatio = mt.end / Math.max(1, str.length);
                const bx = Math.max(0, x0 + fullW * startRatio - 0.003);
                const by = Math.max(0, y0 - 0.003);
                const bw = Math.min(1 - bx, fullW * (endRatio - startRatio) + 0.006);
                const bh = Math.min(1 - by, fullH + 0.006);
                if (bw > 0.004 && bh > 0.004) {
                  newBoxes.push({
                    id: crypto.randomUUID(),
                    page: p,
                    x: bx,
                    y: by,
                    w: bw,
                    h: bh,
                    style: activeStyle,
                    color: redactColor,
                    label: activeStyle === 'solid' && stampLabel.trim() ? stampLabel.trim() : undefined,
                  });
                }
              }
            }
          }
          if (p % 5 === 0) await yieldToMain();
        }
      } finally {
        await destroyPdfJsDocument(doc);
      }

      if (newBoxes.length === 0) {
        const what = kind === 'custom' ? `"${searchTerm.trim()}"` : SMART_PATTERNS[kind].label;
        setError(`لم يُعثر على ${what} داخل النص القابل للبحث. جرّب التحديد اليدوي بالسحب على الصفحة.`);
      } else {
        setBoxes((prev) => [...prev, ...newBoxes]);
        const what = kind === 'custom' ? `"${searchTerm.trim()}"` : SMART_PATTERNS[kind].label;
        setSuccess(`تم اكتشاف وتحديد ${newBoxes.length} موضع لـ ${what}. راجع المستطيلات قبل الحفظ النهائي.`);
        if (newBoxes[0].page !== activePage) {
          switchRedactPage(newBoxes[0].page);
        }
      }
    } catch (err) {
      console.error('Smart redact scan failed:', err);
      setError('تعذر فحص النص داخل الملف.');
    } finally {
      setScanning(false);
    }
  };

  const runRedact = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    if (boxes.length === 0 && !flattenAllPages && !stripMetadata) {
      return setError('حدد منطقة واحدة على الأقل أو فعّل تنظيف البيانات الوصفية أو تسطيح الصفحات.');
    }

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(0);

    try {
      const rawBytes = new Uint8Array(await files[0].arrayBuffer());
      let srcVecDoc: PDFDocument | null = null;
      try {
        srcVecDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
      } catch {
        srcVecDoc = null;
      }

      const pdfJsDoc = await loadPdfJsDocument(rawBytes);
      let out: Uint8Array;
      try {
        const outDoc = await PDFDocument.create();
        const redactScale = getAdaptiveRenderScale(pdfJsDoc.numPages, 2.4);

        for (let i = 1; i <= pdfJsDoc.numPages; i++) {
          const pageBoxes = boxes.filter((b) => b.page === i);
          if (pageBoxes.length === 0 && !flattenAllPages && srcVecDoc) {
            try {
              const [copiedPage] = await outDoc.copyPages(srcVecDoc, [i - 1]);
              outDoc.addPage(copiedPage);
              setProgress(Math.round((i / pdfJsDoc.numPages) * 100));
              if (i % 8 === 0) await yieldToMain();
              continue;
            } catch {
              // Fallback to rasterization if vector copy fails
            }
          }

          const origPage = await pdfJsDoc.getPage(i);
          const origVp = origPage.getViewport({ scale: 1 });
          const canvas = await renderPageToCanvas(pdfJsDoc, i, redactScale);

          if (pageBoxes.length > 0) {
            const ctx = canvas.getContext('2d')!;
            for (const b of pageBoxes) {
              const rx = b.x * canvas.width;
              const ry = b.y * canvas.height;
              const rw = b.w * canvas.width;
              const rh = b.h * canvas.height;

              if (b.style === 'pixelate') {
                applyPixelateToRect(ctx, canvas, rx, ry, rw, rh);
              } else if (b.style === 'blur') {
                applyBlurToRect(ctx, canvas, rx, ry, rw, rh);
              } else {
                ctx.fillStyle = b.color;
                ctx.fillRect(rx, ry, rw, rh);
                if (b.label) {
                  const fontSize = Math.max(10, Math.min(rh * 0.55, rw * 0.28, 32));
                  ctx.save();
                  ctx.fillStyle = isLightHex(b.color) ? '#0f172a' : '#ffffff';
                  ctx.font = `700 ${fontSize}px Cairo, system-ui, sans-serif`;
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'middle';
                  ctx.direction = 'rtl';
                  ctx.fillText(b.label, rx + rw / 2, ry + rh / 2, Math.max(10, rw - 6));
                  ctx.restore();
                }
              }
            }
          }

          const imgBytes = await canvasToBytes(canvas, 'image/jpeg', 0.96);
          releaseCanvas(canvas);
          const img = await outDoc.embedJpg(imgBytes);
          const page = outDoc.addPage([origVp.width, origVp.height]);
          page.drawImage(img, {
            x: 0,
            y: 0,
            width: origVp.width,
            height: origVp.height,
          });
          if (pageBoxes.length > 0) {
            page.drawRectangle({ x: 0, y: 0, width: 0.1, height: 0.1, color: rgb(0, 0, 0), opacity: 0 });
          }

          setProgress(Math.round((i / pdfJsDoc.numPages) * 100));
          await yieldToMain();
        }

        if (stripMetadata) {
          outDoc.setTitle('');
          outDoc.setAuthor('');
          outDoc.setSubject('');
          outDoc.setKeywords([]);
          outDoc.setCreator('');
          outDoc.setProducer('');
        }

        out = await outDoc.save({ useObjectStreams: true });
      } finally {
        await destroyPdfJsDocument(pdfJsDoc);
      }

      const cleanName =
        customFilename.trim().replace(/\.pdf$/i, '') || `${baseName(files[0].name)}-redacted`;
      onPreview({
        kind: 'pdf',
        filename: `${cleanName}.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `طمس دائم (${boxes.length} منطقة${stripMetadata ? ' + مسح البيانات الوصفية' : ''})`,
      });
      setSuccess(
        `تم تطبيق ${boxes.length} منطقة طمس بشكل دائم${stripMetadata ? ' وتنظيف البيانات الوصفية' : ''}. راجع النتيجة بالأسفل قبل التحميل.`
      );
    } catch (err) {
      console.error('Redact failed:', err);
      setError('حدث خطأ أثناء طمس المعلومات.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <FileDrop files={files} onFilesChange={setFiles} />

      {pagePreview && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* 1. Redaction Style & Stamp Bar */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">نوع الإخفاء:</span>
              {(
                [
                  { id: 'solid', label: 'لون مصمت' },
                  { id: 'blur', label: 'تمويه ضبابي' },
                  { id: 'pixelate', label: 'تعتيم بكسلات' },
                ] as { id: RedactStyle; label: string }[]
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setActiveStyle(st.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                    activeStyle === st.id
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {activeStyle === 'solid' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRedactColor('#000000')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer whitespace-nowrap shrink-0 ${
                    redactColor === '#000000'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  أسود
                </button>
                <button
                  type="button"
                  onClick={() => setRedactColor('#475569')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer whitespace-nowrap shrink-0 ${
                    redactColor === '#475569'
                      ? 'bg-slate-600 text-white border-slate-600'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  رمادي
                </button>
                <button
                  type="button"
                  onClick={() => setRedactColor('#ffffff')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer whitespace-nowrap shrink-0 ${
                    redactColor === '#ffffff'
                      ? 'bg-[#0f766e] text-white border-[#0f766e]'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  أبيض
                </button>
                <input
                  type="color"
                  value={redactColor}
                  onChange={(e) => setRedactColor(e.target.value)}
                  aria-label="لون طمس مخصص"
                  className="w-9 h-9 rounded-lg cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
                />
                <input
                  value={stampLabel}
                  onChange={(e) => setStampLabel(e.target.value)}
                  placeholder="نص اختياري داخل الطمس (مثل: محجوب)"
                  className="nova-input min-h-[36px] py-1.5 text-xs flex-1 min-w-[180px]"
                />
              </div>
            )}
          </div>

          {/* 2. Smart Search & Auto-Detect Redaction */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                <Search className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>البحث والإخفاء التلقائي</span>
              </span>
              <select
                value={scanScope}
                onChange={(e) => setScanScope(e.target.value as 'all' | 'current')}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <option value="all">جميع الصفحات</option>
                <option value="current">الصفحة الحالية فقط</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') scanAndRedact('custom');
                }}
                placeholder="اكتب اسماً أو رقماً أو كلمة لإخفائها تلقائياً..."
                className="nova-input min-h-[38px] py-1.5 text-xs flex-1 min-w-[190px]"
              />
              <button
                type="button"
                disabled={scanning || !searchTerm.trim()}
                onClick={() => scanAndRedact('custom')}
                className="nova-btn-primary min-h-[38px] py-1.5 px-3 text-xs disabled:opacity-45"
              >
                {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                <span>بحث وطمس</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(SMART_PATTERNS) as DetectKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled={scanning}
                  onClick={() => scanAndRedact(k)}
                  className="min-h-[32px] px-2.5 rounded-lg text-[11.5px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0f766e] hover:text-[#0f766e] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40"
                >
                  + إخفاء {SMART_PATTERNS[k].label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Page Navigation & Quick Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">الصفحة:</span>
              <button
                type="button"
                disabled={activePage <= 1}
                onClick={() => switchRedactPage(Math.max(1, activePage - 1))}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <select
                className="nova-input min-h-[38px] py-1 w-36 text-xs tabular-nums"
                value={activePage}
                onChange={(e) => switchRedactPage(Number(e.target.value))}
              >
                {Array.from({ length: numPages }, (_, i) => i + 1).map((n) => {
                  const cnt = countByPage.get(n) ?? 0;
                  return (
                    <option key={n} value={n}>
                      {n} من {numPages}{cnt > 0 ? ` (${cnt})` : ''}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={activePage >= numPages}
                onClick={() => switchRedactPage(Math.min(numPages, activePage + 1))}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {numPages > 1 && (
                <button
                  type="button"
                  disabled={activeBoxes.length === 0}
                  onClick={handleApplyCurrentToAllPages}
                  className="nova-btn-secondary min-h-[36px] px-2.5 text-xs disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>تطبيق على الكل</span>
                </button>
              )}
              <button
                type="button"
                disabled={activeBoxes.length === 0}
                onClick={() => {
                  setBoxes((prev) => {
                    const lastIdx = [...prev].reverse().findIndex((b) => b.page === activePage);
                    if (lastIdx === -1) return prev;
                    const removeIdx = prev.length - 1 - lastIdx;
                    return prev.filter((_, idx) => idx !== removeIdx);
                  });
                }}
                className="nova-btn-secondary min-h-[36px] px-2.5 text-xs disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>تراجع</span>
              </button>
              <button
                type="button"
                disabled={activeBoxes.length === 0}
                onClick={() => setBoxes((prev) => prev.filter((b) => b.page !== activePage))}
                className="nova-btn-secondary min-h-[36px] px-2.5 text-xs disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>مسح الصفحة</span>
              </button>
              {boxes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBoxes([])}
                  className="nova-btn-secondary min-h-[36px] px-2.5 text-xs text-rose-600 dark:text-rose-400 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>مسح الكل ({boxes.length})</span>
                </button>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            اسحب بالماوس أو اللمس فوق الصفحة لإخفاء أي منطقة فوراً ({boxes.length} منطقة إجمالية). اضغط على × لإزالة مربع محدد.
          </p>

          {/* 4. Interactive Canvas Preview */}
          <div
            ref={previewRef}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button[data-remove-box]')) return;
              const pt = getRelPoint(e);
              setDragStart(pt);
              setDraftBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!dragStart) return;
              const pt = getRelPoint(e);
              setDraftBox({
                x: Math.min(dragStart.x, pt.x),
                y: Math.min(dragStart.y, pt.y),
                w: Math.abs(pt.x - dragStart.x),
                h: Math.abs(pt.y - dragStart.y),
              });
            }}
            onPointerUp={() => {
              if (draftBox && draftBox.w > 0.008 && draftBox.h > 0.008) {
                setBoxes((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    page: activePage,
                    ...draftBox,
                    style: activeStyle,
                    color: redactColor,
                    label: activeStyle === 'solid' && stampLabel.trim() ? stampLabel.trim() : undefined,
                  },
                ]);
              }
              setDragStart(null);
              setDraftBox(null);
            }}
            className="relative max-w-2xl mx-auto border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden select-none touch-none cursor-crosshair bg-white"
          >
            <img src={pagePreview} alt="معاينة الصفحة للطمس" className="w-full block pointer-events-none" />
            {activeBoxes.map((b) => (
              <div
                key={b.id}
                className="absolute group border border-teal-500/70 flex items-center justify-center"
                style={{
                  left: `${b.x * 100}%`,
                  top: `${b.y * 100}%`,
                  width: `${b.w * 100}%`,
                  height: `${b.h * 100}%`,
                  backgroundColor:
                    b.style === 'solid'
                      ? b.color
                      : b.style === 'blur'
                      ? 'rgba(15, 23, 42, 0.16)'
                      : 'rgba(15, 23, 42, 0.28)',
                  backdropFilter:
                    b.style === 'blur'
                      ? 'blur(10px)'
                      : b.style === 'pixelate'
                      ? 'blur(6px) contrast(140%)'
                      : undefined,
                }}
              >
                {b.style === 'solid' && b.label && (
                  <span
                    className="text-[10px] font-bold truncate px-1 pointer-events-none"
                    style={{ color: isLightHex(b.color) ? '#0f172a' : '#ffffff' }}
                  >
                    {b.label}
                  </span>
                )}
                {b.style !== 'solid' && (
                  <span className="text-[9px] font-bold text-white bg-slate-900/60 px-1 rounded pointer-events-none">
                    {b.style === 'blur' ? 'تمويه' : 'بكسلات'}
                  </span>
                )}
                <button
                  type="button"
                  data-remove-box="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setBoxes((prev) => prev.filter((item) => item.id !== b.id));
                  }}
                  aria-label="حذف هذا الطمس"
                  className="absolute -top-2.5 -end-2.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
            {draftBox && (
              <div
                className="absolute border-2 border-dashed border-[#0f766e] pointer-events-none"
                style={{
                  left: `${draftBox.x * 100}%`,
                  top: `${draftBox.y * 100}%`,
                  width: `${draftBox.w * 100}%`,
                  height: `${draftBox.h * 100}%`,
                  backgroundColor:
                    activeStyle === 'solid' ? `${redactColor}aa` : 'rgba(15, 118, 110, 0.25)',
                }}
              />
            )}
          </div>

          {/* 5. Extra Security & Export Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm font-medium">
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={stripMetadata}
                onChange={(e) => setStripMetadata(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>مسح البيانات الوصفية (المؤلف والعنوان)</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={flattenAllPages}
                onChange={(e) => setFlattenAllPages(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>حماية قصوى: تسطيح كل الصفحات كصور</span>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">اسم الملف الناتج</span>
            <input
              value={customFilename}
              onChange={(e) => setCustomFilename(e.target.value)}
              placeholder="nova-redacted"
              className="nova-input text-sm"
            />
          </label>
        </div>
      )}

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || !pagePreview || (boxes.length === 0 && !flattenAllPages && !stripMetadata)}
        onClick={runRedact}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
        <span>تطبيق الطمس الدائم ومعاينة PDF</span>
      </button>
    </div>
  );
}

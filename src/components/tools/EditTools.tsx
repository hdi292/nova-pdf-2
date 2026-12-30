import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import QRCode from 'qrcode';
import { Eraser, Eye, Info, Loader2, PenTool, Plus, QrCode, Trash2 } from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { PageSelector } from '@/src/components/PageSelector';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import {
  baseName,
  canvasToBlob,
  canvasToBytes,
  ensureArabicFontLoaded,
  formatBytes,
  getAdaptiveRenderScale,
  inspectPdfCompressionInfo,
  isJpegFile,
  isPngFile,
  parsePageSelection,
  recompressPdfEmbeddedImages,
  releaseCanvas,
  renderArabicTextToPngBytes,
  SIGNATURE_PRESET_NAMES,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  extractPdfPagesText,
  getPdfPageCount,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';
import { getCachedToolFiles, setCachedToolFiles } from '@/src/lib/fileCache';
import { CommentsPanel } from '@/src/components/tools/CommentsPanel';
import { SignatureStudioPanel } from '@/src/components/tools/SignatureStudioPanel';
import {
  SIGNATURE_STYLE_DEFS,
  type SignaturePenType,
  renderSignatureToPngBytes,
} from '@/src/lib/handwrittenSignatures';

interface CommentItem {
  id: string;
  page: number;
  text: string;
  color: string;
  xPct: number;
  yPct: number;
}

const FONT_OPTIONS = [
  { id: 'amiri', label: 'أميري — نسخ كلاسيكي (Amiri)', css: 'Amiri, serif' },
  { id: 'cairo', label: 'القاهرة — عصري هندسي (Cairo)', css: 'Cairo, sans-serif' },
  { id: 'tajawal', label: 'تجوال — أنيق ومقروء (Tajawal)', css: 'Tajawal, sans-serif' },
  { id: 'almarai', label: 'المراعي — رسمي حديث (Almarai)', css: 'Almarai, sans-serif' },
  { id: 'kufi', label: 'نوتو كوفي — كوفي عريض (Noto Kufi)', css: '"Noto Kufi Arabic", sans-serif' },
  { id: 'reem', label: 'ريم كوفي — كوفي زخرفي (Reem Kufi)', css: '"Reem Kufi", sans-serif' },
  { id: 'ruqaa', label: 'عارف رقعة — خط الرقعة (Aref Ruqaa)', css: '"Aref Ruqaa", serif' },
  { id: 'changa', label: 'تشانغا — عريض بارز (Changa)', css: 'Changa, sans-serif' },
  { id: 'lalezar', label: 'لاليزار — عناوين سميك (Lalezar)', css: 'Lalezar, serif' },
  { id: 'scheherazade', label: 'شهرزاد — نسخ كتابي (Scheherazade)', css: '"Scheherazade New", serif' },
  { id: 'markazi', label: 'مركزي — حديث متزن (Markazi)', css: '"Markazi Text", serif' },
  { id: 'mono', label: 'أحادي — تقني وأرقام (IBM Plex Mono)', css: '"IBM Plex Mono", monospace' },
] as const;

const COLOR_SWATCHES = [
  '#0f766e',
  '#1e3a8a',
  '#b91c1c',
  '#0f172a',
  '#047857',
  '#6d28d9',
  '#b45309',
  '#475569',
];

export function EditTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  const { lang, x } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];
  const { consumeHandoffFile } = useWorkflow();
  const [files, setFilesState] = useState<File[]>(() => getCachedToolFiles(slug));
  const setFiles = (newFiles: File[]) => {
    setFilesState(newFiles);
    setCachedToolFiles(slug, newFiles);
  };
  const [filesB, setFilesB] = useState<File[]>([]);
  const [extraImages, setExtraImages] = useState<File[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [fromPage, setFromPage] = useState(1);
  const [toPage, setToPage] = useState(1);
  const [specific, setSpecific] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Compress options
  const [compressMode, setCompressMode] = useState<'strong' | 'auto' | 'custom'>('strong');
  const [targetKb, setTargetKb] = useState(500);
  const [compressResult, setCompressResult] = useState<{ before: number; after: number } | null>(null);
  const [earlyStopNotice, setEarlyStopNotice] = useState<{
    title: string;
    desc: string;
    pages: number;
    avgPerPage: number;
    origSize: number;
  } | null>(null);

  // Page numbers
  const [numPosition, setNumPosition] = useState<
    'bottom-center' | 'bottom-left' | 'bottom-right' | 'top-center' | 'top-left' | 'top-right'
  >('bottom-center');
  const [numFormat, setNumFormat] = useState<'ar' | 'en' | 'simple'>('ar');
  const [numSize, setNumSize] = useState(14);
  const [numStartFrom, setNumStartFrom] = useState(1);
  const [numSkipFirst, setNumSkipFirst] = useState(false);
  const [numColor, setNumColor] = useState('#1e293b');

  // Watermark & Add Text & Add Image
  const [wmType, setWmType] = useState<'text' | 'image'>('text');
  const [wmFont, setWmFont] = useState<string>('amiri');
  const [wmBold, setWmBold] = useState(true);
  const [wmItalic, setWmItalic] = useState(false);
  const [wmOutline, setWmOutline] = useState(false);
  const [wmFrame, setWmFrame] = useState(false);
  const [wmIncludeDate, setWmIncludeDate] = useState(false);
  const [wmImgWidthPct, setWmImgWidthPct] = useState(36);
  const [wmPageScope, setWmPageScope] = useState<'all' | 'range' | 'skip-first' | 'odd' | 'even'>('all');
  const [wmImgPreviewUrl, setWmImgPreviewUrl] = useState('');
  const [textValue, setTextValue] = useState(slug === 'watermark' ? 'سري — نسخة للمراجعة' : 'نص عربي بخط احترافي');
  const [textColor, setTextColor] = useState('#0f766e');
  const [textSize, setTextSize] = useState(slug === 'watermark' ? 42 : 24);
  const [wmOpacity, setWmOpacity] = useState(0.28);
  const [wmAngle, setWmAngle] = useState(35);
  const [wmPattern, setWmPattern] = useState<'center' | 'tiled' | 'dense' | 'corners' | 'custom'>('center');
  const [textBg, setTextBg] = useState(true);
  const [textBgColor, setTextBgColor] = useState('#fef3c7');
  const [textBorder, setTextBorder] = useState(true);
  const [textBorderColor, setTextBorderColor] = useState('#f59e0b');
  const [textAngle, setTextAngle] = useState(0);
  const [textOpacity, setTextOpacity] = useState(1);
  const [textAlignMode, setTextAlignMode] = useState<'auto' | 'center'>('center');
  const [textIncludeDate, setTextIncludeDate] = useState(false);
  const [posX, setPosX] = useState(50);
  const [posY, setPosY] = useState(50);
  const [imgWidthPct, setImgWidthPct] = useState(30);
  const [imgOpacity, setImgOpacity] = useState(1);
  const [imgScope, setImgScope] = useState<'single' | 'all'>('single');
  const [targetPage, setTargetPage] = useState(1);

  // QR Code (Tool #12 - add-qr-pdf)
  const [qrType, setQrType] = useState<'url' | 'whatsapp' | 'phone' | 'email' | 'wifi' | 'text'>('url');
  const [qrInput, setQrInput] = useState('https://novapdf.app');
  const [qrWifiPass, setQrWifiPass] = useState('');
  const [qrLabel, setQrLabel] = useState('امسح الرمز للتحقق');
  const [qrFgColor, setQrFgColor] = useState('#0f172a');
  const [qrBgColor, setQrBgColor] = useState('#ffffff');
  const [qrSizePct, setQrSizePct] = useState(20);
  const [qrOpacity, setQrOpacity] = useState(1);
  const [qrScope, setQrScope] = useState<'first' | 'last' | 'single' | 'all'>('first');
  const [qrFrame, setQrFrame] = useState(true);
  const [qrIncludeDate, setQrIncludeDate] = useState(false);
  const [qrPreviewUrl, setQrPreviewUrl] = useState('');

  const qrPayload = useMemo(() => {
    const raw = qrInput.trim();
    if (qrType === 'whatsapp') {
      const digits = raw.replace(/[^\d]/g, '');
      return digits ? `https://wa.me/${digits}` : 'https://wa.me/967770862978';
    }
    if (qrType === 'phone') {
      return raw ? `tel:${raw.replace(/\s+/g, '')}` : 'tel:+967770862978';
    }
    if (qrType === 'email') {
      return raw ? `mailto:${raw}` : 'mailto:info@novapdf.app';
    }
    if (qrType === 'wifi') {
      const ssid = (raw || 'Nova-WiFi').replace(/([\\;,:])/g, '\\$1');
      const pass = qrWifiPass.replace(/([\\;,:])/g, '\\$1');
      return pass ? `WIFI:T:WPA;S:${ssid};P:${pass};;` : `WIFI:T:nopass;S:${ssid};;`;
    }
    if (qrType === 'text') {
      return raw || 'Nova PDF Verified Document';
    }
    if (!raw) return 'https://novapdf.app';
    return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  }, [qrType, qrInput, qrWifiPass]);

  // Compare
  const [diffSummary, setDiffSummary] = useState<string[]>([]);
  const [comparePage, setComparePage] = useState(1);

  // Repair
  const [repairMode, setRepairMode] = useState<'rebuild' | 'raster'>('rebuild');

  // Sign
  const [signMode, setSignMode] = useState<'handwritten' | 'draw' | 'name' | 'upload'>('handwritten');
  const [selectedHandSigId, setSelectedHandSigId] = useState<string>(SIGNATURE_STYLE_DEFS[0].id);
  const [handSigPen, setHandSigPen] = useState<SignaturePenType>('qalam');
  const [handSigWeight, setHandSigWeight] = useState<number>(2.6);
  const [handSigFlourish, setHandSigFlourish] = useState<boolean>(true);
  const [handSigTilt, setHandSigTilt] = useState<number>(0);
  const [handSigSeed, setHandSigSeed] = useState<number>(0);
  const [signSearch, setSignSearch] = useState('');
  const [selectedName, setSelectedName] = useState('محمد العلي');
  const [signColor, setSignColor] = useState('#1e3a8a');
  const [signScope, setSignScope] = useState<'single' | 'last' | 'all'>('single');
  const [signIncludeDate, setSignIncludeDate] = useState(false);
  const [sigImgFiles, setSigImgFiles] = useState<File[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  // Comments
  const [commentText, setCommentText] = useState('');
  const [commentColor, setCommentColor] = useState('#fef3c7');
  const [commentX, setCommentX] = useState(15);
  const [commentY, setCommentY] = useState(20);
  const [comments, setComments] = useState<CommentItem[]>([]);

  // Header & Footer
  const [hfTopRight, setHfTopRight] = useState('');
  const [hfTopCenter, setHfTopCenter] = useState('');
  const [hfTopLeft, setHfTopLeft] = useState('');
  const [hfBotRight, setHfBotRight] = useState('');
  const [hfBotCenter, setHfBotCenter] = useState('{page} / {total}');
  const [hfBotLeft, setHfBotLeft] = useState('{date}');
  const [hfSize, setHfSize] = useState(11);
  const [hfColor, setHfColor] = useState('#334155');
  const [hfDivider, setHfDivider] = useState(true);
  const [hfSkipFirst, setHfSkipFirst] = useState(false);

  const filteredNames = useMemo(() => {
    const q = signSearch.trim();
    if (!q) return SIGNATURE_PRESET_NAMES.slice(0, 60);
    return SIGNATURE_PRESET_NAMES.filter((n) => n.includes(q)).slice(0, 80);
  }, [signSearch]);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة وجاهز للتعديل.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    setError('');
    setSuccess('');
    setDiffSummary([]);
    setCompressResult(null);
    setEarlyStopNotice(null);
    if (!files[0]) {
      setTotalPages(0);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const count = await getPdfPageCount(files[0]);
        if (cancelled) return;
        setTotalPages(count);
        setFromPage(1);
        setToPage(count);
        setTargetPage(1);
      } catch {
        if (!cancelled) setError('تعذر قراءة ملف PDF.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files, slug]);

  useEffect(() => {
    if (!extraImages[0]) {
      setWmImgPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(extraImages[0]);
    setWmImgPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [extraImages]);

  useEffect(() => {
    if (slug !== 'add-qr-pdf') return;
    let cancelled = false;
    QRCode.toDataURL(qrPayload, {
      width: 280,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: qrFgColor, light: qrBgColor },
    })
      .then((url) => {
        if (!cancelled) setQrPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrPreviewUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [slug, qrPayload, qrFgColor, qrBgColor]);

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    ctx.strokeStyle = signColor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    ctx.lineTo(x, y);
    ctx.stroke();
    if (!hasDrawn) setHasDrawn(true);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const renderCompressedPageJpg = async (
    pdfJsDoc: Awaited<ReturnType<typeof loadPdfJsDocument>>,
    pageNum: number,
    scale: number,
    quality: number,
    grayscale: boolean,
    contrastPct: number
  ): Promise<{ jpg: Uint8Array; width: number; height: number }> => {
    const origPage = await pdfJsDoc.getPage(pageNum);
    const origVp = origPage.getViewport({ scale: 1 });
    const raw = await renderPageToCanvas(pdfJsDoc, pageNum, scale);
    let outCanvas = raw;

    if (grayscale) {
      const grayCanvas = document.createElement('canvas');
      grayCanvas.width = raw.width;
      grayCanvas.height = raw.height;
      const gCtx = grayCanvas.getContext('2d');
      if (gCtx && typeof gCtx.filter === 'string') {
        gCtx.fillStyle = '#ffffff';
        gCtx.fillRect(0, 0, grayCanvas.width, grayCanvas.height);
        gCtx.filter = `grayscale(100%) contrast(${contrastPct}%)`;
        gCtx.drawImage(raw, 0, 0);
        gCtx.filter = 'none';
        releaseCanvas(raw);
        outCanvas = grayCanvas;
      } else {
        releaseCanvas(grayCanvas);
        const ctx = raw.getContext('2d');
        if (ctx) {
          const factor = Math.max(0.6, Math.min(2.4, contrastPct / 100));
          const imgData = ctx.getImageData(0, 0, raw.width, raw.height);
          const d = imgData.data;
          for (let p = 0; p < d.length; p += 4) {
            const lum = (77 * d[p] + 150 * d[p + 1] + 29 * d[p + 2]) >> 8;
            const adj = Math.max(0, Math.min(255, ((lum - 128) * factor + 128) | 0));
            d[p] = adj;
            d[p + 1] = adj;
            d[p + 2] = adj;
          }
          ctx.putImageData(imgData, 0, 0);
        }
      }
    }

    const jpg = await canvasToBytes(outCanvas, 'image/jpeg', quality);
    releaseCanvas(outCanvas);
    return { jpg, width: origVp.width, height: origVp.height };
  };

  const compressSinglePdf = async (
    file: File,
    onStepProgress: (pct: number) => void
  ): Promise<{
    outFilename: string;
    origSize: number;
    bestBytes: Uint8Array;
    bestMethod: 'original' | 'lossless' | 'images' | 'raster' | 'strong-gray';
    pageCount: number;
    savedBytes: number;
    pctRounded: number;
  }> => {
    const outFilename = `${baseName(file.name).replace(/(-compressed)+$/i, '') || 'document'}-compressed.pdf`;
    const origBytes = new Uint8Array(await file.arrayBuffer());
    const customTargetBytes = Math.max(30, targetKb) * 1024;
    const goalBytes =
      compressMode === 'strong'
        ? Math.max(20_480, Math.floor(origBytes.byteLength * 0.30))
        : compressMode === 'custom'
        ? customTargetBytes
        : Math.max(20_480, Math.floor(origBytes.byteLength * 0.55));

    let bestBytes: Uint8Array = origBytes;
    let bestMethod: 'original' | 'lossless' | 'images' | 'raster' | 'strong-gray' = 'original';
    let pageCount = Math.max(1, totalPages || 1);

    try {
      const srcDoc = await PDFDocument.load(origBytes, { ignoreEncryption: true });
      const info = inspectPdfCompressionInfo(srcDoc);
      pageCount = Math.max(1, info.totalPages || pageCount);

      const cleanVec = await PDFDocument.create();
      const copied = await cleanVec.copyPages(srcDoc, srcDoc.getPageIndices());
      copied.forEach((p) => cleanVec.addPage(p));
      const vecBytes = await cleanVec.save({ useObjectStreams: true });
      if (vecBytes.byteLength < bestBytes.byteLength) {
        bestBytes = vecBytes;
        bestMethod = 'lossless';
      }

      if (info.compressibleJpegRefs.length > 0) {
        const isStrongOrTight =
          compressMode === 'strong' ||
          (compressMode === 'custom' && customTargetBytes < origBytes.byteLength * 0.45);
        const imgOpts = isStrongOrTight
          ? { maxDim: 980, quality: 0.42, grayscale: false, minRatio: 0.96 }
          : { maxDim: 1320, quality: 0.65, grayscale: false, minRatio: 0.92 };

        const imgPass = await recompressPdfEmbeddedImages(
          srcDoc,
          info.compressibleJpegRefs,
          {
            ...imgOpts,
            onProgress: (pct) => onStepProgress(6 + Math.round(pct * 0.16)),
          }
        );

        if (imgPass.replacedCount > 0) {
          const streamBytes = await srcDoc.save({ useObjectStreams: true });
          if (streamBytes.byteLength < bestBytes.byteLength) {
            bestBytes = streamBytes;
            bestMethod = 'images';
          }
        }
      }
    } catch {
      // Proceed to Stage 3 adaptive raster compression
    }

    const stage2SavedPct =
      ((origBytes.byteLength - bestBytes.byteLength) / Math.max(1, origBytes.byteLength)) * 100;
    const stage2MetGoal =
      (compressMode === 'auto' && stage2SavedPct >= 20) ||
      (compressMode === 'strong' && stage2SavedPct >= 68) ||
      (compressMode === 'custom' && bestBytes.byteLength <= customTargetBytes * 1.08);

    if (stage2MetGoal && bestBytes.byteLength < origBytes.byteLength) {
      const savedBytes = origBytes.byteLength - bestBytes.byteLength;
      return {
        outFilename,
        origSize: origBytes.byteLength,
        bestBytes,
        bestMethod,
        pageCount,
        savedBytes,
        pctRounded: Math.max(1, Math.round(stage2SavedPct)),
      };
    }

    onStepProgress(24);
    const pdfJsDoc = await loadPdfJsDocument(origBytes);
    try {
      const count = Math.max(1, pdfJsDoc.numPages);
      pageCount = count;

      const ladder: {
        scale: number;
        quality: number;
        grayscale: boolean;
        contrast: number;
      }[] =
        compressMode === 'auto'
          ? [
              { scale: 1.25, quality: 0.62, grayscale: false, contrast: 100 },
              { scale: 1.0, quality: 0.48, grayscale: false, contrast: 100 },
              { scale: 0.85, quality: 0.38, grayscale: false, contrast: 100 },
              { scale: 0.72, quality: 0.32, grayscale: true, contrast: 122 },
            ]
          : [
              { scale: 1.15, quality: 0.52, grayscale: false, contrast: 100 },
              { scale: 0.92, quality: 0.42, grayscale: false, contrast: 100 },
              { scale: 0.78, quality: 0.34, grayscale: false, contrast: 100 },
              { scale: 0.72, quality: 0.32, grayscale: true, contrast: 124 },
              { scale: 0.60, quality: 0.28, grayscale: true, contrast: 128 },
              { scale: 0.50, quality: 0.23, grayscale: true, contrast: 134 },
              { scale: 0.42, quality: 0.19, grayscale: true, contrast: 140 },
              { scale: 0.36, quality: 0.16, grayscale: true, contrast: 145 },
            ];

      const sampleSet = Array.from(
        new Set([1, Math.max(1, Math.ceil(count / 2)), count])
      );
      const perPageOverhead = 1150;
      let chosen = ladder[ladder.length - 1];

      for (let r = 0; r < ladder.length; r++) {
        const rung = ladder[r];
        let sampleBytes = 0;
        for (const sp of sampleSet) {
          const res = await renderCompressedPageJpg(
            pdfJsDoc,
            sp,
            rung.scale,
            rung.quality,
            rung.grayscale,
            rung.contrast
          );
          sampleBytes += res.jpg.byteLength;
        }
        const avgSample = sampleBytes / sampleSet.length;
        const estimatedTotal = avgSample * count + perPageOverhead * count;
        if (estimatedTotal <= goalBytes * 0.96) {
          chosen = rung;
          break;
        }
      }

      const outDoc = await PDFDocument.create();
      for (let i = 1; i <= count; i++) {
        const res = await renderCompressedPageJpg(
          pdfJsDoc,
          i,
          chosen.scale,
          chosen.quality,
          chosen.grayscale,
          chosen.contrast
        );
        const img = await outDoc.embedJpg(res.jpg);
        const p = outDoc.addPage([res.width, res.height]);
        p.drawImage(img, { x: 0, y: 0, width: res.width, height: res.height });

        if (i % 2 === 0 || i === count) {
          onStepProgress(Math.round(28 + (i / count) * 68));
          await yieldToMain();
        }
      }

      const candidate = await outDoc.save({ useObjectStreams: true });
      if (candidate.byteLength < bestBytes.byteLength) {
        bestBytes = candidate;
        bestMethod = chosen.grayscale ? 'strong-gray' : 'raster';
      }
    } finally {
      await destroyPdfJsDocument(pdfJsDoc);
    }

    const savedBytes = origBytes.byteLength - bestBytes.byteLength;
    const pctRounded =
      origBytes.byteLength > 0 && savedBytes > 0
        ? Math.max(1, Math.min(99, Math.round((savedBytes / origBytes.byteLength) * 100)))
        : 0;

    return {
      outFilename,
      origSize: origBytes.byteLength,
      bestBytes,
      bestMethod,
      pageCount,
      savedBytes,
      pctRounded,
    };
  };

  const runCompress = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    setEarlyStopNotice(null);
    setCompressResult(null);
    onPreview(null);
    setProgress(4);
    setProgressLabel('');

    try {
      if (files.length === 1) {
        const res = await compressSinglePdf(files[0], (p) => setProgress(p));
        if (res.savedBytes <= 0) {
          setEarlyStopNotice({
            title: x.compressEarlyTitle,
            desc: x.compressEarlyDesc
              .replace('{avg}', formatBytes(Math.round(res.origSize / Math.max(1, res.pageCount))))
              .replace('{pages}', String(res.pageCount))
              .replace('{size}', formatBytes(res.origSize)),
            pages: res.pageCount,
            avgPerPage: Math.round(res.origSize / Math.max(1, res.pageCount)),
            origSize: res.origSize,
          });
          setProgress(100);
          return;
        }

        const summaryNote =
          res.bestMethod === 'images'
            ? x.compressSummaryImages
            : res.bestMethod === 'strong-gray'
            ? lang === 'ar'
              ? 'ضغط قوي ذكي (أبيض وأسود واضح)'
              : 'Strong smart compression (crisp grayscale)'
            : x.compressSummarySmart;

        setCompressResult({ before: res.origSize, after: res.bestBytes.byteLength });
        setProgress(100);
        onPreview({
          kind: 'pdf',
          filename: res.outFilename,
          bytes: res.bestBytes,
          mime: 'application/pdf',
          originalSize: res.origSize,
          summaryNote,
        });
        setSuccess(
          x.compressSuccessSaved
            .replace('{pct}', String(res.pctRounded))
            .replace('{before}', formatBytes(res.origSize))
            .replace('{after}', formatBytes(res.bestBytes.byteLength))
        );
        return;
      }

      const zip = new JSZip();
      const entries: { name: string; bytes: Uint8Array; mime: string }[] = [];
      let totalBefore = 0;
      let totalAfter = 0;

      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        setProgressLabel(
          lang === 'ar'
            ? `ضغط ملف ${idx + 1} من ${files.length}: ${file.name}`
            : `Compressing ${idx + 1} of ${files.length}: ${file.name}`
        );
        const res = await compressSinglePdf(file, (subPct) => {
          const overall = ((idx + subPct / 100) / files.length) * 95;
          setProgress(Math.round(overall));
        });
        totalBefore += res.origSize;
        totalAfter += res.bestBytes.byteLength;
        zip.file(res.outFilename, res.bestBytes);
        entries.push({ name: res.outFilename, bytes: res.bestBytes, mime: 'application/pdf' });
        await yieldToMain();
      }

      const zipBytes = await zip.generateAsync({ type: 'uint8array' });
      const totalSavedPct =
        totalBefore > totalAfter
          ? Math.max(1, Math.round(((totalBefore - totalAfter) / totalBefore) * 100))
          : 0;
      setCompressResult({ before: totalBefore, after: totalAfter });
      setProgress(100);
      onPreview({
        kind: 'zip',
        filename: `nova-compressed-${files.length}-files.zip`,
        bytes: zipBytes,
        mime: 'application/zip',
        originalSize: totalBefore,
        summaryNote:
          lang === 'ar'
            ? `ضغط دفعة من ${files.length} ملفات (توفير ${totalSavedPct}%)`
            : `Batch compressed ${files.length} PDFs (${totalSavedPct}% saved)`,
        zipEntries: entries,
      });
      setSuccess(
        lang === 'ar'
          ? `تم ضغط ${files.length} ملفات دفعة واحدة (إجمالي قبل: ${formatBytes(totalBefore)} ← بعد: ${formatBytes(totalAfter)}) — يمكنك معاينة كل ملف أدناه قبل التحميل.`
          : `Compressed ${files.length} PDFs in batch (${formatBytes(totalBefore)} → ${formatBytes(totalAfter)}).`
      );
    } catch {
      setError('تعذر ضغط الملف. تأكد من أنه غير تالف.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const runPageNumbers = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(0);
    try {
      const doc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const pages = doc.getPages();
      const startNum = Math.max(1, Math.round(numStartFrom || 1));
      const cleanHex = numColor.replace('#', '');
      const hexInt = parseInt(/^[0-9a-fA-F]{6}$/.test(cleanHex) ? cleanHex : '1e293b', 16);
      const fontColor = rgb(((hexInt >> 16) & 255) / 255, ((hexInt >> 8) & 255) / 255, (hexInt & 255) / 255);
      const displayTotal = startNum + pages.length - 1;

      if (numFormat === 'simple') {
        const font = await doc.embedFont(StandardFonts.Helvetica);
        for (let i = 0; i < pages.length; i++) {
          if (numSkipFirst && i === 0) continue;
          const label = `${startNum + i} / ${displayTotal}`;
          const textW = font.widthOfTextAtSize(label, numSize);
          const p = pages[i];
          const { width, height } = p.getSize();
          const y = numPosition.startsWith('top') ? height - numSize - 18 : 20;
          const xPos = numPosition.endsWith('left')
            ? 24
            : numPosition.endsWith('right')
            ? width - textW - 24
            : (width - textW) / 2;
          p.drawText(label, { x: xPos, y, size: numSize, font, color: fontColor });
          if (i % 25 === 0) {
            setProgress(Math.round(((i + 1) / pages.length) * 100));
            await yieldToMain();
          }
        }
      } else {
        const batchSize = 4;
        const indicesToRender = pages
          .map((_, idx) => idx)
          .filter((idx) => !(numSkipFirst && idx === 0));
        for (let start = 0; start < indicesToRender.length; start += batchSize) {
          const end = Math.min(indicesToRender.length, start + batchSize);
          const batchIndices = indicesToRender.slice(start, end);
          const renderedBatch = await Promise.all(
            batchIndices.map((idx) => {
              const displayNum = startNum + idx;
              const label =
                numFormat === 'ar'
                  ? `صفحة ${displayNum} من ${displayTotal}`
                  : `Page ${displayNum} of ${displayTotal}`;
              return renderArabicTextToPngBytes({
                text: label,
                fontSize: numSize * 1.4,
                color: numColor,
                paddingX: 10,
                paddingY: 4,
                scale: 2.0,
              });
            })
          );
          for (let k = 0; k < batchIndices.length; k++) {
            const p = pages[batchIndices[k]];
            const rendered = renderedBatch[k];
            const img = await doc.embedPng(rendered.bytes);
            const { width, height } = p.getSize();
            const drawW = rendered.width * 0.65;
            const drawH = rendered.height * 0.65;
            const y = numPosition.startsWith('top') ? height - drawH - 18 : 18;
            const xPos = numPosition.endsWith('left')
              ? 24
              : numPosition.endsWith('right')
              ? width - drawW - 24
              : (width - drawW) / 2;
            p.drawImage(img, { x: xPos, y, width: drawW, height: drawH });
          }
          setProgress(Math.round((end / Math.max(1, indicesToRender.length)) * 100));
          await yieldToMain();
        }
      }

      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-numbered.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: 'ترقيم الصفحات',
      });
      setSuccess('تم ترقيم جميع الصفحات. راجع الموضع والحجم في المعاينة بالأسفل قبل التحميل.');
    } catch {
      setError('حدث خطأ أثناء ترقيم الصفحات.');
    } finally {
      setLoading(false);
    }
  };

  const activeFontDef = useMemo(
    () => FONT_OPTIONS.find((item) => item.id === wmFont) || FONT_OPTIONS[0],
    [wmFont]
  );

  const runWatermark = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    if (wmType === 'text' && !textValue.trim()) return setError('اكتب نص العلامة المائية أولاً.');
    if (wmType === 'image' && !extraImages[0]) return setError('يرجى اختيار صورة أو شعار للعلامة المائية.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(0);
    try {
      const doc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const total = doc.getPageCount();
      let targetIndices: number[] = [];
      if (wmPageScope === 'range') {
        targetIndices = parsePageSelection(total, fromPage, toPage, specific);
      } else if (wmPageScope === 'skip-first') {
        for (let i = 2; i <= total; i++) targetIndices.push(i);
        if (targetIndices.length === 0) targetIndices = [1];
      } else if (wmPageScope === 'odd') {
        for (let i = 1; i <= total; i += 2) targetIndices.push(i);
      } else if (wmPageScope === 'even') {
        for (let i = 2; i <= total; i += 2) targetIndices.push(i);
        if (targetIndices.length === 0) targetIndices = [1];
      } else {
        for (let i = 1; i <= total; i++) targetIndices.push(i);
      }

      let wmImg: Awaited<ReturnType<typeof doc.embedPng>>;
      let naturalW = 240;
      let naturalH = 120;

      if (wmType === 'image') {
        const imgFile = extraImages[0];
        const imgBytes = new Uint8Array(await imgFile.arrayBuffer());
        if (isPngFile(imgFile)) {
          wmImg = await doc.embedPng(imgBytes);
        } else if (isJpegFile(imgFile)) {
          wmImg = await doc.embedJpg(imgBytes);
        } else {
          const objUrl = URL.createObjectURL(imgFile);
          try {
            const loaded = await new Promise<HTMLImageElement>((resolve, reject) => {
              const el = new Image();
              el.onload = () => resolve(el);
              el.onerror = reject;
              el.src = objUrl;
            });
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, loaded.naturalWidth || loaded.width);
            cv.height = Math.max(1, loaded.naturalHeight || loaded.height);
            cv.getContext('2d')!.drawImage(loaded, 0, 0);
            const pngBytes = await canvasToBytes(cv, 'image/png');
            releaseCanvas(cv);
            wmImg = await doc.embedPng(pngBytes);
          } finally {
            URL.revokeObjectURL(objUrl);
          }
        }
        naturalW = Math.max(1, wmImg.width);
        naturalH = Math.max(1, wmImg.height);
      } else {
        const today = new Date().toISOString().slice(0, 10);
        const fullText = wmIncludeDate ? `${textValue.trim()}\n${today}` : textValue.trim();
        const wm = await renderArabicTextToPngBytes({
          text: fullText,
          fontSize: textSize,
          color: textColor,
          fontFamily: activeFontDef.css,
          bold: wmBold,
          italic: wmItalic,
          strokeColor: wmOutline ? '#ffffff' : undefined,
          strokeWidth: wmOutline ? Math.max(2, Math.round(textSize * 0.08)) : 0,
          backgroundColor: wmFrame ? 'rgba(255,255,255,0.68)' : undefined,
          borderColor: wmFrame ? textColor : undefined,
          textAlign: 'center',
          paddingX: wmFrame ? 28 : 20,
          paddingY: wmFrame ? 18 : 14,
          maxWidth: 920,
          scale: 2.5,
        });
        wmImg = await doc.embedPng(wm.bytes);
        naturalW = wm.width;
        naturalH = wm.height;
      }

      const pages = doc.getPages();
      const rad = (wmAngle * Math.PI) / 180;
      const drawAtCenter = (
        p: (typeof pages)[number],
        cxRatio: number,
        cyRatio: number,
        drawW: number
      ) => {
        const { width, height } = p.getSize();
        const drawH = (naturalH / Math.max(1, naturalW)) * drawW;
        const tx = width * cxRatio - ((drawW / 2) * Math.cos(rad) - (drawH / 2) * Math.sin(rad));
        const ty = height * cyRatio - ((drawW / 2) * Math.sin(rad) + (drawH / 2) * Math.cos(rad));
        p.drawImage(wmImg, {
          x: tx,
          y: ty,
          width: drawW,
          height: drawH,
          opacity: wmOpacity,
          rotate: degrees(wmAngle),
        });
      };

      for (let idx = 0; idx < targetIndices.length; idx++) {
        const p = pages[targetIndices[idx] - 1];
        if (!p) continue;
        const { width } = p.getSize();
        const singleW =
          wmType === 'image'
            ? (width * wmImgWidthPct) / 100
            : Math.min(width * 0.78, naturalW);

        if (wmPattern === 'tiled') {
          const tileW = wmType === 'image' ? Math.min(width * 0.34, singleW * 0.72) : Math.min(width * 0.36, naturalW * 0.72);
          for (const cy of [0.2, 0.5, 0.8]) {
            for (const cx of [0.27, 0.73]) {
              drawAtCenter(p, cx, cy, tileW);
            }
          }
        } else if (wmPattern === 'dense') {
          const tileW = wmType === 'image' ? Math.min(width * 0.25, singleW * 0.55) : Math.min(width * 0.28, naturalW * 0.55);
          for (const cy of [0.16, 0.39, 0.62, 0.85]) {
            for (const cx of [0.2, 0.5, 0.8]) {
              drawAtCenter(p, cx, cy, tileW);
            }
          }
        } else if (wmPattern === 'corners') {
          const cornerW = wmType === 'image' ? Math.min(width * 0.24, singleW * 0.65) : Math.min(width * 0.3, naturalW * 0.6);
          for (const [cx, cy] of [
            [0.18, 0.86],
            [0.82, 0.86],
            [0.18, 0.14],
            [0.82, 0.14],
          ]) {
            drawAtCenter(p, cx, cy, cornerW);
          }
        } else if (wmPattern === 'custom') {
          drawAtCenter(p, posX / 100, (100 - posY) / 100, singleW);
        } else {
          drawAtCenter(p, 0.5, 0.5, singleW);
        }

        if (idx % 12 === 0 || idx === targetIndices.length - 1) {
          setProgress(Math.round(((idx + 1) / targetIndices.length) * 100));
          await yieldToMain();
        }
      }

      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-watermarked.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote:
          wmType === 'image'
            ? `علامة مائية بصورة (${targetIndices.length} صفحة)`
            : `علامة مائية نصية · ${activeFontDef.label.split('—')[0].trim()} (${targetIndices.length} صفحة)`,
      });
      setSuccess('تم تطبيق العلامة المائية — راجع النتيجة بالأسفل ويمكنك تعديل الخط أو اللون أو النمط وإعادة التطبيق.');
    } catch {
      setError('تعذر إضافة العلامة المائية.');
    } finally {
      setLoading(false);
    }
  };

  const runAddText = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    if (!textValue.trim()) return setError('أدخل النص المطلوب إضافته.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const doc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const selected = parsePageSelection(doc.getPageCount(), fromPage, toPage, specific);
      const today = new Date().toISOString().slice(0, 10);
      const finalText = textIncludeDate ? `${textValue.trim()}\n${today}` : textValue.trim();
      const rendered = await renderArabicTextToPngBytes({
        text: finalText,
        fontSize: textSize,
        color: textColor,
        fontFamily: activeFontDef.css,
        bold: wmBold,
        italic: wmItalic,
        strokeColor: wmOutline ? '#ffffff' : undefined,
        strokeWidth: wmOutline ? Math.max(2, Math.round(textSize * 0.08)) : 0,
        textAlign: textAlignMode,
        backgroundColor: textBg ? textBgColor : undefined,
        borderColor: textBg && textBorder ? textBorderColor : undefined,
        paddingX: textBg ? 18 : 8,
        paddingY: textBg ? 10 : 6,
        maxWidth: 920,
        scale: 2.5,
      });
      const img = await doc.embedPng(rendered.bytes);
      const rad = (textAngle * Math.PI) / 180;
      for (const pNum of selected) {
        const p = doc.getPage(pNum - 1);
        const { width, height } = p.getSize();
        const drawW = Math.min(width * 0.88, rendered.width * 0.82);
        const drawH = (rendered.height / Math.max(1, rendered.width)) * drawW;
        const cx = (posX / 100) * width;
        const cy = ((100 - posY) / 100) * height;
        const tx = cx - ((drawW / 2) * Math.cos(rad) - (drawH / 2) * Math.sin(rad));
        const ty = cy - ((drawW / 2) * Math.sin(rad) + (drawH / 2) * Math.cos(rad));
        p.drawImage(img, {
          x: tx,
          y: ty,
          width: drawW,
          height: drawH,
          opacity: textOpacity,
          rotate: degrees(textAngle),
        });
      }
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-text.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `إضافة نص · ${activeFontDef.label.split('—')[0].trim()} (${selected.length} صفحة)`,
      });
      setSuccess('تم إدراج النص بالتنسيق والخلفية المحددة — عاينه بالأسفل ويمكنك التعديل وإعادة التطبيق.');
    } catch {
      setError('تعذر إضافة النص.');
    } finally {
      setLoading(false);
    }
  };

  const runAddImage = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    if (!extraImages[0]) return setError('يرجى اختيار صورة الشعار أو الختم.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const [doc, imgRaw] = await Promise.all([
        PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true }),
        extraImages[0].arrayBuffer().then((b) => new Uint8Array(b)),
      ]);
      const isPng = isPngFile(extraImages[0]);
      const isJpg = isJpegFile(extraImages[0]);
      let img;
      if (isPng) {
        img = await doc.embedPng(imgRaw);
      } else if (isJpg) {
        img = await doc.embedJpg(imgRaw);
      } else {
        const objUrl = URL.createObjectURL(extraImages[0]);
        try {
          const el = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error('تعذرت قراءة الصورة.'));
            i.src = objUrl;
          });
          const c = document.createElement('canvas');
          c.width = el.naturalWidth;
          c.height = el.naturalHeight;
          c.getContext('2d')!.drawImage(el, 0, 0);
          const pngBytes = await canvasToBytes(c, 'image/png');
          releaseCanvas(c);
          img = await doc.embedPng(pngBytes);
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      }
      const total = doc.getPageCount();
      const targetIndices =
        imgScope === 'all'
          ? Array.from({ length: total }, (_, idx) => idx)
          : [Math.min(total, Math.max(1, targetPage)) - 1];
      for (const pageIdx of targetIndices) {
        const p = doc.getPage(pageIdx);
        const { width, height } = p.getSize();
        const drawW = (imgWidthPct / 100) * width;
        const drawH = (img.height / img.width) * drawW;
        p.drawImage(img, {
          x: (posX / 100) * Math.max(0, width - drawW),
          y: ((100 - posY) / 100) * Math.max(0, height - drawH),
          width: drawW,
          height: drawH,
          opacity: imgOpacity,
        });
      }
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-with-image.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: imgScope === 'all' ? `${total} صفحة` : `إدراج صورة في ص ${targetPage}`,
      });
      setSuccess('تم إدراج الصورة — راجع مكانها وحجمها في المعاينة بالأسفل.');
    } catch {
      setError('تعذر إدراج الصورة. جرّب صيغة PNG أو JPG.');
    } finally {
      setLoading(false);
    }
  };

  const runAddQr = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    if (!qrInput.trim()) return setError('يرجى إدخال البيانات أو الرابط المطلوب تحويله إلى رمز QR.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(15);
    try {
      const doc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const total = doc.getPageCount();
      await ensureArabicFontLoaded('Cairo');

      const qrCanvas = document.createElement('canvas');
      await QRCode.toCanvas(qrCanvas, qrPayload, {
        width: 520,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: { dark: qrFgColor, light: qrBgColor },
      });

      const labelText = qrLabel.trim();
      const dateStr = qrIncludeDate ? new Date().toLocaleDateString('ar-EG') : '';
      const hasCaption = Boolean(labelText || dateStr);

      const pad = qrFrame ? 28 : 8;
      const captionH = hasCaption ? (labelText && dateStr ? 96 : 64) : 0;
      const cardW = qrCanvas.width + pad * 2;
      const cardH = qrCanvas.height + pad * 2 + captionH;

      const cardCanvas = document.createElement('canvas');
      cardCanvas.width = cardW;
      cardCanvas.height = cardH;
      const ctx = cardCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const radius = 28;
      const roundRectPath = (x: number, y: number, w: number, h: number, r: number) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
      };

      ctx.clearRect(0, 0, cardW, cardH);
      roundRectPath(2, 2, cardW - 4, cardH - 4, qrFrame ? radius : 10);
      ctx.fillStyle = qrBgColor;
      ctx.fill();

      if (qrFrame) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = qrFgColor;
        ctx.stroke();
      }

      ctx.drawImage(qrCanvas, pad, pad);

      if (hasCaption) {
        ctx.fillStyle = qrFgColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const centerX = cardW / 2;
        if (labelText) {
          ctx.font = 'bold 34px Cairo, sans-serif';
          ctx.fillText(labelText, centerX, pad + qrCanvas.height + (dateStr ? 34 : 40), cardW - 36);
        }
        if (dateStr) {
          ctx.font = '600 24px Cairo, sans-serif';
          ctx.globalAlpha = 0.78;
          ctx.fillText(dateStr, centerX, pad + qrCanvas.height + (labelText ? 74 : 38), cardW - 36);
          ctx.globalAlpha = 1;
        }
      }

      const pngBytes = await canvasToBytes(cardCanvas, 'image/png');
      releaseCanvas(qrCanvas);
      releaseCanvas(cardCanvas);

      const embeddedQr = await doc.embedPng(pngBytes);
      setProgress(65);

      const targetIndices =
        qrScope === 'all'
          ? Array.from({ length: total }, (_, i) => i)
          : qrScope === 'last'
          ? [Math.max(0, total - 1)]
          : qrScope === 'single'
          ? [Math.min(Math.max(1, targetPage), total) - 1]
          : [0];

      for (const pageIdx of targetIndices) {
        const p = doc.getPage(pageIdx);
        const { width, height } = p.getSize();
        const drawW = (qrSizePct / 100) * width;
        const drawH = (embeddedQr.height / embeddedQr.width) * drawW;
        p.drawImage(embeddedQr, {
          x: (posX / 100) * Math.max(0, width - drawW),
          y: ((100 - posY) / 100) * Math.max(0, height - drawH),
          width: drawW,
          height: drawH,
          opacity: qrOpacity,
        });
      }

      setProgress(95);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-qr.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote:
          qrScope === 'all'
            ? `رمز QR على ${total} صفحة`
            : `رمز QR في ص ${targetIndices[0] + 1}`,
      });
      setSuccess('تم إضافة رمز QR بنجاح — راجع موقعه وحجمه في المعاينة بالأسفل.');
    } catch {
      setError('تعذر إنشاء أو إدراج رمز QR. تأكد من سلامة الملف والمحتوى.');
    } finally {
      setLoading(false);
    }
  };

  const runCompare = async () => {
    if (!files[0] || !filesB[0]) return setError('ارفع الملف الأصلي (أ) والملف المعدّل (ب) معاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    try {
      const [bufA, bufB] = await Promise.all([
        files[0].arrayBuffer(),
        filesB[0].arrayBuffer(),
      ]);
      const [pagesA, pagesB] = await Promise.all([
        extractPdfPagesText(bufA),
        extractPdfPagesText(bufB),
      ]);
      const maxP = Math.max(pagesA.length, pagesB.length);
      const report: string[] = [];
      let changedCount = 0;

      for (let i = 0; i < maxP; i++) {
        const tA = (pagesA[i]?.text || '').trim();
        const tB = (pagesB[i]?.text || '').trim();
        if (tA === tB) {
          report.push(`صفحة ${i + 1}: متطابقة تماماً.`);
        } else {
          changedCount++;
          const diffLen = Math.abs(tA.length - tB.length);
          report.push(`صفحة ${i + 1}: يوجد اختلاف (فارق ${diffLen} حرفاً).`);
        }
      }
      setDiffSummary(report);
      setProgress(60);

      await ensureArabicFontLoaded();
      const [docA, docB] = await Promise.all([
        loadPdfJsDocument(bufA),
        loadPdfJsDocument(bufB),
      ]);
      let diffBytes = new Uint8Array();
      let imgUrl = '';
      try {
        const diffPageNum = Math.min(Math.min(docA.numPages, docB.numPages), Math.max(1, Math.round(comparePage || 1)));
        const [cA, cB] = await Promise.all([
          renderPageToCanvas(docA, diffPageNum, 1.8),
          renderPageToCanvas(docB, diffPageNum, 1.8),
        ]);
        const w = Math.max(cA.width, cB.width);
        const h = Math.max(cA.height, cB.height);
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = w * 2 + 24;
        diffCanvas.height = h + 64;
        const ctx = diffCanvas.getContext('2d')!;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, diffCanvas.width, diffCanvas.height);
        ctx.drawImage(cA, 0, 48);
        ctx.drawImage(cB, w + 24, 48);

        const dA = cA.getContext('2d')!.getImageData(0, 0, cA.width, cA.height).data;
        const dB = cB.getContext('2d')!.getImageData(0, 0, cB.width, cB.height).data;
        ctx.fillStyle = 'rgba(220, 38, 38, 0.35)';
        const minW = Math.min(cA.width, cB.width);
        const minH = Math.min(cA.height, cB.height);
        for (let y = 0; y < minH; y += 6) {
          for (let x = 0; x < minW; x += 6) {
            const iA = (y * cA.width + x) * 4;
            const iB = (y * cB.width + x) * 4;
            const delta = Math.abs(dA[iA] - dB[iB]) + Math.abs(dA[iA + 1] - dB[iB + 1]) + Math.abs(dA[iA + 2] - dB[iB + 2]);
            if (delta > 65) {
              ctx.fillRect(w + 24 + x, 48 + y, 6, 6);
            }
          }
        }

        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 22px Cairo, sans-serif';
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.fillText('الملف الأصلي (أ)', w - 16, 30);
        ctx.fillText('الملف المعدّل مع تظليل الفروقات (ب)', diffCanvas.width - 16, 30);

        const blob = await canvasToBlob(diffCanvas, 'image/png');
        diffBytes = new Uint8Array(await blob.arrayBuffer());
        imgUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(blob);
        });
        releaseCanvas(cA);
        releaseCanvas(cB);
        releaseCanvas(diffCanvas);
      } finally {
        await Promise.all([
          destroyPdfJsDocument(docA),
          destroyPdfJsDocument(docB),
        ]);
      }
      setProgress(100);
      onPreview({
        kind: 'image',
        filename: 'nova-compare-diff.png',
        bytes: diffBytes,
        mime: 'image/png',
        imageUrl: imgUrl,
        summaryNote: `${changedCount} صفحة بها اختلافات`,
      });
      setSuccess(`اكتملت المقارنة: تم رصد اختلافات في ${changedCount} من أصل ${maxP} صفحة.`);
    } catch {
      setError('تعذرت مقارنة الملفين.');
    } finally {
      setLoading(false);
    }
  };

  const runRepair = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(20);
    try {
      const bytes = new Uint8Array(await files[0].arrayBuffer());
      let out: Uint8Array;
      if (repairMode === 'rebuild') {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: false });
        const clean = await PDFDocument.create();
        const copied = await clean.copyPages(src, src.getPageIndices());
        copied.forEach((p) => clean.addPage(p));
        out = await clean.save({ useObjectStreams: true });
      } else {
        const pdfDoc = await loadPdfJsDocument(bytes);
        try {
          const outDoc = await PDFDocument.create();
          const repairScale = getAdaptiveRenderScale(pdfDoc.numPages, 2.4);
          for (let i = 1; i <= pdfDoc.numPages; i++) {
            const origPage = await pdfDoc.getPage(i);
            const origVp = origPage.getViewport({ scale: 1 });
            const canvas = await renderPageToCanvas(pdfDoc, i, repairScale);
            const jpg = await canvasToBytes(canvas, 'image/jpeg', 0.92);
            releaseCanvas(canvas);
            const img = await outDoc.embedJpg(jpg);
            const p = outDoc.addPage([origVp.width, origVp.height]);
            p.drawImage(img, { x: 0, y: 0, width: origVp.width, height: origVp.height });
            setProgress(Math.round((i / pdfDoc.numPages) * 100));
            await yieldToMain();
          }
          out = await outDoc.save({ useObjectStreams: true });
        } finally {
          await destroyPdfJsDocument(pdfDoc);
        }
      }
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-repaired.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: repairMode === 'rebuild' ? 'إعادة بناء البنية' : 'إعادة تصيير كاملة',
      });
      setSuccess('تم إصلاح الملف — تحقق من سلامة الصفحات بالأسفل قبل التحميل.');
    } catch {
      setError('تعذر إصلاح الملف بالوضع الحالي — جرّب وضع إعادة التصيير الكاملة.');
    } finally {
      setLoading(false);
    }
  };

  const runSign = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      let sigBytes: Uint8Array;
      let isJpg = false;
      if (signMode === 'handwritten') {
        if (!selectedName.trim()) throw new Error('اكتب اسمك أولاً لتوليد التوقيع.');
        const picked =
          SIGNATURE_STYLE_DEFS.find((s) => s.id === selectedHandSigId) ??
          SIGNATURE_STYLE_DEFS[0];
        sigBytes = await renderSignatureToPngBytes(
          {
            name: selectedName,
            style: picked,
            color: signColor,
            penType: handSigPen,
            strokeWeight: handSigWeight,
            includeFlourish: handSigFlourish,
            extraTiltDeg: handSigTilt,
            variationSeed: handSigSeed,
          },
          2.6
        );
      } else if (signMode === 'name') {
        if (!selectedName.trim()) throw new Error('اختر أو اكتب اسماً للتوقيع.');
        const rendered = await renderArabicTextToPngBytes({
          text: selectedName,
          fontSize: 48,
          color: signColor,
          fontFamily: 'Amiri, serif',
          italic: true,
          bold: true,
          paddingX: 24,
          paddingY: 16,
          scale: 2.4,
        });
        sigBytes = rendered.bytes;
      } else if (signMode === 'draw') {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error('لوحة الرسم غير جاهزة.');
        if (!hasDrawn) throw new Error('ارسم توقيعك على اللوحة أولاً قبل التطبيق.');
        sigBytes = await canvasToBytes(canvas, 'image/png');
      } else {
        if (!sigImgFiles[0]) throw new Error('ارفع صورة التوقيع أولاً.');
        const isPng = isPngFile(sigImgFiles[0]);
        isJpg = isJpegFile(sigImgFiles[0]);
        if (isPng || isJpg) {
          sigBytes = new Uint8Array(await sigImgFiles[0].arrayBuffer());
        } else {
          const objUrl = URL.createObjectURL(sigImgFiles[0]);
          try {
            const el = await new Promise<HTMLImageElement>((resolve, reject) => {
              const i = new Image();
              i.onload = () => resolve(i);
              i.onerror = () => reject(new Error('تعذرت قراءة صورة التوقيع.'));
              i.src = objUrl;
            });
            const c = document.createElement('canvas');
            c.width = el.naturalWidth;
            c.height = el.naturalHeight;
            c.getContext('2d')!.drawImage(el, 0, 0);
            sigBytes = await canvasToBytes(c, 'image/png');
            releaseCanvas(c);
          } finally {
            URL.revokeObjectURL(objUrl);
          }
        }
      }

      const doc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const img = isJpg ? await doc.embedJpg(sigBytes) : await doc.embedPng(sigBytes);
      const totalDocPages = doc.getPageCount();
      const targetIndices =
        signScope === 'all'
          ? Array.from({ length: totalDocPages }, (_, idx) => idx)
          : signScope === 'last'
          ? [totalDocPages - 1]
          : [Math.min(totalDocPages, Math.max(1, targetPage)) - 1];

      let dateImg: Awaited<ReturnType<typeof doc.embedPng>> | null = null;
      if (signIncludeDate) {
        const dateRendered = await renderArabicTextToPngBytes({
          text: new Date().toISOString().slice(0, 10),
          fontSize: 18,
          color: signColor,
          paddingX: 8,
          paddingY: 4,
          scale: 2.0,
        });
        dateImg = await doc.embedPng(dateRendered.bytes);
      }

      for (const idx of targetIndices) {
        const p = doc.getPage(idx);
        const { width, height } = p.getSize();
        const drawW = (imgWidthPct / 100) * width;
        const drawH = (img.height / img.width) * drawW;
        const drawX = (posX / 100) * Math.max(0, width - drawW);
        const drawY = ((100 - posY) / 100) * Math.max(0, height - drawH);
        p.drawImage(img, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
        });
        if (dateImg) {
          const dW = Math.min(drawW * 0.75, dateImg.width * 0.55);
          const dH = (dateImg.height / dateImg.width) * dW;
          p.drawImage(dateImg, {
            x: drawX + Math.max(0, (drawW - dW) / 2),
            y: Math.max(10, drawY - dH - 4),
            width: dW,
            height: dH,
          });
        }
      }
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-signed.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: signScope === 'all' ? `${totalDocPages} ص` : `موقّع في ص ${targetIndices[0] + 1}`,
      });
      setSuccess('تم تطبيق التوقيع — راجع موضعه وحجمه بالأسفل قبل التحميل، أو عدّل الإحداثيات وأعد المحاولة.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر توقيع الملف.');
    } finally {
      setLoading(false);
    }
  };

  const runComments = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    if (comments.length === 0) return setError('أضف تعليقاً واحداً على الأقل قبل الحفظ.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const [doc, renderedList] = await Promise.all([
        PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true }),
        Promise.all(
          comments.map((c) =>
            renderArabicTextToPngBytes({
              text: `ملاحظة: ${c.text}`,
              fontSize: 18,
              color: '#0f172a',
              backgroundColor: c.color,
              borderColor: '#f59e0b',
              paddingX: 16,
              paddingY: 10,
              maxWidth: 320,
              scale: 2.2,
            })
          )
        ),
      ]);
      for (let i = 0; i < comments.length; i++) {
        const c = comments[i];
        const rendered = renderedList[i];
        const img = await doc.embedPng(rendered.bytes);
        const p = doc.getPage(Math.min(doc.getPageCount(), Math.max(1, c.page)) - 1);
        const { width, height } = p.getSize();
        const drawW = Math.min(260, rendered.width * 0.72);
        const drawH = (rendered.height / rendered.width) * drawW;
        p.drawImage(img, {
          x: (c.xPct / 100) * (width - drawW),
          y: ((100 - c.yPct) / 100) * (height - drawH),
          width: drawW,
          height: drawH,
        });
        setProgress(Math.round(((i + 1) / comments.length) * 100));
      }
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-commented.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `${comments.length} تعليق مضاف`,
      });
      setSuccess(`تم إدراج ${comments.length} تعليق عربي. راجع النتيجة بالأسفل قبل التحميل.`);
    } catch {
      setError('تعذر إضافة التعليقات.');
    } finally {
      setLoading(false);
    }
  };

  const runHeaderFooter = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    const hasAny = [hfTopRight, hfTopCenter, hfTopLeft, hfBotRight, hfBotCenter, hfBotLeft].some((s) =>
      s.trim()
    );
    if (!hasAny) return setError(x.errEnterText);

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    try {
      const doc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const pages = doc.getPages();
      const total = pages.length;
      const dateStr = new Date().toISOString().slice(0, 10);
      const cleanHex = hfColor.replace('#', '');
      const hexInt = parseInt(/^[0-9a-fA-F]{6}$/.test(cleanHex) ? cleanHex : '334155', 16);
      const ruleRgb = rgb(((hexInt >> 16) & 255) / 255, ((hexInt >> 8) & 255) / 255, (hexInt & 255) / 255);

      const resolveSlot = (tpl: string, pageNum: number) =>
        tpl
          .replace(/\{page\}/gi, String(pageNum))
          .replace(/\{total\}/gi, String(total))
          .replace(/\{date\}/gi, dateStr)
          .trim();

      const drawSlot = async (
        p: (typeof pages)[number],
        txt: string,
        pos: 'top-left' | 'top-center' | 'top-right' | 'bot-left' | 'bot-center' | 'bot-right'
      ) => {
        if (!txt) return;
        const rendered = await renderArabicTextToPngBytes({
          text: txt,
          fontSize: hfSize * 1.45,
          color: hfColor,
          paddingX: 8,
          paddingY: 3,
          scale: 2.0,
        });
        const img = await doc.embedPng(rendered.bytes);
        const { width, height } = p.getSize();
        const drawW = Math.min(width * 0.34, rendered.width * 0.62);
        const drawH = (rendered.height / rendered.width) * drawW;
        const yPos = pos.startsWith('top') ? height - drawH - 14 : 14;
        const xPos = pos.endsWith('left')
          ? 24
          : pos.endsWith('right')
          ? width - drawW - 24
          : (width - drawW) / 2;
        p.drawImage(img, { x: xPos, y: yPos, width: drawW, height: drawH });
      };

      const hasTop = Boolean(hfTopRight.trim() || hfTopCenter.trim() || hfTopLeft.trim());
      const hasBot = Boolean(hfBotRight.trim() || hfBotCenter.trim() || hfBotLeft.trim());

      for (let i = 0; i < total; i++) {
        if (hfSkipFirst && i === 0) continue;
        const p = pages[i];
        const pageNum = i + 1;
        const { width, height } = p.getSize();

        await drawSlot(p, resolveSlot(hfTopLeft, pageNum), 'top-left');
        await drawSlot(p, resolveSlot(hfTopCenter, pageNum), 'top-center');
        await drawSlot(p, resolveSlot(hfTopRight, pageNum), 'top-right');
        await drawSlot(p, resolveSlot(hfBotLeft, pageNum), 'bot-left');
        await drawSlot(p, resolveSlot(hfBotCenter, pageNum), 'bot-center');
        await drawSlot(p, resolveSlot(hfBotRight, pageNum), 'bot-right');

        if (hfDivider) {
          if (hasTop) {
            p.drawLine({
              start: { x: 24, y: height - 38 },
              end: { x: width - 24, y: height - 38 },
              thickness: 0.6,
              color: ruleRgb,
              opacity: 0.45,
            });
          }
          if (hasBot) {
            p.drawLine({
              start: { x: 24, y: 38 },
              end: { x: width - 24, y: 38 },
              thickness: 0.6,
              color: ruleRgb,
              opacity: 0.45,
            });
          }
        }
        setProgress(Math.round(10 + ((i + 1) / total) * 85));
        if (i % 4 === 0) await yieldToMain();
      }

      const out = await doc.save({ useObjectStreams: true });
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-header-footer.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `${total} ${x.pagesWord}`,
      });
      setSuccess(x.processSuccess);
    } catch {
      setError(x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  if (slug === 'compare-pdf') {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FileDrop files={files} onFilesChange={setFiles} label="الملف الأصلي (أ)" />
          <FileDrop files={filesB} onFilesChange={setFilesB} label="الملف المعدّل (ب)" />
        </div>
        <div className="max-w-xs">
          <label className="block text-xs font-semibold mb-1">{f.comparePageLabel}</label>
          <input
            type="number"
            min={1}
            value={comparePage}
            onChange={(e) => setComparePage(Math.max(1, Number(e.target.value)))}
            className="nova-input tabular-nums"
          />
        </div>
        {loading && <ProgressBar value={progress} />}
        <StatusAlert error={error} success={success} />
        <button
          type="button"
          disabled={loading || !files[0] || !filesB[0]}
          onClick={runCompare}
          className="nova-btn-primary w-full sm:w-auto"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          <span>بدء المقارنة ومعاينة الفروقات</span>
        </button>

        {diffSummary.length > 0 && (
          <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">تقرير المقارنة النصية</h3>
            <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
              {diffSummary.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  if (slug === 'comments-pdf') {
    return <CommentsPanel onPreview={onPreview} />;
  }

  return (
    <div className="space-y-5">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        multiple={slug === 'compress-pdf'}
        label={
          slug === 'compress-pdf'
            ? lang === 'ar'
              ? 'اسحب ملف PDF أو عدة ملفات لضغطها دفعة واحدة'
              : 'Drop one or multiple PDFs to compress in batch'
            : undefined
        }
      />

      {slug === 'compress-pdf' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
              {x.compressModeLabel}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setCompressMode('strong');
                  setEarlyStopNotice(null);
                }}
                className={`min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  compressMode === 'strong'
                    ? 'bg-[#0f766e] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                {lang === 'ar' ? 'ضغط قوي (70%+ توفير)' : 'Strong (70%+ smaller)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCompressMode('auto');
                  setEarlyStopNotice(null);
                }}
                className={`min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  compressMode === 'auto'
                    ? 'bg-[#0f766e] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                {lang === 'ar' ? 'متوازن (دقة عالية)' : 'Balanced (sharp)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCompressMode('custom');
                  setEarlyStopNotice(null);
                }}
                className={`min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  compressMode === 'custom'
                    ? 'bg-[#0f766e] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                {x.compressModeCustom}
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {compressMode === 'strong'
                ? lang === 'ar'
                  ? 'يختبر 3 صفحات أولاً ويختار أعلى وضوح يحقق تقليلاً بنسبة 70% أو أكثر من حجم الملف في خطوة واحدة سريعة.'
                  : 'Samples 3 pages first and selects the sharpest setting that reduces file size by 70% or more in a single fast pass.'
                : compressMode === 'auto'
                ? x.compressAutoHint
                : x.compressTargetHint}
            </p>
          </div>

          {compressMode === 'custom' && (
            <div className="space-y-3 pt-1">
              <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
                <span className="text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">{targetKb} KB</span>
              </label>
              <input
                type="range"
                min={50}
                max={5000}
                step={50}
                value={targetKb}
                onChange={(e) => setTargetKb(Number(e.target.value))}
                className="w-full accent-[#0f766e]"
              />
              <div className="flex flex-wrap gap-2">
                {[150, 300, 500, 1024, 2048, 4096].map((kb) => (
                  <button
                    key={kb}
                    type="button"
                    onClick={() => setTargetKb(kb)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold tabular-nums cursor-pointer ${
                      targetKb === kb
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {compressResult && (
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200 tabular-nums">
              {x.compressBeforeLabel} {formatBytes(compressResult.before)} · {x.compressAfterLabel}{' '}
              {formatBytes(compressResult.after)} · {x.compressSavedLabel}{' '}
              {Math.max(0, Math.round(((compressResult.before - compressResult.after) / Math.max(1, compressResult.before)) * 100))}%
            </p>
          )}

          {earlyStopNotice && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/35 px-4 py-3.5 text-sm text-amber-950 dark:text-amber-100">
              <Info className="w-5 h-5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
              <div className="space-y-1.5">
                <p className="font-bold">{earlyStopNotice.title}</p>
                <p className="text-xs sm:text-sm leading-relaxed text-amber-900 dark:text-amber-200">
                  {earlyStopNotice.desc}
                </p>
                <p className="text-xs font-semibold tabular-nums text-amber-800 dark:text-amber-300 pt-0.5">
                  {formatBytes(earlyStopNotice.origSize)} · {earlyStopNotice.pages} {x.pagesWord} ·{' '}
                  {x.compressAvgPageLabel} {formatBytes(earlyStopNotice.avgPerPage)}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {slug === 'page-numbers' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">الموضع</label>
              <select value={numPosition} onChange={(e) => setNumPosition(e.target.value as typeof numPosition)} className="nova-input">
                <option value="bottom-center">أسفل الوسط</option>
                <option value="bottom-right">أسفل اليمين</option>
                <option value="bottom-left">أسفل اليسار</option>
                <option value="top-center">أعلى الوسط</option>
                <option value="top-right">{f.numTopRight}</option>
                <option value="top-left">{f.numTopLeft}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الصيغة</label>
              <select value={numFormat} onChange={(e) => setNumFormat(e.target.value as typeof numFormat)} className="nova-input">
                <option value="ar">صفحة 1 من 5</option>
                <option value="en">Page 1 of 5</option>
                <option value="simple">1 / 5</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">حجم الخط ({numSize})</label>
              <input type="range" min={10} max={24} value={numSize} onChange={(e) => setNumSize(Number(e.target.value))} className="w-full accent-[#0f766e] mt-3" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <div>
              <label className="block text-xs font-semibold mb-1">{f.numStartFrom}</label>
              <input
                type="number"
                min={1}
                value={numStartFrom}
                onChange={(e) => setNumStartFrom(Math.max(1, Number(e.target.value)))}
                className="nova-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">{f.numColorLabel}</label>
              <input type="color" value={numColor} onChange={(e) => setNumColor(e.target.value)} className="nova-input p-1 h-11 cursor-pointer" />
            </div>
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer pt-4">
              <input
                type="checkbox"
                checked={numSkipFirst}
                onChange={(e) => setNumSkipFirst(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{f.numSkipFirst}</span>
            </label>
          </div>
        </div>
      )}

      {(slug === 'watermark' || slug === 'add-text') && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {slug === 'watermark' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                نوع العلامة المائية
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 max-w-md">
                <button
                  type="button"
                  onClick={() => setWmType('text')}
                  className={`min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
                    wmType === 'text' ? 'bg-[#0f766e] text-white shadow-xs' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  علامة مائية نصية (بـ 12 خطاً)
                </button>
                <button
                  type="button"
                  onClick={() => setWmType('image')}
                  className={`min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
                    wmType === 'image' ? 'bg-[#0f766e] text-white shadow-xs' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  علامة مائية بصورة / شعار
                </button>
              </div>
            </div>
          )}

          {(slug === 'add-text' || wmType === 'text') ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    النص العربي أو الإنجليزي (يدعم عدة أسطر)
                  </label>
                  <textarea
                    rows={2}
                    value={textValue}
                    onChange={(e) => setTextValue(e.target.value)}
                    dir="auto"
                    className="nova-input py-2 min-h-[70px] resize-y"
                  />
                </div>
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-xs font-semibold mb-1">نوع الخط (12 خطاً عربياً وعالمياً)</label>
                    <select
                      value={wmFont}
                      onChange={(e) => {
                        setWmFont(e.target.value);
                        const chosen = FONT_OPTIONS.find((item) => item.id === e.target.value);
                        if (chosen) void ensureArabicFontLoaded(chosen.css);
                      }}
                      className="nova-input"
                      style={{ fontFamily: activeFontDef.css }}
                    >
                      {FONT_OPTIONS.map((fontOpt) => (
                        <option key={fontOpt.id} value={fontOpt.id} style={{ fontFamily: fontOpt.css }}>
                          {fontOpt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">لون النص</label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="color"
                        value={textColor}
                        onChange={(e) => setTextColor(e.target.value)}
                        aria-label="اختيار لون مخصص"
                        className="w-10 h-9 p-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                      />
                      {COLOR_SWATCHES.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => setTextColor(swatch)}
                          aria-label={swatch}
                          className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                            textColor.toLowerCase() === swatch ? 'border-slate-900 dark:border-white scale-110' : 'border-white dark:border-slate-700'
                          }`}
                          style={{ backgroundColor: swatch }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWmBold((v) => !v)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                    wmBold ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  عريض (Bold)
                </button>
                <button
                  type="button"
                  onClick={() => setWmItalic((v) => !v)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold italic border cursor-pointer ${
                    wmItalic ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  مائل (Italic)
                </button>
                {slug === 'watermark' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setWmOutline((v) => !v)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                        wmOutline ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      حد أبيض بارز حول الحروف
                    </button>
                    <button
                      type="button"
                      onClick={() => setWmFrame((v) => !v)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                        wmFrame ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      إطار ختم رسمي
                    </button>
                    <button
                      type="button"
                      onClick={() => setWmIncludeDate((v) => !v)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                        wmIncludeDate ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      إرفاق تاريخ اليوم
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setWmOutline((v) => !v)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                        wmOutline ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      حد أبيض بارز للنص
                    </button>
                    <button
                      type="button"
                      onClick={() => setTextAlignMode((v) => (v === 'center' ? 'auto' : 'center'))}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                        textAlignMode === 'center' ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {textAlignMode === 'center' ? 'محاذاة: توسيط' : 'محاذاة: تلقائي'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTextIncludeDate((v) => !v)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                        textIncludeDate ? 'bg-[#0f766e] text-white border-[#0f766e]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      إضافة التاريخ
                    </button>
                  </>
                )}
              </div>

              {slug === 'watermark' ? (
                <div>
                  <label className="block text-xs font-semibold mb-1.5">{f.wmPresetsLabel}</label>
                  <div className="flex flex-wrap gap-1.5">
                    {['سري للغاية', 'نسخة للمراجعة', 'مسودة', 'ملكية خاصة — ممنوع النسخ', 'CONFIDENTIAL', 'DO NOT COPY'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTextValue(preset)}
                        className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold">عبارات سريعة</label>
                  <div className="flex flex-wrap gap-1.5">
                    {['ملاحظة هامة', 'معتمد للمراجعة', 'نسخة أصلية', 'عاجل جداً', 'Approved ✓'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTextValue(preset)}
                        className="min-h-[32px] px-2.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <FileDrop
                files={extraImages}
                onFilesChange={setExtraImages}
                accept="image/*"
                label="ارفع صورة الشعار أو الختم الشفاف (PNG / JPG / WebP)"
              />
            </div>
          )}

          {slug === 'watermark' && (
            <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
              <div>
                <label className="block text-xs font-semibold mb-1.5">{f.wmPatternLabel}</label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'center', label: 'في المنتصف' },
                    { id: 'tiled', label: 'شبكة مكررة (2×3)' },
                    { id: 'dense', label: 'حماية كثيفة (3×4)' },
                    { id: 'corners', label: 'في الزوايا الأربع' },
                    { id: 'custom', label: 'موضع مخصص' },
                  ].map((pat) => (
                    <button
                      key={pat.id}
                      type="button"
                      onClick={() => setWmPattern(pat.id as typeof wmPattern)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                        wmPattern === pat.id
                          ? 'bg-[#0f766e] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {pat.label}
                    </button>
                  ))}
                </div>
              </div>

              {wmPattern === 'custom' && (
                <div className="space-y-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3 border border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 ml-1">مواضع سريعة:</span>
                    {[
                      { label: 'أعلى يمين', x: 82, y: 14 },
                      { label: 'أعلى وسط', x: 50, y: 12 },
                      { label: 'أعلى يسار', x: 18, y: 14 },
                      { label: 'وسط الصفحة', x: 50, y: 50 },
                      { label: 'أسفل يمين', x: 82, y: 86 },
                      { label: 'أسفل وسط', x: 50, y: 88 },
                      { label: 'أسفل يسار', x: 18, y: 86 },
                    ].map((anchor) => (
                      <button
                        key={anchor.label}
                        type="button"
                        onClick={() => {
                          setPosX(anchor.x);
                          setPosY(anchor.y);
                        }}
                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#0f766e] cursor-pointer"
                      >
                        {anchor.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1 tabular-nums">الموضع الأفقي: {posX}%</label>
                      <input type="range" min={8} max={92} value={posX} onChange={(e) => setPosX(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 tabular-nums">الموضع العمودي: {posY}%</label>
                      <input type="range" min={8} max={92} value={posY} onChange={(e) => setPosY(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {slug === 'watermark' && wmType === 'image' ? (
              <div>
                <label className="block text-xs font-semibold mb-1 tabular-nums">حجم الصورة: {wmImgWidthPct}%</label>
                <input type="range" min={12} max={85} value={wmImgWidthPct} onChange={(e) => setWmImgWidthPct(Number(e.target.value))} className="w-full accent-[#0f766e]" />
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold tabular-nums">حجم الخط: {textSize}px</label>
                  <div className="flex gap-1">
                    {[
                      { label: 'صغير', v: 16 },
                      { label: 'وسط', v: 26 },
                      { label: 'كبير', v: 44 },
                      { label: 'ضخم', v: 64 },
                    ].map((sz) => (
                      <button
                        key={sz.label}
                        type="button"
                        onClick={() => setTextSize(sz.v)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          textSize === sz.v ? 'bg-[#0f766e] text-white' : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                      >
                        {sz.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input type="range" min={12} max={96} value={textSize} onChange={(e) => setTextSize(Number(e.target.value))} className="w-full accent-[#0f766e]" />
              </div>
            )}
            {slug === 'watermark' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1 tabular-nums">الشفافية: {Math.round(wmOpacity * 100)}%</label>
                  <input type="range" min={0.08} max={0.95} step={0.02} value={wmOpacity} onChange={(e) => setWmOpacity(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold tabular-nums">زاوية الميلان: {wmAngle}°</label>
                    <div className="flex gap-1">
                      {[0, 35, -35, 90].map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => setWmAngle(a)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                            wmAngle === a ? 'bg-[#0f766e] text-white' : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        >
                          {a}°
                        </button>
                      ))}
                    </div>
                  </div>
                  <input type="range" min={-90} max={90} value={wmAngle} onChange={(e) => setWmAngle(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1 tabular-nums">الشفافية: {Math.round(textOpacity * 100)}%</label>
                  <input type="range" min={0.15} max={1} step={0.05} value={textOpacity} onChange={(e) => setTextOpacity(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold tabular-nums">ميلان النص: {textAngle}°</label>
                    <div className="flex gap-1">
                      {[0, 15, -15, 35, 90].map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => setTextAngle(a)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                            textAngle === a ? 'bg-[#0f766e] text-white' : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        >
                          {a}°
                        </button>
                      ))}
                    </div>
                  </div>
                  <input type="range" min={-90} max={90} value={textAngle} onChange={(e) => setTextAngle(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                </div>
              </>
            )}
          </div>

          {slug === 'add-text' && (
            <div className="space-y-4 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
              {/* Background highlight & border card */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                    <input type="checkbox" checked={textBg} onChange={(e) => setTextBg(e.target.checked)} className="accent-[#0f766e]" />
                    <span>إبراز النص بخلفية ملونة خلف الكتابة</span>
                  </label>
                  {textBg && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input type="checkbox" checked={textBorder} onChange={(e) => setTextBorder(e.target.checked)} className="accent-[#0f766e]" />
                      <span>إطار حول الخلفية</span>
                    </label>
                  )}
                </div>

                {textBg && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">لون الخلفية خلف النص</label>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="color"
                          value={textBgColor}
                          onChange={(e) => setTextBgColor(e.target.value)}
                          aria-label="اختيار لون خلفية مخصص"
                          className="w-9 h-8 p-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                        />
                        {['#fef3c7', '#ccfbf1', '#dbeafe', '#ffe4e6', '#ede9fe', '#0f172a', '#0f766e', '#ffffff'].map((bgSwatch) => (
                          <button
                            key={bgSwatch}
                            type="button"
                            onClick={() => {
                              setTextBgColor(bgSwatch);
                              if (bgSwatch === '#0f172a' || bgSwatch === '#0f766e') {
                                setTextColor('#ffffff');
                              }
                            }}
                            aria-label={bgSwatch}
                            className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                              textBgColor.toLowerCase() === bgSwatch ? 'border-slate-900 dark:border-white scale-110' : 'border-slate-300 dark:border-slate-600'
                            }`}
                            style={{ backgroundColor: bgSwatch }}
                          />
                        ))}
                      </div>
                    </div>
                    {textBorder && (
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">لون الإطار</label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="color"
                            value={textBorderColor}
                            onChange={(e) => setTextBorderColor(e.target.value)}
                            aria-label="اختيار لون الإطار"
                            className="w-9 h-8 p-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                          />
                          {['#f59e0b', '#0f766e', '#2563eb', '#e11d48', '#7c3aed', '#0f172a'].map((bSwatch) => (
                            <button
                              key={bSwatch}
                              type="button"
                              onClick={() => setTextBorderColor(bSwatch)}
                              aria-label={bSwatch}
                              className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                                textBorderColor.toLowerCase() === bSwatch ? 'border-slate-900 dark:border-white scale-110' : 'border-white dark:border-slate-700'
                              }`}
                              style={{ backgroundColor: bSwatch }}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Position controls */}
              <div className="space-y-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5 border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 ml-1">موقع سريع داخل الصفحة:</span>
                  {[
                    { label: 'أعلى يمين', x: 82, y: 12 },
                    { label: 'أعلى وسط', x: 50, y: 10 },
                    { label: 'أعلى يسار', x: 18, y: 12 },
                    { label: 'منتصف يمين', x: 82, y: 50 },
                    { label: 'الوسط', x: 50, y: 50 },
                    { label: 'منتصف يسار', x: 18, y: 50 },
                    { label: 'أسفل يمين', x: 82, y: 88 },
                    { label: 'أسفل وسط', x: 50, y: 90 },
                    { label: 'أسفل يسار', x: 18, y: 88 },
                  ].map((pt) => (
                    <button
                      key={pt.label}
                      type="button"
                      onClick={() => {
                        setPosX(pt.x);
                        setPosY(pt.y);
                      }}
                      className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer"
                    >
                      {pt.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1 tabular-nums">الموضع الأفقي (يسار ← يمين): {posX}%</label>
                    <input type="range" min={5} max={95} value={posX} onChange={(e) => setPosX(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 tabular-nums">الموضع العمودي (أعلى ← أسفل): {posY}%</label>
                    <input type="range" min={5} max={95} value={posY} onChange={(e) => setPosY(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {slug === 'watermark' && totalPages > 1 && (
            <div className="space-y-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
              <label className="block text-xs font-semibold">الصفحات المستهدفة</label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: 'كل الصفحات' },
                  { id: 'skip-first', label: 'تخطي صفحة الغلاف (1)' },
                  { id: 'odd', label: 'الفردية فقط' },
                  { id: 'even', label: 'الزوجية فقط' },
                  { id: 'range', label: 'نطاق مخصص' },
                ].map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setWmPageScope(sc.id as typeof wmPageScope)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      wmPageScope === sc.id
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
              {wmPageScope === 'range' && (
                <PageSelector
                  totalPages={totalPages}
                  fromPage={fromPage}
                  toPage={toPage}
                  specific={specific}
                  onFromChange={setFromPage}
                  onToChange={setToPage}
                  onSpecificChange={setSpecific}
                />
              )}
            </div>
          )}

          {slug === 'add-text' && totalPages > 0 && (
            <PageSelector
              totalPages={totalPages}
              fromPage={fromPage}
              toPage={toPage}
              specific={specific}
              onFromChange={setFromPage}
              onToChange={setToPage}
              onSpecificChange={setSpecific}
            />
          )}

          {slug === 'watermark' ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-col items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                معاينة حية على شكل صفحة A4
              </span>
              <div className="relative w-44 sm:w-52 aspect-[210/297] rounded-lg bg-white border border-slate-200 shadow-sm overflow-hidden select-none">
                <div className="p-3 space-y-1.5 opacity-25 pointer-events-none">
                  <div className="h-2 w-2/3 bg-slate-400 rounded" />
                  <div className="h-1.5 w-full bg-slate-300 rounded" />
                  <div className="h-1.5 w-5/6 bg-slate-300 rounded" />
                  <div className="h-1.5 w-4/5 bg-slate-300 rounded" />
                  <div className="h-1.5 w-full bg-slate-300 rounded mt-3" />
                  <div className="h-1.5 w-3/4 bg-slate-300 rounded" />
                </div>
                {(() => {
                  const previewPoints =
                    wmPattern === 'tiled'
                      ? [27, 73].flatMap((x) => [20, 50, 80].map((y) => ({ x, y, s: 0.52 })))
                      : wmPattern === 'dense'
                      ? [20, 50, 80].flatMap((x) => [16, 39, 62, 85].map((y) => ({ x, y, s: 0.38 })))
                      : wmPattern === 'corners'
                      ? [
                          { x: 20, y: 14, s: 0.45 },
                          { x: 80, y: 14, s: 0.45 },
                          { x: 20, y: 86, s: 0.45 },
                          { x: 80, y: 86, s: 0.45 },
                        ]
                      : wmPattern === 'custom'
                      ? [{ x: posX, y: posY, s: 0.85 }]
                      : [{ x: 50, y: 50, s: 1 }];

                  return previewPoints.map((pt, idx) => (
                    <div
                      key={idx}
                      className="absolute pointer-events-none flex items-center justify-center"
                      style={{
                        left: `${pt.x}%`,
                        top: `${pt.y}%`,
                        opacity: wmOpacity,
                        transform: `translate(-50%, -50%) rotate(${-wmAngle}deg) scale(${pt.s})`,
                      }}
                    >
                      {wmType === 'image' ? (
                        wmImgPreviewUrl ? (
                          <img
                            src={wmImgPreviewUrl}
                            alt="معاينة صورة العلامة المائية"
                            className="object-contain max-w-none"
                            style={{ width: `${Math.max(24, wmImgWidthPct * 1.65)}px`, maxHeight: '110px' }}
                          />
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400 border border-dashed border-slate-300 px-2 py-1 rounded">
                            الصورة هنا
                          </span>
                        )
                      ) : (
                        <span
                          className="text-center whitespace-pre-line leading-tight px-2 py-0.5 rounded-md"
                          style={{
                            fontFamily: activeFontDef.css,
                            fontWeight: wmBold ? 700 : 400,
                            fontStyle: wmItalic ? 'italic' : 'normal',
                            color: textColor,
                            fontSize: `${Math.max(10, Math.min(22, textSize * 0.34))}px`,
                            WebkitTextStroke: wmOutline ? '0.6px #ffffff' : undefined,
                            backgroundColor: wmFrame ? 'rgba(255,255,255,0.72)' : 'transparent',
                            border: wmFrame ? `1.5px solid ${textColor}` : 'none',
                          }}
                        >
                          {textValue || 'معاينة النص'}
                        </span>
                      )}
                    </div>
                  ));
                })()}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-col items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                معاينة حية لموقع وحجم النص (اضغط داخل الصفحة لتحديد المكان)
              </span>
              <div
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const nx = Math.round(((e.clientX - rect.left) / rect.width) * 100);
                  const ny = Math.round(((e.clientY - rect.top) / rect.height) * 100);
                  setPosX(Math.max(5, Math.min(95, nx)));
                  setPosY(Math.max(5, Math.min(95, ny)));
                }}
                role="button"
                tabIndex={0}
                title="اضغط لاختيار موضع النص"
                className="relative w-48 sm:w-56 aspect-[210/297] rounded-lg bg-white border border-slate-200 shadow-sm overflow-hidden select-none cursor-crosshair"
              >
                <div className="p-3 space-y-1.5 opacity-25 pointer-events-none">
                  <div className="h-2 w-2/3 bg-slate-400 rounded" />
                  <div className="h-1.5 w-full bg-slate-300 rounded" />
                  <div className="h-1.5 w-5/6 bg-slate-300 rounded" />
                  <div className="h-1.5 w-4/5 bg-slate-300 rounded" />
                  <div className="h-1.5 w-full bg-slate-300 rounded mt-3" />
                  <div className="h-1.5 w-3/4 bg-slate-300 rounded" />
                </div>
                <div
                  className="absolute pointer-events-none flex items-center justify-center max-w-[90%]"
                  style={{
                    left: `${posX}%`,
                    top: `${posY}%`,
                    opacity: textOpacity,
                    transform: `translate(-50%, -50%) rotate(${-textAngle}deg)`,
                  }}
                >
                  <span
                    className="whitespace-pre-line leading-snug px-2.5 py-1 rounded-md"
                    style={{
                      fontFamily: activeFontDef.css,
                      fontWeight: wmBold ? 700 : 400,
                      fontStyle: wmItalic ? 'italic' : 'normal',
                      textAlign: textAlignMode === 'center' ? 'center' : 'start',
                      color: textColor,
                      fontSize: `${Math.max(8, Math.min(28, textSize * 0.36))}px`,
                      WebkitTextStroke: wmOutline ? '0.6px #ffffff' : undefined,
                      backgroundColor: textBg ? textBgColor : 'transparent',
                      border: textBg && textBorder ? `1.5px solid ${textBorderColor}` : 'none',
                    }}
                  >
                    {textValue || 'معاينة النص'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {slug === 'add-image' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <FileDrop
            files={extraImages}
            onFilesChange={setExtraImages}
            accept="image/*"
            label="اختر صورة الشعار أو الختم (PNG / JPG)"
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{f.applyScopeLabel}:</span>
            <button
              type="button"
              onClick={() => setImgScope('single')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                imgScope === 'single' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.scopeSinglePage}
            </button>
            <button
              type="button"
              onClick={() => setImgScope('all')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                imgScope === 'all' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.scopeAllPages}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">رقم الصفحة</label>
              <input
                type="number"
                disabled={imgScope === 'all'}
                min={1}
                max={Math.max(1, totalPages)}
                value={targetPage}
                onChange={(e) => setTargetPage(Number(e.target.value))}
                className="nova-input tabular-nums disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">عرض الصورة {imgWidthPct}%</label>
              <input type="range" min={8} max={90} value={imgWidthPct} onChange={(e) => setImgWidthPct(Number(e.target.value))} className="w-full accent-[#0f766e] mt-3" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">{f.opacityLabel} {Math.round(imgOpacity * 100)}%</label>
              <input type="range" min={0.2} max={1} step={0.05} value={imgOpacity} onChange={(e) => setImgOpacity(Number(e.target.value))} className="w-full accent-[#0f766e] mt-3" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">أفقياً {posX}%</label>
              <input type="range" min={0} max={100} value={posX} onChange={(e) => setPosX(Number(e.target.value))} className="w-full accent-[#0f766e] mt-3" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">عمودياً {posY}%</label>
              <input type="range" min={0} max={100} value={posY} onChange={(e) => setPosY(Number(e.target.value))} className="w-full accent-[#0f766e] mt-3" />
            </div>
          </div>
        </div>
      )}

      {slug === 'add-qr-pdf' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* QR Type Presets */}
          <div>
            <label className="block text-xs font-semibold mb-1.5">نوع محتوى رمز QR</label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'url', label: 'رابط موقع 🌐', placeholder: 'https://example.com', defaultVal: 'https://novapdf.app', defaultLabel: 'امسح لفتح الرابط' },
                { id: 'whatsapp', label: 'واتساب 💬', placeholder: '967770862978', defaultVal: '967770862978', defaultLabel: 'تواصل عبر واتساب' },
                { id: 'phone', label: 'اتصال هاتفي 📞', placeholder: '+967770862978', defaultVal: '+967770862978', defaultLabel: 'اضغط للاتصال' },
                { id: 'email', label: 'بريد إلكتروني ✉️', placeholder: 'name@example.com', defaultVal: 'info@novapdf.app', defaultLabel: 'تواصل عبر البريد' },
                { id: 'wifi', label: 'شبكة Wi-Fi 📶', placeholder: 'اسم الشبكة (SSID)', defaultVal: 'Office-WiFi', defaultLabel: 'امسح للاتصال بالواي فاي' },
                { id: 'text', label: 'نص أو رمز تحقق 📄', placeholder: 'رقم مرجعي أو نص حر...', defaultVal: 'وثيقة معتمدة — رقم #1042', defaultLabel: 'امسح للتحقق' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setQrType(t.id as typeof qrType);
                    setQrInput(t.defaultVal);
                    setQrLabel(t.defaultLabel);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    qrType === t.id
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-slate-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Content & Label */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                {qrType === 'url'
                  ? 'الرابط المستهدف'
                  : qrType === 'whatsapp'
                  ? 'رقم الواتساب (بالمفتاح الدولي)'
                  : qrType === 'phone'
                  ? 'رقم الهاتف'
                  : qrType === 'email'
                  ? 'عنوان البريد الإلكتروني'
                  : qrType === 'wifi'
                  ? 'اسم شبكة Wi-Fi (SSID)'
                  : 'المحتوى النصي داخل الرمز'}
              </label>
              <input
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                dir={qrType === 'text' ? 'auto' : 'ltr'}
                placeholder={qrType === 'whatsapp' ? '967770862978' : 'https://...'}
                className="nova-input"
              />
            </div>

            {qrType === 'wifi' ? (
              <div>
                <label className="block text-xs font-semibold mb-1">كلمة مرور الواي فاي (اختياري)</label>
                <input
                  value={qrWifiPass}
                  onChange={(e) => setQrWifiPass(e.target.value)}
                  dir="ltr"
                  placeholder="اتركه فارغاً للشبكات المفتوحة"
                  className="nova-input"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold mb-1">التسمية أسفل الرمز (اختياري)</label>
                <input
                  value={qrLabel}
                  onChange={(e) => setQrLabel(e.target.value)}
                  placeholder="مثال: امسح الرمز للتحقق"
                  className="nova-input"
                />
              </div>
            )}
          </div>

          {qrType === 'wifi' && (
            <div>
              <label className="block text-xs font-semibold mb-1">التسمية أسفل الرمز (اختياري)</label>
              <input
                value={qrLabel}
                onChange={(e) => setQrLabel(e.target.value)}
                placeholder="مثال: اتصل بشبكة المكتب"
                className="nova-input"
              />
            </div>
          )}

          {/* Colors + Frame Options */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div>
              <label className="block text-xs font-semibold mb-1.5">لون رمز QR والنص</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  value={qrFgColor}
                  onChange={(e) => setQrFgColor(e.target.value)}
                  className="w-9 h-9 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0 bg-white"
                />
                {COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw}
                    type="button"
                    onClick={() => setQrFgColor(sw)}
                    aria-label={`لون الرمز ${sw}`}
                    className={`w-6 h-6 rounded-full cursor-pointer border-2 transition-transform ${
                      qrFgColor.toLowerCase() === sw.toLowerCase()
                        ? 'border-slate-900 dark:border-white scale-110'
                        : 'border-white dark:border-slate-700'
                    }`}
                    style={{ backgroundColor: sw }}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1.5">لون خلفية البطاقة</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  value={qrBgColor}
                  onChange={(e) => setQrBgColor(e.target.value)}
                  className="w-9 h-9 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0 bg-white"
                />
                {['#ffffff', '#f8fafc', '#fef3c7', '#ecfdf5', '#eff6ff', '#fce7f3'].map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    onClick={() => setQrBgColor(bg)}
                    aria-label={`خلفية ${bg}`}
                    className={`w-6 h-6 rounded-full cursor-pointer border-2 transition-transform ${
                      qrBgColor.toLowerCase() === bg.toLowerCase()
                        ? 'border-slate-900 dark:border-white scale-110'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                    style={{ backgroundColor: bg }}
                  />
                ))}
              </div>
            </div>

            <div className="md:col-span-2 flex flex-wrap gap-4 pt-1 border-t border-slate-200 dark:border-slate-800">
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer">
                <input type="checkbox" checked={qrFrame} onChange={(e) => setQrFrame(e.target.checked)} className="accent-[#0f766e]" />
                <span>بطاقة وإطار أنيق حول الرمز</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer">
                <input type="checkbox" checked={qrIncludeDate} onChange={(e) => setQrIncludeDate(e.target.checked)} className="accent-[#0f766e]" />
                <span>إضافة تاريخ اليوم أسفل البطاقة</span>
              </label>
            </div>
          </div>

          {/* Scope + Size + Opacity */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">الصفحات المستهدفة</label>
              <select
                value={qrScope}
                onChange={(e) => setQrScope(e.target.value as typeof qrScope)}
                className="nova-input"
              >
                <option value="first">الصفحة الأولى فقط</option>
                <option value="last">الصفحة الأخيرة فقط</option>
                <option value="single">صفحة محددة</option>
                <option value="all">جميع الصفحات</option>
              </select>
              {qrScope === 'single' && (
                <input
                  type="number"
                  min={1}
                  max={totalPages || 999}
                  value={targetPage}
                  onChange={(e) => setTargetPage(Math.max(1, Number(e.target.value)))}
                  className="nova-input mt-2"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">حجم الرمز {qrSizePct}%</label>
              <input
                type="range"
                min={10}
                max={45}
                value={qrSizePct}
                onChange={(e) => setQrSizePct(Number(e.target.value))}
                className="w-full accent-[#0f766e] mt-2"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {[
                  { label: 'صغير', v: 14 },
                  { label: 'وسط', v: 20 },
                  { label: 'كبير', v: 28 },
                  { label: 'ضخم', v: 38 },
                ].map((sz) => (
                  <button
                    key={sz.v}
                    type="button"
                    onClick={() => setQrSizePct(sz.v)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                      qrSizePct === sz.v ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">الشفافية {Math.round(qrOpacity * 100)}%</label>
              <input
                type="range"
                min={0.35}
                max={1}
                step={0.05}
                value={qrOpacity}
                onChange={(e) => setQrOpacity(Number(e.target.value))}
                className="w-full accent-[#0f766e] mt-2"
              />
            </div>
          </div>

          {/* Position Controls & Live Interactive A4 Preview */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1.5">مواضع جاهزة سريعة</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: 'أعلى اليسار', x: 8, y: 8 },
                    { label: 'أعلى الوسط', x: 50, y: 8 },
                    { label: 'أعلى اليمين', x: 92, y: 8 },
                    { label: 'وسط اليسار', x: 8, y: 50 },
                    { label: 'المنتصف', x: 50, y: 50 },
                    { label: 'وسط اليمين', x: 92, y: 50 },
                    { label: 'أسفل اليسار', x: 8, y: 92 },
                    { label: 'أسفل الوسط', x: 50, y: 92 },
                    { label: 'أسفل اليمين', x: 92, y: 92 },
                  ].map((pt) => (
                    <button
                      key={pt.label}
                      type="button"
                      onClick={() => {
                        setPosX(pt.x);
                        setPosY(pt.y);
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        posX === pt.x && posY === pt.y
                          ? 'bg-[#0f766e] text-white'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {pt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1 tabular-nums">أفقياً {posX}%</label>
                  <input type="range" min={0} max={100} value={posX} onChange={(e) => setPosX(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 tabular-nums">عمودياً {posY}%</label>
                  <input type="range" min={0} max={100} value={posY} onChange={(e) => setPosY(Number(e.target.value))} className="w-full accent-[#0f766e]" />
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                اضغط داخل صفحة A4 لتحديد مكان رمز QR مباشرة
              </span>
              <div
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const nx = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
                  const ny = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
                  setPosX(nx);
                  setPosY(ny);
                }}
                className="relative w-44 sm:w-48 aspect-[210/297] rounded-lg bg-white border border-slate-300 shadow-sm overflow-hidden select-none cursor-crosshair"
              >
                <div className="p-3 space-y-1.5 opacity-20 pointer-events-none">
                  <div className="h-2 w-2/3 bg-slate-400 rounded" />
                  <div className="h-1.5 w-full bg-slate-300 rounded" />
                  <div className="h-1.5 w-5/6 bg-slate-300 rounded" />
                  <div className="h-1.5 w-4/5 bg-slate-300 rounded" />
                  <div className="h-1.5 w-full bg-slate-300 rounded mt-3" />
                  <div className="h-1.5 w-3/4 bg-slate-300 rounded" />
                </div>
                <div
                  className="absolute pointer-events-none flex flex-col items-center justify-center rounded-md"
                  style={{
                    left: `${posX}%`,
                    top: `${posY}%`,
                    width: `${Math.max(18, qrSizePct * 1.05)}%`,
                    opacity: qrOpacity,
                    transform: 'translate(-50%, -50%)',
                    backgroundColor: qrBgColor,
                    border: qrFrame ? `1.5px solid ${qrFgColor}` : 'none',
                    padding: qrFrame ? '3px' : '1px',
                  }}
                >
                  {qrPreviewUrl ? (
                    <img src={qrPreviewUrl} alt="معاينة رمز QR" className="w-full aspect-square object-contain" />
                  ) : (
                    <QrCode className="w-6 h-6" style={{ color: qrFgColor }} />
                  )}
                  {(qrLabel.trim() || qrIncludeDate) && (
                    <span
                      className="text-center font-bold leading-tight truncate w-full mt-0.5"
                      style={{ color: qrFgColor, fontSize: '6.5px', fontFamily: 'Cairo, sans-serif' }}
                    >
                      {qrLabel.trim() || new Date().toLocaleDateString('ar-EG')}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {slug === 'repair-pdf' && (
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setRepairMode('rebuild')}
            className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
              repairMode === 'rebuild' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            إعادة بناء سريعة للبنية
          </button>
          <button
            type="button"
            onClick={() => setRepairMode('raster')}
            className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
              repairMode === 'raster' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            إعادة تصيير كاملة (للملفات المتضررة)
          </button>
        </div>
      )}

      {slug === 'sign-pdf' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'handwritten', label: 'توقيع بخط اسمك (16)' },
              { id: 'name', label: 'أسماء جاهزة (+600 اسم)' },
              { id: 'draw', label: 'رسم يدوي' },
              { id: 'upload', label: 'رفع صورة توقيع' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSignMode(m.id as typeof signMode)}
                className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  signMode === m.id ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {signMode === 'handwritten' && (
            <SignatureStudioPanel
              name={selectedName}
              onNameChange={setSelectedName}
              selectedStyleId={selectedHandSigId}
              onSelectStyleId={setSelectedHandSigId}
              color={signColor}
              onColorChange={setSignColor}
              penType={handSigPen}
              onPenTypeChange={setHandSigPen}
              strokeWeight={handSigWeight}
              onStrokeWeightChange={setHandSigWeight}
              includeFlourish={handSigFlourish}
              onIncludeFlourishChange={setHandSigFlourish}
              extraTiltDeg={handSigTilt}
              onExtraTiltDegChange={setHandSigTilt}
              variationSeed={handSigSeed}
              onShuffle={() => setHandSigSeed((s) => s + 1)}
            />
          )}

          {signMode === 'name' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input value={selectedName} onChange={(e) => setSelectedName(e.target.value)} placeholder="اكتب اسمك أو اختر من القائمة" className="nova-input font-amiri text-xl" />
                <input value={signSearch} onChange={(e) => setSignSearch(e.target.value)} placeholder="ابحث في 600 اسم جاهز..." className="nova-input" />
              </div>
              <div className="max-h-40 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                {filteredNames.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSelectedName(n)}
                    className={`py-1.5 px-2 rounded-lg text-sm font-amiri text-center truncate cursor-pointer ${
                      selectedName === n ? 'bg-[#0f766e] text-white' : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-teal-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}

          {signMode === 'draw' && (
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <input type="color" value={signColor} onChange={(e) => setSignColor(e.target.value)} className="w-10 h-10 rounded cursor-pointer" />
                <button type="button" onClick={clearCanvas} className="nova-btn-secondary">
                  <Eraser className="w-4 h-4" />
                  <span>مسح اللوحة</span>
                </button>
              </div>
              <canvas
                ref={canvasRef}
                width={700}
                height={200}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={() => setIsDrawing(false)}
                onPointerCancel={() => setIsDrawing(false)}
                className="w-full h-44 bg-white border border-slate-300 dark:border-slate-700 rounded-xl touch-none cursor-crosshair"
              />
            </div>
          )}

          {signMode === 'upload' && (
            <FileDrop files={sigImgFiles} onFilesChange={setSigImgFiles} accept="image/*" label="ارفع صورة التوقيع (PNG شفاف مفضّل)" />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{f.applyScopeLabel}:</span>
              {([
                { id: 'single', label: f.scopeSinglePage },
                { id: 'last', label: f.scopeLastPage },
                { id: 'all', label: f.scopeAllPages },
              ] as const).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setSignScope(sc.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    signScope === sc.id ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={signIncludeDate}
                onChange={(e) => setSignIncludeDate(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{f.signIncludeDate}</span>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">الصفحة</label>
              <input
                type="number"
                disabled={signScope !== 'single'}
                min={1}
                max={Math.max(1, totalPages)}
                value={targetPage}
                onChange={(e) => setTargetPage(Number(e.target.value))}
                className="nova-input tabular-nums disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">الحجم {imgWidthPct}%</label>
              <input type="range" min={10} max={70} value={imgWidthPct} onChange={(e) => setImgWidthPct(Number(e.target.value))} className="w-full accent-[#0f766e] mt-3" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">أفقياً {posX}%</label>
              <input type="range" min={0} max={100} value={posX} onChange={(e) => setPosX(Number(e.target.value))} className="w-full accent-[#0f766e] mt-3" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">عمودياً {posY}%</label>
              <input type="range" min={0} max={100} value={posY} onChange={(e) => setPosY(Number(e.target.value))} className="w-full accent-[#0f766e] mt-3" />
            </div>
          </div>
        </div>
      )}

      {slug === 'comments-pdf' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="اكتب نص التعليق أو الملاحظة..."
              className="nova-input sm:col-span-2"
            />
            <select value={commentColor} onChange={(e) => setCommentColor(e.target.value)} className="nova-input">
              <option value="#fef3c7">أصفر ملاحظات</option>
              <option value="#dbeafe">أزرق هادئ</option>
              <option value="#dcfce7">أخضر موافقة</option>
              <option value="#fee2e2">أحمر تنبيه</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold mb-1">الصفحة</label>
              <input
                type="number"
                min={1}
                max={Math.max(1, totalPages)}
                value={targetPage}
                onChange={(e) => setTargetPage(Number(e.target.value))}
                className="nova-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">{f.commentPosX}: {commentX}%</label>
              <input type="range" min={0} max={90} value={commentX} onChange={(e) => setCommentX(Number(e.target.value))} className="w-full accent-[#0f766e]" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">{f.commentPosY}: {commentY}%</label>
              <input type="range" min={5} max={90} value={commentY} onChange={(e) => setCommentY(Number(e.target.value))} className="w-full accent-[#0f766e]" />
            </div>
            <button
              type="button"
              onClick={() => {
                if (!commentText.trim()) return;
                setComments((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    page: targetPage,
                    text: commentText.trim(),
                    color: commentColor,
                    xPct: commentX,
                    yPct: commentY,
                  },
                ]);
                setCommentText('');
              }}
              className="nova-btn-secondary"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة تعليق للقائمة</span>
            </button>
          </div>
          {comments.length > 0 && (
            <div className="space-y-2">
              {comments.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700" style={{ backgroundColor: c.color }}>
                  <p className="text-sm font-medium text-slate-900 tabular-nums">ص {c.page} ({c.xPct}%, {c.yPct}%): {c.text}</p>
                  <button type="button" onClick={() => setComments((p) => p.filter((item) => item.id !== c.id))} className="text-rose-700 p-1 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {slug === 'header-footer' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500">{f.hfTokenHint}</p>

          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
              {f.hfHeaderSection}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input value={hfTopRight} onChange={(e) => setHfTopRight(e.target.value)} placeholder={f.hfRightSlot} className="nova-input text-xs" dir="auto" />
              <input value={hfTopCenter} onChange={(e) => setHfTopCenter(e.target.value)} placeholder={f.hfCenterSlot} className="nova-input text-xs" dir="auto" />
              <input value={hfTopLeft} onChange={(e) => setHfTopLeft(e.target.value)} placeholder={f.hfLeftSlot} className="nova-input text-xs" dir="auto" />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
              {f.hfFooterSection}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input value={hfBotRight} onChange={(e) => setHfBotRight(e.target.value)} placeholder={f.hfRightSlot} className="nova-input text-xs" dir="auto" />
              <input value={hfBotCenter} onChange={(e) => setHfBotCenter(e.target.value)} placeholder={f.hfCenterSlot} className="nova-input text-xs" dir="auto" />
              <input value={hfBotLeft} onChange={(e) => setHfBotLeft(e.target.value)} placeholder={f.hfLeftSlot} className="nova-input text-xs" dir="auto" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <div>
              <label className="block text-xs font-semibold mb-1 tabular-nums">{f.edFontSize}: {hfSize}pt</label>
              <input type="range" min={8} max={18} value={hfSize} onChange={(e) => setHfSize(Number(e.target.value))} className="w-full accent-[#0f766e]" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">{f.numColorLabel}</label>
              <input type="color" value={hfColor} onChange={(e) => setHfColor(e.target.value)} className="nova-input p-1 h-10 cursor-pointer" />
            </div>
            <div className="flex flex-col gap-1.5 pt-2">
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer">
                <input type="checkbox" checked={hfDivider} onChange={(e) => setHfDivider(e.target.checked)} className="accent-[#0f766e]" />
                <span>{f.hfDividerLine}</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer">
                <input type="checkbox" checked={hfSkipFirst} onChange={(e) => setHfSkipFirst(e.target.checked)} className="accent-[#0f766e]" />
                <span>{f.numSkipFirst}</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {loading && <ProgressBar value={progress} label={progressLabel || undefined} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || !files[0]}
        onClick={() => {
          if (slug === 'compress-pdf') return runCompress();
          if (slug === 'page-numbers') return runPageNumbers();
          if (slug === 'watermark') return runWatermark();
          if (slug === 'add-text') return runAddText();
          if (slug === 'add-image') return runAddImage();
          if (slug === 'add-qr-pdf') return runAddQr();
          if (slug === 'repair-pdf') return runRepair();
          if (slug === 'sign-pdf') return runSign();
          if (slug === 'comments-pdf') return runComments();
          if (slug === 'header-footer') return runHeaderFooter();
        }}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : slug === 'sign-pdf' ? (
          <PenTool className="w-4 h-4" />
        ) : slug === 'add-qr-pdf' ? (
          <QrCode className="w-4 h-4" />
        ) : (
          <Eye className="w-4 h-4" />
        )}
        <span>
          {slug === 'compress-pdf'
            ? x.compressButton
            : slug === 'sign-pdf'
            ? 'تطبيق التوقيع ومعاينة PDF'
            : slug === 'add-qr-pdf'
            ? 'إضافة رمز QR ومعاينة PDF'
            : 'تنفيذ ومعاينة PDF'}
        </span>
      </button>
    </div>
  );
}

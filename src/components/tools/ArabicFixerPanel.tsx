import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import {
  ArrowUpDown,
  Check,
  Columns2,
  Copy,
  Download,
  Eye,
  FileText,
  FileUp,
  Loader2,
  Replace,
  ScanText,
  Sparkles,
  Trash2,
  Type,
  Wand2,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import {
  baseName,
  canvasToBytes,
  detectGarbledPdfText,
  downloadText,
  ensureArabicFontLoaded,
  fixArabicText,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import { extractPdfPagesText } from '@/src/lib/pdfWorker';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';

interface FixedPageItem {
  pageNum: number;
  raw: string;
  fixed: string;
}

const ARABIC_FONTS = [
  { id: 'amiri', label: 'أميري — نسخ (Amiri)', css: "'Amiri', serif" },
  { id: 'cairo', label: 'القاهرة — حديث (Cairo)', css: "'Cairo', sans-serif" },
  { id: 'tajawal', label: 'تجوال — واضح (Tajawal)', css: "'Tajawal', sans-serif" },
  { id: 'almarai', label: 'المراعي — رسمي (Almarai)', css: "'Almarai', sans-serif" },
  { id: 'scheherazade', label: 'شهرزاد — كتب (Scheherazade)', css: "'Scheherazade New', serif" },
  { id: 'ruqaa', label: 'عارف رقعة (Aref Ruqaa)', css: "'Aref Ruqaa', serif" },
] as const;

type FixOptions = {
  reverseLines: boolean;
  reverseWords: boolean;
  fixSpaces: boolean;
  fixPunctuation: boolean;
  removeTatweel: boolean;
  removeDiacritics: boolean;
  normalizeAlif: boolean;
  mergeLines: boolean;
  prettifyBullets: boolean;
  normalizePersian: boolean;
  stripPageNumbers: boolean;
  normalizeDigits: 'keep' | 'arabic' | 'western';
};

function applyFullArabicFix(input: string, opts: FixOptions): string {
  let working = input;

  if (opts.normalizePersian) {
    working = working
      .replace(/[\u06CC\u0649]/g, (ch, idx, str) => {
        // Convert Persian Yeh (ی) always to Arabic ي, keep Alef Maqsura (ى) intact
        if (ch === '\u06CC') return 'ي';
        const next = str[idx + 1] || '';
        return /[\u0621-\u064A]/.test(next) ? 'ي' : ch;
      })
      .replace(/\u06A9/g, 'ك')
      .replace(/\u06BE|\u06C1|\u06D5/g, 'ه')
      .replace(/\u06BA/g, 'ن');
  }

  let out = fixArabicText(working, {
    reverseLines: opts.reverseLines,
    reverseWords: opts.reverseWords,
    fixSpaces: opts.fixSpaces,
    fixPunctuation: opts.fixPunctuation,
    normalizeAlif: opts.normalizeAlif,
    removeTatweel: opts.removeTatweel,
    removeDiacritics: opts.removeDiacritics,
    mergeLines: opts.mergeLines,
    prettifyBullets: opts.prettifyBullets,
    normalizeDigits: opts.normalizeDigits,
  });

  if (opts.stripPageNumbers) {
    out = out
      .split('\n')
      .filter((line) => !/^\s*(?:صفحة|ص|page)?\s*[-–—]?\s*[\d٠-٩]{1,4}\s*[-–—]?\s*$/i.test(line))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return out;
}

/** Detect if lines look character-reversed so one-click Auto Fix picks the smartest settings */
function looksReversedArabic(text: string): boolean {
  const sampleLines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 4 && /[\u0621-\u064A]/.test(l))
    .slice(0, 20);
  if (sampleLines.length === 0) return false;
  let endingWithAl = 0;
  let startingWithTaMarbuta = 0;
  for (const line of sampleLines) {
    if (/لا\s*$|لا\s/.test(line)) endingWithAl++;
    if (/(?:^|\s)[ةى]/.test(line)) startingWithTaMarbuta++;
  }
  return endingWithAl >= 2 || startingWithTaMarbuta >= 2;
}

export function ArabicFixerPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();

  const [inputMode, setInputMode] = useState<'upload' | 'paste'>('upload');
  const [files, setFiles] = useState<File[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState(0);
  const [garbledNotice, setGarbledNotice] = useState('');
  const [isEmptyPdf, setIsEmptyPdf] = useState(false);

  // Page-by-page storage when uploading PDF/TXT
  const [pages, setPages] = useState<FixedPageItem[]>([]);
  const [activePageIdx, setActivePageIdx] = useState<number>(-1); // -1 = all pages combined

  // Classic paste text state
  const [rawArabic, setRawArabic] = useState('');
  const [fixedArabic, setFixedArabic] = useState('');

  // Repair options
  const [liveAutoFix, setLiveAutoFix] = useState(true);
  const [reverseLines, setReverseLines] = useState(false);
  const [reverseWords, setReverseWords] = useState(false);
  const [fixSpaces, setFixSpaces] = useState(true);
  const [fixPunctuation, setFixPunctuation] = useState(true);
  const [removeTatweel, setRemoveTatweel] = useState(true);
  const [removeDiacritics, setRemoveDiacritics] = useState(false);
  const [normalizeAlif, setNormalizeAlif] = useState(false);
  const [mergeLines, setMergeLines] = useState(false);
  const [prettifyBullets, setPrettifyBullets] = useState(true);
  const [normalizePersian, setNormalizePersian] = useState(true);
  const [stripPageNumbers, setStripPageNumbers] = useState(false);
  const [normalizeDigits, setNormalizeDigits] = useState<'keep' | 'arabic' | 'western'>('keep');

  // Editor utilities
  const [showCompare, setShowCompare] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');

  // Export PDF styling options
  const [pdfFontId, setPdfFontId] = useState<string>('amiri');
  const [pdfFontSize, setPdfFontSize] = useState<number>(15);
  const [pdfLineHeight, setPdfLineHeight] = useState<number>(1.9);
  const [pdfAlign, setPdfAlign] = useState<'right' | 'justify' | 'center'>('right');
  const [pdfTitle, setPdfTitle] = useState('');
  const [pdfIncludePageNums, setPdfIncludePageNums] = useState(true);
  const [pdfKeepPageBreaks, setPdfKeepPageBreaks] = useState(true);
  const [customFilename, setCustomFilename] = useState('nova-arabic-fixed');

  // UI feedback
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [copied, setCopied] = useState(false);
  const lastAutoLoadedFileRef = useRef<File | null>(null);

  const opts: FixOptions = useMemo(
    () => ({
      reverseLines,
      reverseWords,
      fixSpaces,
      fixPunctuation,
      removeTatweel,
      removeDiacritics,
      normalizeAlif,
      mergeLines,
      prettifyBullets,
      normalizePersian,
      stripPageNumbers,
      normalizeDigits,
    }),
    [
      reverseLines,
      reverseWords,
      fixSpaces,
      fixPunctuation,
      removeTatweel,
      removeDiacritics,
      normalizeAlif,
      mergeLines,
      prettifyBullets,
      normalizePersian,
      stripPageNumbers,
      normalizeDigits,
    ]
  );

  // Consume any PDF handed off from another tool
  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setInputMode('upload');
      setFiles([incoming]);
      setCustomFilename(`${baseName(incoming.name) || 'document'}-fixed`);
      setSuccess(`تم استلام الملف "${incoming.name}" وجاهز للاستخراج والتصحيح.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-extract text when a PDF or TXT file is uploaded
  useEffect(() => {
    const file = files[0];
    if (!file) {
      lastAutoLoadedFileRef.current = null;
      return;
    }
    if (lastAutoLoadedFileRef.current === file) return;
    lastAutoLoadedFileRef.current = file;

    let cancelled = false;
    (async () => {
      setExtracting(true);
      setExtractProgress(8);
      setError('');
      setSuccess('');
      setGarbledNotice('');
      setIsEmptyPdf(false);
      setCustomFilename(`${baseName(file.name) || 'document'}-fixed`);

      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.txt') || file.type === 'text/plain') {
          const text = await file.text();
          if (cancelled) return;
          const fixed = applyFullArabicFix(text, opts);
          setPages([{ pageNum: 1, raw: text, fixed }]);
          setActivePageIdx(0);
          setRawArabic(text);
          setFixedArabic(fixed);
          setExtractProgress(100);
          setSuccess(`تم تحميل ملف النص "${file.name}" بنجاح. يمكنك التعديل والتصحيح ثم التصدير.`);
          return;
        }

        const buf = await file.arrayBuffer();
        const extracted = await extractPdfPagesText(buf, (pct) => {
          if (!cancelled) setExtractProgress(Math.max(10, Math.round(pct)));
        });
        if (cancelled) return;

        const combinedRaw = extracted.map((p) => p.text).join('\n\n');
        const quality = detectGarbledPdfText(combinedRaw);
        const autoReversed = looksReversedArabic(combinedRaw);

        const effectiveOpts: FixOptions = autoReversed
          ? { ...opts, reverseLines: true }
          : opts;
        if (autoReversed) setReverseLines(true);

        const builtPages: FixedPageItem[] = extracted.map((p) => ({
          pageNum: p.pageNumber,
          raw: p.text,
          fixed: applyFullArabicFix(p.text, effectiveOpts),
        }));

        setPages(builtPages);
        setActivePageIdx(builtPages.length > 1 ? -1 : 0);
        setRawArabic(builtPages.map((p) => `--- صفحة ${p.pageNum} ---\n${p.raw}`).join('\n\n'));
        setFixedArabic(builtPages.map((p) => p.fixed).join('\n\n'));

        if (quality.isEmpty) {
          setIsEmptyPdf(true);
          setGarbledNotice(quality.reason);
        } else if (quality.isGarbled) {
          setGarbledNotice(
            'اكتشفنا مشاكل في ترميز خط PDF الأصلي (مثل عكس الحروف أو تلف بعض المحارف). يمكنك استخدام أزرار التصحيح السريع والبحث والاستبدال لإصلاحها، أو التوجه لأداة OCR للقراءة البصرية.'
          );
        } else {
          setSuccess(
            `تم استخراج ${builtPages.length} صفحة من "${file.name}" وتصحيح النص العربي مبدئياً. يمكنك تعديل أي سطر بحرية قبل الحفظ.`
          );
        }
      } catch {
        if (!cancelled) {
          setError('تعذر قراءة الملف. تأكد أنه ملف PDF غير محمي بكلمة مرور أو ملف TXT.');
        }
      } finally {
        if (!cancelled) {
          setExtracting(false);
          setExtractProgress(100);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  // Live auto-fix whenever options change in paste mode (or re-fix pages explicitly via button/toggle)
  useEffect(() => {
    if (!liveAutoFix) return;
    if (inputMode === 'paste') {
      if (!rawArabic.trim()) {
        setFixedArabic('');
        return;
      }
      setFixedArabic(applyFullArabicFix(rawArabic, opts));
    } else if (pages.length > 0) {
      setPages((prev) =>
        prev.map((p) => ({
          ...p,
          fixed: applyFullArabicFix(p.raw, opts),
        }))
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts, liveAutoFix, inputMode]);

  useEffect(() => {
    if (inputMode !== 'paste' || !liveAutoFix) return;
    if (!rawArabic.trim()) {
      setFixedArabic('');
      return;
    }
    setFixedArabic(applyFullArabicFix(rawArabic, opts));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawArabic]);

  const currentFixedText = useMemo(() => {
    if (inputMode === 'paste') return fixedArabic;
    if (pages.length === 0) return '';
    if (activePageIdx >= 0 && pages[activePageIdx]) return pages[activePageIdx].fixed;
    return pages
      .map((p) => (pages.length > 1 ? `--- صفحة ${p.pageNum} ---\n${p.fixed}` : p.fixed))
      .join('\n\n');
  }, [inputMode, fixedArabic, pages, activePageIdx]);

  const currentRawText = useMemo(() => {
    if (inputMode === 'paste') return rawArabic;
    if (pages.length === 0) return '';
    if (activePageIdx >= 0 && pages[activePageIdx]) return pages[activePageIdx].raw;
    return pages
      .map((p) => (pages.length > 1 ? `--- صفحة ${p.pageNum} ---\n${p.raw}` : p.raw))
      .join('\n\n');
  }, [inputMode, rawArabic, pages, activePageIdx]);

  const fullFixedTextForExport = useMemo(() => {
    if (inputMode === 'paste') return fixedArabic;
    if (pages.length === 0) return '';
    return pages.map((p) => p.fixed).join('\n\n');
  }, [inputMode, fixedArabic, pages]);

  const handleEditFixedText = (value: string) => {
    if (inputMode === 'paste') {
      setFixedArabic(value);
      return;
    }
    if (activePageIdx >= 0 && pages[activePageIdx]) {
      setPages((prev) =>
        prev.map((p, idx) => (idx === activePageIdx ? { ...p, fixed: value } : p))
      );
      return;
    }
    // Split back by "--- صفحة N ---" markers if editing combined view
    const sections = value.split(/\n*---\s*صفحة\s*\d+\s*---\n*/).filter((_, i) => i > 0 || !value.trimStart().startsWith('---'));
    if (sections.length === pages.length) {
      setPages((prev) => prev.map((p, idx) => ({ ...p, fixed: sections[idx] ?? p.fixed })));
    } else {
      setPages([{ pageNum: 1, raw: pages.map((p) => p.raw).join('\n\n'), fixed: value }]);
      setActivePageIdx(0);
    }
  };

  const applyPreset = (preset: 'smart' | 'chars' | 'words' | 'clean') => {
    if (preset === 'smart') {
      const sample = inputMode === 'paste' ? rawArabic : pages.map((p) => p.raw).join('\n');
      setReverseLines(looksReversedArabic(sample));
      setReverseWords(false);
      setFixSpaces(true);
      setFixPunctuation(true);
      setRemoveTatweel(true);
      setNormalizePersian(true);
      setMergeLines(true);
      setPrettifyBullets(true);
      setNormalizeAlif(false);
      setRemoveDiacritics(false);
    } else if (preset === 'chars') {
      setReverseLines(true);
      setReverseWords(false);
      setFixSpaces(true);
      setFixPunctuation(true);
      setNormalizePersian(true);
    } else if (preset === 'words') {
      setReverseLines(false);
      setReverseWords(true);
      setFixSpaces(true);
      setFixPunctuation(true);
      setNormalizePersian(true);
    } else {
      setReverseLines(false);
      setReverseWords(false);
      setFixSpaces(true);
      setFixPunctuation(true);
      setRemoveTatweel(true);
      setNormalizePersian(true);
    }
    setSuccess('تم تطبيق الإعداد الجاهز وتحديث النص فوراً.');
  };

  const handleManualFix = () => {
    const hasData = inputMode === 'paste' ? Boolean(rawArabic.trim()) : pages.length > 0;
    if (!hasData) {
      return setError(inputMode === 'paste' ? 'الصق النص العربي أولاً.' : 'ارفع ملف PDF أو TXT أولاً.');
    }
    setError('');
    if (inputMode === 'paste') {
      setFixedArabic(applyFullArabicFix(rawArabic, opts));
    } else {
      setPages((prev) => prev.map((p) => ({ ...p, fixed: applyFullArabicFix(p.raw, opts) })));
    }
    setSuccess('تم إعادة تصحيح النص وفق الخيارات الحالية.');
  };

  const findMatchCount = useMemo(() => {
    if (!findText) return 0;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (currentFixedText.match(new RegExp(escaped, 'g')) || []).length;
  }, [findText, currentFixedText]);

  const handleReplaceAll = () => {
    if (!findText) return;
    const target = inputMode === 'paste' ? fixedArabic : pages.map((p) => p.fixed).join('');
    if (!target.includes(findText)) {
      return setError(`لم يُعثر على "${findText}" داخل النص الحالي.`);
    }
    setError('');
    let count = 0;
    const doReplace = (str: string) => {
      const parts = str.split(findText);
      count += parts.length - 1;
      return parts.join(replaceText);
    };
    if (inputMode === 'paste') {
      setFixedArabic(doReplace(fixedArabic));
    } else if (activePageIdx >= 0 && pages[activePageIdx]) {
      setPages((prev) =>
        prev.map((p, idx) => (idx === activePageIdx ? { ...p, fixed: doReplace(p.fixed) } : p))
      );
    } else {
      setPages((prev) => prev.map((p) => ({ ...p, fixed: doReplace(p.fixed) })));
    }
    setSuccess(`تم استبدال ${count} موضع بنجاح.`);
  };

  const stats = useMemo(() => {
    const trimmed = fullFixedTextForExport.trim();
    if (!trimmed) return { words: 0, chars: 0, lines: 0 };
    return {
      words: trimmed.split(/\s+/).filter(Boolean).length,
      chars: trimmed.length,
      lines: trimmed.split('\n').length,
    };
  }, [fullFixedTextForExport]);

  const selectedFont = useMemo(
    () => ARABIC_FONTS.find((f) => f.id === pdfFontId) ?? ARABIC_FONTS[0],
    [pdfFontId]
  );

  const handleDownloadWordDoc = () => {
    if (!fullFixedTextForExport.trim()) return;
    const escapeHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const blocks =
      inputMode === 'upload' && pages.length > 0 && pdfKeepPageBreaks
        ? pages
            .map(
              (p, i) =>
                `${i > 0 ? '<br style="page-break-before:always"/>' : ''}${p.fixed
                  .split('\n')
                  .map((line) => `<p style="margin:0 0 8pt 0;text-align:${pdfAlign};">${escapeHtml(line) || '&nbsp;'}</p>`)
                  .join('')}`
            )
            .join('\n')
        : fullFixedTextForExport
            .split('\n')
            .map((line) => `<p style="margin:0 0 8pt 0;text-align:${pdfAlign};">${escapeHtml(line) || '&nbsp;'}</p>`)
            .join('\n');

    const titleHtml = pdfTitle.trim()
      ? `<h1 style="text-align:center;color:#0f766e;margin-bottom:16pt;">${escapeHtml(pdfTitle.trim())}</h1>`
      : '';

    const docHtml = `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>${escapeHtml(customFilename || 'arabic-fixed')}</title></head>
<body style="font-family:${selectedFont.css};font-size:${pdfFontSize}pt;line-height:${pdfLineHeight};color:#0f172a;direction:rtl;padding:24pt;">
${titleHtml}
${blocks}
</body></html>`;

    const blob = new Blob(['\uFEFF', docHtml], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(customFilename.trim() || 'nova-arabic-fixed').replace(/\.(doc|pdf|txt)$/i, '')}.doc`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSuccess('تم تحميل مستند Word (.doc) بالخط العربي الصحيح.');
  };

  /** Export crisp multi-page RTL Arabic PDF via safeHtml2Canvas with clean line-aware page breaks */
  const handleExportPdf = async () => {
    const contentBlocks =
      inputMode === 'upload' && pages.length > 0 && pdfKeepPageBreaks
        ? pages.map((p) => p.fixed.trim() ? p.fixed : ' ')
        : [fullFixedTextForExport.trim()];

    if (contentBlocks.every((b) => !b.trim())) {
      return setError('لا يوجد نص مصحح للتصدير.');
    }

    setLoading(true);
    setError('');
    setSuccess('');

    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    host.style.width = '794px';
    host.style.backgroundColor = '#ffffff';
    host.style.zIndex = '-1';
    host.style.pointerEvents = 'none';

    try {
      await ensureArabicFontLoaded();
      document.body.appendChild(host);

      const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
      const pageW = pdf.internal.pageSize.getWidth(); // 210
      const pageH = pdf.internal.pageSize.getHeight(); // 297
      const marginX = 12;
      const marginY = 12;
      const availW = pageW - marginX * 2;
      const availH = pageH - marginY * 2 - (pdfIncludePageNums ? 8 : 0);

      let outPageCount = 0;

      const addCanvasSliced = async (canvas: HTMLCanvasElement) => {
        const pxPerMm = canvas.width / availW;
        const targetSlicePx = Math.floor(availH * pxPerMm);
        const fullCtx = canvas.getContext('2d', { willReadFrequently: true });

        const findBreak = (desiredY: number) => {
          if (!fullCtx) return Math.min(canvas.height, desiredY);
          const up = Math.min(180, Math.floor(targetSlicePx * 0.25));
          const start = Math.max(20, Math.floor(desiredY - up));
          const end = Math.min(canvas.height - 20, Math.floor(desiredY + 24));
          let bestY = Math.min(canvas.height, desiredY);
          let bestDark = Infinity;
          const stepX = 8;
          for (let y = end; y >= start; y -= 2) {
            const row = fullCtx.getImageData(0, y, canvas.width, 1).data;
            let dark = 0;
            for (let x = 0; x < canvas.width; x += stepX) {
              const idx = x * 4;
              if (row[idx] < 245 || row[idx + 1] < 245 || row[idx + 2] < 245) dark++;
            }
            if (dark === 0) return y;
            if (dark < bestDark) {
              bestDark = dark;
              bestY = y;
            }
          }
          return bestY;
        };

        let yCursor = 0;
        while (yCursor < canvas.height - 6) {
          const isLast = yCursor + targetSlicePx >= canvas.height;
          const breakY = isLast ? canvas.height : findBreak(yCursor + targetSlicePx);
          const sliceH = Math.max(20, breakY - yCursor);

          const pCanvas = document.createElement('canvas');
          pCanvas.width = canvas.width;
          pCanvas.height = sliceH;
          const pCtx = pCanvas.getContext('2d')!;
          pCtx.fillStyle = '#ffffff';
          pCtx.fillRect(0, 0, pCanvas.width, pCanvas.height);
          pCtx.drawImage(canvas, 0, yCursor, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
          const jpg = await canvasToBytes(pCanvas, 'image/jpeg', 0.94);
          releaseCanvas(pCanvas);

          const drawH = (sliceH / canvas.width) * availW;
          if (outPageCount > 0) pdf.addPage();
          outPageCount++;
          pdf.addImage(jpg, 'JPEG', marginX, marginY, availW, Math.min(availH, drawH), undefined, 'FAST');

          yCursor += sliceH;
          await yieldToMain();
        }
      };

      for (let bIdx = 0; bIdx < contentBlocks.length; bIdx++) {
        host.replaceChildren();
        const sheet = document.createElement('div');
        sheet.setAttribute('dir', 'rtl');
        sheet.style.width = '794px';
        sheet.style.boxSizing = 'border-box';
        sheet.style.padding = '36px 46px';
        sheet.style.backgroundColor = '#ffffff';
        sheet.style.color = '#0f172a';
        sheet.style.fontFamily = selectedFont.css;
        sheet.style.fontSize = `${Math.round(pdfFontSize * 1.32)}px`;
        sheet.style.lineHeight = String(pdfLineHeight);
        sheet.style.textAlign = pdfAlign;

        if (bIdx === 0 && pdfTitle.trim()) {
          const h1 = document.createElement('h1');
          h1.textContent = pdfTitle.trim();
          h1.style.fontSize = `${Math.round(pdfFontSize * 1.9)}px`;
          h1.style.fontWeight = '700';
          h1.style.color = '#0f766e';
          h1.style.textAlign = 'center';
          h1.style.margin = '0 0 22px 0';
          h1.style.paddingBottom = '12px';
          h1.style.borderBottom = '2px solid #ccfbf1';
          h1.style.lineHeight = '1.5';
          sheet.appendChild(h1);
        }

        const lines = contentBlocks[bIdx].split('\n');
        for (const line of lines) {
          const p = document.createElement('p');
          p.style.margin = line.trim() ? '0 0 8px 0' : '0 0 12px 0';
          p.style.minHeight = line.trim() ? 'auto' : '10px';
          p.style.whiteSpace = 'pre-wrap';
          p.style.wordBreak = 'break-word';
          p.textContent = line;
          sheet.appendChild(p);
        }

        host.appendChild(sheet);
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        await yieldToMain();

        const estH = Math.max(100, sheet.scrollHeight);
        const safeScale = Math.max(1.4, Math.min(2.0, 9000 / estH));
        const canvas = await safeHtml2Canvas(sheet, {
          scale: safeScale,
          width: 794,
          windowWidth: 1024,
          scrollX: 0,
          scrollY: 0,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false,
          onclone: (_clonedDoc, clonedEl) => {
            const parent = clonedEl.parentElement;
            if (parent) {
              parent.style.position = 'static';
              parent.style.left = '0';
              parent.style.top = '0';
              parent.style.zIndex = '0';
            }
          },
        });

        await addCanvasSliced(canvas);
        releaseCanvas(canvas);
      }

      if (pdfIncludePageNums && outPageCount > 0) {
        for (let p = 1; p <= outPageCount; p++) {
          pdf.setPage(p);
          pdf.setFontSize(9);
          pdf.setTextColor(100, 116, 139);
          pdf.text(`${p} / ${outPageCount}`, pageW / 2, pageH - 6, { align: 'center' });
        }
      }

      const outBytes = new Uint8Array(pdf.output('arraybuffer'));
      const outName = `${(customFilename.trim() || 'nova-arabic-fixed').replace(/\.pdf$/i, '')}.pdf`;
      onPreview({
        kind: 'pdf',
        filename: outName,
        bytes: outBytes,
        mime: 'application/pdf',
        originalSize: files[0]?.size,
        summaryNote: `${outPageCount} صفحة · ${selectedFont.label.split(' ')[0]}`,
      });
      setSuccess(`تم إنشاء ملف PDF عربي نظيف مكوّن من ${outPageCount} صفحة — راجعه بالأسفل قبل التحميل.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تصدير ملف PDF العربي.');
    } finally {
      host.remove();
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Input Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'upload', label: 'رفع ملف PDF أو TXT', icon: FileUp },
          { id: 'paste', label: 'لصق النص يدوياً', icon: Type },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setInputMode(tab.id as 'upload' | 'paste')}
              className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                inputMode === tab.id
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Upload Mode */}
      {inputMode === 'upload' && (
        <div className="space-y-3">
          <FileDrop
            accept="application/pdf,.pdf,text/plain,.txt"
            files={files}
            onFilesChange={setFiles}
            label="ارفع ملف PDF أو TXT لتصحيح خطه ونصه العربي وتعديله"
          />

          {extracting && (
            <ProgressBar
              value={extractProgress}
              label="جارٍ استخراج النص العربي من صفحات الملف..."
            />
          )}

          {garbledNotice && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
              <span>{garbledNotice}</span>
              <Link
                to="/ocr"
                className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg bg-amber-600 text-white text-xs font-bold whitespace-nowrap shrink-0 hover:bg-amber-700"
              >
                <ScanText className="w-3.5 h-3.5" />
                <span>{isEmptyPdf ? 'استخدم OCR' : 'فتح أداة OCR'}</span>
              </Link>
            </div>
          )}

          {pages.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5">
                <button
                  type="button"
                  onClick={() => setActivePageIdx(-1)}
                  className={`min-h-[30px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                    activePageIdx === -1
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  الكل ({pages.length} ص)
                </button>
                {pages.map((p, idx) => (
                  <button
                    key={p.pageNum}
                    type="button"
                    onClick={() => setActivePageIdx(idx)}
                    className={`min-h-[30px] px-2.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                      activePageIdx === idx
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    ص {p.pageNum}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setFiles([]);
                  setPages([]);
                  setGarbledNotice('');
                  setIsEmptyPdf(false);
                  setRawArabic('');
                  setFixedArabic('');
                }}
                className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح الملف</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Paste Mode */}
      {inputMode === 'paste' && (
        <div>
          <label className="block text-sm font-bold mb-1.5">النص العربي المراد تصحيحه</label>
          <textarea
            rows={5}
            value={rawArabic}
            onChange={(e) => setRawArabic(e.target.value)}
            placeholder="الصق النص المنسوخ من PDF هنا..."
            className="nova-input resize-y"
          />
        </div>
      )}

      {/* Smart One-Tap Presets */}
      <div className="p-3 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] space-y-2">
        <span className="text-xs font-extrabold text-[#0f766e] dark:text-[#2dd4bf] inline-flex items-center gap-1.5">
          <Wand2 className="w-3.5 h-3.5" />
          إصلاحات سريعة بنقرة واحدة
        </span>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'smart', label: 'تصحيح ذكي تلقائي' },
            { id: 'chars', label: 'إصلاح الأحرف المعكوسة' },
            { id: 'words', label: 'إصلاح الكلمات المعكوسة' },
            { id: 'clean', label: 'تنظيف الخط والمسافات' },
          ].map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id as 'smart' | 'chars' | 'words' | 'clean')}
              className="min-h-[32px] px-3 rounded-lg bg-white dark:bg-slate-800 border border-[#0f766e]/35 text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] whitespace-nowrap shrink-0 cursor-pointer hover:bg-[#ccfbf1]/40 transition-colors"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Detailed Repair Options */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs sm:text-sm font-medium">
        {[
          { label: 'عكس ترتيب الأحرف في كل سطر', state: reverseLines, set: setReverseLines },
          { label: 'عكس ترتيب الكلمات في السطر', state: reverseWords, set: setReverseWords },
          { label: 'دمج الأسطر المقطوعة في فقرات', state: mergeLines, set: setMergeLines },
          { label: 'توحيد حروف الفارسية (ی/ک ← ي/ك)', state: normalizePersian, set: setNormalizePersian },
          { label: 'تنظيف المسافات الزائدة', state: fixSpaces, set: setFixSpaces },
          { label: 'تصحيح علامات الترقيم العربية', state: fixPunctuation, set: setFixPunctuation },
          { label: 'إزالة التطويل (ــــ)', state: removeTatweel, set: setRemoveTatweel },
          { label: 'إزالة التشكيل والحركات', state: removeDiacritics, set: setRemoveDiacritics },
          { label: 'توحيد الهمزات (أإآ ← ا)', state: normalizeAlif, set: setNormalizeAlif },
          { label: 'ترتيب النقاط والقوائم (•)', state: prettifyBullets, set: setPrettifyBullets },
          { label: 'إزالة أرقام الصفحات المنفردة', state: stripPageNumbers, set: setStripPageNumbers },
        ].map((opt) => (
          <label
            key={opt.label}
            className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer"
          >
            <input
              type="checkbox"
              checked={opt.state}
              onChange={(e) => opt.set(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>

      {/* Digits + Live Toggle + Manual Re-run */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label className="text-sm font-bold whitespace-nowrap">الأرقام:</label>
          <select
            value={normalizeDigits}
            onChange={(e) => setNormalizeDigits(e.target.value as typeof normalizeDigits)}
            className="nova-input w-48"
          >
            <option value="keep">الإبقاء كما هي</option>
            <option value="arabic">تحويل إلى عربية (١٢٣)</option>
            <option value="western">تحويل إلى غربية (123)</option>
          </select>
        </div>

        <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            checked={liveAutoFix}
            onChange={(e) => setLiveAutoFix(e.target.checked)}
            className="accent-[#0f766e]"
          />
          <span>تصحيح تلقائي مباشر</span>
        </label>

        <button type="button" onClick={handleManualFix} className="nova-btn-primary">
          <Sparkles className="w-4 h-4" />
          <span>تصحيح النص الآن</span>
        </button>
      </div>

      <StatusAlert error={error} success={success} />

      {/* Editor, Find/Replace, Compare & Export */}
      {(currentFixedText || pages.length > 0) && (
        <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          {/* Stats & View Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
            <div className="flex flex-wrap items-center gap-3">
              <span>الكلمات: {stats.words}</span>
              <span>الأحرف: {stats.chars}</span>
              <span>الأسطر: {stats.lines}</span>
              {inputMode === 'upload' && pages.length > 0 && (
                <span>الصفحات: {pages.length}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowCompare((v) => !v)}
              className={`inline-flex items-center gap-1.5 min-h-[30px] px-3 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                showCompare
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>{showCompare ? 'إخفاء المقارنة' : 'مقارنة قبل / بعد'}</span>
            </button>
          </div>

          {/* Find & Replace */}
          <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <Replace className="w-4 h-4 text-[#0f766e] shrink-0" />
            <input
              value={findText}
              onChange={(e) => setFindText(e.target.value)}
              placeholder="بحث عن كلمة أو حرف تالف..."
              className="nova-input flex-1 min-w-[140px] py-1.5 text-xs"
            />
            <input
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              placeholder="استبدال بـ..."
              className="nova-input flex-1 min-w-[120px] py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={handleReplaceAll}
              disabled={!findText}
              className="min-h-[34px] px-3 rounded-lg bg-[#0f766e] text-white text-xs font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              استبدال الكل {findText ? `(${findMatchCount})` : ''}
            </button>
          </div>

          {/* Editable Textarea (+ Optional Side-by-Side Original) */}
          <div className={`grid gap-3 ${showCompare ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
            {showCompare && (
              <div className="space-y-1">
                <span className="text-xs font-bold text-slate-500">النص الأصلي قبل التصحيح</span>
                <textarea
                  rows={8}
                  readOnly
                  value={currentRawText}
                  className="nova-input resize-y text-sm leading-7 bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300"
                />
              </div>
            )}
            <div className="space-y-1">
              <span className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">
                النص المصحح (قابل للتعديل المباشر)
              </span>
              <textarea
                rows={8}
                value={currentFixedText}
                onChange={(e) => handleEditFixedText(e.target.value)}
                className="nova-input resize-y text-base sm:text-lg leading-9"
                style={{ fontFamily: selectedFont.css }}
              />
            </div>
          </div>

          {/* PDF Styling & Export Settings */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
              إعدادات الخط وتصدير ملف PDF العربي
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500">الخط العربي</label>
                <select
                  value={pdfFontId}
                  onChange={(e) => setPdfFontId(e.target.value)}
                  className="nova-input py-1.5 text-xs"
                >
                  {ARABIC_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500">
                  حجم الخط ({pdfFontSize}pt)
                </label>
                <input
                  type="range"
                  min={11}
                  max={22}
                  step={1}
                  value={pdfFontSize}
                  onChange={(e) => setPdfFontSize(Number(e.target.value))}
                  className="w-full accent-[#0f766e] mt-2"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500">
                  تباعد الأسطر ({pdfLineHeight})
                </label>
                <input
                  type="range"
                  min={1.4}
                  max={2.4}
                  step={0.1}
                  value={pdfLineHeight}
                  onChange={(e) => setPdfLineHeight(Number(e.target.value))}
                  className="w-full accent-[#0f766e] mt-2"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500">المحاذاة</label>
                <select
                  value={pdfAlign}
                  onChange={(e) => setPdfAlign(e.target.value as 'right' | 'justify' | 'center')}
                  className="nova-input py-1.5 text-xs"
                >
                  <option value="right">محاذاة لليمين</option>
                  <option value="justify">ضبط كامل</option>
                  <option value="center">توسيط</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                value={pdfTitle}
                onChange={(e) => setPdfTitle(e.target.value)}
                placeholder="عنوان اختياري أعلى المستند..."
                className="nova-input py-1.5 text-xs"
              />
              <input
                value={customFilename}
                onChange={(e) => setCustomFilename(e.target.value)}
                placeholder="اسم الملف عند الحفظ"
                className="nova-input py-1.5 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pdfIncludePageNums}
                  onChange={(e) => setPdfIncludePageNums(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>ترقيم الصفحات أسفل المستند</span>
              </label>
              {inputMode === 'upload' && pages.length > 1 && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pdfKeepPageBreaks}
                    onChange={(e) => setPdfKeepPageBreaks(e.target.checked)}
                    className="accent-[#0f766e]"
                  />
                  <span>الحفاظ على فواصل الصفحات الأصلية</span>
                </label>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(fullFixedTextForExport);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="nova-btn-secondary"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
            </button>
            {inputMode === 'paste' && (
              <button
                type="button"
                onClick={() => setRawArabic(fixedArabic)}
                className="nova-btn-secondary"
              >
                <ArrowUpDown className="w-4 h-4" />
                <span>تبديل المدخل بالمخرج</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                downloadText(
                  fullFixedTextForExport,
                  `${(customFilename.trim() || 'nova-arabic-fixed').replace(/\.txt$/i, '')}.txt`
                )
              }
              className="nova-btn-secondary"
            >
              <Download className="w-4 h-4" />
              <span>تحميل TXT</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadWordDoc}
              className="nova-btn-secondary"
            >
              <FileText className="w-4 h-4" />
              <span>تحميل Word (.doc)</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleExportPdf}
              className="nova-btn-primary"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
              <span>معاينة وتحميل PDF</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

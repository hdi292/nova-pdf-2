import { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import { createWorker } from 'tesseract.js';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  FileJson,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  ScanText,
  Shuffle,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import {
  baseName,
  canvasToBytes,
  detectGarbledPdfText,
  downloadText,
  ensureArabicFontLoaded,
  fixArabicText,
  getAdaptiveRenderScale,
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
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { escapeCsvCell } from '@/src/lib/sanitizeHtml';
import { parsePageRangeFilter } from '@/src/lib/tableExtractor';
import {
  buildLocalSmartQuestions,
  isUserAnswerCorrect,
  requestAiQuestions,
  type DifficultyPreference,
  type QuestionSourcePage,
  type QuestionType,
  type StudyQuestion,
  type StudyQuizBundle,
} from '@/src/lib/questionGenerator';

const TYPE_LABELS_AR: Record<QuestionType, string> = {
  mcq: 'اختيار من متعدد',
  tf: 'صح أم خطأ',
  fill: 'أكمل الفراغ',
  essay: 'مقالي / علّل',
};

const TYPE_LABELS_EN: Record<QuestionType, string> = {
  mcq: 'Multiple Choice',
  tf: 'True / False',
  fill: 'Fill Blank',
  essay: 'Essay',
};

const DIFF_LABELS_AR: Record<string, string> = {
  easy: 'سهل',
  medium: 'متوسط',
  hard: 'صعب',
};

const DIFF_LABELS_EN: Record<string, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

async function renderQuizToPdfBytes(
  bundle: StudyQuizBundle,
  includeAnswerKey: boolean
): Promise<Uint8Array> {
  await ensureArabicFontLoaded('Cairo');

  const isRtl = bundle.isRtl;
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '794px';
  host.style.backgroundColor = '#ffffff';
  host.style.zIndex = '-1';
  host.setAttribute('dir', isRtl ? 'rtl' : 'ltr');

  const doc = document.createElement('div');
  doc.style.width = '794px';
  doc.style.padding = '34px 40px';
  doc.style.boxSizing = 'border-box';
  doc.style.backgroundColor = '#ffffff';
  doc.style.color = '#0f172a';
  doc.style.fontFamily = "'Cairo', system-ui, sans-serif";
  doc.style.direction = isRtl ? 'rtl' : 'ltr';
  doc.style.textAlign = isRtl ? 'right' : 'left';
  doc.style.lineHeight = '1.7';

  // Header Banner
  const header = document.createElement('div');
  header.style.backgroundColor = '#0f766e';
  header.style.color = '#ffffff';
  header.style.borderRadius = '14px';
  header.style.padding = '20px 24px';
  header.style.marginBottom = '18px';

  const kicker = document.createElement('div');
  kicker.textContent = isRtl
    ? `نموذج اختبار ومراجعة · ${bundle.questions.length} سؤال · ${
        includeAnswerKey ? 'مع نموذج الإجابة' : 'ورقة اختبار للطالب'
      }`
    : `Study Exam Sheet · ${bundle.questions.length} Questions · ${
        includeAnswerKey ? 'With Answer Key' : 'Student Worksheet'
      }`;
  kicker.style.fontSize = '11.5px';
  kicker.style.fontWeight = '700';
  kicker.style.opacity = '0.9';
  kicker.style.marginBottom = '6px';
  header.appendChild(kicker);

  const h1 = document.createElement('div');
  h1.textContent = bundle.topicTitle || (isRtl ? 'بنك أسئلة المراجعة' : 'Study Review Quiz');
  h1.style.fontSize = '22px';
  h1.style.fontWeight = '800';
  h1.style.lineHeight = '1.35';
  header.appendChild(h1);

  if (!includeAnswerKey) {
    const metaLine = document.createElement('div');
    metaLine.textContent = isRtl
      ? 'الاسم: ___________________________   التاريخ: ____ / ____ / ______   الدرجة: _____'
      : 'Name: ___________________________   Date: ____ / ____ / ______   Score: _____';
    metaLine.style.fontSize = '12px';
    metaLine.style.marginTop = '12px';
    metaLine.style.opacity = '0.95';
    header.appendChild(metaLine);
  }
  doc.appendChild(header);

  // Questions List
  bundle.questions.forEach((q, idx) => {
    const card = document.createElement('div');
    card.style.border = '1px solid #cbd5e1';
    card.style.borderRadius = '10px';
    card.style.padding = '12px 16px';
    card.style.marginBottom = '11px';
    card.style.backgroundColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';

    const meta = document.createElement('div');
    const typeLbl = isRtl ? TYPE_LABELS_AR[q.type] : TYPE_LABELS_EN[q.type];
    const diffLbl = isRtl ? DIFF_LABELS_AR[q.difficulty] || '' : DIFF_LABELS_EN[q.difficulty] || '';
    meta.textContent = `#${idx + 1} · ${typeLbl}${diffLbl ? ` · ${diffLbl}` : ''}${
      q.topic ? ` · ${q.topic}` : ''
    }`;
    meta.style.fontSize = '11px';
    meta.style.fontWeight = '700';
    meta.style.color = '#0f766e';
    meta.style.marginBottom = '4px';
    card.appendChild(meta);

    const qText = document.createElement('div');
    qText.textContent = q.question;
    qText.style.fontSize = '14px';
    qText.style.fontWeight = '700';
    qText.style.color = '#0f172a';
    qText.style.lineHeight = '1.7';
    card.appendChild(qText);

    if (q.options && q.options.length > 0) {
      const grid = document.createElement('div');
      grid.style.display = 'grid';
      grid.style.gridTemplateColumns = 'repeat(2, 1fr)';
      grid.style.gap = '6px 14px';
      grid.style.marginTop = '8px';
      q.options.forEach((opt, oi) => {
        const optEl = document.createElement('div');
        optEl.textContent = `${oi + 1}) ${opt}`;
        optEl.style.fontSize = '12.5px';
        optEl.style.color = '#334155';
        optEl.style.padding = '5px 8px';
        optEl.style.borderRadius = '6px';
        optEl.style.border = '1px solid #e2e8f0';
        optEl.style.backgroundColor = '#ffffff';
        grid.appendChild(optEl);
      });
      card.appendChild(grid);
    } else if (!includeAnswerKey) {
      const blankBox = document.createElement('div');
      blankBox.style.marginTop = '8px';
      blankBox.style.height = q.type === 'essay' ? '44px' : '22px';
      blankBox.style.borderBottom = '1px dashed #94a3b8';
      card.appendChild(blankBox);
    }

    doc.appendChild(card);
  });

  // Answer Key Section (appended cleanly at the bottom if enabled)
  if (includeAnswerKey) {
    const ansTitle = document.createElement('div');
    ansTitle.textContent = isRtl ? 'نموذج الإجابات والتفسير' : 'Answer Key & Explanations';
    ansTitle.style.fontSize = '17px';
    ansTitle.style.fontWeight = '800';
    ansTitle.style.color = '#0f766e';
    ansTitle.style.marginTop = '22px';
    ansTitle.style.marginBottom = '10px';
    ansTitle.style.paddingBottom = '6px';
    ansTitle.style.borderBottom = '2px solid #99f6e4';
    doc.appendChild(ansTitle);

    bundle.questions.forEach((q, idx) => {
      const row = document.createElement('div');
      row.style.border = '1px solid #ccfbf1';
      row.style.backgroundColor = '#f0fdfa';
      row.style.borderRadius = '9px';
      row.style.padding = '9px 13px';
      row.style.marginBottom = '7px';

      const ansLine = document.createElement('div');
      ansLine.textContent = isRtl
        ? `${idx + 1}. الإجابة: ${q.answer} (ص ${q.pageNumber})`
        : `${idx + 1}. Answer: ${q.answer} (p. ${q.pageNumber})`;
      ansLine.style.fontSize = '12.5px';
      ansLine.style.fontWeight = '800';
      ansLine.style.color = '#0f766e';
      row.appendChild(ansLine);

      if (q.explanation) {
        const exp = document.createElement('div');
        exp.textContent = q.explanation;
        exp.style.fontSize = '12px';
        exp.style.color = '#334155';
        exp.style.marginTop = '2px';
        row.appendChild(exp);
      }
      doc.appendChild(row);
    });
  }

  host.appendChild(doc);
  document.body.appendChild(host);

  try {
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    await yieldToMain();

    const estH = Math.max(200, doc.scrollHeight);
    const safeScale = Math.max(1.5, Math.min(2.0, 11500 / estH));
    const canvas = await safeHtml2Canvas(doc, {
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

    const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const marginX = 5;
    const marginTop = 6;
    const marginBot = 10;
    const availW = pageW - marginX * 2;
    const availH = pageH - marginTop - marginBot;
    const pxPerMm = canvas.width / availW;
    const targetSlicePx = Math.floor(availH * pxPerMm);
    const fullCtx = canvas.getContext('2d', { willReadFrequently: true });

    const findCleanBreak = (desiredY: number) => {
      if (!fullCtx) return Math.min(canvas.height, desiredY);
      const searchUp = Math.min(220, Math.floor(targetSlicePx * 0.25));
      const start = Math.max(40, Math.floor(desiredY - searchUp));
      const end = Math.min(canvas.height - 20, Math.floor(desiredY + 24));
      let bestY = Math.min(canvas.height, desiredY);
      let bestDark = Infinity;
      for (let y = end; y >= start; y -= 2) {
        const row = fullCtx.getImageData(0, y, canvas.width, 1).data;
        let dark = 0;
        for (let x = 24; x < canvas.width - 24; x += 8) {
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

    let exportedPages = 0;
    let yCursor = 0;
    while (yCursor < canvas.height - 10) {
      const isLast = yCursor + targetSlicePx >= canvas.height;
      const breakY = isLast ? canvas.height : findCleanBreak(yCursor + targetSlicePx);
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

      const fit = Math.min(availW / canvas.width, availH / sliceH);
      const dw = canvas.width * fit;
      const dh = sliceH * fit;
      if (exportedPages > 0) pdf.addPage();
      pdf.addImage(jpg, 'JPEG', (pageW - dw) / 2, marginTop, dw, dh, undefined, 'FAST');
      exportedPages++;
      yCursor = breakY;
    }

    const totalOut = pdf.getNumberOfPages();
    for (let p = 1; p <= totalOut; p++) {
      pdf.setPage(p);
      pdf.setFontSize(9);
      pdf.setTextColor(100, 116, 139);
      pdf.text(`${p} / ${totalOut}`, pageW / 2, pageH - 4.5, { align: 'center' });
    }

    releaseCanvas(canvas);
    return new Uint8Array(pdf.output('arraybuffer'));
  } finally {
    host.remove();
  }
}

export function GenerateQuestionsPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();
  const { lang, x } = useLanguage();

  const [files, setFiles] = useState<File[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [pageRange, setPageRange] = useState('');
  const [manualText, setManualText] = useState('');

  // Generation Options
  const [engineMode, setEngineMode] = useState<'ai' | 'local'>('ai');
  const [ocrMode, setOcrMode] = useState<'auto' | 'ocr'>('auto');
  const [ocrLang, setOcrLang] = useState<'ara+eng' | 'ara' | 'eng'>('ara+eng');
  const [questionCount, setQuestionCount] = useState(8);
  const [difficulty, setDifficulty] = useState<DifficultyPreference>('hard');
  const [outputLang, setOutputLang] = useState<'auto' | 'ar' | 'en'>('auto');
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>(['mcq', 'tf', 'essay']);
  const [customFocus, setCustomFocus] = useState('');
  const [includeAnswerKeyPdf, setIncludeAnswerKeyPdf] = useState(true);

  // Runtime & Caching
  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [ocrNotice, setOcrNotice] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [canFallbackLocal, setCanFallbackLocal] = useState(false);
  const [cachedPages, setCachedPages] = useState<QuestionSourcePage[] | null>(null);
  const [cachedKey, setCachedKey] = useState('');

  // Study Workspace State
  const [bundle, setBundle] = useState<StudyQuizBundle | null>(null);
  const [studyMode, setStudyMode] = useState<'quiz' | 'flashcards' | 'edit'>('quiz');
  const [typeFilter, setTypeFilter] = useState<'all' | QuestionType>('all');
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState(false);

  // Timer
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Flashcards State
  const [flashIdx, setFlashIdx] = useState(0);
  const [flashFlipped, setFlashFlipped] = useState(false);
  const [reviewFlags, setReviewFlags] = useState<Record<string, 'mastered' | 'review'>>({});
  const [onlyFlaggedCards, setOnlyFlaggedCards] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`${x.receivedFile}: "${incoming.name}"`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const f = files[0];
    setCachedPages(null);
    setCachedKey('');
    setOcrNotice('');
    if (!f) {
      setTotalPages(0);
      return;
    }
    if (f.name.toLowerCase().endsWith('.txt') || f.type === 'text/plain') {
      setTotalPages(1);
      return;
    }
    let cancelled = false;
    getPdfPageCount(f)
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

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const toggleType = (t: QuestionType) => {
    setSelectedTypes((prev) => {
      if (prev.includes(t)) {
        return prev.length > 1 ? prev.filter((item) => item !== t) : prev;
      }
      return [...prev, t];
    });
  };

  const runVisualOcrForPages = async (
    buf: ArrayBuffer,
    pageNumbers: number[],
    autoTriggered: boolean
  ): Promise<QuestionSourcePage[]> => {
    setStatusLabel(
      autoTriggered
        ? 'تم اكتشاف تلف أو عكس في ترميز الخط — جارٍ إصلاح النصوص تلقائياً عبر القراءة البصرية (OCR)...'
        : 'جارٍ تهيئة القراءة البصرية للنصوص (OCR)...'
    );
    const pdfDoc = await loadPdfJsDocument(buf);
    const worker = await createWorker(ocrLang, 1);
    const scale = getAdaptiveRenderScale(pageNumbers.length, 2.3);
    const out: QuestionSourcePage[] = [];

    try {
      for (let i = 0; i < pageNumbers.length; i++) {
        const pNum = pageNumbers[i];
        setStatusLabel(`قراءة وإصلاح النص العربي في صفحة ${pNum} (${i + 1} من ${pageNumbers.length})...`);
        const canvas = await renderPageToCanvas(pdfDoc, pNum, scale);
        const res = await worker.recognize(canvas);
        releaseCanvas(canvas);
        const cleaned = fixArabicText(res.data.text || '', {
          fixSpaces: true,
          fixPunctuation: true,
          removeTatweel: true,
          mergeLines: true,
        });
        out.push({ pageNumber: pNum, text: cleaned });
        setProgress(22 + Math.round(((i + 1) / Math.max(1, pageNumbers.length)) * 48));
        await yieldToMain();
      }
    } finally {
      await worker.terminate();
      await destroyPdfJsDocument(pdfDoc);
    }
    return out;
  };

  const prepareSourcePages = async (): Promise<QuestionSourcePage[]> => {
    const f = files[0];
    if (!f) {
      const txt = fixArabicText(manualText, { fixSpaces: true, fixPunctuation: true });
      return txt ? [{ pageNumber: 1, text: txt }] : [];
    }

    const cacheSig = `${f.name}:${f.size}:${ocrMode}:${ocrLang}:${pageRange}`;
    if (cachedPages && cachedKey === cacheSig) {
      return cachedPages;
    }

    if (f.name.toLowerCase().endsWith('.txt') || f.type === 'text/plain') {
      const raw = await f.text();
      const cleaned = fixArabicText(raw, { fixSpaces: true, fixPunctuation: true, mergeLines: true });
      const resPages = cleaned ? [{ pageNumber: 1, text: cleaned }] : [];
      setCachedPages(resPages);
      setCachedKey(cacheSig);
      return resPages;
    }

    const buf = await f.arrayBuffer();
    const docCount = totalPages || (await getPdfPageCount(f));
    const allowed = parsePageRangeFilter(pageRange, docCount);

    let extractedPages: QuestionSourcePage[];
    if (ocrMode === 'ocr') {
      const targetNums = allowed
        ? Array.from(allowed).sort((a, b) => a - b)
        : Array.from({ length: Math.max(1, docCount) }, (_, i) => i + 1);
      extractedPages = await runVisualOcrForPages(buf, targetNums, false);
      setOcrNotice(`تم استخراج وإصلاح النص بصرياً (OCR) لـ ${extractedPages.length} صفحة بنجاح.`);
    } else {
      setStatusLabel('جارٍ قراءة صفحات PDF وفحص سلامة الترميز العربي...');
      const rawPages = await extractPdfPagesText(buf, (pct) =>
        setProgress(8 + Math.round(pct * 0.3))
      );
      const filtered = allowed
        ? rawPages.filter((p) => allowed.has(p.pageNumber))
        : rawPages;

      const badNums = filtered
        .filter((p) => {
          const check = detectGarbledPdfText(p.text);
          return check.isEmpty;
        })
        .map((p) => p.pageNumber);

      if (badNums.length > 0) {
        const ocrFixed = await runVisualOcrForPages(buf, badNums, true);
        const ocrMap = new Map(ocrFixed.map((op) => [op.pageNumber, op]));
        extractedPages = filtered.map((p) => {
          const fixed = ocrMap.get(p.pageNumber);
          if (fixed) return fixed;
          return {
            pageNumber: p.pageNumber,
            text: fixArabicText(p.text, {
              fixSpaces: true,
              fixPunctuation: true,
              removeTatweel: true,
              mergeLines: true,
            }),
          };
        });
        setOcrNotice(
          `تم اكتشاف ترميز تالف أو صفحات مصوّرة في ${badNums.length} صفحة — وتم إصلاح الحروف تلقائياً عبر القراءة البصرية الدقيقة (OCR) قبل توليد الأسئلة.`
        );
      } else {
        extractedPages = filtered.map((p) => ({
          pageNumber: p.pageNumber,
          text: fixArabicText(p.text, {
            fixSpaces: true,
            fixPunctuation: true,
            removeTatweel: true,
            mergeLines: true,
          }),
        }));
      }
    }

    const extraText = fixArabicText(manualText, { fixSpaces: true, fixPunctuation: true });
    if (extraText) {
      extractedPages.push({ pageNumber: extractedPages.length + 1, text: extraText });
    }

    setCachedPages(extractedPages);
    setCachedKey(cacheSig);
    return extractedPages;
  };

  const resetQuizState = (nextBundle: StudyQuizBundle) => {
    setBundle(nextBundle);
    setStudyMode('quiz');
    setTypeFilter('all');
    setSelections({});
    setTextDrafts({});
    setRevealed({});
    setElapsedSec(0);
    setTimerRunning(false);
    setFlashIdx(0);
    setFlashFlipped(false);
    setReviewFlags({});
    setOnlyFlaggedCards(false);
  };

  const runGenerate = async (forceLocal = false) => {
    if (!files[0] && !manualText.trim()) {
      return setError(x.errSelectPdfFirst);
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    setSuccess('');
    setCanFallbackLocal(false);
    setProgress(6);

    let progressTimer: ReturnType<typeof setInterval> | null = null;
    try {
      const sourcePages = await prepareSourcePages();
      const nonEmptyPages = sourcePages.filter((p) => p.text.trim().length > 0);
      if (nonEmptyPages.length === 0) {
        throw new Error(x.errEnterText);
      }

      const useLocal = forceLocal || engineMode === 'local';
      const titleHint = files[0] ? baseName(files[0].name) : 'مستند المراجعة';

      if (useLocal) {
        setStatusLabel('جارٍ تحليل المفاهيم وصياغة أسئلة المراجعة محلياً...');
        setProgress(86);
        await yieldToMain();
        const localQuiz = buildLocalSmartQuestions(nonEmptyPages, {
          title: titleHint,
          count: questionCount,
          types: selectedTypes,
          difficulty,
          language: outputLang,
        });
        if (localQuiz.questions.length === 0) {
          throw new Error('لم يُعثر على جمل كافية لصياغة أسئلة واضحة؛ حاول توسيع الصفحات المحددة.');
        }
        resetQuizState(localQuiz);
        setProgress(100);
        setSuccess(`تم توليد ${localQuiz.questions.length} سؤال مراجعة بنجاح (معالجة محلية).`);
        return;
      }

      const stageLabels = [
        'جارٍ تحليل المفاهيم والأفكار الرئيسية...',
        'جارٍ صياغة الأسئلة والخيارات المنطقية والتفسيرات...',
        'مراجعة الإجابات النموذجية وأرقام الصفحات...',
      ];
      let tick = 0;
      setStatusLabel(stageLabels[0]);
      setProgress(74);
      progressTimer = setInterval(() => {
        tick++;
        setProgress((prev) => (prev < 94 ? prev + 2 : prev));
        if (tick === 3) setStatusLabel(stageLabels[1]);
        if (tick === 7) setStatusLabel(stageLabels[2]);
      }, 1100);

      const timerId = setTimeout(() => controller.abort(), 29000);
      try {
        const aiQuiz = await requestAiQuestions({
          title: titleHint,
          pages: nonEmptyPages,
          count: questionCount,
          types: selectedTypes,
          difficulty,
          language: outputLang,
          customFocus,
          signal: controller.signal,
        });
        resetQuizState(aiQuiz);
        setProgress(100);
        setSuccess(`تم توليد ${aiQuiz.questions.length} سؤال احترافي مع الشرح وأرقام الصفحات بنجاح.`);
      } catch {
        // Seamless automatic fallback to enhanced local engine if AI server is slow/unavailable on mobile
        const fallbackQuiz = buildLocalSmartQuestions(nonEmptyPages, {
          title: titleHint,
          count: questionCount,
          types: selectedTypes,
          difficulty,
          language: outputLang,
        });
        if (fallbackQuiz.questions.length > 0) {
          resetQuizState(fallbackQuiz);
          setProgress(100);
          setSuccess(
            `تعذر الرد السريع من خادم الذكاء الاصطناعي — تم توليد ${fallbackQuiz.questions.length} سؤال مراجعة فوراً بالمحرك المحلي الذكي.`
          );
        } else {
          throw new Error(
            'تعذر الاتصال بخادم الذكاء الاصطناعي حالياً. حاول مجدداً أو اختر الوضع المحلي.'
          );
        }
      } finally {
        clearTimeout(timerId);
        if (progressTimer) {
          clearInterval(progressTimer);
          progressTimer = null;
        }
      }
    } catch (err) {
      if (progressTimer) clearInterval(progressTimer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = isAbort
        ? 'استغرق الاتصال وقتاً أطول من المعتاد. يمكنك التوليد فوراً بالوضع المحلي.'
        : err instanceof Error
        ? err.message
        : x.errEnterText;
      setError(msg);
      if (!forceLocal && engineMode === 'ai') {
        setCanFallbackLocal(true);
      }
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const handleExportPdf = async () => {
    if (!bundle || bundle.questions.length === 0) return;
    setExportingPdf(true);
    setError('');
    try {
      const pdfBytes = await renderQuizToPdfBytes(bundle, includeAnswerKeyPdf);
      const outName = `${files[0] ? baseName(files[0].name) : 'nova'}-questions.pdf`;
      onPreview({
        kind: 'pdf',
        filename: outName,
        bytes: pdfBytes,
        mime: 'application/pdf',
        originalSize: files[0]?.size,
        summaryNote: `${bundle.questions.length} سؤال · ${
          includeAnswerKeyPdf ? 'مع نموذج الإجابة' : 'ورقة اختبار بدون إجابات'
        }`,
      });
      setSuccess('تم إنشاء ورقة الأسئلة بصيغة PDF وتجهيزها للمعاينة والتحميل.');
    } catch {
      setError('تعذر إنشاء ملف PDF للأسئلة. يمكنك التصدير بصيغة TXT أو JSON.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportTxt = () => {
    if (!bundle) return;
    const text = bundle.questions
      .map((q, i) => {
        const opts = q.options?.length ? '\n' + q.options.map((o, j) => `   ${j + 1}) ${o}`).join('\n') : '';
        const exp = q.explanation ? `\n   الشرح: ${q.explanation}` : '';
        return `${i + 1}. [${TYPE_LABELS_AR[q.type]}] ${q.question}${opts}\n   الإجابة: ${q.answer} (ص ${q.pageNumber})${exp}`;
      })
      .join('\n\n');
    downloadText(`${bundle.topicTitle}\n${'='.repeat(40)}\n\n${text}`, 'nova-review-questions.txt');
  };

  const handleExportAnkiCsv = () => {
    if (!bundle) return;
    const rows = [
      ['السؤال / Question', 'الإجابة / Answer', 'الشرح والمرجع / Explanation', 'الصفحة / Page'],
      ...bundle.questions.map((q) => [
        q.options?.length ? `${q.question}\n(${q.options.join(' | ')})` : q.question,
        q.answer,
        q.explanation,
        String(q.pageNumber),
      ]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => escapeCsvCell(c)).join(',')).join('\n');
    downloadText(csv, 'nova-flashcards-anki.csv', 'text/csv;charset=utf-8');
  };

  const handleExportJson = () => {
    if (!bundle) return;
    downloadText(JSON.stringify(bundle, null, 2), 'nova-review-questions.json', 'application/json;charset=utf-8');
  };

  const handleCopyAll = async () => {
    if (!bundle) return;
    const txt = bundle.questions
      .map(
        (q, i) =>
          `${i + 1}. ${q.question}${
            q.options?.length ? '\n' + q.options.map((o) => `- ${o}`).join('\n') : ''
          }\nالإجابة: ${q.answer}`
      )
      .join('\n\n');
    await navigator.clipboard.writeText(txt);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  const shuffleQuestions = () => {
    if (!bundle) return;
    const copy = [...bundle.questions];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setBundle({ ...bundle, questions: copy });
    setFlashIdx(0);
    setFlashFlipped(false);
  };

  const retryWrongOnly = () => {
    if (!bundle) return;
    const nextSel: Record<string, string> = {};
    const nextRev: Record<string, boolean> = {};
    for (const q of bundle.questions) {
      const chosen = selections[q.id];
      if (chosen && isUserAnswerCorrect(q.answer, chosen)) {
        nextSel[q.id] = chosen;
        nextRev[q.id] = true;
      }
    }
    setSelections(nextSel);
    setRevealed(nextRev);
  };

  const updateQuestion = (id: string, patch: Partial<StudyQuestion>) => {
    if (!bundle) return;
    setBundle({
      ...bundle,
      questions: bundle.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    });
  };

  const deleteQuestion = (id: string) => {
    if (!bundle || bundle.questions.length <= 1) return;
    setBundle({
      ...bundle,
      questions: bundle.questions.filter((q) => q.id !== id),
    });
  };

  const addCustomQuestion = () => {
    if (!bundle) return;
    const newQ: StudyQuestion = {
      id: `custom-${Date.now()}`,
      type: 'mcq',
      difficulty: 'medium',
      topic: bundle.isRtl ? 'سؤال مضاف' : 'Custom Question',
      question: bundle.isRtl ? 'اكتب نص السؤال الجديد هنا...' : 'Enter your new question here...',
      options: bundle.isRtl
        ? ['الخيار الأول', 'الخيار الثاني', 'الخيار الثالث', 'الخيار الرابع']
        : ['Option 1', 'Option 2', 'Option 3', 'Option 4'],
      answer: bundle.isRtl ? 'الخيار الأول' : 'Option 1',
      explanation: '',
      pageNumber: 1,
    };
    setBundle({ ...bundle, questions: [...bundle.questions, newQ] });
  };

  const filteredQuestions = useMemo(() => {
    if (!bundle) return [];
    if (typeFilter === 'all') return bundle.questions;
    return bundle.questions.filter((q) => q.type === typeFilter);
  }, [bundle, typeFilter]);

  const scoreStats = useMemo(() => {
    if (!bundle) return { answered: 0, correct: 0, wrong: 0, totalObj: 0 };
    const objective = bundle.questions.filter((q) => q.type === 'mcq' || q.type === 'tf');
    let answered = 0;
    let correct = 0;
    for (const q of objective) {
      const ch = selections[q.id];
      if (ch !== undefined) {
        answered++;
        if (isUserAnswerCorrect(q.answer, ch)) correct++;
      }
    }
    return {
      answered,
      correct,
      wrong: answered - correct,
      totalObj: objective.length,
    };
  }, [bundle, selections]);

  const flashDeck = useMemo(() => {
    if (!bundle) return [];
    if (!onlyFlaggedCards) return bundle.questions;
    const flagged = bundle.questions.filter((q) => reviewFlags[q.id] === 'review');
    return flagged.length > 0 ? flagged : bundle.questions;
  }, [bundle, onlyFlaggedCards, reviewFlags]);

  const safeFlashIdx = flashDeck.length > 0 ? Math.min(flashIdx, flashDeck.length - 1) : 0;
  const currentCard = flashDeck[safeFlashIdx];

  return (
    <div className="space-y-5 min-w-0">
      <FileDrop files={files} onFilesChange={setFiles} accept=".pdf,.txt,application/pdf,text/plain" />

      <div>
        <label className="block text-sm font-bold text-slate-800 dark:text-slate-100 mb-1.5">
          {x.pasteTextOptional}
        </label>
        <textarea
          rows={3}
          dir="auto"
          value={manualText}
          onChange={(e) => setManualText(e.target.value)}
          placeholder="أو الصق نص الدرس / المقال هنا لتوليد أسئلة مراجعة واختبار فوري..."
          className="nova-input resize-y"
        />
      </div>

      {/* Configuration Deck */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              محرك التوليد
            </label>
            <select
              value={engineMode}
              onChange={(e) => setEngineMode(e.target.value as 'ai' | 'local')}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="ai">ذكاء اصطناعي متقدم (فهم وتحليل)</option>
              <option value="local">معالجة محلية فورية (100% بالمتصفح)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              إصلاح الخط والـ OCR
            </label>
            <select
              value={ocrMode}
              onChange={(e) => setOcrMode(e.target.value as 'auto' | 'ocr')}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="auto">تلقائي (يفعّل OCR للصور والخط التالف)</option>
              <option value="ocr">قراءة بصرية OCR دائماً</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              عدد الأسئلة
            </label>
            <select
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              className="nova-input py-1.5 text-xs font-semibold tabular-nums"
            >
              {[5, 8, 10, 12, 15, 20].map((n) => (
                <option key={n} value={n}>
                  {n} أسئلة
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              مستوى الصعوبة
            </label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyPreference)}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="hard">قوية ومكثفة للامتحانات (تحليل واستنتاج)</option>
              <option value="medium">فهم وتطبيق ومقارنات (متوسط قوي)</option>
              <option value="mixed">تدرّج امتحاني شامل</option>
              <option value="easy">أساسي ومباشر (تذكّر سريع)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              الصفحات المستهدفة {totalPages > 0 ? `(من ${totalPages})` : ''}
            </label>
            <input
              value={pageRange}
              onChange={(e) => setPageRange(e.target.value)}
              placeholder="الكل (مثال: 1-4, 7)"
              className="nova-input py-1.5 text-xs"
            />
          </div>

          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              لغة الأسئلة والـ OCR
            </label>
            <div className="flex gap-1.5 min-w-0">
              <select
                value={outputLang}
                onChange={(e) => setOutputLang(e.target.value as 'auto' | 'ar' | 'en')}
                className="nova-input py-1.5 text-xs flex-1 min-w-0"
                aria-label="لغة الأسئلة"
              >
                <option value="auto">تلقائي حسب الملف</option>
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </select>
              <select
                value={ocrLang}
                onChange={(e) => setOcrLang(e.target.value as 'ara+eng' | 'ara' | 'eng')}
                className="nova-input py-1.5 text-xs w-28"
                aria-label="لغة القراءة البصرية"
              >
                <option value="ara+eng">OCR عربي+EN</option>
                <option value="ara">OCR عربي</option>
                <option value="eng">OCR EN</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              تركيز خاص (اختياري)
            </label>
            <input
              value={customFocus}
              onChange={(e) => setCustomFocus(e.target.value)}
              placeholder="مثال: ركّز على التواريخ والمقارنات..."
              className="nova-input py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <span className="text-slate-500 dark:text-slate-400 font-bold">أنواع الأسئلة:</span>
          {(['mcq', 'tf', 'fill', 'essay'] as QuestionType[]).map((qt) => (
            <label key={qt} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedTypes.includes(qt)}
                onChange={() => toggleType(qt)}
                className="accent-[#0f766e]"
              />
              <span>{lang === 'ar' ? TYPE_LABELS_AR[qt] : TYPE_LABELS_EN[qt]}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={loading}
          onClick={() => void runGenerate(false)}
          className="nova-btn-primary w-full sm:w-auto"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{x.generateQuestionsNow}</span>
        </button>

        {canFallbackLocal && !loading && (
          <button
            type="button"
            onClick={() => void runGenerate(true)}
            className="nova-btn-secondary w-full sm:w-auto"
          >
            <HelpCircle className="w-4 h-4" />
            <span>توليد الأسئلة محلياً الآن (بديل فوري)</span>
          </button>
        )}
      </div>

      {loading && (
        <div className="space-y-2">
          <ProgressBar value={progress} label={statusLabel || 'جارٍ إعداد الأسئلة...'} />
          {engineMode === 'ai' && progress >= 70 && (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
            >
              تخطي الانتظار والتوليد محلياً الآن
            </button>
          )}
        </div>
      )}

      {ocrNotice && (
        <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs sm:text-sm text-teal-900 dark:text-teal-100 flex items-center gap-2 font-semibold">
          <ScanText className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
          <span>{ocrNotice}</span>
        </div>
      )}

      <StatusAlert error={error} success={success} />

      {/* Generated Interactive Quiz Studio */}
      {bundle && bundle.questions.length > 0 && (
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
          {/* Top Bar: Title + Live Score + Study Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white break-words">
                {bundle.topicTitle}
              </h3>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {bundle.questions.length} سؤال · {bundle.sourcePages} صفحات ·{' '}
                {bundle.aiPowered ? 'توليد ذكي بالذكاء الاصطناعي' : 'معالجة محلية داخل المتصفح'}
              </p>
            </div>

            <div className="w-full sm:w-auto max-w-full overflow-x-auto flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {([
                { id: 'quiz', label: 'الاختبار التفاعلي', icon: BookOpen },
                { id: 'flashcards', label: 'بطاقات المراجعة', icon: Layers },
                { id: 'edit', label: 'تحرير وإضافة', icon: Edit3 },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                const active = studyMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStudyMode(tab.id)}
                    className={`inline-flex flex-1 sm:flex-initial justify-center items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11.5px] sm:text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-[#0f766e] dark:text-[#2dd4bf] shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scoreboard & Controls Row */}
          {studyMode === 'quiz' && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm font-bold tabular-nums">
                <span className="text-slate-800 dark:text-slate-100">
                  النتيجة: <span className="text-[#0f766e] dark:text-[#2dd4bf]">{scoreStats.correct}</span> /{' '}
                  {scoreStats.totalObj || bundle.questions.length}
                  {scoreStats.answered > 0 && (
                    <span className="text-slate-500 ms-1.5">
                      ({Math.round((scoreStats.correct / Math.max(1, scoreStats.answered)) * 100)}%)
                    </span>
                  )}
                </span>

                <button
                  type="button"
                  onClick={() => setTimerRunning((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#0f766e] cursor-pointer tabular-nums"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {timerRunning ? 'إيقاف المؤقت' : 'مؤقت المذاكرة'}: {formatTimer(elapsedSec)}
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={shuffleQuestions}
                  className="nova-btn-secondary py-1.5 px-2.5 text-xs"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>خلط</span>
                </button>
                {scoreStats.wrong > 0 && (
                  <button
                    type="button"
                    onClick={retryWrongOnly}
                    className="nova-btn-secondary py-1.5 px-2.5 text-xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة الخاطئة ({scoreStats.wrong})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => resetQuizState(bundle)}
                  className="nova-btn-secondary py-1.5 px-2.5 text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة الاختبار</span>
                </button>
              </div>
            </div>
          )}

          {/* QUIZ MODE */}
          {studyMode === 'quiz' && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {(['all', 'mcq', 'tf', 'fill', 'essay'] as const).map((tab) => {
                  const countForTab =
                    tab === 'all'
                      ? bundle.questions.length
                      : bundle.questions.filter((q) => q.type === tab).length;
                  if (tab !== 'all' && countForTab === 0) return null;
                  const label = tab === 'all' ? 'الكل' : TYPE_LABELS_AR[tab];
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setTypeFilter(tab)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer tabular-nums ${
                        typeFilter === tab
                          ? 'bg-[#0f766e] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {label} ({countForTab})
                    </button>
                  );
                })}
              </div>

              <div className="space-y-3">
                {filteredQuestions.map((q) => {
                  const origIdx = bundle.questions.findIndex((item) => item.id === q.id);
                  const chosen = selections[q.id];
                  const isAnswered = chosen !== undefined;
                  const isCorrect = isAnswered && isUserAnswerCorrect(q.answer, chosen);
                  const isShown = revealed[q.id] || isAnswered;

                  return (
                    <div
                      key={q.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 min-w-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className="text-[#0f766e] dark:text-[#2dd4bf] break-words">
                          #{origIdx + 1} · {TYPE_LABELS_AR[q.type]} · {DIFF_LABELS_AR[q.difficulty]}
                          {q.topic ? ` · ${q.topic}` : ''}
                        </span>
                        <span>صفحة {q.pageNumber}</span>
                      </div>

                      <p
                        dir="auto"
                        className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-relaxed break-words"
                      >
                        {q.question}
                      </p>

                      {q.options && q.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                          {q.options.map((opt, oi) => {
                            const isChosen = chosen === opt;
                            const isThisCorrectOpt = isUserAnswerCorrect(q.answer, opt);
                            let cls =
                              'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border border-slate-200/70 dark:border-slate-700 hover:border-[#0f766e]';

                            if (isAnswered) {
                              if (isThisCorrectOpt) {
                                cls =
                                  'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border border-emerald-500 font-bold';
                              } else if (isChosen) {
                                cls =
                                  'bg-rose-50 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200 border border-rose-500';
                              } else {
                                cls =
                                  'bg-slate-50/50 dark:bg-slate-800/40 text-slate-400 dark:text-slate-500 border border-transparent';
                              }
                            }

                            return (
                              <button
                                key={oi}
                                type="button"
                                dir="auto"
                                onClick={() =>
                                  setSelections((prev) => ({ ...prev, [q.id]: opt }))
                                }
                                className={`px-3.5 py-2.5 rounded-xl text-start flex items-center justify-between gap-2 cursor-pointer transition-colors ${cls}`}
                              >
                                <span>{opt}</span>
                                {isAnswered && isThisCorrectOpt && (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                )}
                                {isAnswered && isChosen && !isThisCorrectOpt && (
                                  <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {(q.type === 'fill' || q.type === 'essay') && (
                        <div className="space-y-2">
                          <textarea
                            rows={q.type === 'fill' ? 1 : 2}
                            dir="auto"
                            value={textDrafts[q.id] || ''}
                            onChange={(e) =>
                              setTextDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            placeholder="اكتب إجابتك هنا للمقارنة الذاتية..."
                            className="nova-input py-2 text-xs sm:text-sm"
                          />
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {isAnswered ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                            {isCorrect ? (
                              <>
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                <span className="text-emerald-700 dark:text-emerald-300">
                                  إجابة صحيحة!
                                </span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-4 h-4 text-rose-600" />
                                <span className="text-rose-700 dark:text-rose-300">
                                  إجابة غير صحيحة — الصواب: {q.answer}
                                </span>
                              </>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealed((r) => ({ ...r, [q.id]: !r[q.id] }))
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{revealed[q.id] ? x.hideAnswer : 'إظهار الإجابة والشرح'}</span>
                          </button>
                        )}
                      </div>

                      {isShown && (
                        <div
                          dir="auto"
                          className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-1 text-xs sm:text-sm"
                        >
                          <div className="font-extrabold text-emerald-800 dark:text-emerald-300">
                            {x.answerLabel} {q.answer}
                          </div>
                          {q.explanation && (
                            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                              {q.explanation}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* FLASHCARDS MODE */}
          {studyMode === 'flashcards' && currentCard && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                  بطاقة {safeFlashIdx + 1} من {flashDeck.length} · أتقنت{' '}
                  {Object.values(reviewFlags).filter((v) => v === 'mastered').length}
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={onlyFlaggedCards}
                    onChange={(e) => {
                      setOnlyFlaggedCards(e.target.checked);
                      setFlashIdx(0);
                      setFlashFlipped(false);
                    }}
                    className="accent-[#0f766e]"
                  />
                  <span>عرض البطاقات التي تحتاج مراجعة فقط</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => setFlashFlipped((f) => !f)}
                className="w-full min-h-[220px] p-6 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center flex flex-col items-center justify-center gap-3 cursor-pointer hover:border-[#0f766e] transition-colors"
              >
                <span className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">
                  {flashFlipped
                    ? `الإجابة النموذجية · صفحة ${currentCard.pageNumber}`
                    : `السؤال #${safeFlashIdx + 1} · ${TYPE_LABELS_AR[currentCard.type]} · اضغط لقلب البطاقة`}
                </span>
                <div
                  dir="auto"
                  className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-relaxed max-w-2xl"
                >
                  {flashFlipped ? currentCard.answer : currentCard.question}
                </div>
                {flashFlipped && currentCard.explanation && (
                  <p
                    dir="auto"
                    className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed"
                  >
                    {currentCard.explanation}
                  </p>
                )}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={safeFlashIdx <= 0}
                    onClick={() => {
                      setFlashIdx((i) => Math.max(0, i - 1));
                      setFlashFlipped(false);
                    }}
                    className="nova-btn-secondary py-1.5 px-3 text-xs disabled:opacity-40"
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={safeFlashIdx >= flashDeck.length - 1}
                    onClick={() => {
                      setFlashIdx((i) => Math.min(flashDeck.length - 1, i + 1));
                      setFlashFlipped(false);
                    }}
                    className="nova-btn-secondary py-1.5 px-3 text-xs disabled:opacity-40"
                  >
                    التالي
                  </button>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReviewFlags((p) => ({ ...p, [currentCard.id]: 'review' }));
                      if (safeFlashIdx < flashDeck.length - 1) {
                        setFlashIdx(safeFlashIdx + 1);
                        setFlashFlipped(false);
                      }
                    }}
                    className="nova-btn-secondary py-1.5 px-3 text-xs text-amber-700 dark:text-amber-300"
                  >
                    تحتاج مراجعة
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReviewFlags((p) => ({ ...p, [currentCard.id]: 'mastered' }));
                      if (safeFlashIdx < flashDeck.length - 1) {
                        setFlashIdx(safeFlashIdx + 1);
                        setFlashFlipped(false);
                      }
                    }}
                    className="nova-btn-primary py-1.5 px-3 text-xs"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>أتقنتها</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* EDIT / MANAGE MODE */}
          {studyMode === 'edit' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-300 font-semibold">
                  عدّل نص أي سؤال أو إجابة قبل طباعته أو تصديره إلى PDF.
                </p>
                <button
                  type="button"
                  onClick={addCustomQuestion}
                  className="nova-btn-secondary py-1.5 px-3 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة سؤال يدوي</span>
                </button>
              </div>

              {bundle.questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                    <span>
                      سؤال #{idx + 1} · {TYPE_LABELS_AR[q.type]}
                    </span>
                    {bundle.questions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deleteQuestion(q.id)}
                        className="text-rose-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف</span>
                      </button>
                    )}
                  </div>
                  <input
                    dir="auto"
                    value={q.question}
                    onChange={(e) => updateQuestion(q.id, { question: e.target.value })}
                    className="nova-input py-1.5 text-xs sm:text-sm font-bold"
                    aria-label="نص السؤال"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      dir="auto"
                      value={q.answer}
                      onChange={(e) => updateQuestion(q.id, { answer: e.target.value })}
                      placeholder="الإجابة الصحيحة"
                      className="nova-input py-1.5 text-xs"
                    />
                    <input
                      dir="auto"
                      value={q.explanation}
                      onChange={(e) => updateQuestion(q.id, { explanation: e.target.value })}
                      placeholder="الشرح أو التفسير"
                      className="nova-input py-1.5 text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Export Deck (Printable PDF + TXT + Anki CSV + JSON + Copy) */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100">
                تصدير وطباعة ورقة الأسئلة
              </span>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAnswerKeyPdf}
                  onChange={(e) => setIncludeAnswerKeyPdf(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>تضمين نموذج الإجابة والشرح داخل ملف PDF</span>
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleExportPdf()}
                className="nova-btn-primary w-full sm:w-auto"
              >
                {exportingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileText className="w-4 h-4" />
                )}
                <span>تصدير ورقة الأسئلة PDF</span>
              </button>
              <button type="button" onClick={handleExportTxt} className="nova-btn-secondary">
                <Download className="w-4 h-4" />
                <span>TXT</span>
              </button>
              <button type="button" onClick={handleExportAnkiCsv} className="nova-btn-secondary">
                <Download className="w-4 h-4" />
                <span>بطاقات Anki / CSV</span>
              </button>
              <button type="button" onClick={handleExportJson} className="nova-btn-secondary">
                <FileJson className="w-4 h-4" />
                <span>JSON</span>
              </button>
              <button type="button" onClick={() => void handleCopyAll()} className="nova-btn-secondary">
                {copiedId ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copiedId ? 'تم النسخ' : 'نسخ جميع الأسئلة'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

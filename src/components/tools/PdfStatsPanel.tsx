import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
} from 'pdf-lib';
import { jsPDF } from 'jspdf';
import { createWorker } from 'tesseract.js';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileJson,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  ScanText,
  Search,
  ShieldCheck,
  Type,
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
  detectGarbledPdfText,
  downloadText,
  ensureArabicFontLoaded,
  fixArabicText,
  formatBytes,
  getAdaptiveRenderScale,
  hasRawPdfEncryptMarker,
  parsePageSelection,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  extractPdfPagesTextCached,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { escapeCsvCell, escapeHtml } from '@/src/lib/sanitizeHtml';
import { computeFittedSliceRect, computeSmartCanvasSlices } from '@/src/lib/smartPdfPagination';
import {
  PdfSmartSearchSection,
  type SearchablePdfPage,
} from '@/src/components/tools/PdfSmartSearchSection';

type StatsTab = 'overview' | 'search' | 'pages' | 'words' | 'meta';
type PageFilter = 'all' | 'text' | 'empty' | 'landscape' | 'different';
type PageSort = 'page' | 'words-desc' | 'words-asc';
type TextSourceMode = 'text-layer' | 'ocr-auto' | 'ocr-forced' | 'text-garbled';

interface PageStat {
  page: number;
  words: number;
  chars: number;
  lines: number;
  widthMm: number;
  heightMm: number;
  orientation: 'portrait' | 'landscape' | 'square';
  sizeLabel: string;
  linksCount: number;
  isBlankOrImage: boolean;
  usedOcr: boolean;
}

interface KeywordEntry {
  word: string;
  count: number;
  pct: number;
}

interface DeepPdfStats {
  fileName: string;
  fileSize: number;
  pdfVersion: string;
  isEncrypted: boolean;
  textSource: TextSourceMode;
  ocrPagesCount: number;
  garbledDetected: boolean;
  totalPages: number;
  analyzedPages: number;
  blankOrImagePages: number;
  textPages: number;
  words: number;
  uniqueWords: number;
  lexicalDiversity: number;
  avgWordLength: number;
  charsWithSpaces: number;
  charsNoSpaces: number;
  lines: number;
  sentences: number;
  paragraphs: number;
  arabicChars: number;
  latinChars: number;
  digitChars: number;
  otherChars: number;
  imageStreamsCount: number;
  imageBytesTotal: number;
  linksTotal: number;
  hasOutlines: boolean;
  fonts: string[];
  portraitCount: number;
  landscapeCount: number;
  squareCount: number;
  unifiedDimensions: boolean;
  uniqueSizes: Array<{ label: string; count: number }>;
  firstWidthMm: number;
  firstHeightMm: number;
  metaTitle: string;
  metaAuthor: string;
  metaSubject: string;
  metaKeywords: string;
  metaCreator: string;
  metaProducer: string;
  metaCreated: string;
  metaModified: string;
  pages: PageStat[];
  keywords: KeywordEntry[];
  emails: string[];
  urls: string[];
  phones: string[];
  dates: string[];
}

const STOP_WORDS = new Set([
  // Arabic (normalized without tashkeel/tatweel)
  'في', 'من', 'إلى', 'الى', 'على', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي',
  'الذين', 'اللذين', 'كما', 'أو', 'او', 'ثم', 'لكن', 'بل', 'قد', 'لقد', 'كان', 'كانت',
  'يكون', 'تكون', 'أن', 'ان', 'إن', 'ما', 'لا', 'لم', 'لن', 'هو', 'هي', 'هم', 'هن',
  'نحن', 'أنت', 'انا', 'أنا', 'بعد', 'قبل', 'بين', 'عند', 'كل', 'بعض', 'غير', 'خلال',
  'حتى', 'حيث', 'أكثر', 'اكثر', 'منذ', 'دون', 'نحو', 'لدى', 'إلا', 'الا', 'عندما', 'فقط',
  'أيضا', 'ايضا', 'وهو', 'وهي', 'بها', 'بهم', 'فيها', 'منها', 'إليها', 'عليها', 'به', 'له',
  'لها', 'منه', 'فيه', 'عنه', 'تحت', 'فوق', 'أمام', 'وراء', 'بشكل', 'يمكن', 'يتم', 'تم',
  'الآن', 'هنا', 'هناك', 'التى', 'الذى', 'اللائي', 'اللاتي', 'أولئك', 'هؤلاء', 'كذلك',
  'إذا', 'اذا', 'فإن', 'لأن', 'لان', 'بينما', 'حول', 'سوف', 'ليس', 'ليست', 'غير', 'بن',
  // English
  'the', 'and', 'for', 'that', 'this', 'with', 'are', 'was', 'were', 'have', 'has',
  'had', 'from', 'not', 'but', 'into', 'about', 'can', 'will', 'your', 'their',
  'they', 'them', 'been', 'more', 'when', 'what', 'which', 'would', 'could', 'should',
  'also', 'very', 'than', 'then', 'only', 'just', 'over', 'some', 'such', 'other',
  'each', 'page', 'there', 'where', 'while', 'does', 'did', 'its', 'our', 'you', 'all',
]);

function normalizeArabicWord(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\u0640+/g, '') // tatweel
    .replace(/[\u064B-\u065F\u0670]/g, '') // tashkeel / diacritics
    .replace(/األ/g, 'الأ')
    .replace(/اإل/g, 'الإ')
    .replace(/اآل/g, 'الآ')
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .trim();
}

function isCleanKeyword(word: string): boolean {
  if (!word || word.length < 3) return false;
  if (/^\d+$/.test(word)) return false;
  if (STOP_WORDS.has(word)) return false;
  // Drop obvious CMap-corrupted single-symbol or repeated-char noise
  if (/([\u0621-\u064A])\1\1/.test(word)) return false;
  if (/^[\u0621-\u064A]{2}$/.test(word)) return false;
  return true;
}

function detectPaperSizeLabel(wMm: number, hMm: number): string {
  const short = Math.min(wMm, hMm);
  const long = Math.max(wMm, hMm);
  const near = (a: number, b: number, tol = 5) => Math.abs(a - b) <= tol;
  if (near(short, 210) && near(long, 297)) return 'A4';
  if (near(short, 297) && near(long, 420)) return 'A3';
  if (near(short, 148) && near(long, 210)) return 'A5';
  if (near(short, 105) && near(long, 148)) return 'A6';
  if (near(short, 216) && near(long, 279)) return 'Letter';
  if (near(short, 216) && near(long, 356)) return 'Legal';
  if (near(short, 279) && near(long, 432)) return 'Tabloid';
  return `${Math.round(wMm)}×${Math.round(hMm)} mm`;
}

function formatDateSafe(d: Date | undefined, ar: boolean): string {
  if (!d || Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(ar ? 'ar-SA' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function formatDuration(minutes: number, ar: boolean): string {
  if (minutes < 1) return ar ? 'أقل من دقيقة' : '< 1 min';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return ar ? `${m} دقيقة` : `${m} min`;
  if (m === 0) return ar ? `${h} ساعة` : `${h} hr`;
  return ar ? `${h} س ${m} د` : `${h}h ${m}m`;
}

function extractPdfVersion(bytes: Uint8Array): string {
  try {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 32));
    const match = head.match(/%PDF-(\d+\.\d+)/);
    return match ? `PDF ${match[1]}` : 'PDF';
  } catch {
    return 'PDF';
  }
}

function cleanFontName(raw: string): string {
  return raw
    .replace(/^\//, '')
    .replace(/^[A-Z]{6}\+/, '')
    .replace(/-(Bold|Italic|Regular|Medium|Light|SemiBold|ExtraBold|Black|Oblique|MT|PSMT)+/gi, '')
    .trim();
}

export function PdfStatsPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const navigate = useNavigate();
  const { lang } = useLanguage();
  const ar = lang === 'ar';
  const { consumeHandoffFile, setHandoffFile } = useWorkflow();

  const [files, setFiles] = useState<File[]>([]);
  const [totalPagesHint, setTotalPagesHint] = useState(0);
  const [pageRangeInput, setPageRangeInput] = useState('');
  const [wpm, setWpm] = useState(200);
  const [autoOcr, setAutoOcr] = useState(true);
  const [ocrLang, setOcrLang] = useState<'ara+eng' | 'ara' | 'eng'>('ara+eng');
  const [stripDiacritics, setStripDiacritics] = useState(true);

  const [activeTab, setActiveTab] = useState<StatsTab>('overview');
  const [pageFilter, setPageFilter] = useState<PageFilter>('all');
  const [pageSort, setPageSort] = useState<PageSort>('page');
  const [keywordLimit, setKeywordLimit] = useState<10 | 20 | 40>(20);
  const [keywordQuery, setKeywordQuery] = useState('');

  const [stats, setStats] = useState<DeepPdfStats | null>(null);
  const [searchablePages, setSearchablePages] = useState<SearchablePdfPage[]>([]);
  const [sha256, setSha256] = useState('');
  const [hashing, setHashing] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMeta, setProgressMeta] = useState<EtaSnapshot | null>(null);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const fallbackUrlsRef = useRef<string[]>([]);

  const clearFallbackUrls = () => {
    fallbackUrlsRef.current.forEach((u) => {
      if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
    fallbackUrlsRef.current = [];
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      clearFallbackUrls();
    };
  }, []);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(ar ? `تم استلام الملف "${incoming.name}" جاهز للتحليل.` : `Received "${incoming.name}" ready to analyze.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFilesChange = (next: File[]) => {
    setFiles(next);
    setStats(null);
    setSearchablePages([]);
    setSha256('');
    setError('');
    setSuccess('');
    setTotalPagesHint(0);
    setPageRangeInput('');
  };

  const runAnalysis = async (forceOcr = false) => {
    const file = files[0];
    if (!file) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    setSuccess('');
    setStats(null);
    setSearchablePages([]);
    setSha256('');
    setProgress(4);
    setProgressMeta(null);
    setProgressLabel(ar ? 'جارٍ قراءة بنية ملف PDF والبيانات الوصفية...' : 'Reading PDF structure & metadata...');

    let pdfJsDoc: Awaited<ReturnType<typeof loadPdfJsDocument>> | null = null;
    let ocrWorker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      const buf = await file.arrayBuffer();
      const rawBytes = new Uint8Array(buf);
      const pdfVersion = extractPdfVersion(rawBytes);
      const isEncrypted = hasRawPdfEncryptMarker(rawBytes);

      // 1. Structural inspection with pdf-lib
      let metaTitle = '';
      let metaAuthor = '';
      let metaSubject = '';
      let metaKeywords = '';
      let metaCreator = '';
      let metaProducer = '';
      let metaCreated = '';
      let metaModified = '';
      let imageStreamsCount = 0;
      let imageBytesTotal = 0;
      let hasOutlines = false;
      const fontsSet = new Set<string>();
      let pdfLibPagesCount = 0;

      try {
        const libDoc = await PDFDocument.load(rawBytes.slice(), { ignoreEncryption: true });
        pdfLibPagesCount = libDoc.getPageCount();
        metaTitle = libDoc.getTitle() || '';
        metaAuthor = libDoc.getAuthor() || '';
        metaSubject = libDoc.getSubject() || '';
        metaKeywords = libDoc.getKeywords() || '';
        metaCreator = libDoc.getCreator() || '';
        metaProducer = libDoc.getProducer() || '';
        metaCreated = formatDateSafe(libDoc.getCreationDate(), ar);
        metaModified = formatDateSafe(libDoc.getModificationDate(), ar);
        hasOutlines = Boolean(libDoc.catalog.get(PDFName.of('Outlines')));

        const subtypeName = PDFName.of('Subtype');
        const imageName = PDFName.of('Image');
        const baseFontName = PDFName.of('BaseFont');
        const fontTypeName = PDFName.of('Font');
        const typeName = PDFName.of('Type');

        for (const [, obj] of libDoc.context.enumerateIndirectObjects()) {
          if (obj instanceof PDFRawStream) {
            const st = obj.dict.lookupMaybe(subtypeName, PDFName);
            if (st === imageName) {
              imageStreamsCount += 1;
              imageBytesTotal += obj.getContentsSize();
            }
          } else if (obj instanceof PDFDict) {
            const t = obj.lookupMaybe(typeName, PDFName);
            if (t === fontTypeName) {
              const bf = obj.lookupMaybe(baseFontName, PDFName);
              if (bf) {
                const cleaned = cleanFontName(bf.toString());
                if (cleaned && fontsSet.size < 32) fontsSet.add(cleaned);
              }
            }
          }
        }
      } catch {
        // Continue with pdf.js even if pdf-lib encounters unusual structures
      }

      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      setProgress(10);

      // 2. Load document & determine target pages
      pdfJsDoc = await loadPdfJsDocument(rawBytes);
      const totalPages = pdfJsDoc.numPages || pdfLibPagesCount;
      const targetPages = pageRangeInput.trim()
        ? parsePageSelection(totalPages, 1, totalPages, pageRangeInput)
        : Array.from({ length: totalPages }, (_, i) => i + 1);

      if (targetPages.length === 0) {
        throw new Error(ar ? 'نطاق الصفحات غير صالح لهذا الملف.' : 'Invalid page range for this PDF.');
      }

      // 3. Smart Arabic-aware text layer extraction (uses normalizePdfArabicRun + RTL bidi sorting!)
      const rawTextByPage = new Map<number, string>();
      const extractedTextByPage = new Map<number, string>();
      const extractedLinesByPage = new Map<number, number>();
      let garbledDetected = false;

      if (!forceOcr) {
        setProgressLabel(ar ? 'جارٍ استخراج وتنظيف طبقة النص العربية...' : 'Extracting & normalizing PDF text layer...');
        const minPage = targetPages[0];
        const maxPage = targetPages[targetPages.length - 1];
        const extracted = await extractPdfPagesTextCached(file, minPage, maxPage, (pct) => {
          setProgress(10 + Math.round(pct * 0.25));
        });
        const rawSamples: string[] = [];
        for (const ep of extracted) {
          if (targetPages.includes(ep.pageNumber)) {
            const rawTxt = ep.text || '';
            rawTextByPage.set(ep.pageNumber, rawTxt);
            if (rawTxt) rawSamples.push(rawTxt);
            const cleaned = fixArabicText(rawTxt, {
              fixSpaces: true,
              fixPunctuation: true,
              removeTatweel: true,
              removeDiacritics: stripDiacritics,
            });
            extractedTextByPage.set(ep.pageNumber, cleaned);
            extractedLinesByPage.set(ep.pageNumber, ep.lines.length);
          }
        }
        const combinedCheck = detectGarbledPdfText(rawSamples.join('\n'));
        garbledDetected = combinedCheck.isGarbled && !combinedCheck.isEmpty;
      }

      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');

      // 4. Decide whether to run visual OCR (for broken Arabic CMaps or forced OCR)
      const pagesNeedingOcr: number[] = [];
      if (forceOcr) {
        pagesNeedingOcr.push(...targetPages.slice(0, 20));
      } else if (autoOcr && garbledDetected) {
        // Check each page using raw text so diacritic/CMap artifacts are caught reliably
        for (const pNum of targetPages) {
          const rawTxt = rawTextByPage.get(pNum) || '';
          const check = detectGarbledPdfText(rawTxt);
          if (check.isGarbled && !check.isEmpty) {
            pagesNeedingOcr.push(pNum);
          }
        }
        if (pagesNeedingOcr.length === 0) {
          pagesNeedingOcr.push(...targetPages);
        }
        if (pagesNeedingOcr.length > 15) {
          pagesNeedingOcr.length = 15;
        }
      }

      const ocrUsedPages = new Set<number>();
      let ocrFailed = false;
      if (pagesNeedingOcr.length > 0) {
        setProgressLabel(
          forceOcr
            ? (ar ? 'جارٍ تهيئة القراءة البصرية (OCR) لإعادة فحص الصفحات...' : 'Initializing visual OCR...')
            : (ar
                ? 'تم اكتشاف تلف في ترميز العربية بالملف — جارٍ تفعيل القراءة البصرية (OCR) لإصلاح الكلمات...'
                : 'Broken Arabic font encoding detected — running visual OCR to fix text...')
        );
        try {
          const ocrScale = getAdaptiveRenderScale(pagesNeedingOcr.length, 2.5);
          ocrWorker = await createWorker(ocrLang, 1, {
            logger: (m: { status?: string; progress?: number }) => {
              if (m.status === 'recognizing text' && typeof m.progress === 'number') {
                setProgressLabel(
                  ar
                    ? `قراءة الكلمات العربية بصرياً (${Math.round(m.progress * 100)}%)...`
                    : `Reading text visually (${Math.round(m.progress * 100)}%)...`
                );
              }
            },
          });

          const ocrTracker = new EmaProgressTracker(pagesNeedingOcr.length, { unitLabel: ar ? 'ص/ث' : 'p/s' });
          for (let i = 0; i < pagesNeedingOcr.length; i++) {
            if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            const pNum = pagesNeedingOcr[i];
            setProgressLabel(
              ar
                ? `إصلاح وقراءة الصفحة ${pNum} بصرياً (${i + 1} من ${pagesNeedingOcr.length})...`
                : `OCR reading page ${pNum} (${i + 1}/${pagesNeedingOcr.length})...`
            );
            const canvas = await renderPageToCanvas(pdfJsDoc, pNum, ocrScale);
            const res = await ocrWorker.recognize(canvas);
            releaseCanvas(canvas);

            const ocrClean = fixArabicText((res.data.text || '').trim(), {
              fixSpaces: true,
              fixPunctuation: true,
              removeTatweel: true,
              removeDiacritics: stripDiacritics,
              mergeLines: true,
            });
            if (ocrClean) {
              extractedTextByPage.set(pNum, ocrClean);
              extractedLinesByPage.set(pNum, ocrClean.split('\n').filter((l) => l.trim()).length);
              ocrUsedPages.add(pNum);
            }
            setProgressMeta(ocrTracker.record(i + 1));
            setProgress(35 + Math.round(((i + 1) / pagesNeedingOcr.length) * 45));
            await yieldToMain();
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          ocrFailed = true;
        } finally {
          if (ocrWorker) {
            try {
              await ocrWorker.terminate();
            } catch {
              // ignore
            }
            ocrWorker = null;
          }
        }
      }

      // 5. Compute per-page geometry, links, words, entities & keywords
      const pagesOut: PageStat[] = [];
      const searchablePagesOut: SearchablePdfPage[] = [];
      const sizeCountMap = new Map<string, number>();
      const wordFreq = new Map<string, number>();
      const wordDisplayMap = new Map<string, string>();
      const allUniqueWords = new Set<string>();
      const emailsSet = new Set<string>();
      const urlsSet = new Set<string>();
      const phonesSet = new Set<string>();
      const datesSet = new Set<string>();

      let totalWords = 0;
      let totalCharsWithSpaces = 0;
      let totalCharsNoSpaces = 0;
      let totalWordLen = 0;
      let totalLines = 0;
      let totalSentences = 0;
      let totalParagraphs = 0;
      let arabicChars = 0;
      let latinChars = 0;
      let digitChars = 0;
      let otherChars = 0;
      let linksTotal = 0;
      let portraitCount = 0;
      let landscapeCount = 0;
      let squareCount = 0;

      const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
      const urlRe = /https?:\/\/[^\s<>()"'»]+/gi;
      const phoneRe = /(?:\+?\d[\d\s\-()]{7,16}\d)/g;
      const dateRe = /\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/g;

      for (let i = 0; i < targetPages.length; i++) {
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const pNum = targetPages[i];
        const page = await pdfJsDoc.getPage(pNum);
        const vp = page.getViewport({ scale: 1 });
        const wMm = Math.round(vp.width * 0.352778);
        const hMm = Math.round(vp.height * 0.352778);
        const sizeLabel = detectPaperSizeLabel(wMm, hMm);
        sizeCountMap.set(sizeLabel, (sizeCountMap.get(sizeLabel) || 0) + 1);

        let orient: 'portrait' | 'landscape' | 'square' = 'portrait';
        if (Math.abs(wMm - hMm) <= 4) {
          orient = 'square';
          squareCount += 1;
        } else if (wMm > hMm) {
          orient = 'landscape';
          landscapeCount += 1;
        } else {
          portraitCount += 1;
        }

        let linksCount = 0;
        try {
          const annots = await page.getAnnotations({ intent: 'display' });
          for (const a of annots) {
            if (a.subtype === 'Link') {
              linksCount += 1;
              if (typeof a.url === 'string' && a.url.trim() && urlsSet.size < 40) {
                urlsSet.add(a.url.trim());
              }
            }
          }
        } catch {
          // ignore
        }
        linksTotal += linksCount;

        const pageText = (extractedTextByPage.get(pNum) || '').trim();
        const charsWith = pageText.length;
        const charsWithout = pageText.replace(/\s+/g, '').length;
        const lineCount = extractedLinesByPage.get(pNum) || (pageText ? pageText.split('\n').length : 0);
        const wordsArr = pageText ? pageText.split(/\s+/).filter(Boolean) : [];
        const wordCount = wordsArr.length;

        totalWords += wordCount;
        totalCharsWithSpaces += charsWith;
        totalCharsNoSpaces += charsWithout;
        totalLines += lineCount;
        totalParagraphs += pageText ? Math.max(1, pageText.split(/\n{2,}/).filter((x) => x.trim()).length) : 0;

        if (pageText) {
          const sentMatches = pageText.match(/[.!؟。！？]+/g);
          totalSentences += Math.max(1, sentMatches ? sentMatches.length : 1);
        }

        for (let c = 0; c < pageText.length; c++) {
          const code = pageText.charCodeAt(c);
          if (code <= 32) continue;
          if ((code >= 0x0600 && code <= 0x06ff) || (code >= 0xfb50 && code <= 0xfeff)) {
            arabicChars += 1;
          } else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 0x00c0 && code <= 0x024f)) {
            latinChars += 1;
          } else if ((code >= 48 && code <= 57) || (code >= 0x0660 && code <= 0x0669)) {
            digitChars += 1;
          } else {
            otherChars += 1;
          }
        }

        for (const rawW of wordsArr) {
          const norm = normalizeArabicWord(rawW);
          if (!norm) continue;
          totalWordLen += norm.length;
          allUniqueWords.add(norm);
          if (isCleanKeyword(norm)) {
            wordFreq.set(norm, (wordFreq.get(norm) || 0) + 1);
            if (!wordDisplayMap.has(norm)) {
              wordDisplayMap.set(norm, norm);
            }
          }
        }

        if (pageText) {
          if (emailsSet.size < 30) {
            (pageText.match(emailRe) || []).forEach((m) => emailsSet.size < 30 && emailsSet.add(m));
          }
          if (urlsSet.size < 40) {
            (pageText.match(urlRe) || []).forEach((m) => urlsSet.size < 40 && urlsSet.add(m.replace(/[.,;؛)]+$/, '')));
          }
          if (phonesSet.size < 25) {
            (pageText.match(phoneRe) || []).forEach((m) => {
              const digitsOnly = m.replace(/\D/g, '');
              if (digitsOnly.length >= 8 && digitsOnly.length <= 15 && phonesSet.size < 25) {
                phonesSet.add(m.trim());
              }
            });
          }
          if (datesSet.size < 30) {
            (pageText.match(dateRe) || []).forEach((m) => datesSet.size < 30 && datesSet.add(m));
          }
        }

        pagesOut.push({
          page: pNum,
          words: wordCount,
          chars: charsWith,
          lines: lineCount,
          widthMm: wMm,
          heightMm: hMm,
          orientation: orient,
          sizeLabel,
          linksCount,
          isBlankOrImage: wordCount < 5,
          usedOcr: ocrUsedPages.has(pNum),
        });
        searchablePagesOut.push({
          page: pNum,
          text: pageText,
          usedOcr: ocrUsedPages.has(pNum),
        });

        setProgress(Math.min(99, 80 + Math.round(((i + 1) / targetPages.length) * 18)));
        if (i % 5 === 4) await yieldToMain();
      }

      const sortedKeywords = Array.from(wordFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
        .map(([word, count]) => ({
          word: wordDisplayMap.get(word) || word,
          count,
          pct: totalWords > 0 ? Number(((count / totalWords) * 100).toFixed(2)) : 0,
        }));

      const uniqueSizes = Array.from(sizeCountMap.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([label, count]) => ({ label, count }));

      const blankOrImagePages = pagesOut.filter((p) => p.isBlankOrImage).length;
      const textPages = pagesOut.length - blankOrImagePages;

      let textSource: TextSourceMode = 'text-layer';
      if (forceOcr && ocrUsedPages.size > 0) textSource = 'ocr-forced';
      else if (ocrUsedPages.size > 0) textSource = 'ocr-auto';
      else if (garbledDetected) textSource = 'text-garbled';

      setStats({
        fileName: file.name,
        fileSize: file.size,
        pdfVersion,
        isEncrypted,
        textSource,
        ocrPagesCount: ocrUsedPages.size,
        garbledDetected,
        totalPages,
        analyzedPages: pagesOut.length,
        blankOrImagePages,
        textPages,
        words: totalWords,
        uniqueWords: allUniqueWords.size,
        lexicalDiversity: totalWords > 0 ? Math.min(100, Math.round((allUniqueWords.size / totalWords) * 100)) : 0,
        avgWordLength: totalWords > 0 ? Number((totalWordLen / totalWords).toFixed(1)) : 0,
        charsWithSpaces: totalCharsWithSpaces,
        charsNoSpaces: totalCharsNoSpaces,
        lines: totalLines,
        sentences: totalSentences,
        paragraphs: totalParagraphs,
        arabicChars,
        latinChars,
        digitChars,
        otherChars,
        imageStreamsCount,
        imageBytesTotal: Math.min(file.size, imageBytesTotal),
        linksTotal,
        hasOutlines,
        fonts: Array.from(fontsSet),
        portraitCount,
        landscapeCount,
        squareCount,
        unifiedDimensions: uniqueSizes.length <= 1,
        uniqueSizes,
        firstWidthMm: pagesOut[0]?.widthMm || 0,
        firstHeightMm: pagesOut[0]?.heightMm || 0,
        metaTitle,
        metaAuthor,
        metaSubject,
        metaKeywords,
        metaCreator,
        metaProducer,
        metaCreated,
        metaModified,
        pages: pagesOut,
        keywords: sortedKeywords,
        emails: Array.from(emailsSet),
        urls: Array.from(urlsSet),
        phones: Array.from(phonesSet),
        dates: Array.from(datesSet),
      });

      setSearchablePages(searchablePagesOut);
      setTotalPagesHint(totalPages);
      setProgress(100);
      setActiveTab('overview');
      if (ocrUsedPages.size > 0) {
        setSuccess(
          ar
            ? `اكتمل التحليل وتم إصلاح الكلمات العربية بصرياً (OCR) في ${ocrUsedPages.size} صفحة.`
            : `Analysis complete — OCR repaired Arabic text on ${ocrUsedPages.size} pages.`
        );
      } else if (ocrFailed && garbledDetected) {
        setSuccess(
          ar
            ? 'اكتمل التحليل لكن تعذر تحميل محرك OCR بسبب الشبكة — اضغط «تحليل بصري OCR» لاحقاً لإصلاح الكلمات.'
            : 'Analysis done, though OCR engine failed to load (network). Retry OCR later for cleaner text.'
        );
      } else {
        setSuccess(
          ar
            ? `اكتمل تحليل ${pagesOut.length} صفحة بنجاح.`
            : `Completed deep analysis of ${pagesOut.length} pages.`
        );
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setError(ar ? 'تم إلغاء التحليل.' : 'Analysis cancelled.');
      } else {
        setError((e as Error).message || (ar ? 'تعذر تحليل ملف PDF.' : 'Failed to analyze PDF.'));
      }
    } finally {
      if (ocrWorker) {
        try {
          await ocrWorker.terminate();
        } catch {
          // ignore
        }
      }
      if (pdfJsDoc) await destroyPdfJsDocument(pdfJsDoc);
      setLoading(false);
      setProgressLabel('');
    }
  };

  const readingMinutes = stats ? stats.words / Math.max(80, wpm) : 0;
  const speakingMinutes = stats ? stats.words / 130 : 0;

  const filteredPages = useMemo(() => {
    if (!stats) return [];
    const primarySize = stats.uniqueSizes[0]?.label;
    let list = [...stats.pages];
    if (pageFilter === 'text') list = list.filter((p) => !p.isBlankOrImage);
    else if (pageFilter === 'empty') list = list.filter((p) => p.isBlankOrImage);
    else if (pageFilter === 'landscape') list = list.filter((p) => p.orientation === 'landscape');
    else if (pageFilter === 'different') list = list.filter((p) => p.sizeLabel !== primarySize);

    if (pageSort === 'words-desc') list.sort((a, b) => b.words - a.words);
    else if (pageSort === 'words-asc') list.sort((a, b) => a.words - b.words);
    else list.sort((a, b) => a.page - b.page);
    return list;
  }, [stats, pageFilter, pageSort]);

  const maxPageWords = useMemo(() => {
    if (!stats || stats.pages.length === 0) return 1;
    return Math.max(1, ...stats.pages.map((p) => p.words));
  }, [stats]);

  const filteredKeywords = useMemo(() => {
    if (!stats) return [];
    const q = normalizeArabicWord(keywordQuery);
    const list = q ? stats.keywords.filter((k) => k.word.includes(q)) : stats.keywords;
    return list.slice(0, keywordLimit);
  }, [stats, keywordQuery, keywordLimit]);

  const scriptTotal = stats
    ? Math.max(1, stats.arabicChars + stats.latinChars + stats.digitChars + stats.otherChars)
    : 1;

  const imageSharePct = stats && stats.fileSize > 0
    ? Math.min(100, Math.round((stats.imageBytesTotal / stats.fileSize) * 100))
    : 0;

  const recommendations = useMemo(() => {
    if (!stats) return [];
    const list: Array<{ slug: string; title: string; reason: string; tone: 'warn' | 'info' }> = [];
    if (stats.analyzedPages > 0 && stats.blankOrImagePages / stats.analyzedPages >= 0.5) {
      list.push({
        slug: 'ocr',
        title: ar ? 'تحويل OCR لنص قابل للنسخ' : 'Run OCR to extract text',
        reason: ar
          ? `${stats.blankOrImagePages} صفحة من أصل ${stats.analyzedPages} تحتوي على صور أو شبه فارغة.`
          : `${stats.blankOrImagePages} of ${stats.analyzedPages} pages appear scanned or blank.`,
        tone: 'warn',
      });
    }
    if (imageSharePct >= 55 && stats.fileSize > 500_000) {
      list.push({
        slug: 'compress-pdf',
        title: ar ? 'ضغط حجم الملف' : 'Compress PDF',
        reason: ar
          ? `الصور تشكّل نحو ${imageSharePct}% من حجم الملف (${formatBytes(stats.imageBytesTotal)}).`
          : `Images account for ~${imageSharePct}% of file size (${formatBytes(stats.imageBytesTotal)}).`,
        tone: 'info',
      });
    }
    if (!stats.unifiedDimensions) {
      list.push({
        slug: 'resize-pdf',
        title: ar ? 'توحيد مقاس الصفحات' : 'Unify page sizes',
        reason: ar
          ? `يحتوي الملف على ${stats.uniqueSizes.length} مقاسات مختلفة.`
          : `Document mixes ${stats.uniqueSizes.length} distinct page sizes.`,
        tone: 'info',
      });
    }
    if (!stats.metaTitle && !stats.metaAuthor && stats.words > 100) {
      list.push({
        slug: 'hide-info',
        title: ar ? 'تحرير أو تنظيف البيانات الوصفية' : 'Edit/Clean metadata',
        reason: ar
          ? 'العنوان والمؤلف غير محددين في البيانات الوصفية.'
          : 'Title and author metadata fields are empty.',
        tone: 'info',
      });
    }
    if (stats.words > 250) {
      list.push({
        slug: 'ai-summarize',
        title: ar ? 'تلخيص المستند' : 'Summarize PDF',
        reason: ar
          ? `الملف يحتوي على ${stats.words.toLocaleString()} كلمة (${formatDuration(readingMinutes, ar)} قراءة).`
          : `Contains ${stats.words.toLocaleString()} words (${formatDuration(readingMinutes, ar)} read).`,
        tone: 'info',
      });
    }
    return list;
  }, [stats, imageSharePct, ar, readingMinutes]);

  const handleSendToTool = (slug: string) => {
    const file = files[0];
    if (!file) return;
    setHandoffFile(file);
    navigate(`/${slug}`);
  };

  const handleComputeSha256 = async () => {
    const file = files[0];
    if (!file || typeof crypto === 'undefined' || !crypto.subtle) return;
    if (sha256) {
      try {
        await navigator.clipboard.writeText(sha256);
        setCopiedId('sha');
        setTimeout(() => setCopiedId(''), 1800);
      } catch {
        // ignore
      }
      return;
    }
    setHashing(true);
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      setSha256(hex);
    } catch {
      // ignore
    } finally {
      setHashing(false);
    }
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore
    }
  };

  const textQualityLabel = (mode: TextSourceMode, ocrCount: number) => {
    if (mode === 'ocr-forced') return ar ? `قراءة بصرية OCR كاملة (${ocrCount} صفحة)` : `Full visual OCR (${ocrCount} pages)`;
    if (mode === 'ocr-auto') return ar ? `تم اكتشاف ترميز عربي تالف وإصلاحه بـ OCR (${ocrCount} صفحة)` : `Broken Arabic CMap fixed via OCR (${ocrCount} pages)`;
    if (mode === 'text-garbled') return ar ? 'تحذير: ترميز خط PDF الأصلي يحتوي على خلل — يُنصح بتفعيل OCR' : 'Warning: PDF font encoding has errors — run OCR';
    return ar ? 'طبقة نصية سليمة ومنظّفة' : 'Clean normalized text layer';
  };

  const buildTextReport = (s: DeepPdfStats): string => {
    const lines = [
      `${ar ? 'تقرير تحليل ملف PDF' : 'PDF Analytics Report'} — Nova PDF`,
      '========================================',
      `${ar ? 'اسم الملف' : 'File'}: ${s.fileName}`,
      `${ar ? 'الحجم' : 'Size'}: ${formatBytes(s.fileSize)} | ${s.pdfVersion} | ${s.isEncrypted ? (ar ? 'محمي/مشفر' : 'Encrypted') : (ar ? 'غير مشفر' : 'Unencrypted')}`,
      `${ar ? 'جودة النص' : 'Text quality'}: ${textQualityLabel(s.textSource, s.ocrPagesCount)}`,
      `${ar ? 'الصفحات' : 'Pages'}: ${s.analyzedPages} / ${s.totalPages} (${ar ? 'نصية' : 'text'}: ${s.textPages}, ${ar ? 'صور/فارغة' : 'scanned/blank'}: ${s.blankOrImagePages})`,
      `${ar ? 'الكلمات' : 'Words'}: ${s.words.toLocaleString()} (${ar ? 'فريدة' : 'unique'}: ${s.uniqueWords.toLocaleString()}, ${ar ? 'التنوع' : 'diversity'}: ${s.lexicalDiversity}%)`,
      `${ar ? 'الأحرف (مع/بدون مسافات)' : 'Chars (with/no spaces)'}: ${s.charsWithSpaces.toLocaleString()} / ${s.charsNoSpaces.toLocaleString()}`,
      `${ar ? 'الجمل / الفقرات / الأسطر' : 'Sentences / Paragraphs / Lines'}: ${s.sentences.toLocaleString()} / ${s.paragraphs.toLocaleString()} / ${s.lines.toLocaleString()}`,
      `${ar ? 'وقت القراءة' : 'Reading time'} (${wpm} WPM): ${formatDuration(readingMinutes, ar)}`,
      `${ar ? 'وقت الإلقاء الصوتي' : 'Speaking time'} (130 WPM): ${formatDuration(speakingMinutes, ar)}`,
      `${ar ? 'توزيع النصوص' : 'Script mix'}: ${ar ? 'عربي' : 'Arabic'} ${Math.round((s.arabicChars / scriptTotal) * 100)}% | ${ar ? 'لاتيني' : 'Latin'} ${Math.round((s.latinChars / scriptTotal) * 100)}% | ${ar ? 'أرقام' : 'Digits'} ${Math.round((s.digitChars / scriptTotal) * 100)}%`,
      `${ar ? 'الصور المضمّنة' : 'Embedded images'}: ${s.imageStreamsCount} (${formatBytes(s.imageBytesTotal)} - ${imageSharePct}%)`,
      `${ar ? 'الروابط التفاعلية' : 'Links'}: ${s.linksTotal} | ${ar ? 'الفهرس' : 'Bookmarks'}: ${s.hasOutlines ? (ar ? 'نعم' : 'Yes') : (ar ? 'لا' : 'No')}`,
      `${ar ? 'المقاسات' : 'Page sizes'}: ${s.uniqueSizes.map((u) => `${u.label} (${u.count})`).join(', ')}`,
      '',
      `${ar ? 'أكثر الكلمات تكراراً' : 'Top keywords'}:`,
      s.keywords.slice(0, 20).map((k) => `${k.word} (${k.count})`).join(', '),
      '',
      `${ar ? 'البيانات الوصفية' : 'Metadata'}:`,
      `${ar ? 'العنوان' : 'Title'}: ${s.metaTitle || '-'}`,
      `${ar ? 'المؤلف' : 'Author'}: ${s.metaAuthor || '-'}`,
      `${ar ? 'الموضوع' : 'Subject'}: ${s.metaSubject || '-'}`,
      `${ar ? 'الكلمات المفتاحية' : 'Keywords'}: ${s.metaKeywords || '-'}`,
      `${ar ? 'البرنامج المنشئ' : 'Creator'}: ${s.metaCreator || '-'}`,
      `${ar ? 'المنتج' : 'Producer'}: ${s.metaProducer || '-'}`,
      `${ar ? 'تاريخ الإنشاء' : 'Created'}: ${s.metaCreated || '-'}`,
      `${ar ? 'تاريخ التعديل' : 'Modified'}: ${s.metaModified || '-'}`,
    ];
    if (sha256) lines.push(`SHA-256: ${sha256}`);
    return lines.join('\n');
  };

  const handleExportTxt = () => {
    if (!stats) return;
    downloadText(buildTextReport(stats), `${baseName(stats.fileName)}-stats.txt`);
  };

  const handleExportCsv = () => {
    if (!stats) return;
    const header = ['Page', 'Words', 'Chars', 'Lines', 'WidthMm', 'HeightMm', 'Size', 'Orientation', 'Links', 'BlankOrImage', 'UsedOCR']
      .map(escapeCsvCell)
      .join(',');
    const rows = stats.pages.map((p) =>
      [
        p.page,
        p.words,
        p.chars,
        p.lines,
        p.widthMm,
        p.heightMm,
        p.sizeLabel,
        p.orientation,
        p.linksCount,
        p.isBlankOrImage ? 'yes' : 'no',
        p.usedOcr ? 'yes' : 'no',
      ]
        .map((v) => escapeCsvCell(String(v)))
        .join(',')
    );
    downloadText([header, ...rows].join('\n'), `${baseName(stats.fileName)}-pages.csv`, 'text/csv;charset=utf-8');
  };

  const handleExportJson = () => {
    if (!stats) return;
    downloadText(
      JSON.stringify(
        { ...stats, wpm, readingMinutes: Number(readingMinutes.toFixed(1)), sha256: sha256 || undefined },
        null,
        2
      ),
      `${baseName(stats.fileName)}-stats.json`,
      'application/json;charset=utf-8'
    );
  };

  /** Multi-page A4 PDF report with proper RTL bidi spans & zero clipped rows */
  const handleExportPdfReport = async () => {
    if (!stats) return;
    setExportingPdf(true);
    setError('');
    let container: HTMLDivElement | null = null;
    const newFallbackUrls: string[] = [];
    try {
      await ensureArabicFontLoaded('Cairo');
      const dir = ar ? 'rtl' : 'ltr';
      const sizesFormatted = stats.uniqueSizes
        .map((u) => `<span dir="ltr" style="display:inline-block;">${escapeHtml(u.label)} (${u.count})</span>`)
        .join(' · ');

      const rowsHtml = stats.keywords
        .slice(0, 20)
        .map(
          (k, idx) =>
            `<tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
              <td style="border:1px solid #cbd5e1;padding:7px 10px;text-align:center;color:#64748b;">${idx + 1}</td>
              <td style="border:1px solid #cbd5e1;padding:7px 10px;font-weight:700;color:#0f1f24;">${escapeHtml(k.word)}</td>
              <td style="border:1px solid #cbd5e1;padding:7px 10px;text-align:center;font-weight:700;color:#0f766e;">${k.count.toLocaleString()}</td>
              <td style="border:1px solid #cbd5e1;padding:7px 10px;text-align:center;color:#475569;"><span dir="ltr">${k.pct}%</span></td>
            </tr>`
        )
        .join('');

      const qualityBg =
        stats.textSource === 'text-garbled' ? '#fffbeb' : '#f0fdfa';
      const qualityBorder =
        stats.textSource === 'text-garbled' ? '#fcd34d' : '#99f6e4';
      const qualityColor =
        stats.textSource === 'text-garbled' ? '#92400e' : '#115e59';

      container = document.createElement('div');
      container.dir = dir;
      container.style.position = 'fixed';
      container.style.left = '-9999px';
      container.style.top = '0';
      container.style.width = '794px';
      container.style.background = '#ffffff';
      container.style.padding = '44px 48px';
      container.style.boxSizing = 'border-box';
      container.style.fontFamily = 'Cairo, system-ui, sans-serif';
      container.style.color = '#0f1f24';
      container.innerHTML = `
        <div style="border-bottom:2px solid #0f766e;padding-bottom:12px;margin-bottom:16px;">
          <h1 style="margin:0;font-size:24px;font-weight:900;color:#0f292e;">${ar ? 'تقرير إحصائيات وتحليل PDF' : 'PDF Analytics Report'}</h1>
          <p style="margin:6px 0 0;font-size:12.5px;color:#475569;">
            <span dir="auto">${escapeHtml(stats.fileName)}</span> · <span dir="ltr">${formatBytes(stats.fileSize)}</span> · <span dir="ltr">${escapeHtml(stats.pdfVersion)}</span>
          </p>
        </div>
        <div style="background:${qualityBg};border:1px solid ${qualityBorder};color:${qualityColor};border-radius:8px;padding:9px 12px;font-size:12px;font-weight:700;margin-bottom:16px;">
          ${ar ? 'حالة استخراج النص:' : 'Text extraction:'} ${escapeHtml(textQualityLabel(stats.textSource, stats.ocrPagesCount))}
        </div>
        <table style="width:100%;border-collapse:collapse;margin-bottom:18px;font-size:12.5px;">
          <tr>
            <td style="border:1px solid #cde4e0;background:#f0fdfa;padding:10px;"><strong>${ar ? 'الصفحات:' : 'Pages:'}</strong> <span dir="ltr">${stats.analyzedPages} / ${stats.totalPages}</span></td>
            <td style="border:1px solid #cde4e0;background:#f0fdfa;padding:10px;"><strong>${ar ? 'الكلمات:' : 'Words:'}</strong> ${stats.words.toLocaleString()}</td>
            <td style="border:1px solid #cde4e0;background:#f0fdfa;padding:10px;"><strong>${ar ? 'الأحرف:' : 'Chars:'}</strong> ${stats.charsWithSpaces.toLocaleString()}</td>
          </tr>
          <tr>
            <td style="border:1px solid #cde4e0;background:#f8fafc;padding:10px;"><strong>${ar ? 'وقت القراءة:' : 'Reading:'}</strong> ${escapeHtml(formatDuration(readingMinutes, ar))}</td>
            <td style="border:1px solid #cde4e0;background:#f8fafc;padding:10px;"><strong>${ar ? 'الصور:' : 'Images:'}</strong> ${stats.imageStreamsCount} (<span dir="ltr">${imageSharePct}%</span>)</td>
            <td style="border:1px solid #cde4e0;background:#f8fafc;padding:10px;"><strong>${ar ? 'التنوع اللغوي:' : 'Diversity:'}</strong> <span dir="ltr">${stats.lexicalDiversity}%</span></td>
          </tr>
        </table>
        <h2 style="font-size:16px;font-weight:800;color:#0f292e;margin:14px 0 8px;">${ar ? 'ملخص البنية والبيانات الوصفية' : 'Structure & Metadata'}</h2>
        <p style="font-size:12.5px;line-height:1.95;margin:0 0 14px;color:#334155;">
          ${ar ? 'العنوان:' : 'Title:'} <strong>${escapeHtml(stats.metaTitle || '-')}</strong> ·
          ${ar ? 'المؤلف:' : 'Author:'} <strong>${escapeHtml(stats.metaAuthor || '-')}</strong><br/>
          ${ar ? 'صفحات نصية:' : 'Text pages:'} ${stats.textPages} · ${ar ? 'صور/فارغة:' : 'Scanned/Blank:'} ${stats.blankOrImagePages} · ${ar ? 'الروابط:' : 'Links:'} ${stats.linksTotal}<br/>
          ${ar ? 'المقاسات:' : 'Sizes:'} ${sizesFormatted}
        </p>
        ${
          rowsHtml
            ? `<h2 style="font-size:16px;font-weight:800;color:#0f292e;margin:14px 0 8px;">${ar ? 'أكثر الكلمات تكراراً' : 'Top Keywords'}</h2>
               <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
                 <thead>
                   <tr style="background:#0f766e;color:#ffffff;">
                     <th style="padding:8px;border:1px solid #0f766e;width:44px;">#</th>
                     <th style="padding:8px 10px;border:1px solid #0f766e;text-align:start;">${ar ? 'الكلمة' : 'Word'}</th>
                     <th style="padding:8px 10px;border:1px solid #0f766e;width:90px;">${ar ? 'التكرار' : 'Count'}</th>
                     <th style="padding:8px 10px;border:1px solid #0f766e;width:90px;">${ar ? 'النسبة' : 'Share'}</th>
                   </tr>
                 </thead>
                 <tbody>${rowsHtml}</tbody>
               </table>`
            : ''
        }
      `;
      document.body.appendChild(container);
      const canvas = await safeHtml2Canvas(container, {
        scale: 1.9,
        width: 794,
        windowWidth: 794,
        x: 0,
        y: 0,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      document.body.removeChild(container);
      container = null;

      // Clean pixel-aware multi-page slicing so rows and lines are NEVER cut in half
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      const pageW = 210;
      const pageH = 297;
      const contentH = pageH - 14;
      const pxPerMm = canvas.width / pageW;
      const maxSlicePx = Math.max(160, Math.floor(contentH * pxPerMm));
      const slices = computeSmartCanvasSlices(canvas, {
        maxSlicePx,
        bgHex: '#ffffff',
        minFillRatio: 0.35,
        fitSinglePageRatio: 1.28,
      });
      let outPages = 0;

      for (const sl of slices) {
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = Math.max(1, sl.height);
        const pCtx = pageCanvas.getContext('2d')!;
        pCtx.fillStyle = '#ffffff';
        pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pCtx.drawImage(canvas, 0, sl.startY, canvas.width, sl.height, 0, 0, canvas.width, sl.height);

        const sliceBytes = await canvasToBytes(pageCanvas, 'image/jpeg', 0.94);
        releaseCanvas(pageCanvas);

        const copyB = new Uint8Array(sliceBytes.byteLength);
        copyB.set(sliceBytes);
        newFallbackUrls.push(URL.createObjectURL(new Blob([copyB], { type: 'image/jpeg' })));

        const rect = computeFittedSliceRect({
          sliceWidthPx: canvas.width,
          sliceHeightPx: sl.height,
          pageWidthMm: pageW,
          pageHeightMm: contentH,
          padXMm: 0,
          padYMm: 2,
        });
        if (outPages > 0) pdf.addPage();
        pdf.addImage(sliceBytes, 'JPEG', rect.x, rect.y, rect.w, rect.h, undefined, 'FAST');
        outPages += 1;
        await yieldToMain();
      }
      releaseCanvas(canvas);

      // Stamp subtle page numbers
      pdf.setFontSize(8.5);
      pdf.setTextColor(100, 116, 139);
      for (let p = 1; p <= outPages; p++) {
        pdf.setPage(p);
        pdf.text(`${p} / ${outPages}`, pageW / 2, pageH - 4.5, { align: 'center' });
      }

      const bytes = new Uint8Array(pdf.output('arraybuffer'));
      clearFallbackUrls();
      fallbackUrlsRef.current = newFallbackUrls;

      onPreview({
        kind: 'pdf',
        bytes,
        filename: `${baseName(stats.fileName)}-report.pdf`,
        mime: 'application/pdf',
        originalPages: outPages,
        fallbackPages: [...newFallbackUrls],
      });
      setSuccess(
        ar
          ? `تم تجهيز تقرير PDF من ${outPages} صفحة — راجع المعاينة بالأسفل.`
          : `PDF report ready (${outPages} page(s)) — preview below.`
      );
    } catch (e) {
      newFallbackUrls.forEach((u) => {
        if (u.startsWith('blob:')) URL.revokeObjectURL(u);
      });
      setError((e as Error).message || (ar ? 'تعذر إنشاء تقرير PDF.' : 'Failed to export PDF report.'));
    } finally {
      if (container && container.parentNode) container.parentNode.removeChild(container);
      setExportingPdf(false);
    }
  };

  const tabs: Array<{ id: StatsTab; label: string }> = [
    { id: 'overview', label: ar ? 'نظرة عامة' : 'Overview' },
    { id: 'search', label: ar ? 'بحث ذكي' : 'Smart Search' },
    { id: 'pages', label: ar ? `الصفحات (${stats?.analyzedPages ?? 0})` : `Pages (${stats?.analyzedPages ?? 0})` },
    { id: 'words', label: ar ? 'الكلمات والكيانات' : 'Words & Entities' },
    { id: 'meta', label: ar ? 'البيانات الوصفية' : 'Metadata' },
  ];

  return (
    <div className="space-y-5">
      <FileDrop
        accept="application/pdf,.pdf"
        files={files}
        onFilesChange={handleFilesChange}
      />

      {files[0] && (
        <div className="space-y-3 p-4 rounded-xl border border-[#e0e9e7] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619]">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'نطاق الصفحات (اختياري)' : 'Page range (optional)'}
              </span>
              <input
                type="text"
                dir="ltr"
                value={pageRangeInput}
                onChange={(e) => setPageRangeInput(e.target.value)}
                placeholder={totalPagesHint ? `1-${totalPagesHint}` : ar ? '1-20 أو الكل' : '1-20 or all'}
                className="nova-input text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between tabular-nums">
                <span>{ar ? 'سرعة القراءة' : 'Reading speed'}</span>
                <span className="text-[#0f766e] dark:text-[#2dd4bf]">{wpm} WPM</span>
              </span>
              <select
                value={wpm}
                onChange={(e) => setWpm(Number(e.target.value))}
                className="nova-input text-sm font-semibold"
              >
                <option value={150}>{ar ? '150 كلمة/د (متأنية)' : '150 WPM (Careful)'}</option>
                <option value={200}>{ar ? '200 كلمة/د (متوسطة)' : '200 WPM (Average)'}</option>
                <option value={250}>{ar ? '250 كلمة/د (سريعة)' : '250 WPM (Fast)'}</option>
                <option value={320}>{ar ? '320 كلمة/د (تصفح)' : '320 WPM (Skimming)'}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'لغة الفحص البصري OCR' : 'OCR language'}
              </span>
              <select
                value={ocrLang}
                onChange={(e) => setOcrLang(e.target.value as 'ara+eng' | 'ara' | 'eng')}
                className="nova-input text-sm font-semibold"
              >
                <option value="ara+eng">{ar ? 'عربي + إنجليزي' : 'Arabic + English'}</option>
                <option value="ara">{ar ? 'عربي فقط (أسرع)' : 'Arabic only'}</option>
                <option value="eng">{ar ? 'إنجليزي فقط' : 'English only'}</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-700 dark:text-slate-200 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoOcr}
                onChange={(e) => setAutoOcr(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>
                {ar
                  ? 'إصلاح الكلمات العربية التالفة تلقائياً عبر OCR'
                  : 'Auto-repair garbled Arabic fonts via OCR'}
              </span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={stripDiacritics}
                onChange={(e) => setStripDiacritics(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>
                {ar
                  ? 'توحيد الكلمات وإزالة التشكيل عند الإحصاء'
                  : 'Strip diacritics to merge Arabic word variants'}
              </span>
            </label>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={loading || !files[0]}
          onClick={() => void runAnalysis(false)}
          className="nova-btn-primary w-full sm:w-auto"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BarChart3 className="w-4 h-4" />}
          <span>{stats ? (ar ? 'إعادة التحليل' : 'Re-analyze PDF') : (ar ? 'تحليل وإحصاء شامل' : 'Run Deep Analysis')}</span>
        </button>
        {files[0] && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void runAnalysis(true)}
            className="nova-btn-secondary w-full sm:w-auto"
          >
            <ScanText className="w-4 h-4" />
            <span>{ar ? 'تحليل بصري دقيق (OCR)' : 'Force visual OCR'}</span>
          </button>
        )}
      </div>

      {loading && (
        <ProgressBar
          value={progress}
          label={progressLabel || (ar ? 'جارٍ تحليل الملف...' : 'Analyzing PDF...')}
          currentStep={progressMeta?.currentStep}
          totalSteps={progressMeta?.totalSteps}
          elapsedSeconds={progressMeta?.elapsedSeconds}
          estimatedSecondsRemaining={progressMeta?.estimatedSecondsRemaining}
          speedText={progressMeta?.speedText}
          onCancel={() => abortRef.current?.abort()}
        />
      )}

      <StatusAlert error={error} success={success} />

      {stats && (
        <div className="space-y-5 pt-2">
          {/* Text Quality Status Strip */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-bold ${
              stats.textSource === 'text-garbled'
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                : 'bg-[#f0fdfa] dark:bg-[#0d2221] border-[#99f6e4] dark:border-[#1e4a47] text-[#115e59] dark:text-[#2dd4bf]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {stats.textSource === 'text-garbled' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{textQualityLabel(stats.textSource, stats.ocrPagesCount)}</span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {stats.textSource === 'text-garbled' && (
                <button
                  type="button"
                  onClick={() => void runAnalysis(true)}
                  className="px-3 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold hover:opacity-90 cursor-pointer"
                >
                  {ar ? 'إصلاح عبر OCR الآن' : 'Repair with OCR'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('search')}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0f766e] text-white text-[11px] font-bold hover:opacity-90 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{ar ? 'بحث داخل الملف' : 'Search inside PDF'}</span>
              </button>
            </div>
          </div>

          {/* Tab Switcher */}
          <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer flex-1 sm:flex-initial whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-[#0f766e] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              {/* Primary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {[
                  {
                    label: ar ? 'الصفحات' : 'Pages',
                    val: `${stats.analyzedPages.toLocaleString()}${stats.analyzedPages !== stats.totalPages ? ` / ${stats.totalPages}` : ''}`,
                    sub: ar ? `${stats.textPages} نصية · ${stats.blankOrImagePages} صور/فارغة` : `${stats.textPages} text · ${stats.blankOrImagePages} img/blank`,
                  },
                  {
                    label: ar ? 'الكلمات' : 'Words',
                    val: stats.words.toLocaleString(),
                    sub: ar ? `${Math.round(stats.words / Math.max(1, stats.analyzedPages)).toLocaleString()} كلمة/صفحة` : `${Math.round(stats.words / Math.max(1, stats.analyzedPages)).toLocaleString()} / page`,
                  },
                  {
                    label: ar ? 'الأحرف' : 'Characters',
                    val: stats.charsWithSpaces.toLocaleString(),
                    sub: ar ? `${stats.charsNoSpaces.toLocaleString()} بدون مسافات` : `${stats.charsNoSpaces.toLocaleString()} no spaces`,
                  },
                  {
                    label: ar ? 'وقت القراءة' : 'Reading time',
                    val: formatDuration(readingMinutes, ar),
                    sub: ar ? `إلقاء صوتي: ${formatDuration(speakingMinutes, ar)}` : `Speaking: ${formatDuration(speakingMinutes, ar)}`,
                  },
                  {
                    label: ar ? 'الجمل / الفقرات' : 'Sentences / Paras',
                    val: `${stats.sentences.toLocaleString()} / ${stats.paragraphs.toLocaleString()}`,
                    sub: ar ? `${stats.lines.toLocaleString()} سطر` : `${stats.lines.toLocaleString()} lines`,
                  },
                  {
                    label: ar ? 'التنوع المعجمي' : 'Vocabulary',
                    val: `${stats.lexicalDiversity}%`,
                    sub: ar ? `${stats.uniqueWords.toLocaleString()} كلمة فريدة` : `${stats.uniqueWords.toLocaleString()} unique words`,
                  },
                  {
                    label: ar ? 'حجم الملف' : 'File size',
                    val: formatBytes(stats.fileSize),
                    sub: `${stats.pdfVersion} · ${formatBytes(Math.round(stats.fileSize / Math.max(1, stats.totalPages)))} / ${ar ? 'ص' : 'p'}`,
                  },
                  {
                    label: ar ? 'مقاس الصفحة' : 'Dimensions',
                    val: stats.uniqueSizes[0]?.label || `${stats.firstWidthMm}×${stats.firstHeightMm} mm`,
                    sub: stats.unifiedDimensions
                      ? (ar ? 'جميع الصفحات موحّدة' : 'Unified sizes')
                      : (ar ? `${stats.uniqueSizes.length} مقاسات مختلطة` : `${stats.uniqueSizes.length} mixed sizes`),
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619] p-3.5 space-y-1"
                  >
                    <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      {item.label}
                    </p>
                    <p className="text-lg sm:text-xl font-black text-[#0f1f24] dark:text-white tabular-nums truncate">
                      {item.val}
                    </p>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {item.sub}
                    </p>
                  </div>
                ))}
              </div>

              {/* Script Composition Bar */}
              {(stats.arabicChars + stats.latinChars + stats.digitChars + stats.otherChars) > 0 && (
                <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-3">
                  <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                    <span>{ar ? 'توزيع اللغة والمحارف' : 'Language & Script Mix'}</span>
                  </h3>
                  <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                    <div
                      style={{ width: `${(stats.arabicChars / scriptTotal) * 100}%` }}
                      className="bg-[#0f766e] h-full"
                    />
                    <div
                      style={{ width: `${(stats.latinChars / scriptTotal) * 100}%` }}
                      className="bg-sky-500 h-full"
                    />
                    <div
                      style={{ width: `${(stats.digitChars / scriptTotal) * 100}%` }}
                      className="bg-amber-500 h-full"
                    />
                    <div
                      style={{ width: `${(stats.otherChars / scriptTotal) * 100}%` }}
                      className="bg-slate-400 h-full"
                    />
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#0f766e]" />
                      {ar ? 'عربي' : 'Arabic'}: {Math.round((stats.arabicChars / scriptTotal) * 100)}%
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" />
                      {ar ? 'لاتيني' : 'Latin'}: {Math.round((stats.latinChars / scriptTotal) * 100)}%
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                      {ar ? 'أرقام' : 'Digits'}: {Math.round((stats.digitChars / scriptTotal) * 100)}%
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-slate-400" />
                      {ar ? 'رموز' : 'Symbols'}: {Math.round((stats.otherChars / scriptTotal) * 100)}%
                    </span>
                  </div>
                </div>
              )}

              {/* Technical Audit & Fonts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-2.5">
                  <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                    <span>{ar ? 'فحص البنية والجودة' : 'Structure & Health Check'}</span>
                  </h3>
                  <ul className="space-y-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <li className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                        {ar ? 'الصور المضمّنة' : 'Embedded images'}
                      </span>
                      <span className="tabular-nums font-bold">
                        {stats.imageStreamsCount} (<span dir="ltr">{formatBytes(stats.imageBytesTotal)} · {imageSharePct}%</span>)
                      </span>
                    </li>
                    <li className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-slate-400" />
                        {ar ? 'الروابط التفاعلية' : 'Clickable links'}
                      </span>
                      <span className="tabular-nums font-bold">{stats.linksTotal}</span>
                    </li>
                    <li className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {ar ? 'اتجاه الصفحات' : 'Orientation'}
                      </span>
                      <span className="tabular-nums font-bold">
                        {ar ? 'عمودي' : 'P'}: {stats.portraitCount} · {ar ? 'أفقي' : 'L'}: {stats.landscapeCount}
                        {stats.squareCount > 0 ? ` · ${ar ? 'مربع' : 'S'}: ${stats.squareCount}` : ''}
                      </span>
                    </li>
                    <li className="flex items-center justify-between gap-2">
                      <span>{ar ? 'فهرس إشارات مرجعية' : 'Bookmarks / Outline'}</span>
                      <span className={`font-bold ${stats.hasOutlines ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                        {stats.hasOutlines ? (ar ? 'متوفر' : 'Present') : (ar ? 'غير موجود' : 'None')}
                      </span>
                    </li>
                    <li className="flex items-center justify-between gap-2">
                      <span>{ar ? 'حالة التشفير' : 'Encryption'}</span>
                      <span className={`font-bold ${stats.isEncrypted ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {stats.isEncrypted ? (ar ? 'محمي/مشفر' : 'Encrypted') : (ar ? 'مفتوح' : 'Open')}
                      </span>
                    </li>
                  </ul>
                </div>

                {/* Detected Fonts */}
                <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-2.5">
                  <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white flex items-center gap-2">
                    <Type className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                    <span>{ar ? `الخطوط المكتشفة (${stats.fonts.length})` : `Detected Fonts (${stats.fonts.length})`}</span>
                  </h3>
                  {stats.fonts.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                      {stats.fonts.map((font) => (
                        <span
                          key={font}
                          dir="ltr"
                          className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                        >
                          {font}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {ar ? 'لم يتم اكتشاف خطوط نصية مضمّنة (قد يكون الملف ممسوحاً ضوئياً).' : 'No embedded text fonts detected.'}
                    </p>
                  )}
                </div>
              </div>

              {/* Actionable Recommendations */}
              {recommendations.length > 0 && (
                <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-3">
                  <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white">
                    {ar ? 'توصيات ذكية بناءً على تحليل الملف' : 'Actionable Recommendations'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {recommendations.map((rec) => (
                      <button
                        key={rec.slug}
                        type="button"
                        onClick={() => handleSendToTool(rec.slug)}
                        className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131d20] hover:border-[#0f766e] dark:hover:border-[#2dd4bf] text-start transition-colors cursor-pointer"
                      >
                        {rec.tone === 'warn' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-extrabold text-[#0f1f24] dark:text-white flex items-center gap-1">
                            <span>{rec.title}</span>
                            <ArrowLeftRight className="w-3 h-3 text-slate-400" />
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                            {rec.reason}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PAGES TAB */}
          {activeTab === 'pages' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white">
                    {ar ? 'مخطط كثافة الكلمات لكل صفحة' : 'Words per Page Density'}
                  </h3>
                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                    {ar ? `الأعلى: ${maxPageWords.toLocaleString()} كلمة` : `Peak: ${maxPageWords.toLocaleString()} words`}
                  </span>
                </div>
                <div className="h-28 flex items-end gap-1 overflow-x-auto pb-1 pt-2">
                  {stats.pages.slice(0, 80).map((p) => {
                    const pct = Math.max(4, Math.round((p.words / maxPageWords) * 100));
                    return (
                      <div
                        key={p.page}
                        title={`${ar ? 'صفحة' : 'Page'} ${p.page}: ${p.words.toLocaleString()} ${ar ? 'كلمة' : 'words'}`}
                        className="flex-1 min-w-[8px] max-w-[26px] h-full flex flex-col justify-end items-center group"
                      >
                        <div
                          style={{ height: `${p.isBlankOrImage ? 8 : pct}%` }}
                          className={`w-full rounded-t-sm transition-opacity group-hover:opacity-80 ${
                            p.isBlankOrImage ? 'bg-amber-400/80' : p.usedOcr ? 'bg-sky-600' : 'bg-[#0f766e]'
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {([
                    ['all', ar ? 'الكل' : 'All'],
                    ['text', ar ? 'نصية' : 'Text'],
                    ['empty', ar ? 'صور/فارغة' : 'Img/Blank'],
                    ['landscape', ar ? 'أفقية' : 'Landscape'],
                    ['different', ar ? 'مختلفة المقاس' : 'Diff size'],
                  ] as Array<[PageFilter, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPageFilter(id)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                        pageFilter === id
                          ? 'bg-[#0f292e] dark:bg-[#0f766e] text-white border-transparent'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <select
                  value={pageSort}
                  onChange={(e) => setPageSort(e.target.value as PageSort)}
                  className="nova-input py-1.5 text-xs font-bold w-auto"
                >
                  <option value="page">{ar ? 'ترتيب: رقم الصفحة' : 'Sort: Page #'}</option>
                  <option value="words-desc">{ar ? 'ترتيب: الأكثر كلمات' : 'Sort: Most words'}</option>
                  <option value="words-asc">{ar ? 'ترتيب: الأقل كلمات' : 'Sort: Fewest words'}</option>
                </select>
              </div>

              <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 sticky top-0 text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="px-3 py-2.5 text-start font-extrabold">#</th>
                      <th className="px-3 py-2.5 text-start font-extrabold">{ar ? 'الكلمات' : 'Words'}</th>
                      <th className="px-3 py-2.5 text-start font-extrabold">{ar ? 'الأحرف' : 'Chars'}</th>
                      <th className="px-3 py-2.5 text-start font-extrabold">{ar ? 'المقاس' : 'Size'}</th>
                      <th className="px-3 py-2.5 text-start font-extrabold">{ar ? 'روابط' : 'Links'}</th>
                      <th className="px-3 py-2.5 text-start font-extrabold">{ar ? 'الحالة' : 'Source'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                    {filteredPages.map((p) => (
                      <tr key={p.page} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                        <td className="px-3 py-2 font-bold text-[#0f1f24] dark:text-white">{p.page}</td>
                        <td className="px-3 py-2 font-bold text-[#0f766e] dark:text-[#2dd4bf]">{p.words.toLocaleString()}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{p.chars.toLocaleString()}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap" dir="ltr">
                          {p.sizeLabel} ({p.orientation === 'landscape' ? 'L' : p.orientation === 'square' ? 'S' : 'P'})
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{p.linksCount}</td>
                        <td className="px-3 py-2 font-bold">
                          {p.isBlankOrImage ? (
                            <span className="text-amber-600 dark:text-amber-400">{ar ? 'صورة / فارغة' : 'Image / Blank'}</span>
                          ) : p.usedOcr ? (
                            <span className="text-sky-600 dark:text-sky-400">{ar ? 'OCR مصلَّح' : 'OCR Fixed'}</span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">{ar ? 'نصية' : 'Text'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* WORDS & ENTITIES TAB */}
          {activeTab === 'words' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#0f1f24] dark:text-white">
                    {ar ? 'الكلمات الأكثر تكراراً' : 'Most Frequent Keywords'}
                  </h3>
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-2.5" />
                      <input
                        type="text"
                        value={keywordQuery}
                        onChange={(e) => setKeywordQuery(e.target.value)}
                        placeholder={ar ? 'تصفية...' : 'Filter...'}
                        className="nova-input py-1 ps-8 pe-2 text-xs w-32"
                      />
                    </div>
                    <select
                      value={keywordLimit}
                      onChange={(e) => setKeywordLimit(Number(e.target.value) as 10 | 20 | 40)}
                      className="nova-input py-1 text-xs font-bold w-auto"
                    >
                      <option value={10}>Top 10</option>
                      <option value={20}>Top 20</option>
                      <option value={40}>Top 40</option>
                    </select>
                  </div>
                </div>
                {filteredKeywords.length > 0 ? (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pe-1">
                    {filteredKeywords.map((k) => {
                      const maxC = filteredKeywords[0]?.count || 1;
                      return (
                        <div key={k.word} className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                            <span dir="auto" className="text-[#0f1f24] dark:text-slate-100">{k.word}</span>
                            <span className="text-[#0f766e] dark:text-[#2dd4bf]">
                              {k.count.toLocaleString()} (<span dir="ltr">{k.pct}%</span>)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              style={{ width: `${Math.max(4, Math.round((k.count / maxC) * 100))}%` }}
                              className="h-full bg-[#0f766e] rounded-full"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    {ar ? 'لا توجد كلمات مطابقة للعرض.' : 'No matching keywords found.'}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { id: 'emails', label: ar ? 'البريد الإلكتروني' : 'Emails', items: stats.emails },
                  { id: 'urls', label: ar ? 'الروابط' : 'URLs', items: stats.urls },
                  { id: 'phones', label: ar ? 'أرقام الهواتف' : 'Phone numbers', items: stats.phones },
                  { id: 'dates', label: ar ? 'التواريخ' : 'Dates', items: stats.dates },
                ].map((group) => (
                  <div
                    key={group.id}
                    className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-extrabold text-[#0f1f24] dark:text-white tabular-nums">
                        {group.label} ({group.items.length})
                      </h4>
                      {group.items.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void copyText(group.items.join('\n'), group.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer"
                        >
                          {copiedId === group.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === group.id ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ' : 'Copy')}</span>
                        </button>
                      )}
                    </div>
                    {group.items.length > 0 ? (
                      <ul dir="ltr" className="text-xs font-mono text-slate-600 dark:text-slate-300 space-y-1 max-h-32 overflow-y-auto break-all">
                        {group.items.map((v) => (
                          <li key={v}>{v}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400">{ar ? 'لم يُعثر على بيانات.' : 'None detected.'}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SMART SEARCH TAB */}
          {activeTab === 'search' && (
            <PdfSmartSearchSection
              pdfFileName={stats.fileName}
              pages={searchablePages}
              ocrLang={ocrLang}
              ar={ar}
              onPreview={onPreview}
            />
          )}

          {/* METADATA TAB */}
          {activeTab === 'meta' && (
            <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] p-4 space-y-4">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                {[
                  [ar ? 'اسم الملف' : 'File name', stats.fileName],
                  [ar ? 'إصدار PDF' : 'PDF version', stats.pdfVersion],
                  [ar ? 'العنوان' : 'Title', stats.metaTitle],
                  [ar ? 'المؤلف' : 'Author', stats.metaAuthor],
                  [ar ? 'الموضوع' : 'Subject', stats.metaSubject],
                  [ar ? 'الكلمات المفتاحية' : 'Keywords', stats.metaKeywords],
                  [ar ? 'البرنامج المنشئ' : 'Creator', stats.metaCreator],
                  [ar ? 'المنتج' : 'Producer', stats.metaProducer],
                  [ar ? 'تاريخ الإنشاء' : 'Created', stats.metaCreated],
                  [ar ? 'آخر تعديل' : 'Modified', stats.metaModified],
                ].map(([label, val]) => (
                  <div key={label} className="p-2.5 rounded-lg bg-[#f8fbfa] dark:bg-[#0e1619] border border-[#e0e9e7] dark:border-[#213136]">
                    <dt className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd dir="auto" className="font-bold text-[#0f1f24] dark:text-slate-100 mt-0.5 break-words">
                      {val || (ar ? 'غير محدد' : '—')}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <button
                  type="button"
                  disabled={hashing}
                  onClick={() => void handleComputeSha256()}
                  className="nova-btn-secondary text-xs min-h-[38px]"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    {hashing
                      ? '...'
                      : sha256
                      ? copiedId === 'sha'
                        ? (ar ? 'تم نسخ SHA-256' : 'SHA-256 copied')
                        : (ar ? 'نسخ بصمة SHA-256' : 'Copy SHA-256')
                      : (ar ? 'حساب بصمة التحقق SHA-256' : 'Compute SHA-256 checksum')}
                  </span>
                </button>
                {sha256 && (
                  <p dir="ltr" className="text-[11px] font-mono break-all p-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {sha256}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Export Actions */}
          <div className="flex flex-wrap gap-2 pt-2 border-t border-[#e0e9e7] dark:border-[#213136]">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportPdfReport()}
              className="nova-btn-primary text-xs min-h-[40px]"
            >
              {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FilePlus2 className="w-4 h-4" />}
              <span>{ar ? 'تصدير تقرير PDF ومعاينة' : 'Export PDF Report'}</span>
            </button>
            <button
              type="button"
              onClick={() => void copyText(buildTextReport(stats), 'summary')}
              className="nova-btn-secondary text-xs min-h-[40px]"
            >
              {copiedId === 'summary' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copiedId === 'summary' ? (ar ? 'تم النسخ' : 'Copied') : (ar ? 'نسخ الملخص' : 'Copy summary')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportTxt}
              className="nova-btn-secondary text-xs min-h-[40px]"
            >
              <FileText className="w-4 h-4" />
              <span>{ar ? 'تصدير TXT' : 'Export TXT'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="nova-btn-secondary text-xs min-h-[40px]"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{ar ? 'تصدير CSV' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="nova-btn-secondary text-xs min-h-[40px]"
            >
              <FileJson className="w-4 h-4" />
              <span>{ar ? 'تصدير JSON' : 'Export JSON'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import { localGenerateQuestions, type ReviewQuestion } from '@/src/lib/pdf';

export interface SummarySourcePage {
  pageNumber: number;
  text: string;
}

export interface ScoredPoint {
  text: string;
  pageNumber: number;
  score: number;
}

export interface SummaryTheme {
  title: string;
  summary: string;
  bullets: string[];
  exampleOrEvidence?: string;
}

export interface ComparisonTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface KeywordStat {
  term: string;
  count: number;
  weight: number; // 0..1
}

export interface PageDigest {
  label: string; // e.g. "صفحة 1" or "صفحات 1–3"
  startPage: number;
  endPage: number;
  summary: string;
  topKeywords: string[];
}

export interface SmartSummaryResult {
  aiPowered?: boolean;
  documentType?: string;
  suggestedTitle?: string;
  oneLineHook?: string;
  mainThemes?: SummaryTheme[];
  comparisons?: ComparisonTable[];
  smartInsights?: string[];
  isRtl: boolean;
  sourcePages: number;
  targetSummaryPages: number;
  originalWords: number;
  summaryWords: number;
  reductionPct: number;
  readMinutesSaved: number;
  executiveParagraphs: string[];
  keyPoints: ScoredPoint[];
  figuresAndDates: ScoredPoint[];
  definitions: ScoredPoint[];
  actionItems: ScoredPoint[];
  pageDigests: PageDigest[];
  keywords: KeywordStat[];
  questions: ReviewQuestion[];
}

export type SummaryDepth = 'concise' | 'balanced' | 'detailed';
export type SummaryTone = 'general' | 'academic' | 'executive';
export type SummaryFocus = 'comprehensive' | 'exam' | 'keypoints' | 'concepts';
export type TargetPagesMode = 'auto' | '1' | '2' | '3' | '5' | 'custom';

const STOP_WORDS = new Set([
  // Arabic stop words
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'هؤلاء',
  'التي', 'الذي', 'الذين', 'اللتان', 'اللذان', 'ما', 'لا', 'لم', 'لن', 'إن', 'ان',
  'أن', 'كان', 'كانت', 'يكون', 'تكون', 'قد', 'لقد', 'بين', 'حتى', 'أو', 'او', 'أم',
  'ثم', 'لكن', 'بل', 'كما', 'عند', 'عندما', 'حيث', 'منذ', 'قبل', 'بعد', 'خلال', 'حول',
  'ضد', 'نحو', 'فوق', 'تحت', 'أمام', 'وراء', 'كل', 'بعض', 'جميع', 'غير', 'سوى', 'أي',
  'اي', 'هل', 'كيف', 'لماذا', 'أين', 'متى', 'هو', 'هي', 'هم', 'هن', 'نحن', 'أنت',
  'انتم', 'أنا', 'انا', 'له', 'لها', 'لهم', 'بها', 'به', 'بهم', 'فيها', 'فيه', 'منه',
  'منها', 'منهم', 'عليها', 'عليه', 'عليهم', 'إليه', 'إليها', 'معه', 'معها', 'وال',
  'لل', 'بال', 'كال', 'فال', 'ولم', 'ولا', 'وما', 'ومع', 'وفي', 'ومن', 'وعلى', 'وهو',
  'وهي', 'وأن', 'وإن', 'بأن', 'لأن', 'إذ', 'إذا', 'اذا', 'لو', 'لولا', 'إلا', 'الا',
  'فقط', 'أيضا', 'أيضاً', 'ايضا', 'كذلك', 'جدا', 'جداً', 'أكثر', 'اكثر', 'أقل', 'اقل',
  'يكونوا', 'هنا', 'هناك', 'صفحة', 'الصفحة', 'بشكل', 'خلالها', 'تم', 'يتم',
  'تتم', 'يمكن', 'يمكنك', 'يجب', 'نستطيع', 'التى', 'فى', 'علي', 'عبر',
  // English stop words
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'have',
  'has', 'had', 'not', 'but', 'you', 'your', 'our', 'their', 'they', 'them', 'can',
  'will', 'would', 'could', 'should', 'into', 'about', 'over', 'after', 'before',
  'under', 'between', 'more', 'most', 'some', 'such', 'only', 'also', 'than', 'then',
  'when', 'where', 'which', 'while', 'who', 'whom', 'whose', 'what', 'there', 'here',
  'very', 'just', 'like', 'been', 'being', 'does', 'did', 'each', 'other', 'both',
  'its', 'it', 'is', 'in', 'on', 'at', 'to', 'of', 'by', 'as', 'an', 'be', 'or', 'we',
  'he', 'she', 'his', 'her', 'one', 'two', 'page', 'pages', 'pdf', 'document', 'file',
]);

const DEFINITION_CUE_RE =
  /(?:يُقصد بـ|يقصد بـ|يعرف|يُعرَّف|تعريف|هو عبارة عن|هي عبارة عن|يشير إلى|يعني|المقصود بـ|مصطلح|مفهوم|\bdefined as\b|\brefers to\b|\bis a\b|\bmeans\b|\bdefinition\b)/i;

const ACTION_CUE_RE =
  /(?:يجب|ينبغي|يُنصح|ينصح|توصية|توصيات|التوصيات|الخطوات|الخطوة|احرص|ضرورة|لا بد|يلزم|مطلوب|اقترح|نوصي|يُوصى|خطة العمل|العمل على|\bshould\b|\bmust\b|\brecommend\b|\baction item\b|\bnext step\b|\bensure\b|\bneed to\b)/i;

const IMPORTANCE_CUE_RE =
  /(?:الأهم|أهم|الخلاصة|خلاصة|نستنتج|النتيجة|النتائج|الهدف|الأهداف|الرئيسي|الرئيسية|الأساسي|الأساسية|بالتالي|لذلك|وبناءً|السبب|ميزة|مميزات|فائدة|فوائد|مهم|مهمة|ضروري|أبرز|ملخص|ختاماً|\bimportant\b|\bconclusion\b|\bkey\b|\bmain\b|\btherefore\b|\bsummary\b|\bresult\b|\bgoal\b|\bobjective\b|\bhighlight\b)/i;

const NUMBER_DATE_RE =
  /(?:\d+\s*%|[٪%]\s*\d+|\b(?:19|20)\d{2}\b|\b1[34]\d{2}\b|\d+[.,]\d+|\b\d+\s*(?:مليون|ألف|مليار|ريال|دولار|يورو|سنة|سنوات|عام|أعوام|شهر|أشهر|يوم|أيام|ساعة|دقيقة|صفحة|نسبة|million|billion|thousand|usd|eur|years?|months?|days?|hours?|percent)\b)/i;

const HAS_ARABIC_RE = /[\u0600-\u06FF]/;

/** Suggest a smart summary PDF page count proportional to the uploaded document length */
export function recommendSummaryPages(sourcePageCount: number): number {
  const n = Math.max(1, sourcePageCount);
  if (n <= 3) return 1;
  if (n <= 8) return 2;
  if (n <= 18) return 3;
  if (n <= 35) return 4;
  if (n <= 60) return 5;
  if (n <= 100) return 6;
  return 8;
}

export function resolveTargetSummaryPages(
  sourcePageCount: number,
  targetPagesMode: TargetPagesMode,
  customTargetPages?: number
): number {
  const safeCount = Math.max(1, sourcePageCount);
  if (targetPagesMode === 'auto') return recommendSummaryPages(safeCount);
  if (targetPagesMode === 'custom') return Math.max(1, Math.min(12, customTargetPages || 2));
  return Number(targetPagesMode);
}

/** Call server-side Gemini Interactions API to produce high-quality editorial summarization */
export async function requestAiSmartSummary(
  pages: SummarySourcePage[],
  opts: {
    title?: string;
    targetPagesMode: TargetPagesMode;
    customTargetPages?: number;
    depth: SummaryDepth;
    tone: SummaryTone;
    focus?: SummaryFocus;
    customInstructions?: string;
    includeQuestions: boolean;
    includePageDigest: boolean;
    language?: 'auto' | 'ar' | 'en';
  }
): Promise<SmartSummaryResult> {
  const validPages = pages.filter((p) => p.text.trim().length > 0);
  const fullText = validPages.map((p) => p.text).join('\n\n');
  const sourcePageCount = Math.max(1, validPages.length);
  const targetSummaryPages = resolveTargetSummaryPages(
    sourcePageCount,
    opts.targetPagesMode,
    opts.customTargetPages
  );

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 75000);
  let response: Response;
  try {
    response = await fetch('/api/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        title: opts.title,
        pages: validPages,
        targetSummaryPages,
        depth: opts.depth,
        tone: opts.tone,
        focus: opts.focus || 'comprehensive',
        customInstructions: opts.customInstructions?.trim().slice(0, 350) || undefined,
        language: opts.language || 'auto',
        includeQuestions: opts.includeQuestions,
        includePageDigest: opts.includePageDigest,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(
        'انتهت مهلة انتظار خدمة الذكاء الاصطناعي. يمكنك إعادة المحاولة أو استخدام التلخيص المحلي السريع.'
      );
    }
    throw new Error('تعذر الاتصال بخدمة التلخيص بالذكاء الاصطناعي. تحقق من اتصالك أو جرّب الوضع المحلي.');
  } finally {
    clearTimeout(timeoutId);
  }

  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    summary?: {
      documentType?: string;
      suggestedTitle?: string;
      oneLineHook?: string;
      executiveParagraphs?: string[];
      mainThemes?: SummaryTheme[];
      comparisons?: ComparisonTable[];
      smartInsights?: string[];
      keyPoints?: { text: string; pageNumber?: number }[];
      figuresAndDates?: { text: string; pageNumber?: number }[];
      definitions?: { text: string; pageNumber?: number }[];
      actionItems?: { text: string; pageNumber?: number }[];
      pageDigests?: PageDigest[];
      keywords?: { term: string; count?: number }[];
      questions?: { type?: string; question: string; options?: string[]; answer: string }[];
    };
  };

  if (!response.ok || !payload.summary) {
    throw new Error(
      payload.error || `تعذر إتمام التلخيص بالذكاء الاصطناعي (رمز الحالة ${response.status}).`
    );
  }

  const s = payload.summary;
  const clampPage = (n?: number) =>
    Math.max(1, Math.min(sourcePageCount, Math.round(Number(n) || 1)));

  const executiveParagraphs = (s.executiveParagraphs || [])
    .map((p) => String(p || '').trim())
    .filter(Boolean);

  const mainThemes: SummaryTheme[] = (s.mainThemes || [])
    .map((th) => ({
      title: String(th?.title || '').trim(),
      summary: String(th?.summary || '').trim(),
      bullets: Array.isArray(th?.bullets)
        ? th.bullets.map((b) => String(b || '').trim()).filter(Boolean)
        : [],
      exampleOrEvidence: String(th?.exampleOrEvidence || '').trim() || undefined,
    }))
    .filter((th) => th.title && (th.summary || th.bullets.length > 0));

  const comparisons: ComparisonTable[] = (s.comparisons || [])
    .map((tbl) => {
      const columns = Array.isArray(tbl?.columns)
        ? tbl.columns.map((c) => String(c || '').trim()).filter(Boolean)
        : [];
      const rows = Array.isArray(tbl?.rows)
        ? tbl.rows
            .map((r) =>
              Array.isArray(r) ? r.map((cell) => String(cell ?? '').trim()) : []
            )
            .filter((r) => r.some((cell) => cell.length > 0))
        : [];
      return {
        title: String(tbl?.title || '').trim(),
        columns,
        rows,
      };
    })
    .filter((t) => t.title && t.columns.length >= 2 && t.rows.length >= 1);

  const smartInsights = (s.smartInsights || [])
    .map((tip) => String(tip || '').trim())
    .filter(Boolean);

  const mapPoints = (arr?: { text: string; pageNumber?: number }[]): ScoredPoint[] =>
    (arr || [])
      .map((item, idx) => ({
        text: String(item?.text || '').trim(),
        pageNumber: clampPage(item?.pageNumber),
        score: Math.max(0.1, 1 - idx * 0.03),
      }))
      .filter((item) => item.text.length > 0);

  const keyPoints = mapPoints(s.keyPoints);
  const figuresAndDates = mapPoints(s.figuresAndDates);
  const definitions = mapPoints(s.definitions);
  const actionItems = mapPoints(s.actionItems);

  const pageDigests: PageDigest[] = (s.pageDigests || [])
    .map((d) => ({
      label: String(d?.label || '').trim() || `صفحة ${clampPage(d?.startPage)}`,
      startPage: clampPage(d?.startPage),
      endPage: clampPage(d?.endPage ?? d?.startPage),
      summary: String(d?.summary || '').trim(),
      topKeywords: Array.isArray(d?.topKeywords)
        ? d.topKeywords.map((k) => String(k || '').trim()).filter(Boolean)
        : [],
    }))
    .filter((d) => d.summary.length > 0);

  const rawKeywords = (s.keywords || [])
    .map((k) => ({
      term: String(k?.term || '').trim(),
      count: Math.max(1, Math.round(Number(k?.count) || 1)),
    }))
    .filter((k) => k.term.length > 0);
  const maxKw = Math.max(1, ...rawKeywords.map((k) => k.count));
  const keywords: KeywordStat[] = rawKeywords.map((k) => ({
    term: k.term,
    count: k.count,
    weight: Number((k.count / maxKw).toFixed(2)),
  }));

  const questions: ReviewQuestion[] = (s.questions || [])
    .map((q) => {
      const qType: ReviewQuestion['type'] =
        q?.type === 'mcq' && Array.isArray(q.options) && q.options.length >= 2 ? 'mcq' : 'essay';
      return {
        type: qType,
        question: String(q?.question || '').trim(),
        options:
          qType === 'mcq' && Array.isArray(q.options)
            ? q.options.map((o) => String(o || '').trim()).filter(Boolean)
            : undefined,
        answer: String(q?.answer || '').trim(),
        source: String(q?.answer || q?.question || '').trim(),
      };
    })
    .filter((q) => q.question && q.answer);

  const combinedOut = [
    s.oneLineHook || '',
    ...executiveParagraphs,
    ...mainThemes.flatMap((t) => [t.title, t.summary, t.exampleOrEvidence || '', ...t.bullets]),
    ...comparisons.flatMap((c) => [c.title, ...c.columns, ...c.rows.flat()]),
    ...smartInsights,
    ...keyPoints.map((k) => k.text),
    ...figuresAndDates.map((k) => k.text),
    ...definitions.map((k) => k.text),
    ...actionItems.map((k) => k.text),
  ].join(' ');

  const isRtl =
    opts.language === 'ar'
      ? true
      : opts.language === 'en'
      ? false
      : HAS_ARABIC_RE.test(combinedOut || fullText);

  const originalWords = (fullText.match(/[\p{L}\p{N}]+/gu) || []).length;
  const summaryWords = (combinedOut.match(/[\p{L}\p{N}]+/gu) || []).length;
  const reductionPct =
    originalWords > 0
      ? Math.max(5, Math.min(96, Math.round((1 - summaryWords / Math.max(1, originalWords)) * 100)))
      : 0;
  const readMinutesSaved = Math.max(
    1,
    Math.round(Math.max(0, originalWords - summaryWords) / 190)
  );

  return {
    aiPowered: true,
    documentType: s.documentType?.trim() || undefined,
    suggestedTitle: s.suggestedTitle?.trim() || undefined,
    oneLineHook: s.oneLineHook?.trim() || undefined,
    mainThemes,
    comparisons,
    smartInsights,
    isRtl,
    sourcePages: sourcePageCount,
    targetSummaryPages,
    originalWords,
    summaryWords,
    reductionPct,
    readMinutesSaved,
    executiveParagraphs,
    keyPoints,
    figuresAndDates,
    definitions,
    actionItems,
    pageDigests,
    keywords,
    questions,
  };
}

/** Normalize Arabic letters lightly for matching & TF-IDF grouping */
function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

function tokenizeWords(text: string): string[] {
  const matches = text.match(/[\p{L}\p{N}]{2,}/gu) || [];
  const out: string[] = [];
  for (const m of matches) {
    const norm = normalizeToken(m);
    if (norm.length < 3) continue;
    if (/^\d+$/.test(norm)) continue;
    if (STOP_WORDS.has(norm) || STOP_WORDS.has(m.toLowerCase())) continue;
    out.push(norm);
  }
  return out;
}

function splitCleanSentences(text: string): string[] {
  const normalized = text
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n');

  const rawChunks = normalized.split(/(?<=[.!?؟!؛])\s+|\n+/);
  const cleaned: string[] = [];
  for (const raw of rawChunks) {
    const s = raw
      .replace(/^[\s•*\-–—\d.)]+(?=\s*[\p{L}])/u, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (s.length < 22 || s.length > 360) continue;
    if (/^---\s*صفحة\s*\d+\s*---$/.test(s)) continue;
    const alphaCount = (s.match(/\p{L}/gu) || []).length;
    if (alphaCount < 12) continue;
    cleaned.push(s);
  }
  return cleaned;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const item of a) {
    if (b.has(item)) inter++;
  }
  return inter / (a.size + b.size - inter);
}

function pickDiverse<T extends { text: string; score: number }>(
  candidates: T[],
  limit: number,
  maxOverlap = 0.56
): T[] {
  const chosen: T[] = [];
  const chosenSets: Set<string>[] = [];

  for (const item of candidates) {
    if (chosen.length >= limit) break;
    const tokens = new Set(tokenizeWords(item.text));
    if (tokens.size < 2) continue;
    const isDuplicate = chosenSets.some((prev) => jaccardSimilarity(prev, tokens) >= maxOverlap);
    if (isDuplicate) continue;
    chosen.push(item);
    chosenSets.push(tokens);
  }
  return chosen;
}

/**
 * Local offline fallback summary engine (used only when user selects Offline mode).
 */
export function buildSmartSummary(
  pages: SummarySourcePage[],
  opts: {
    targetPagesMode: TargetPagesMode;
    customTargetPages?: number;
    depth: SummaryDepth;
    includeQuestions?: boolean;
    lang?: string;
  }
): SmartSummaryResult {
  const validPages = pages.filter((p) => p.text.trim().length > 0);
  const fullText = validPages.map((p) => p.text).join('\n\n');
  const isRtl = HAS_ARABIC_RE.test(fullText);

  const sourcePageCount = Math.max(1, validPages.length);
  const targetSummaryPages = resolveTargetSummaryPages(
    sourcePageCount,
    opts.targetPagesMode,
    opts.customTargetPages
  );

  const depthFactor =
    opts.depth === 'concise' ? 0.72 : opts.depth === 'detailed' ? 1.32 : 1.0;

  const execSentenceBudget = Math.max(
    3,
    Math.min(14, Math.round((2 + targetSummaryPages * 1.6) * depthFactor))
  );
  const keyPointBudget = Math.max(
    5,
    Math.min(34, Math.round((4 + targetSummaryPages * 3.8) * depthFactor))
  );
  const figuresBudget = Math.max(3, Math.min(14, Math.round((2 + targetSummaryPages * 1.6) * depthFactor)));
  const defsBudget = Math.max(3, Math.min(12, Math.round((2 + targetSummaryPages * 1.2) * depthFactor)));
  const actionBudget = Math.max(3, Math.min(12, Math.round((2 + targetSummaryPages * 1.2) * depthFactor)));
  const keywordBudget = Math.max(8, Math.min(20, Math.round(7 + targetSummaryPages * 1.8)));

  const termCounts = new Map<string, number>();
  const displayForms = new Map<string, string>();
  const rawWords = fullText.match(/[\p{L}\p{N}]{2,}/gu) || [];
  const originalWords = rawWords.length;

  for (const w of rawWords) {
    const norm = normalizeToken(w);
    if (norm.length < 3 || /^\d+$/.test(norm)) continue;
    if (STOP_WORDS.has(norm) || STOP_WORDS.has(w.toLowerCase())) continue;
    termCounts.set(norm, (termCounts.get(norm) || 0) + 1);
    if (!displayForms.has(norm)) {
      displayForms.set(norm, w.replace(/[\u0640]/g, ''));
    }
  }

  const maxFreq = Math.max(1, ...Array.from(termCounts.values()));
  const sortedTerms = Array.from(termCounts.entries()).sort((a, b) => b[1] - a[1]);
  const keywords: KeywordStat[] = sortedTerms.slice(0, keywordBudget).map(([norm, count]) => ({
    term: displayForms.get(norm) || norm,
    count,
    weight: Number((count / maxFreq).toFixed(2)),
  }));

  const allCandidates: {
    text: string;
    pageNumber: number;
    globalIdx: number;
    score: number;
    hasDef: boolean;
    hasAction: boolean;
    hasNumber: boolean;
  }[] = [];

  let globalIdx = 0;
  for (const p of validPages) {
    const sents = splitCleanSentences(p.text);
    const totalInPage = Math.max(1, sents.length);
    for (let i = 0; i < sents.length; i++) {
      const s = sents[i];
      const tokens = tokenizeWords(s);
      if (tokens.length < 4) continue;

      let tfScore = 0;
      const seen = new Set<string>();
      for (const tok of tokens) {
        if (seen.has(tok)) continue;
        seen.add(tok);
        tfScore += (termCounts.get(tok) || 0) / maxFreq;
      }
      tfScore = tfScore / Math.sqrt(tokens.length);

      const relPos = i / totalInPage;
      const posBoost = relPos < 0.16 ? 0.45 : relPos > 0.85 ? 0.2 : 0;

      const hasDef = DEFINITION_CUE_RE.test(s);
      const hasAction = ACTION_CUE_RE.test(s);
      const hasNumber = NUMBER_DATE_RE.test(s);
      const hasImp = IMPORTANCE_CUE_RE.test(s);
      const lenBoost = s.length >= 48 && s.length <= 185 ? 0.28 : 0;

      const score =
        tfScore * 1.45 +
        posBoost +
        lenBoost +
        (hasImp ? 0.55 : 0) +
        (hasDef ? 0.45 : 0) +
        (hasAction ? 0.4 : 0) +
        (hasNumber ? 0.35 : 0);

      allCandidates.push({
        text: s,
        pageNumber: p.pageNumber,
        globalIdx: globalIdx++,
        score,
        hasDef,
        hasAction,
        hasNumber,
      });
    }
  }

  const ranked = [...allCandidates].sort((a, b) => b.score - a.score);

  const execChosen = pickDiverse(ranked, execSentenceBudget, 0.45).sort(
    (a, b) => a.globalIdx - b.globalIdx
  );
  const execTextSet = new Set(execChosen.map((c) => c.text));
  const execParagraphs: string[] = [];
  const perPara = execChosen.length <= 4 ? execChosen.length : 3;
  for (let i = 0; i < execChosen.length; i += Math.max(1, perPara)) {
    const chunk = execChosen
      .slice(i, i + Math.max(1, perPara))
      .map((s) => s.text.replace(/[.。]+$/, ''));
    if (chunk.length > 0) {
      execParagraphs.push(`${chunk.join('. ')}.`);
    }
  }

  // Prefer key points that don't verbatim duplicate executive summary lines
  const nonDupRanked = ranked.filter((c) => !execTextSet.has(c.text));
  const keyPoints = pickDiverse(
    nonDupRanked.length >= keyPointBudget ? nonDupRanked : ranked,
    keyPointBudget,
    0.48
  )
    .sort((a, b) => a.globalIdx - b.globalIdx)
    .map((c) => ({ text: c.text, pageNumber: c.pageNumber, score: c.score }));

  // Build topical mainThemes automatically around the strongest keywords
  const mainThemes: SummaryTheme[] = [];
  const usedThemeSentences = new Set<string>();
  const themeSeeds = keywords.slice(0, 4);
  for (const seed of themeSeeds) {
    const normSeed = normalizeToken(seed.term);
    if (!normSeed) continue;
    const matching = ranked
      .filter(
        (c) =>
          !usedThemeSentences.has(c.text) &&
          tokenizeWords(c.text).includes(normSeed)
      )
      .slice(0, 3);
    if (matching.length === 0) continue;
    matching.forEach((m) => usedThemeSentences.add(m.text));
    mainThemes.push({
      title: isRtl ? `محور: ${seed.term}` : `Theme: ${seed.term}`,
      summary: matching[0].text,
      bullets: matching.slice(1).map((m) => m.text),
    });
  }

  const figuresAndDates = pickDiverse(
    ranked.filter((c) => c.hasNumber),
    figuresBudget,
    0.55
  ).map((c) => ({ text: c.text, pageNumber: c.pageNumber, score: c.score }));

  const definitions = pickDiverse(
    ranked.filter((c) => c.hasDef),
    defsBudget,
    0.55
  ).map((c) => ({ text: c.text, pageNumber: c.pageNumber, score: c.score }));

  const actionItems = pickDiverse(
    ranked.filter((c) => c.hasAction),
    actionBudget,
    0.55
  ).map((c) => ({ text: c.text, pageNumber: c.pageNumber, score: c.score }));

  const maxDigestGroups = Math.max(
    1,
    Math.min(sourcePageCount, targetSummaryPages <= 1 ? 3 : targetSummaryPages * 3)
  );
  const groupSize = Math.max(1, Math.ceil(sourcePageCount / maxDigestGroups));
  const pageDigests: PageDigest[] = [];

  for (let i = 0; i < validPages.length; i += groupSize) {
    const slice = validPages.slice(i, i + groupSize);
    const startPage = slice[0].pageNumber;
    const endPage = slice[slice.length - 1].pageNumber;
    const groupSet = new Set(slice.map((p) => p.pageNumber));
    const groupCands = ranked.filter((c) => groupSet.has(c.pageNumber));
    const picked = pickDiverse(groupCands, groupSize > 1 ? 2 : 1, 0.55)
      .sort((a, b) => a.globalIdx - b.globalIdx)
      .map((c) => c.text);

    const gText = slice.map((p) => p.text).join(' ');
    const gFreq = new Map<string, number>();
    const gDisp = new Map<string, string>();
    for (const w of gText.match(/[\p{L}\p{N}]{2,}/gu) || []) {
      const norm = normalizeToken(w);
      if (norm.length < 3 || /^\d+$/.test(norm) || STOP_WORDS.has(norm)) continue;
      gFreq.set(norm, (gFreq.get(norm) || 0) + 1);
      if (!gDisp.has(norm)) gDisp.set(norm, w.replace(/[\u0640]/g, ''));
    }
    const topKeywords = Array.from(gFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k]) => gDisp.get(k) || k);

    if (picked.length > 0) {
      pageDigests.push({
        label:
          startPage === endPage
            ? isRtl
              ? `صفحة ${startPage}`
              : `Page ${startPage}`
            : isRtl
            ? `صفحات ${startPage}–${endPage}`
            : `Pages ${startPage}–${endPage}`,
        startPage,
        endPage,
        summary: picked.join(' '),
        topKeywords,
      });
    }
  }

  const qCount = Math.max(3, Math.min(8, targetSummaryPages + 2));
  const questions = opts.includeQuestions
    ? localGenerateQuestions(fullText, qCount, opts.lang || (isRtl ? 'ar' : 'en'))
    : [];

  const summaryText = [
    ...execParagraphs,
    ...mainThemes.flatMap((t) => [t.title, t.summary, ...t.bullets]),
    ...keyPoints.map((k) => k.text),
    ...figuresAndDates.map((k) => k.text),
    ...definitions.map((k) => k.text),
    ...actionItems.map((k) => k.text),
  ].join(' ');
  const summaryWords = (summaryText.match(/[\p{L}\p{N}]+/gu) || []).length;
  const reductionPct =
    originalWords > 0
      ? Math.max(0, Math.min(96, Math.round((1 - summaryWords / Math.max(1, originalWords)) * 100)))
      : 0;
  const readMinutesSaved = Math.max(
    1,
    Math.round(Math.max(0, originalWords - summaryWords) / 190)
  );

  return {
    aiPowered: false,
    documentType: isRtl ? 'ملخص ذكي محلي' : 'Local Structured Summary',
    oneLineHook: ranked[0]?.text,
    mainThemes,
    comparisons: [],
    smartInsights: [],
    isRtl,
    sourcePages: sourcePageCount,
    targetSummaryPages,
    originalWords,
    summaryWords,
    reductionPct,
    readMinutesSaved,
    executiveParagraphs:
      execParagraphs.length > 0 ? execParagraphs : [fullText.slice(0, 380).trim()],
    keyPoints,
    figuresAndDates,
    definitions,
    actionItems,
    pageDigests,
    keywords,
    questions,
  };
}

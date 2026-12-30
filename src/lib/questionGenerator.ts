import { fixArabicText } from '@/src/lib/pdf';

export type QuestionType = 'mcq' | 'tf' | 'fill' | 'essay';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard';
export type DifficultyPreference = 'mixed' | 'easy' | 'medium' | 'hard';

export interface QuestionSourcePage {
  pageNumber: number;
  text: string;
}

export interface StudyQuestion {
  id: string;
  type: QuestionType;
  difficulty: QuestionDifficulty;
  topic: string;
  question: string;
  options?: string[];
  answer: string;
  explanation: string;
  pageNumber: number;
}

export interface StudyQuizBundle {
  topicTitle: string;
  aiPowered: boolean;
  isRtl: boolean;
  sourcePages: number;
  questions: StudyQuestion[];
}

const STOP_WORDS = new Set([
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'هؤلاء',
  'التي', 'الذي', 'الذين', 'اللتان', 'اللذان', 'ما', 'لا', 'لم', 'لن', 'إن', 'ان',
  'أن', 'كان', 'كانت', 'يكون', 'تكون', 'قد', 'لقد', 'بين', 'حتى', 'أو', 'او', 'أم',
  'ثم', 'لكن', 'بل', 'كما', 'عند', 'عندما', 'حيث', 'منذ', 'قبل', 'بعد', 'خلال', 'حول',
  'ضد', 'نحو', 'فوق', 'تحت', 'أمام', 'وراء', 'كل', 'بعض', 'جميع', 'غير', 'سوى', 'أي',
  'هل', 'كيف', 'لماذا', 'أين', 'متى', 'هو', 'هي', 'هم', 'هن', 'نحن', 'أنت', 'أنا',
  'له', 'لها', 'لهم', 'بها', 'به', 'فيها', 'فيه', 'منه', 'منها', 'عليها', 'عليه',
  'إليه', 'إليها', 'معه', 'معها', 'فقط', 'أيضا', 'أيضاً', 'كذلك', 'جدا', 'جداً',
  'أكثر', 'أقل', 'هنا', 'هناك', 'بشكل', 'خلالها', 'تم', 'يتم', 'تتم', 'يمكن', 'يجب',
  'التى', 'فى', 'علي', 'عبر', 'صفحة', 'الصفحة', 'وذلك', 'حيثما', 'بينما', 'أما',
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'have',
  'has', 'had', 'not', 'but', 'you', 'your', 'our', 'their', 'they', 'them', 'can',
  'will', 'would', 'could', 'should', 'into', 'about', 'over', 'after', 'before',
  'between', 'more', 'most', 'some', 'such', 'only', 'also', 'than', 'then', 'when',
  'where', 'which', 'while', 'who', 'what', 'there', 'here', 'very', 'just', 'like',
  'been', 'being', 'does', 'did', 'each', 'other', 'both', 'its', 'it', 'is', 'in',
  'on', 'at', 'to', 'of', 'by', 'as', 'an', 'be', 'or', 'we', 'he', 'she', 'his', 'her',
]);

const DEFINITION_RE =
  /(?:يُقصد\s+بـ|يقصد\s+بـ|يُعرَّف|يعرف\s+بأن|تعريف|عبارة\s+عن|يشير\s+إلى|تُسمى|يُسمى|المقصود\s+بـ|\bdefined\s+as\b|\brefers\s+to\b|\bis\s+known\s+as\b|\bmeans\b)/i;

const CAUSE_RE =
  /(?:بسبب|نتيجة\s+لـ|يؤدي\s+إلى|تؤدي\s+إلى|لذلك|وبالتالي|مما\s+أدى|بهدف|من\s+أجل|\bbecause\b|\bleads\s+to\b|\bresults\s+in\b|\btherefore\b|\bin\s+order\s+to\b)/i;

const YEAR_OR_NUM_RE = /\b(?:1[3-9]\d{2}|20\d{2})\b|\d+(?:\.\d+)?\s*[%٪]/;

export function normalizeComparisonText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isUserAnswerCorrect(expected: string, chosen: string): boolean {
  const a = normalizeComparisonText(expected);
  const b = normalizeComparisonText(chosen);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 6 && b.length >= 6) {
    return a === b;
  }
  return false;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceWholeTermWithBlank(sentence: string, term: string): string | null {
  const esc = escapeRegExp(term.trim());
  if (!esc) return null;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${esc})(?=$|[^\\p{L}\\p{N}])`, 'u');
  if (!re.test(sentence)) return null;
  return sentence.replace(re, '$1________');
}

function splitCleanSentences(text: string): string[] {
  const cleaned = fixArabicText(text, {
    fixSpaces: true,
    fixPunctuation: true,
    removeTatweel: true,
    mergeLines: true,
  });

  return cleaned
    .split(/(?:(?<=[.!?؟])\s+|\n+)/)
    .map((s) => s.replace(/^[•*\-\d.)]+\s*/, '').trim())
    .filter((s) => {
      if (s.length < 32 || s.length > 340) return false;
      if (/\.{4,}|_{4,}/.test(s)) return false;
      const words = s.split(/\s+/).filter(Boolean);
      return words.length >= 6;
    });
}

function extractDomainTerms(fullText: string, hasArabic: boolean): string[] {
  const cleaned = fixArabicText(fullText, {
    fixSpaces: true,
    removeTatweel: true,
    removeDiacritics: true,
  });
  const tokens = cleaned.match(/[\p{L}\p{N}]{3,}/gu) || [];
  const freq = new Map<string, number>();

  for (const raw of tokens) {
    const clean = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    const lower = clean.toLowerCase();
    if (clean.length < (hasArabic ? 4 : 4)) continue;
    if (/^\d+$/.test(clean)) continue;
    if (STOP_WORDS.has(lower)) continue;
    if (/[ة]\p{L}/u.test(clean)) continue; // skip any residual corrupted glyph
    freq.set(clean, (freq.get(clean) || 0) + 1);
  }

  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 60)
    .map(([w]) => w);
}

function pickBestTargetInSentence(sentence: string, rankedTerms: string[]): string | null {
  const words = (sentence.match(/[\p{L}\p{N}]{3,}/gu) || [])
    .map((w) => w.trim())
    .filter((w) => {
      if (w.length < 4) return false;
      if (/^\d+$/.test(w)) return false;
      if (STOP_WORDS.has(w.toLowerCase())) return false;
      if (/[ة]\p{L}/u.test(w)) return false;
      return true;
    });

  if (words.length === 0) return null;

  // Prefer ranked domain terms appearing near the middle/end of the sentence (better blanks)
  const rankMap = new Map(rankedTerms.map((t, idx) => [t.toLowerCase(), idx]));
  const scored = words.map((w, pos) => {
    const rank = rankMap.get(w.toLowerCase());
    const rankScore = rank !== undefined ? Math.max(1, 50 - rank) : 0;
    const posBonus = pos > 1 ? 8 : 0;
    const lenBonus = Math.min(10, w.length);
    return { w, score: rankScore + posBonus + lenBonus };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.w || null;
}

function buildPlausibleDistractors(
  target: string,
  rankedTerms: string[],
  isRtl: boolean,
  seed: number
): string[] {
  const normTarget = normalizeComparisonText(target);
  const candidates = rankedTerms.filter((t) => {
    const nt = normalizeComparisonText(t);
    if (!nt || nt === normTarget) return false;
    if (nt.includes(normTarget) || normTarget.includes(nt)) return false;
    // Match rough character length so options look uniform
    return Math.abs(t.length - target.length) <= Math.max(6, Math.round(target.length * 0.8));
  });

  const fallbackPool = isRtl
    ? ['المنهج التجريبي', 'التحليل الاستنتاجي', 'السياق التاريخي', 'المفهوم الأساسي', 'البنية التنظيمية', 'الأثر الفعلي']
    : ['Conceptual framework', 'Historical context', 'Primary mechanism', 'Empirical evidence', 'Analytical model'];

  const picked: string[] = [];
  for (let i = 0; i < candidates.length && picked.length < 3; i++) {
    const cand = candidates[(i + seed) % candidates.length];
    if (!picked.some((p) => normalizeComparisonText(p) === normalizeComparisonText(cand))) {
      picked.push(cand);
    }
  }
  for (const fb of fallbackPool) {
    if (picked.length >= 3) break;
    if (
      normalizeComparisonText(fb) !== normTarget &&
      !picked.some((p) => normalizeComparisonText(p) === normalizeComparisonText(fb))
    ) {
      picked.push(fb);
    }
  }
  return picked.slice(0, 3);
}

function createFalseStatement(
  sentence: string,
  rankedTerms: string[],
  isRtl: boolean,
  seed: number
): { statement: string; correction: string } | null {
  // Strategy 1: Shift a 4-digit year by +12 or -15 years
  const yearMatch = sentence.match(/\b(1[4-9]\d{2}|20[0-2]\d)\b/);
  if (yearMatch) {
    const origYear = Number(yearMatch[1]);
    const shifted = origYear > 1950 ? origYear - 14 : origYear + 18;
    return {
      statement: sentence.replace(yearMatch[1], String(shifted)),
      correction: isRtl
        ? `العبارة خاطئة؛ التاريخ الصحيح الوارد في النص هو ${origYear} وليس ${shifted}.`
        : `False — the actual year mentioned in the text is ${origYear}, not ${shifted}.`,
    };
  }

  // Strategy 2: Swap a key noun with a distinct domain term
  const target = pickBestTargetInSentence(sentence, rankedTerms);
  if (target) {
    const distractors = buildPlausibleDistractors(target, rankedTerms, isRtl, seed + 3);
    const swap = distractors[0];
    if (swap) {
      const esc = escapeRegExp(target);
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${esc})(?=$|[^\\p{L}\\p{N}])`, 'u');
      if (re.test(sentence)) {
        return {
          statement: sentence.replace(re, `$1${swap}`),
          correction: isRtl
            ? `العبارة خاطئة؛ الصواب هو "${target}" بدلاً من "${swap}" وفقاً للمصدر.`
            : `False — according to the source, it refers to "${target}" rather than "${swap}".`,
        };
      }
    }
  }

  return null;
}

function buildConceptualQuestionStem(
  item: { text: string; isDef: boolean; isCause: boolean; hasNum: boolean },
  target: string,
  blanked: string,
  isRtl: boolean
): string {
  // Definition sentence: ask "ما المفهوم أو المصطلح الذي تشير إليه العبارة التالية..."
  if (item.isDef) {
    return isRtl
      ? `ما المفهوم أو المصطلح الدقيق الذي يصف العبارة التالية: «${blanked}»؟`
      : `Which concept or term accurately matches the following description: "${blanked}"?`;
  }
  // Cause-effect sentence: ask causal MCQ
  if (item.isCause) {
    return isRtl
      ? `استناداً إلى العلاقة السببية في النص، أيّ الخيارات التالية يُكمل المعنى بدقة: «${blanked}»؟`
      : `Based on the causal relationship in the text, which completes this statement accurately: "${blanked}"?`;
  }
  if (item.hasNum) {
    return isRtl
      ? `حدّد العنصر أو الحقيقة الدقيقة المرتبطة بهذه المعطيات في المستند: «${blanked}»`
      : `Identify the precise fact or concept associated with this detail: "${blanked}"`;
  }
  return isRtl
    ? `أيّ من المفاهيم التالية يمثّل الإجابة الأدق لإتمام الفكرة: «${blanked}»؟`
    : `Which of the following accurately completes the statement: "${blanked}"?`;
}

export function buildLocalSmartQuestions(
  pages: QuestionSourcePage[],
  opts: {
    title?: string;
    count: number;
    types: QuestionType[];
    difficulty: DifficultyPreference;
    language: 'auto' | 'ar' | 'en';
  }
): StudyQuizBundle {
  const combinedRaw = pages.map((p) => p.text).join('\n\n');
  const hasArabic = /[\u0600-\u06FF]/.test(combinedRaw);
  const isRtl = opts.language === 'ar' ? true : opts.language === 'en' ? false : hasArabic;

  interface CandidateSentence {
    text: string;
    pageNumber: number;
    score: number;
    isDef: boolean;
    isCause: boolean;
    hasNum: boolean;
    wordLen: number;
  }

  const allCandidates: CandidateSentence[] = [];
  for (const p of pages) {
    const sentences = splitCleanSentences(p.text);
    for (const s of sentences) {
      const isDef = DEFINITION_RE.test(s);
      const isCause = CAUSE_RE.test(s);
      const hasNum = YEAR_OR_NUM_RE.test(s);
      const wordLen = s.split(/\s+/).length;
      // Strongly prefer dense analytical, causal, and multi-clause sentences
      const score =
        (isDef ? 6 : 0) +
        (isCause ? 7 : 0) +
        (hasNum ? 5 : 0) +
        (wordLen >= 14 ? 4 : 0) +
        Math.min(5, Math.floor(s.length / 40));
      allCandidates.push({
        text: s,
        pageNumber: p.pageNumber,
        score,
        isDef,
        isCause,
        hasNum,
        wordLen,
      });
    }
  }

  // Filter out overly short/shallow sentences when richer ones exist
  const richPool = allCandidates.filter((c) => c.wordLen >= 9);
  const workingCandidates = (richPool.length >= Math.min(4, allCandidates.length) ? richPool : allCandidates).sort(
    (a, b) => b.score - a.score
  );

  const rankedTerms = extractDomainTerms(combinedRaw, isRtl);
  const types = opts.types.length > 0 ? opts.types : (['mcq', 'tf', 'essay'] as QuestionType[]);
  const questions: StudyQuestion[] = [];
  const usedSentences = new Set<string>();
  const trueLabel = isRtl ? 'صحيح' : 'True';
  const falseLabel = isRtl ? 'خطأ' : 'False';

  let candIdx = 0;
  let guard = 0;
  while (questions.length < opts.count && workingCandidates.length > 0 && guard < opts.count * 8) {
    guard++;
    const item = workingCandidates[candIdx % workingCandidates.length];
    candIdx++;
    if (usedSentences.has(item.text) && usedSentences.size < workingCandidates.length) {
      continue;
    }

    const qType = types[questions.length % types.length];
    const diff: QuestionDifficulty =
      opts.difficulty !== 'mixed'
        ? opts.difficulty
        : item.isCause || item.wordLen >= 16
        ? 'hard'
        : item.isDef || item.hasNum
        ? 'medium'
        : 'medium';

    const target = pickBestTargetInSentence(item.text, rankedTerms);
    const topicLabel = target
      ? target
      : isRtl
      ? `محتوى صفحة ${item.pageNumber}`
      : `Page ${item.pageNumber}`;

    if (qType === 'mcq' || qType === 'fill') {
      if (!target) continue;
      const blanked = replaceWholeTermWithBlank(item.text, target);
      if (!blanked) continue;

      usedSentences.add(item.text);
      if (qType === 'fill') {
        questions.push({
          id: `lq-${questions.length + 1}`,
          type: 'fill',
          difficulty: diff,
          topic: topicLabel,
          question: isRtl
            ? `استنتج المصطلح أو العنصر الجوهري المفقود لإتمام العبارة التحليلية: ${blanked}`
            : `Supply the key analytical concept or factor missing from: ${blanked}`,
          answer: target,
          explanation: isRtl
            ? `المرجع في المستند (ص ${item.pageNumber}): ${item.text}`
            : `Source (p. ${item.pageNumber}): ${item.text}`,
          pageNumber: item.pageNumber,
        });
      } else {
        const distractors = buildPlausibleDistractors(target, rankedTerms, isRtl, questions.length);
        const options = [...distractors];
        const insertAt = (questions.length + target.length) % 4;
        options.splice(insertAt, 0, target);
        questions.push({
          id: `lq-${questions.length + 1}`,
          type: 'mcq',
          difficulty: diff,
          topic: topicLabel,
          question: buildConceptualQuestionStem(item, target, blanked, isRtl),
          options,
          answer: target,
          explanation: isRtl
            ? `السياق الكامل في الصفحة ${item.pageNumber}: ${item.text}`
            : `Full context (p. ${item.pageNumber}): ${item.text}`,
          pageNumber: item.pageNumber,
        });
      }
    } else if (qType === 'tf') {
      usedSentences.add(item.text);
      const makeFalse = questions.filter((q) => q.type === 'tf').length % 2 === 1;
      const falseVariant = makeFalse
        ? createFalseStatement(item.text, rankedTerms, isRtl, questions.length)
        : null;

      if (falseVariant) {
        questions.push({
          id: `lq-${questions.length + 1}`,
          type: 'tf',
          difficulty: diff,
          topic: topicLabel,
          question: isRtl
            ? `تحقّق من صحة الادعاء التالي علمياً وفق النص: ${falseVariant.statement}`
            : `Evaluate the accuracy of this statement against the text: ${falseVariant.statement}`,
          options: [trueLabel, falseLabel],
          answer: falseLabel,
          explanation: `${falseVariant.correction} (ص ${item.pageNumber})`,
          pageNumber: item.pageNumber,
        });
      } else {
        questions.push({
          id: `lq-${questions.length + 1}`,
          type: 'tf',
          difficulty: diff,
          topic: topicLabel,
          question: isRtl
            ? `تحقّق من صحة الادعاء التالي وفق ما ورد في المستند: ${item.text}`
            : `Evaluate whether this claim is fully accurate based on the text: ${item.text}`,
          options: [trueLabel, falseLabel],
          answer: trueLabel,
          explanation: isRtl
            ? `العبارة صحيحة وتوافق ما ذُكر نصاً ومعنى في الصفحة ${item.pageNumber}.`
            : `True — verified directly on page ${item.pageNumber}.`,
          pageNumber: item.pageNumber,
        });
      }
    } else {
      if (!target) continue;
      usedSentences.add(item.text);
      // Pick a second contrasting sentence if available for comparative essay questions
      const nextDiffItem = workingCandidates.find(
        (c) => c.text !== item.text && !usedSentences.has(c.text)
      );
      const nextTarget = nextDiffItem
        ? pickBestTargetInSentence(nextDiffItem.text, rankedTerms)
        : null;

      const essayPrompt = item.isCause
        ? isRtl
          ? `فسّر العوامل والأسباب المرتبطة بـ "${target}" وما النتائج المترتبة عليها حسب النص؟`
          : `Analyze the causes and resulting effects related to "${target}" based on the document.`
        : nextTarget && questions.length % 2 === 1 && nextTarget !== target
        ? isRtl
          ? `وضّح دور "${target}" وقارن خصائصه أو ارتباطه بـ "${nextTarget}" كما ورد في المستند؟`
          : `Explain the role of "${target}" and contrast or connect it with "${nextTarget}" based on the text.`
        : isRtl
        ? `حلّل المقصود بـ "${target}" مبيّناً أهميته وسياقه التفصيلي في الدرس؟`
        : `Analyze "${target}" in detail, explaining its core significance and context in the text.`;

      questions.push({
        id: `lq-${questions.length + 1}`,
        type: 'essay',
        difficulty: 'hard',
        topic: topicLabel,
        question: essayPrompt,
        answer: item.text,
        explanation: isRtl
          ? `نقاط الإجابة النموذجية مستندة إلى الصفحة ${item.pageNumber}.`
          : `Model rubric grounded in page ${item.pageNumber}.`,
        pageNumber: item.pageNumber,
      });
    }
  }

  return {
    topicTitle: opts.title?.trim() || (isRtl ? 'بنك أسئلة المراجعة' : 'Study Review Quiz'),
    aiPowered: false,
    isRtl,
    sourcePages: pages.length,
    questions: questions.slice(0, opts.count),
  };
}

export async function requestAiQuestions(payload: {
  title: string;
  pages: QuestionSourcePage[];
  count: number;
  types: QuestionType[];
  difficulty: DifficultyPreference;
  language: 'auto' | 'ar' | 'en';
  customFocus: string;
  signal?: AbortSignal;
}): Promise<StudyQuizBundle> {
  const res = await fetch('/api/generate-questions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: payload.signal,
    body: JSON.stringify({
      title: payload.title,
      pages: payload.pages,
      count: payload.count,
      types: payload.types,
      difficulty: payload.difficulty,
      language: payload.language,
      customFocus: payload.customFocus,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    quiz?: {
      topicTitle?: string;
      questions?: Array<{
        type?: string;
        difficulty?: string;
        topic?: string;
        question?: string;
        options?: string[];
        answer?: string;
        explanation?: string;
        pageNumber?: number;
      }>;
    };
    error?: string;
  };

  if (!res.ok || !data.quiz || !Array.isArray(data.quiz.questions)) {
    throw new Error(data.error || 'تعذر توليد الأسئلة بالذكاء الاصطناعي في الوقت الحالي.');
  }

  const combinedText = payload.pages.map((p) => p.text).join(' ');
  const isRtl =
    payload.language === 'ar'
      ? true
      : payload.language === 'en'
      ? false
      : /[\u0600-\u06FF]/.test(combinedText);

  const trueLabel = isRtl ? 'صحيح' : 'True';
  const falseLabel = isRtl ? 'خطأ' : 'False';

  const normalized: StudyQuestion[] = data.quiz.questions
    .filter((q) => q && typeof q.question === 'string' && q.question.trim().length > 4)
    .map((q, idx) => {
      const type: QuestionType =
        q.type === 'mcq' || q.type === 'tf' || q.type === 'fill' || q.type === 'essay'
          ? q.type
          : Array.isArray(q.options) && q.options.length >= 3
          ? 'mcq'
          : 'essay';

      const difficulty: QuestionDifficulty =
        q.difficulty === 'easy' || q.difficulty === 'medium' || q.difficulty === 'hard'
          ? q.difficulty
          : 'medium';

      let answer = String(q.answer || '').trim();
      let options: string[] | undefined = Array.isArray(q.options)
        ? q.options.map((o) => String(o).trim()).filter(Boolean)
        : undefined;

      if (type === 'tf') {
        options = [trueLabel, falseLabel];
        const lowerAns = normalizeComparisonText(answer);
        const isTrue =
          lowerAns.includes('صحيح') ||
          lowerAns.includes('صح') ||
          lowerAns === 'true' ||
          lowerAns === 'yes' ||
          lowerAns === 'نعم';
        answer = isTrue ? trueLabel : falseLabel;
      } else if (type === 'mcq') {
        const deduped = Array.from(new Set(options || []));
        if (answer && !deduped.some((o) => isUserAnswerCorrect(answer, o))) {
          if (deduped.length >= 4) deduped[0] = answer;
          else deduped.unshift(answer);
        }
        options = deduped.slice(0, 4);
        const matched = options.find((o) => isUserAnswerCorrect(answer, o));
        if (matched) answer = matched;
      } else {
        options = undefined;
      }

      return {
        id: `aiq-${idx + 1}`,
        type,
        difficulty,
        topic: String(q.topic || '').trim() || (isRtl ? 'مفهوم رئيسي' : 'Key Concept'),
        question: String(q.question).trim(),
        options,
        answer,
        explanation: String(q.explanation || '').trim(),
        pageNumber: Math.max(1, Math.min(payload.pages.length || 1, Number(q.pageNumber) || 1)),
      };
    });

  if (normalized.length === 0) {
    throw new Error('لم يتم توليد أسئلة صالحة من النص المدخل.');
  }

  return {
    topicTitle: String(data.quiz.topicTitle || payload.title || '').trim(),
    aiPowered: true,
    isRtl,
    sourcePages: payload.pages.length,
    questions: normalized,
  };
}

import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface SourcePageInput {
  pageNumber: number;
  text: string;
}

interface SummarizeRequestBody {
  title?: string;
  pages?: SourcePageInput[];
  targetSummaryPages?: number;
  depth?: 'concise' | 'balanced' | 'detailed';
  tone?: 'general' | 'academic' | 'executive';
  focus?: 'comprehensive' | 'exam' | 'keypoints' | 'concepts';
  customInstructions?: string;
  language?: 'auto' | 'ar' | 'en';
  includeQuestions?: boolean;
  includePageDigest?: boolean;
}

interface GenerateQuestionsRequestBody {
  title?: string;
  pages?: SourcePageInput[];
  count?: number;
  types?: Array<'mcq' | 'tf' | 'fill' | 'essay'>;
  difficulty?: 'easy' | 'medium' | 'hard' | 'mixed';
  language?: 'auto' | 'ar' | 'en';
  customFocus?: string;
}

const QUESTIONS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    topicTitle: {
      type: 'string',
      description: 'Clean, concise study set title matching the document language.',
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            description: 'Exactly one of: mcq, tf, fill, essay.',
          },
          difficulty: {
            type: 'string',
            description: 'Exactly one of: easy, medium, hard.',
          },
          topic: {
            type: 'string',
            description: 'Short 2-4 word subtopic label from the text.',
          },
          question: {
            type: 'string',
            description: 'Clear, grammatically spotless exam question grounded strictly in the source text.',
          },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: 'For mcq: 4 distinct plausible options. For tf: 2 localized True/False options. For fill/essay: empty array [].',
          },
          answer: {
            type: 'string',
            description: 'For mcq/tf: must match one option verbatim. For fill: the exact missing word/phrase. For essay: concise model answer.',
          },
          explanation: {
            type: 'string',
            description: 'Clear 1-2 sentence explanation showing why the answer is right based on the document.',
          },
          pageNumber: {
            type: 'integer',
            description: 'Source page number where the fact appears.',
          },
        },
        required: ['type', 'difficulty', 'topic', 'question', 'options', 'answer', 'explanation', 'pageNumber'],
      },
    },
  },
  required: ['topicTitle', 'questions'],
};

const SUMMARY_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    documentType: {
      type: 'string',
      description: 'Short document classification in the output language (e.g., كتاب دراسي / بحث علمي / تقرير تنفيذي / مقال تحليلي).',
    },
    suggestedTitle: {
      type: 'string',
      description: 'Clean, compelling editorial summary title matching the document language.',
    },
    oneLineHook: {
      type: 'string',
      description: 'A crisp, high-signal 1-2 sentence TL;DR capturing the central thesis and practical value.',
    },
    executiveParagraphs: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Information-dense, eloquent analytical synthesis paragraphs. Zero vague filler; pack concrete facts, causes, arguments, eras, and conclusions.',
    },
    mainThemes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          summary: { type: 'string' },
          bullets: {
            type: 'array',
            items: { type: 'string' },
          },
          exampleOrEvidence: {
            type: 'string',
            description: 'One concrete example, quote, case study, or historical proof from the source supporting this theme (empty string if none).',
          },
        },
        required: ['title', 'summary', 'bullets', 'exampleOrEvidence'],
      },
      description: 'Logical thematic breakdown organizing the document ideas clearly like top AI study & research tools.',
    },
    comparisons: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          columns: {
            type: 'array',
            items: { type: 'string' },
          },
          rows: {
            type: 'array',
            items: {
              type: 'array',
              items: { type: 'string' },
            },
          },
        },
        required: ['title', 'columns', 'rows'],
      },
      description: '1 to 2 structured comparison tables, chronological stages, or classification matrices derived strictly from the text (or empty [] if not applicable).',
    },
    smartInsights: {
      type: 'array',
      items: { type: 'string' },
      description: '3 to 5 high-value analytical connections, exam study tips, common pitfalls to watch out for, or strategic implications.',
    },
    keyPoints: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          pageNumber: { type: 'integer' },
        },
        required: ['text', 'pageNumber'],
      },
      description: 'High-impact takeaways grounded in specific source page numbers.',
    },
    figuresAndDates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          pageNumber: { type: 'integer' },
        },
        required: ['text', 'pageNumber'],
      },
      description: 'Key dates, numbers, statistics, notable figures/authors, and works with context.',
    },
    definitions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          pageNumber: { type: 'integer' },
        },
        required: ['text', 'pageNumber'],
      },
      description: 'Important terms, concepts, schools of thought, or definitions clearly explained.',
    },
    actionItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          pageNumber: { type: 'integer' },
        },
        required: ['text', 'pageNumber'],
      },
      description: 'Practical takeaways, recommendations, or key study focus points.',
    },
    pageDigests: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          startPage: { type: 'integer' },
          endPage: { type: 'integer' },
          summary: { type: 'string' },
          topKeywords: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['label', 'startPage', 'endPage', 'summary', 'topKeywords'],
      },
      description: 'Proportional page-by-page or section-by-section digest across the document.',
    },
    keywords: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          count: { type: 'integer' },
        },
        required: ['term', 'count'],
      },
      description: 'Top clean, meaningful keywords or key concepts ranked by relevance/frequency.',
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', description: 'Use mcq or essay.' },
          question: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
          },
          answer: { type: 'string' },
        },
        required: ['type', 'question', 'options', 'answer'],
      },
      description: 'High-quality comprehension review questions testing understanding (not trivial word matching), with concise accurate answers.',
    },
  },
  required: [
    'documentType',
    'suggestedTitle',
    'oneLineHook',
    'executiveParagraphs',
    'mainThemes',
    'comparisons',
    'smartInsights',
    'keyPoints',
    'figuresAndDates',
    'definitions',
    'actionItems',
    'pageDigests',
    'keywords',
    'questions',
  ],
};

function getAiClient(timeoutMs = 24000): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: timeoutMs,
    },
  });
}

function normalizeSourcePages(pages: SourcePageInput[]): SourcePageInput[] {
  return pages
    .map((p) => ({
      pageNumber: Math.max(1, Math.floor(Number(p.pageNumber) || 1)),
      text: String(p.text || '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((p) => p.text.length > 0);
}

function buildCompactDocumentPayload(cleaned: SourcePageInput[], maxChars = 120000): string {
  const formatted = cleaned.map((p) => `[PAGE ${p.pageNumber}]\n${p.text}`);
  const full = formatted.join('\n\n');
  if (full.length <= maxChars) return full;

  const perPageBudget = Math.max(400, Math.floor(maxChars / Math.max(1, cleaned.length)) - 24);
  return cleaned
    .map((p) => `[PAGE ${p.pageNumber}]\n${p.text.slice(0, perPageBudget)}`)
    .join('\n\n')
    .slice(0, maxChars);
}

function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => {
        promise.catch(() => undefined);
        reject(new Error(`Timeout after ${ms}ms`));
      }, ms);
    }),
  ]);
}

async function condenseLongDocument(
  ai: GoogleGenAI,
  cleaned: SourcePageInput[],
  outputLang: string
): Promise<string> {
  const chunks: SourcePageInput[][] = [];
  let currentChunk: SourcePageInput[] = [];
  let currentLen = 0;

  for (const page of cleaned) {
    if (currentLen + page.text.length > 26000 && currentChunk.length > 0) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentLen = 0;
    }
    currentChunk.push(page);
    currentLen += page.text.length;
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);

  const limitedChunks = chunks.slice(0, 6);
  const chunkNotes = await Promise.all(
    limitedChunks.map(async (chunk, idx) => {
      const startP = chunk[0].pageNumber;
      const endP = chunk[chunk.length - 1].pageNumber;
      const textBlock = chunk.map((p) => `[PAGE ${p.pageNumber}] ${p.text}`).join('\n');
      try {
        const res = await withDeadline(
          ai.interactions.create({
            model: 'gemini-3.5-flash-lite',
            system_instruction: `Extract dense, factual structured study notes strictly in ${outputLang}. Preserve exact names, dates, definitions, figures, comparisons, examples, and [PAGE N] citations. No filler.`,
            input: `Section ${idx + 1} (Pages ${startP}-${endP}):\n${textBlock.slice(0, 32000)}`,
            generation_config: { thinking_level: 'minimal' },
            store: false,
          }),
          15000
        );
        return `=== SECTION ${idx + 1} (Pages ${startP}-${endP}) ===\n${(res.output_text || '').trim()}`;
      } catch {
        return `=== SECTION ${idx + 1} (Pages ${startP}-${endP}) ===\n${buildCompactDocumentPayload(chunk, 12000)}`;
      }
    })
  );

  return chunkNotes.join('\n\n');
}

function parseJsonSafely(rawText: string | undefined): Record<string, unknown> {
  const raw = (rawText || '').trim();
  if (!raw) {
    throw new Error('لم يُرجع نموذج الذكاء الاصطناعي أي نص.');
  }
  const clean = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(clean) as Record<string, unknown>;
}

function classifyApiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'مفتاح Gemini API غير صالح أو مفقود. يرجى التحقق من المفتاح في لوحة Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'تم الوصول إلى الحد الأقصى لطلبات Gemini API مؤقتاً. انتظر قليلاً ثم أعد المحاولة أو حدّث المفتاح من Settings > Secrets.',
    };
  }
  if (lower.includes('timeout') || lower.includes('aborted')) {
    return {
      status: 504,
      message: 'استغرق خادم الذكاء الاصطناعي وقتاً أطول من المتوقع للرد. أعد المحاولة مجدداً أو استخدم الوضع المحلي السريع.',
    };
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    return {
      status: 503,
      message: 'خدمة الذكاء الاصطناعي مزدحمة مؤقتاً. أعد المحاولة بعد لحظات أو استخدم التلخيص المحلي السريع.',
    };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      status: 404,
      message: 'تعذر الوصول إلى نموذج التلخيص المحدد. يرجى المحاولة مجدداً.',
    };
  }
  return {
    status: 500,
    message: msg || 'حدث خطأ أثناء الاتصال بخدمة التلخيص الذكي.',
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, aiConfigured: Boolean(getAiClient()) });
  });

  app.post('/api/summarize', async (req: Request, res: Response) => {
    const ai = getAiClient(25000);
    if (!ai) {
      res.status(503).json({
        error: 'خدمة التلخيص بالذكاء الاصطناعي غير مفعّلة حالياً (مفتاح GEMINI_API_KEY غير مضبوط في Settings > Secrets).',
      });
      return;
    }

    const body = (req.body || {}) as SummarizeRequestBody;
    const rawPages = Array.isArray(body.pages) ? body.pages : [];
    const cleanedPages = normalizeSourcePages(rawPages);
    if (cleanedPages.length === 0) {
      res.status(400).json({ error: 'لا يوجد نص صالح للتلخيص داخل المستند.' });
      return;
    }

    const targetPages = Math.max(1, Math.min(12, Number(body.targetSummaryPages) || 2));
    const depth = body.depth === 'concise' || body.depth === 'detailed' ? body.depth : 'balanced';
    const tone = body.tone === 'academic' || body.tone === 'executive' ? body.tone : 'general';
    const focus =
      body.focus === 'exam' || body.focus === 'keypoints' || body.focus === 'concepts'
        ? body.focus
        : 'comprehensive';
    const customInstructions =
      typeof body.customInstructions === 'string'
        ? body.customInstructions.replace(/[\r\n]+/g, ' ').trim().slice(0, 350)
        : '';
    const language = body.language === 'ar' || body.language === 'en' ? body.language : 'auto';
    const includeQuestions = body.includeQuestions !== false;
    const includePageDigest = body.includePageDigest !== false;

    const totalRawChars = cleanedPages.reduce((acc, p) => acc + p.text.length, 0);
    const hasArabic = cleanedPages.some((p) => /[\u0600-\u06FF]/.test(p.text));
    const outputLang =
      language === 'ar'
        ? 'العربية الفصحى السليمة الواضحة'
        : language === 'en'
        ? 'Clear fluent English'
        : hasArabic
        ? 'العربية الفصحى السليمة الواضحة (matching the document language)'
        : 'the primary language of the document';

    const docPayload =
      totalRawChars > 48000
        ? await condenseLongDocument(ai, cleanedPages, outputLang)
        : buildCompactDocumentPayload(cleanedPages, 48000);

    const depthSpec =
      depth === 'concise'
        ? `Concise high-signal brief scaled for ~${targetPages} page(s): 2 dense executive paragraphs, 3-4 main themes, ${Math.min(12, 4 + targetPages * 2)} key points, 1 comparison table if helpful.`
        : depth === 'detailed'
        ? `Comprehensive deep synthesis scaled for ~${targetPages} page(s): 3-5 rich analytical executive paragraphs, 4-7 thematic sections with 3-5 specific bullets + concrete examples each, 1-2 structured comparison tables, ${Math.min(28, 7 + targetPages * 4)} key points, thorough page digests.`
        : `Well-balanced professional summary scaled for ~${targetPages} page(s): 2-4 coherent analytical paragraphs, 3-6 main themes with clear bullets + concrete examples, 1-2 comparison tables when contrasting ideas/stages exist, ${Math.min(20, 5 + targetPages * 3)} key points.`;

    const toneSpec =
      tone === 'academic'
        ? 'Academic / Study Guide tone: structured, precise terminology, crisp concept explanations, memory-friendly distinctions, ideal for exam revision and research.'
        : tone === 'executive'
        ? 'Executive / Decision-Brief tone: strategic takeaways, crisp synthesis, key metrics/evidence, actionable conclusions.'
        : 'Editorial / Top-tier Summarizer tone (like NotebookLM / Notion AI / ChatPDF): crystal clear, natural, engaging, structured for instant mastery.';

    const focusSpec =
      focus === 'exam'
        ? 'EXAM FOCUS: Prioritize definitions, clear distinctions/comparisons in tables, key names/dates/eras, smart study tips in smartInsights, and high-yield exam-style questions.'
        : focus === 'keypoints'
        ? 'HIGH-DENSITY KEYPOINTS FOCUS: Keep prose razor-sharp and prioritize structured bullet takeaways, numbers, and actionable highlights.'
        : focus === 'concepts'
        ? 'CONCEPTS & EXAMPLES FOCUS: Deeply clarify core concepts, cause-and-effect links, concrete examples/evidence in every theme, and conceptual comparison tables.'
        : 'COMPREHENSIVE FOCUS: Balance big-picture synthesis, thematic depth, comparisons, definitions, figures, and practical takeaways.';

    const systemInstruction = [
      'You are an elite multilingual research analyst and editorial summarizer (on par with NotebookLM and top academic briefing editors).',
      `Write the entire output strictly in ${outputLang}.`,
      'QUALITY RULES:',
      '1. Synthesize intelligently — NEVER copy fragmented PDF lines or write vague generic filler like "the text discusses many important things". Be concrete, specific, and information-dense.',
      '2. Every executive paragraph and theme summary should clearly explain WHAT happened, WHY it matters, WHO the key figures/actors are, and HOW concepts connect.',
      '3. OCR & FONT CLEANUP: If the source text came from OCR or broken PDF encoding (e.g., split letters, stray diacritics, minor misspellings), silently infer the exact real words from context and produce spotless, publication-grade spelling.',
      '4. GROUNDING: Anchor every fact, date, name, definition, table cell, and pageNumber strictly in the supplied content. Never invent outside claims.',
      '5. COMPARISONS & INSIGHTS: Whenever the document compares schools, stages, methods, theories, or categories, build 1-2 clean structured `comparisons` tables. Add 3-5 genuinely helpful connections or study takeaways in `smartInsights`.',
      `Style: ${toneSpec}`,
      `Focus: ${focusSpec}`,
      `Target scope & density: ${depthSpec}`,
      `Scale cleanly for a ${targetPages}-page formatted PDF report spanning ${cleanedPages.length} source pages.`,
      customInstructions ? `Additional user instruction (obey while staying grounded in source): ${customInstructions}` : '',
      includePageDigest
        ? `Provide ${Math.max(1, Math.min(cleanedPages.length, targetPages <= 1 ? 3 : targetPages * 3))} chronological pageDigests covering all ${cleanedPages.length} source pages.`
        : 'Return an empty array [] for pageDigests.',
      includeQuestions
        ? `Generate ${Math.max(4, Math.min(9, targetPages + 3))} thoughtful comprehension questions (mix of "mcq" with 4 realistic options and "essay" with empty options []) testing deep understanding, with concise accurate answers.`
        : 'Return an empty array [] for questions.',
    ]
      .filter(Boolean)
      .join('\n');

    const userPrompt = [
      body.title ? `Document title hint: ${body.title}` : '',
      `Source page count: ${cleanedPages.length}`,
      'Analyze the full document below and return the structured JSON summary:',
      '',
      docPayload,
    ]
      .filter(Boolean)
      .join('\n');

    const primaryThinking: 'low' | 'medium' = depth === 'concise' ? 'low' : 'medium';
    const modelCandidates: Array<{ model: string; thinking_level: 'low' | 'medium' | 'minimal'; timeoutMs: number }> = [
      { model: 'gemini-3.5-flash-lite', thinking_level: primaryThinking, timeoutMs: 26000 },
      { model: 'gemini-helium', thinking_level: 'low', timeoutMs: 14000 },
      { model: 'gemini-3.5-flash-lite', thinking_level: 'minimal', timeoutMs: 18000 },
    ];

    const startedAt = Date.now();
    let lastErr: unknown;
    for (let attempt = 0; attempt < modelCandidates.length; attempt++) {
      if (Date.now() - startedAt > 56000) break;
      const candidate = modelCandidates[attempt];
      const attemptClient = getAiClient(candidate.timeoutMs) || ai;
      try {
        const interaction = await withDeadline(
          attemptClient.interactions.create({
            model: candidate.model,
            system_instruction: systemInstruction,
            input: userPrompt,
            generation_config: {
              thinking_level: candidate.thinking_level,
            },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: SUMMARY_RESPONSE_SCHEMA,
            },
          }),
          candidate.timeoutMs + 2000
        );

        const parsed = parseJsonSafely(interaction.output_text);
        res.json({ summary: parsed });
        return;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        const isTransient =
          msg.includes('429') ||
          msg.includes('503') ||
          msg.includes('high demand') ||
          msg.includes('unavailable') ||
          msg.includes('timeout') ||
          msg.includes('aborted') ||
          msg.includes('econnreset');
        if (!isTransient || attempt === modelCandidates.length - 1) break;
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    const classified = classifyApiError(lastErr);
    res.status(classified.status).json({ error: classified.message });
  });

  app.post('/api/generate-questions', async (req: Request, res: Response) => {
    const ai = getAiClient(25000);
    if (!ai) {
      res.status(503).json({
        error: 'خدمة توليد الأسئلة بالذكاء الاصطناعي غير مفعّلة حالياً (مفتاح GEMINI_API_KEY غير مضبوط في Settings > Secrets).',
      });
      return;
    }

    const body = (req.body || {}) as GenerateQuestionsRequestBody;
    const rawPages = Array.isArray(body.pages) ? body.pages : [];
    const cleanedPages = normalizeSourcePages(rawPages);
    if (cleanedPages.length === 0) {
      res.status(400).json({ error: 'لا يوجد نص صالح لتوليد الأسئلة منه.' });
      return;
    }

    const count = Math.max(3, Math.min(20, Number(body.count) || 8));
    const allowedTypes = Array.isArray(body.types) && body.types.length > 0
      ? body.types.filter((t) => ['mcq', 'tf', 'fill', 'essay'].includes(t))
      : (['mcq', 'tf', 'essay'] as const);
    const difficulty =
      body.difficulty === 'easy' || body.difficulty === 'medium' || body.difficulty === 'hard'
        ? body.difficulty
        : 'mixed';
    const language = body.language === 'ar' || body.language === 'en' ? body.language : 'auto';
    const customFocus =
      typeof body.customFocus === 'string'
        ? body.customFocus.replace(/[\r\n]+/g, ' ').trim().slice(0, 300)
        : '';

    const totalRawChars = cleanedPages.reduce((acc, p) => acc + p.text.length, 0);
    const hasArabic = cleanedPages.some((p) => /[\u0600-\u06FF]/.test(p.text));
    const outputLang =
      language === 'ar'
        ? 'العربية الفصحى السليمة الواضحة'
        : language === 'en'
        ? 'Clear fluent English'
        : hasArabic
        ? 'العربية الفصحى السليمة الواضحة (matching the document language)'
        : 'the primary language of the document';

    const docPayload =
      totalRawChars > 48000
        ? await condenseLongDocument(ai, cleanedPages, outputLang)
        : buildCompactDocumentPayload(cleanedPages, 48000);

    const tfLabels = hasArabic && language !== 'en' ? '["صحيح", "خطأ"]' : '["True", "False"]';
    const difficultyNote =
      difficulty === 'easy'
        ? 'Target clear foundational understanding & core concept recall questions (still avoid trivial one-word guessing).'
        : difficulty === 'medium'
        ? 'Target STRONG UNIVERSITY/EXAM MEDIUM-HIGH questions: cause-and-effect reasoning, conceptual application, distinguishing similar ideas, and interpreting conditions or motives.'
        : difficulty === 'hard'
        ? 'Target HIGH-RIGOR ADVANCED EXAM & COMPETITIVE STUDY QUESTIONS: multi-concept synthesis, subtle conceptual traps in distractors, comparing schools/methods/eras, "which statement is NOT true / except", indirect inference, and multi-point analytical "why/how/compare" essays.'
        : 'Target STRONG STUDY & EXAM MIX (70% medium-to-hard analytical & comparative questions + 30% core conceptual application). Do NOT generate overly easy or obvious questions.';

    const systemInstruction = [
      'You are an elite university professor and standardized exam author designing rigorous study assessments.',
      `Write all questions, options, answers, topics, and explanations strictly in ${outputLang}.`,
      `Generate exactly ${count} strong, thought-provoking study questions distributed across these requested types ONLY: ${allowedTypes.join(', ')}.`,
      difficultyNote,
      'STRICT ANTI-TRIVIALITY & QUALITY RULES:',
      '1. NEVER write trivial questions like "ما عنوان النص؟" or shallow blank-filling with blatantly unrelated wrong choices.',
      '2. OCR & FONT CLEANUP: Silently infer exact real words if input contains any OCR artifacts and produce spotless academic language.',
      '3. MCQ RIGOR: Focus stems on WHY, HOW, causal links, subtle distinctions, comparisons, or "أيّ مما يلي يُعدّ سبباً/استثناءً/نتيجةً...". All 4 options MUST be plausible concepts from the same domain/category and similar in length and grammatical form so guessing is impossible without understanding. `answer` MUST match one option verbatim.',
      `4. TRUE/FALSE RIGOR: Use options ${tfLabels}. Craft compound analytical claims (~50% True, ~50% False). For False claims, build realistic conceptual traps (e.g., attributing a feature of concept A to concept B, reversing cause/effect, or changing a crucial condition/era) and clearly explain the exact correction in \`explanation\`.`,
      '5. FILL-IN-THE-BLANK RIGOR (`fill`): Blank the core analytical term, causal factor, or pivotal principle inside a rich sentence (`________`), with `options: []` and exact answer in `answer`.',
      '6. ESSAY RIGOR (`essay`): Ask high-yield exam questions (قارن بين / علّل / ما الأثر المترتب على / كيف يختلف... عن...) with `options: []` and a clear structured 2-3 point model answer in `answer`.',
      '7. GROUNDING: Anchor every fact strictly in the source text and set `pageNumber` accurately.',
      customFocus ? `Special study focus from user: ${customFocus}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const userPrompt = [
      body.title ? `Document title: ${body.title}` : '',
      `Source page count: ${cleanedPages.length}`,
      'Generate rigorous, high-yield study questions JSON from the material below:',
      '',
      docPayload,
    ]
      .filter(Boolean)
      .join('\n');

    const primaryThinking: 'minimal' | 'low' = difficulty === 'easy' ? 'minimal' : 'low';
    const modelCandidates: Array<{ model: string; thinking_level: 'minimal' | 'low'; timeoutMs: number }> = [
      { model: 'gemini-3.5-flash-lite', thinking_level: primaryThinking, timeoutMs: 18000 },
      { model: 'gemini-3.5-flash-lite', thinking_level: 'minimal', timeoutMs: 11000 },
      { model: 'gemini-helium', thinking_level: 'low', timeoutMs: 10000 },
    ];

    const startedAt = Date.now();
    let lastErr: unknown;
    for (let attempt = 0; attempt < modelCandidates.length; attempt++) {
      if (Date.now() - startedAt > 28000) break;
      const candidate = modelCandidates[attempt];
      const attemptClient = getAiClient(candidate.timeoutMs) || ai;
      try {
        const interaction = await withDeadline(
          attemptClient.interactions.create({
            model: candidate.model,
            system_instruction: systemInstruction,
            input: userPrompt,
            generation_config: {
              thinking_level: candidate.thinking_level,
            },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: QUESTIONS_RESPONSE_SCHEMA,
            },
          }),
          candidate.timeoutMs + 2000
        );

        const parsed = parseJsonSafely(interaction.output_text);
        res.json({ quiz: parsed });
        return;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        const isTransient =
          msg.includes('429') ||
          msg.includes('503') ||
          msg.includes('high demand') ||
          msg.includes('unavailable') ||
          msg.includes('timeout') ||
          msg.includes('aborted') ||
          msg.includes('econnreset');
        if (!isTransient || attempt === modelCandidates.length - 1) break;
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    const classified = classifyApiError(lastErr);
    res.status(classified.status).json({ error: classified.message });
  });

  app.post('/api/repair-arabic', async (req: Request, res: Response) => {
    const ai = getAiClient(25000);
    if (!ai) {
      res.status(503).json({
        error: 'خدمة الترميم الذكي للنص العربي غير مفعّلة حالياً (مفتاح GEMINI_API_KEY غير مضبوط).',
      });
      return;
    }

    const body = (req.body || {}) as { blocks?: unknown };
    const rawBlocks = Array.isArray(body.blocks) ? body.blocks : [];
    const blocks = rawBlocks
      .slice(0, 40)
      .map((item) => (typeof item === 'string' ? item.slice(0, 3000) : ''));

    if (blocks.length === 0 || blocks.every((b) => !b.trim())) {
      res.status(400).json({ error: 'لا يوجد نص صالح للترميم.' });
      return;
    }

    const totalChars = blocks.reduce((acc, b) => acc + b.length, 0);
    if (totalChars > 35000) {
      res.status(400).json({ error: 'الجزء المرسل كبير جداً؛ يرجى تقسيم الملف.' });
      return;
    }

    const REPAIR_SCHEMA = {
      type: 'object',
      properties: {
        blocks: {
          type: 'array',
          items: { type: 'string' },
        },
      },
      required: ['blocks'],
    };

    const systemInstruction = [
      'You are an expert Arabic philologist and document restoration specialist.',
      'Your job is to repair corrupted Arabic text produced by broken PDF font CMaps, OCR glitches, reversed lam-alef ligatures, missing letters (like ي/و/ى/ب/ن), substituted letters (like ة for أ, ا for ل, ق for أ, ززز for ذ/ن), scattered wrong diacritics, and accidentally duplicated consecutive words/phrases inside a line.',
      'Examples of typical CMap corruption to restore faithfully:',
      '- "الأجبثبد انرجخ ألسئهخ انكتبة ادلذسس" -> "الأجوبة عن أسئلة الكتاب المدرسي"',
      '- "ا كززز ثالثززا مززن المززؤثرات" -> "اذكر ثلاثاً من المؤثرات"',
      '- "كف نشأ أبو القاسم الشاب؟ وأن كان تعلمه؟" -> "كيف نشأ أبو القاسم الشابي؟ وأين كان تعلمه؟"',
      '- "وتعلم ف جامع الزتواة بتواس." -> "وتعلم في جامع الزيتونة بتونس."',
      '- "ما الأسبا ما الأسبا الت الت ساعدت ف بروا موهبة الشاب" -> "ما الأسباب التي ساعدت في بروز موهبة الشابي"',
      'STRICT RULES:',
      `1. Return a JSON object with a "blocks" array containing EXACTLY ${blocks.length} strings, mapped 1-to-1 in the exact same order as the input array.`,
      '2. Do NOT summarize, omit facts, add commentary, merge blocks, or split blocks.',
      '3. Keep numbers, punctuation, bullets, English words, and clean Arabic blocks accurate and natural.',
      '4. If a block is completely empty or whitespace, return "" for that index.',
      '5. Output clean, standard Arabic spelling WITHOUT broken/random diacritics (keep essential tanween only where clearly natural).',
      '6. If a line accidentally repeats the exact same phrase twice due to PDF shadow-layer duplication (e.g. "وألم؟ وألم؟" or "برزالحان برزالحان"), collapse the accidental duplicate cleanly.',
    ].join('\n');

    const userPrompt = JSON.stringify({ blocks });

    const modelCandidates: Array<{ model: string; thinking_level: 'minimal' | 'low'; timeoutMs: number }> = [
      { model: 'gemini-3.5-flash-lite', thinking_level: 'low', timeoutMs: 18000 },
      { model: 'gemini-3.5-flash-lite', thinking_level: 'minimal', timeoutMs: 12000 },
      { model: 'gemini-helium', thinking_level: 'low', timeoutMs: 12000 },
    ];

    const startedAt = Date.now();
    let lastErr: unknown;
    for (let attempt = 0; attempt < modelCandidates.length; attempt++) {
      if (Date.now() - startedAt > 28000) break;
      const candidate = modelCandidates[attempt];
      const attemptClient = getAiClient(candidate.timeoutMs) || ai;
      try {
        const interaction = await withDeadline(
          attemptClient.interactions.create({
            model: candidate.model,
            system_instruction: systemInstruction,
            input: userPrompt,
            generation_config: {
              thinking_level: candidate.thinking_level,
            },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: REPAIR_SCHEMA,
            },
          }),
          candidate.timeoutMs + 2000
        );

        const parsed = parseJsonSafely(interaction.output_text) as { blocks?: unknown };
        const repairedArr = Array.isArray(parsed?.blocks) ? parsed.blocks : [];
        const normalizedOut = blocks.map((orig, idx) => {
          const val = repairedArr[idx];
          return typeof val === 'string' && val.trim().length > 0 ? val.trim() : orig;
        });
        res.json({ blocks: normalizedOut });
        return;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        const isTransient =
          msg.includes('429') ||
          msg.includes('503') ||
          msg.includes('high demand') ||
          msg.includes('unavailable') ||
          msg.includes('timeout') ||
          msg.includes('aborted') ||
          msg.includes('econnreset');
        if (!isTransient || attempt === modelCandidates.length - 1) break;
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    const classified = classifyApiError(lastErr);
    res.status(classified.status).json({ error: classified.message });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      const gzipCache = new Map<string, Buffer>();
      const mimeMap: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.mjs': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.webmanifest': 'application/manifest+json; charset=utf-8',
        '.svg': 'image/svg+xml; charset=utf-8',
        '.xml': 'application/xml; charset=utf-8',
        '.txt': 'text/plain; charset=utf-8',
      };

      // Explicit routes for Google Search, AdSense & Google Play Digital Asset Links
      app.get('/ads.txt', (_req: Request, res: Response) => {
        const p = path.join(distDir, 'ads.txt');
        if (fs.existsSync(p)) {
          res.type('text/plain; charset=utf-8').setHeader('Cache-Control', 'public, max-age=3600').sendFile(p);
          return;
        }
        res.status(404).end();
      });
      app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
        const p = path.join(distDir, '.well-known', 'assetlinks.json');
        if (fs.existsSync(p)) {
          res.type('application/json; charset=utf-8').setHeader('Cache-Control', 'public, max-age=3600').sendFile(p);
          return;
        }
        res.status(404).end();
      });

      // Lightweight gzip middleware for static text bundles (zero extra dependencies)
      app.use((req: Request, res: Response, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const acceptEnc = String(req.headers['accept-encoding'] || '');
        if (!acceptEnc.includes('gzip')) return next();
        const reqPath = req.path === '/' ? '/index.html' : req.path;
        const ext = path.extname(reqPath).toLowerCase();
        const contentType = mimeMap[ext];
        if (!contentType) return next();
        const resolved = path.resolve(distDir, '.' + reqPath);
        if (!resolved.startsWith(distDir + path.sep) || !fs.existsSync(resolved)) return next();
        const stat = fs.statSync(resolved);
        if (!stat.isFile() || stat.size < 1024) return next();

        const isHashedAsset = reqPath.startsWith('/assets/');
        const cacheControl = isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : ext === '.html' || reqPath === '/sw.js'
            ? 'no-cache'
            : 'public, max-age=86400';

        const cacheKey = `${resolved}:${stat.mtimeMs}`;
        let gz = gzipCache.get(cacheKey);
        if (!gz) {
          gz = zlib.gzipSync(fs.readFileSync(resolved), { level: 6 });
          if (gzipCache.size > 120) {
            const first = gzipCache.keys().next().value;
            if (first) gzipCache.delete(first);
          }
          gzipCache.set(cacheKey, gz);
        }

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Cache-Control', cacheControl);
        res.setHeader('Content-Length', String(gz.length));
        if (req.method === 'HEAD') {
          res.status(200).end();
          return;
        }
        res.status(200).send(gz);
      });

      app.use(
        express.static(distDir, {
          setHeaders(res, filePath) {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
              res.setHeader('Cache-Control', 'no-cache');
            } else {
              res.setHeader('Cache-Control', 'public, max-age=86400');
            }
          },
        })
      );
      app.get('*', (_req: Request, res: Response) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Nova PDF server listening on http://0.0.0.0:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start Nova PDF server:', err);
  process.exit(1);
});

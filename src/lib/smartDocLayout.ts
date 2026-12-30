import { escapeHtml, sanitizeHtmlFragment } from '@/src/lib/sanitizeHtml';

export interface SmartBeautifyOptions {
  autoFormatStructure: boolean;
  highlightKeyTerms: boolean;
  mergeOrphanLines: boolean;
  isRtl: boolean;
}

const PAGE_MARKER_RE = /^(?:---\s*)?(?:صفحة|الصفحة|ص|page)\s*(\d+)(?:\s*---)?$/i;
const BULLET_PREFIX_RE = /^(?:[*•●◦▪▸►–—-]\s+)(.+)$/;
const NUM_PREFIX_RE = /^(?:(\d+|[٠-٩]+|[أابجدهوزحط])[\s)*.\-/\\]+)\s*(.+)$/;
const CALLOUT_PREFIX_RE = /^(?:ملاحظة|تنبيه|تذكير|خلاصة|الخلاصة|القاعدة|فائدة|معلومة|هام|مهم|ملحوظة|إضاءة|note|tip|summary|important)\s*[:：]\s*(.+)$/i;
const QUESTION_LEAD_RE = /^(?:س\s*\d*\s*[:：\-.)]?\s*)?(?:كيف|ما|ماذا|متى|أين|لماذا|لمَ?|هل|من|أي|اذكر|اذكري|عدد|عددي|علل|عللي|اشرح|اشرحي|بيّن|بين|وضح|وضحي|قارن|قارني|استخرج|استخرجي|فسر|فسري|ناقش|ناقشي|اذكروا|how|what|why|when|where|who|explain|compare|list|define)\b/i;

function normalizeCompare(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isPurePunctOrRange(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^[(\[«"'\s\d٠-٩\-–—/.,:؛؟?)\]]{1,24}$/.test(t)) return true;
  return false;
}

function isMajorSectionHeading(text: string): boolean {
  const t = text.trim();
  if (t.length < 4 || t.length > 72) return false;
  if (/[؟?]$/.test(t)) return false;
  if (/[.!]$/.test(t)) return false;
  if (BULLET_PREFIX_RE.test(t)) return false;
  if (/^(?:أجوبة|الأجوبة|إجابة|الإجابة|ملخص|الملخص|تمهيد|مقدمة|المقدمة|الخاتمة|خاتمة|الفصل|الوحدة|الدرس|المحور|القسم|المبحث|المطلب|ثانياً|أولاً|ثالثاً|رابعاً|خامساً|سادساً|تاسعاً|أسئلة|الأسئلة|تدريبات|حل|حلول|نموذج|تقرير|تحليل|الأهداف|المفاهيم|المصطلحات|التعريفات|المراجع|المصادر|summary|overview|introduction|conclusion|chapter|section|lesson|answers|questions)\b/i.test(t)) {
    return true;
  }
  return false;
}

function isSubHeading(text: string): boolean {
  const t = text.trim();
  if (t.length < 3 || t.length > 52) return false;
  if (/[؟?]$/.test(t)) return false;
  if (BULLET_PREFIX_RE.test(t)) return false;
  if (CALLOUT_PREFIX_RE.test(t)) return false;
  if (/[:：]$/.test(t) && !t.includes('،') && !t.includes('.')) return true;
  return false;
}

function isQuestionLine(text: string): boolean {
  const t = text.trim();
  if (t.length < 6 || t.length > 220) return false;
  if (BULLET_PREFIX_RE.test(t)) return false;
  if (/[؟?]\s*$/.test(t)) {
    // Avoid treating a short orphan echo word as a standalone question
    return t.split(/\s+/).length >= 2;
  }
  if (/^س\s*\d*\s*[:：\-.)]/.test(t)) return true;
  if (QUESTION_LEAD_RE.test(t) && t.length <= 130 && !/[.]\s+\S/.test(t)) {
    return /[:؟?]$/.test(t);
  }
  return false;
}

function formatInlineKeyTerm(escaped: string, enabled: boolean): string {
  if (!enabled) return escaped;
  // Highlight short leading label before ":" (e.g., "الفكرة الرئيسية: ..." or "السبب الأول: ...")
  const colonIdx = escaped.indexOf(':');
  const fullColonIdx = escaped.indexOf('：');
  const idx = colonIdx > 0 && (fullColonIdx === -1 || colonIdx < fullColonIdx) ? colonIdx : fullColonIdx;
  if (idx > 1 && idx <= 36) {
    const label = escaped.slice(0, idx + 1);
    const rest = escaped.slice(idx + 1);
    if (rest.trim().length >= 3 && !label.includes('<')) {
      return `<strong class="doc-key-term">${label}</strong>${rest}`;
    }
  }
  // Highlight quoted Arabic phrases «...»
  return escaped.replace(/«([^»]{2,48})»/g, '<span class="doc-quote-inline">«$1»</span>');
}

/**
 * Extracts a clean human-friendly Arabic/English title from the document HTML
 * so cover banners and running headers don't display raw ugly filenames like "nova-merged-2-files (2)-p296-297".
 */
export function detectSmartDocTitle(html: string, fallbackName: string): string {
  if (!html) return fallbackName;
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div id="t">${sanitizeHtmlFragment(html)}</div>`, 'text/html');
  const root = doc.getElementById('t');
  if (!root) return fallbackName;

  const explicitHeading = root.querySelector('h1, h2');
  if (explicitHeading) {
    const txt = (explicitHeading.textContent || '').replace(/\s+/g, ' ').trim();
    if (txt.length >= 4 && txt.length <= 80 && !PAGE_MARKER_RE.test(txt)) {
      return txt;
    }
  }

  const blocks = Array.from(root.querySelectorAll('h1, h2, h3, p, li'));
  for (const b of blocks.slice(0, 10)) {
    const txt = (b.textContent || '').replace(/\s+/g, ' ').trim();
    if (!txt || PAGE_MARKER_RE.test(txt) || txt.length < 6 || txt.length > 70) continue;
    if (isMajorSectionHeading(txt)) return txt.replace(/[:：]$/, '');
  }

  for (const b of blocks.slice(0, 6)) {
    const txt = (b.textContent || '').replace(/\s+/g, ' ').trim();
    if (!txt || PAGE_MARKER_RE.test(txt) || txt.length < 4 || txt.length > 56) continue;
    if (!/[؟?]$/.test(txt) && !BULLET_PREFIX_RE.test(txt)) return txt.replace(/[:：]$/, '');
  }

  return fallbackName;
}

/**
 * Cleans up PDF-to-Word conversion artifacts (split verse ranges, trailing echo words)
 * and promotes plain flat paragraphs into structured, visually appealing semantic HTML.
 */
export function beautifyDocumentHtml(rawHtml: string, opts: SmartBeautifyOptions): string {
  const safe = sanitizeHtmlFragment(rawHtml);
  if (!opts.autoFormatStructure && !opts.highlightKeyTerms && !opts.mergeOrphanLines) {
    return safe;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div id="b-root">${safe}</div>`, 'text/html');
  const root = doc.getElementById('b-root');
  if (!root) return safe;

  // If the document already contains rich custom classes, keep it untouched
  if (root.querySelector('.doc-question, .doc-section-title, .doc-callout')) {
    return safe;
  }

  const children = Array.from(root.children);
  if (children.length === 0) return safe;

  interface BlockItem {
    tag: string;
    text: string;
    innerHtml: string;
    hasComplexChild: boolean;
  }

  const items: BlockItem[] = children.map((el) => {
    const tag = el.tagName.toLowerCase();
    const hasComplexChild = Boolean(el.querySelector('img, table, ul, ol, h1, h2, h3, h4'));
    return {
      tag,
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
      innerHtml: el.innerHTML,
      hasComplexChild,
    };
  });

  // Pass 1: Merge orphaned range/punct lines & drop trailing echo duplicates (e.g. "والألم؟" right after "...والألم؟")
  const normalized: BlockItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    if (!cur.hasComplexChild && !cur.text) continue;

    if (opts.mergeOrphanLines && normalized.length > 0 && cur.tag === 'p' && !cur.hasComplexChild) {
      const prev = normalized[normalized.length - 1];
      if (prev.tag === 'p' && !prev.hasComplexChild) {
        // Attach dangling "( 3 - 1 ) ؟" or "؟" onto the previous paragraph
        if (isPurePunctOrRange(cur.text)) {
          prev.text = `${prev.text} ${cur.text}`.replace(/\s+([؟?!.:،؛])/g, '$1').trim();
          prev.innerHtml = escapeHtml(prev.text);
          continue;
        }
        // Drop tiny echoed tail word/phrase matching the end of previous line (PDF shadow artifact)
        const curNorm = normalizeCompare(cur.text);
        const prevNorm = normalizeCompare(prev.text);
        if (
          curNorm.length >= 2 &&
          curNorm.length <= 28 &&
          cur.text.split(/\s+/).length <= 3 &&
          prevNorm.endsWith(curNorm)
        ) {
          continue;
        }
        // Merge a very short dangling continuation word if previous line did not end with sentence punctuation
        if (
          cur.text.split(/\s+/).length === 1 &&
          cur.text.length <= 16 &&
          /[.!؟?]$/.test(cur.text) &&
          !/[.!؟?:：]$/.test(prev.text) &&
          prev.text.length <= 180
        ) {
          prev.text = `${prev.text} ${cur.text}`.trim();
          prev.innerHtml = escapeHtml(prev.text);
          continue;
        }
      }
    }

    normalized.push({ ...cur });
  }

  if (!opts.autoFormatStructure) {
    return sanitizeHtmlFragment(
      normalized
        .map((it) => {
          if (it.hasComplexChild || ['table', 'ul', 'ol', 'blockquote', 'h1', 'h2', 'h3', 'h4'].includes(it.tag)) {
            return `<${it.tag}>${it.innerHtml}</${it.tag}>`;
          }
          return `<p>${formatInlineKeyTerm(escapeHtml(it.text), opts.highlightKeyTerms)}</p>`;
        })
        .join('\n')
    );
  }

  // Pass 2: Promote flat paragraphs into structured headings, Q&A cards, callouts, and styled lists
  const out: string[] = [];
  let qCounter = 0;
  let pendingBullets: string[] = [];
  let pendingNums: Array<{ label: string; text: string }> = [];

  const flushLists = () => {
    if (pendingBullets.length > 0) {
      out.push(
        `<ul class="doc-list">${pendingBullets
          .map(
            (b) =>
              `<li><span class="doc-bullet-dot" aria-hidden="true"></span><span>${formatInlineKeyTerm(escapeHtml(b), opts.highlightKeyTerms)}</span></li>`
          )
          .join('')}</ul>`
      );
      pendingBullets = [];
    }
    if (pendingNums.length > 0) {
      out.push(
        `<ol class="doc-num-list">${pendingNums
          .map(
            (n) =>
              `<li><span class="doc-num-badge">${escapeHtml(n.label)}</span><span>${formatInlineKeyTerm(escapeHtml(n.text), opts.highlightKeyTerms)}</span></li>`
          )
          .join('')}</ol>`
      );
      pendingNums = [];
    }
  };

  for (let i = 0; i < normalized.length; i++) {
    const it = normalized[i];

    // Preserve tables, images, and already-semantic rich blocks directly
    if (it.hasComplexChild || ['table', 'ul', 'ol', 'blockquote', 'h1', 'h2', 'h3', 'h4'].includes(it.tag)) {
      flushLists();
      if (it.tag === 'ul' && !it.innerHtml.includes('doc-bullet-dot')) {
        out.push(`<ul class="doc-list-native">${it.innerHtml}</ul>`);
      } else if (it.tag === 'ol') {
        out.push(`<ol class="doc-num-list-native">${it.innerHtml}</ol>`);
      } else if (it.tag === 'h1') {
        out.push(`<h2 class="doc-section-title">${it.innerHtml}</h2>`);
      } else {
        out.push(`<${it.tag}>${it.innerHtml}</${it.tag}>`);
      }
      continue;
    }

    const txt = it.text;
    const pageMatch = txt.match(PAGE_MARKER_RE);
    if (pageMatch) {
      flushLists();
      const label = opts.isRtl ? `صفحة ${pageMatch[1]}` : `Page ${pageMatch[1]}`;
      out.push(
        `<div class="doc-page-divider"><span class="doc-divider-line"></span><span class="doc-divider-label">${escapeHtml(label)}</span><span class="doc-divider-line"></span></div>`
      );
      continue;
    }

    const bulletMatch = txt.match(BULLET_PREFIX_RE);
    if (bulletMatch) {
      if (pendingNums.length > 0) flushLists();
      pendingBullets.push(bulletMatch[1].trim());
      continue;
    }

    const numMatch = txt.match(NUM_PREFIX_RE);
    if (numMatch && numMatch[2].trim().length >= 4 && !/^\d{4}$/.test(numMatch[1])) {
      if (pendingBullets.length > 0) flushLists();
      pendingNums.push({ label: numMatch[1], text: numMatch[2].trim() });
      continue;
    }

    flushLists();

    const calloutMatch = txt.match(CALLOUT_PREFIX_RE);
    if (calloutMatch) {
      const colonIdx = txt.search(/[:：]/);
      const head = colonIdx > 0 ? txt.slice(0, colonIdx).trim() : '';
      out.push(
        `<div class="doc-callout"><span class="doc-callout-label">${escapeHtml(head)}</span><p>${formatInlineKeyTerm(escapeHtml(calloutMatch[1].trim()), opts.highlightKeyTerms)}</p></div>`
      );
      continue;
    }

    if (isMajorSectionHeading(txt)) {
      out.push(
        `<h2 class="doc-section-title"><span class="doc-section-mark" aria-hidden="true"></span><span>${escapeHtml(txt.replace(/[:：]$/, ''))}</span></h2>`
      );
      continue;
    }

    if (isSubHeading(txt)) {
      out.push(`<h3 class="doc-sub-title">${escapeHtml(txt.replace(/[:：]$/, ''))}</h3>`);
      continue;
    }

    if (isQuestionLine(txt)) {
      qCounter += 1;
      const qLabel = opts.isRtl ? `س${qCounter}` : `Q${qCounter}`;
      const cleanQ = txt.replace(/^س\s*\d*\s*[:：\-.)]?\s*/, '').trim();
      out.push(
        `<div class="doc-question"><span class="doc-q-badge">${escapeHtml(qLabel)}</span><span class="doc-q-text">${escapeHtml(cleanQ)}</span></div>`
      );
      continue;
    }

    out.push(`<p class="doc-para">${formatInlineKeyTerm(escapeHtml(txt), opts.highlightKeyTerms)}</p>`);
  }

  flushLists();

  // Keep allowed classes safe via sanitizeHtmlFragment — note sanitizeHtmlFragment strips unknown classes if configured strictly.
  return out.join('\n');
}

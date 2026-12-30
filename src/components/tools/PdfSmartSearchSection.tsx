import { useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import { createWorker } from 'tesseract.js';
import {
  Check,
  Copy,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Loader2,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import {
  baseName,
  canvasToBytes,
  downloadText,
  ensureArabicFontLoaded,
  fixArabicText,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import { extractPdfPagesTextCached } from '@/src/lib/pdfWorker';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { escapeCsvCell, escapeHtml } from '@/src/lib/sanitizeHtml';
import { computeFittedSliceRect, computeSmartCanvasSlices } from '@/src/lib/smartPdfPagination';

export interface SearchablePdfPage {
  page: number;
  text: string;
  usedOcr: boolean;
}

type MatchMode = 'smart' | 'exact' | 'all';
type SortMode = 'relevance' | 'page';

interface SearchSnippet {
  text: string;
  matchCount: number;
}

interface PageSearchResult {
  page: number;
  usedOcr: boolean;
  totalMatches: number;
  matchedTerms: string[];
  score: number;
  snippets: SearchSnippet[];
}

function normalizeForSearch(raw: string, aggressive: boolean): string {
  let s = raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\u0640+/g, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/األ/g, 'الأ')
    .replace(/اإل/g, 'الإ')
    .replace(/اآل/g, 'الآ')
    .toLowerCase();
  if (aggressive) {
    s = s
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[ؤئ]/g, 'ء');
  }
  return s;
}

const QUERY_STOP_WORDS = new Set([
  'في', 'من', 'إلى', 'الى', 'على', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي',
  'هو', 'هي', 'هم', 'كان', 'كانت', 'ان', 'أن', 'إن', 'ما', 'لا', 'لم', 'لن', 'قد', 'أو', 'او',
  'ثم', 'لكن', 'كل', 'بعض', 'غير', 'بين', 'عند', 'بعد', 'قبل', 'حتى',
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'have', 'has', 'not',
]);

function extractSearchTerms(rawQuery: string, mode: MatchMode): string[] {
  const cleaned = rawQuery.replace(/[،,;\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (mode === 'exact') return [cleaned];

  const parts = cleaned
    .split(/\s+/)
    .map((p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').trim())
    .filter((p) => p.length >= 2);

  // Deduplicate by normalized form while keeping readable token
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const key = normalizeForSearch(p, mode === 'smart');
    if (!key || seen.has(key)) continue;
    if (parts.length > 4 && QUERY_STOP_WORDS.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= 16) break;
  }
  return out.length > 0 ? out : parts.slice(0, 12);
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

/** Build a normalized string while keeping a character-index map back to the original string */
function buildMappedNormalized(orig: string, aggressive: boolean): { norm: string; map: number[] } {
  let norm = '';
  const map: number[] = [];
  for (let i = 0; i < orig.length; i++) {
    const ch = orig[i];
    if (
      /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u0640\u064B-\u065F\u0670]/.test(ch)
    ) {
      continue;
    }
    let out = ch.normalize('NFKC').toLowerCase();
    if (aggressive) {
      out = out
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[ؤئ]/g, 'ء');
    }
    for (let k = 0; k < out.length; k++) {
      norm += out[k];
      map.push(i);
    }
  }
  return { norm, map };
}

/** Safe React JSX highlighter (never uses dangerouslySetInnerHTML) */
function renderHighlightedText(text: string, terms: string[], aggressive: boolean) {
  if (!terms.length) return text;
  const { norm, map } = buildMappedNormalized(text, aggressive);
  const ranges: Array<[number, number]> = [];

  for (const rawTerm of terms) {
    const tNorm = normalizeForSearch(rawTerm, aggressive);
    if (!tNorm) continue;
    let pos = 0;
    while (pos < norm.length) {
      const idx = norm.indexOf(tNorm, pos);
      if (idx === -1) break;
      const startOrig = map[idx] ?? 0;
      const endNormIdx = idx + tNorm.length - 1;
      const endOrig = (map[endNormIdx] ?? startOrig) + 1;
      ranges.push([startOrig, endOrig]);
      pos = idx + tNorm.length;
    }
  }
  if (!ranges.length) return text;

  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) {
      last[1] = Math.max(last[1], r[1]);
    } else {
      merged.push([r[0], r[1]]);
    }
  }

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  merged.forEach(([s, e], i) => {
    if (s > cursor) nodes.push(text.slice(cursor, s));
    nodes.push(
      <mark
        key={`${s}-${i}`}
        className="bg-yellow-200 dark:bg-yellow-500/35 text-slate-900 dark:text-yellow-100 rounded px-0.5 font-extrabold"
      >
        {text.slice(s, e)}
      </mark>
    );
    cursor = e;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

/** Safe HTML highlighter for PDF export (escapes every slice!) */
function buildHighlightedHtml(text: string, terms: string[], aggressive: boolean): string {
  if (!terms.length) return escapeHtml(text);
  const { norm, map } = buildMappedNormalized(text, aggressive);
  const ranges: Array<[number, number]> = [];
  for (const rawTerm of terms) {
    const tNorm = normalizeForSearch(rawTerm, aggressive);
    if (!tNorm) continue;
    let pos = 0;
    while (pos < norm.length) {
      const idx = norm.indexOf(tNorm, pos);
      if (idx === -1) break;
      const startOrig = map[idx] ?? 0;
      const endOrig = (map[idx + tNorm.length - 1] ?? startOrig) + 1;
      ranges.push([startOrig, endOrig]);
      pos = idx + tNorm.length;
    }
  }
  if (!ranges.length) return escapeHtml(text);
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  let out = '';
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s > cursor) out += escapeHtml(text.slice(cursor, s));
    out += `<mark style="background:#fef08a;color:#0f172a;padding:0 2px;border-radius:2px;font-weight:800;">${escapeHtml(text.slice(s, e))}</mark>`;
    cursor = e;
  }
  if (cursor < text.length) out += escapeHtml(text.slice(cursor));
  return out;
}

export function PdfSmartSearchSection({
  pdfFileName,
  pages,
  ocrLang,
  ar,
  onPreview,
}: {
  pdfFileName: string;
  pages: SearchablePdfPage[];
  ocrLang: 'ara+eng' | 'ara' | 'eng';
  ar: boolean;
  onPreview: PreviewHandler;
}) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [queryText, setQueryText] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [matchMode, setMatchMode] = useState<MatchMode>('smart');
  const [sortMode, setSortMode] = useState<SortMode>('relevance');
  const [sourceNote, setSourceNote] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  const aggressive = matchMode === 'smart';

  const searchOutput = useMemo(() => {
    const q = (submittedQuery || queryText).trim();
    if (!q || pages.length === 0) {
      return { terms: [] as string[], results: [] as PageSearchResult[], totalMatches: 0, elapsedMs: 0 };
    }
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const terms = extractSearchTerms(q, matchMode);
    if (!terms.length) {
      return { terms: [] as string[], results: [] as PageSearchResult[], totalMatches: 0, elapsedMs: 0 };
    }
    const normTerms = terms.map((t) => ({
      raw: t,
      norm: normalizeForSearch(t, aggressive),
    }));

    const results: PageSearchResult[] = [];
    let totalMatches = 0;

    for (const p of pages) {
      if (!p.text.trim()) continue;
      const { norm: normText, map } = buildMappedNormalized(p.text, aggressive);

      let pageMatches = 0;
      const matchedTerms: string[] = [];
      const snippetRanges: Array<{ start: number; end: number; hits: number }> = [];

      for (const nt of normTerms) {
        if (!nt.norm) continue;
        const c = countOccurrences(normText, nt.norm);
        if (c > 0) {
          pageMatches += c;
          matchedTerms.push(nt.raw);

          // Collect up to 3 snippets per term per page
          let pos = 0;
          let picked = 0;
          while (picked < 3) {
            const idx = normText.indexOf(nt.norm, pos);
            if (idx === -1) break;
            const origStart = map[idx] ?? 0;
            const origEnd = (map[idx + nt.norm.length - 1] ?? origStart) + 1;
            const ctxStart = Math.max(0, origStart - 75);
            const ctxEnd = Math.min(p.text.length, origEnd + 95);
            snippetRanges.push({ start: ctxStart, end: ctxEnd, hits: 1 });
            pos = idx + nt.norm.length;
            picked += 1;
          }
        }
      }

      if (pageMatches === 0) continue;
      if (matchMode === 'all' && matchedTerms.length < normTerms.length) continue;

      // Merge overlapping context windows cleanly
      snippetRanges.sort((a, b) => a.start - b.start);
      const merged: Array<{ start: number; end: number; hits: number }> = [];
      for (const r of snippetRanges) {
        const last = merged[merged.length - 1];
        if (last && r.start <= last.end + 15) {
          last.end = Math.max(last.end, r.end);
          last.hits += r.hits;
        } else {
          merged.push({ ...r });
        }
      }

      const snippets: SearchSnippet[] = merged.slice(0, 6).map((r) => {
        let s = p.text.slice(r.start, r.end).replace(/\s+/g, ' ').trim();
        if (r.start > 0) s = `...${s}`;
        if (r.end < p.text.length) s = `${s}...`;
        return { text: s, matchCount: r.hits };
      });

      const score = matchedTerms.length * 100 + pageMatches;
      totalMatches += pageMatches;
      results.push({
        page: p.page,
        usedOcr: p.usedOcr,
        totalMatches: pageMatches,
        matchedTerms,
        score,
        snippets,
      });
    }

    if (sortMode === 'relevance') {
      results.sort((a, b) => b.score - a.score || a.page - b.page);
    } else {
      results.sort((a, b) => a.page - b.page);
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      terms,
      results,
      totalMatches,
      elapsedMs: Math.max(1, Math.round(t1 - t0)),
    };
  }, [submittedQuery, queryText, pages, matchMode, sortMode, aggressive]);

  const handleImageQuery = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtracting(true);
    setExtractError('');
    setSourceNote('');
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker(ocrLang, 1);
      const res = await worker.recognize(file);
      const cleaned = fixArabicText((res.data.text || '').trim(), {
        fixSpaces: true,
        removeTatweel: true,
        removeDiacritics: true,
      })
        .replace(/\n+/g, ' ')
        .trim();
      if (!cleaned) {
        setExtractError(
          ar
            ? 'لم يُعثر على نص واضح في الصورة — جرّب صورة أوضح أو اكتب البحث يدوياً.'
            : 'No clear text detected in the image — try a clearer photo or type manually.'
        );
        return;
      }
      setQueryText(cleaned.slice(0, 240));
      setSubmittedQuery(cleaned.slice(0, 240));
      setSourceNote(ar ? `تم استخراج نص البحث من الصورة: "${file.name}"` : `Extracted search text from image: "${file.name}"`);
    } catch (err) {
      setExtractError((err as Error).message || (ar ? 'تعذر قراءة الصورة.' : 'Failed to read image.'));
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch {
          // ignore
        }
      }
      setExtracting(false);
      e.target.value = '';
    }
  };

  const handleFileQuery = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtracting(true);
    setExtractError('');
    setSourceNote('');
    try {
      const lower = file.name.toLowerCase();
      let rawText = '';
      if (lower.endsWith('.pdf')) {
        const extracted = await extractPdfPagesTextCached(file, 1, 5);
        rawText = extracted.map((p) => p.text).join(' ');
      } else if (lower.endsWith('.docx')) {
        const mammoth = await import('mammoth');
        const res = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        rawText = res.value || '';
      } else {
        rawText = await file.text();
      }
      const cleaned = fixArabicText(rawText, {
        fixSpaces: true,
        removeTatweel: true,
        removeDiacritics: true,
      })
        .replace(/\n+/g, ' ')
        .trim();
      if (!cleaned) {
        setExtractError(ar ? 'الملف المرفوع فارغ أو لا يحتوي على نص مقروء.' : 'Uploaded file has no readable text.');
        return;
      }
      // If a full file is uploaded, pick the first distinctive query snippet (or top keywords)
      const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 2);
      const compactQuery =
        tokens.length <= 12
          ? tokens.join(' ')
          : Array.from(
              new Set(
                tokens
                  .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
                  .filter((w) => w.length >= 3 && !QUERY_STOP_WORDS.has(normalizeForSearch(w, true)))
              )
            )
              .slice(0, 12)
              .join(' ');
      const finalQ = compactQuery || cleaned.slice(0, 180);
      setQueryText(finalQ);
      setSubmittedQuery(finalQ);
      setMatchMode(tokens.length > 12 ? 'smart' : matchMode);
      setSourceNote(
        ar
          ? `تم استخراج كلمات البحث من الملف: "${file.name}"`
          : `Extracted search terms from file: "${file.name}"`
      );
    } catch (err) {
      setExtractError((err as Error).message || (ar ? 'تعذر قراءة الملف.' : 'Failed to read file.'));
    } finally {
      setExtracting(false);
      e.target.value = '';
    }
  };

  const buildSearchTextReport = (): string => {
    const header = [
      `${ar ? 'نتائج البحث الذكي داخل PDF' : 'Smart PDF Search Results'} — Nova PDF`,
      '========================================',
      `${ar ? 'الملف' : 'File'}: ${pdfFileName}`,
      `${ar ? 'عبارة البحث' : 'Query'}: ${submittedQuery || queryText}`,
      `${ar ? 'إجمالي المطابقات' : 'Total matches'}: ${searchOutput.totalMatches} | ${ar ? 'الصفحات المطابقة' : 'Matching pages'}: ${searchOutput.results.length}`,
      '',
    ];
    for (const r of searchOutput.results) {
      header.push(`--- ${ar ? 'صفحة' : 'Page'} ${r.page} (${r.totalMatches} ${ar ? 'مطابقة' : 'matches'}) ---`);
      for (const sn of r.snippets) {
        header.push(`• ${sn.text}`);
      }
      header.push('');
    }
    return header.join('\n');
  };

  const copyText = async (txt: string, id: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore
    }
  };

  const handleExportCsv = () => {
    if (!searchOutput.results.length) return;
    const header = ['Page', 'Matches', 'MatchedTerms', 'Excerpt'].map(escapeCsvCell).join(',');
    const rows = searchOutput.results.flatMap((r) =>
      r.snippets.map((sn) =>
        [r.page, r.totalMatches, r.matchedTerms.join(' | '), sn.text]
          .map((v) => escapeCsvCell(String(v)))
          .join(',')
      )
    );
    downloadText([header, ...rows].join('\n'), `${baseName(pdfFileName)}-search.csv`, 'text/csv;charset=utf-8');
  };

  const handleExportPdf = async () => {
    if (!searchOutput.results.length) return;
    setExportingPdf(true);
    setExtractError('');
    let container: HTMLDivElement | null = null;
    const fallbackUrls: string[] = [];
    try {
      await ensureArabicFontLoaded('Cairo');
      const cardsHtml = searchOutput.results
        .slice(0, 35)
        .map(
          (r) => `
          <div style="border:1px solid #cbd5e1;border-radius:8px;padding:10px 14px;margin-bottom:10px;background:#ffffff;">
            <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding-bottom:6px;margin-bottom:8px;">
              <strong style="font-size:13.5px;color:#0f292e;">${ar ? `الصفحة ${r.page}` : `Page ${r.page}`}</strong>
              <span style="font-size:11.5px;font-weight:700;color:#0f766e;">${r.totalMatches} ${ar ? 'مطابقة' : 'matches'}</span>
            </div>
            ${r.snippets
              .map(
                (sn) =>
                  `<p style="margin:0 0 6px;font-size:12.5px;line-height:1.85;color:#1e293b;">• ${buildHighlightedHtml(sn.text, searchOutput.terms, aggressive)}</p>`
              )
              .join('')}
          </div>`
        )
        .join('');

      container = document.createElement('div');
      container.dir = ar ? 'rtl' : 'ltr';
      container.style.position = 'fixed';
      container.style.left = '-9999px';
      container.style.top = '0';
      container.style.width = '794px';
      container.style.background = '#ffffff';
      container.style.padding = '40px 46px';
      container.style.boxSizing = 'border-box';
      container.style.fontFamily = 'Cairo, system-ui, sans-serif';
      container.innerHTML = `
        <div style="border-bottom:2px solid #0f766e;padding-bottom:10px;margin-bottom:14px;">
          <h1 style="margin:0;font-size:22px;font-weight:900;color:#0f292e;">${ar ? 'تقرير نتائج البحث الذكي' : 'Smart Search Report'}</h1>
          <p style="margin:5px 0 0;font-size:12.5px;color:#475569;">
            ${ar ? 'الملف:' : 'File:'} <span dir="auto">${escapeHtml(pdfFileName)}</span> ·
            ${ar ? 'البحث:' : 'Query:'} <strong>${escapeHtml(submittedQuery || queryText)}</strong> ·
            ${searchOutput.totalMatches} ${ar ? 'مطابقة في' : 'matches across'} ${searchOutput.results.length} ${ar ? 'صفحة' : 'pages'}
          </p>
        </div>
        ${cardsHtml}
      `;
      document.body.appendChild(container);
      const canvas = await safeHtml2Canvas(container, {
        scale: 1.8,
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
        fitSinglePageRatio: 1.25,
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
        fallbackUrls.push(URL.createObjectURL(new Blob([copyB], { type: 'image/jpeg' })));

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

      pdf.setFontSize(8.5);
      pdf.setTextColor(100, 116, 139);
      for (let p = 1; p <= outPages; p++) {
        pdf.setPage(p);
        pdf.text(`${p} / ${outPages}`, pageW / 2, pageH - 4.5, { align: 'center' });
      }
      const bytes = new Uint8Array(pdf.output('arraybuffer'));
      onPreview({
        kind: 'pdf',
        bytes,
        filename: `${baseName(pdfFileName)}-search-results.pdf`,
        mime: 'application/pdf',
        originalPages: outPages,
        fallbackPages: fallbackUrls,
      });
    } catch (err) {
      fallbackUrls.forEach((u) => URL.revokeObjectURL(u));
      setExtractError((err as Error).message || (ar ? 'تعذر إنشاء تقرير البحث.' : 'Failed to export search PDF.'));
    } finally {
      if (container && container.parentNode) container.parentNode.removeChild(container);
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleImageQuery(e)}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.csv,.pdf,.docx,text/plain,application/pdf"
        className="hidden"
        onChange={(e) => void handleFileQuery(e)}
      />

      {/* Search Input Card */}
      <div className="rounded-xl border border-[#e0e9e7] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619] p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              dir="auto"
              value={queryText}
              onChange={(e) => {
                setQueryText(e.target.value);
                setSubmittedQuery(e.target.value);
              }}
              placeholder={
                ar
                  ? 'اكتب كلمة أو جملة أو عدة كلمات للبحث داخل الملف...'
                  : 'Type a word, phrase, or multiple keywords to search...'
              }
              className="nova-input ps-9 pe-9 text-sm min-h-[42px]"
            />
            {queryText && (
              <button
                type="button"
                aria-label={ar ? 'مسح البحث' : 'Clear search'}
                onClick={() => {
                  setQueryText('');
                  setSubmittedQuery('');
                  setSourceNote('');
                  setExtractError('');
                }}
                className="p-1.5 text-slate-400 hover:text-rose-600 absolute top-1/2 -translate-y-1/2 end-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={extracting}
              onClick={() => imageInputRef.current?.click()}
              className="nova-btn-secondary text-xs min-h-[42px] px-3 whitespace-nowrap flex-1 sm:flex-initial"
            >
              {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
              <span>{ar ? 'بحث بصورة' : 'Image'}</span>
            </button>
            <button
              type="button"
              disabled={extracting}
              onClick={() => fileInputRef.current?.click()}
              className="nova-btn-secondary text-xs min-h-[42px] px-3 whitespace-nowrap flex-1 sm:flex-initial"
            >
              <Upload className="w-4 h-4" />
              <span>{ar ? 'بحث بملف' : 'File'}</span>
            </button>
          </div>
        </div>

        {/* Mode & Sort */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {([
              ['smart', ar ? 'بحث ذكي (يتجاهل التشكيل والهمزات)' : 'Smart Arabic/fuzzy'],
              ['exact', ar ? 'العبارة كما هي' : 'Exact phrase'],
              ['all', ar ? 'جميع الكلمات معاً' : 'All terms'],
            ] as Array<[MatchMode, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMatchMode(id)}
                className={`min-h-[34px] px-3 rounded-lg font-bold border cursor-pointer ${
                  matchMode === id
                    ? 'bg-[#0f766e] text-white border-[#0f766e]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="nova-input py-1.5 text-xs font-bold w-auto"
          >
            <option value="relevance">{ar ? 'الترتيب: الأكثر تطابقاً' : 'Sort: Most relevant'}</option>
            <option value="page">{ar ? 'الترتيب: رقم الصفحة' : 'Sort: Page order'}</option>
          </select>
        </div>

        {sourceNote && (
          <p className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">{sourceNote}</p>
        )}
        {extractError && (
          <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{extractError}</p>
        )}
      </div>

      {/* Results Header & Export */}
      {searchOutput.terms.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#213136]">
          <p className="text-xs sm:text-sm font-bold text-[#0f1f24] dark:text-white tabular-nums">
            {searchOutput.results.length > 0 ? (
              <>
                {ar ? 'وُجد' : 'Found'}{' '}
                <span className="text-[#0f766e] dark:text-[#2dd4bf]">
                  {searchOutput.totalMatches.toLocaleString()} {ar ? 'مطابقة' : 'matches'}
                </span>{' '}
                {ar ? 'في' : 'across'} {searchOutput.results.length} {ar ? 'صفحة' : 'pages'} ·{' '}
                <span className="text-slate-500 text-xs font-semibold">
                  <span dir="ltr">{searchOutput.elapsedMs} ms</span>
                </span>
              </>
            ) : (
              <span className="text-amber-700 dark:text-amber-300">
                {ar ? 'لا توجد مطابقات لهذه العبارة داخل الملف.' : 'No matches found in this document.'}
              </span>
            )}
          </p>

          {searchOutput.results.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copyText(buildSearchTextReport(), 'all-search')}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#f8fbfa] dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedId === 'all-search' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'all-search' ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ الكل' : 'Copy all')}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadText(buildSearchTextReport(), `${baseName(pdfFileName)}-search.txt`)}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#f8fbfa] dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>TXT</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#f8fbfa] dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleExportPdf()}
                className="min-h-[34px] px-3 rounded-lg bg-[#0f766e] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FilePlus2 className="w-3.5 h-3.5" />}
                <span>{ar ? 'تقرير PDF' : 'PDF'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Organized Results List */}
      {searchOutput.results.length > 0 && (
        <div className="space-y-3 max-h-[540px] overflow-y-auto pe-1">
          {searchOutput.results.map((res) => (
            <article
              key={res.page}
              className="rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-black text-[#0f1f24] dark:text-white tabular-nums">
                    {ar ? `الصفحة ${res.page}` : `Page ${res.page}`}
                  </span>
                  <span className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">
                    {res.totalMatches} {ar ? 'مطابقة' : 'matches'}
                  </span>
                  {res.usedOcr && (
                    <span className="text-[10px] font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 px-1.5 py-0.5 rounded">
                      OCR
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      res.snippets.map((s) => s.text).join('\n\n'),
                      `p-${res.page}`
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-[#0f766e] dark:hover:text-[#2dd4bf] cursor-pointer"
                >
                  {copiedId === `p-${res.page}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === `p-${res.page}` ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ الصفحة' : 'Copy')}</span>
                </button>
              </div>
              <div className="space-y-2">
                {res.snippets.map((sn, idx) => (
                  <p
                    key={idx}
                    dir="auto"
                    className="text-xs sm:text-sm leading-7 text-slate-700 dark:text-slate-200 bg-[#f8fbfa] dark:bg-[#0e1619] rounded-lg p-2.5 border border-slate-100 dark:border-slate-800/80"
                  >
                    {renderHighlightedText(sn.text, searchOutput.terms, aggressive)}
                  </p>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}

      {!searchOutput.terms.length && (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-1">
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            {ar
              ? 'ابحث عن أي كلمة أو جملة عبر الكتابة أو رفع صورة أو ملف مرجعي'
              : 'Search any word or phrase by typing, uploading an image, or attaching a reference file'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {ar
              ? 'يتم البحث فوراً داخل جميع صفحات الملف التي تم تحليلها مع تمييز أماكن التطابق وتصدير تقرير منظم.'
              : 'Searches instantly across all analyzed pages with highlighted excerpts and organized report export.'}
          </p>
        </div>
      )}
    </div>
  );
}

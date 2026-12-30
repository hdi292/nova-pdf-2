import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let configured = false;

export function ensurePdfWorker() {
  if (configured) return;
  if (typeof window !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    configured = true;
  }
}

export function getPdfJs() {
  ensurePdfWorker();
  return pdfjsLib;
}

export interface PdfTextLine {
  y: number;
  text: string;
  items: { x: number; w?: number; text: string }[];
}

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  lines: PdfTextLine[];
}

function isPasswordException(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  return (
    e.name === 'PasswordException' ||
    /password|encrypted/i.test(String(e.message || ''))
  );
}

export async function loadPdfJsDocument(
  data: ArrayBuffer | Uint8Array,
  password?: string
) {
  const lib = getPdfJs();
  const baseBytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const maxAttempts = 3;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const copy = baseBytes.slice();
      const task = lib.getDocument({
        data: copy,
        password: password || undefined,
        useSystemFonts: true,
        disableAutoFetch: true,
        verbosity: 0,
      });
      return await task.promise;
    } catch (err) {
      lastErr = err;
      if (isPasswordException(err) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, attempt * 400));
    }
  }
  throw lastErr;
}

export async function destroyPdfJsDocument(
  doc: pdfjsLib.PDFDocumentProxy | null | undefined
): Promise<void> {
  if (!doc) return;
  try {
    await doc.cleanup();
  } catch {
    // ignore cleanup errors
  }
  const maybeDestroy = (doc as unknown as { destroy?: () => Promise<void> }).destroy;
  if (typeof maybeDestroy === 'function') {
    try {
      await maybeDestroy.call(doc);
    } catch {
      // ignore destroy errors
    }
  }
}

export async function renderPageToCanvas(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale = 2.6
): Promise<HTMLCanvasElement> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale });
  const maxDim = 4096;
  let effectiveScale = scale;
  if (baseViewport.width > maxDim || baseViewport.height > maxDim) {
    const ratio = Math.min(maxDim / baseViewport.width, maxDim / baseViewport.height);
    effectiveScale = scale * ratio;
  }
  const viewport = page.getViewport({ scale: effectiveScale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة مساحة الرسم داخل المتصفح.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas;
}

export async function renderPageGrayscaleToCanvas(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale: number,
  contrastPct: number
): Promise<HTMLCanvasElement> {
  const raw = await renderPageToCanvas(pdfDoc, pageNumber, scale);
  const out = document.createElement('canvas');
  out.width = raw.width;
  out.height = raw.height;
  const outCtx = out.getContext('2d');
  if (outCtx && typeof outCtx.filter === 'string') {
    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, out.width, out.height);
    outCtx.filter = `grayscale(100%) contrast(${contrastPct}%)`;
    outCtx.drawImage(raw, 0, 0);
    outCtx.filter = 'none';
    raw.width = 0;
    raw.height = 0;
    return out;
  }

  // Fallback integer luminance + contrast pass when ctx.filter is unavailable
  out.width = 0;
  out.height = 0;
  const ctx = raw.getContext('2d');
  if (ctx) {
    const contrastFactor = Math.max(0.5, Math.min(2.5, contrastPct / 100));
    const imgData = ctx.getImageData(0, 0, raw.width, raw.height);
    const d = imgData.data;
    for (let p = 0; p < d.length; p += 4) {
      const lum = (77 * d[p] + 150 * d[p + 1] + 29 * d[p + 2]) >> 8;
      const adj = Math.max(0, Math.min(255, ((lum - 128) * contrastFactor + 128) | 0));
      d[p] = adj;
      d[p + 1] = adj;
      d[p + 2] = adj;
    }
    ctx.putImageData(imgData, 0, 0);
  }
  return raw;
}

function normalizePdfArabicRun(str: string): string {
  // Strip invisible bidi formatting characters and BOM
  let out = str.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  // Convert Arabic Presentation Forms A & B back to standard Unicode letters
  out = out.replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]/g, (ch) => ch.normalize('NFKC'));
  // Convert Private Use Area bullet glyphs (e.g. Wingdings/Symbol) to standard bullet
  out = out.replace(/[\uE000-\uF8FF]+/g, '•');
  // Repair reversed Lam-Alef artifacts (e.g. األ -> الأ)
  out = out
    .replace(/األ/g, 'الأ')
    .replace(/اإل/g, 'الإ')
    .replace(/اآل/g, 'الآ');
  return out;
}

function isVisuallyReversedArabicToken(word: string): boolean {
  const clean = word.replace(/[^\u0621-\u064A]/g, '');
  if (clean.length < 2) return false;
  // Ta Marbuta or Alef Maksura never begin an Arabic word
  if (/^[ةى]/.test(clean)) return true;
  // Very frequent reversed short function words
  if (/^(يف|نم|ىلإ|ىلع|عم|ذه|اذ|نأ|لأ|ىتح|دعب|لبق|نكل)$/.test(clean)) return true;
  // Definite article "ال" stored visually reversed as trailing "لا"
  if (
    clean.length >= 4 &&
    clean.endsWith('لا') &&
    !/(الا|يلا|ولا|تلا|ملا|كلا|هلا|مثلا|أهلا|فضلا|أولا|فعلا|سهلا|ليلا|طويلا|قليلا|جميلا|كاملا|عاجلا)$/.test(
      clean
    )
  ) {
    return true;
  }
  return false;
}

function smartFixVisualArabicLine(line: string): string {
  const arabicTokens = line.match(/[\u0621-\u064A\u064B-\u0652]+/g) || [];
  if (arabicTokens.length < 2) return line;
  const revCount = arabicTokens.filter((w) => isVisuallyReversedArabicToken(w)).length;
  if (revCount < 2 && revCount / arabicTokens.length < 0.35) {
    return line;
  }
  return line.replace(/[\u0621-\u064A\u064B-\u0652]+/g, (token) =>
    Array.from(token).reverse().join('')
  );
}

const pdfTextCache = new Map<string, { timestamp: number; pages: ExtractedPage[] }>();

export async function extractPdfPagesTextCached(
  file: File,
  fromPage = 1,
  toPage?: number,
  onProgress?: (pct: number, current: number, total: number) => void
): Promise<ExtractedPage[]> {
  const cacheKey = `${file.name}_${file.size}_${file.lastModified}_${fromPage}_${toPage || 'all'}`;
  const cached = pdfTextCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1000) {
    if (onProgress) onProgress(100, cached.pages.length, cached.pages.length);
    return cached.pages;
  }

  const buf = await file.arrayBuffer();
  const doc = await loadPdfJsDocument(buf);
  const totalPages = doc.numPages;
  const start = Math.max(1, Math.min(fromPage, totalPages));
  const end = Math.min(totalPages, Math.max(start, toPage || totalPages));
  const targetPages: number[] = [];
  for (let p = start; p <= end; p++) targetPages.push(p);

  const results: ExtractedPage[] = [];
  let completed = 0;
  const total = targetPages.length;

  try {
    const batchSize = 5; // Parallel concurrency batching (5 pages concurrently)
    for (let i = 0; i < targetPages.length; i += batchSize) {
      const chunk = targetPages.slice(i, i + batchSize);
      const chunkPages = await Promise.all(
        chunk.map(async (pageNumber) => {
          const page = await doc.getPage(pageNumber);
          const content = await page.getTextContent();

          interface RawSpan {
            x: number;
            y: number;
            w: number;
            h: number;
            text: string;
          }

          const rawSpans: RawSpan[] = [];
          for (const raw of content.items) {
            if (!('str' in raw)) continue;
            const normText = normalizePdfArabicRun(raw.str);
            if (!normText || !normText.trim()) continue;
            const tx = raw.transform;
            const h = Math.max(
              6,
              Math.hypot(tx[0], tx[1]) || Math.hypot(tx[2], tx[3]) || 12
            );
            const x = tx[4];
            const y = tx[5];
            const w = typeof raw.width === 'number' && raw.width > 0 ? raw.width : Math.max(4, normText.length * h * 0.45);
            rawSpans.push({ x, y, w, h, text: normText });
          }

          rawSpans.sort((a, b) => b.y - a.y);
          const lineClusters: { y: number; avgH: number; spans: RawSpan[] }[] = [];
          for (const span of rawSpans) {
            const lastCluster = lineClusters[lineClusters.length - 1];
            const tol = lastCluster ? Math.max(3, Math.min(lastCluster.avgH, span.h) * 0.48) : 4;
            if (lastCluster && Math.abs(lastCluster.y - span.y) <= tol) {
              lastCluster.spans.push(span);
              lastCluster.avgH = (lastCluster.avgH + span.h) / 2;
            } else {
              lineClusters.push({ y: span.y, avgH: span.h, spans: [span] });
            }
          }

          const lines: PdfTextLine[] = lineClusters.map((cluster) => {
            const spans = cluster.spans;
            const joined = spans.map((it) => it.text).join('');
            const rtlCount = (joined.match(/[\u0590-\u08FF]/g) || []).length;
            const ltrCount = (joined.match(/[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0900-\u09FF\u4E00-\u9FFF]/g) || []).length;
            const isRtl = rtlCount > 0 && rtlCount >= ltrCount;

            const sortedRaw = [...spans].sort((a, b) =>
              isRtl ? b.x + b.w - (a.x + a.w) : a.x - b.x
            );

            const sorted: RawSpan[] = [];
            for (const cand of sortedRaw) {
              const candTrim = cand.text.trim();
              const isDupSpan = sorted.some(
                (kept) =>
                  kept.text.trim() === candTrim &&
                  Math.abs(kept.x - cand.x) <= Math.max(5, cand.h * 0.55) &&
                  Math.abs(kept.y - cand.y) <= Math.max(5, cand.h * 0.55)
              );
              if (isDupSpan) continue;
              sorted.push(cand);
            }

            let lineText = '';
            for (let k = 0; k < sorted.length; k++) {
              const curr = sorted[k];
              const currText = curr.text;
              if (k === 0) {
                lineText = currText;
                continue;
              }
              const prev = sorted[k - 1];
              const fontSize = Math.max(6, (prev.h + curr.h) / 2);
              const gap = isRtl
                ? prev.x - (curr.x + curr.w)
                : curr.x - (prev.x + prev.w);

              const hasBorderSpace = /\s$/.test(lineText) || /^\s/.test(currText);
              if (hasBorderSpace) {
                lineText = lineText.replace(/\s+$/, '') + ' ' + currText.replace(/^\s+/, '');
              } else if (gap <= fontSize * 0.22 && gap >= -fontSize * 0.6) {
                lineText += currText;
              } else {
                lineText += ' ' + currText;
              }
            }

            lineText = lineText.replace(/[ \t]+/g, ' ').trim();
            if (isRtl) {
              lineText = smartFixVisualArabicLine(lineText);
            }

            return {
              y: Math.round(cluster.y),
              items: sorted.map((it) => ({
                x: Math.round(it.x),
                w: it.w,
                text: it.text,
              })),
              text: lineText,
            };
          });

          completed++;
          if (onProgress) {
            onProgress(Math.round((completed / total) * 100), completed, total);
          }

          return {
            pageNumber,
            lines,
            text: lines.map((l) => l.text).join('\n'),
          };
        })
      );
      results.push(...chunkPages);
    }
  } finally {
    await destroyPdfJsDocument(doc);
  }

  pdfTextCache.set(cacheKey, { timestamp: Date.now(), pages: results });
  return results;
}

export async function extractPdfPagesText(
  data: ArrayBuffer | Uint8Array,
  onProgress?: (pct: number) => void
): Promise<ExtractedPage[]> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const blob = new Blob([bytes.buffer as ArrayBuffer]);
  const file = new File([blob], 'temp.pdf', { type: 'application/pdf' });
  const res = await extractPdfPagesTextCached(file, 1, undefined, (pct) => {
    if (onProgress) onProgress(pct);
  });
  return res;
}

const pageCountCache = new Map<string, number>();

export async function getPdfPageCount(file: File): Promise<number> {
  const key = `${file.name}_${file.size}_${file.lastModified}`;
  const cached = pageCountCache.get(key);
  if (cached !== undefined) return cached;

  const cachedText = pdfTextCache.get(`${key}_1_all`);
  if (cachedText && Date.now() - cachedText.timestamp < 30 * 60 * 1000 && cachedText.pages.length > 0) {
    return cachedText.pages.length;
  }

  const buf = await file.arrayBuffer();
  const doc = await loadPdfJsDocument(buf);
  try {
    const count = doc.numPages;
    if (pageCountCache.size > 100) {
      const oldest = pageCountCache.keys().next().value;
      if (oldest) pageCountCache.delete(oldest);
    }
    pageCountCache.set(key, count);
    return count;
  } finally {
    await destroyPdfJsDocument(doc);
  }
}

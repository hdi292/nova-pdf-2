import { useEffect, useMemo, useState } from 'react';
import { createWorker } from 'tesseract.js';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  Loader2,
  Monitor,
  Smartphone,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import {
  baseName,
  detectGarbledPdfText,
  downloadBlob,
  fixArabicText,
  formatBytes,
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
  type PdfTextLine,
} from '@/src/lib/pdfWorker';
import { escapeHtml } from '@/src/lib/sanitizeHtml';

type HtmlOutputMode = 'semantic' | 'hybrid' | 'images';
type ExtractMode = 'smart' | 'ocr' | 'reverse-fix';
type HtmlTheme = 'light' | 'sepia' | 'dark' | 'minimal';
type DocDir = 'auto' | 'rtl' | 'ltr';

interface ThemePalette {
  id: HtmlTheme;
  label: string;
  bg: string;
  cardBg: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  tableHead: string;
}

const THEMES: ThemePalette[] = [
  {
    id: 'light',
    label: 'فاتح أنيق',
    bg: '#f4f8f7',
    cardBg: '#ffffff',
    border: '#dce8e5',
    text: '#0f1f24',
    muted: '#4d656c',
    accent: '#0f766e',
    accentSoft: '#e6f4f2',
    tableHead: '#eef6f5',
  },
  {
    id: 'sepia',
    label: 'دافئ للقراءة',
    bg: '#f5efe6',
    cardBg: '#fffaf2',
    border: '#e5d8c5',
    text: '#2c2218',
    muted: '#6b5a47',
    accent: '#8a4b1f',
    accentSoft: '#f6eadb',
    tableHead: '#f2e6d5',
  },
  {
    id: 'dark',
    label: 'داكن مريح',
    bg: '#0c1417',
    cardBg: '#131f24',
    border: '#24363d',
    text: '#e6f0f2',
    muted: '#94aeb5',
    accent: '#2dd4bf',
    accentSoft: '#152e31',
    tableHead: '#192a30',
  },
  {
    id: 'minimal',
    label: 'أكاديمي / طباعة',
    bg: '#ffffff',
    cardBg: '#ffffff',
    border: '#cbd5e1',
    text: '#0f172a',
    muted: '#475569',
    accent: '#0f172a',
    accentSoft: '#f1f5f9',
    tableHead: '#f8fafc',
  },
];

const HTML_FONTS = [
  { id: 'Cairo', label: 'Cairo — عصري واضح', css: '"Cairo", system-ui, sans-serif', query: 'Cairo:wght@400;600;700;800' },
  { id: 'Tajawal', label: 'Tajawal — أنيق ومتوازن', css: '"Tajawal", system-ui, sans-serif', query: 'Tajawal:wght@400;500;700' },
  { id: 'Amiri', label: 'Amiri — نسخ كلاسيكي', css: '"Amiri", Georgia, serif', query: 'Amiri:wght@400;700' },
  { id: 'Almarai', label: 'Almarai — رسمي حديث', css: '"Almarai", system-ui, sans-serif', query: 'Almarai:wght@400;700;800' },
  { id: 'Scheherazade New', label: 'Scheherazade — نسخ كتابي', css: '"Scheherazade New", Georgia, serif', query: 'Scheherazade+New:wght@400;700' },
  { id: 'Noto Kufi Arabic', label: 'Noto Kufi — كوفي هندسي', css: '"Noto Kufi Arabic", system-ui, sans-serif', query: 'Noto+Kufi+Arabic:wght@400;700' },
] as const;

type SemanticBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'paragraph'; text: string };

function splitLineIntoTableCells(line: PdfTextLine, fallbackText: string): string[] | null {
  if (line.items.length >= 2) {
    const cells: string[] = [];
    let cur = line.items[0].text;
    for (let i = 1; i < line.items.length; i++) {
      const prev = line.items[i - 1];
      const it = line.items[i];
      const prevEnd = prev.x + (prev.w ?? Math.max(8, prev.text.length * 5));
      const itEnd = it.x + (it.w ?? Math.max(8, it.text.length * 5));
      const gap = Math.max(it.x - prevEnd, prev.x - itEnd);
      if (gap > 20) {
        if (cur.trim()) cells.push(cur.trim());
        cur = it.text;
      } else {
        cur += ' ' + it.text;
      }
    }
    if (cur.trim()) cells.push(cur.trim());
    if (cells.length >= 2) return cells;
  }
  const trimmed = fallbackText.trim();
  if (trimmed.includes('\t')) {
    const parts = trimmed.split('\t').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return parts;
  }
  if (trimmed.includes('|')) {
    const parts = trimmed.replace(/^\|+|\|+$/g, '').split('|').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return parts;
  }
  return null;
}

function isLikelyHeading(text: string): boolean {
  const t = text.trim();
  if (t.length < 3 || t.length > 78) return false;
  if (/[.!؟،؛,]$/.test(t)) return false;
  if (/^(?:•|\*|-|\d+[.)])\s/.test(t)) return false;
  const wordCount = t.split(/\s+/).length;
  return wordCount <= 9 && (/^(?:الباب|الفصل|المبحث|المادة|القسم|أولاً|ثانياً|ثالثاً|ملحق|تقرير|مقدمة|خاتمة|المحتويات|chapter|section)\b/i.test(t) || t.endsWith(':'));
}

function parseSemanticBlocks(
  lines: { text: string; cells: string[] | null }[],
  opts: { detectTables: boolean; mergeParagraphs: boolean }
): SemanticBlock[] {
  const blocks: SemanticBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const cur = lines[i];
    const trimmed = cur.text.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Group consecutive tabular rows into a semantic HTML <table>
    if (opts.detectTables && cur.cells && cur.cells.length >= 2) {
      const tableRows: string[][] = [];
      let j = i;
      while (j < lines.length && lines[j].cells && lines[j].cells!.length >= 2) {
        tableRows.push(lines[j].cells!);
        j += 1;
      }
      if (tableRows.length >= 2) {
        const maxCols = tableRows.reduce((m, r) => Math.max(m, r.length), 0);
        const normalized = tableRows.map((r) => [
          ...r,
          ...new Array<string>(Math.max(0, maxCols - r.length)).fill(''),
        ]);
        blocks.push({ kind: 'table', rows: normalized });
        i = j;
        continue;
      }
    }

    // Group bullet list items into <ul>
    if (/^(?:•|\*|-|–|▪)\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^(?:•|\*|-|–|▪)\s+/.test(lines[i].text.trim())) {
        items.push(lines[i].text.trim().replace(/^(?:•|\*|-|–|▪)\s+/, '').trim());
        i += 1;
      }
      blocks.push({ kind: 'list', items });
      continue;
    }

    // Heading
    if (isLikelyHeading(trimmed)) {
      blocks.push({ kind: 'heading', text: trimmed });
      i += 1;
      continue;
    }

    // Paragraph (optionally merge wrapped lines until sentence terminator or blank line)
    let para = trimmed;
    i += 1;
    if (opts.mergeParagraphs) {
      while (i < lines.length) {
        const nxt = lines[i].text.trim();
        if (!nxt) break;
        if (opts.detectTables && lines[i].cells && lines[i].cells!.length >= 2) break;
        if (/^(?:•|\*|-|–|▪)\s+/.test(nxt) || isLikelyHeading(nxt)) break;
        if (/[.!؟:؛»)"']$/.test(para)) break;
        para += ' ' + nxt;
        i += 1;
      }
    }
    blocks.push({ kind: 'paragraph', text: para });
  }

  return blocks;
}

function renderBlocksToHtml(blocks: SemanticBlock[]): string {
  return blocks
    .map((blk) => {
      if (blk.kind === 'heading') {
        return `<h3 class="sec-h">${escapeHtml(blk.text)}</h3>`;
      }
      if (blk.kind === 'list') {
        return `<ul class="sec-list">${blk.items
          .map((it) => `<li>${escapeHtml(it)}</li>`)
          .join('')}</ul>`;
      }
      if (blk.kind === 'table') {
        const [head, ...rest] = blk.rows;
        const thead = `<thead><tr>${head.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>`;
        const tbody =
          rest.length > 0
            ? `<tbody>${rest
                .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
                .join('')}</tbody>`
            : '';
        return `<div class="table-wrap"><table>${thead}${tbody}</table></div>`;
      }
      return `<p>${escapeHtml(blk.text)}</p>`;
    })
    .join('\n      ');
}

export function PdfToHtmlPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();
  const { lang, isRtl, x } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];

  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [garbledNotice, setGarbledNotice] = useState('');

  // Modes & Options
  const [outputMode, setOutputMode] = useState<HtmlOutputMode>('semantic');
  const [codeFormat, setCodeFormat] = useState<'full' | 'snippet' | 'bare'>('full');
  const [autoDownloadHtml, setAutoDownloadHtml] = useState<boolean>(false);
  const [extractMode, setExtractMode] = useState<ExtractMode>('smart');
  const [ocrLang, setOcrLang] = useState<string>(isRtl ? 'ara+eng' : 'eng');
  const [themeId, setThemeId] = useState<HtmlTheme>('light');
  const [fontId, setFontId] = useState<string>('Cairo');
  const [fontSize, setFontSize] = useState<number>(16);
  const [docDir, setDocDir] = useState<DocDir>(isRtl ? 'rtl' : 'auto');
  const [docTitle, setDocTitle] = useState('');
  const [exportName, setExportName] = useState('nova-page');

  const [includeToc, setIncludeToc] = useState(true);
  const [includeMeta, setIncludeMeta] = useState(true);
  const [detectTables, setDetectTables] = useState(true);
  const [mergeParagraphs, setMergeParagraphs] = useState(true);
  const [printBreaks, setPrintBreaks] = useState(true);
  const [imgQuality, setImgQuality] = useState<'standard' | 'high'>('high');

  // Page range
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [rangeMode, setRangeMode] = useState<'all' | 'custom'>('all');
  const [fromPage, setFromPage] = useState(1);
  const [toPage, setToPage] = useState(1);

  // Result state
  const [htmlOutput, setHtmlOutput] = useState('');
  const [wordCount, setWordCount] = useState(0);
  const [pageCountOut, setPageCountOut] = useState(0);
  const [viewTab, setViewTab] = useState<'preview' | 'code'>('code');
  const [previewWidth, setPreviewWidth] = useState<'desktop' | 'mobile'>('desktop');
  const [copiedCode, setCopiedCode] = useState(false);

  const activeTheme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];
  const activeFont = HTML_FONTS.find((ft) => ft.id === fontId) ?? HTML_FONTS[0];

  useEffect(() => {
    setDocDir(isRtl ? 'rtl' : 'auto');
  }, [isRtl]);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setPdfTotalPages(0);
    setFromPage(1);
    setToPage(1);
    setGarbledNotice('');
    setHtmlOutput('');
    const first = files[0];
    const stem = first ? baseName(first.name) : 'nova-page';
    setExportName(stem);
    setDocTitle(first ? stem : '');
    if (!first) return;
    if (first.type !== 'application/pdf' && !first.name.toLowerCase().endsWith('.pdf')) return;
    let cancelled = false;
    getPdfPageCount(first)
      .then((count) => {
        if (cancelled) return;
        setPdfTotalPages(count);
        setFromPage(1);
        setToPage(count);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [files]);

  const htmlByteSize = useMemo(
    () => (htmlOutput ? new TextEncoder().encode(htmlOutput).byteLength : 0),
    [htmlOutput]
  );

  const getCleanFilename = () => {
    const raw = exportName.trim();
    const stem = raw ? raw.replace(/\.html?$/i, '') : files[0] ? baseName(files[0].name) : 'nova-page';
    return `${stem}.html`;
  };

  const buildFullHtmlDocument = (
    pageSections: {
      pageNumber: number;
      blocksHtml?: string;
      imgDataUrl?: string;
    }[],
    resolvedDir: 'rtl' | 'ltr',
    totalWords: number
  ): string => {
    const safeTitle = escapeHtml(docTitle.trim() || (files[0] ? baseName(files[0].name) : 'Nova PDF Document'));
    const langAttr = resolvedDir === 'rtl' ? 'ar' : 'en';
    const today = new Date().toISOString().slice(0, 10);

    const tocHtml =
      includeToc && pageSections.length > 1
        ? `<nav class="toc" aria-label="${resolvedDir === 'rtl' ? 'فهرس الصفحات' : 'Pages'}">
      <div class="toc-title">${resolvedDir === 'rtl' ? 'الانتقال السريع للصفحات' : 'Quick Page Jump'}</div>
      <div class="toc-links">
        ${pageSections
          .map(
            (p) =>
              `<a href="#page-${p.pageNumber}">${resolvedDir === 'rtl' ? `صفحة ${p.pageNumber}` : `Page ${p.pageNumber}`}</a>`
          )
          .join('\n        ')}
      </div>
    </nav>`
        : '';

    const metaHtml = includeMeta
      ? `<header class="doc-header">
      <h1>${safeTitle}</h1>
      <div class="doc-meta">
        <span>${resolvedDir === 'rtl' ? `عدد الصفحات: ${pageSections.length}` : `Pages: ${pageSections.length}`}</span>
        ${totalWords > 0 ? `<span>· ${resolvedDir === 'rtl' ? `الكلمات: ${totalWords.toLocaleString('en-US')}` : `Words: ${totalWords.toLocaleString('en-US')}`}</span>` : ''}
        <span>· ${today}</span>
      </div>
    </header>`
      : '';

    const bodySections = pageSections
      .map((p) => {
        const label = resolvedDir === 'rtl' ? `صفحة ${p.pageNumber}` : `Page ${p.pageNumber}`;
        if (outputMode === 'images') {
          return `<section id="page-${p.pageNumber}" class="pdf-page image-only">
      <div class="page-label">${label}</div>
      ${p.imgDataUrl ? `<img src="${p.imgDataUrl}" alt="${label}" loading="lazy" />` : ''}
    </section>`;
        }
        if (outputMode === 'hybrid') {
          return `<section id="page-${p.pageNumber}" class="pdf-page hybrid">
      <div class="page-label">${label}</div>
      ${p.imgDataUrl ? `<img src="${p.imgDataUrl}" alt="${label}" loading="lazy" />` : ''}
      ${
        p.blocksHtml
          ? `<details class="text-layer">
        <summary>${resolvedDir === 'rtl' ? 'عرض النص القابل للنسخ والبحث لهذه الصفحة' : 'Show searchable & copyable text'}</summary>
        <div class="text-content">${p.blocksHtml}</div>
      </details>`
          : ''
      }
    </section>`;
        }
        return `<section id="page-${p.pageNumber}" class="pdf-page semantic">
      <div class="page-label">${label}</div>
      <div class="text-content">
      ${p.blocksHtml || ''}
      </div>
    </section>`;
      })
      .join('\n    ');

    if (codeFormat === 'bare') {
      const bareBody = pageSections
        .map((p) => {
          const label = resolvedDir === 'rtl' ? `صفحة ${p.pageNumber}` : `Page ${p.pageNumber}`;
          if (outputMode === 'images') {
            return `<section id="page-${p.pageNumber}">\n  <h2>${label}</h2>\n  ${p.imgDataUrl ? `<img src="${p.imgDataUrl}" alt="${label}" />` : ''}\n</section>`;
          }
          return `<section id="page-${p.pageNumber}">\n  <h2>${label}</h2>\n  ${p.blocksHtml || ''}\n</section>`;
        })
        .join('\n\n');
      return `<article dir="${resolvedDir}" lang="${langAttr}">\n<h1>${safeTitle}</h1>\n\n${bareBody}\n</article>`;
    }

    if (codeFormat === 'snippet') {
      const snippetBody = pageSections
        .map((p) => {
          const label = resolvedDir === 'rtl' ? `صفحة ${p.pageNumber}` : `Page ${p.pageNumber}`;
          if (outputMode === 'images') {
            return `<section id="page-${p.pageNumber}" class="pdf-page">\n  <h2>${label}</h2>\n  ${p.imgDataUrl ? `<img src="${p.imgDataUrl}" alt="${label}" style="max-width:100%;height:auto;" />` : ''}\n</section>`;
          }
          if (outputMode === 'hybrid') {
            return `<section id="page-${p.pageNumber}" class="pdf-page">\n  <h2>${label}</h2>\n  ${p.imgDataUrl ? `<img src="${p.imgDataUrl}" alt="${label}" style="max-width:100%;height:auto;" />` : ''}\n  ${p.blocksHtml ? `<div class="text-content">\n    ${p.blocksHtml}\n  </div>` : ''}\n</section>`;
          }
          return `<section id="page-${p.pageNumber}" class="pdf-page">\n  <h2>${label}</h2>\n  ${p.blocksHtml || ''}\n</section>`;
        })
        .join('\n\n');
      return `<div dir="${resolvedDir}" lang="${langAttr}" class="pdf-html-content">\n  <h1>${safeTitle}</h1>\n  ${snippetBody}\n</div>`;
    }

    const printRule = printBreaks
      ? `.pdf-page { page-break-after: always; break-after: page; }
      .pdf-page:last-of-type { page-break-after: auto; break-after: auto; }`
      : '';

    return `<!doctype html>
<html lang="${langAttr}" dir="${resolvedDir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=${activeFont.query}&display=swap" rel="stylesheet" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      padding: 24px 16px 48px;
      background: ${activeTheme.bg};
      color: ${activeTheme.text};
      font-family: ${activeFont.css};
      font-size: ${fontSize}px;
      line-height: 1.85;
    }
    .container { max-width: 920px; margin: 0 auto; }
    .doc-header {
      background: ${activeTheme.cardBg};
      border: 1px solid ${activeTheme.border};
      border-top: 4px solid ${activeTheme.accent};
      border-radius: 14px;
      padding: 22px 26px;
      margin-bottom: 18px;
    }
    .doc-header h1 { margin: 0 0 6px; font-size: 1.45em; font-weight: 800; line-height: 1.35; }
    .doc-meta { font-size: 0.82em; color: ${activeTheme.muted}; display: flex; flex-wrap: wrap; gap: 8px; }
    .toc {
      background: ${activeTheme.cardBg};
      border: 1px solid ${activeTheme.border};
      border-radius: 14px;
      padding: 14px 18px;
      margin-bottom: 20px;
    }
    .toc-title { font-size: 0.85em; font-weight: 700; color: ${activeTheme.accent}; margin-bottom: 8px; }
    .toc-links { display: flex; flex-wrap: wrap; gap: 6px; }
    .toc-links a {
      display: inline-block;
      padding: 4px 11px;
      border-radius: 8px;
      background: ${activeTheme.accentSoft};
      color: ${activeTheme.accent};
      text-decoration: none;
      font-size: 0.8em;
      font-weight: 700;
    }
    .toc-links a:hover { opacity: 0.82; }
    .pdf-page {
      background: ${activeTheme.cardBg};
      border: 1px solid ${activeTheme.border};
      border-radius: 14px;
      padding: 22px 24px;
      margin-bottom: 20px;
    }
    .pdf-page.image-only, .pdf-page.hybrid { padding: 14px; }
    .page-label {
      display: inline-block;
      font-size: 0.78em;
      font-weight: 800;
      color: ${activeTheme.accent};
      margin-bottom: 12px;
      border-bottom: 2px solid ${activeTheme.accentSoft};
      padding-bottom: 3px;
    }
    .pdf-page img {
      display: block;
      width: 100%;
      height: auto;
      border-radius: 8px;
      border: 1px solid ${activeTheme.border};
      background: #ffffff;
    }
    .text-layer {
      margin-top: 12px;
      border: 1px solid ${activeTheme.border};
      border-radius: 10px;
      background: ${activeTheme.bg};
      overflow: hidden;
    }
    .text-layer summary {
      cursor: pointer;
      padding: 9px 14px;
      font-size: 0.84em;
      font-weight: 700;
      color: ${activeTheme.accent};
      user-select: none;
    }
    .text-layer .text-content {
      padding: 12px 18px 16px;
      background: ${activeTheme.cardBg};
      border-top: 1px solid ${activeTheme.border};
    }
    .text-content p { margin: 0 0 12px; }
    .sec-h {
      margin: 18px 0 8px;
      font-size: 1.15em;
      font-weight: 800;
      color: ${activeTheme.accent};
    }
    .sec-list { margin: 8px 0 14px; padding-inline-start: 22px; }
    .sec-list li { margin-bottom: 5px; }
    .table-wrap { overflow-x: auto; margin: 14px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 0.9em; }
    th, td { border: 1px solid ${activeTheme.border}; padding: 8px 10px; text-align: start; }
    thead th { background: ${activeTheme.tableHead}; font-weight: 700; }
    .doc-footer { text-align: center; font-size: 0.78em; color: ${activeTheme.muted}; margin-top: 28px; }
    @media (max-width: 640px) {
      body { padding: 12px 8px 32px; font-size: ${Math.max(14, fontSize - 1)}px; }
      .pdf-page { padding: 16px 14px; }
      .doc-header { padding: 16px; }
    }
    @media print {
      body { background: #ffffff; color: #0f172a; padding: 0; }
      .toc, .text-layer summary { display: none; }
      .pdf-page { border: none; border-radius: 0; padding: 0; margin: 0 0 12px; }
      .pdf-page img { border: none; }
      ${printRule}
    }
  </style>
</head>
<body>
  <main class="container">
    ${metaHtml}
    ${tocHtml}
    ${bodySections}
    <footer class="doc-footer">${safeTitle} · ${pageSections.length} ${resolvedDir === 'rtl' ? 'صفحة' : 'pages'}</footer>
  </main>
</body>
</html>`;
  };

  const runConversion = async (overrideMode?: ExtractMode) => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    const mode = overrideMode ?? extractMode;
    if (overrideMode) setExtractMode(overrideMode);
    setLoading(true);
    setError('');
    setSuccess('');
    setGarbledNotice('');
    setProgress(5);
    setProgressLabel('');
    setViewTab('code');
    onPreview(null);

    try {
      const buf = await files[0].arrayBuffer();
      const pdfDoc = await loadPdfJsDocument(buf);
      const totalPages = pdfDoc.numPages;
      const startP = rangeMode === 'custom' ? Math.max(1, Math.min(totalPages, fromPage)) : 1;
      const endP = rangeMode === 'custom' ? Math.max(startP, Math.min(totalPages, toPage)) : totalPages;
      const pageNums = Array.from({ length: endP - startP + 1 }, (_, k) => startP + k);
      const totalOut = pageNums.length;

      const needsText = outputMode === 'semantic' || outputMode === 'hybrid';
      const needsImages = outputMode === 'images' || outputMode === 'hybrid';

      // Step 1: Extract text layer when needed
      const textByPage = new Map<number, { text: string; lines: { text: string; cells: string[] | null }[] }>();
      let autoOcrRan = false;

      if (needsText) {
        setProgressLabel('جاري تحليل النصوص والعناوين والجداول...');
        const extracted = mode === 'ocr' ? [] : await extractPdfPagesText(buf, (p) => setProgress(Math.round(p * 0.35)));
        const extractedMap = new Map(extracted.map((p) => [p.pageNumber, p]));

        const runOcrForPages = async (targetNums: number[], triggered: boolean) => {
          autoOcrRan = autoOcrRan || triggered;
          setProgressLabel(
            triggered
              ? 'تم رصد تلف في ترميز خط الملف — جاري القراءة البصرية (OCR) لإصلاح النص تلقائياً...'
              : 'جاري تهيئة محرك القراءة البصرية (OCR)...'
          );
          const worker = await createWorker(ocrLang || 'ara+eng', 1, {
            logger: (m: { status?: string; progress?: number }) => {
              if (m.status === 'recognizing text' && typeof m.progress === 'number') {
                setProgressLabel(`قراءة وتجميع النص العربي بدقة (${Math.round(m.progress * 100)}%)`);
              }
            },
          });
          try {
            for (let idx = 0; idx < targetNums.length; idx++) {
              const pNum = targetNums[idx];
              setProgressLabel(`القراءة البصرية لصفحة ${pNum} (${idx + 1} من ${targetNums.length})...`);
              const canvas = await renderPageToCanvas(pdfDoc, pNum, getAdaptiveRenderScale(targetNums.length, 2.4));
              const res = await worker.recognize(canvas);
              releaseCanvas(canvas);
              const cleaned = fixArabicText((res.data.text || '').trim(), {
                fixSpaces: true,
                fixPunctuation: true,
                removeTatweel: true,
                prettifyBullets: true,
              });
              const parsedLines = cleaned.split('\n').map((raw) => ({
                text: raw,
                cells: detectTables ? splitLineIntoTableCells({ y: 0, text: raw, items: [] }, raw) : null,
              }));
              textByPage.set(pNum, { text: cleaned, lines: parsedLines });
              setProgress(Math.round(25 + ((idx + 1) / targetNums.length) * 35));
              await yieldToMain();
            }
          } finally {
            await worker.terminate();
          }
        };

        if (mode === 'ocr') {
          await runOcrForPages(pageNums, false);
        } else {
          const brokenPages: number[] = [];
          for (const pNum of pageNums) {
            const p = extractedMap.get(pNum);
            const rawLines = p?.lines ?? [];
            const mapped = rawLines.map((ln) => {
              let t = ln.text;
              if (mode === 'reverse-fix') {
                t = t.replace(/[\u0621-\u064A\u064B-\u0652]+/g, (tok) =>
                  Array.from(tok).reverse().join('')
                );
              }
              t = fixArabicText(t, {
                fixSpaces: true,
                fixPunctuation: true,
                removeTatweel: true,
                prettifyBullets: true,
              });
              const cells = detectTables ? splitLineIntoTableCells(ln, t) : null;
              return { text: t, cells };
            });
            const combined = mapped.map((m) => m.text).join('\n');
            textByPage.set(pNum, { text: combined, lines: mapped });
            if (detectGarbledPdfText(combined).isGarbled) {
              brokenPages.push(pNum);
            }
          }

          if (mode === 'smart' && brokenPages.length > 0) {
            await runOcrForPages(brokenPages, true);
          } else if (brokenPages.length > 0) {
            setGarbledNotice(
              'تم رصد تلف في ترميز بعض الصفحات. يمكنك إعادة التحويل عبر وضع المسح البصري OCR أو اختيار الوضع الهجين المطابق للأصل.'
            );
          }
        }
      }

      // Step 2: Render crisp page images when needed
      const imgByPage = new Map<number, string>();
      if (needsImages) {
        const baseScale = imgQuality === 'high' ? 2.1 : 1.45;
        const htmlScale = getAdaptiveRenderScale(totalOut, baseScale);
        const jpegQ = imgQuality === 'high' ? 0.88 : 0.78;
        for (let idx = 0; idx < pageNums.length; idx++) {
          const pNum = pageNums[idx];
          setProgressLabel(`تصوير صفحة ${pNum} بدقة عالية (${idx + 1} من ${totalOut})...`);
          const canvas = await renderPageToCanvas(pdfDoc, pNum, htmlScale);
          imgByPage.set(pNum, canvas.toDataURL('image/jpeg', jpegQ));
          releaseCanvas(canvas);
          setProgress(Math.round((needsText ? 60 : 10) + ((idx + 1) / totalOut) * (needsText ? 38 : 88)));
          await yieldToMain();
        }
      }

      await destroyPdfJsDocument(pdfDoc);

      // Step 3: Build final HTML5 document
      let allTextJoined = '';
      const pageSections = pageNums.map((pNum) => {
        const entry = textByPage.get(pNum);
        if (entry) allTextJoined += '\n' + entry.text;
        const blocksHtml =
          entry && entry.lines.length > 0
            ? renderBlocksToHtml(
                parseSemanticBlocks(entry.lines, {
                  detectTables,
                  mergeParagraphs,
                })
              )
            : '';
        return {
          pageNumber: pNum,
          blocksHtml,
          imgDataUrl: imgByPage.get(pNum),
        };
      });

      const resolvedDir: 'rtl' | 'ltr' =
        docDir === 'rtl'
          ? 'rtl'
          : docDir === 'ltr'
          ? 'ltr'
          : /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(allTextJoined) || isRtl
          ? 'rtl'
          : 'ltr';

      const words = allTextJoined.trim() ? allTextJoined.trim().split(/\s+/).length : 0;
      const fullHtml = buildFullHtmlDocument(pageSections, resolvedDir, words);

      setHtmlOutput(fullHtml);
      setWordCount(words);
      setPageCountOut(pageSections.length);
      setProgress(100);

      if (autoOcrRan) {
        setGarbledNotice(
          'تم اكتشاف تلف أو عكس في ترميز خط بعض الصفحات، فتمت قراءتها بصرياً (OCR) تلقائياً لإخراج نص عربي سليم داخل صفحة HTML.'
        );
      }

      const filename = getCleanFilename();
      if (autoDownloadHtml) {
        downloadBlob(new Blob([fullHtml], { type: 'text/html;charset=utf-8' }), filename);
      }

      onPreview({
        kind: 'html',
        filename,
        bytes: new TextEncoder().encode(fullHtml),
        mime: 'text/html;charset=utf-8',
        originalSize: files[0].size,
        htmlContent: fullHtml,
        summaryNote: `${pageSections.length} صفحة · كود HTML`,
      });
      setSuccess(
        autoDownloadHtml
          ? `تم تحويل الملف إلى كود HTML (${pageSections.length} صفحة) وتحميل ملف ${filename} تلقائياً!`
          : `تم تحويل الملف إلى كود HTML (${pageSections.length} صفحة) بنجاح. يمكنك نسخه أو تحميله بالأسفل.`
      );
    } catch {
      setError('تعذر تحويل الملف إلى HTML.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const handleDownloadHtml = () => {
    if (!htmlOutput) return;
    downloadBlob(new Blob([htmlOutput], { type: 'text/html;charset=utf-8' }), getCleanFilename());
    setSuccess('تم تحميل ملف HTML بنجاح.');
  };

  const handleCopyCode = async () => {
    if (!htmlOutput) return;
    try {
      await navigator.clipboard.writeText(htmlOutput);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-5">
      <FileDrop
        accept="application/pdf,.pdf"
        files={files}
        onFilesChange={(next) => {
          setFiles(next);
          setError('');
          setSuccess('');
        }}
      />

      <div className="space-y-4 pt-3 border-t border-[#dce8e5] dark:border-[#213136]">
        {/* Output Mode */}
        <div>
          <label className="block text-xs font-bold mb-1.5 text-slate-700 dark:text-slate-200">
            طريقة تحويل PDF إلى كود HTML
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                id: 'semantic',
                title: 'كود HTML نظيف وحقيقي (موصى به)',
                desc: 'يحوّل النص والعناوين والقوائم والجداول إلى وسوم HTML خفيفة وجاهزة',
              },
              {
                id: 'hybrid',
                title: 'هجين: كود النص + صورة الصفحة',
                desc: 'يجمع بين كود النص القابل للنسخ وصورة الصفحة الأصلية للمطابقة البصرية',
              },
              {
                id: 'images',
                title: 'صور صفحات داخل HTML فقط',
                desc: 'يدرج كل صفحة كصورة عالية الدقة داخل وسوم HTML',
              },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setOutputMode(m.id as HtmlOutputMode)}
                className={`text-start p-3 rounded-xl border transition-colors cursor-pointer ${
                  outputMode === m.id
                    ? 'border-[#0f766e] bg-[#effaf8] dark:bg-[#122628]'
                    : 'border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] hover:border-[#0f766e]/50'
                }`}
              >
                <p className="text-xs sm:text-sm font-extrabold text-[#0f1f24] dark:text-white">
                  {m.title}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {m.desc}
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* Code Format + Auto-download toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0f766e]/25 bg-[#f2fbf9] dark:bg-[#112224] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#0f1f24] dark:text-white">
              صيغة الكود:
            </span>
            {[
              { id: 'full', label: 'ملف HTML كامل' },
              { id: 'snippet', label: 'مقتطف جاهز للصق (Body)' },
              { id: 'bare', label: 'HTML خام بدون CSS' },
            ].map((cf) => (
              <button
                key={cf.id}
                type="button"
                onClick={() => setCodeFormat(cf.id as 'full' | 'snippet' | 'bare')}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                  codeFormat === cf.id
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#213136] text-slate-700 dark:text-slate-200'
                }`}
              >
                {cf.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer">
            <input
              type="checkbox"
              checked={autoDownloadHtml}
              onChange={(e) => setAutoDownloadHtml(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>تحميل ملف HTML تلقائياً فور التحويل</span>
          </label>
        </div>

        {/* Text Extraction Mode (when text is included) */}
        {outputMode !== 'images' && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1.5 text-slate-700 dark:text-slate-200">
                وضع قراءة النص العربي
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'smart', label: 'تلقائي ذكي (يُصلح تلف الخطوط تلقائياً بـ OCR)' },
                  { id: 'ocr', label: 'مسح بصري دقيق OCR مباشرة' },
                  { id: 'reverse-fix', label: 'تصحيح عكس الأحرف' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setExtractMode(m.id as ExtractMode)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                      extractMode === m.id
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                لغة OCR:
              </span>
              {[
                { id: 'ara+eng', label: 'العربية + English' },
                { id: 'ara', label: 'العربية فقط' },
                { id: 'eng', label: 'English' },
              ].map((lg) => (
                <button
                  key={lg.id}
                  type="button"
                  onClick={() => setOcrLang(lg.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    ocrLang === lg.id
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {lg.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Page Range */}
        {pdfTotalPages > 1 && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setRangeMode('all')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                rangeMode === 'all'
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.pageRangeAll} ({pdfTotalPages})
            </button>
            <button
              type="button"
              onClick={() => setRangeMode('custom')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                rangeMode === 'custom'
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.pageRangeCustom}
            </button>
            {rangeMode === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={pdfTotalPages}
                  value={fromPage}
                  onChange={(e) => setFromPage(Math.max(1, Number(e.target.value)))}
                  className="nova-input w-20 tabular-nums"
                />
                <span className="text-xs text-slate-500">→</span>
                <input
                  type="number"
                  min={1}
                  max={pdfTotalPages}
                  value={toPage}
                  onChange={(e) => setToPage(Math.max(1, Number(e.target.value)))}
                  className="nova-input w-20 tabular-nums"
                />
              </div>
            )}
          </div>
        )}

        {/* Design & Formatting Panel */}
        <div className="rounded-2xl border border-[#dce8e5] dark:border-[#213136] bg-[#f4f8f7] dark:bg-[#0e1619] p-3.5 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                مظهر الصفحة
              </label>
              <select
                value={themeId}
                onChange={(e) => setThemeId(e.target.value as HtmlTheme)}
                className="nova-input py-1.5 min-h-[36px] text-xs"
              >
                {THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                الخط العربي
              </label>
              <select
                value={fontId}
                onChange={(e) => setFontId(e.target.value)}
                className="nova-input py-1.5 min-h-[36px] text-xs"
              >
                {HTML_FONTS.map((ft) => (
                  <option key={ft.id} value={ft.id}>
                    {ft.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                الاتجاه
              </label>
              <select
                value={docDir}
                onChange={(e) => setDocDir(e.target.value as DocDir)}
                className="nova-input py-1.5 min-h-[36px] text-xs"
              >
                <option value="rtl">عربي (من اليمين لليسار)</option>
                <option value="auto">تلقائي حسب المحتوى</option>
                <option value="ltr">إنجليزي (من اليسار لليمين)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1 tabular-nums text-slate-600 dark:text-slate-300">
                حجم الخط: {fontSize}px
              </label>
              <input
                type="range"
                min={14}
                max={22}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full accent-[#0f766e] mt-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                عنوان صفحة HTML
              </label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="عنوان المستند..."
                className="nova-input py-1.5 min-h-[36px] text-xs"
              />
            </div>
            {outputMode !== 'semantic' && (
              <div>
                <label className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                  جودة صور الصفحات
                </label>
                <select
                  value={imgQuality}
                  onChange={(e) => setImgQuality(e.target.value as 'standard' | 'high')}
                  className="nova-input py-1.5 min-h-[36px] text-xs"
                >
                  <option value="high">عالية جداً (موصى بها)</option>
                  <option value="standard">متوسطة (حجم ملف أصغر)</option>
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2 text-xs sm:text-sm pt-2 border-t border-[#dce8e5] dark:border-[#213136]">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={includeToc}
                onChange={(e) => setIncludeToc(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>فهرس تنقل سريع بين الصفحات</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={includeMeta}
                onChange={(e) => setIncludeMeta(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>إظهار عنوان ومعلومات المستند</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={printBreaks}
                onChange={(e) => setPrintBreaks(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>فواصل صفحات جاهزة للطباعة</span>
            </label>
            {outputMode !== 'images' && (
              <>
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectTables}
                    onChange={(e) => setDetectTables(e.target.checked)}
                    className="accent-[#0f766e]"
                  />
                  <span>كشف الجداول وتحويلها إلى HTML table</span>
                </label>
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mergeParagraphs}
                    onChange={(e) => setMergeParagraphs(e.target.checked)}
                    className="accent-[#0f766e]"
                  />
                  <span>دمج الأسطر المقطوعة في فقرات مرتبة</span>
                </label>
              </>
            )}
          </div>
        </div>
      </div>

      {loading && <ProgressBar value={progress} label={progressLabel} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0}
        onClick={() => runConversion()}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        <span>{x.startPreview}</span>
      </button>

      {/* Live Preview & Code Workspace */}
      {htmlOutput && (
        <div className="space-y-4 pt-5 border-t border-[#dce8e5] dark:border-[#213136]">
          {garbledNotice && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
                <AlertTriangle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{garbledNotice}</span>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => runConversion('ocr')}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#0f766e] hover:bg-[#0d655e] text-white text-xs font-bold shrink-0 cursor-pointer whitespace-nowrap"
              >
                إعادة المسح عبر OCR
              </button>
            </div>
          )}

          {/* Stats Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-[#f4f8f7] dark:bg-[#0e1619] px-3 py-2 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">الصفحات</p>
              <p className="text-sm font-extrabold text-[#0f1f24] dark:text-white tabular-nums">{pageCountOut}</p>
            </div>
            <div className="rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-[#f4f8f7] dark:bg-[#0e1619] px-3 py-2 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">الكلمات</p>
              <p className="text-sm font-extrabold text-[#0f1f24] dark:text-white tabular-nums">{wordCount.toLocaleString('en-US')}</p>
            </div>
            <div className="rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-[#f4f8f7] dark:bg-[#0e1619] px-3 py-2 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">حجم الملف</p>
              <p dir="ltr" className="text-sm font-extrabold text-[#0f1f24] dark:text-white tabular-nums">
                {formatBytes(htmlByteSize)}
              </p>
            </div>
          </div>

          {/* Primary Download & Copy Bar */}
          <div className="rounded-2xl border border-[#0f766e]/30 bg-[#f2fbf9] dark:bg-[#112224] p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold text-[#0f1f24] dark:text-white">
                  تحميل ومشاركة صفحة HTML
                </span>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto sm:min-w-[240px]">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                  اسم الملف:
                </label>
                <input
                  type="text"
                  value={exportName}
                  onChange={(e) => setExportName(e.target.value)}
                  className="nova-input py-1.5 min-h-[34px] text-xs flex-1"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadHtml}
                className="nova-btn-primary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تحميل ملف HTML (.html)</span>
              </button>
              <button
                type="button"
                onClick={handleCopyCode}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copiedCode ? 'تم نسخ الكود' : 'نسخ كود HTML'}</span>
              </button>
            </div>
          </div>

          {/* Preview / Source Code Toggle + Viewport Switch */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-[#dce8e5] dark:border-[#213136] overflow-hidden bg-white dark:bg-[#131d20]">
              <button
                type="button"
                onClick={() => setViewTab('code')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold cursor-pointer ${
                  viewTab === 'code' ? 'bg-[#0f766e] text-white' : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>كود HTML</span>
              </button>
              <button
                type="button"
                onClick={() => setViewTab('preview')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold cursor-pointer ${
                  viewTab === 'preview' ? 'bg-[#0f766e] text-white' : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>معاينة الصفحة</span>
              </button>
            </div>

            {viewTab === 'preview' && (
              <div className="inline-flex rounded-xl border border-[#dce8e5] dark:border-[#213136] overflow-hidden bg-white dark:bg-[#131d20]">
                <button
                  type="button"
                  onClick={() => setPreviewWidth('desktop')}
                  aria-label="معاينة كمبيوتر"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    previewWidth === 'desktop' ? 'bg-[#0f766e] text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>شاشة كاملة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewWidth('mobile')}
                  aria-label="معاينة جوال"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    previewWidth === 'mobile' ? 'bg-[#0f766e] text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>جوال</span>
                </button>
              </div>
            )}
          </div>

          {viewTab === 'preview' ? (
            <div className="rounded-2xl border border-[#dce8e5] dark:border-[#213136] bg-[#e9f0ee] dark:bg-[#081012] p-2 sm:p-3 flex justify-center">
              <iframe
                title="معاينة HTML"
                sandbox=""
                srcDoc={htmlOutput}
                className={`h-[480px] rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-white transition-all ${
                  previewWidth === 'mobile' ? 'w-full max-w-[390px]' : 'w-full'
                }`}
              />
            </div>
          ) : htmlOutput.length > 200000 ? (
            <pre
              dir="ltr"
              className="rounded-2xl border border-[#213136] bg-[#0c1417] text-teal-100 p-4 text-[11px] font-mono leading-relaxed max-h-[420px] overflow-auto text-left"
            >
              {`${htmlOutput.slice(0, 40000)}\n\n<!-- ... تم اختصار العرض للسرعة لأن الملف يتضمن صوراً كبيرة — الكود الكامل (${formatBytes(htmlByteSize)}) متاح عند التحميل أو النسخ -->`}
            </pre>
          ) : (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                يمكنك تعديل كود HTML مباشرة هنا قبل نسخه أو تحميله:
              </p>
              <textarea
                dir="ltr"
                rows={16}
                value={htmlOutput}
                onChange={(e) => setHtmlOutput(e.target.value)}
                spellCheck={false}
                className="w-full rounded-2xl border border-[#213136] bg-[#0c1417] text-teal-100 p-4 text-[12px] font-mono leading-relaxed text-left resize-y outline-none focus:ring-2 focus:ring-[#2dd4bf]/50"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

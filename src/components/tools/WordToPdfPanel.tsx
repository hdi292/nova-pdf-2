import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  FileCode2,
  FileText,
  Loader2,
  Replace,
  RotateCcw,
  Sparkles,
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
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import {
  assertSafeZipArchive,
  escapeHtml,
  sanitizeHtmlFragment,
} from '@/src/lib/sanitizeHtml';
import { repairArabicBlocksViaApi } from '@/src/lib/arabicRepairClient';
import { beautifyDocumentHtml, detectSmartDocTitle } from '@/src/lib/smartDocLayout';
import { findSafeCanvasBreakY } from '@/src/lib/smartPdfPagination';

const MAX_WORD_FILE_BYTES = 80 * 1024 * 1024;
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

type DocTheme = 'teal' | 'classic' | 'warm' | 'minimal';
type DesignPreset = 'editorial' | 'academic' | 'executive' | 'botanical' | 'clean';
type DocFont = 'cairo' | 'amiri' | 'system';
type DocMargin = 'narrow' | 'normal' | 'wide';
type EditorTab = 'preview' | 'edit';

interface CleanOptions {
  repairArabic: boolean;
  stripDiacritics: boolean;
  stripBrokenGlyphs: boolean;
  removeDuplicates: boolean;
}

interface DesignPresetMeta {
  labelAr: string;
  labelEn: string;
  defaultTheme: DocTheme;
  defaultFont: DocFont;
  bannerStyle: 'gradient' | 'classic' | 'dark' | 'soft' | 'minimal';
  frameStyle: 'double' | 'hairline' | 'corner' | 'none';
}

const DESIGN_PRESETS: Record<DesignPreset, DesignPresetMeta> = {
  editorial: {
    labelAr: 'مجلة تعليمية حديثة',
    labelEn: 'Modern Editorial',
    defaultTheme: 'teal',
    defaultFont: 'cairo',
    bannerStyle: 'gradient',
    frameStyle: 'hairline',
  },
  academic: {
    labelAr: 'مذكرة دراسية / كتاب',
    labelEn: 'Study Guide / Book',
    defaultTheme: 'classic',
    defaultFont: 'amiri',
    bannerStyle: 'classic',
    frameStyle: 'double',
  },
  executive: {
    labelAr: 'تقرير رسمي أنيق',
    labelEn: 'Executive Report',
    defaultTheme: 'classic',
    defaultFont: 'cairo',
    bannerStyle: 'dark',
    frameStyle: 'corner',
  },
  botanical: {
    labelAr: 'أكاديمي دافئ',
    labelEn: 'Warm Academic',
    defaultTheme: 'warm',
    defaultFont: 'cairo',
    bannerStyle: 'soft',
    frameStyle: 'hairline',
  },
  clean: {
    labelAr: 'بسيط للطباعة (اقتصادي)',
    labelEn: 'Minimal Print',
    defaultTheme: 'minimal',
    defaultFont: 'cairo',
    bannerStyle: 'minimal',
    frameStyle: 'none',
  },
};

interface ThemeStyle {
  labelAr: string;
  labelEn: string;
  h1: string;
  h2: string;
  h3: string;
  accent: string;
  thBg: string;
  border: string;
  quoteBg: string;
}

const THEME_STYLES: Record<DocTheme, ThemeStyle> = {
  teal: {
    labelAr: 'Teal حديث',
    labelEn: 'Modern Teal',
    h1: '#0f172a',
    h2: '#0f766e',
    h3: '#115e59',
    accent: '#0f766e',
    thBg: '#f0fdfa',
    border: '#cbd5e1',
    quoteBg: '#f0fdfa',
  },
  classic: {
    labelAr: 'كلاسيكي رسمي',
    labelEn: 'Classic',
    h1: '#1e293b',
    h2: '#1e3a5f',
    h3: '#334155',
    accent: '#1e3a5f',
    thBg: '#f1f5f9',
    border: '#94a3b8',
    quoteBg: '#f8fafc',
  },
  warm: {
    labelAr: 'دافئ أكاديمي',
    labelEn: 'Warm Academic',
    h1: '#292524',
    h2: '#9a3412',
    h3: '#7c2d12',
    accent: '#9a3412',
    thBg: '#fff7ed',
    border: '#d6d3d1',
    quoteBg: '#fff7ed',
  },
  minimal: {
    labelAr: 'بسيط للطباعة',
    labelEn: 'Minimal Print',
    h1: '#000000',
    h2: '#111827',
    h3: '#374151',
    accent: '#111827',
    thBg: '#f3f4f6',
    border: '#9ca3af',
    quoteBg: '#f9fafb',
  },
};

const FONT_STACKS: Record<DocFont, { stack: string; loadName: string; labelAr: string; labelEn: string }> = {
  cairo: {
    stack: '"Cairo", system-ui, -apple-system, sans-serif',
    loadName: 'Cairo',
    labelAr: 'Cairo (الأوضح للجوال والطباعة)',
    labelEn: 'Cairo (Crispest Arabic)',
  },
  amiri: {
    stack: '"Amiri", "Cairo", Georgia, serif',
    loadName: 'Amiri',
    labelAr: 'Amiri (كلاسيكي للكتب)',
    labelEn: 'Amiri (Classic Book)',
  },
  system: {
    stack: 'system-ui, -apple-system, "Segoe UI", "Cairo", sans-serif',
    loadName: 'Cairo',
    labelAr: 'خط النظام القياسي',
    labelEn: 'System Sans',
  },
};

const MARGIN_PX: Record<DocMargin, { x: number; y: number; labelAr: string; labelEn: string }> = {
  narrow: { x: 34, y: 32, labelAr: 'ضيق', labelEn: 'Narrow' },
  normal: { x: 48, y: 44, labelAr: 'متوازن', labelEn: 'Balanced' },
  wide: { x: 64, y: 56, labelAr: 'واسع', labelEn: 'Wide' },
};

function cleanTextSegment(input: string, opts: CleanOptions): string {
  let out = input;
  if (opts.stripBrokenGlyphs) {
    out = out
      .replace(/[\uFFFD\u25A0-\u25FF\uE000-\uF8FF]/g, '')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  }
  if (opts.repairArabic) {
    out = fixArabicText(out, {
      fixSpaces: false,
      fixPunctuation: false,
      removeTatweel: false,
      removeDiacritics: opts.stripDiacritics,
    });
    // Additional lam-alef order fixes commonly left behind by PDF->Word converters
    out = out
      .replace(/األ/g, 'الأ')
      .replace(/اإل/g, 'الإ')
      .replace(/اآل/g, 'الآ')
      .replace(/\bاال(?=[ابتثجحخدذرزسشصضطظعغفقكلمنهوىي])/g, 'الا');
  } else if (opts.stripDiacritics) {
    out = out.replace(/[\u064B-\u065F\u0670]/g, '');
  }
  return out;
}

function cleanDocxHtml(rawHtml: string, opts: CleanOptions): string {
  const safe = sanitizeHtmlFragment(rawHtml);
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div id="root">${safe}</div>`, 'text/html');
  const root = doc.getElementById('root');
  if (!root) return safe;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    if (node.nodeValue) {
      node.nodeValue = cleanTextSegment(node.nodeValue, opts);
    }
    node = walker.nextNode();
  }

  if (opts.removeDuplicates) {
    const blocks = Array.from(root.querySelectorAll('p, li, h1, h2, h3, h4'));
    let prevNorm = '';
    for (const el of blocks) {
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt) {
        el.remove();
        continue;
      }
      // Collapse consecutive duplicate blocks with same text
      const norm = txt.replace(/[\u064B-\u065F\u0670]/g, '').toLowerCase();
      if (norm.length >= 4 && norm === prevNorm && !el.querySelector('img')) {
        el.remove();
        continue;
      }
      prevNorm = norm;
    }
  }

  return sanitizeHtmlFragment(root.innerHTML);
}

function extractPlainTextFromHtml(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div id="r">${html}</div>`, 'text/html');
  const root = doc.getElementById('r');
  if (!root) return '';
  const blocks = Array.from(root.querySelectorAll('h1,h2,h3,h4,p,li,tr,blockquote'));
  if (blocks.length === 0) return (root.textContent || '').trim();
  const lines: string[] = [];
  for (const b of blocks) {
    const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
    if (t) lines.push(t);
  }
  return lines.join('\n\n');
}

function simpleMarkdownToHtml(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inList = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      continue;
    }
    if (/^###\s+/.test(line)) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<h3>${escapeHtml(line.replace(/^###\s+/, ''))}</h3>`);
    } else if (/^##\s+/.test(line)) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<h2>${escapeHtml(line.replace(/^##\s+/, ''))}</h2>`);
    } else if (/^#\s+/.test(line)) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<h1>${escapeHtml(line.replace(/^#\s+/, ''))}</h1>`);
    } else if (/^[-*•]\s+/.test(line)) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${escapeHtml(line.replace(/^[-*•]\s+/, ''))}</li>`);
    } else {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<p>${escapeHtml(line)}</p>`);
    }
  }
  if (inList) out.push('</ul>');
  return out.join('\n');
}

function buildCoverBannerHtml(params: {
  title: string;
  subtitle: string;
  metaLine: string;
  dir: 'rtl' | 'ltr';
}): string {
  const { title, subtitle, metaLine, dir } = params;
  if (!title.trim()) return '';
  return `
    <header class="doc-cover-banner" dir="${dir}">
      <div class="doc-banner-top-rule" aria-hidden="true"></div>
      <div class="doc-banner-inner">
        <div class="doc-banner-kicker">${escapeHtml(subtitle)}</div>
        <h1 class="doc-banner-title">${escapeHtml(title)}</h1>
        ${metaLine ? `<div class="doc-banner-meta">${escapeHtml(metaLine)}</div>` : ''}
      </div>
      <div class="doc-banner-ornament" aria-hidden="true">
        <span></span><i class="doc-banner-diamond"></i><span></span>
      </div>
    </header>
  `;
}

function buildDocumentCss(params: {
  theme: ThemeStyle;
  preset: DesignPreset;
  fontStack: string;
  fontSize: number;
  lineHeight: number;
  dir: 'rtl' | 'ltr';
}): string {
  const { theme, preset, fontStack, fontSize, lineHeight, dir } = params;
  const isRtl = dir === 'rtl';
  const presetMeta = DESIGN_PRESETS[preset];

  const bannerBg =
    presetMeta.bannerStyle === 'gradient'
      ? `linear-gradient(135deg, ${theme.h2} 0%, ${theme.h1} 100%)`
      : presetMeta.bannerStyle === 'dark'
      ? `${theme.h1}`
      : presetMeta.bannerStyle === 'classic'
      ? `${theme.quoteBg}`
      : presetMeta.bannerStyle === 'soft'
      ? `${theme.thBg}`
      : '#ffffff';
  const bannerIsDark = presetMeta.bannerStyle === 'gradient' || presetMeta.bannerStyle === 'dark';
  const bannerText = bannerIsDark ? '#ffffff' : theme.h1;
  const bannerSub = bannerIsDark ? 'rgba(255,255,255,0.82)' : theme.h2;
  const bannerBorder = bannerIsDark ? 'none' : presetMeta.bannerStyle === 'minimal' ? `1.5px solid ${theme.h1}` : `1px solid ${theme.border}`;
  const bannerRule = bannerIsDark ? 'rgba(255,255,255,0.28)' : theme.accent;

  return `
    .nova-word-doc {
      font-family: ${fontStack};
      font-size: ${fontSize}px;
      line-height: ${lineHeight};
      color: #1e293b;
      direction: ${dir};
      text-align: ${isRtl ? 'right' : 'left'};
      overflow-wrap: break-word;
      word-break: normal;
      width: 100%;
      box-sizing: border-box;
    }
    .nova-word-doc * {
      box-sizing: border-box;
      max-width: 100%;
    }
    /* --- Decorative Page 1 Cover Banner --- */
    .nova-word-doc .doc-cover-banner {
      background: ${bannerBg};
      color: ${bannerText};
      border: ${bannerBorder};
      border-radius: ${presetMeta.bannerStyle === 'minimal' ? '4px' : '12px'};
      padding: ${presetMeta.bannerStyle === 'minimal' ? '16px 20px' : '24px 26px 20px'};
      margin: 0 0 22px;
      position: relative;
      text-align: center;
      overflow: hidden;
    }
    .nova-word-doc .doc-banner-top-rule {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: ${bannerIsDark ? '4px' : '3px'};
      background: ${bannerIsDark ? 'rgba(255,255,255,0.35)' : theme.accent};
    }
    .nova-word-doc .doc-banner-kicker {
      font-size: ${Math.max(10, Math.round(fontSize * 0.78))}px;
      font-weight: 700;
      color: ${bannerSub};
      margin-bottom: 6px;
      letter-spacing: 0.01em;
    }
    .nova-word-doc .doc-banner-title {
      font-size: ${Math.round(fontSize * 1.62)}px;
      font-weight: 800;
      line-height: 1.45;
      color: ${bannerText};
      margin: 0;
      padding: 0;
      border: none;
    }
    .nova-word-doc .doc-banner-meta {
      margin-top: 8px;
      font-size: ${Math.max(10, Math.round(fontSize * 0.76))}px;
      color: ${bannerSub};
      font-weight: 600;
      opacity: 0.92;
    }
    .nova-word-doc .doc-banner-ornament {
      margin: 12px auto 0;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      max-width: 160px;
    }
    .nova-word-doc .doc-banner-ornament span {
      flex: 1;
      height: 1px;
      background: ${bannerRule};
    }
    .nova-word-doc .doc-banner-diamond {
      display: inline-block;
      width: 6px;
      height: 6px;
      transform: rotate(45deg);
      background: ${bannerRule};
    }
    /* --- Page Marker Divider --- */
    .nova-word-doc .doc-page-divider {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 14px 0 14px;
    }
    .nova-word-doc .doc-divider-line {
      flex: 1;
      height: 1px;
      background: ${theme.border};
      opacity: 0.65;
    }
    .nova-word-doc .doc-divider-label {
      font-size: ${Math.max(10, Math.round(fontSize * 0.78))}px;
      font-weight: 700;
      color: ${theme.h2};
      white-space: nowrap;
    }
    /* --- Section & Sub Headings --- */
    .nova-word-doc h1 {
      font-size: ${Math.round(fontSize * 1.5)}px;
      font-weight: 800;
      margin: 0 0 14px;
      color: ${theme.h1};
      line-height: 1.4;
      border-bottom: 1.5px solid ${theme.accent};
      padding-bottom: 6px;
    }
    .nova-word-doc h2,
    .nova-word-doc .doc-section-title {
      font-size: ${Math.round(fontSize * 1.24)}px;
      font-weight: 800;
      margin: 22px 0 12px;
      color: ${theme.h1};
      line-height: 1.45;
      padding: 8px 14px;
      background: ${preset === 'clean' ? '#ffffff' : theme.thBg};
      border: 1px solid ${preset === 'clean' ? theme.h1 : theme.border};
      border-radius: 8px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .nova-word-doc .doc-section-mark {
      display: inline-block;
      width: 8px;
      height: 8px;
      flex-shrink: 0;
      border-radius: 2px;
      transform: rotate(45deg);
      background: ${theme.accent};
    }
    .nova-word-doc h3, .nova-word-doc h4,
    .nova-word-doc .doc-sub-title {
      font-size: ${Math.round(fontSize * 1.08)}px;
      font-weight: 800;
      margin: 16px 0 8px;
      color: ${theme.h2};
      display: inline-block;
      border-bottom: 1.5px solid ${theme.accent};
      padding-bottom: 3px;
    }
    /* --- Styled Q&A Question Cards --- */
    .nova-word-doc .doc-question {
      margin: 16px 0 8px;
      padding: 10px 14px;
      background: ${preset === 'clean' ? '#f8fafc' : theme.quoteBg};
      border: 1px solid ${theme.border};
      border-radius: 8px;
      display: flex;
      align-items: flex-start;
      gap: 10px;
      line-height: 1.55;
    }
    .nova-word-doc .doc-q-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 30px;
      height: 24px;
      padding: 0 7px;
      border-radius: 6px;
      background: ${theme.accent};
      color: #ffffff;
      font-size: ${Math.max(10, Math.round(fontSize * 0.78))}px;
      font-weight: 800;
      flex-shrink: 0;
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
    }
    .nova-word-doc .doc-q-text {
      font-weight: 800;
      color: ${theme.h1};
      font-size: ${Math.round(fontSize * 1.03)}px;
      flex: 1;
    }
    /* --- Paragraphs & Inline Key Terms --- */
    .nova-word-doc p,
    .nova-word-doc .doc-para {
      margin: 0 0 9px;
      overflow-wrap: break-word;
      color: #1e293b;
    }
    .nova-word-doc .doc-key-term {
      color: ${theme.h2};
      font-weight: 800;
    }
    .nova-word-doc .doc-quote-inline {
      color: ${theme.h3};
      font-weight: 700;
    }
    /* --- Styled Bullet & Numbered Lists --- */
    .nova-word-doc ul.doc-list,
    .nova-word-doc ol.doc-num-list {
      list-style: none;
      margin: 8px 0 14px;
      padding: 8px 14px;
      background: ${preset === 'clean' ? '#ffffff' : '#fafcfc'};
      border: 1px solid ${preset === 'clean' ? '#e2e8f0' : '#e6eeec'};
      border-radius: 8px;
    }
    .nova-word-doc ul.doc-list li,
    .nova-word-doc ol.doc-num-list li {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      margin: 0;
      padding: 5px 0;
      border-bottom: 1px dashed rgba(148, 163, 184, 0.35);
    }
    .nova-word-doc ul.doc-list li:last-child,
    .nova-word-doc ol.doc-num-list li:last-child {
      border-bottom: none;
      padding-bottom: 2px;
    }
    .nova-word-doc .doc-bullet-dot {
      width: 6px;
      height: 6px;
      border-radius: 2px;
      transform: rotate(45deg);
      background: ${theme.accent};
      flex-shrink: 0;
      margin-top: ${Math.max(8, Math.round(fontSize * 0.62))}px;
    }
    .nova-word-doc .doc-num-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 22px;
      height: 22px;
      padding: 0 5px;
      border-radius: 6px;
      background: ${theme.thBg};
      border: 1px solid ${theme.border};
      color: ${theme.h2};
      font-size: ${Math.max(10, Math.round(fontSize * 0.78))}px;
      font-weight: 800;
      flex-shrink: 0;
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
    }
    .nova-word-doc ul.doc-list-native,
    .nova-word-doc ol.doc-num-list-native {
      margin: 8px 0 12px;
      ${isRtl ? 'padding-right: 24px; padding-left: 0;' : 'padding-left: 24px; padding-right: 0;'}
    }
    .nova-word-doc ul.doc-list-native li,
    .nova-word-doc ol.doc-num-list-native li {
      margin-bottom: 5px;
    }
    /* --- Callout & Quote Boxes (All-around hairline, no thick side bar) --- */
    .nova-word-doc blockquote,
    .nova-word-doc .doc-callout {
      margin: 12px 0;
      padding: 11px 15px;
      background: ${theme.quoteBg};
      border: 1px solid ${theme.border};
      border-radius: 8px;
      color: #334155;
    }
    .nova-word-doc .doc-callout-label {
      display: block;
      font-size: ${Math.max(10, Math.round(fontSize * 0.8))}px;
      font-weight: 800;
      color: ${theme.h2};
      margin-bottom: 4px;
    }
    .nova-word-doc .doc-callout p {
      margin: 0;
    }
    /* --- Tables & Media --- */
    .nova-word-doc table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0;
      font-size: ${Math.max(11, fontSize - 2)}px;
      table-layout: fixed;
    }
    .nova-word-doc th, .nova-word-doc td {
      border: 1px solid ${theme.border};
      padding: 7px 9px;
      text-align: ${isRtl ? 'right' : 'left'};
      overflow-wrap: break-word;
      vertical-align: top;
    }
    .nova-word-doc th {
      background: ${theme.thBg};
      font-weight: 700;
      color: ${theme.h1};
    }
    .nova-word-doc img {
      max-width: 100%;
      height: auto;
      border-radius: 6px;
      margin: 10px 0;
      display: block;
    }
    .nova-word-doc a {
      color: ${theme.accent};
      text-decoration: underline;
      word-break: break-all;
    }
    .nova-word-doc strong, .nova-word-doc b {
      font-weight: 700;
    }
    .nova-word-doc em, .nova-word-doc i {
      font-style: italic;
    }
  `;
}

export function WordToPdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { lang } = useLanguage();
  const ar = lang === 'ar';
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFiles] = useState<File[]>([]);
  const [parsing, setParsing] = useState(false);
  const [rawHtml, setRawHtml] = useState('');
  const [editedHtml, setEditedHtml] = useState('');
  const [manualEdited, setManualEdited] = useState(false);
  const [garbledInfo, setGarbledInfo] = useState<{ isGarbled: boolean; reason: string }>({
    isGarbled: false,
    reason: '',
  });
  const [aiRepairing, setAiRepairing] = useState(false);
  const [aiRepaired, setAiRepaired] = useState(false);
  const [aiRepairStatus, setAiRepairStatus] = useState('');
  const [hasLegacyDoc, setHasLegacyDoc] = useState(false);

  // Repair & Cleanup options
  const [repairArabic, setRepairArabic] = useState(true);
  const [stripDiacritics, setStripDiacritics] = useState(false);
  const [stripBrokenGlyphs, setStripBrokenGlyphs] = useState(true);
  const [removeDuplicates, setRemoveDuplicates] = useState(false);

  // Layout & Typography
  const [docDir, setDocDir] = useState<'auto' | 'rtl' | 'ltr'>('auto');
  const [paperSize, setPaperSize] = useState<'a4' | 'letter'>('a4');
  const [orientation, setOrientation] = useState<'p' | 'l'>('p');
  const [designPreset, setDesignPreset] = useState<DesignPreset>('editorial');
  const [theme, setTheme] = useState<DocTheme>('teal');
  const [fontChoice, setFontChoice] = useState<DocFont>('cairo');
  const [fontSize, setFontSize] = useState(14);
  const [lineHeight, setLineHeight] = useState(1.8);
  const [marginPreset, setMarginPreset] = useState<DocMargin>('normal');
  const [headerTitle, setHeaderTitle] = useState('');
  const [includePageNumbers, setIncludePageNumbers] = useState(true);
  const [watermarkText, setWatermarkText] = useState('');

  // Beautify & Decorative touches
  const [autoFormatStructure, setAutoFormatStructure] = useState(true);
  const [showCoverBanner, setShowCoverBanner] = useState(true);
  const [showPageFrame, setShowPageFrame] = useState(true);
  const [highlightKeyTerms, setHighlightKeyTerms] = useState(true);

  // UI state
  const [activeTab, setActiveTab] = useState<EditorTab>('preview');
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const editorRef = useRef<HTMLDivElement | null>(null);
  const fallbackUrlsRef = useRef<string[]>([]);

  const clearFallbackUrls = () => {
    fallbackUrlsRef.current.forEach((u) => {
      if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
    fallbackUrlsRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearFallbackUrls();
    };
  }, []);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(
        ar
          ? `تم استلام الملف "${incoming.name}" وجاهز للتحويل.`
          : `Received "${incoming.name}" ready to convert.`
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeHtml = useMemo(() => {
    if (!rawHtml) return '';
    if (manualEdited) return editedHtml;
    return cleanDocxHtml(rawHtml, {
      repairArabic,
      stripDiacritics,
      stripBrokenGlyphs,
      removeDuplicates,
    });
  }, [rawHtml, editedHtml, manualEdited, repairArabic, stripDiacritics, stripBrokenGlyphs, removeDuplicates]);

  const plainStats = useMemo(() => {
    if (!activeHtml) return { words: 0, paragraphs: 0, tables: 0, images: 0, isRtl: ar };
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div id="s">${activeHtml}</div>`, 'text/html');
    const root = doc.getElementById('s');
    const txt = (root?.textContent || '').replace(/\s+/g, ' ').trim();
    const words = txt ? txt.split(' ').filter(Boolean).length : 0;
    const paragraphs = root ? root.querySelectorAll('p, li, h1, h2, h3, h4').length : 0;
    const tables = root ? root.querySelectorAll('table').length : 0;
    const images = root ? root.querySelectorAll('img').length : 0;
    return { words, paragraphs, tables, images, isRtl: RTL_RE.test(txt) };
  }, [activeHtml, ar]);

  const resolvedDir: 'rtl' | 'ltr' =
    docDir === 'auto' ? (plainStats.isRtl ? 'rtl' : 'ltr') : docDir;

  const styledBodyHtml = useMemo(() => {
    if (!activeHtml) return '';
    return beautifyDocumentHtml(activeHtml, {
      autoFormatStructure,
      highlightKeyTerms,
      mergeOrphanLines: true,
      isRtl: resolvedDir === 'rtl',
    });
  }, [activeHtml, autoFormatStructure, highlightKeyTerms, resolvedDir]);

  const effectiveTitle = useMemo(() => {
    if (headerTitle.trim()) return headerTitle.trim();
    const fallback = files[0] ? baseName(files[0].name) : '';
    return detectSmartDocTitle(activeHtml, fallback);
  }, [headerTitle, files, activeHtml]);

  const coverBannerHtml = useMemo(() => {
    if (!showCoverBanner || !effectiveTitle) return '';
    const subtitle =
      resolvedDir === 'rtl'
        ? DESIGN_PRESETS[designPreset].labelAr
        : DESIGN_PRESETS[designPreset].labelEn;
    const metaParts: string[] = [];
    if (plainStats.words > 0) {
      metaParts.push(`${plainStats.words.toLocaleString()} ${resolvedDir === 'rtl' ? 'كلمة' : 'words'}`);
    }
    if (plainStats.tables > 0) {
      metaParts.push(`${plainStats.tables} ${resolvedDir === 'rtl' ? 'جدول' : 'tables'}`);
    }
    const todayStr = new Intl.DateTimeFormat(resolvedDir === 'rtl' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date());
    metaParts.push(todayStr);
    return buildCoverBannerHtml({
      title: effectiveTitle,
      subtitle,
      metaLine: metaParts.join(' · '),
      dir: resolvedDir,
    });
  }, [showCoverBanner, effectiveTitle, resolvedDir, designPreset, plainStats.words, plainStats.tables]);

  const fullStyledHtml = useMemo(() => {
    if (!styledBodyHtml) return '';
    return `${coverBannerHtml}${styledBodyHtml}`;
  }, [coverBannerHtml, styledBodyHtml]);

  // Keep editable contentEditable synced when entering edit tab or resetting cleanup options
  useEffect(() => {
    if (activeTab === 'edit' && editorRef.current && editorRef.current.innerHTML !== activeHtml) {
      editorRef.current.innerHTML = activeHtml;
    }
  }, [activeTab, activeHtml]);

  // Auto-parse file on upload
  useEffect(() => {
    setError('');
    setHasLegacyDoc(false);
    setRawHtml('');
    setEditedHtml('');
    setManualEdited(false);
    setGarbledInfo({ isGarbled: false, reason: '' });
    onPreview(null);
    clearFallbackUrls();

    const file = files[0];
    if (!file) return;

    let cancelled = false;
    (async () => {
      setParsing(true);
      try {
        if (file.size > MAX_WORD_FILE_BYTES) {
          throw new Error(ar ? 'حجم الملف يتجاوز الحد الآمن (80 ميجابايت).' : 'File exceeds 80 MB safe limit.');
        }
        const lower = file.name.toLowerCase();
        let extractedHtml = '';

        if (lower.endsWith('.docx')) {
          const buf = await file.arrayBuffer();
          const zip = await JSZip.loadAsync(buf);
          assertSafeZipArchive(zip, { maxEntries: 2500, maxUncompressedBytes: 160 * 1024 * 1024 });
          const mammoth = await import('mammoth');
          const res = await mammoth.convertToHtml({ arrayBuffer: buf });
          extractedHtml = sanitizeHtmlFragment(res.value || '');
        } else if (lower.endsWith('.doc')) {
          setHasLegacyDoc(true);
          throw new Error(
            ar
              ? 'ملفات .doc القديمة (ثنائية التنسيق) لا تدعمها المتصفحات مباشرةً؛ احفظ الملف أولاً بصيغة .docx من Word أو Google Docs ثم ارفعه هنا.'
              : 'Legacy binary .doc files are not readable directly in browsers; please re-save as .docx first.'
          );
        } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          extractedHtml = sanitizeHtmlFragment(await file.text());
        } else if (lower.endsWith('.md')) {
          extractedHtml = simpleMarkdownToHtml(await file.text());
        } else {
          const txt = await file.text();
          extractedHtml = txt
            .split(/\n{2,}/)
            .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
            .join('');
        }

        if (cancelled) return;
        if (!extractedHtml.trim()) {
          extractedHtml = `<p>${escapeHtml(baseName(file.name))}</p>`;
        }

        const rawTextCheck = extractPlainTextFromHtml(extractedHtml);
        const garbled = detectGarbledPdfText(rawTextCheck);
        setRawHtml(extractedHtml);
        setEditedHtml(extractedHtml);
        setHeaderTitle(detectSmartDocTitle(extractedHtml, baseName(file.name)));
        setAiRepaired(false);
        setAiRepairStatus('');
        const isBroken = garbled.isGarbled && !garbled.isEmpty;
        setGarbledInfo({
          isGarbled: isBroken,
          reason: garbled.reason,
        });
        setActiveTab('preview');
        if (isBroken) {
          setStripDiacritics(true);
          setRemoveDuplicates(true);
          const preCleaned = cleanDocxHtml(extractedHtml, {
            repairArabic: true,
            stripDiacritics: true,
            stripBrokenGlyphs: true,
            removeDuplicates: true,
          });
          setEditedHtml(preCleaned);
          setManualEdited(true);
          // Automatically run smart Arabic restoration so broken CMap Word files come out spotless
          void runSmartArabicRestoration(preCleaned, true);
        } else {
          setSuccess(
            ar
              ? 'تمت قراءة المستند بنجاح. راجع المعاينة وعدّل التنسيق ثم اضغط «تحويل إلى PDF ومعاينة».'
              : 'Document loaded. Review preview, customize layout, then click Convert to PDF.'
          );
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : ar
              ? 'تعذر قراءة الملف. تأكد أنه بصيغة .docx صالحة.'
              : 'Failed to read document. Ensure it is a valid .docx file.'
          );
        }
      } finally {
        if (!cancelled) setParsing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  const runSmartArabicRestoration = async (sourceHtml: string, autoTriggered = false) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div id="repair-root">${sanitizeHtmlFragment(sourceHtml)}</div>`, 'text/html');
    const root = doc.getElementById('repair-root');
    if (!root) return;

    const candidates = Array.from(root.querySelectorAll('h1, h2, h3, h4, p, li, td, th, blockquote')).filter((el) => {
      const hasChildBlock = el.querySelector('h1, h2, h3, h4, p, li, table, blockquote');
      if (hasChildBlock) return false;
      return Boolean((el.textContent || '').trim());
    });

    if (candidates.length === 0) return;

    setAiRepairing(true);
    setError('');
    setAiRepairStatus(
      ar
        ? 'تم رصد حروف مكسّرة في ملف Word — جارٍ ترميم وإعادة بناء الكلمات العربية تلقائياً...'
        : 'Broken Arabic detected — automatically restoring words...'
    );

    try {
      const texts = candidates.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim());
      const repairedTexts = await repairArabicBlocksViaApi(texts, ({ done, total }) => {
        setAiRepairStatus(
          ar
            ? `جارٍ إصلاح وترميم الكلمات العربية (${done} من ${total} فقرة)...`
            : `Restoring Arabic text (${done}/${total} blocks)...`
        );
      });

      candidates.forEach((el, idx) => {
        const nextText = repairedTexts[idx];
        if (!nextText) return;
        const imgs = Array.from(el.querySelectorAll('img')).map((im) => im.cloneNode(true));
        el.textContent = nextText;
        imgs.forEach((im) => el.appendChild(im));
      });

      const finalHtml = sanitizeHtmlFragment(root.innerHTML);
      setEditedHtml(finalHtml);
      setManualEdited(true);
      setAiRepaired(true);
      setGarbledInfo({ isGarbled: false, reason: '' });
      setHeaderTitle(detectSmartDocTitle(finalHtml, files[0] ? baseName(files[0].name) : ''));
      if (editorRef.current) editorRef.current.innerHTML = finalHtml;
      setAiRepairStatus('');
      setSuccess(
        ar
          ? 'تم ترميم وإصلاح جميع الكلمات العربية المكسّرة تلقائياً! راجع المعاينة ثم اضغط «تحويل إلى PDF ومعاينة».'
          : 'All broken Arabic text has been restored cleanly! Review preview then convert to PDF.'
      );
    } catch (err) {
      setAiRepairStatus('');
      const msg =
        err instanceof Error
          ? err.message
          : ar
          ? 'تعذر الاتصال بخدمة ترميم النص العربي.'
          : 'Could not reach Arabic restoration service.';
      if (!autoTriggered) {
        setError(msg);
      } else {
        setSuccess(
          ar
            ? 'تم تطبيق التنظيف المحلي الأولي (يمكنك الضغط على «ترميم ذكي للكلمات» عند توفر الاتصال لإصلاح الكلمات التالفة كلياً).'
            : 'Applied local cleanup. Tap Smart Restore when online to fully reconstruct damaged words.'
        );
      }
    } finally {
      setAiRepairing(false);
    }
  };

  const handleResetCleanups = () => {
    setManualEdited(false);
    setEditedHtml(rawHtml);
    setSuccess(ar ? 'تمت إعادة تطبيق التنظيف التلقائي على النص الأصلي.' : 'Re-applied automatic cleanup.');
  };

  const handleFindReplace = () => {
    if (!findText) return;
    const base = activeHtml;
    const escapedFind = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div id="fr">${base}</div>`, 'text/html');
    const root = doc.getElementById('fr');
    if (!root) return;
    let count = 0;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const re = new RegExp(escapedFind, 'g');
    let n: Node | null = walker.nextNode();
    while (n) {
      if (n.nodeValue && re.test(n.nodeValue)) {
        const matches = n.nodeValue.match(re);
        count += matches ? matches.length : 0;
        n.nodeValue = n.nodeValue.replace(re, replaceText);
      }
      n = walker.nextNode();
    }
    if (count === 0) {
      setError(ar ? `لم يتم العثور على "${findText}" داخل المستند.` : `"${findText}" not found.`);
      return;
    }
    const nextHtml = sanitizeHtmlFragment(root.innerHTML);
    setManualEdited(true);
    setEditedHtml(nextHtml);
    if (editorRef.current) editorRef.current.innerHTML = nextHtml;
    setError('');
    setSuccess(
      ar ? `تم استبدال ${count} موضع بنجاح.` : `Replaced ${count} occurrence(s).`
    );
  };

  const handleCopyPlain = async () => {
    const text = extractPlainTextFromHtml(activeHtml);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(ar ? 'تعذر النسخ التلقائي.' : 'Copy failed.');
    }
  };

  const handleExportTxt = () => {
    if (!files[0] || !activeHtml) return;
    downloadText(
      extractPlainTextFromHtml(activeHtml),
      `${baseName(files[0].name)}.clean.txt`,
      'text/plain;charset=utf-8'
    );
  };

  const handleExportHtml = () => {
    if (!files[0] || !fullStyledHtml) return;
    const fontInfo = FONT_STACKS[fontChoice];
    const themeInfo = THEME_STYLES[theme];
    const css = buildDocumentCss({
      theme: themeInfo,
      preset: designPreset,
      fontStack: fontInfo.stack,
      fontSize,
      lineHeight,
      dir: resolvedDir,
    });
    const full = `<!doctype html>
<html lang="${resolvedDir === 'rtl' ? 'ar' : 'en'}" dir="${resolvedDir}">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(effectiveTitle || baseName(files[0].name))}</title>
<style>body{margin:32px auto;max-width:820px;padding:0 20px;background:#fff;}${css}</style>
</head>
<body><div class="nova-word-doc">${fullStyledHtml}</div></body>
</html>`;
    downloadText(full, `${baseName(files[0].name)}.html`, 'text/html;charset=utf-8');
  };

  const handleConvertPdf = async () => {
    const file = files[0];
    if (!file || !activeHtml.trim()) {
      setError(ar ? 'ارفع ملف Word أولاً.' : 'Upload a Word file first.');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(12);
    setProgressLabel(ar ? 'جارٍ تحميل الخطوط العربية وتجهيز الصفحات...' : 'Loading Arabic fonts & preparing layout...');
    clearFallbackUrls();

    const fontInfo = FONT_STACKS[fontChoice];
    const isLandscape = orientation === 'l';
    const widthPx =
      paperSize === 'a4'
        ? isLandscape
          ? 1122
          : 794
        : isLandscape
        ? 1056
        : 816;
    const pageHeightPx =
      paperSize === 'a4'
        ? isLandscape
          ? 794
          : 1122
        : isLandscape
        ? 816
        : 1056;

    const wrapper = document.createElement('div');
    wrapper.setAttribute('aria-hidden', 'true');
    // Match exact document width and keep overflow visible so RTL text is never clipped on mobile viewports
    wrapper.style.cssText =
      `position:fixed;top:0;left:-12000px;width:${widthPx}px;overflow:visible;opacity:1;visibility:visible;pointer-events:none;z-index:-1;`;

    try {
      await ensureArabicFontLoaded(fontInfo.loadName);
      if (fontChoice !== 'cairo') {
        await ensureArabicFontLoaded('Cairo');
      }

      const margin = MARGIN_PX[marginPreset];
      const themeInfo = THEME_STYLES[theme];
      const css = buildDocumentCss({
        theme: themeInfo,
        preset: designPreset,
        fontStack: fontInfo.stack,
        fontSize,
        lineHeight,
        dir: resolvedDir,
      });

      const headerReservePx = effectiveTitle.trim() ? 42 : 16;
      const footerReservePx = includePageNumbers ? 40 : 16;

      const stage = document.createElement('div');
      stage.setAttribute('dir', resolvedDir);
      stage.style.cssText = `
        width: ${widthPx}px;
        min-height: ${Math.max(400, pageHeightPx - headerReservePx - footerReservePx)}px;
        padding: ${margin.y}px ${margin.x}px;
        background: #ffffff;
        color: #1e293b;
        box-sizing: border-box;
        position: relative;
      `;

      const styleEl = document.createElement('style');
      styleEl.textContent = css;
      stage.appendChild(styleEl);

      const contentEl = document.createElement('div');
      contentEl.className = 'nova-word-doc';
      contentEl.innerHTML = fullStyledHtml;
      stage.appendChild(contentEl);

      wrapper.appendChild(stage);
      document.body.appendChild(wrapper);

      // Give fonts & embedded images a moment to finalize layout
      await yieldToMain();
      await yieldToMain();

      const imgs = Array.from(contentEl.querySelectorAll('img'));
      if (imgs.length > 0) {
        await Promise.allSettled(
          imgs.map(
            (img) =>
              new Promise<void>((resolve) => {
                if (img.complete) return resolve();
                img.onload = () => resolve();
                img.onerror = () => resolve();
                setTimeout(resolve, 2000);
              })
          )
        );
      }

      setProgress(35);
      setProgressLabel(ar ? 'جارٍ تصوير المستند بدقة عالية...' : 'Rendering document at high resolution...');

      // Collect safe vertical breakpoints using BOTH block edges AND individual text line boxes
      // so page breaks NEVER slice horizontally through the middle of Arabic letters.
      const stageRect = stage.getBoundingClientRect();
      const rawBoxes: Array<{ top: number; bottom: number }> = [];
      const blockEls = Array.from(
        contentEl.querySelectorAll(
          '.doc-cover-banner, .doc-page-divider, .doc-question, .doc-callout, .doc-section-title, .doc-sub-title, h1, h2, h3, h4, p, li, tr, blockquote, img'
        )
      );
      for (const el of blockEls) {
        const r = el.getBoundingClientRect();
        const top = r.top - stageRect.top;
        const bottom = r.bottom - stageRect.top;
        if (bottom > 10 && bottom > top) {
          rawBoxes.push({ top, bottom });
        }
      }
      // Also record every wrapped line box inside paragraphs/list items for ultra-clean breaks on tall blocks
      const textWalker = document.createTreeWalker(contentEl, NodeFilter.SHOW_TEXT);
      let tNode: Node | null = textWalker.nextNode();
      const lineRange = document.createRange();
      while (tNode) {
        if (tNode.nodeValue && tNode.nodeValue.trim().length > 0) {
          try {
            lineRange.selectNodeContents(tNode);
            const rects = lineRange.getClientRects();
            for (let ri = 0; ri < rects.length; ri++) {
              const lr = rects[ri];
              if (lr.height > 2) {
                rawBoxes.push({
                  top: lr.top - stageRect.top,
                  bottom: lr.bottom - stageRect.top,
                });
              }
            }
          } catch {
            // ignore Range error on detached nodes
          }
        }
        tNode = textWalker.nextNode();
      }
      rawBoxes.sort((a, b) => a.bottom - b.bottom);

      const safeBreaksPx: number[] = [];
      for (const box of rawBoxes) {
        // Check if cutting at box.bottom + 2px would intersect any tall card/image/line box
        const cutY = box.bottom + 2;
        const cutsInside = rawBoxes.some((other) => other.top + 3 < cutY && other.bottom - 3 > cutY);
        if (!cutsInside) {
          safeBreaksPx.push(cutY);
        }
      }
      // Fallback: if strict filter dropped too many, keep block bottoms sorted
      if (safeBreaksPx.length === 0) {
        for (const box of rawBoxes) safeBreaksPx.push(box.bottom + 2);
      }

      const totalHeightCss = Math.max(1, stage.scrollHeight || stage.offsetHeight || 1000);
      const safeScale = Math.max(1.2, Math.min(2, 13000 / totalHeightCss));

      const fullCanvas = await safeHtml2Canvas(stage, {
        scale: safeScale,
        width: widthPx,
        windowWidth: widthPx,
        x: 0,
        y: 0,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      const pdf = new jsPDF({
        orientation,
        unit: 'mm',
        format: paperSize,
        compress: true,
      });

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const headerMm = effectiveTitle.trim() ? 12 : 6;
      const footerMm = includePageNumbers ? 12 : 6;
      const contentHmm = Math.max(40, pageH - headerMm - footerMm);

      const pxPerMm = fullCanvas.width / pageW;
      const maxSlicePx = Math.max(120, Math.floor(contentHmm * pxPerMm));
      const cssToCanvasScale = fullCanvas.width / widthPx;

      // Build slice ranges aligned strictly to whitespace between lines/cards
      // (with pixel-level blank-band snapping fallback and 1-page auto-fit if barely over 1 page)
      const slices: Array<{ start: number; end: number }> = [];
      const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
      if (fullCanvas.height <= maxSlicePx * 1.25) {
        slices.push({ start: 0, end: fullCanvas.height });
      } else {
        let yOffset = 0;
        while (yOffset < fullCanvas.height) {
          const idealEnd = yOffset + maxSlicePx;
          if (idealEnd >= fullCanvas.height) {
            slices.push({ start: yOffset, end: fullCanvas.height });
            break;
          }
          const minAccept = yOffset + Math.floor(maxSlicePx * 0.38);
          let chosenEnd = -1;
          for (let i = safeBreaksPx.length - 1; i >= 0; i--) {
            const bPx = Math.floor(safeBreaksPx[i] * cssToCanvasScale);
            if (bPx <= idealEnd && bPx >= minAccept) {
              chosenEnd = bPx;
              break;
            }
          }
          // Fallback / verify with actual rendered pixel whitespace scanning
          if (chosenEnd === -1 && fullCtx) {
            chosenEnd = findSafeCanvasBreakY(
              fullCtx,
              fullCanvas.width,
              fullCanvas.height,
              idealEnd,
              minAccept,
              '#ffffff'
            );
          }
          if (chosenEnd <= yOffset + 60) chosenEnd = idealEnd;
          slices.push({ start: yOffset, end: chosenEnd });
          yOffset = chosenEnd;
        }
      }

      const fallbackUrls: string[] = [];
      const wmText = watermarkText.trim();
      const frameStyle = DESIGN_PRESETS[designPreset].frameStyle;

      for (let idx = 0; idx < slices.length; idx++) {
        const { start, end } = slices[idx];
        const currH = Math.max(1, end - start);

        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = fullCanvas.width;
        pageCanvas.height = Math.round(pageH * pxPerMm);
        const ctx = pageCanvas.getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

        const topOffsetPx = Math.round(headerMm * pxPerMm);
        const maxDrawH = Math.max(1, Math.round(contentHmm * pxPerMm));
        const drawScale = currH > maxDrawH ? maxDrawH / currH : 1;
        const drawW = Math.round(fullCanvas.width * drawScale);
        const drawH = Math.round(currH * drawScale);
        const drawX = Math.round((pageCanvas.width - drawW) / 2);
        ctx.drawImage(fullCanvas, 0, start, fullCanvas.width, currH, drawX, topOffsetPx, drawW, drawH);

        // Optional watermark
        if (wmText) {
          ctx.save();
          ctx.translate(pageCanvas.width / 2, pageCanvas.height / 2);
          ctx.rotate(-Math.PI / 5);
          ctx.font = `700 ${Math.round(52 * cssToCanvasScale)}px ${fontInfo.stack}`;
          ctx.fillStyle = 'rgba(15, 118, 110, 0.06)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(wmText, 0, 0);
          ctx.restore();
        }

        // Elegant decorative outer page frame (printed crisply via native canvas)
        if (showPageFrame && frameStyle !== 'none') {
          const inset = Math.round(14 * cssToCanvasScale);
          const fw = pageCanvas.width - inset * 2;
          const fh = pageCanvas.height - inset * 2;
          ctx.save();
          if (frameStyle === 'double') {
            ctx.strokeStyle = themeInfo.border;
            ctx.lineWidth = Math.max(1, Math.round(1.4 * cssToCanvasScale));
            ctx.strokeRect(inset, inset, fw, fh);
            const inner = Math.round(5 * cssToCanvasScale);
            ctx.strokeStyle = themeInfo.accent;
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = Math.max(1, Math.round(0.9 * cssToCanvasScale));
            ctx.strokeRect(inset + inner, inset + inner, fw - inner * 2, fh - inner * 2);
          } else if (frameStyle === 'corner') {
            ctx.strokeStyle = themeInfo.accent;
            ctx.lineWidth = Math.max(1.5, Math.round(2 * cssToCanvasScale));
            const len = Math.round(22 * cssToCanvasScale);
            // Four crisp editorial corner brackets
            ctx.beginPath();
            ctx.moveTo(inset, inset + len); ctx.lineTo(inset, inset); ctx.lineTo(inset + len, inset);
            ctx.moveTo(inset + fw - len, inset); ctx.lineTo(inset + fw, inset); ctx.lineTo(inset + fw, inset + len);
            ctx.moveTo(inset, inset + fh - len); ctx.lineTo(inset, inset + fh); ctx.lineTo(inset + len, inset + fh);
            ctx.moveTo(inset + fw - len, inset + fh); ctx.lineTo(inset + fw, inset + fh); ctx.lineTo(inset + fw, inset + fh - len);
            ctx.stroke();
          } else {
            ctx.strokeStyle = themeInfo.border;
            ctx.lineWidth = Math.max(1, Math.round(1.1 * cssToCanvasScale));
            ctx.strokeRect(inset, inset, fw, fh);
          }
          ctx.restore();
        }

        // Subtle running header on pages 2+ (or page 1 if cover banner is off)
        if (effectiveTitle.trim() && (idx > 0 || !showCoverBanner)) {
          ctx.save();
          ctx.direction = resolvedDir;
          ctx.font = `700 ${Math.round(11 * cssToCanvasScale)}px ${fontInfo.stack}`;
          ctx.fillStyle = themeInfo.h2;
          ctx.textAlign = resolvedDir === 'rtl' ? 'right' : 'left';
          ctx.textBaseline = 'middle';
          const padX = Math.round(margin.x * cssToCanvasScale);
          const textX = resolvedDir === 'rtl' ? pageCanvas.width - padX : padX;
          ctx.fillText(effectiveTitle.trim(), textX, Math.round(topOffsetPx * 0.58));
          ctx.strokeStyle = themeInfo.border;
          ctx.lineWidth = Math.max(1, Math.round(cssToCanvasScale));
          ctx.beginPath();
          ctx.moveTo(padX, topOffsetPx - Math.round(4 * cssToCanvasScale));
          ctx.lineTo(pageCanvas.width - padX, topOffsetPx - Math.round(4 * cssToCanvasScale));
          ctx.stroke();
          ctx.restore();
        }

        // Clean footer hairline & centered page count
        if (includePageNumbers) {
          ctx.save();
          const padX = Math.round(margin.x * cssToCanvasScale);
          const footTopY = pageCanvas.height - Math.round(footerMm * pxPerMm);
          ctx.strokeStyle = themeInfo.border;
          ctx.lineWidth = Math.max(1, Math.round(0.8 * cssToCanvasScale));
          ctx.beginPath();
          ctx.moveTo(padX, footTopY + Math.round(4 * cssToCanvasScale));
          ctx.lineTo(pageCanvas.width - padX, footTopY + Math.round(4 * cssToCanvasScale));
          ctx.stroke();

          ctx.direction = resolvedDir;
          ctx.font = `700 ${Math.round(10.5 * cssToCanvasScale)}px "Cairo", system-ui, sans-serif`;
          ctx.fillStyle = '#475569';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const footY = pageCanvas.height - Math.round(footerMm * pxPerMm * 0.44);
          const pageLabel =
            resolvedDir === 'rtl'
              ? `صفحة ${idx + 1} من ${slices.length}`
              : `Page ${idx + 1} of ${slices.length}`;
          ctx.fillText(pageLabel, pageCanvas.width / 2, footY);
          ctx.restore();
        }

        const jpgBytes = await canvasToBytes(pageCanvas, 'image/jpeg', 0.96);
        const copy = new Uint8Array(jpgBytes.byteLength);
        copy.set(jpgBytes);
        fallbackUrls.push(URL.createObjectURL(new Blob([copy], { type: 'image/jpeg' })));
        releaseCanvas(pageCanvas);

        if (idx > 0) pdf.addPage();
        pdf.addImage(jpgBytes, 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');

        setProgress(Math.round(50 + ((idx + 1) / slices.length) * 46));
        setProgressLabel(
          ar
            ? `جارٍ تجهيز الصفحة ${idx + 1} من ${slices.length}...`
            : `Building page ${idx + 1} of ${slices.length}...`
        );
        await yieldToMain();
      }

      releaseCanvas(fullCanvas);

      const outBytes = new Uint8Array(pdf.output('arraybuffer'));
      if (outBytes.length < 100 || outBytes[0] !== 0x25 || outBytes[1] !== 0x50) {
        throw new Error(ar ? 'فشل التحقق من سلامة ملف PDF الناتج.' : 'Generated PDF bytes failed validation.');
      }

      fallbackUrlsRef.current = fallbackUrls;
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(file.name)}.pdf`,
        bytes: outBytes,
        mime: 'application/pdf',
        originalSize: file.size,
        fallbackPages: fallbackUrls,
      });
      setSuccess(
        ar
          ? `تم تحويل المستند إلى PDF بنجاح (${slices.length} صفحة) — راجع المعاينة ثم اضغط تحميل متى أردت.`
          : `Converted to PDF (${slices.length} page(s)) — preview below and download manually when ready.`
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : ar
          ? 'حدث خطأ أثناء تحويل المستند إلى PDF.'
          : 'Failed to convert document to PDF.'
      );
    } finally {
      wrapper.remove();
      setLoading(false);
      setProgressLabel('');
    }
  };

  const previewCss = useMemo(() => {
    return buildDocumentCss({
      theme: THEME_STYLES[theme],
      preset: designPreset,
      fontStack: FONT_STACKS[fontChoice].stack,
      fontSize,
      lineHeight,
      dir: resolvedDir,
    });
  }, [theme, designPreset, fontChoice, fontSize, lineHeight, resolvedDir]);

  return (
    <div className="space-y-5">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        accept=".docx,.doc,.txt,.md,.html,.htm,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        multiple={false}
      />

      {parsing && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>{ar ? 'جارٍ قراءة محتوى Word وفحص جودة الحروف العربية...' : 'Reading Word file & inspecting Arabic encoding...'}</span>
        </div>
      )}

      {hasLegacyDoc && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-200 leading-relaxed">
          {ar
            ? 'افتح الملف في برنامج Microsoft Word أو Google Docs أو LibreOffice واختر «حفظ باسم» بصيغة .docx ثم أعد رفعه هنا لتحويله بجودة كاملة.'
            : 'Open the legacy .doc file in Word, Google Docs, or LibreOffice and save as .docx, then re-upload here.'}
        </div>
      )}

      {rawHtml && !parsing && (
        <div className="space-y-4">
          {aiRepairing && (
            <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-[#99f6e4] dark:border-[#1e4a47] text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{aiRepairStatus || (ar ? 'جارٍ ترميم وإصلاح الكلمات العربية...' : 'Restoring broken Arabic text...')}</span>
            </div>
          )}

          {aiRepaired && !aiRepairing && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {ar
                    ? 'تم ترميم وإصلاح الكلمات العربية المكسّرة تلقائياً بنجاح.'
                    : 'Corrupted Arabic text was automatically restored.'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void runSmartArabicRestoration(activeHtml, false)}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-[11px] font-bold cursor-pointer"
              >
                {ar ? 'إعادة الترميم' : 'Re-run repair'}
              </button>
            </div>
          )}

          {/* Source text quality warning banner */}
          {garbledInfo.isGarbled && !aiRepairing && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2.5">
              <div className="flex items-start gap-2.5 text-amber-900 dark:text-amber-100">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div className="space-y-1 text-xs leading-relaxed">
                  <p className="font-extrabold">
                    {ar
                      ? 'تم اكتشاف حروف عربية مكسّرة أو متكررة داخل ملف Word الأصلي نفسه!'
                      : 'Corrupted or repeated Arabic glyphs detected inside the source Word file!'}
                  </p>
                  <p className="text-amber-800 dark:text-amber-200">
                    {ar
                      ? 'اضغط زر «ترميم ذكي كامل للكلمات العربية» لإعادة بناء الكلمات المكسّرة بدقة، أو عدّل أي سطر يدوياً قبل التصدير.'
                      : 'Click Smart Arabic Restore to reconstruct broken words automatically, or edit inline before exporting.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={aiRepairing}
                  onClick={() => void runSmartArabicRestoration(activeHtml, false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f766e] text-white text-[11px] font-bold hover:opacity-90 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{ar ? 'ترميم ذكي كامل للكلمات العربية' : 'Smart Arabic Restore'}</span>
                </button>
                {!stripDiacritics && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualEdited(false);
                      setStripDiacritics(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-[11px] font-bold hover:opacity-90 cursor-pointer"
                  >
                    {ar ? 'إزالة التشكيل المبعثر' : 'Strip messy diacritics'}
                  </button>
                )}
                {!removeDuplicates && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualEdited(false);
                      setRemoveDuplicates(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px] font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
                  >
                    {ar ? 'حذف السطور المكررة' : 'Remove duplicate lines'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('edit')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold hover:bg-slate-50 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{ar ? 'تعديل الكلمات يدوياً' : 'Edit text inline'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Compact stats bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[#e0e9e7] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619] text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
            <span className="inline-flex items-center gap-2">
              {garbledInfo.isGarbled ? (
                <Sparkles className="w-4 h-4 text-amber-600" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
              )}
              <span>
                {plainStats.words.toLocaleString()} {ar ? 'كلمة' : 'words'} · {plainStats.paragraphs}{' '}
                {ar ? 'فقرة' : 'blocks'}
                {plainStats.tables > 0 ? ` · ${plainStats.tables} ${ar ? 'جدول' : 'tables'}` : ''}
                {plainStats.images > 0 ? ` · ${plainStats.images} ${ar ? 'صورة' : 'images'}` : ''}
              </span>
            </span>
            <span className="text-[11px] text-[#0f766e] dark:text-[#2dd4bf]">
              {resolvedDir === 'rtl' ? (ar ? 'اتجاه عربي RTL' : 'RTL') : (ar ? 'اتجاه إنجليزي LTR' : 'LTR')}
            </span>
          </div>

          {/* Layout & Style Options */}
          <div className="p-4 rounded-xl border border-[#e0e9e7] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619] space-y-4">
            {/* Design Template Picker */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {ar ? 'قالب التصميم والتنظيم' : 'Document Design Template'}
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {(Object.keys(DESIGN_PRESETS) as DesignPreset[]).map((k) => {
                  const active = designPreset === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setDesignPreset(k);
                        setTheme(DESIGN_PRESETS[k].defaultTheme);
                        setFontChoice(DESIGN_PRESETS[k].defaultFont);
                      }}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border text-center transition-colors cursor-pointer whitespace-nowrap truncate ${
                        active
                          ? 'bg-[#0f766e] text-white border-[#0f766e]'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#0f766e]'
                      }`}
                    >
                      {ar ? DESIGN_PRESETS[k].labelAr : DESIGN_PRESETS[k].labelEn}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {ar ? 'الاتجاه' : 'Direction'}
                </span>
                <select
                  value={docDir}
                  onChange={(e) => setDocDir(e.target.value as 'auto' | 'rtl' | 'ltr')}
                  className="nova-input text-xs font-semibold min-h-[38px]"
                >
                  <option value="auto">{ar ? 'تلقائي' : 'Auto'}</option>
                  <option value="rtl">{ar ? 'عربي RTL' : 'RTL'}</option>
                  <option value="ltr">{ar ? 'إنجليزي LTR' : 'LTR'}</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {ar ? 'الورق والاتجاه' : 'Paper'}
                </span>
                <select
                  value={`${paperSize}-${orientation}`}
                  onChange={(e) => {
                    const [p, o] = e.target.value.split('-') as ['a4' | 'letter', 'p' | 'l'];
                    setPaperSize(p);
                    setOrientation(o);
                  }}
                  className="nova-input text-xs font-semibold min-h-[38px]"
                >
                  <option value="a4-p">{ar ? 'A4 عمودي' : 'A4 Portrait'}</option>
                  <option value="a4-l">{ar ? 'A4 أفقي' : 'A4 Landscape'}</option>
                  <option value="letter-p">{ar ? 'Letter عمودي' : 'Letter Portrait'}</option>
                  <option value="letter-l">{ar ? 'Letter أفقي' : 'Letter Landscape'}</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {ar ? 'لوحة الألوان' : 'Palette'}
                </span>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as DocTheme)}
                  className="nova-input text-xs font-semibold min-h-[38px]"
                >
                  {(Object.keys(THEME_STYLES) as DocTheme[]).map((k) => (
                    <option key={k} value={k}>
                      {ar ? THEME_STYLES[k].labelAr : THEME_STYLES[k].labelEn}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {ar ? 'نوع الخط' : 'Font'}
                </span>
                <select
                  value={fontChoice}
                  onChange={(e) => setFontChoice(e.target.value as DocFont)}
                  className="nova-input text-xs font-semibold min-h-[38px]"
                >
                  {(Object.keys(FONT_STACKS) as DocFont[]).map((k) => (
                    <option key={k} value={k}>
                      {ar ? FONT_STACKS[k].labelAr : FONT_STACKS[k].labelEn}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex justify-between tabular-nums">
                  <span>{ar ? 'حجم الخط' : 'Font size'}</span>
                  <span className="text-[#0f766e] dark:text-[#2dd4bf]">{fontSize}px</span>
                </span>
                <input
                  type="range"
                  min={12}
                  max={19}
                  step={1}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-[#0f766e]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {ar ? 'تباعد الأسطر' : 'Line height'}
                </span>
                <select
                  value={lineHeight}
                  onChange={(e) => setLineHeight(Number(e.target.value))}
                  className="nova-input text-xs font-semibold min-h-[38px]"
                >
                  <option value={1.5}>{ar ? '1.5 (مضغوط)' : '1.5 (Compact)'}</option>
                  <option value={1.8}>{ar ? '1.8 (مريح)' : '1.8 (Comfortable)'}</option>
                  <option value={2.1}>{ar ? '2.1 (واسع)' : '2.1 (Spacious)'}</option>
                </select>
              </label>

              <label className="block space-y-1 col-span-2 sm:col-span-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {ar ? 'الهوامش' : 'Margins'}
                </span>
                <select
                  value={marginPreset}
                  onChange={(e) => setMarginPreset(e.target.value as DocMargin)}
                  className="nova-input text-xs font-semibold min-h-[38px]"
                >
                  {(Object.keys(MARGIN_PX) as DocMargin[]).map((k) => (
                    <option key={k} value={k}>
                      {ar ? MARGIN_PX[k].labelAr : MARGIN_PX[k].labelEn}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {ar ? 'عنوان أعلى الصفحة (اختياري)' : 'Header title (optional)'}
                </span>
                <input
                  type="text"
                  value={headerTitle}
                  onChange={(e) => setHeaderTitle(e.target.value)}
                  placeholder={ar ? 'مثال: تقرير المراجعة' : 'e.g. Monthly Report'}
                  className="nova-input text-xs min-h-[38px]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {ar ? 'علامة مائية خفيفة (اختياري)' : 'Watermark text (optional)'}
                </span>
                <input
                  type="text"
                  value={watermarkText}
                  onChange={(e) => setWatermarkText(e.target.value)}
                  placeholder={ar ? 'مثال: مسودة أو نسخة للطباعة' : 'e.g. DRAFT'}
                  className="nova-input text-xs min-h-[38px]"
                />
              </label>
            </div>

            {/* Decorative Styling & Visual Enhancements */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFormatStructure}
                  onChange={(e) => setAutoFormatStructure(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'تنظيم العناوين والأسئلة والقوائم تلقائياً' : 'Auto-style headings, Q&A & lists'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCoverBanner}
                  onChange={(e) => setShowCoverBanner(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'ترويسة عنوان أنيقة بأول صفحة' : 'Styled Page 1 banner'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPageFrame}
                  onChange={(e) => setShowPageFrame(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'إطار أنيق حول كل صفحة' : 'Decorative page frame'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={highlightKeyTerms}
                  onChange={(e) => setHighlightKeyTerms(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'إبراز المصطلحات والأقواس' : 'Highlight key terms'}</span>
              </label>
            </div>

            {/* Smart Arabic Repair & Cleanup toggles */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={repairArabic}
                  onChange={(e) => {
                    setManualEdited(false);
                    setRepairArabic(e.target.checked);
                  }}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'إصلاح الحروف العربية واللام-ألف تلقائياً' : 'Auto-repair Arabic shaping'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stripDiacritics}
                  onChange={(e) => {
                    setManualEdited(false);
                    setStripDiacritics(e.target.checked);
                  }}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'إزالة التشكيل' : 'Strip diacritics'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stripBrokenGlyphs}
                  onChange={(e) => {
                    setManualEdited(false);
                    setStripBrokenGlyphs(e.target.checked);
                  }}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'حذف الرموز المكسّرة' : 'Strip broken glyphs'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeDuplicates}
                  onChange={(e) => {
                    setManualEdited(false);
                    setRemoveDuplicates(e.target.checked);
                  }}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'حذف السطور المكررة' : 'Deduplicate lines'}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePageNumbers}
                  onChange={(e) => setIncludePageNumbers(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{ar ? 'ترقيم الصفحات' : 'Page numbers'}</span>
              </label>
            </div>
          </div>

          {/* Preview vs Inline Edit Tabs */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg text-xs font-extrabold cursor-pointer ${
                    activeTab === 'preview'
                      ? 'bg-[#0f766e] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{ar ? 'معاينة المستند' : 'Preview'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('edit')}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg text-xs font-extrabold cursor-pointer ${
                    activeTab === 'edit'
                      ? 'bg-[#0f766e] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{ar ? 'تحرير وبحث واستبدال' : 'Edit & Replace'}</span>
                </button>
              </div>

              {manualEdited && (
                <button
                  type="button"
                  onClick={handleResetCleanups}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{ar ? 'استعادة التنظيف التلقائي' : 'Reset auto-cleanup'}</span>
                </button>
              )}
            </div>

            {activeTab === 'edit' && (
              <div className="p-3 rounded-xl border border-[#e0e9e7] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619] flex flex-wrap gap-2 items-center">
                <input
                  type="text"
                  value={findText}
                  onChange={(e) => setFindText(e.target.value)}
                  placeholder={ar ? 'بحث عن كلمة خاطئة...' : 'Find text...'}
                  className="nova-input text-xs min-h-[38px] flex-1 min-w-[130px]"
                />
                <input
                  type="text"
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  placeholder={ar ? 'استبدال بـ...' : 'Replace with...'}
                  className="nova-input text-xs min-h-[38px] flex-1 min-w-[130px]"
                />
                <button
                  type="button"
                  onClick={handleFindReplace}
                  className="nova-btn-secondary text-xs min-h-[38px] px-3"
                >
                  <Replace className="w-3.5 h-3.5" />
                  <span>{ar ? 'استبدال الكل' : 'Replace all'}</span>
                </button>
              </div>
            )}

            {/* Live scoped document preview / editor */}
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white text-slate-900 p-4 sm:p-6 max-h-[480px] overflow-y-auto shadow-inner">
              <style>{previewCss}</style>
              {activeTab === 'preview' ? (
                <div
                  dir={resolvedDir}
                  className="nova-word-doc"
                  // Safe: input is sanitized via sanitizeHtmlFragment; generated tags escape all text via escapeHtml
                  dangerouslySetInnerHTML={{ __html: fullStyledHtml }}
                />
              ) : (
                <div
                  ref={editorRef}
                  dir={resolvedDir}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={(e) => {
                    const next = sanitizeHtmlFragment(e.currentTarget.innerHTML);
                    setManualEdited(true);
                    setEditedHtml(next);
                  }}
                  className="nova-word-doc outline-none min-h-[220px]"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {loading && <ProgressBar value={progress} label={progressLabel} />}
      <StatusAlert error={error} success={success} />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={loading || parsing || !activeHtml}
          onClick={() => void handleConvertPdf()}
          className="nova-btn-primary w-full sm:w-auto"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          <span>{ar ? 'تحويل إلى PDF ومعاينة' : 'Convert to PDF & Preview'}</span>
        </button>

        {activeHtml && (
          <>
            <button
              type="button"
              onClick={() => void handleCopyPlain()}
              className="nova-btn-secondary text-xs min-h-[42px]"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? (ar ? 'تم النسخ' : 'Copied') : (ar ? 'نسخ النص' : 'Copy text')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportTxt}
              className="nova-btn-secondary text-xs min-h-[42px]"
            >
              <FileText className="w-4 h-4" />
              <span>{ar ? 'تصدير TXT' : 'Export TXT'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportHtml}
              className="nova-btn-secondary text-xs min-h-[42px]"
            >
              <FileCode2 className="w-4 h-4" />
              <span>{ar ? 'تصدير HTML' : 'Export HTML'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

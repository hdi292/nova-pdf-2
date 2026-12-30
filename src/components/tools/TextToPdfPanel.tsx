import { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  Bold,
  CheckSquare,
  Code,
  Eye,
  FilePlus2,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Loader2,
  PenLine,
  Quote,
  RotateCcw,
  SeparatorHorizontal,
  Strikethrough,
  Table,
  Trash2,
  Underline,
  Upload,
} from 'lucide-react';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { EmaProgressTracker, type EtaSnapshot } from '@/src/lib/etaTracker';
import {
  canvasToBytes,
  ensureArabicFontLoaded,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { escapeHtml } from '@/src/lib/sanitizeHtml';
import { computeFittedSliceRect, computeSmartCanvasSlices } from '@/src/lib/smartPdfPagination';

type ThemeId = 'teal' | 'classic' | 'warm' | 'royal' | 'minimal' | 'dark';
type PaperId = 'a4' | 'a5' | 'letter' | 'legal';
type PaperOrient = 'portrait' | 'landscape';
type MarginPreset = 'narrow' | 'normal' | 'wide';
type AlignMode = 'auto' | 'right' | 'center' | 'left' | 'justify';
type FontId = 'Cairo' | 'Amiri' | 'Tajawal' | 'Almarai' | 'Noto Kufi Arabic';

interface ThemePalette {
  id: ThemeId;
  labelAr: string;
  labelEn: string;
  bg: string;
  text: string;
  muted: string;
  accent: string;
  title: string;
  softBg: string;
  border: string;
  codeBg: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  swatch: string;
}

const THEMES: ThemePalette[] = [
  {
    id: 'teal',
    labelAr: 'فيروزي حديث',
    labelEn: 'Modern Teal',
    bg: '#ffffff',
    text: '#0f1f24',
    muted: '#4b636b',
    accent: '#0f766e',
    title: '#0f292e',
    softBg: '#f0fdfa',
    border: '#cde4e0',
    codeBg: '#f1f5f9',
    tableHeaderBg: '#0f766e',
    tableHeaderText: '#ffffff',
    swatch: '#0f766e',
  },
  {
    id: 'classic',
    labelAr: 'كلاسيكي رسمي',
    labelEn: 'Classic',
    bg: '#ffffff',
    text: '#111827',
    muted: '#4b5563',
    accent: '#1e293b',
    title: '#0f172a',
    softBg: '#f8fafc',
    border: '#cbd5e1',
    codeBg: '#f1f5f9',
    tableHeaderBg: '#1e293b',
    tableHeaderText: '#ffffff',
    swatch: '#1e293b',
  },
  {
    id: 'warm',
    labelAr: 'ورقي دافئ',
    labelEn: 'Warm Paper',
    bg: '#fffdf7',
    text: '#292524',
    muted: '#6b5e54',
    accent: '#9a3412',
    title: '#7c2d12',
    softBg: '#fef6e8',
    border: '#eadbc8',
    codeBg: '#f6efe4',
    tableHeaderBg: '#9a3412',
    tableHeaderText: '#ffffff',
    swatch: '#9a3412',
  },
  {
    id: 'royal',
    labelAr: 'أزرق ملكي',
    labelEn: 'Royal Navy',
    bg: '#ffffff',
    text: '#0f172a',
    muted: '#475569',
    accent: '#1d4ed8',
    title: '#1e3a8a',
    softBg: '#eff6ff',
    border: '#cbd9f5',
    codeBg: '#f1f5f9',
    tableHeaderBg: '#1e3a8a',
    tableHeaderText: '#ffffff',
    swatch: '#1d4ed8',
  },
  {
    id: 'minimal',
    labelAr: 'أبيض وأسود للطباعة',
    labelEn: 'Print Minimal',
    bg: '#ffffff',
    text: '#171717',
    muted: '#525252',
    accent: '#404040',
    title: '#000000',
    softBg: '#f5f5f5',
    border: '#d4d4d4',
    codeBg: '#f5f5f5',
    tableHeaderBg: '#e5e5e5',
    tableHeaderText: '#111111',
    swatch: '#525252',
  },
  {
    id: 'dark',
    labelAr: 'ليلي للشاشة',
    labelEn: 'Dark Reader',
    bg: '#0f172a',
    text: '#e2e8f0',
    muted: '#94a3b8',
    accent: '#2dd4bf',
    title: '#f8fafc',
    softBg: '#1e293b',
    border: '#334155',
    codeBg: '#1e293b',
    tableHeaderBg: '#134e4a',
    tableHeaderText: '#f0fdfa',
    swatch: '#0f172a',
  },
];

const PAPER_MM: Record<PaperId, { label: string; w: number; h: number }> = {
  a4: { label: 'A4 (210 × 297 mm)', w: 210, h: 297 },
  a5: { label: 'A5 (148 × 210 mm)', w: 148, h: 210 },
  letter: { label: 'Letter (8.5 × 11 in)', w: 215.9, h: 279.4 },
  legal: { label: 'Legal (8.5 × 14 in)', w: 215.9, h: 355.6 },
};

const MARGIN_PX: Record<MarginPreset, { labelAr: string; labelEn: string; padX: number; padY: number; mm: number }> = {
  narrow: { labelAr: 'ضيّقة (12mm)', labelEn: 'Narrow (12mm)', padX: 40, padY: 36, mm: 12 },
  normal: { labelAr: 'قياسية (18mm)', labelEn: 'Normal (18mm)', padX: 58, padY: 48, mm: 18 },
  wide: { labelAr: 'واسعة (26mm)', labelEn: 'Wide (26mm)', padX: 78, padY: 62, mm: 26 },
};

const FONTS: Array<{ id: FontId; labelAr: string; labelEn: string }> = [
  { id: 'Cairo', labelAr: 'Cairo (عصري واضح)', labelEn: 'Cairo (Modern Sans)' },
  { id: 'Amiri', labelAr: 'Amiri (كتب ومقالات)', labelEn: 'Amiri (Classic Book)' },
  { id: 'Tajawal', labelAr: 'Tajawal (خفيف ومريح)', labelEn: 'Tajawal (Clean)' },
  { id: 'Almarai', labelAr: 'Almarai (تقارير رسمية)', labelEn: 'Almarai (Report)' },
  { id: 'Noto Kufi Arabic', labelAr: 'Noto Kufi (هندسي)', labelEn: 'Noto Kufi (Geometric)' },
];

function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return escapeHtml(trimmed);
  return null;
}

function sanitizeRichHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const ALLOWED_TAGS = new Set([
    'H1', 'H2', 'H3', 'H4', 'P', 'DIV', 'BR',
    'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE', 'DEL', 'MARK',
    'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE',
    'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'HR', 'SPAN',
  ]);
  const ALLOWED_STYLES = new Set([
    'font-weight', 'font-style', 'text-decoration', 'text-align',
    'color', 'background-color', 'font-size', 'line-height',
    'border', 'border-collapse', 'padding', 'margin', 'border-radius',
    'border-bottom', 'border-inline-start', 'list-style-type', 'padding-inline-start',
    'vertical-align', 'text-underline-offset', 'white-space',
  ]);

  const cleanNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (!ALLOWED_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      el.childNodes.forEach((child) => {
        const cleaned = cleanNode(child);
        if (cleaned) frag.appendChild(cleaned);
      });
      return frag;
    }
    const safeEl = document.createElement(tag.toLowerCase());
    if (el.getAttribute('data-pagebreak') === '1') {
      safeEl.setAttribute('data-pagebreak', '1');
    }
    const rawStyle = el.getAttribute('style') || '';
    if (rawStyle) {
      const kept: string[] = [];
      rawStyle.split(';').forEach((decl) => {
        const idx = decl.indexOf(':');
        if (idx === -1) return;
        const prop = decl.slice(0, idx).trim().toLowerCase();
        const val = decl.slice(idx + 1).trim();
        if (ALLOWED_STYLES.has(prop) && val && !/url\(|expression|javascript:/i.test(val)) {
          const safeVal =
            prop === 'font-style' ? val.replace(/\boblique\s+[-+]?\d*\.?\d+(?:deg|grad|rad|turn)\b/gi, 'italic') : val;
          kept.push(`${prop}:${safeVal}`);
        }
      });
      if (kept.length) safeEl.setAttribute('style', kept.join(';'));
    }
    const dir = el.getAttribute('dir');
    if (dir === 'rtl' || dir === 'ltr' || dir === 'auto') {
      safeEl.setAttribute('dir', dir);
    }
    el.childNodes.forEach((child) => {
      const cleaned = cleanNode(child);
      if (cleaned) safeEl.appendChild(cleaned);
    });
    return safeEl;
  };

  const wrapper = document.createElement('div');
  doc.body.childNodes.forEach((child) => {
    const cleaned = cleanNode(child);
    if (cleaned) wrapper.appendChild(cleaned);
  });
  return wrapper.innerHTML;
}

function decorateRichHtmlForPdf(
  html: string,
  theme: ThemePalette,
  fontSize: number,
  lineHeight: number,
  dir: 'rtl' | 'ltr' = 'rtl'
): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(sanitizeRichHtml(html), 'text/html');
  doc.querySelectorAll('strong, b').forEach((el) => {
    (el as HTMLElement).style.fontWeight = '800';
  });
  doc.querySelectorAll('em, i').forEach((el) => {
    (el as HTMLElement).style.fontStyle = 'italic';
  });
  doc.querySelectorAll('u').forEach((el) => {
    (el as HTMLElement).style.textDecoration = 'underline';
  });
  doc.querySelectorAll('s, strike, del').forEach((el) => {
    (el as HTMLElement).style.textDecoration = 'line-through';
  });
  doc.querySelectorAll('mark').forEach((el) => {
    const h = el as HTMLElement;
    if (!h.style.backgroundColor) h.style.backgroundColor = '#fef08a';
    if (!h.style.color) h.style.color = '#111827';
    h.style.padding = '0 3px';
    h.style.borderRadius = '3px';
  });
  doc.querySelectorAll('h1').forEach((el) => {
    const h = el as HTMLElement;
    h.style.fontSize = `${fontSize + 10}px`;
    h.style.fontWeight = '900';
    h.style.color = theme.title;
    h.style.margin = '6px 0 12px';
  });
  doc.querySelectorAll('h2').forEach((el) => {
    const h = el as HTMLElement;
    h.style.fontSize = `${fontSize + 6}px`;
    h.style.fontWeight = '800';
    h.style.color = theme.title;
    h.style.margin = '14px 0 8px';
    h.style.borderBottom = `1.5px solid ${theme.border}`;
    h.style.paddingBottom = '4px';
  });
  doc.querySelectorAll('blockquote').forEach((el) => {
    const h = el as HTMLElement;
    h.style.margin = '10px 0';
    h.style.padding = '8px 14px';
    if (dir === 'rtl') {
      h.style.borderRight = `3px solid ${theme.accent}`;
    } else {
      h.style.borderLeft = `3px solid ${theme.accent}`;
    }
    h.style.backgroundColor = theme.softBg;
    h.style.color = theme.muted;
    h.style.borderRadius = '6px';
  });
  doc.querySelectorAll('ul').forEach((el) => {
    const h = el as HTMLElement;
    h.style.listStyleType = 'disc';
    if (dir === 'rtl') {
      h.style.paddingRight = '24px';
    } else {
      h.style.paddingLeft = '24px';
    }
    h.style.margin = '8px 0';
    h.style.lineHeight = String(lineHeight);
  });
  doc.querySelectorAll('ol').forEach((el) => {
    const h = el as HTMLElement;
    h.style.listStyleType = 'decimal';
    if (dir === 'rtl') {
      h.style.paddingRight = '24px';
    } else {
      h.style.paddingLeft = '24px';
    }
    h.style.margin = '8px 0';
    h.style.lineHeight = String(lineHeight);
  });
  return doc.body.innerHTML;
}

function splitRichHtmlByPageBreak(rawHtml: string): string[] {
  const parts = rawHtml.split(/<div[^>]*data-pagebreak="1"[^>]*>[\s\S]*?<\/div>/gi);
  const cleaned = parts.map((p) => p.trim()).filter((p) => p && p !== '<br>' && p !== '<br/>');
  return cleaned.length > 0 ? cleaned : [rawHtml];
}

function renderInlineMarkdown(raw: string, theme: ThemePalette): string {
  // Escape HTML first so raw user markup can never inject scripts/tags
  let out = escapeHtml(raw);
  // Inline code (protect before bold/italic)
  const codeTokens: string[] = [];
  out = out.replace(/`([^`]+)`/g, (_, code: string) => {
    const idx = codeTokens.length;
    codeTokens.push(
      `<code style="font-family:'IBM Plex Mono',monospace;font-size:0.88em;background:${theme.codeBg};color:${theme.accent};padding:1px 5px;border-radius:4px;border:1px solid ${theme.border};">${code}</code>`
    );
    return `\u0000CODE${idx}\u0000`;
  });
  // Safe links [label](https://...)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, label: string, url: string) => {
    const safe = sanitizeUrl(url.replace(/&amp;/g, '&'));
    if (!safe) return m;
    return `<span style="color:${theme.accent};text-decoration:underline;font-weight:600;">${label}</span>`;
  });
  // Bold + italic (use single-token font-style: italic for html2canvas compatibility)
  out = out.replace(
    /\*\*\*([^\n*]+?)\*\*\*/g,
    '<strong style="font-weight:800;"><em style="font-style:italic;">$1</em></strong>'
  );
  out = out.replace(/\*\*([^*\n]+?)\*\*/g, '<strong style="font-weight:800;">$1</strong>');
  out = out.replace(/__([^_\n]+?)__/g, '<strong style="font-weight:800;">$1</strong>');
  out = out.replace(
    /\*([^*\n]+?)\*/g,
    '<em style="font-style:italic;">$1</em>'
  );
  out = out.replace(/~~([^~\n]+?)~~/g, '<del style="opacity:0.75;text-decoration:line-through;">$1</del>');
  out = out.replace(
    /\+\+([^+\n]+?)\+\+/g,
    '<u style="text-decoration:underline;">$1</u>'
  );
  out = out.replace(
    /==([^=\n]+?)==/g,
    '<mark style="background:#fef08a;color:#111827;padding:0 3px;border-radius:3px;">$1</mark>'
  );
  // Restore code spans
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, i: string) => codeTokens[Number(i)] || '');
  return out;
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(line.trim());
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function renderMarkdownSectionHtml(
  md: string,
  theme: ThemePalette,
  fontSize: number,
  lineHeight: number,
  textAlign: string
): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inUl = false;
  let inOl = false;
  let inCode = false;
  let codeLines: string[] = [];
  let i = 0;

  const closeLists = () => {
    if (inUl) {
      out.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      out.push('</ol>');
      inOl = false;
    }
  };

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // Fenced code block
    if (trimmed.startsWith('```')) {
      closeLists();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        out.push(
          `<pre dir="ltr" style="margin:12px 0;padding:12px 14px;background:${theme.codeBg};border:1px solid ${theme.border};border-radius:8px;font-family:'IBM Plex Mono',monospace;font-size:${Math.max(11, fontSize - 2)}px;line-height:1.6;color:${theme.text};white-space:pre-wrap;word-break:break-word;text-align:left;">${escapeHtml(codeLines.join('\n'))}</pre>`
        );
        inCode = false;
        codeLines = [];
      }
      i++;
      continue;
    }

    if (inCode) {
      codeLines.push(rawLine);
      i++;
      continue;
    }

    if (!trimmed) {
      closeLists();
      i++;
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      closeLists();
      const headers = splitTableRow(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      const thHtml = headers
        .map(
          (h) =>
            `<th style="padding:8px 10px;border:1px solid ${theme.border};background:${theme.tableHeaderBg};color:${theme.tableHeaderText};font-weight:800;text-align:start;">${renderInlineMarkdown(h, theme)}</th>`
        )
        .join('');
      const trHtml = bodyRows
        .map(
          (row, rIdx) =>
            `<tr style="background:${rIdx % 2 === 1 ? theme.softBg : 'transparent'};">${headers
              .map(
                (_, cIdx) =>
                  `<td style="padding:7px 10px;border:1px solid ${theme.border};color:${theme.text};">${renderInlineMarkdown(row[cIdx] ?? '', theme)}</td>`
              )
              .join('')}</tr>`
        )
        .join('');
      out.push(
        `<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:${Math.max(11, fontSize - 1.5)}px;"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table>`
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeLists();
      out.push(`<hr style="border:none;border-top:1px solid ${theme.border};margin:16px 0;" />`);
      i++;
      continue;
    }

    // Headings
    if (trimmed.startsWith('#### ')) {
      closeLists();
      out.push(
        `<h4 style="font-size:${fontSize + 1}px;font-weight:800;color:${theme.title};margin:12px 0 4px;">${renderInlineMarkdown(trimmed.slice(5), theme)}</h4>`
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('### ')) {
      closeLists();
      out.push(
        `<h3 style="font-size:${fontSize + 3}px;font-weight:800;color:${theme.accent};margin:14px 0 6px;">${renderInlineMarkdown(trimmed.slice(4), theme)}</h3>`
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      closeLists();
      out.push(
        `<h2 style="font-size:${fontSize + 6}px;font-weight:800;color:${theme.title};margin:18px 0 8px;border-bottom:1.5px solid ${theme.border};padding-bottom:5px;">${renderInlineMarkdown(trimmed.slice(3), theme)}</h2>`
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      closeLists();
      out.push(
        `<h1 style="font-size:${fontSize + 10}px;font-weight:900;color:${theme.title};margin:4px 0 12px;">${renderInlineMarkdown(trimmed.slice(2), theme)}</h1>`
      );
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('> ')) {
      closeLists();
      out.push(
        `<blockquote style="margin:12px 0;padding:10px 14px;border-inline-start:3px solid ${theme.accent};background:${theme.softBg};color:${theme.muted};font-size:${Math.max(12, fontSize - 0.5)}px;line-height:${lineHeight};border-radius:6px;">${renderInlineMarkdown(trimmed.slice(2), theme)}</blockquote>`
      );
      i++;
      continue;
    }

    // Checklist item
    const taskMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (taskMatch) {
      if (inOl) {
        out.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        out.push('<ul style="margin:8px 0;padding-inline-start:6px;list-style:none;">');
        inUl = true;
      }
      const checked = taskMatch[1].toLowerCase() === 'x';
      const box = checked
        ? `<span style="display:inline-block;width:14px;height:14px;line-height:13px;text-align:center;border-radius:3px;background:${theme.accent};color:#fff;font-size:10px;font-weight:900;margin-inline-end:8px;vertical-align:middle;">✓</span>`
        : `<span style="display:inline-block;width:14px;height:14px;border-radius:3px;border:1.5px solid ${theme.accent};margin-inline-end:8px;vertical-align:middle;"></span>`;
      out.push(
        `<li style="font-size:${fontSize}px;line-height:${lineHeight};color:${checked ? theme.muted : theme.text};margin:4px 0;${checked ? 'text-decoration:line-through;' : ''}">${box}${renderInlineMarkdown(taskMatch[2], theme)}</li>`
      );
      i++;
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      if (inOl) {
        out.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        out.push('<ul style="margin:8px 0;padding-inline-start:22px;list-style-type:disc;">');
        inUl = true;
      }
      out.push(
        `<li style="font-size:${fontSize}px;line-height:${lineHeight};color:${theme.text};margin:3px 0;">${renderInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''), theme)}</li>`
      );
      i++;
      continue;
    }

    // Numbered list
    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (inUl) {
        out.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        out.push('<ol style="margin:8px 0;padding-inline-start:24px;list-style-type:decimal;">');
        inOl = true;
      }
      out.push(
        `<li style="font-size:${fontSize}px;line-height:${lineHeight};color:${theme.text};margin:3px 0;">${renderInlineMarkdown(olMatch[1], theme)}</li>`
      );
      i++;
      continue;
    }

    // Regular paragraph
    closeLists();
    out.push(
      `<p style="font-size:${fontSize}px;line-height:${lineHeight};color:${theme.text};margin:0 0 10px;text-align:${textAlign};">${renderInlineMarkdown(trimmed, theme)}</p>`
    );
    i++;
  }

  closeLists();
  if (inCode && codeLines.length > 0) {
    out.push(
      `<pre dir="ltr" style="margin:12px 0;padding:12px 14px;background:${theme.codeBg};border:1px solid ${theme.border};border-radius:8px;font-family:'IBM Plex Mono',monospace;font-size:${Math.max(11, fontSize - 2)}px;line-height:1.6;color:${theme.text};white-space:pre-wrap;text-align:left;">${escapeHtml(codeLines.join('\n'))}</pre>`
    );
  }
  return out.join('');
}

function splitSectionsByPageBreak(content: string): string[] {
  const parts = content.split(/^\s*(?:===|<!--\s*pagebreak\s*-->|\\pagebreak)\s*$/gim);
  const cleaned = parts.map((p) => p.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : [content];
}

const ARABIC_SAMPLE = `# خطة المشروع الدراسي

مرحباً بك في محرر **Markdown إلى PDF** المطور، يمكنك كتابة ملاحظاتك وتصديرها بتصميم احترافي يدعم العربية والخطوط الكلاسيكية.

## الأهداف الرئيسية
- مراجعة الفصول الثلاثة الأولى بتركيز
- تلخيص التعريفات والمصطلحات المهمة
- حل نماذج الاختبارات السابقة

## قائمة المهام
- [x] جمع المراجع والملفات
- [x] إعداد جدول المذاكرة
- [ ] إنهاء المراجعة النهائية

## جدول التوزيع الأسبوعي
| اليوم | المادة | المدة |
| --- | --- | --- |
| السبت | الرياضيات | ساعتان |
| الأحد | الفيزياء | ساعة ونصف |
| الاثنين | اللغة العربية | ساعة |

> تلميح: يمكنك إدراج فاصل صفحة عبر كتابة \`===\` في سطر مستقل.

===

## ملحق: نموذج معادلة أو ملاحظة برمجية
1. ابدأ بقراءة الفكرة الرئيسية لكل درس.
2. دوّن الأسئلة التي تحتاج إلى مراجعة إضافية.

\`\`\`
// مثال بسيط
score = (correct / total) * 100
\`\`\``;

const ENGLISH_SAMPLE = `# Project Summary Brief

Welcome to the upgraded **Markdown to PDF** studio. Write formatted notes, tables, checklists, and export crisp documents directly in your browser.

## Key Objectives
- Standardize project documentation
- Review layout, fonts, and print margins
- Share clean PDF reports

## Action Checklist
- [x] Gather source materials
- [x] Draft outline and schedule
- [ ] Complete final review

## Weekly Schedule
| Day | Focus Area | Duration |
| --- | --- | --- |
| Mon | Research | 2 hrs |
| Tue | Writing | 1.5 hrs |
| Wed | Review | 1 hr |

> Tip: Insert \`===\` on its own line to start a clean new page.

===

## Appendix Notes
1. Always preview your layout before exporting.
2. Switch between 6 built-in themes and classic serif fonts.`;

export function TextToPdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { lang, isRtl } = useLanguage();
  const ar = lang === 'ar';

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const richRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const savedRangeRef = useRef<Range | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fallbackUrlsRef = useRef<string[]>([]);

  const clearFallbackUrls = () => {
    fallbackUrlsRef.current.forEach((u) => {
      if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
    fallbackUrlsRef.current = [];
  };

  // Document fields
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState('');
  const [includeDate, setIncludeDate] = useState(false);
  const [includePageNumbers, setIncludePageNumbers] = useState(true);
  const [coverStyle, setCoverStyle] = useState<'header' | 'cover'>('header');
  const [content, setContent] = useState('');
  const [editorMode, setEditorMode] = useState<'markdown' | 'visual'>('visual');
  const [richHtml, setRichHtml] = useState('');
  const [activeFormats, setActiveFormats] = useState<Record<string, boolean>>({});
  const [toolbarHint, setToolbarHint] = useState('');

  // Styling options
  const [dirMode, setDirMode] = useState<'rtl' | 'ltr'>(isRtl ? 'rtl' : 'ltr');
  const [themeId, setThemeId] = useState<ThemeId>('teal');
  const [fontId, setFontId] = useState<FontId>('Cairo');
  const [fontSize, setFontSize] = useState(14);
  const [lineHeight, setLineHeight] = useState(1.85);
  const [alignMode, setAlignMode] = useState<AlignMode>('auto');
  const [paperId, setPaperId] = useState<PaperId>('a4');
  const [orientation, setOrientation] = useState<PaperOrient>('portrait');
  const [marginPreset, setMarginPreset] = useState<MarginPreset>('normal');

  // UI view state
  const [mobileTab, setMobileTab] = useState<'edit' | 'preview'>('edit');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMeta, setProgressMeta] = useState<EtaSnapshot | null>(null);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    setDirMode(isRtl ? 'rtl' : 'ltr');
  }, [isRtl]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      clearFallbackUrls();
    };
  }, []);

  const theme = useMemo(() => THEMES.find((t) => t.id === themeId) || THEMES[0], [themeId]);
  const marginCfg = MARGIN_PX[marginPreset];

  const resolvedAlign = useMemo(() => {
    if (alignMode !== 'auto') return alignMode;
    return dirMode === 'rtl' ? 'right' : 'left';
  }, [alignMode, dirMode]);

  const stats = useMemo(() => {
    let plain = content;
    let sections = 0;
    if (editorMode === 'visual') {
      const tmp = typeof document !== 'undefined' ? document.createElement('div') : null;
      if (tmp) {
        tmp.innerHTML = richHtml;
        plain = tmp.textContent || '';
      } else {
        plain = richHtml.replace(/<[^>]+>/g, ' ');
      }
      sections = plain.trim() ? splitRichHtmlByPageBreak(richHtml).length : 0;
    } else {
      sections = plain.trim() ? splitSectionsByPageBreak(plain).length : 0;
    }
    const trimmed = plain.trim();
    const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
    const chars = plain.length;
    const readMin = Math.max(1, Math.ceil(words / 200));
    const estPages = Math.max(sections || 1, Math.ceil(words / 320));
    return { words, chars, readMin, sections, estPages };
  }, [content, richHtml, editorMode]);

  const todayFormatted = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(dirMode === 'rtl' ? 'ar-SA' : 'en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, [dirMode]);

  const buildHeaderHtml = () => {
    const hasMeta = title.trim() || subtitle.trim() || author.trim() || includeDate;
    if (!hasMeta) return '';
    const metaParts: string[] = [];
    if (author.trim()) metaParts.push(escapeHtml(author.trim()));
    if (includeDate) metaParts.push(escapeHtml(todayFormatted));
    const metaLine = metaParts.length
      ? `<div style="margin-top:8px;font-size:${Math.max(11, fontSize - 2)}px;color:${theme.muted};font-weight:600;">${metaParts.join(' · ')}</div>`
      : '';

    if (coverStyle === 'cover') {
      return `<div style="padding:120px 24px 90px;text-align:center;border-bottom:2px solid ${theme.accent};margin-bottom:28px;">
        ${title.trim() ? `<div style="font-size:${fontSize + 18}px;font-weight:900;color:${theme.title};line-height:1.35;">${escapeHtml(title.trim())}</div>` : ''}
        ${subtitle.trim() ? `<div style="margin-top:14px;font-size:${fontSize + 3}px;color:${theme.muted};line-height:1.6;">${escapeHtml(subtitle.trim())}</div>` : ''}
        ${metaLine}
      </div>`;
    }
    return `<div style="border-bottom:2px solid ${theme.accent};padding-bottom:12px;margin-bottom:20px;">
      ${title.trim() ? `<div style="font-size:${fontSize + 10}px;font-weight:900;color:${theme.title};line-height:1.3;">${escapeHtml(title.trim())}</div>` : ''}
      ${subtitle.trim() ? `<div style="margin-top:4px;font-size:${fontSize + 0.5}px;color:${theme.muted};">${escapeHtml(subtitle.trim())}</div>` : ''}
      ${metaLine}
    </div>`;
  };

  // Safe sandboxed live preview HTML
  const previewSrcDoc = useMemo(() => {
    const header = buildHeaderHtml();
    const fontFamily = `${fontId}, Cairo, Amiri, system-ui, sans-serif`;
    let bodySections = '';
    if (editorMode === 'visual' && richHtml.trim()) {
      const parts = splitRichHtmlByPageBreak(richHtml);
      bodySections = parts
        .map(
          (sec, idx) =>
            `${idx > 0 ? `<div style="margin:26px 0;border-top:2px dashed ${theme.border};text-align:center;position:relative;"><span style="background:${theme.bg};padding:0 10px;font-size:10px;color:${theme.muted};position:relative;top:-8px;">${ar ? `صفحة جديدة ${idx + 1}` : `Page break ${idx + 1}`}</span></div>` : ''}${decorateRichHtmlForPdf(sec, theme, fontSize, lineHeight, dirMode)}`
        )
        .join('');
    } else if (editorMode === 'visual') {
      bodySections = `<p style="color:${theme.muted};font-size:${fontSize}px;text-align:center;padding:48px 16px;">${
        ar
          ? 'ابدأ الكتابة هنا أو الصق نصك، ثم حدّد أي كلمة واضغط B أو I أو العناوين.'
          : 'Start typing or paste text here, then select words and tap B, I, or Headings.'
      }</p>`;
    } else {
      const sections = content.trim() ? splitSectionsByPageBreak(content) : [];
      bodySections =
        sections.length > 0
          ? sections
              .map(
                (sec, idx) =>
                  `${idx > 0 ? `<div style="margin:26px 0;border-top:2px dashed ${theme.border};text-align:center;position:relative;"><span style="background:${theme.bg};padding:0 10px;font-size:10px;color:${theme.muted};position:relative;top:-8px;">${ar ? `صفحة جديدة ${idx + 1}` : `Page break ${idx + 1}`}</span></div>` : ''}${renderMarkdownSectionHtml(sec, theme, fontSize, lineHeight, resolvedAlign)}`
              )
              .join('')
          : `<p style="color:${theme.muted};font-size:${fontSize}px;text-align:center;padding:48px 16px;">${
              ar
                ? 'ابدأ الكتابة أو اضغط «تحميل نموذج» لمشاهدة المعاينة الحية هنا.'
                : 'Start typing or load a sample to see the live preview here.'
            }</p>`;
    }

    return `<!doctype html>
<html dir="${dirMode}">
<head>
<meta charset="utf-8" />
<link href="https://fonts.googleapis.com/css2?family=Almarai:wght@400;700;800&family=Amiri:ital,wght@0,400;0,700;1,400&family=Cairo:wght@400;600;700;800&family=IBM+Plex+Mono:wght@400;600&family=Noto+Kufi+Arabic:wght@400;700&family=Tajawal:wght@400;700;800&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: ${Math.round(marginCfg.padY * 0.6)}px ${Math.round(marginCfg.padX * 0.55)}px;
    background: ${theme.bg};
    color: ${theme.text};
    font-family: ${fontFamily};
    direction: ${dirMode};
    font-size: ${fontSize}px;
    line-height: ${lineHeight};
    text-align: ${resolvedAlign};
  }
  strong, b { font-weight: 800; }
  em, i { font-style: italic; }
  u { text-decoration: underline; }
  mark { background: #fef08a; color: #111827; padding: 0 3px; border-radius: 3px; }
</style>
</head>
<body>${header}${bodySections}</body>
</html>`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, richHtml, editorMode, title, subtitle, author, includeDate, coverStyle, dirMode, theme, fontId, fontSize, lineHeight, resolvedAlign, marginCfg, ar, todayFormatted]);

  const rememberSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    selectionRef.current = { start: el.selectionStart, end: el.selectionEnd };
  };

  const showHint = (msg: string) => {
    setToolbarHint(msg);
    window.setTimeout(() => {
      setToolbarHint((curr) => (curr === msg ? '' : curr));
    }, 2600);
  };

  const saveVisualSelection = () => {
    const el = richRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strikeThrough: document.queryCommandState('strikeThrough'),
        insertUnorderedList: document.queryCommandState('insertUnorderedList'),
        insertOrderedList: document.queryCommandState('insertOrderedList'),
      });
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const onSelChange = () => {
      if (editorMode === 'visual') saveVisualSelection();
    };
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
  }, [editorMode]);

  const restoreVisualSelection = () => {
    const el = richRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current && el.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const switchToVisual = () => {
    const html = content.trim()
      ? renderMarkdownSectionHtml(
          content.replace(/^\s*(?:===|<!--\s*pagebreak\s*-->|\\pagebreak)\s*$/gim, '\n\n___NOVA_PB___\n\n'),
          theme,
          fontSize,
          lineHeight,
          resolvedAlign
        ).replace(
          /<p[^>]*>___NOVA_PB___<\/p>/gi,
          `<div data-pagebreak="1" style="margin:14px 0;padding:4px 0;border-top:2px dashed ${theme.border};text-align:center;font-size:11px;color:${theme.muted};">${ar ? 'فاصل صفحة جديدة' : 'New page break'}</div>`
        )
      : richHtml;
    setRichHtml(html);
    setEditorMode('visual');
    setMobileTab('edit');
    requestAnimationFrame(() => {
      if (richRef.current) {
        richRef.current.innerHTML = html;
        richRef.current.focus();
      }
    });
  };

  const execRichCmd = (cmd: string, value?: string) => {
    const el = richRef.current;
    if (!el) return;
    restoreVisualSelection();
    try {
      document.execCommand('styleWithCSS', false, 'false');
    } catch {
      // ignore
    }
    try {
      document.execCommand(cmd, false, value);
    } catch {
      // ignore
    }
    setRichHtml(el.innerHTML);
    saveVisualSelection();
  };

  const toggleRichBlock = (tagName: 'H1' | 'H2' | 'BLOCKQUOTE') => {
    const el = richRef.current;
    if (!el) return;
    restoreVisualSelection();
    try {
      const currentBlock = (document.queryCommandValue('formatBlock') || '').replace(/[<>]/g, '').toUpperCase();
      document.execCommand('formatBlock', false, currentBlock === tagName ? 'P' : tagName);
    } catch {
      try {
        document.execCommand('formatBlock', false, tagName);
      } catch {
        // ignore
      }
    }
    setRichHtml(el.innerHTML);
    saveVisualSelection();
  };

  const insertSnippet = (before: string, after = '', placeholder = '', label = '') => {
    // Visual WYSIWYG mode: apply REAL formatting immediately — never inserts raw symbols or placeholder text!
    if (editorMode === 'visual') {
      if (before === '**' && after === '**') return execRichCmd('bold');
      if (before === '*' && after === '*') return execRichCmd('italic');
      if (before === '++' && after === '++') return execRichCmd('underline');
      if (before === '~~' && after === '~~') return execRichCmd('strikeThrough');
      if (before === '==' && after === '==') return execRichCmd('hiliteColor', '#fef08a');
      if (before.includes('# ')) return toggleRichBlock('H1');
      if (before.includes('## ')) return toggleRichBlock('H2');
      if (before.includes('- [ ] ')) {
        return execRichCmd('insertHTML', `<div>☐ ${ar ? 'مهمة جديدة' : 'New task'}</div>`);
      }
      if (before.includes('- ')) return execRichCmd('insertUnorderedList');
      if (before.includes('1. ')) return execRichCmd('insertOrderedList');
      if (before.includes('> ')) return toggleRichBlock('BLOCKQUOTE');
      if (before.includes('```')) {
        return execRichCmd(
          'insertHTML',
          `<pre dir="ltr" style="padding:10px;background:${theme.codeBg};border:1px solid ${theme.border};border-radius:6px;text-align:left;">code</pre><p><br></p>`
        );
      }
      if (before.includes('| ')) {
        return execRichCmd(
          'insertHTML',
          `<table style="width:100%;border-collapse:collapse;margin:10px 0;"><thead><tr><th style="border:1px solid ${theme.border};padding:6px;background:${theme.tableHeaderBg};color:${theme.tableHeaderText};">${ar ? 'العمود 1' : 'Col 1'}</th><th style="border:1px solid ${theme.border};padding:6px;background:${theme.tableHeaderBg};color:${theme.tableHeaderText};">${ar ? 'العمود 2' : 'Col 2'}</th></tr></thead><tbody><tr><td style="border:1px solid ${theme.border};padding:6px;">${ar ? 'قيمة 1' : 'Val 1'}</td><td style="border:1px solid ${theme.border};padding:6px;">${ar ? 'قيمة 2' : 'Val 2'}</td></tr></tbody></table><p><br></p>`
        );
      }
      if (before.includes('===')) {
        return execRichCmd(
          'insertHTML',
          `<div data-pagebreak="1" style="margin:14px 0;padding:4px 0;border-top:2px dashed ${theme.border};text-align:center;font-size:11px;color:${theme.muted};">${ar ? 'فاصل صفحة جديدة' : 'New page break'}</div><p><br></p>`
        );
      }
      return;
    }

    // Markdown mode: use remembered selection; if empty, auto-wrap current word (for inline markers) instead of inserting literal placeholder!
    const el = textareaRef.current;
    const saved = selectionRef.current;
    const hasLiveFocus = el && document.activeElement === el;
    let start = Math.min(content.length, Math.max(0, hasLiveFocus ? el.selectionStart : saved.start));
    let end = Math.min(content.length, Math.max(start, hasLiveFocus ? el.selectionEnd : saved.end));

    // Auto-select word under cursor for inline formatting if nothing is selected
    if (start === end && after && !before.includes('\n')) {
      let ws = start;
      let we = end;
      while (ws > 0 && !/\s/.test(content[ws - 1])) ws--;
      while (we < content.length && !/\s/.test(content[we])) we++;
      if (we > ws) {
        start = ws;
        end = we;
      }
    }

    const selectedRaw = content.slice(start, end);

    // Toggle off if already wrapped with the same inline marker (e.g. **word** -> word)
    if (
      after &&
      selectedRaw.length > before.length + after.length &&
      selectedRaw.startsWith(before) &&
      selectedRaw.endsWith(after)
    ) {
      const unwrapped = selectedRaw.slice(before.length, selectedRaw.length - after.length);
      const next = `${content.slice(0, start)}${unwrapped}${content.slice(end)}`;
      setContent(next);
      selectionRef.current = { start, end: start + unwrapped.length };
      requestAnimationFrame(() => {
        if (el) {
          el.focus();
          el.setSelectionRange(start, start + unwrapped.length);
        }
      });
      return;
    }

    const selected = selectedRaw || placeholder;
    const next = `${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`;
    const selStart = start + before.length;
    const selEnd = selStart + selected.length;
    setContent(next);
    selectionRef.current = { start: selStart, end: selEnd };
    if (label) {
      showHint(
        ar
          ? `تم تطبيق «${label}» — انتقل إلى «معاينة» أو «مرئي» لمشاهدة الشكل النهائي.`
          : `Applied "${label}" — switch to Visual or Preview to see formatted result.`
      );
    }
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(selStart, selEnd);
      }
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      setContent(txt);
      if (editorMode === 'visual') {
        const html = renderMarkdownSectionHtml(
          txt.replace(/^\s*(?:===|<!--\s*pagebreak\s*-->|\\pagebreak)\s*$/gim, '\n\n___NOVA_PB___\n\n'),
          theme,
          fontSize,
          lineHeight,
          resolvedAlign
        ).replace(
          /<p[^>]*>___NOVA_PB___<\/p>/gi,
          `<div data-pagebreak="1" style="margin:14px 0;padding:4px 0;border-top:2px dashed ${theme.border};text-align:center;font-size:11px;color:${theme.muted};">${ar ? 'فاصل صفحة جديدة' : 'New page break'}</div>`
        );
        setRichHtml(html);
        if (richRef.current) richRef.current.innerHTML = html;
      }
      if (!title.trim()) {
        setTitle(file.name.replace(/\.(md|markdown|txt)$/i, ''));
      }
      setSuccess(
        ar ? `تم استيراد الملف "${file.name}" إلى المحرر.` : `Imported "${file.name}" into editor.`
      );
    } catch {
      setError(ar ? 'تعذر قراءة الملف النصي.' : 'Failed to read text file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleGeneratePdf = async () => {
    const trimmed = editorMode === 'visual' ? richHtml.trim() : content.trim();
    if (!trimmed) {
      setError(ar ? 'يرجى كتابة نص أو لصق محتوى أولاً.' : 'Please enter some text or Markdown first.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(5);
    setProgressMeta(null);
    setProgressLabel(ar ? 'جارٍ تحميل الخطوط وتنسيق الصفحات...' : 'Loading fonts and layout...');

    const paper = PAPER_MM[paperId];
    const pageW = orientation === 'landscape' ? Math.max(paper.w, paper.h) : Math.min(paper.w, paper.h);
    const pageH = orientation === 'landscape' ? Math.min(paper.w, paper.h) : Math.max(paper.w, paper.h);
    const pxWidth = orientation === 'landscape' ? 1122 : 794;
    const fontFamily = `${fontId}, Cairo, Amiri, "Noto Sans Arabic", system-ui, sans-serif`;

    const newFallbackUrls: string[] = [];
    let container: HTMLDivElement | null = null;
    try {
      await ensureArabicFontLoaded(fontId);

      const pdf = new jsPDF({
        orientation,
        unit: 'mm',
        format: paperId,
        compress: true,
      });

      const sections =
        editorMode === 'visual' ? splitRichHtmlByPageBreak(trimmed) : splitSectionsByPageBreak(trimmed);
      const tracker = new EmaProgressTracker(sections.length, { unitLabel: ar ? 'قسم/ث' : 'sec/s' });
      const footerReserveMm = includePageNumbers ? 8 : 0;
      const contentH = Math.max(40, pageH - footerReserveMm);
      let pageCount = 0;

      // Render cover page separately if selected
      const headerHtml = buildHeaderHtml();
      const bodyToHtml = (sec: string) =>
        editorMode === 'visual'
          ? decorateRichHtmlForPdf(sec, theme, fontSize, lineHeight, dirMode)
          : renderMarkdownSectionHtml(sec, theme, fontSize, lineHeight, resolvedAlign);
      const renderTasks: Array<{ html: string; label: string }> = [];
      if (coverStyle === 'cover' && headerHtml) {
        renderTasks.push({ html: headerHtml, label: ar ? 'تصيير صفحة الغلاف...' : 'Rendering cover page...' });
        sections.forEach((sec, idx) =>
          renderTasks.push({
            html: bodyToHtml(sec),
            label: ar ? `تصيير القسم ${idx + 1} من ${sections.length}...` : `Rendering section ${idx + 1}/${sections.length}...`,
          })
        );
      } else {
        sections.forEach((sec, idx) =>
          renderTasks.push({
            html: `${idx === 0 ? headerHtml : ''}${bodyToHtml(sec)}`,
            label: ar ? `تصيير القسم ${idx + 1} من ${sections.length}...` : `Rendering section ${idx + 1}/${sections.length}...`,
          })
        );
      }

      for (let t = 0; t < renderTasks.length; t++) {
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        setProgressLabel(renderTasks[t].label);

        container = document.createElement('div');
        container.dir = dirMode;
        container.style.position = 'fixed';
        container.style.left = '-9999px';
        container.style.top = '0';
        container.style.width = `${pxWidth}px`;
        container.style.background = theme.bg;
        container.style.padding = `${marginCfg.padY}px ${marginCfg.padX}px`;
        container.style.boxSizing = 'border-box';
        container.style.fontFamily = fontFamily;
        container.style.color = theme.text;
        container.innerHTML = renderTasks[t].html;
        document.body.appendChild(container);

        const estHeight = Math.max(1, container.scrollHeight || 1000);
        const safeScale = Math.max(1, Math.min(2, 13200 / estHeight));
        const canvas = await safeHtml2Canvas(container, {
          scale: safeScale,
          width: pxWidth,
          windowWidth: pxWidth,
          x: 0,
          y: 0,
          scrollX: 0,
          scrollY: 0,
          backgroundColor: theme.bg,
          useCORS: true,
          logging: false,
        });
        document.body.removeChild(container);
        container = null;

        if (!canvas.width || !canvas.height) {
          releaseCanvas(canvas);
          throw new Error(ar ? 'تعذر رسم محتوى الصفحة، حاول مرة أخرى.' : 'Could not render page canvas.');
        }

        const pxPerMm = canvas.width / pageW;
        const maxSlicePx = Math.max(160, Math.floor(contentH * pxPerMm));
        const slices = computeSmartCanvasSlices(canvas, {
          maxSlicePx,
          bgHex: theme.bg,
          minFillRatio: 0.35,
          fitSinglePageRatio: 1.25,
        });

        for (const sl of slices) {
          if (controller.signal.aborted) {
            releaseCanvas(canvas);
            throw new DOMException('Aborted', 'AbortError');
          }
          const pageCanvas = document.createElement('canvas');
          pageCanvas.width = canvas.width;
          pageCanvas.height = Math.max(1, sl.height);
          const pCtx = pageCanvas.getContext('2d')!;
          pCtx.fillStyle = theme.bg;
          pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
          pCtx.drawImage(canvas, 0, sl.startY, canvas.width, sl.height, 0, 0, canvas.width, sl.height);

          const sliceBytes = await canvasToBytes(pageCanvas, 'image/jpeg', 0.94);
          releaseCanvas(pageCanvas);

          const copyBytes = new Uint8Array(sliceBytes.byteLength);
          copyBytes.set(sliceBytes);
          newFallbackUrls.push(URL.createObjectURL(new Blob([copyBytes], { type: 'image/jpeg' })));

          if (pageCount > 0) pdf.addPage();
          if (theme.bg !== '#ffffff') {
            const bgInt = parseInt(theme.bg.replace('#', ''), 16);
            pdf.setFillColor((bgInt >> 16) & 255, (bgInt >> 8) & 255, bgInt & 255);
            pdf.rect(0, 0, pageW, pageH, 'F');
          }
          const rect = computeFittedSliceRect({
            sliceWidthPx: canvas.width,
            sliceHeightPx: sl.height,
            pageWidthMm: pageW,
            pageHeightMm: contentH,
            padXMm: 0,
            padYMm: 0,
          });
          pdf.addImage(sliceBytes, 'JPEG', rect.x, rect.y, rect.w, rect.h, undefined, 'FAST');
          pageCount += 1;
          await yieldToMain();
        }
        releaseCanvas(canvas);

        setProgressMeta(tracker.record(Math.min(sections.length, t + 1)));
        setProgress(Math.max(8, Math.round(((t + 1) / renderTasks.length) * 92)));
      }

      if (pageCount === 0) {
        throw new Error(ar ? 'لم يتم توليد أي صفحة من النص الحالي.' : 'No pages were generated from the current text.');
      }

      // Stamp subtle page numbers
      if (includePageNumbers && pageCount > 0) {
        const textInt = parseInt(theme.muted.replace('#', ''), 16);
        pdf.setFontSize(8.5);
        pdf.setTextColor((textInt >> 16) & 255, (textInt >> 8) & 255, textInt & 255);
        for (let p = 1; p <= pageCount; p++) {
          pdf.setPage(p);
          if (coverStyle === 'cover' && p === 1) continue;
          pdf.text(`${p} / ${pageCount}`, pageW / 2, pageH - 4.2, { align: 'center' });
        }
      }

      const bytes = new Uint8Array(pdf.output('arraybuffer'));
      if (bytes.byteLength < 100 || bytes[0] !== 0x25 || bytes[1] !== 0x50) {
        throw new Error(ar ? 'ملف PDF الناتج غير مكتمل، حاول مرة أخرى.' : 'Generated PDF bytes appear invalid.');
      }

      clearFallbackUrls();
      fallbackUrlsRef.current = newFallbackUrls;

      setProgress(100);
      setSuccess(
        ar
          ? `تم إنشاء ملف PDF أنيق من ${pageCount} صفحة — يمكنك معاينته وتحميله بالأسفل.`
          : `Created a ${pageCount}-page PDF — preview and download below.`
      );
      onPreview({
        kind: 'pdf',
        bytes,
        filename: `${(title.trim() || (ar ? 'مستند-جديد' : 'nova-document')).replace(/[\\/:*?"<>|]/g, '-')}.pdf`,
        mime: 'application/pdf',
        originalPages: pageCount,
        fallbackPages: [...newFallbackUrls],
      });
    } catch (e) {
      newFallbackUrls.forEach((u) => {
        if (u.startsWith('blob:')) URL.revokeObjectURL(u);
      });
      if (e instanceof DOMException && e.name === 'AbortError') {
        setError(ar ? 'تم إلغاء العملية.' : 'Operation cancelled.');
      } else {
        setError((e as Error).message);
      }
    } finally {
      if (container && container.parentNode) container.parentNode.removeChild(container);
      setLoading(false);
      setProgressLabel('');
    }
  };

  const toolbarButtons: Array<{
    key: string;
    icon: React.ReactNode;
    title: string;
    activeKey?: string;
    action: () => void;
  }> = [
    { key: 'h1', icon: <Heading1 className="w-3.5 h-3.5" />, title: 'H1', action: () => insertSnippet('\n# ', '\n', ar ? 'عنوان رئيسي' : 'Heading', 'H1') },
    { key: 'h2', icon: <Heading2 className="w-3.5 h-3.5" />, title: 'H2', action: () => insertSnippet('\n## ', '\n', ar ? 'عنوان فرعي' : 'Subheading', 'H2') },
    { key: 'bold', icon: <Bold className="w-3.5 h-3.5" />, title: ar ? 'عريض' : 'Bold', activeKey: 'bold', action: () => insertSnippet('**', '**', ar ? 'نص عريض' : 'bold', ar ? 'عريض' : 'Bold') },
    { key: 'italic', icon: <Italic className="w-3.5 h-3.5" />, title: ar ? 'مائل' : 'Italic', activeKey: 'italic', action: () => insertSnippet('*', '*', ar ? 'نص مائل' : 'italic', ar ? 'مائل' : 'Italic') },
    { key: 'underline', icon: <Underline className="w-3.5 h-3.5" />, title: ar ? 'تحته خط' : 'Underline', activeKey: 'underline', action: () => insertSnippet('++', '++', ar ? 'نص مسطّر' : 'underline', ar ? 'تسطير' : 'Underline') },
    { key: 'strike', icon: <Strikethrough className="w-3.5 h-3.5" />, title: ar ? 'يتوسطه خط' : 'Strike', activeKey: 'strikeThrough', action: () => insertSnippet('~~', '~~', ar ? 'نص مشطوب' : 'strike', ar ? 'شطب' : 'Strike') },
    { key: 'highlight', icon: <Highlighter className="w-3.5 h-3.5" />, title: ar ? 'تظليل أصفر' : 'Highlight', action: () => insertSnippet('==', '==', ar ? 'مهم' : 'highlight', ar ? 'تظليل' : 'Highlight') },
    { key: 'ul', icon: <List className="w-3.5 h-3.5" />, title: ar ? 'قائمة نقطية' : 'Bullet list', activeKey: 'insertUnorderedList', action: () => insertSnippet('\n- ', '', ar ? 'عنصر' : 'item', ar ? 'قائمة' : 'List') },
    { key: 'ol', icon: <ListOrdered className="w-3.5 h-3.5" />, title: ar ? 'قائمة مرقمة' : 'Numbered list', activeKey: 'insertOrderedList', action: () => insertSnippet('\n1. ', '', ar ? 'عنصر أول' : 'first item', ar ? 'ترقيم' : 'Numbered') },
    { key: 'task', icon: <CheckSquare className="w-3.5 h-3.5" />, title: ar ? 'قائمة مهام' : 'Checklist', action: () => insertSnippet('\n- [ ] ', '', ar ? 'مهمة' : 'task', ar ? 'مهمة' : 'Task') },
    { key: 'quote', icon: <Quote className="w-3.5 h-3.5" />, title: ar ? 'اقتباس' : 'Quote', action: () => insertSnippet('\n> ', '\n', ar ? 'ملاحظة مهمة' : 'important note', ar ? 'اقتباس' : 'Quote') },
    { key: 'code', icon: <Code className="w-3.5 h-3.5" />, title: ar ? 'مقطع كود' : 'Code block', action: () => insertSnippet('\n```\n', '\n```\n', 'code here', ar ? 'كود' : 'Code') },
    {
      key: 'table',
      icon: <Table className="w-3.5 h-3.5" />,
      title: ar ? 'جدول' : 'Table',
      action: () =>
        insertSnippet(
          ar
            ? '\n| العمود 1 | العمود 2 |\n| --- | --- |\n| قيمة 1 | قيمة 2 |\n'
            : '\n| Column 1 | Column 2 |\n| --- | --- |\n| Value 1 | Value 2 |\n',
          '',
          '',
          ar ? 'جدول' : 'Table'
        ),
    },
    {
      key: 'pagebreak',
      icon: <SeparatorHorizontal className="w-3.5 h-3.5" />,
      title: ar ? 'فاصل صفحة' : 'Page break',
      action: () => insertSnippet('\n\n===\n\n', '', '', ar ? 'فاصل صفحة' : 'Page break'),
    },
  ];

  const resetOptions = () => {
    setThemeId('teal');
    setFontId('Cairo');
    setFontSize(14);
    setLineHeight(1.85);
    setAlignMode('auto');
    setPaperId('a4');
    setOrientation('portrait');
    setMarginPreset('normal');
    setCoverStyle('header');
    setIncludeDate(false);
    setIncludePageNumbers(true);
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Hidden .md / .txt importer */}
      <input
        ref={importInputRef}
        type="file"
        accept=".md,.markdown,.txt,text/plain,text/markdown"
        className="hidden"
        onChange={(e) => void handleImportFile(e)}
      />

      {/* Document Meta */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'عنوان المستند (اختياري)' : 'Document title (optional)'}
            </span>
            <input
              type="text"
              dir="auto"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={ar ? 'مثال: ملخص الفصل الأول' : 'e.g. Chapter 1 Summary'}
              className="nova-input py-1.5 text-xs"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'عنوان فرعي (اختياري)' : 'Subtitle (optional)'}
            </span>
            <input
              type="text"
              dir="auto"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder={ar ? 'وصف مختصر أسفل العنوان' : 'Short subtitle'}
              className="nova-input py-1.5 text-xs"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'اسم المؤلف / الجهة' : 'Author (optional)'}
            </span>
            <input
              type="text"
              dir="auto"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder={ar ? 'إعداد: ...' : 'Prepared by...'}
              className="nova-input py-1.5 text-xs"
            />
          </label>
        </div>

        {/* Themes */}
        <div className="space-y-1.5">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
            {ar ? 'سمة التصميم' : 'Design theme'}
          </span>
          <div className="flex flex-wrap gap-2">
            {THEMES.map((t) => {
              const active = themeId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemeId(t.id)}
                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0f766e]'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                    style={{ backgroundColor: t.swatch }}
                  />
                  <span>{ar ? t.labelAr : t.labelEn}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Typography & Page Setup */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'نوع الخط' : 'Font'}
            </span>
            <select
              value={fontId}
              onChange={(e) => setFontId(e.target.value as FontId)}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              {FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {ar ? f.labelAr : f.labelEn}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'اتجاه النص' : 'Direction'}
            </span>
            <select
              value={dirMode}
              onChange={(e) => setDirMode(e.target.value as 'rtl' | 'ltr')}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="rtl">{ar ? 'RTL (من اليمين لليسار)' : 'RTL (Right to Left)'}</option>
              <option value="ltr">{ar ? 'LTR (من اليسار لليمين)' : 'LTR (Left to Right)'}</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'مقاس الصفحة' : 'Paper size'}
            </span>
            <select
              value={paperId}
              onChange={(e) => setPaperId(e.target.value as PaperId)}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              {(Object.keys(PAPER_MM) as PaperId[]).map((k) => (
                <option key={k} value={k}>
                  {PAPER_MM[k].label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {ar ? 'الهوامش' : 'Margins'}
            </span>
            <select
              value={marginPreset}
              onChange={(e) => setMarginPreset(e.target.value as MarginPreset)}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              {(Object.keys(MARGIN_PX) as MarginPreset[]).map((k) => (
                <option key={k} value={k}>
                  {ar ? MARGIN_PX[k].labelAr : MARGIN_PX[k].labelEn}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
              <span>{ar ? 'حجم الخط' : 'Font size'}</span>
              <span>{fontSize} px</span>
            </span>
            <input
              type="range"
              min={12}
              max={20}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="w-full accent-[#0f766e]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between tabular-nums">
              <span>{ar ? 'تباعد الأسطر' : 'Line height'}</span>
              <span>{lineHeight.toFixed(2)}</span>
            </span>
            <input
              type="range"
              min={1.4}
              max={2.2}
              step={0.05}
              value={lineHeight}
              onChange={(e) => setLineHeight(Number(e.target.value))}
              className="w-full accent-[#0f766e]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'المحاذاة' : 'Align'}
              </span>
              <select
                value={alignMode}
                onChange={(e) => setAlignMode(e.target.value as AlignMode)}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="auto">{ar ? 'تلقائي' : 'Auto'}</option>
                <option value="right">{ar ? 'يمين' : 'Right'}</option>
                <option value="justify">{ar ? 'ضبط' : 'Justify'}</option>
                <option value="center">{ar ? 'وسط' : 'Center'}</option>
                <option value="left">{ar ? 'يسار' : 'Left'}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {ar ? 'الاتجاه' : 'Sheet'}
              </span>
              <select
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as PaperOrient)}
                className="nova-input py-1.5 text-xs font-semibold"
              >
                <option value="portrait">{ar ? 'عمودي' : 'Portrait'}</option>
                <option value="landscape">{ar ? 'أفقي' : 'Landscape'}</option>
              </select>
            </label>
          </div>
        </div>

        {/* Checkboxes & Reset */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={coverStyle === 'cover'}
                onChange={(e) => setCoverStyle(e.target.checked ? 'cover' : 'header')}
                className="accent-[#0f766e]"
              />
              <span>{ar ? 'صفحة غلاف مستقلة للعنوان' : 'Dedicated cover page'}</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDate}
                onChange={(e) => setIncludeDate(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{ar ? 'إدراج تاريخ اليوم' : 'Include today’s date'}</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includePageNumbers}
                onChange={(e) => setIncludePageNumbers(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{ar ? 'ترقيم الصفحات بالأسفل' : 'Page numbers'}</span>
            </label>
          </div>

          <button
            type="button"
            onClick={resetOptions}
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-[#0f766e] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{ar ? 'إعادة ضبط' : 'Reset'}</span>
          </button>
        </div>
      </div>

      {/* Action Bar above Editor */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="nova-btn-secondary text-xs min-h-[38px] px-3"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{ar ? 'استيراد .md / .txt' : 'Import .md / .txt'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const sample = dirMode === 'rtl' ? ARABIC_SAMPLE : ENGLISH_SAMPLE;
              if (dirMode === 'rtl') {
                setTitle('خطة المشروع الدراسي');
                setSubtitle('نسخة جاهزة للطباعة والمراجعة');
              } else {
                setTitle('Project Summary Brief');
                setSubtitle('Print-ready formatted guide');
              }
              setContent(sample);
              if (editorMode === 'visual') {
                const html = renderMarkdownSectionHtml(
                  sample.replace(/^\s*(?:===|<!--\s*pagebreak\s*-->|\\pagebreak)\s*$/gim, '\n\n___NOVA_PB___\n\n'),
                  theme,
                  fontSize,
                  lineHeight,
                  resolvedAlign
                ).replace(
                  /<p[^>]*>___NOVA_PB___<\/p>/gi,
                  `<div data-pagebreak="1" style="margin:14px 0;padding:4px 0;border-top:2px dashed ${theme.border};text-align:center;font-size:11px;color:${theme.muted};">${ar ? 'فاصل صفحة جديدة' : 'New page break'}</div>`
                );
                setRichHtml(html);
                if (richRef.current) richRef.current.innerHTML = html;
              }
            }}
            className="nova-btn-secondary text-xs min-h-[38px] px-3"
          >
            <span>{ar ? 'تحميل نموذج غني' : 'Load rich sample'}</span>
          </button>
          {(content || richHtml) && (
            <button
              type="button"
              onClick={() => {
                setContent('');
                setRichHtml('');
                if (richRef.current) richRef.current.innerHTML = '';
              }}
              className="nova-btn-secondary text-xs min-h-[38px] px-3 text-rose-600 dark:text-rose-400"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{ar ? 'مسح' : 'Clear'}</span>
            </button>
          )}
        </div>

        {/* Editor Mode Switcher: Visual WYSIWYG vs Markdown + Mobile Preview */}
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
          <button
            type="button"
            onClick={() => {
              if (editorMode !== 'visual') switchToVisual();
              else setMobileTab('edit');
            }}
            className={`min-h-[36px] px-3 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              editorMode === 'visual' && mobileTab === 'edit'
                ? 'bg-[#0f766e] text-white'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
            <span>{ar ? 'مرئي' : 'Visual'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditorMode('markdown');
              setMobileTab('edit');
            }}
            className={`min-h-[36px] px-3 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border-s border-slate-200 dark:border-slate-700 ${
              editorMode === 'markdown' && mobileTab === 'edit'
                ? 'bg-[#0f766e] text-white'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <PenLine className="w-3.5 h-3.5" />
            <span>{ar ? 'Markdown' : 'Markdown'}</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('preview')}
            className={`min-h-[36px] px-3 text-xs font-bold inline-flex lg:hidden items-center gap-1.5 cursor-pointer border-s border-slate-200 dark:border-slate-700 ${
              mobileTab === 'preview'
                ? 'bg-[#0f766e] text-white'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{ar ? 'معاينة' : 'Preview'}</span>
          </button>
        </div>
      </div>

      {/* Editor + Live Preview Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch min-w-0">
        {/* Editor */}
        <div className={`${mobileTab === 'preview' ? 'hidden lg:flex' : 'flex'} flex-col gap-2 min-w-0`}>
          {/* Formatting Toolbar */}
          <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
            {toolbarButtons.map((btn) => {
              const isActive =
                editorMode === 'visual' && btn.activeKey ? Boolean(activeFormats[btn.activeKey]) : false;
              return (
                <button
                  key={btn.key}
                  type="button"
                  title={btn.title}
                  aria-label={btn.title}
                  aria-pressed={isActive}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={btn.action}
                  className={`min-h-[38px] min-w-[38px] px-2 rounded-lg active:scale-95 inline-flex items-center justify-center transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0f766e] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700'
                  }`}
                >
                  {btn.icon}
                </button>
              );
            })}
          </div>

          {toolbarHint && editorMode === 'markdown' && (
            <p className="text-[11px] font-bold text-[#0f766e] dark:text-[#2dd4bf] px-1">
              {toolbarHint}
            </p>
          )}

          {editorMode === 'visual' ? (
            <div
              ref={richRef}
              dir={dirMode}
              contentEditable
              suppressContentEditableWarning
              data-placeholder={
                ar
                  ? 'اكتب أو الصق نصك هنا، ثم حدّد أي كلمة واضغط B أو I أو العناوين...'
                  : 'Type or paste text here, then select words and tap B, I, or Headings...'
              }
              onInput={(e) => {
                setRichHtml((e.currentTarget as HTMLDivElement).innerHTML);
                saveVisualSelection();
              }}
              onKeyUp={saveVisualSelection}
              onMouseUp={saveVisualSelection}
              onTouchEnd={saveVisualSelection}
              onBlur={saveVisualSelection}
              onPaste={(e) => {
                e.preventDefault();
                const text = e.clipboardData.getData('text/plain');
                if (!text) return;
                const html = text
                  .replace(/\r\n/g, '\n')
                  .split('\n')
                  .map((line) => (line.trim() ? `<div>${escapeHtml(line)}</div>` : '<div><br></div>'))
                  .join('');
                try {
                  document.execCommand('insertHTML', false, html);
                } catch {
                  // fallback
                }
                if (richRef.current) setRichHtml(richRef.current.innerHTML);
              }}
              style={{
                backgroundColor: theme.bg,
                color: theme.text,
                fontFamily: `${fontId}, Cairo, Amiri, system-ui, sans-serif`,
                fontSize: `${fontSize}px`,
                lineHeight,
                textAlign: resolvedAlign as 'right' | 'left' | 'center' | 'justify',
              }}
              className="nova-input min-h-[320px] flex-1 overflow-y-auto p-4 empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 empty:before:pointer-events-none [&_strong]:font-extrabold [&_b]:font-extrabold [&_em]:italic [&_i]:italic [&_u]:underline [&_u]:underline-offset-4 [&_s]:line-through [&_mark]:bg-yellow-200 [&_mark]:text-slate-900 [&_mark]:px-1 [&_mark]:rounded [&_h1]:text-2xl [&_h1]:font-black [&_h1]:my-2 [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:my-2 [&_ul]:list-disc [&_ul]:ps-6 [&_ol]:list-decimal [&_ol]:ps-6 [&_blockquote]:border-s-4 [&_blockquote]:border-[#0f766e] [&_blockquote]:ps-3 [&_blockquote]:my-2 [&_blockquote]:opacity-85"
            />
          ) : (
            <textarea
              ref={textareaRef}
              dir={dirMode}
              rows={14}
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                selectionRef.current = { start: e.target.selectionStart, end: e.target.selectionEnd };
              }}
              onSelect={rememberSelection}
              onKeyUp={rememberSelection}
              onMouseUp={rememberSelection}
              onTouchEnd={rememberSelection}
              onBlur={rememberSelection}
              placeholder={
                ar
                  ? 'اكتب نصك هنا — أو اضغط زر «مرئي» بالأعلى لتطبيق العريض والمائل مباشرة أمام عينيك!'
                  : 'Write Markdown here — or tap Visual above to see Bold/Italic live as you edit!'
              }
              className="nova-input min-h-[320px] flex-1 font-sans text-sm leading-relaxed resize-y"
            />
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
            <span>
              {stats.words} {ar ? 'كلمة' : 'words'}
            </span>
            <span>·</span>
            <span>
              {stats.chars} {ar ? 'حرف' : 'chars'}
            </span>
            <span>·</span>
            <span>
              ~{stats.readMin} {ar ? 'دقيقة قراءة' : 'min read'}
            </span>
            <span>·</span>
            <span>
              ~{stats.estPages} {ar ? 'صفحة متوقعة' : 'est. pages'}
            </span>
          </div>
        </div>

        {/* Live Sandboxed Preview */}
        <div className={`${mobileTab === 'edit' ? 'hidden lg:flex' : 'flex'} flex-col gap-2 min-w-0`}>
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
              <span>{ar ? 'معاينة حية للمستند' : 'Live document preview'}</span>
            </span>
            <span className="tabular-nums text-[11px]">
              {paperId.toUpperCase()} · {ar ? theme.labelAr : theme.labelEn}
            </span>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-200/70 dark:bg-slate-950 p-2 min-h-[352px] flex-1 flex">
            <iframe
              title={ar ? 'معاينة المستند' : 'Document preview'}
              sandbox=""
              srcDoc={previewSrcDoc}
              className="w-full min-h-[336px] flex-1 rounded-lg bg-white border border-slate-300/70 dark:border-slate-800"
            />
          </div>
        </div>
      </div>

      <StatusAlert error={error} success={success} />

      {loading && (
        <ProgressBar
          value={progress}
          label={progressLabel || (ar ? 'جارٍ إنشاء ملف PDF...' : 'Generating PDF...')}
          currentStep={progressMeta?.currentStep}
          totalSteps={progressMeta?.totalSteps}
          elapsedSeconds={progressMeta?.elapsedSeconds}
          estimatedSecondsRemaining={progressMeta?.estimatedSecondsRemaining}
          speedText={progressMeta?.speedText}
          onCancel={() => abortRef.current?.abort()}
        />
      )}

      <button
        type="button"
        disabled={loading || (editorMode === 'visual' ? !richHtml.trim() : !content.trim())}
        onClick={() => void handleGeneratePdf()}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FilePlus2 className="w-4 h-4" />}
        <span>{ar ? 'إنشاء ملف PDF ومعاينة' : 'Generate & Preview PDF'}</span>
      </button>
    </div>
  );
}

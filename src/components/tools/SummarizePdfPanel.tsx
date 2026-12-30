import { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { createWorker } from 'tesseract.js';
import {
  BookOpen,
  Check,
  Compass,
  Copy,
  Download,
  Eye,
  FileText,
  HelpCircle,
  Layers,
  Lightbulb,
  Loader2,
  RefreshCw,
  ScanText,
  Sparkles,
  Table2,
  Target,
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
} from '@/src/lib/pdfWorker';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import {
  buildSmartSummary,
  recommendSummaryPages,
  requestAiSmartSummary,
  type SmartSummaryResult,
  type SummaryDepth,
  type SummaryFocus,
  type SummarySourcePage,
  type SummaryTone,
  type TargetPagesMode,
} from '@/src/lib/smartSummarizer';

const THEME_PRESETS = [
  { id: 'teal', label: 'زمردي احترافي', hex: '#0f766e', soft: '#f0fdfa', border: '#99f6e4' },
  { id: 'navy', label: 'كحلي أكاديمي', hex: '#1e3a8a', soft: '#eff6ff', border: '#bfdbfe' },
  { id: 'slate', label: 'رمادي تنفيذي', hex: '#1e293b', soft: '#f8fafc', border: '#cbd5e1' },
  { id: 'plum', label: 'بنفسجي راقٍ', hex: '#5b21b6', soft: '#f5f3ff', border: '#ddd6fe' },
] as const;

const PDF_FONTS = [
  { id: 'cairo', label: 'القاهرة (Cairo)', css: "'Cairo', system-ui, sans-serif" },
  { id: 'amiri', label: 'أميري (Amiri)', css: "'Amiri', Georgia, serif" },
  { id: 'tajawal', label: 'تجوال (Tajawal)', css: "'Tajawal', system-ui, sans-serif" },
  { id: 'almarai', label: 'المراعي (Almarai)', css: "'Almarai', system-ui, sans-serif" },
] as const;

function buildPlainTextReport(title: string, res: SmartSummaryResult): string {
  const lines: string[] = [];
  lines.push(title);
  lines.push(
    `الصفحات الأصلية: ${res.sourcePages} | كلمات الأصل: ${res.originalWords} | كلمات الملخص: ${res.summaryWords} | نسبة الاختصار: ${res.reductionPct}%`
  );
  lines.push('');

  if (res.oneLineHook) {
    lines.push('=== الفكرة الجوهرية (TL;DR) ===');
    lines.push(res.oneLineHook);
    lines.push('');
  }

  if (res.executiveParagraphs.length > 0) {
    lines.push('=== الملخص التنفيذي ===');
    res.executiveParagraphs.forEach((p) => lines.push(p));
    lines.push('');
  }

  if (res.mainThemes && res.mainThemes.length > 0) {
    lines.push('=== المحاور والأفكار الرئيسية ===');
    res.mainThemes.forEach((th, i) => {
      lines.push(`${i + 1}. ${th.title}`);
      if (th.summary) lines.push(`   ${th.summary}`);
      th.bullets.forEach((b) => lines.push(`   • ${b}`));
      if (th.exampleOrEvidence) lines.push(`   مثال / شاهد: ${th.exampleOrEvidence}`);
    });
    lines.push('');
  }

  if (res.comparisons && res.comparisons.length > 0) {
    lines.push('=== المقارنات والجداول التنظيمية ===');
    res.comparisons.forEach((tbl) => {
      lines.push(`* ${tbl.title}`);
      lines.push(`  ${tbl.columns.join(' | ')}`);
      tbl.rows.forEach((r) => lines.push(`  ${r.join(' | ')}`));
    });
    lines.push('');
  }

  if (res.smartInsights && res.smartInsights.length > 0) {
    lines.push('=== استنتاجات ذكية ونصائح للفهم ===');
    res.smartInsights.forEach((tip) => lines.push(`• ${tip}`));
    lines.push('');
  }

  if (res.keyPoints.length > 0) {
    lines.push('=== أهم النقاط الرئيسية ===');
    res.keyPoints.forEach((kp, i) => lines.push(`${i + 1}. ${kp.text} [ص ${kp.pageNumber}]`));
    lines.push('');
  }
  if (res.figuresAndDates.length > 0) {
    lines.push('=== الأرقام والتواريخ والإحصائيات ===');
    res.figuresAndDates.forEach((kp) => lines.push(`• ${kp.text} [ص ${kp.pageNumber}]`));
    lines.push('');
  }
  if (res.definitions.length > 0) {
    lines.push('=== التعاريف والمفاهيم الأساسية ===');
    res.definitions.forEach((kp) => lines.push(`• ${kp.text} [ص ${kp.pageNumber}]`));
    lines.push('');
  }
  if (res.actionItems.length > 0) {
    lines.push('=== التوصيات والخطوات العملية ===');
    res.actionItems.forEach((kp) => lines.push(`• ${kp.text} [ص ${kp.pageNumber}]`));
    lines.push('');
  }
  if (res.pageDigests.length > 0) {
    lines.push('=== ملخص الصفحات / الفصول ===');
    res.pageDigests.forEach((d) => lines.push(`[${d.label}] ${d.summary}`));
    lines.push('');
  }
  if (res.keywords.length > 0) {
    lines.push('=== الكلمات المفتاحية ===');
    lines.push(res.keywords.map((k) => `${k.term} (${k.count})`).join(' · '));
    lines.push('');
  }
  if (res.questions.length > 0) {
    lines.push('=== أسئلة سريعة للمراجعة ===');
    res.questions.forEach((q, i) => {
      lines.push(`${i + 1}. ${q.question}`);
      if (q.options && q.options.length > 0) {
        q.options.forEach((o, j) => lines.push(`   - (${j + 1}) ${o}`));
      }
      lines.push(`   الإجابة: ${q.answer}`);
    });
  }
  return lines.join('\n');
}

export function SummarizePdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();
  const { lang } = useLanguage();

  const [files, setFiles] = useState<File[]>([]);
  const [sourcePageCount, setSourcePageCount] = useState(0);
  const [manualText, setManualText] = useState('');
  const [docTitle, setDocTitle] = useState('');

  // Extraction & OCR mode
  const [extractionMode, setExtractionMode] = useState<'auto' | 'ocr'>('auto');
  const [ocrLang, setOcrLang] = useState<'ara+eng' | 'ara' | 'eng'>('ara+eng');
  const [offlineOnly, setOfflineOnly] = useState(false);

  // Proportional PDF length, style, focus & depth controls
  const [targetPagesMode, setTargetPagesMode] = useState<TargetPagesMode>('auto');
  const [customTargetPages, setCustomTargetPages] = useState(2);
  const [depth, setDepth] = useState<SummaryDepth>('balanced');
  const [tone, setTone] = useState<SummaryTone>('general');
  const [focus, setFocus] = useState<SummaryFocus>('comprehensive');
  const [customInstructions, setCustomInstructions] = useState('');

  // Rich section toggles
  const [includeExec, setIncludeExec] = useState(true);
  const [includeThemes, setIncludeThemes] = useState(true);
  const [includeComparisons, setIncludeComparisons] = useState(true);
  const [includeInsights, setIncludeInsights] = useState(true);
  const [includeKeyPoints, setIncludeKeyPoints] = useState(true);
  const [includeFigures, setIncludeFigures] = useState(true);
  const [includeDefs, setIncludeDefs] = useState(true);
  const [includeActions, setIncludeActions] = useState(true);
  const [includePageDigest, setIncludePageDigest] = useState(true);
  const [includeKeywords, setIncludeKeywords] = useState(true);
  const [includeQuestions, setIncludeQuestions] = useState(true);

  // PDF visual design
  const [themeId, setThemeId] = useState<string>('teal');
  const [fontId, setFontId] = useState<string>('cairo');
  const [includePageNums, setIncludePageNums] = useState(true);

  // State
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [ocrNotice, setOcrNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<SmartSummaryResult | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'comparisons' | 'pages' | 'quiz'>('overview');
  const [revealedAnswers, setRevealedAnswers] = useState<Record<number, boolean>>({});
  const [selectedMcq, setSelectedMcq] = useState<Record<number, number>>({});
  const [cachedPages, setCachedPages] = useState<SummarySourcePage[] | null>(null);
  const [cachedFileKey, setCachedFileKey] = useState('');

  const theme = useMemo(
    () => THEME_PRESETS.find((t) => t.id === themeId) ?? THEME_PRESETS[0],
    [themeId]
  );
  const font = useMemo(
    () => PDF_FONTS.find((f) => f.id === fontId) ?? PDF_FONTS[0],
    [fontId]
  );

  // Consume cross-tool handoff file
  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setDocTitle(`ملخص ${baseName(incoming.name)}`);
      setSuccess(`تم استلام الملف "${incoming.name}" وجاهز للتلخيص بالذكاء الاصطناعي.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Inspect page count immediately when a PDF is chosen
  useEffect(() => {
    const f = files[0];
    setCachedPages(null);
    setCachedFileKey('');
    setOcrNotice('');
    if (!f) {
      setSourcePageCount(0);
      return;
    }
    setDocTitle(`ملخص ${baseName(f.name)}`);
    let cancelled = false;
    if (f.name.toLowerCase().endsWith('.txt') || f.type === 'text/plain') {
      setSourcePageCount(1);
      return;
    }
    getPdfPageCount(f)
      .then((count) => {
        if (!cancelled) setSourcePageCount(count);
      })
      .catch(() => {
        if (!cancelled) setSourcePageCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [files]);

  const recommendedPages = useMemo(
    () => recommendSummaryPages(sourcePageCount || (manualText.length > 2500 ? 4 : 1)),
    [sourcePageCount, manualText.length]
  );

  /** Run high-accuracy visual OCR on selected PDF pages and clean Arabic output */
  const runVisualOcrForPages = async (
    buf: ArrayBuffer,
    targetPageNumbers: number[],
    autoTriggered: boolean
  ): Promise<SummarySourcePage[]> => {
    setStatusLabel(
      autoTriggered
        ? 'تم اكتشاف خلل في ترميز حروف ملف PDF — جارٍ تهيئة القراءة البصرية (OCR) لإصلاح النص...'
        : 'جارٍ تهيئة محرك القراءة البصرية (OCR)...'
    );
    const pdfDoc = await loadPdfJsDocument(buf);
    const totalTarget = Math.max(1, targetPageNumbers.length);
    const worker = await createWorker(ocrLang, 1, {
      logger: (m: { status?: string; progress?: number }) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          setStatusLabel(`قراءة وتجميع الأحرف العربية بصرياً (${Math.round(m.progress * 100)}%)...`);
        }
      },
    });

    const out: SummarySourcePage[] = [];
    const ocrScale = getAdaptiveRenderScale(totalTarget, 2.6);
    try {
      for (let i = 0; i < targetPageNumbers.length; i++) {
        const pNum = targetPageNumbers[i];
        setStatusLabel(`القراءة البصرية للصفحة ${pNum} (${i + 1} من ${totalTarget})...`);
        const canvas = await renderPageToCanvas(pdfDoc, pNum, ocrScale);
        const res = await worker.recognize(canvas);
        releaseCanvas(canvas);

        const cleaned = fixArabicText((res.data.text || '').trim(), {
          fixSpaces: true,
          fixPunctuation: true,
          removeTatweel: true,
          normalizeAlif: true,
          mergeLines: true,
        });
        out.push({ pageNumber: pNum, text: cleaned });
        setProgress(25 + Math.round(((i + 1) / totalTarget) * 35));
        await yieldToMain();
      }
    } finally {
      await worker.terminate();
      await destroyPdfJsDocument(pdfDoc);
    }
    return out;
  };

  /** Builds a magazine-grade multi-page A4 RTL/LTR PDF summary using safeHtml2Canvas */
  const renderSummaryToPdfBytes = async (
    summary: SmartSummaryResult,
    titleText: string
  ): Promise<{ bytes: Uint8Array; exportedPages: number }> => {
    await ensureArabicFontLoaded();

    const dir = summary.isRtl ? 'rtl' : 'ltr';
    const alignStart = summary.isRtl ? 'right' : 'left';
    const todayStr = new Date().toISOString().slice(0, 10);

    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    host.style.width = '794px';
    host.style.backgroundColor = '#ffffff';
    host.style.zIndex = '-1';
    host.style.pointerEvents = 'none';

    const doc = document.createElement('div');
    doc.setAttribute('dir', dir);
    doc.style.width = '794px';
    doc.style.boxSizing = 'border-box';
    doc.style.padding = '34px 40px';
    doc.style.backgroundColor = '#ffffff';
    doc.style.color = '#0f172a';
    doc.style.fontFamily = font.css;
    doc.style.lineHeight = '1.75';
    doc.style.textAlign = alignStart;

    const addSectionHeading = (label: string, accentHex: string) => {
      const h = document.createElement('div');
      h.style.display = 'flex';
      h.style.alignItems = 'center';
      h.style.gap = '10px';
      h.style.margin = '22px 0 10px 0';
      h.style.paddingBottom = '6px';
      h.style.borderBottom = `2px solid ${theme.border}`;

      const bar = document.createElement('span');
      bar.style.display = 'inline-block';
      bar.style.width = '6px';
      bar.style.height = '20px';
      bar.style.borderRadius = '3px';
      bar.style.backgroundColor = accentHex;
      h.appendChild(bar);

      const text = document.createElement('h2');
      text.textContent = label;
      text.style.margin = '0';
      text.style.fontSize = '19px';
      text.style.fontWeight = '800';
      text.style.color = accentHex;
      text.style.lineHeight = '1.4';
      h.appendChild(text);

      doc.appendChild(h);
    };

    // 1. Header Banner Card
    const banner = document.createElement('div');
    banner.style.backgroundColor = theme.hex;
    banner.style.color = '#ffffff';
    banner.style.borderRadius = '16px';
    banner.style.padding = '24px 28px';
    banner.style.marginBottom = '18px';

    const eyebrow = document.createElement('div');
    const docKindLabel = summary.documentType ? `${summary.documentType} · ` : '';
    eyebrow.textContent = summary.isRtl
      ? `${docKindLabel}${summary.aiPowered ? 'ملخص ذكي بالذكاء الاصطناعي' : 'ملخص ذكي منظم'} · ${todayStr}`
      : `${docKindLabel}${summary.aiPowered ? 'AI Structured Summary' : 'Smart Structured Summary'} · ${todayStr}`;
    eyebrow.style.fontSize = '12px';
    eyebrow.style.fontWeight = '600';
    eyebrow.style.opacity = '0.9';
    eyebrow.style.marginBottom = '6px';
    banner.appendChild(eyebrow);

    const h1 = document.createElement('h1');
    h1.textContent = titleText;
    h1.style.margin = '0';
    h1.style.fontSize = '27px';
    h1.style.fontWeight = '800';
    h1.style.lineHeight = '1.45';
    banner.appendChild(h1);

    const sub = document.createElement('div');
    sub.textContent = summary.isRtl
      ? `تم تحليل وتلخيص ${summary.sourcePages} صفحة أصلية (${summary.originalWords.toLocaleString('en-US')} كلمة) بأسلوب صياغة واضح ومركّز`
      : `Synthesized ${summary.sourcePages} source pages (${summary.originalWords.toLocaleString('en-US')} words) into structured insights`;
    sub.style.fontSize = '13px';
    sub.style.opacity = '0.92';
    sub.style.marginTop = '8px';
    banner.appendChild(sub);
    doc.appendChild(banner);

    // 2. KPI Snapshot Row
    const kpiGrid = document.createElement('div');
    kpiGrid.style.display = 'grid';
    kpiGrid.style.gridTemplateColumns = 'repeat(4, 1fr)';
    kpiGrid.style.gap = '10px';
    kpiGrid.style.marginBottom = '16px';

    const kpis = [
      { label: summary.isRtl ? 'صفحات الأصل' : 'Source Pages', val: String(summary.sourcePages) },
      { label: summary.isRtl ? 'نسبة الاختصار' : 'Reduced By', val: `${summary.reductionPct}%` },
      { label: summary.isRtl ? 'كلمات الملخص' : 'Summary Words', val: String(summary.summaryWords) },
      {
        label: summary.isRtl ? 'وقت قراءة موفّر' : 'Time Saved',
        val: summary.isRtl ? `${summary.readMinutesSaved} د` : `${summary.readMinutesSaved} min`,
      },
    ];
    kpis.forEach((k) => {
      const card = document.createElement('div');
      card.style.backgroundColor = theme.soft;
      card.style.border = `1px solid ${theme.border}`;
      card.style.borderRadius = '12px';
      card.style.padding = '10px 12px';
      card.style.textAlign = 'center';

      const val = document.createElement('div');
      val.textContent = k.val;
      val.style.fontSize = '21px';
      val.style.fontWeight = '800';
      val.style.color = theme.hex;
      val.style.lineHeight = '1.25';
      card.appendChild(val);

      const lbl = document.createElement('div');
      lbl.textContent = k.label;
      lbl.style.fontSize = '11px';
      lbl.style.fontWeight = '700';
      lbl.style.color = '#475569';
      lbl.style.marginTop = '2px';
      card.appendChild(lbl);

      kpiGrid.appendChild(card);
    });
    doc.appendChild(kpiGrid);

    // 2.5 TL;DR Highlight Callout
    if (summary.oneLineHook) {
      const hookBox = document.createElement('div');
      hookBox.style.borderRadius = '12px';
      hookBox.style.padding = '14px 18px';
      hookBox.style.marginBottom = '16px';
      hookBox.style.backgroundColor = '#f8fafc';
      hookBox.style.border = `1px solid ${theme.border}`;

      const hookLbl = document.createElement('div');
      hookLbl.textContent = summary.isRtl ? 'الفكرة الجوهرية في سطور' : 'Core Thesis';
      hookLbl.style.fontSize = '11.5px';
      hookLbl.style.fontWeight = '800';
      hookLbl.style.color = theme.hex;
      hookLbl.style.marginBottom = '4px';
      hookBox.appendChild(hookLbl);

      const hookBody = document.createElement('div');
      hookBody.textContent = summary.oneLineHook;
      hookBody.style.fontSize = '14.5px';
      hookBody.style.fontWeight = '700';
      hookBody.style.color = '#0f172a';
      hookBody.style.lineHeight = '1.75';
      hookBox.appendChild(hookBody);

      doc.appendChild(hookBox);
    }

    // 3. Executive Summary
    if (includeExec && summary.executiveParagraphs.length > 0) {
      addSectionHeading(summary.isRtl ? 'الملخص التنفيذي' : 'Executive Summary', theme.hex);
      const box = document.createElement('div');
      box.style.backgroundColor = theme.soft;
      box.style.border = `1px solid ${theme.border}`;
      box.style.borderRadius = '12px';
      box.style.padding = '14px 18px';
      summary.executiveParagraphs.forEach((para, idx) => {
        const p = document.createElement('p');
        p.textContent = para;
        p.style.margin = idx === 0 ? '0' : '10px 0 0 0';
        p.style.fontSize = '14.5px';
        p.style.color = '#1e293b';
        p.style.lineHeight = '1.85';
        box.appendChild(p);
      });
      doc.appendChild(box);
    }

    // 3.5 Thematic Breakdown Cards (Top AI Summarizer Structure)
    if (includeThemes && summary.mainThemes && summary.mainThemes.length > 0) {
      addSectionHeading(
        summary.isRtl ? 'المحاور والأفكار الرئيسية' : 'Key Themes & Structure',
        theme.hex
      );
      summary.mainThemes.forEach((th, idx) => {
        const card = document.createElement('div');
        card.style.border = '1px solid #e2e8f0';
        card.style.borderRadius = '12px';
        card.style.padding = '12px 16px';
        card.style.marginBottom = '10px';
        card.style.backgroundColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';

        const titleRow = document.createElement('div');
        titleRow.textContent = `${idx + 1}. ${th.title}`;
        titleRow.style.fontSize = '15px';
        titleRow.style.fontWeight = '800';
        titleRow.style.color = theme.hex;
        titleRow.style.marginBottom = '4px';
        card.appendChild(titleRow);

        if (th.summary) {
          const intro = document.createElement('p');
          intro.textContent = th.summary;
          intro.style.margin = '0 0 6px 0';
          intro.style.fontSize = '13.4px';
          intro.style.color = '#334155';
          intro.style.lineHeight = '1.7';
          card.appendChild(intro);
        }

        if (th.bullets.length > 0) {
          const ul = document.createElement('div');
          ul.style.display = 'flex';
          ul.style.flexDirection = 'column';
          ul.style.gap = '4px';
          th.bullets.forEach((b) => {
            const li = document.createElement('div');
            li.textContent = `• ${b}`;
            li.style.fontSize = '13.2px';
            li.style.color = '#0f172a';
            li.style.lineHeight = '1.68';
            ul.appendChild(li);
          });
          card.appendChild(ul);
        }

        if (th.exampleOrEvidence) {
          const ex = document.createElement('div');
          ex.textContent = summary.isRtl
            ? `مثال / شاهد من النص: ${th.exampleOrEvidence}`
            : `Example / Evidence: ${th.exampleOrEvidence}`;
          ex.style.marginTop = '8px';
          ex.style.padding = '7px 10px';
          ex.style.borderRadius = '8px';
          ex.style.backgroundColor = theme.soft;
          ex.style.border = `1px solid ${theme.border}`;
          ex.style.fontSize = '12.4px';
          ex.style.color = '#1e293b';
          ex.style.lineHeight = '1.6';
          card.appendChild(ex);
        }

        doc.appendChild(card);
      });
    }

    // 3.7 Structured Comparison & Stages Tables
    if (includeComparisons && summary.comparisons && summary.comparisons.length > 0) {
      addSectionHeading(
        summary.isRtl ? 'المقارنات والمراحل والجداول المنظمة' : 'Comparison & Stage Matrices',
        theme.hex
      );
      summary.comparisons.forEach((tbl) => {
        const subTitle = document.createElement('div');
        subTitle.textContent = tbl.title;
        subTitle.style.fontSize = '13.8px';
        subTitle.style.fontWeight = '800';
        subTitle.style.color = '#0f172a';
        subTitle.style.margin = '8px 0 6px 0';
        doc.appendChild(subTitle);

        const table = document.createElement('table');
        table.style.width = '100%';
        table.style.borderCollapse = 'collapse';
        table.style.marginBottom = '12px';
        table.style.fontSize = '12.4px';

        const thead = document.createElement('thead');
        const hr = document.createElement('tr');
        tbl.columns.forEach((col) => {
          const thEl = document.createElement('th');
          thEl.textContent = col;
          thEl.style.backgroundColor = theme.hex;
          thEl.style.color = '#ffffff';
          thEl.style.padding = '7px 9px';
          thEl.style.textAlign = alignStart;
          thEl.style.fontWeight = '700';
          thEl.style.border = `1px solid ${theme.hex}`;
          hr.appendChild(thEl);
        });
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        tbl.rows.forEach((row, rIdx) => {
          const tr = document.createElement('tr');
          tr.style.backgroundColor = rIdx % 2 === 0 ? '#ffffff' : '#f8fafc';
          tbl.columns.forEach((_c, cIdx) => {
            const td = document.createElement('td');
            td.textContent = row[cIdx] ?? '—';
            td.style.padding = '6px 9px';
            td.style.border = '1px solid #cbd5e1';
            td.style.color = '#1e293b';
            td.style.lineHeight = '1.55';
            td.style.verticalAlign = 'top';
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        doc.appendChild(table);
      });
    }

    // 3.9 Smart Analytical Insights & Study Tips
    if (includeInsights && summary.smartInsights && summary.smartInsights.length > 0) {
      addSectionHeading(
        summary.isRtl ? 'استنتاجات ذكية ونصائح للفهم والمراجعة' : 'Key Insights & Takeaways',
        theme.hex
      );
      const insBox = document.createElement('div');
      insBox.style.backgroundColor = '#f8fafc';
      insBox.style.border = `1px solid ${theme.border}`;
      insBox.style.borderRadius = '12px';
      insBox.style.padding = '12px 16px';
      summary.smartInsights.forEach((tip, idx) => {
        const line = document.createElement('div');
        line.textContent = `• ${tip}`;
        line.style.fontSize = '13.2px';
        line.style.color = '#1e293b';
        line.style.lineHeight = '1.7';
        if (idx > 0) line.style.marginTop = '5px';
        insBox.appendChild(line);
      });
      doc.appendChild(insBox);
    }

    // 4. Key Takeaways (Numbered Cards with Page Badge)
    if (includeKeyPoints && summary.keyPoints.length > 0) {
      addSectionHeading(
        summary.isRtl ? 'أهم النقاط المستخلصة' : 'Key Takeaways',
        theme.hex
      );
      summary.keyPoints.forEach((kp, idx) => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.alignItems = 'flex-start';
        row.style.gap = '10px';
        row.style.marginBottom = '8px';
        row.style.padding = '9px 12px';
        row.style.borderRadius = '10px';
        row.style.backgroundColor = idx % 2 === 0 ? '#f8fafc' : '#ffffff';
        row.style.border = '1px solid #e2e8f0';

        const num = document.createElement('span');
        num.textContent = String(idx + 1);
        num.style.minWidth = '24px';
        num.style.height = '24px';
        num.style.borderRadius = '999px';
        num.style.backgroundColor = theme.hex;
        num.style.color = '#ffffff';
        num.style.fontSize = '12px';
        num.style.fontWeight = '800';
        num.style.display = 'inline-flex';
        num.style.alignItems = 'center';
        num.style.justifyContent = 'center';
        num.style.marginTop = '2px';
        row.appendChild(num);

        const body = document.createElement('div');
        body.style.flex = '1';
        body.style.fontSize = '13.8px';
        body.style.color = '#0f172a';
        body.style.lineHeight = '1.7';
        body.textContent = kp.text;
        row.appendChild(body);

        const badge = document.createElement('span');
        badge.textContent = summary.isRtl ? `ص ${kp.pageNumber}` : `p.${kp.pageNumber}`;
        badge.style.fontSize = '10.5px';
        badge.style.fontWeight = '700';
        badge.style.color = theme.hex;
        badge.style.backgroundColor = theme.soft;
        badge.style.border = `1px solid ${theme.border}`;
        badge.style.borderRadius = '6px';
        badge.style.padding = '2px 7px';
        badge.style.whiteSpace = 'nowrap';
        badge.style.marginTop = '2px';
        row.appendChild(badge);

        doc.appendChild(row);
      });
    }

    // Helper for clean bullet callout sections
    const addBulletSection = (
      heading: string,
      items: { text: string; pageNumber: number }[],
      accentHex: string,
      bgHex: string,
      borderHex: string
    ) => {
      if (items.length === 0) return;
      addSectionHeading(heading, accentHex);
      const wrap = document.createElement('div');
      wrap.style.backgroundColor = bgHex;
      wrap.style.border = `1px solid ${borderHex}`;
      wrap.style.borderRadius = '12px';
      wrap.style.padding = '12px 16px';
      items.forEach((it, idx) => {
        const line = document.createElement('div');
        line.style.display = 'flex';
        line.style.justifyContent = 'space-between';
        line.style.alignItems = 'flex-start';
        line.style.gap = '10px';
        line.style.padding = '6px 0';
        if (idx > 0) line.style.borderTop = `1px dashed ${borderHex}`;

        const txt = document.createElement('span');
        txt.textContent = `• ${it.text}`;
        txt.style.fontSize = '13.5px';
        txt.style.color = '#1e293b';
        txt.style.lineHeight = '1.7';
        txt.style.flex = '1';
        line.appendChild(txt);

        const pg = document.createElement('span');
        pg.textContent = summary.isRtl ? `ص ${it.pageNumber}` : `p.${it.pageNumber}`;
        pg.style.fontSize = '10px';
        pg.style.fontWeight = '700';
        pg.style.color = accentHex;
        pg.style.whiteSpace = 'nowrap';
        pg.style.marginTop = '3px';
        line.appendChild(pg);

        wrap.appendChild(line);
      });
      doc.appendChild(wrap);
    };

    if (includeFigures) {
      addBulletSection(
        summary.isRtl ? 'الأرقام والتواريخ والأعلام المهمة' : 'Key Figures, Dates & Notable Names',
        summary.figuresAndDates,
        '#b45309',
        '#fffbeb',
        '#fde68a'
      );
    }

    if (includeDefs) {
      addBulletSection(
        summary.isRtl ? 'التعاريف والمفاهيم الأساسية' : 'Core Definitions & Concepts',
        summary.definitions,
        '#1d4ed8',
        '#eff6ff',
        '#bfdbfe'
      );
    }

    if (includeActions) {
      addBulletSection(
        summary.isRtl ? 'الاستنتاجات والخطوات العملية' : 'Recommendations & Action Items',
        summary.actionItems,
        '#047857',
        '#ecfdf5',
        '#a7f3d0'
      );
    }

    // 5. Page-by-Page / Section Digest
    if (includePageDigest && summary.pageDigests.length > 0) {
      addSectionHeading(
        summary.isRtl ? 'ملخص الصفحات والأقسام' : 'Page-by-Page Breakdown',
        theme.hex
      );
      summary.pageDigests.forEach((pd) => {
        const card = document.createElement('div');
        card.style.border = '1px solid #e2e8f0';
        card.style.borderRadius = '10px';
        card.style.padding = '10px 14px';
        card.style.marginBottom = '8px';
        card.style.backgroundColor = '#ffffff';

        const top = document.createElement('div');
        top.style.display = 'flex';
        top.style.alignItems = 'center';
        top.style.justifyContent = 'space-between';
        top.style.gap = '8px';
        top.style.marginBottom = '4px';

        const lbl = document.createElement('span');
        lbl.textContent = pd.label;
        lbl.style.fontSize = '12.5px';
        lbl.style.fontWeight = '800';
        lbl.style.color = theme.hex;
        top.appendChild(lbl);

        if (pd.topKeywords.length > 0) {
          const kw = document.createElement('span');
          kw.textContent = pd.topKeywords.join(' · ');
          kw.style.fontSize = '10.5px';
          kw.style.fontWeight = '600';
          kw.style.color = '#64748b';
          top.appendChild(kw);
        }
        card.appendChild(top);

        const body = document.createElement('p');
        body.textContent = pd.summary;
        body.style.margin = '0';
        body.style.fontSize = '13px';
        body.style.color = '#334155';
        body.style.lineHeight = '1.7';
        card.appendChild(body);

        doc.appendChild(card);
      });
    }

    // 6. Keywords with Frequency Bars
    if (includeKeywords && summary.keywords.length > 0) {
      addSectionHeading(
        summary.isRtl ? 'الكلمات والمصطلحات المفتاحية' : 'Top Keywords',
        theme.hex
      );
      const grid = document.createElement('div');
      grid.style.display = 'grid';
      grid.style.gridTemplateColumns = 'repeat(2, 1fr)';
      grid.style.gap = '8px 16px';
      summary.keywords.forEach((kw) => {
        const item = document.createElement('div');
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.fontSize = '12px';
        row.style.fontWeight = '700';
        row.style.color = '#1e293b';
        row.style.marginBottom = '3px';

        const name = document.createElement('span');
        name.textContent = kw.term;
        row.appendChild(name);

        const cnt = document.createElement('span');
        cnt.textContent = String(kw.count);
        cnt.style.color = theme.hex;
        row.appendChild(cnt);
        item.appendChild(row);

        const track = document.createElement('div');
        track.style.height = '6px';
        track.style.backgroundColor = '#e2e8f0';
        track.style.borderRadius = '999px';
        track.style.overflow = 'hidden';

        const fill = document.createElement('div');
        fill.style.height = '100%';
        fill.style.width = `${Math.max(10, Math.round(kw.weight * 100))}%`;
        fill.style.backgroundColor = theme.hex;
        fill.style.borderRadius = '999px';
        track.appendChild(fill);
        item.appendChild(track);
        grid.appendChild(item);
      });
      doc.appendChild(grid);
    }

    // 7. Quick Review Questions
    if (includeQuestions && summary.questions.length > 0) {
      addSectionHeading(
        summary.isRtl ? 'أسئلة سريعة لاختبار الفهم' : 'Quick Review Questions',
        theme.hex
      );
      summary.questions.forEach((q, i) => {
        const qCard = document.createElement('div');
        qCard.style.padding = '9px 12px';
        qCard.style.marginBottom = '7px';
        qCard.style.borderRadius = '10px';
        qCard.style.border = '1px solid #e2e8f0';
        qCard.style.backgroundColor = '#f8fafc';

        const qt = document.createElement('div');
        qt.textContent = `${i + 1}. ${q.question}`;
        qt.style.fontSize = '13.2px';
        qt.style.fontWeight = '700';
        qt.style.color = '#0f172a';
        qCard.appendChild(qt);

        if (q.options && q.options.length > 0) {
          const optsDiv = document.createElement('div');
          optsDiv.style.marginTop = '5px';
          optsDiv.style.display = 'grid';
          optsDiv.style.gridTemplateColumns = 'repeat(2, 1fr)';
          optsDiv.style.gap = '4px 10px';
          q.options.forEach((opt, j) => {
            const oEl = document.createElement('div');
            oEl.textContent = `${j + 1}) ${opt}`;
            oEl.style.fontSize = '12px';
            oEl.style.color = '#475569';
            optsDiv.appendChild(oEl);
          });
          qCard.appendChild(optsDiv);
        }

        const ans = document.createElement('div');
        ans.textContent = summary.isRtl ? `الإجابة: ${q.answer}` : `Answer: ${q.answer}`;
        ans.style.fontSize = '12.2px';
        ans.style.color = theme.hex;
        ans.style.marginTop = '5px';
        ans.style.fontWeight = '700';
        qCard.appendChild(ans);

        doc.appendChild(qCard);
      });
    }

    host.appendChild(doc);
    document.body.appendChild(host);

    try {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      await yieldToMain();

      const estH = Math.max(200, doc.scrollHeight);
      const safeScale = Math.max(1.5, Math.min(2.1, 12000 / estH));
      const canvas = await safeHtml2Canvas(doc, {
        scale: safeScale,
        width: 794,
        windowWidth: 1024,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        onclone: (_clonedDoc, clonedEl) => {
          const parent = clonedEl.parentElement;
          if (parent) {
            parent.style.position = 'static';
            parent.style.left = '0';
            parent.style.top = '0';
            parent.style.zIndex = '0';
          }
        },
      });

      const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const marginX = 5;
      const marginTop = 6;
      const marginBot = includePageNums ? 11 : 6;
      const availW = pageW - marginX * 2;
      const availH = pageH - marginTop - marginBot;
      const pxPerMm = canvas.width / availW;
      const targetSlicePx = Math.floor(availH * pxPerMm);

      const fullCtx = canvas.getContext('2d', { willReadFrequently: true });

      const findCleanBreak = (desiredY: number) => {
        if (!fullCtx) return Math.min(canvas.height, desiredY);
        const searchUp = Math.min(220, Math.floor(targetSlicePx * 0.25));
        const start = Math.max(40, Math.floor(desiredY - searchUp));
        const end = Math.min(canvas.height - 20, Math.floor(desiredY + 24));
        let bestY = Math.min(canvas.height, desiredY);
        let bestDark = Infinity;
        for (let y = end; y >= start; y -= 2) {
          const row = fullCtx.getImageData(0, y, canvas.width, 1).data;
          let dark = 0;
          for (let x = 24; x < canvas.width - 24; x += 8) {
            const idx = x * 4;
            if (row[idx] < 245 || row[idx + 1] < 245 || row[idx + 2] < 245) dark++;
          }
          if (dark === 0) return y;
          if (dark < bestDark) {
            bestDark = dark;
            bestY = y;
          }
        }
        return bestY;
      };

      let exportedPages = 0;
      if (targetPagesMode === '1' && canvas.height <= targetSlicePx * 1.48) {
        const jpg = await canvasToBytes(canvas, 'image/jpeg', 0.94);
        const fit = Math.min(availW / canvas.width, availH / canvas.height);
        const dw = canvas.width * fit;
        const dh = canvas.height * fit;
        pdf.addImage(jpg, 'JPEG', (pageW - dw) / 2, marginTop, dw, dh, undefined, 'FAST');
        exportedPages = 1;
      } else {
        let yCursor = 0;
        while (yCursor < canvas.height - 10) {
          const isLast = yCursor + targetSlicePx >= canvas.height;
          const breakY = isLast ? canvas.height : findCleanBreak(yCursor + targetSlicePx);
          const sliceH = Math.max(20, breakY - yCursor);

          const pCanvas = document.createElement('canvas');
          pCanvas.width = canvas.width;
          pCanvas.height = sliceH;
          const pCtx = pCanvas.getContext('2d')!;
          pCtx.fillStyle = '#ffffff';
          pCtx.fillRect(0, 0, pCanvas.width, pCanvas.height);
          pCtx.drawImage(canvas, 0, yCursor, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
          const jpg = await canvasToBytes(pCanvas, 'image/jpeg', 0.94);
          releaseCanvas(pCanvas);

          const fit = Math.min(availW / canvas.width, availH / sliceH);
          const dw = canvas.width * fit;
          const dh = sliceH * fit;
          if (exportedPages > 0) pdf.addPage();
          exportedPages++;
          pdf.addImage(jpg, 'JPEG', (pageW - dw) / 2, marginTop, dw, dh, undefined, 'FAST');
          yCursor += sliceH;
          await yieldToMain();
        }
      }

      releaseCanvas(canvas);

      if (includePageNums) {
        for (let p = 1; p <= exportedPages; p++) {
          pdf.setPage(p);
          pdf.setFontSize(9);
          pdf.setTextColor(100, 116, 139);
          pdf.text(`${p} / ${exportedPages}`, pageW / 2, pageH - 4.5, { align: 'center' });
        }
      }

      return {
        bytes: new Uint8Array(pdf.output('arraybuffer')),
        exportedPages,
      };
    } finally {
      host.remove();
    }
  };

  const rebuildPdfOnly = async () => {
    if (!result) return;
    setLoading(true);
    setError('');
    setProgress(55);
    setStatusLabel('جارٍ تحديث تنسيق وبناء ملف PDF...');
    try {
      const file = files[0];
      const resolvedTitle =
        docTitle.trim() ||
        result.suggestedTitle ||
        (file ? `ملخص ${baseName(file.name)}` : 'الملخص الذكي للمستند');
      const { bytes, exportedPages } = await renderSummaryToPdfBytes(result, resolvedTitle);
      const outFilename = `${file ? baseName(file.name) : 'nova'}-summary.pdf`;
      onPreview({
        kind: 'pdf',
        filename: outFilename,
        bytes,
        mime: 'application/pdf',
        originalSize: file?.size,
        originalPages: result.sourcePages,
        summaryNote: `${exportedPages} صفحة تلخيص · اختصار ${result.reductionPct}%`,
      });
      setProgress(100);
      setSuccess(`تم تحديث تصميم ملف التلخيص PDF (${exportedPages} صفحة) بنجاح.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحديث ملف PDF.');
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const runSmartSummarize = async (reuseExisting = false, forceOffline = false) => {
    if (!files[0] && !manualText.trim()) {
      return setError('ارفع ملف PDF أو TXT أولاً، أو الصق النص المراد تلخيصه.');
    }

    const useOfflineMode = forceOffline || offlineOnly;
    setLoading(true);
    setError('');
    setSuccess('');
    if (!reuseExisting && !forceOffline) {
      setOcrNotice('');
    }
    setProgress(8);
    setStatusLabel('جارٍ قراءة وفحص سلامة الحروف داخل المستند...');

    let aiProgressTimer: ReturnType<typeof setInterval> | null = null;
    try {
      let pages: SummarySourcePage[];
      const file = files[0];
      const fileKey = file
        ? `${file.name}|${file.size}|${file.lastModified}|${extractionMode}|${ocrLang}`
        : `text:${manualText.length}`;

      if (cachedPages && cachedFileKey === fileKey) {
        pages = cachedPages;
        setProgress(60);
      } else if (file) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.txt') || file.type === 'text/plain') {
          const text = fixArabicText(await file.text(), {
            fixSpaces: true,
            fixPunctuation: true,
            removeTatweel: true,
          });
          pages = [{ pageNumber: 1, text }];
        } else {
          const buf = await file.arrayBuffer();

          if (extractionMode === 'ocr') {
            const totalPages = await getPdfPageCount(file);
            const allNums = Array.from({ length: Math.max(1, totalPages) }, (_, idx) => idx + 1);
            pages = await runVisualOcrForPages(buf, allNums, false);
            setOcrNotice(
              `تمت قراءة ${pages.length} صفحة بصرياً عبر محرك OCR بدقة عالية لضمان سلامة النص قبل التلخيص.`
            );
          } else {
            const extracted = await extractPdfPagesText(buf, (pct) =>
              setProgress(8 + Math.round(pct * 0.2))
            );
            pages = extracted.map((p) => ({
              pageNumber: p.pageNumber,
              text: fixArabicText(p.text, {
                fixSpaces: true,
                fixPunctuation: true,
                removeTatweel: true,
              }),
            }));

            const combined = pages.map((p) => p.text).join('\n\n').trim();
            const overallCheck = detectGarbledPdfText(combined);
            const badPageNumbers = pages
              .filter((p) => {
                const c = detectGarbledPdfText(p.text);
                return c.isEmpty;
              })
              .map((p) => p.pageNumber);

            if (overallCheck.isEmpty || badPageNumbers.length > 0) {
              const targetNums =
                overallCheck.isEmpty
                  ? pages.map((p) => p.pageNumber)
                  : badPageNumbers;

              const ocrPages = await runVisualOcrForPages(buf, targetNums, true);
              const ocrMap = new Map(ocrPages.map((p) => [p.pageNumber, p.text]));
              pages = pages.map((p) => ({
                pageNumber: p.pageNumber,
                text: ocrMap.get(p.pageNumber) ?? p.text,
              }));

              setOcrNotice(
                overallCheck.isEmpty
                  ? `تم التعرّف الضوئي (OCR) تلقائياً على ${targetNums.length} صفحة مصورة لاستخراج النص قبل التلخيص.`
                  : `يحتوي ملف PDF الأصلي على ترميز خطوط غير قياسي — تمت قراءة ${targetNums.length} صفحة بصرياً (OCR) تلقائياً لضمان وضوح الحروف العربية.`
              );
            }
          }
        }
        setCachedPages(pages);
        setCachedFileKey(fileKey);
        setSourcePageCount(pages.length);
      } else {
        pages = [{ pageNumber: 1, text: manualText.trim() }];
        setCachedPages(pages);
        setCachedFileKey(fileKey);
      }

      const validText = pages.map((p) => p.text).join('\n').trim();
      if (validText.length < 15) {
        throw new Error('لم يتم العثور على نص كافٍ للتلخيص داخل الملف حتى بعد محاولة القراءة البصرية.');
      }

      let summary: SmartSummaryResult;
      if (useOfflineMode) {
        setStatusLabel('جارٍ بناء التلخيص المحلي داخل المتصفح...');
        setProgress(70);
        await yieldToMain();
        summary = buildSmartSummary(pages, {
          targetPagesMode,
          customTargetPages,
          depth,
          includeQuestions,
          lang,
        });
      } else {
        const stageLabels = [
          'جارٍ قراءة البنية التحليلية واستخلاص المحاور الرئيسية...',
          'جارٍ صياغة الملخص التنفيذي وبناء جداول المقارنة...',
          'جارٍ استخراج الشواهد والنقاط المفتاحية وأسئلة المراجعة...',
        ];
        let stepTick = 0;
        setStatusLabel(stageLabels[0]);
        setProgress(66);

        aiProgressTimer = setInterval(() => {
          stepTick++;
          setProgress((prev) => (prev < 83 ? prev + 1 : prev));
          if (stepTick === 5) setStatusLabel(stageLabels[1]);
          if (stepTick === 11) setStatusLabel(stageLabels[2]);
        }, 1200);

        try {
          summary = await requestAiSmartSummary(pages, {
            title: docTitle.trim() || (file ? baseName(file.name) : undefined),
            targetPagesMode,
            customTargetPages,
            depth,
            tone,
            focus,
            customInstructions,
            includeQuestions,
            includePageDigest,
            language: ocrLang === 'eng' ? 'en' : 'auto',
          });
        } finally {
          if (aiProgressTimer) {
            clearInterval(aiProgressTimer);
            aiProgressTimer = null;
          }
        }
      }

      setResult(summary);
      setRevealedAnswers({});
      setSelectedMcq({});
      setActiveTab('overview');

      setStatusLabel('جارٍ تنسيق وبناء ملف PDF الفاخر للملخص...');
      setProgress(86);
      await yieldToMain();

      const resolvedTitle =
        docTitle.trim() ||
        summary.suggestedTitle ||
        (file ? `ملخص ${baseName(file.name)}` : 'الملخص الذكي للمستند');
      if (!docTitle.trim() && summary.suggestedTitle) {
        setDocTitle(summary.suggestedTitle);
      }

      const { bytes, exportedPages } = await renderSummaryToPdfBytes(summary, resolvedTitle);

      const outFilename = `${file ? baseName(file.name) : 'nova'}-summary.pdf`;
      onPreview({
        kind: 'pdf',
        filename: outFilename,
        bytes,
        mime: 'application/pdf',
        originalSize: file?.size,
        originalPages: summary.sourcePages,
        summaryNote: `${exportedPages} صفحة تلخيص · اختصار ${summary.reductionPct}%`,
      });

      setProgress(100);
      setSuccess(
        `تم إنشاء ${summary.aiPowered ? 'التلخيص التحليلي بالذكاء الاصطناعي' : 'الملخص المنظم'} بصيغة PDF (${exportedPages} صفحة من أصل ${summary.sourcePages} صفحة، بنسبة اختصار ${summary.reductionPct}%).`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر إنشاء التلخيص الذكي.');
    } finally {
      if (aiProgressTimer) clearInterval(aiProgressTimer);
      setLoading(false);
      setStatusLabel('');
    }
  };

  return (
    <div className="space-y-4">
      <FileDrop
        accept="application/pdf,.pdf,text/plain,.txt"
        files={files}
        onFilesChange={setFiles}
        label="ارفع ملف PDF أو TXT لتوليد ملخص احترافي بالذكاء الاصطناعي بصيغة PDF"
      />

      {sourcePageCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">
          <span className="inline-flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5" />
            <span>
              حجم المستند: {sourcePageCount} صفحة — الطول المقترح لملف التلخيص:{' '}
              <strong>{recommendedPages} {recommendedPages === 1 ? 'صفحة' : 'صفحات'}</strong>
            </span>
          </span>
        </div>
      )}

      {!files[0] && (
        <div>
          <label className="block text-sm font-bold text-slate-800 dark:text-slate-100 mb-1.5">
            أو الصق النص المراد تلخيصه مباشرة (اختياري)
          </label>
          <textarea
            rows={4}
            dir="auto"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder="الصق المقال أو البحث أو المحاضرة هنا..."
            className="nova-input resize-y"
          />
        </div>
      )}

      {/* Smart Summary Controls */}
      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
        {/* Extraction Mode & Document Language */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              قراءة النص وإصلاح الحروف العربية
            </label>
            <select
              value={extractionMode}
              onChange={(e) => setExtractionMode(e.target.value as 'auto' | 'ocr')}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="auto">تلقائي ذكي (يُفعّل OCR فوراً عند تلف الخط أو المسح الضوئي)</option>
              <option value="ocr">قراءة بصرية OCR دائماً (أدق للكتب المصورة والملازم)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              لغة المستند (لضبط OCR والصياغة)
            </label>
            <select
              value={ocrLang}
              onChange={(e) => setOcrLang(e.target.value as 'ara+eng' | 'ara' | 'eng')}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="ara+eng">عربي + إنجليزي (الافتراضي)</option>
              <option value="ara">عربي فقط</option>
              <option value="eng">إنجليزي فقط</option>
            </select>
          </div>
        </div>

        {/* Summary Tone / Style */}
        <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block">
            أسلوب الصياغة والتلخيص
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'general', label: 'تلخيص ذكي سلس (شامل وواضح)' },
                { id: 'academic', label: 'أسلوب دراسي وأكاديمي (للمذاكرة والاختبارات)' },
                { id: 'executive', label: 'ملخص تنفيذي للأعمال والقرارات' },
              ] as { id: SummaryTone; label: string }[]
            ).map((tOpt) => (
              <button
                key={tOpt.id}
                type="button"
                onClick={() => setTone(tOpt.id)}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  tone === tOpt.id
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {tOpt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Summary Focus & Optional Guidance */}
        <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block">
            تركيز التلخيص الذكي
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'comprehensive', label: 'تلخيص شامل متوازن' },
                { id: 'exam', label: 'للمذاكرة والاختبارات (تعاريف ومقارنات)' },
                { id: 'concepts', label: 'تبسيط المفاهيم والأمثلة' },
                { id: 'keypoints', label: 'نقاط مركّزة عالية الكثافة' },
              ] as { id: SummaryFocus; label: string }[]
            ).map((fOpt) => (
              <button
                key={fOpt.id}
                type="button"
                onClick={() => setFocus(fOpt.id)}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  focus === fOpt.id
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {fOpt.label}
              </button>
            ))}
          </div>
          <input
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            maxLength={320}
            placeholder="توجيه اختياري للذكاء الاصطناعي (مثال: ركّز على الفصل الثاني، أو قارن بين المدارس الأدبية...)"
            className="nova-input py-1.5 text-xs"
          />
        </div>

        {/* Target PDF Pages */}
        <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block">
            عدد صفحات ملف التلخيص (PDF)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'auto', label: `تلقائي حسب الملف (${recommendedPages} ص)` },
                { id: '1', label: 'صفحة 1' },
                { id: '2', label: 'صفحتان' },
                { id: '3', label: '3 صفحات' },
                { id: '5', label: '5 صفحات' },
                { id: 'custom', label: 'مخصص' },
              ] as { id: TargetPagesMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTargetPagesMode(opt.id)}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  targetPagesMode === opt.id
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
            {targetPagesMode === 'custom' && (
              <input
                type="number"
                min={1}
                max={12}
                value={customTargetPages}
                onChange={(e) => setCustomTargetPages(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                className="nova-input w-20 py-1 text-xs font-bold text-center"
                aria-label="عدد الصفحات المخصص"
              />
            )}
          </div>
        </div>

        {/* Depth & Engine option */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">العمق:</span>
            {(
              [
                { id: 'concise', label: 'مكثف وسريع' },
                { id: 'balanced', label: 'متوازن' },
                { id: 'detailed', label: 'شامل ومفصّل' },
              ] as { id: SummaryDepth; label: string }[]
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setDepth(d.id)}
                className={`min-h-[30px] px-2.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  depth === d.id
                    ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={offlineOnly}
              onChange={(e) => setOfflineOnly(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>وضع محلي بدون إنترنت (أوفلاين)</span>
          </label>
        </div>

        {/* Section Toggles */}
        <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block">
            الأقسام المضمّنة في ملف التلخيص
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-xs font-semibold">
            {[
              { label: 'الملخص التنفيذي', state: includeExec, set: setIncludeExec },
              { label: 'المحاور والأفكار الرئيسية', state: includeThemes, set: setIncludeThemes },
              { label: 'جداول المقارنة والمراحل', state: includeComparisons, set: setIncludeComparisons },
              { label: 'نصائح الفهم والاستنتاجات', state: includeInsights, set: setIncludeInsights },
              { label: 'أهم النقاط الرئيسية', state: includeKeyPoints, set: setIncludeKeyPoints },
              { label: 'الأرقام والتواريخ والأعلام', state: includeFigures, set: setIncludeFigures },
              { label: 'التعاريف والمفاهيم', state: includeDefs, set: setIncludeDefs },
              { label: 'الخطوات العملية', state: includeActions, set: setIncludeActions },
              { label: 'ملخص الصفحات', state: includePageDigest, set: setIncludePageDigest },
              { label: 'الكلمات المفتاحية', state: includeKeywords, set: setIncludeKeywords },
              { label: 'أسئلة مراجعة تفاعلية', state: includeQuestions, set: setIncludeQuestions },
            ].map((s) => (
              <label
                key={s.label}
                className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={s.state}
                  onChange={(e) => s.set(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>{s.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Design & Title */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <input
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            placeholder="عنوان التلخيص أعلى PDF..."
            className="nova-input py-1.5 text-xs sm:col-span-1"
          />
          <select
            value={fontId}
            onChange={(e) => setFontId(e.target.value)}
            className="nova-input py-1.5 text-xs"
            aria-label="الخط العربي"
          >
            {PDF_FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">اللون:</span>
            <div className="flex items-center gap-1.5">
              {THEME_PRESETS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.label}
                  aria-label={t.label}
                  onClick={() => setThemeId(t.id)}
                  className={`w-5 h-5 rounded-full cursor-pointer border-2 transition-transform ${
                    themeId === t.id ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: t.hex }}
                />
              ))}
            </div>
            <label className="inline-flex items-center gap-1 text-[10.5px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={includePageNums}
                onChange={(e) => setIncludePageNums(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>ترقيم</span>
            </label>
          </div>
        </div>
      </div>

      {/* Primary Action */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={loading}
          onClick={() => void runSmartSummarize(false)}
          className="nova-btn-primary w-full sm:w-auto"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{offlineOnly ? 'إنشاء الملخص المحلي PDF' : 'تلخيص احترافي بالذكاء الاصطناعي (PDF)'}</span>
        </button>

        {result && (
          <>
            <button
              type="button"
              disabled={loading}
              onClick={() => void rebuildPdfOnly()}
              className="nova-btn-secondary"
            >
              <Eye className="w-4 h-4" />
              <span>تحديث تصميم PDF فقط</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void runSmartSummarize(true)}
              className="nova-btn-secondary"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة التلخيص بالإعدادات الجديدة</span>
            </button>
          </>
        )}
      </div>

      {loading && <ProgressBar value={progress} label={statusLabel || 'جارٍ التلخيص...'} />}

      {ocrNotice && (
        <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs sm:text-sm text-teal-900 dark:text-teal-100 flex items-center gap-2 font-semibold">
          <ScanText className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
          <span>{ocrNotice}</span>
        </div>
      )}

      <StatusAlert error={error} success={success} />

      {error && cachedPages && !offlineOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void runSmartSummarize(true, false)}
            className="nova-btn-secondary text-xs"
          >
            إعادة محاولة التلخيص بالذكاء الاصطناعي
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void runSmartSummarize(true, true)}
            className="nova-btn-secondary text-xs"
          >
            استخدام التلخيص المحلي السريع فوراً (بدون انتظار)
          </button>
        </div>
      )}

      {/* Interactive Structured On-Screen Summary Viewer */}
      {result && (
        <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: 'الصفحات الأصلية', val: `${result.sourcePages} ص` },
              { label: 'نسبة الاختصار', val: `${result.reductionPct}%` },
              {
                label: result.mainThemes?.length ? 'المحاور الرئيسية' : 'النقاط المستخلصة',
                val: String(result.mainThemes?.length || result.keyPoints.length),
              },
              { label: 'وقت موفّر', val: `${result.readMinutesSaved} د` },
            ].map((k) => (
              <div
                key={k.label}
                className="p-2.5 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] text-center"
              >
                <div className="text-lg font-extrabold text-[#0f766e] dark:text-[#2dd4bf]">
                  {k.val}
                </div>
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {k.label}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'overview', label: 'الخلاصة والمحاور', icon: BookOpen },
                  { id: 'comparisons', label: 'المقارنات والمفاهيم', icon: Table2 },
                  { id: 'pages', label: 'النقاط والصفحات', icon: Layers },
                  { id: 'quiz', label: 'اختبار الفهم', icon: HelpCircle },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                      activeTab === tab.id
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const txt = buildPlainTextReport(docTitle || result.suggestedTitle || 'ملخص ذكي', result);
                  await navigator.clipboard.writeText(txt);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="nova-btn-secondary"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'تم النسخ' : 'نسخ الملخص'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    buildPlainTextReport(docTitle || result.suggestedTitle || 'ملخص ذكي', result),
                    `${files[0] ? baseName(files[0].name) : 'nova'}-summary.txt`
                  )
                }
                className="nova-btn-secondary"
              >
                <Download className="w-4 h-4" />
                <span>تحميل TXT</span>
              </button>
            </div>
          </div>

          {activeTab === 'overview' && (
            <div className="space-y-3">
              {result.documentType && (
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  تصنيف المستند: <strong className="text-[#0f766e] dark:text-[#2dd4bf]">{result.documentType}</strong>
                </div>
              )}

              {result.oneLineHook && (
                <div
                  dir={result.isRtl ? 'rtl' : 'ltr'}
                  className="p-3.5 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#99f6e4] dark:border-[#1e4a47] space-y-1"
                >
                  <div className="text-xs font-extrabold text-[#0f766e] dark:text-[#2dd4bf] inline-flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>الفكرة الجوهرية في سطور</span>
                  </div>
                  <p className="text-sm font-bold leading-7 text-slate-900 dark:text-slate-100">
                    {result.oneLineHook}
                  </p>
                </div>
              )}

              <div
                dir={result.isRtl ? 'rtl' : 'ltr'}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <h3 className="text-sm font-extrabold text-[#0f766e] dark:text-[#2dd4bf] inline-flex items-center gap-1.5">
                  <FileText className="w-4 h-4" />
                  <span>الملخص التنفيذي</span>
                </h3>
                {result.executiveParagraphs.map((p, idx) => (
                  <p key={idx} className="text-sm leading-8 text-slate-800 dark:text-slate-200">
                    {p}
                  </p>
                ))}
              </div>

              {result.mainThemes && result.mainThemes.length > 0 && (
                <div dir={result.isRtl ? 'rtl' : 'ltr'} className="space-y-2">
                  {result.mainThemes.map((th, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
                    >
                      <h4 className="text-sm font-extrabold text-[#0f766e] dark:text-[#2dd4bf]">
                        {idx + 1}. {th.title}
                      </h4>
                      {th.summary && (
                        <p className="text-xs sm:text-sm leading-7 text-slate-600 dark:text-slate-300">
                          {th.summary}
                        </p>
                      )}
                      {th.bullets.length > 0 && (
                        <ul className="space-y-1 text-xs sm:text-sm leading-7 text-slate-800 dark:text-slate-200 pt-1">
                          {th.bullets.map((b, j) => (
                            <li key={j}>• {b}</li>
                          ))}
                        </ul>
                      )}
                      {th.exampleOrEvidence && (
                        <div className="mt-2 p-2.5 rounded-lg bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] text-xs text-slate-700 dark:text-slate-200 leading-6">
                          <strong className="text-[#0f766e] dark:text-[#2dd4bf]">مثال / شاهد:</strong>{' '}
                          {th.exampleOrEvidence}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {result.smartInsights && result.smartInsights.length > 0 && (
                <div
                  dir={result.isRtl ? 'rtl' : 'ltr'}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Compass className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                    <span>استنتاجات ذكية ونصائح للفهم</span>
                  </h3>
                  <ul className="space-y-1.5 text-xs sm:text-sm leading-7 text-slate-700 dark:text-slate-200">
                    {result.smartInsights.map((tip, i) => (
                      <li key={i}>• {tip}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {activeTab === 'comparisons' && (
            <div dir={result.isRtl ? 'rtl' : 'ltr'} className="space-y-3">
              {result.comparisons && result.comparisons.length > 0 && (
                <div className="space-y-3">
                  {result.comparisons.map((tbl, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <h3 className="text-sm font-extrabold text-[#0f766e] dark:text-[#2dd4bf]">
                        {tbl.title}
                      </h3>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs sm:text-sm border-collapse">
                          <thead>
                            <tr className="bg-[#0f766e] text-white">
                              {tbl.columns.map((col, cIdx) => (
                                <th key={cIdx} className="p-2 text-start font-bold border border-[#0f766e]">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {tbl.rows.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                className={
                                  rIdx % 2 === 0
                                    ? 'bg-white dark:bg-slate-900'
                                    : 'bg-slate-50 dark:bg-slate-800/60'
                                }
                              >
                                {tbl.columns.map((_c, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="p-2 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 align-top leading-6"
                                  >
                                    {row[cIdx] ?? '—'}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {result.definitions.length > 0 && (
                <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900 space-y-1.5">
                  <h3 className="text-sm font-extrabold text-blue-800 dark:text-blue-300">
                    التعاريف والمفاهيم الأساسية
                  </h3>
                  <ul className="space-y-1 text-sm leading-7 text-slate-800 dark:text-slate-200">
                    {result.definitions.map((d, i) => (
                      <li key={i}>• {d.text}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.figuresAndDates.length > 0 && (
                <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 space-y-1.5">
                  <h3 className="text-sm font-extrabold text-amber-800 dark:text-amber-300">
                    الأرقام والتواريخ والأعلام المهمة
                  </h3>
                  <ul className="space-y-1 text-sm leading-7 text-slate-800 dark:text-slate-200">
                    {result.figuresAndDates.map((f, i) => (
                      <li key={i}>• {f.text}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.actionItems.length > 0 && (
                <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 space-y-1.5">
                  <h3 className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                    الاستنتاجات والخطوات العملية
                  </h3>
                  <ul className="space-y-1 text-sm leading-7 text-slate-800 dark:text-slate-200">
                    {result.actionItems.map((a, i) => (
                      <li key={i}>• {a.text}</li>
                    ))}
                  </ul>
                </div>
              )}

              {!result.comparisons?.length &&
                !result.definitions.length &&
                !result.figuresAndDates.length &&
                !result.actionItems.length && (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    لا توجد جداول مقارنة أو تعاريف منفصلة في هذا المستند.
                  </p>
                )}
            </div>
          )}

          {activeTab === 'pages' && (
            <div dir={result.isRtl ? 'rtl' : 'ltr'} className="space-y-3">
              {result.keyPoints.length > 0 && (
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                  <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                    أهم النقاط الرئيسية ({result.keyPoints.length})
                  </h3>
                  <ul className="space-y-1.5 text-sm leading-7 text-slate-700 dark:text-slate-200">
                    {result.keyPoints.map((kp, i) => (
                      <li key={i} className="flex items-start justify-between gap-2">
                        <span>
                          <strong className="text-[#0f766e] dark:text-[#2dd4bf]">{i + 1}.</strong>{' '}
                          {kp.text}
                        </span>
                        <span className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] whitespace-nowrap shrink-0">
                          ص {kp.pageNumber}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.pageDigests.map((pd, i) => (
                <div
                  key={i}
                  className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0f766e] dark:text-[#2dd4bf]">
                      {pd.label}
                    </span>
                    {pd.topKeywords.length > 0 && (
                      <span className="text-[11px] font-semibold text-slate-500">
                        {pd.topKeywords.join(' · ')}
                      </span>
                    )}
                  </div>
                  <p className="text-sm leading-7 text-slate-700 dark:text-slate-200">{pd.summary}</p>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'quiz' && (
            <div dir={result.isRtl ? 'rtl' : 'ltr'} className="space-y-3">
              {result.questions.length > 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                      اختبار الفهم والمراجعة ({result.questions.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        const allOpen = result.questions.every((_, idx) => revealedAnswers[idx]);
                        const next: Record<number, boolean> = {};
                        if (!allOpen) {
                          result.questions.forEach((_, idx) => {
                            next[idx] = true;
                          });
                        }
                        setRevealedAnswers(next);
                      }}
                      className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer hover:underline"
                    >
                      {result.questions.every((_, idx) => revealedAnswers[idx])
                        ? 'إخفاء جميع الإجابات'
                        : 'إظهار جميع الإجابات'}
                    </button>
                  </div>

                  {result.questions.map((q, i) => {
                    const isShown = Boolean(revealedAnswers[i]);
                    const chosenIdx = selectedMcq[i];
                    return (
                      <div
                        key={i}
                        className="p-3.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2"
                      >
                        <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {i + 1}. {q.question}
                        </div>
                        {q.options && q.options.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                            {q.options.map((o, j) => {
                              const picked = chosenIdx === j;
                              return (
                                <button
                                  key={j}
                                  type="button"
                                  onClick={() => {
                                    setSelectedMcq((prev) => ({ ...prev, [i]: j }));
                                    setRevealedAnswers((prev) => ({ ...prev, [i]: true }));
                                  }}
                                  className={`text-start p-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                                    picked
                                      ? 'border-[#0f766e] bg-[#f0fdfa] dark:bg-[#0d2221] text-[#0f766e] dark:text-[#2dd4bf]'
                                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  {j + 1}) {o}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedAnswers((prev) => ({ ...prev, [i]: !prev[i] }))
                            }
                            className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer hover:underline"
                          >
                            {isShown ? 'إخفاء الإجابة' : 'كشف الإجابة النموذجية'}
                          </button>
                        </div>
                        {isShown && (
                          <div className="p-2.5 rounded-lg bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">
                            الإجابة: {q.answer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-4 text-center">
                  تم تعطيل أسئلة المراجعة — فعّل خيار «أسئلة مراجعة تفاعلية» لتوليد اختبار فهم.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

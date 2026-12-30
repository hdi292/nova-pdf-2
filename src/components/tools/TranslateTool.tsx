import { useEffect, useState } from 'react';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { jsPDF } from 'jspdf';
import { Download, Eye, Languages, Loader2 } from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import {
  baseName,
  canvasToBytes,
  downloadText,
  ensureArabicFontLoaded,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import { extractPdfPagesText } from '@/src/lib/pdfWorker';
import { assertNoFileUpload } from '@/src/lib/privacyGuard';
import { escapeHtml } from '@/src/lib/sanitizeHtml';
import { computeFittedSliceRect, computeSmartCanvasSlices } from '@/src/lib/smartPdfPagination';

const TRANSLATE_LANGS = [
  { code: 'ar', label: 'العربية (Arabic)' },
  { code: 'en', label: 'English' },
  { code: 'zh-CN', label: '中文 (Chinese)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'bn', label: 'বাংলা (Bengali)' },
  { code: 'pt', label: 'Português' },
  { code: 'ru', label: 'Русский' },
  { code: 'ur', label: 'اردو (Urdu)' },
  { code: 'de', label: 'Deutsch' },
  { code: 'tr', label: 'Türkçe' },
];

const RTL_CODES = new Set(['ar', 'ur', 'fa', 'he']);
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

interface TranslatedPage {
  pageNumber: number;
  original: string;
  translated: string;
}

async function translateTextChunk(text: string, sl: string, tl: string): Promise<{ text: string; ok: boolean }> {
  const clean = text.trim();
  if (!clean) return { text: '', ok: true };

  // Primary endpoint: Google Translate public gtx client (plain extracted text only — PDF file stays local)
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sl
    )}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(clean)}`;
    assertNoFileUpload('translate-pdf', url);
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (res.ok) {
      const json = (await res.json()) as unknown[];
      const sentences = Array.isArray(json[0]) ? (json[0] as unknown[][]) : [];
      const joined = sentences
        .map((s) => (Array.isArray(s) && typeof s[0] === 'string' ? s[0] : ''))
        .join('');
      if (joined.trim()) return { text: joined.trim(), ok: true };
    }
  } catch {
    // Fallback below
  }

  // Fallback endpoint: MyMemory (requires explicit source lang if auto)
  try {
    const pairSrc = sl === 'auto' ? (RTL_RE.test(clean) ? 'ar' : 'en') : sl.split('-')[0];
    const pairDst = tl.split('-')[0];
    if (pairSrc !== pairDst) {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
        clean.slice(0, 480)
      )}&langpair=${encodeURIComponent(`${pairSrc}|${pairDst}`)}`;
      assertNoFileUpload('translate-pdf', url);
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const data = (await res.json()) as { responseData?: { translatedText?: string } };
        const out = data?.responseData?.translatedText;
        if (out && out.trim()) return { text: out.trim(), ok: true };
      }
    }
  } catch {
    // Handled gracefully below
  }

  return { text: clean, ok: false };
}

async function translateLongText(text: string, sl: string, tl: string): Promise<{ text: string; ok: boolean }> {
  const maxChunk = 1200;
  const paragraphs = text.split(/\n+/);
  const chunks: string[] = [];
  let buf = '';
  for (const p of paragraphs) {
    if ((buf + '\n' + p).length > maxChunk && buf) {
      chunks.push(buf);
      buf = p;
    } else {
      buf = buf ? `${buf}\n${p}` : p;
    }
  }
  if (buf) chunks.push(buf);

  const outParts: string[] = [];
  let allOk = true;
  for (let i = 0; i < chunks.length; i++) {
    const res = await translateTextChunk(chunks[i], sl, tl);
    if (!res.ok) allOk = false;
    outParts.push(res.text);
    if (i < chunks.length - 1) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return { text: outParts.join('\n\n'), ok: allOk };
}

export function TranslateTool({ onPreview }: { onPreview: PreviewHandler }) {
  const { lang, x } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFiles] = useState<File[]>([]);
  const [rawInput, setRawInput] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState(lang === 'ar' ? 'en' : 'ar');
  const [exportMode, setExportMode] = useState<'translated' | 'bilingual' | 'txt'>('translated');
  const [pages, setPages] = useState<TranslatedPage[]>([]);

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(x.handoffReceived.replace('{name}', incoming.name));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runTranslate = async () => {
    if (!files[0] && !rawInput.trim()) {
      return setError(x.errEnterText);
    }
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(8);
    onPreview(null);

    try {
      let sourcePages: { pageNumber: number; text: string }[] = [];
      if (files[0]) {
        const extracted = await extractPdfPagesText(await files[0].arrayBuffer(), (p) =>
          setProgress(Math.round(5 + p * 0.25))
        );
        sourcePages = extracted.slice(0, 25).map((p) => ({
          pageNumber: p.pageNumber,
          text: p.text,
        }));
      } else {
        sourcePages = [{ pageNumber: 1, text: rawInput.trim() }];
      }

      const translatedList: TranslatedPage[] = [];
      let networkOk = true;
      const total = Math.max(1, sourcePages.length);

      for (let i = 0; i < sourcePages.length; i++) {
        const sp = sourcePages[i];
        if (!sp.text.trim()) {
          translatedList.push({ pageNumber: sp.pageNumber, original: '', translated: '' });
        } else {
          const res = await translateLongText(sp.text, sourceLang, targetLang);
          if (!res.ok) networkOk = false;
          translatedList.push({
            pageNumber: sp.pageNumber,
            original: sp.text,
            translated: res.text,
          });
        }
        setProgress(Math.round(30 + ((i + 1) / total) * 65));
        await yieldToMain();
      }

      setPages(translatedList);
      setProgress(100);
      if (!networkOk) {
        setError(f.trNetworkFallbackNote);
      } else {
        setSuccess(x.processSuccess);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  const runExport = async () => {
    if (pages.length === 0) return;
    const base = files[0] ? baseName(files[0].name) : 'nova-translation';

    if (exportMode === 'txt') {
      const txt = pages
        .map((p) => `--- ${x.pageLabel} ${p.pageNumber} ---\n${p.translated}`)
        .join('\n\n');
      downloadText(txt, `${base}-${targetLang}.txt`);
      setSuccess(x.processSuccess);
      return;
    }

    setLoading(true);
    setError('');
    setProgress(20);
    const container = document.createElement('div');
    const fallbackUrls: string[] = [];
    try {
      const targetRtl = RTL_CODES.has(targetLang.split('-')[0]);
      const isBilingual = exportMode === 'bilingual';
      const widthPx = isBilingual ? 1122 : 794;

      const pdf = new jsPDF({
        orientation: isBilingual ? 'l' : 'p',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });
      const pw = pdf.internal.pageSize.getWidth();
      const ph = pdf.internal.pageSize.getHeight();
      const padMm = 6;

      container.style.cssText = `
        position: fixed; top: 0; left: -12000px;
        width: ${widthPx}px; padding: 28px 34px;
        background: #ffffff; color: #0f172a;
        font-family: "Cairo", "Amiri", "Noto Sans", system-ui, sans-serif;
        box-sizing: border-box;
        opacity: 1; visibility: visible; pointer-events: none; z-index: -1;
        overflow: visible;
      `;
      document.body.appendChild(container);
      await ensureArabicFontLoaded('Cairo');
      await ensureArabicFontLoaded('Amiri');

      let totalOutPages = 0;

      // Render EACH translated page cleanly onto its own PDF page (no cross-page mid-line cuts!)
      for (let pi = 0; pi < pages.length; pi++) {
        const p = pages[pi];
        const origRtl = RTL_RE.test(p.original);
        if (isBilingual) {
          container.innerHTML = `
            <section style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;background:#ffffff;">
              <div style="background:#f0fdfa;padding:9px 16px;border-bottom:1px solid #cbd5e1;font-weight:800;font-size:13.5px;color:#0f766e;text-align:center;">
                ${escapeHtml(`${x.pageLabel} ${p.pageNumber} / ${pages.length}`)}
              </div>
              <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0;width:100%;box-sizing:border-box;">
                <div dir="${origRtl ? 'rtl' : 'ltr'}" style="min-width:0;padding:16px 18px;border-inline-end:1px solid #e2e8f0;font-size:13px;line-height:1.72;color:#334155;white-space:pre-wrap;overflow-wrap:break-word;word-break:break-word;box-sizing:border-box;">${escapeHtml(p.original || '—')}</div>
                <div dir="${targetRtl ? 'rtl' : 'ltr'}" style="min-width:0;padding:16px 18px;font-size:13px;line-height:1.72;color:#0f172a;white-space:pre-wrap;overflow-wrap:break-word;word-break:break-word;box-sizing:border-box;">${escapeHtml(p.translated || '—')}</div>
              </div>
            </section>
          `;
        } else {
          container.innerHTML = `
            <section dir="${targetRtl ? 'rtl' : 'ltr'}" style="width:100%;box-sizing:border-box;padding:18px 22px;border:1px solid #e2e8f0;border-radius:10px;background:#ffffff;">
              <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1.5px solid #0f766e;padding-bottom:8px;margin-bottom:14px;font-size:12.5px;font-weight:800;color:#0f766e;">
                <span>${escapeHtml(`${x.pageLabel} ${p.pageNumber}`)}</span>
                <span>${p.pageNumber} / ${pages.length}</span>
              </div>
              <div style="font-size:14.5px;line-height:1.82;white-space:pre-wrap;overflow-wrap:break-word;word-break:break-word;">${escapeHtml(p.translated || '—')}</div>
            </section>
          `;
        }

        await yieldToMain();
        const estHeight = Math.max(1, container.scrollHeight || 900);
        const safeScale = Math.max(1.2, Math.min(2.0, 12000 / estHeight));
        const canvas = await safeHtml2Canvas(container, {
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

        try {
          const availW = pw - padMm * 2;
          const availH = ph - padMm * 2;
          const pxPerMm = canvas.width / availW;
          const maxSlicePx = Math.max(160, Math.floor(availH * pxPerMm));
          // Keep each translated source page on 1 complete sheet (auto-fit up to 1.65x height)
          const slices = computeSmartCanvasSlices(canvas, {
            maxSlicePx,
            bgHex: '#ffffff',
            minFillRatio: 0.35,
            fitSinglePageRatio: 1.65,
          });

          for (const sl of slices) {
            const pc = document.createElement('canvas');
            pc.width = canvas.width;
            pc.height = Math.max(1, sl.height);
            const pCtx = pc.getContext('2d')!;
            pCtx.fillStyle = '#ffffff';
            pCtx.fillRect(0, 0, pc.width, pc.height);
            pCtx.drawImage(canvas, 0, sl.startY, canvas.width, sl.height, 0, 0, canvas.width, sl.height);
            const jpg = await canvasToBytes(pc, 'image/jpeg', 0.96);
            releaseCanvas(pc);

            const copyB = new Uint8Array(jpg.byteLength);
            copyB.set(jpg);
            fallbackUrls.push(URL.createObjectURL(new Blob([copyB], { type: 'image/jpeg' })));

            const rect = computeFittedSliceRect({
              sliceWidthPx: canvas.width,
              sliceHeightPx: sl.height,
              pageWidthMm: pw,
              pageHeightMm: ph,
              padXMm: padMm,
              padYMm: padMm,
            });
            if (totalOutPages > 0) pdf.addPage();
            pdf.setFillColor(255, 255, 255);
            pdf.rect(0, 0, pw, ph, 'F');
            pdf.addImage(jpg, 'JPEG', rect.x, rect.y, rect.w, rect.h, undefined, 'FAST');
            totalOutPages += 1;
            await yieldToMain();
          }
        } finally {
          releaseCanvas(canvas);
        }
        setProgress(Math.round(35 + ((pi + 1) / pages.length) * 60));
      }

      const out = new Uint8Array(pdf.output('arraybuffer'));
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${base}-${isBilingual ? 'bilingual' : targetLang}.pdf`,
        bytes: out,
        mime: 'application/pdf',
        fallbackPages: fallbackUrls,
        summaryNote: `${totalOutPages} ${x.pagesWord}`,
      });
      setSuccess(x.processSuccess);
    } catch {
      fallbackUrls.forEach((u) => URL.revokeObjectURL(u));
      setError(x.errPdfRead);
    } finally {
      container.remove();
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <FileDrop files={files} onFilesChange={setFiles} accept="application/pdf,.pdf" multiple={false} />

      {!files[0] && (
        <textarea
          rows={5}
          dir="auto"
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder={f.trInputPlaceholder}
          className="nova-input resize-y"
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
            {f.trSourceLang}
          </label>
          <select value={sourceLang} onChange={(e) => setSourceLang(e.target.value)} className="nova-input">
            <option value="auto">{f.trAutoDetect}</option>
            {TRANSLATE_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
            {f.trTargetLang}
          </label>
          <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)} className="nova-input">
            {TRANSLATE_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
            {f.trExportMode}
          </label>
          <select
            value={exportMode}
            onChange={(e) => setExportMode(e.target.value as typeof exportMode)}
            className="nova-input"
          >
            <option value="translated">{f.trModeTranslatedPdf}</option>
            <option value="bilingual">{f.trModeBilingualPdf}</option>
            <option value="txt">{f.trModeTxt}</option>
          </select>
        </div>
      </div>

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={loading || (!files[0] && !rawInput.trim())}
          onClick={runTranslate}
          className="nova-btn-primary"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Languages className="w-4 h-4" />}
          <span>{f.trTranslateBtn}</span>
        </button>

        {pages.length > 0 && (
          <button
            type="button"
            disabled={loading}
            onClick={runExport}
            className="nova-btn-secondary"
          >
            {exportMode === 'txt' ? <Download className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            <span>{exportMode === 'txt' ? x.downloadTxt : f.trExportPdfBtn}</span>
          </button>
        )}
      </div>

      {pages.length > 0 && (
        <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          {pages.map((pg, idx) => (
            <div
              key={pg.pageNumber}
              className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            >
              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-500 tabular-nums">
                  {x.pageLabel} {pg.pageNumber}
                </div>
                <textarea
                  rows={5}
                  dir="auto"
                  readOnly
                  value={pg.original}
                  className="nova-input text-xs opacity-80 resize-y"
                />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">
                  {targetLang.toUpperCase()} · {x.pageLabel} {pg.pageNumber}
                </div>
                <textarea
                  rows={5}
                  dir="auto"
                  value={pg.translated}
                  onChange={(e) =>
                    setPages((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, translated: e.target.value } : item))
                    )
                  }
                  className="nova-input text-xs resize-y"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

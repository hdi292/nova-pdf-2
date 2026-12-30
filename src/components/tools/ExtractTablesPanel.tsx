import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { createWorker } from 'tesseract.js';
import {
  ArrowLeftRight,
  Check,
  Combine,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Hash,
  Loader2,
  Plus,
  ScanText,
  Search,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import {
  baseName,
  detectGarbledPdfText,
  downloadText,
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
  type ExtractedPage,
  type PdfTextLine,
} from '@/src/lib/pdfWorker';
import { escapeCsvCell } from '@/src/lib/sanitizeHtml';
import {
  computeNumericColumnStats,
  extractTablesFromPages,
  parsePageRangeFilter,
  tablesToObjectsJson,
  tableToMarkdown,
  toWesternDigits,
  type ExtractedTableData,
  type TableExtractionMode,
} from '@/src/lib/tableExtractor';

function buildXlsxBytes(tables: ExtractedTableData[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  tables.forEach((tbl, idx) => {
    const ws = XLSX.utils.aoa_to_sheet(tbl.rows);
    if (tbl.isRtl) {
      ws['!views'] = [{ rightToLeft: true }];
    }

    // Auto-calculate clean column widths so Arabic & numeric headers aren't clipped
    const colCount = Math.max(1, ...tbl.rows.map((r) => r.length));
    const colWidths: { wch: number }[] = [];
    for (let c = 0; c < colCount; c++) {
      let maxLen = 10;
      for (const r of tbl.rows) {
        const len = (r[c] || '').length;
        if (len > maxLen) maxLen = len;
      }
      colWidths.push({ wch: Math.min(48, maxLen + 4) });
    }
    ws['!cols'] = colWidths;

    let sheetName = `Table_${idx + 1}`;
    if (usedNames.has(sheetName)) sheetName = `Sheet_${idx + 1}`;
    usedNames.add(sheetName);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  });

  const arr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(arr);
}

export function ExtractTablesPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();
  const { x } = useLanguage();

  const [files, setFiles] = useState<File[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [pageRange, setPageRange] = useState('');
  const [mode, setMode] = useState<TableExtractionMode>('smart');
  const [ocrMode, setOcrMode] = useState<'auto' | 'ocr'>('auto');
  const [ocrLang, setOcrLang] = useState<'ara+eng' | 'ara' | 'eng'>('ara+eng');
  const [mergeMultiPage, setMergeMultiPage] = useState(true);
  const [cleanArabic, setCleanArabic] = useState(true);
  const [normalizeDigits, setNormalizeDigits] = useState(false);

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [ocrNotice, setOcrNotice] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [tables, setTables] = useState<ExtractedTableData[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedTsv, setCopiedTsv] = useState(false);
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`${x.receivedFile}: "${incoming.name}"`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const f = files[0];
    setOcrNotice('');
    if (!f) {
      setTotalPages(0);
      return;
    }
    let cancelled = false;
    getPdfPageCount(f)
      .then((cnt) => {
        if (!cancelled) setTotalPages(cnt);
      })
      .catch(() => {
        if (!cancelled) setTotalPages(0);
      });
    return () => {
      cancelled = true;
    };
  }, [files]);

  const runOcrSpatialPages = async (
    buf: ArrayBuffer,
    targetPageNums: number[]
  ): Promise<ExtractedPage[]> => {
    setStatusLabel('تهيئة القراءة البصرية المكانية للجداول (OCR)...');
    const pdfDoc = await loadPdfJsDocument(buf);
    const worker = await createWorker(ocrLang, 1);
    const scale = getAdaptiveRenderScale(targetPageNums.length, 2.5);
    const invScale = 1 / Math.max(0.5, scale);
    const resultPages: ExtractedPage[] = [];

    try {
      for (let i = 0; i < targetPageNums.length; i++) {
        const pNum = targetPageNums[i];
        setStatusLabel(`قراءة خلايا الجدول بصرياً في صفحة ${pNum} (${i + 1} من ${targetPageNums.length})...`);
        const canvas = await renderPageToCanvas(pdfDoc, pNum, scale);
        const res = await worker.recognize(canvas, {}, { blocks: true });
        releaseCanvas(canvas);

        const lines: PdfTextLine[] = [];
        const blocks = res.data.blocks || [];
        for (const blk of blocks) {
          for (const para of blk.paragraphs || []) {
            for (const ln of para.lines || []) {
              const items = (ln.words || [])
                .map((w) => ({
                  x: Math.round(w.bbox.x0 * invScale),
                  w: Math.max(4, Math.round((w.bbox.x1 - w.bbox.x0) * invScale)),
                  text: w.text.trim(),
                }))
                .filter((w) => w.text.length > 0);
              if (items.length > 0) {
                lines.push({
                  y: Math.round(ln.bbox.y0 * invScale),
                  items,
                  text: items.map((it) => it.text).join(' '),
                });
              }
            }
          }
        }

        // Fallback if blocks were empty
        if (lines.length === 0 && res.data.text.trim()) {
          res.data.text
            .split(/\r?\n/)
            .map((t) => t.trim())
            .filter(Boolean)
            .forEach((txt, idx) => {
              const chunks = txt.split(/\s{2,}|\t+/).filter(Boolean);
              lines.push({
                y: idx * 20,
                text: txt,
                items: chunks.map((c, ci) => ({
                  x: ci * 120,
                  w: Math.max(20, c.length * 6),
                  text: c,
                })),
              });
            });
        }

        resultPages.push({
          pageNumber: pNum,
          lines,
          text: lines.map((l) => l.text).join('\n'),
        });
        setProgress(25 + Math.round(((i + 1) / Math.max(1, targetPageNums.length)) * 55));
        await yieldToMain();
      }
    } finally {
      await worker.terminate();
      await destroyPdfJsDocument(pdfDoc);
    }
    return resultPages;
  };

  const publishPreview = (nextTables: ExtractedTableData[], message: string) => {
    if (!files[0] || nextTables.length === 0) return;
    const xlsxBytes = buildXlsxBytes(nextTables);
    const active = nextTables[Math.min(activeIdx, nextTables.length - 1)] || nextTables[0];
    onPreview({
      kind: 'xlsx',
      filename: `${baseName(files[0].name)}-tables.xlsx`,
      bytes: xlsxBytes,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      originalSize: files[0].size,
      summaryNote: `${nextTables.length} جدول · ${active.rows.length} صف`,
      tableRows: active.rows,
    });
    setSuccess(message);
  };

  const runExtract = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setOcrNotice('');
    setSearchQuery('');
    setEditingCell(null);
    setProgress(8);
    setStatusLabel('جارٍ تحليل بنية الصفحات وتحديد إحداثيات الأعمدة...');

    try {
      const buf = await files[0].arrayBuffer();
      const docCount = totalPages || (await getPdfPageCount(files[0]));
      const allowedPages = parsePageRangeFilter(pageRange, docCount);

      let pages: ExtractedPage[];
      if (ocrMode === 'ocr') {
        const targets = allowedPages
          ? Array.from(allowedPages).sort((a, b) => a - b)
          : Array.from({ length: Math.max(1, docCount) }, (_, i) => i + 1);
        pages = await runOcrSpatialPages(buf, targets);
        setOcrNotice(`تم مسح ${pages.length} صفحة بصرياً واستخراج الجداول بتقنية OCR المكانية.`);
      } else {
        const allExtracted = await extractPdfPagesText(buf, (pct) =>
          setProgress(8 + Math.round(pct * 0.45))
        );
        pages = allowedPages
          ? allExtracted.filter((p) => allowedPages.has(p.pageNumber))
          : allExtracted;

        const badPages = pages
          .filter((p) => {
            const check = detectGarbledPdfText(p.text);
            return check.isEmpty;
          })
          .map((p) => p.pageNumber);

        if (badPages.length > 0) {
          const ocrPages = await runOcrSpatialPages(buf, badPages);
          const map = new Map(ocrPages.map((op) => [op.pageNumber, op]));
          pages = pages.map((p) => map.get(p.pageNumber) ?? p);
          setOcrNotice(
            `تم تفعيل القراءة البصرية المكانية (OCR) تلقائياً لـ ${badPages.length} صفحة (مصورة أو بترميز خط غير قياسي) لضمان دقة الخلايا.`
          );
        }
      }

      setStatusLabel('جارٍ محاذاة الأعمدة وتنظيم الصفوف...');
      setProgress(88);
      await yieldToMain();

      const extracted = extractTablesFromPages(pages, {
        mode,
        mergeMultiPage,
        cleanArabic,
        normalizeDigits,
      });

      setTables(extracted);
      setActiveIdx(0);
      setProgress(100);

      if (extracted.length === 0) {
        setError('لم يتم العثور على جداول أو صفوف نصية واضحة في الصفحات المحددة.');
      } else {
        publishPreview(
          extracted,
          `تم استخراج ${extracted.length} ${extracted.length === 1 ? 'جدول' : 'جداول'} بمحاذاة الأعمدة وتجهيز ملف Excel.`
        );
      }
    } catch {
      setError(x.invalidPdf);
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const safeIdx = tables.length > 0 ? Math.min(activeIdx, tables.length - 1) : 0;
  const activeTable = tables[safeIdx];

  const updateActiveRows = (updater: (rows: string[][]) => string[][]) => {
    setTables((prev) =>
      prev.map((t, idx) => (idx === safeIdx ? { ...t, rows: updater(t.rows) } : t))
    );
  };

  const flipActiveColumns = () => {
    updateActiveRows((rows) => rows.map((r) => [...r].reverse()));
    setSuccess('تم عكس ترتيب الأعمدة للجدول الحالي.');
  };

  const cleanActiveArabic = () => {
    updateActiveRows((rows) =>
      rows.map((r) =>
        r.map((cell) =>
          fixArabicText(cell, {
            fixSpaces: true,
            fixPunctuation: true,
            removeTatweel: true,
          })
        )
      )
    );
    setSuccess('تم إصلاح وتنسيق النصوص العربية داخل جميع خلايا الجدول.');
  };

  const normalizeActiveDigits = () => {
    updateActiveRows((rows) => rows.map((r) => r.map((cell) => toWesternDigits(cell))));
    setSuccess('تم توحيد جميع الأرقام لتتوافق مع معادلات Excel.');
  };

  const removeEmptyRowsAndCols = () => {
    updateActiveRows((rows) => {
      const nonEmptyRows = rows.filter((r) => r.some((c) => c.trim().length > 0));
      if (nonEmptyRows.length === 0) return rows;
      const maxCols = Math.max(...nonEmptyRows.map((r) => r.length));
      const keepCols: number[] = [];
      for (let c = 0; c < maxCols; c++) {
        if (nonEmptyRows.some((r) => (r[c] || '').trim().length > 0)) keepCols.push(c);
      }
      return nonEmptyRows.map((r) => keepCols.map((ci) => r[ci] || ''));
    });
    setSuccess('تم تنظيف الصفوف والأعمدة الفارغة.');
  };

  const mergeWithNextTable = () => {
    if (safeIdx >= tables.length - 1) return;
    setTables((prev) => {
      const curr = prev[safeIdx];
      const next = prev[safeIdx + 1];
      const maxCols = Math.max(curr.rows[0]?.length || 0, next.rows[0]?.length || 0);
      const pad = (r: string[]) => Array.from({ length: maxCols }, (_, i) => r[i] ?? '');
      const currHeader = curr.rows[0]?.join('|') || '';
      const nextHeader = next.rows[0]?.join('|') || '';
      const appendRows =
        currHeader && currHeader === nextHeader ? next.rows.slice(1) : next.rows;
      const merged: ExtractedTableData = {
        ...curr,
        pageEnd: Math.max(curr.pageEnd, next.pageEnd),
        name: `${curr.name} + ${next.pageEnd}`,
        rows: [...curr.rows.map(pad), ...appendRows.map(pad)],
      };
      return [...prev.slice(0, safeIdx), merged, ...prev.slice(safeIdx + 2)];
    });
    setSuccess('تم دمج الجدول مع الجدول التالي في ورقة واحدة.');
  };

  const deleteColumn = (colIdx: number) => {
    if (!activeTable || (activeTable.rows[0]?.length || 0) <= 1) return;
    updateActiveRows((rows) => rows.map((r) => r.filter((_, ci) => ci !== colIdx)));
  };

  const deleteRow = (rowIdx: number) => {
    if (!activeTable || activeTable.rows.length <= 1) return;
    updateActiveRows((rows) => rows.filter((_, ri) => ri !== rowIdx));
  };

  const addEmptyRow = () => {
    if (!activeTable) return;
    const cols = Math.max(1, activeTable.rows[0]?.length || 1);
    updateActiveRows((rows) => [...rows, new Array<string>(cols).fill('')]);
  };

  const deleteActiveTable = () => {
    if (tables.length <= 1) return;
    setTables((prev) => prev.filter((_, idx) => idx !== safeIdx));
    setActiveIdx((prev) => Math.max(0, prev - 1));
  };

  const filteredIndexedRows = useMemo(() => {
    if (!activeTable) return [];
    const q = searchQuery.trim().toLowerCase();
    return activeTable.rows
      .map((row, idx) => ({ row, idx }))
      .filter(({ row, idx }) => {
        if (!q || idx === 0) return true;
        return row.some((c) => c.toLowerCase().includes(q));
      });
  }, [activeTable, searchQuery]);

  const numericStats = useMemo(
    () => (activeTable ? computeNumericColumnStats(activeTable.rows) : []),
    [activeTable]
  );

  const exportCsvWithBom = () => {
    const csv =
      '\uFEFF' +
      tables
        .map((t) =>
          t.rows.map((r) => r.map((c) => escapeCsvCell(c)).join(',')).join('\n')
        )
        .join('\n\n');
    downloadText(
      csv,
      `${files[0] ? baseName(files[0].name) : 'nova'}-tables.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const exportJson = () => {
    const data =
      tables.length === 1
        ? tablesToObjectsJson(tables[0].rows)
        : tables.map((t) => ({
            name: t.name,
            pages: `${t.pageStart}-${t.pageEnd}`,
            records: tablesToObjectsJson(t.rows),
          }));
    downloadText(
      JSON.stringify(data, null, 2),
      `${files[0] ? baseName(files[0].name) : 'nova'}-tables.json`,
      'application/json;charset=utf-8'
    );
  };

  const exportMarkdown = () => {
    const md = tables.map((t) => `## ${t.name}\n\n${tableToMarkdown(t.rows)}`).join('\n\n');
    downloadText(
      md,
      `${files[0] ? baseName(files[0].name) : 'nova'}-tables.md`,
      'text/markdown;charset=utf-8'
    );
  };

  const copyForSpreadsheet = async () => {
    if (!activeTable) return;
    const tsv = activeTable.rows
      .map((r) => r.map((c) => c.replace(/\t|\r?\n/g, ' ')).join('\t'))
      .join('\n');
    await navigator.clipboard.writeText(tsv);
    setCopiedTsv(true);
    setTimeout(() => setCopiedTsv(false), 1800);
  };

  return (
    <div className="space-y-4">
      <FileDrop files={files} onFilesChange={setFiles} />

      {/* Extraction Configuration */}
      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              دقة اكتشاف الأعمدة
            </label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as TableExtractionMode)}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="smart">تلقائي ذكي بمحاذاة الأعمدة (موصى به)</option>
              <option value="strict">جداول بيانات صريحة (3 أعمدة فأكثر)</option>
              <option value="relaxed">مرن للفواتير والقوائم الثنائية</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              وضع القراءة والـ OCR
            </label>
            <select
              value={ocrMode}
              onChange={(e) => setOcrMode(e.target.value as 'auto' | 'ocr')}
              className="nova-input py-1.5 text-xs font-semibold"
            >
              <option value="auto">تلقائي (يفعّل OCR للصور والخطوط المعكوسة)</option>
              <option value="ocr">قراءة بصرية OCR دائماً (للجداول المصورة)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block mb-1">
              تحديد صفحات معينة {totalPages > 0 ? `(من ${totalPages})` : ''}
            </label>
            <input
              value={pageRange}
              onChange={(e) => setPageRange(e.target.value)}
              placeholder="الكل (أو مثال: 1-3, 5)"
              className="nova-input py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={mergeMultiPage}
              onChange={(e) => setMergeMultiPage(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>دمج الجداول الممتدة عبر الصفحات</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={cleanArabic}
              onChange={(e) => setCleanArabic(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>إصلاح وتنظيف النصوص العربية تلقائياً</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={normalizeDigits}
              onChange={(e) => setNormalizeDigits(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>توحيد الأرقام لـ Excel (123)</span>
          </label>
          <div className="flex items-center gap-1.5">
            <span>لغة OCR:</span>
            <select
              value={ocrLang}
              onChange={(e) => setOcrLang(e.target.value as 'ara+eng' | 'ara' | 'eng')}
              className="nova-input py-1 px-2 text-xs w-auto"
              aria-label="لغة القراءة البصرية"
            >
              <option value="ara+eng">عربي + إنجليزي</option>
              <option value="ara">عربي</option>
              <option value="eng">إنجليزي</option>
            </select>
          </div>
        </div>
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={() => void runExtract()}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Table2 className="w-4 h-4" />}
        <span>استخراج الجداول الآن</span>
      </button>

      {loading && <ProgressBar value={progress} label={statusLabel || 'جارٍ استخراج الجداول...'} />}

      {ocrNotice && (
        <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs sm:text-sm text-teal-900 dark:text-teal-100 flex items-center gap-2 font-semibold">
          <ScanText className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
          <span>{ocrNotice}</span>
        </div>
      )}

      <StatusAlert error={error} success={success} />

      {/* Interactive Table Studio */}
      {tables.length > 0 && activeTable && (
        <div className="space-y-3.5 pt-3 border-t border-slate-200 dark:border-slate-800">
          {/* Sheet Tabs & Table Count */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {tables.map((t, idx) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveIdx(idx);
                    setEditingCell(null);
                  }}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer tabular-nums ${
                    safeIdx === idx
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {t.name}
                </button>
              ))}
            </div>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
              {activeTable.rows.length} صف × {activeTable.rows[0]?.length || 0} عمود
            </span>
          </div>

          {/* Numeric Columns Instant Analytics */}
          {numericStats.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {numericStats.slice(0, 3).map((st) => (
                <div
                  key={st.colIndex}
                  className="p-2.5 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#0f766e] dark:text-[#2dd4bf] truncate">
                      {st.header}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                      المتوسط: {st.avg.toLocaleString('en-US')} · الأعلى: {st.max.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="text-end shrink-0 tabular-nums">
                    <div className="text-[11px] text-slate-500">المجموع</div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {st.sum.toLocaleString('en-US')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Cleanup & Edit Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={flipActiveColumns}
                className="nova-btn-secondary py-1.5 px-2.5 text-xs"
                title="عكس ترتيب الأعمدة يميناً/يساراً"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>عكس الأعمدة</span>
              </button>
              <button
                type="button"
                onClick={cleanActiveArabic}
                className="nova-btn-secondary py-1.5 px-2.5 text-xs"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>إصلاح العربي</span>
              </button>
              <button
                type="button"
                onClick={normalizeActiveDigits}
                className="nova-btn-secondary py-1.5 px-2.5 text-xs"
              >
                <Hash className="w-3.5 h-3.5" />
                <span>توحيد الأرقام</span>
              </button>
              <button
                type="button"
                onClick={removeEmptyRowsAndCols}
                className="nova-btn-secondary py-1.5 px-2.5 text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>تنظيف الفراغات</span>
              </button>
              <button
                type="button"
                onClick={addEmptyRow}
                className="nova-btn-secondary py-1.5 px-2.5 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة صف</span>
              </button>
              {safeIdx < tables.length - 1 && (
                <button
                  type="button"
                  onClick={mergeWithNextTable}
                  className="nova-btn-secondary py-1.5 px-2.5 text-xs"
                >
                  <Combine className="w-3.5 h-3.5" />
                  <span>دمج مع التالي</span>
                </button>
              )}
              {tables.length > 1 && (
                <button
                  type="button"
                  onClick={deleteActiveTable}
                  className="nova-btn-secondary py-1.5 px-2.5 text-xs text-rose-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف الجدول</span>
                </button>
              )}
            </div>

            <div className="relative w-full sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-2.5 pointer-events-none" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث داخل الجدول..."
                className="nova-input py-1.5 ps-8 text-xs"
              />
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            اضغط على أي خلية لتعديلها مباشرة قبل التصدير إلى Excel أو CSV.
          </p>

          {/* Editable Data Table */}
          <div className="overflow-x-auto max-h-[420px] rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs sm:text-sm text-start border-collapse bg-white dark:bg-slate-900">
              <tbody>
                {filteredIndexedRows.slice(0, 120).map(({ row, idx: rIdx }) => (
                  <tr
                    key={rIdx}
                    className={
                      rIdx === 0
                        ? 'bg-slate-100 dark:bg-slate-800 font-bold sticky top-0 z-10'
                        : 'border-t border-slate-200 dark:border-slate-800 hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="px-2 py-1.5 border-e border-slate-200/70 dark:border-slate-800 text-center w-9">
                      {activeTable.rows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteRow(rIdx)}
                          title="حذف الصف"
                          aria-label="حذف الصف"
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                    {row.map((cell, cIdx) => {
                      const isEditing =
                        editingCell?.row === rIdx && editingCell?.col === cIdx;
                      return (
                        <td
                          key={cIdx}
                          dir="auto"
                          onClick={() => setEditingCell({ row: rIdx, col: cIdx })}
                          className="px-2.5 py-1.5 border-e border-slate-200/70 dark:border-slate-800 last:border-e-0 tabular-nums min-w-[90px] cursor-text"
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              dir="auto"
                              value={cell}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateActiveRows((prevRows) =>
                                  prevRows.map((rr, ri) =>
                                    ri === rIdx
                                      ? rr.map((cc, ci) => (ci === cIdx ? val : cc))
                                      : rr
                                  )
                                );
                              }}
                              onBlur={() => setEditingCell(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === 'Escape') {
                                  setEditingCell(null);
                                }
                              }}
                              className="w-full bg-white dark:bg-slate-950 border border-[#0f766e] rounded px-1.5 py-0.5 text-xs outline-none"
                            />
                          ) : (
                            <div className="flex items-center justify-between gap-1.5">
                              <span>{cell || <span className="text-slate-300">—</span>}</span>
                              {rIdx === 0 && (activeTable.rows[0]?.length || 0) > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteColumn(cIdx);
                                  }}
                                  title="حذف هذا العمود"
                                  aria-label="حذف هذا العمود"
                                  className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filteredIndexedRows.length > 120 && (
            <p className="text-xs text-slate-500">
              يُعرض أول 120 صفاً هنا للأداء — وعند التصدير تُحفظ جميع الصفوف ({activeTable.rows.length} صف).
            </p>
          )}

          {/* Export Actions (Synced with Edits) */}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                publishPreview(
                  tables,
                  `تم حفظ وتحديث ملف Excel لـ ${tables.length} ${tables.length === 1 ? 'جدول' : 'جداول'} بجميع تعديلاتك.`
                )
              }
              className="nova-btn-primary"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>حفظ وتصدير Excel المُعدّل (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={exportCsvWithBom}
              className="nova-btn-secondary"
            >
              <Download className="w-4 h-4" />
              <span>تحميل CSV (متوافق مع العربي)</span>
            </button>
            <button
              type="button"
              onClick={() => void copyForSpreadsheet()}
              className="nova-btn-secondary"
            >
              {copiedTsv ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>{copiedTsv ? 'تم النسخ لـ Excel' : 'نسخ للّصق في Excel'}</span>
            </button>
            <button
              type="button"
              onClick={exportJson}
              className="nova-btn-secondary"
            >
              <FileJson className="w-4 h-4" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={exportMarkdown}
              className="nova-btn-secondary"
            >
              <FileText className="w-4 h-4" />
              <span>Markdown</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

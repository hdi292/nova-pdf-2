import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { createWorker } from 'tesseract.js';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  Columns3,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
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
  type PdfTextLine,
} from '@/src/lib/pdfWorker';
import { escapeCsvCell, escapeHtml } from '@/src/lib/sanitizeHtml';

type SummaryMode = 'none' | 'sum' | 'avg' | 'count' | 'sum_avg';

type ExtractMode = 'smart' | 'ocr' | 'reverse-fix';
type DetectMethod = 'aligned' | 'gap' | 'delimiter';
type Sensitivity = 'tight' | 'medium' | 'wide';
type DigitMode = 'keep' | 'western' | 'arabic';

interface ParsedSheet {
  name: string;
  pageNumber: number;
  rows: string[][];
}

const SENSITIVITY_FACTOR: Record<Sensitivity, { gapPx: number; clusterTol: number }> = {
  tight: { gapPx: 10, clusterTol: 14 },
  medium: { gapPx: 18, clusterTol: 26 },
  wide: { gapPx: 30, clusterTol: 42 },
};

function sanitizeSheetName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[:\\/?*[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || fallback).slice(0, 31);
}

function toWesternDigits(str: string): string {
  return str
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeDigits(str: string, mode: DigitMode): string {
  if (mode === 'keep') return str;
  if (mode === 'western') return toWesternDigits(str);
  const map = '٠١٢٣٤٥٦٧٨٩';
  return toWesternDigits(str).replace(/[0-9]/g, (d) => map[Number(d)]);
}

/**
 * Safely parses a plain numeric value (including Arabic-Indic digits and thousands separators)
 * while leaving IDs/phone numbers with leading zeros (e.g. "0501234567") as strings.
 */
function parseSmartNumber(raw: string, stripCurrency = false): number | null {
  let cleaned = toWesternDigits(raw)
    .trim()
    .replace(/[\u00A0\s]/g, '');
  if (!cleaned) return null;
  if (stripCurrency) {
    cleaned = cleaned.replace(
      /(?:SAR|USD|EUR|GBP|AED|EGP|QAR|KWD|BHD|OMR|YER|JOD|ر\.س|د\.إ|ج\.م|ر\.ق|د\.ك|ر\.ي|ريال|دولار|يورو|جنيه|[$€£¥])/gi,
      ''
    );
  }
  if (!cleaned) return null;
  // Ignore leading-zero codes/phone numbers like "055123" or "0012"
  if (/^[+-]?0\d/.test(cleaned) && !/^[+-]?0\./.test(cleaned)) return null;
  const isNegParen = /^\([\d,]+(?:\.\d+)?\)$/.test(cleaned);
  const stripped = isNegParen
    ? '-' + cleaned.slice(1, -1)
    : cleaned;
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(stripped)) return null;
  const num = Number(stripped.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}

function deduplicateRows(rows: string[][]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (let i = 0; i < rows.length; i++) {
    if (i === 0) {
      out.push(rows[i]);
      continue;
    }
    const key = rows[i].map((c) => c.trim().toLowerCase()).join('\u0001');
    if (!seen.has(key)) {
      seen.add(key);
      out.push(rows[i]);
    }
  }
  return out;
}

function splitByDelimiter(line: string, customDelimiter?: string): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  if (customDelimiter) {
    return trimmed.split(customDelimiter).map((c) => c.trim());
  }
  if (trimmed.includes('\t')) return trimmed.split('\t').map((c) => c.trim());
  if (trimmed.includes('|')) {
    return trimmed
      .replace(/^\|+|\|+$/g, '')
      .split('|')
      .map((c) => c.trim());
  }
  if (trimmed.includes(';')) return trimmed.split(';').map((c) => c.trim());
  // Split on 2+ spaces (standard fixed-width / OCR column separation)
  const multiSpace = trimmed.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
  if (multiSpace.length > 1) return multiSpace;
  return [trimmed];
}

function groupLineSpansIntoCells(
  line: PdfTextLine,
  gapThreshold: number,
  isRtl: boolean
): { xStart: number; xEnd: number; xAnchor: number; text: string }[] {
  if (!line.items.length) return [];
  const items = line.items;
  const out: { xStart: number; xEnd: number; xAnchor: number; text: string }[] = [];

  let curText = items[0].text;
  let curMinX = items[0].x;
  let curMaxX = items[0].x + (items[0].w ?? Math.max(8, items[0].text.length * 5));

  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1];
    const it = items[i];
    const prevEnd = prev.x + (prev.w ?? Math.max(8, prev.text.length * 5));
    const itEnd = it.x + (it.w ?? Math.max(8, it.text.length * 5));
    const gap = Math.max(it.x - prevEnd, prev.x - itEnd);

    if (gap > gapThreshold) {
      out.push({
        xStart: curMinX,
        xEnd: curMaxX,
        xAnchor: isRtl ? curMaxX : curMinX,
        text: curText.trim(),
      });
      curText = it.text;
      curMinX = it.x;
      curMaxX = itEnd;
    } else {
      curText += ' ' + it.text;
      curMinX = Math.min(curMinX, it.x);
      curMaxX = Math.max(curMaxX, itEnd);
    }
  }

  out.push({
    xStart: curMinX,
    xEnd: curMaxX,
    xAnchor: isRtl ? curMaxX : curMinX,
    text: curText.trim(),
  });

  return out.filter((c) => c.text.length > 0);
}

/**
 * Discovers real column X-anchors across the entire page so rows with missing cells
 * stay aligned under their true headers.
 */
function buildAlignedPageRows(
  lines: PdfTextLine[],
  sensitivity: Sensitivity,
  isRtl: boolean
): string[][] {
  const { gapPx, clusterTol } = SENSITIVITY_FACTOR[sensitivity];
  const cellRows = lines
    .map((ln) => groupLineSpansIntoCells(ln, gapPx, isRtl))
    .filter((r) => r.length > 0);

  if (cellRows.length === 0) return [];

  // Only build anchors from multi-column rows when available so title lines don't skew columns
  const multiColAnchors: number[] = [];
  const allAnchors: number[] = [];
  for (const row of cellRows) {
    for (const c of row) {
      allAnchors.push(c.xAnchor);
      if (row.length >= 2) multiColAnchors.push(c.xAnchor);
    }
  }

  const sourceAnchors = multiColAnchors.length >= 4 ? multiColAnchors : allAnchors;
  sourceAnchors.sort((a, b) => (isRtl ? b - a : a - b));

  // Cluster nearby anchor X values into column centers
  const clusters: { sum: number; count: number; center: number }[] = [];
  for (const x of sourceAnchors) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(x - last.center) <= clusterTol) {
      last.sum += x;
      last.count += 1;
      last.center = last.sum / last.count;
    } else {
      clusters.push({ sum: x, count: 1, center: x });
    }
  }

  // Fallback if clustering found too few columns
  if (clusters.length < 2) {
    return cellRows.map((r) => r.map((c) => c.text));
  }

  const alignedRows: string[][] = [];
  for (const row of cellRows) {
    const slots = new Array<string>(clusters.length).fill('');
    for (const cell of row) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let ci = 0; ci < clusters.length; ci++) {
        const d = Math.abs(cell.xAnchor - clusters[ci].center);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = ci;
        }
      }
      slots[bestIdx] = slots[bestIdx] ? `${slots[bestIdx]} ${cell.text}` : cell.text;
    }
    alignedRows.push(slots);
  }

  // Drop columns that ended up completely empty across all rows
  const usedCols: number[] = [];
  for (let c = 0; c < clusters.length; c++) {
    if (alignedRows.some((r) => (r[c] || '').trim().length > 0)) {
      usedCols.push(c);
    }
  }
  return alignedRows.map((r) => usedCols.map((c) => r[c] || ''));
}

function normalizeMatrix(rows: string[][]): string[][] {
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols === 0) return [];
  return rows.map((r) => {
    if (r.length === maxCols) return r;
    return [...r, ...new Array<string>(maxCols - r.length).fill('')];
  });
}

function buildWorkbookFromSheets(
  sheets: ParsedSheet[],
  opts: {
    splitSheets: boolean;
    singleSheetName: string;
    includePageCol: boolean;
    skipRepeatedHeaders: boolean;
    removeDuplicates: boolean;
    rtl: boolean;
    smartNumbers: boolean;
    stripCurrency: boolean;
    autoFitCols: boolean;
    autoFilter: boolean;
    freezeHeader: boolean;
    summaryMode: SummaryMode;
  }
): { wb: XLSX.WorkBook; mergedRows: string[][]; numericCells: number; sheetCount: number } {
  const wb = XLSX.utils.book_new();
  let totalNumeric = 0;

  const populateSheet = (rawRows: string[][], name: string): XLSX.WorkSheet => {
    let rows = normalizeMatrix(rawRows);
    if (opts.removeDuplicates && rows.length >= 2) {
      rows = deduplicateRows(rows);
    }
    const maxCols = rows[0]?.length ?? 0;
    const sheetData: (string | number | XLSX.CellObject)[][] = [];

    for (let ri = 0; ri < rows.length; ri++) {
      const row = rows[ri];
      const outRow: (string | number | XLSX.CellObject)[] = row.map((cell) => {
        const val = (cell ?? '').trim();
        if (ri > 0 && opts.smartNumbers && val) {
          const num = parseSmartNumber(val, opts.stripCurrency);
          if (num !== null) {
            totalNumeric += 1;
            return num;
          }
        }
        return val;
      });
      sheetData.push(outRow);
    }

    // Optional real Excel summary formula rows (=SUM / =AVERAGE / =COUNTA)
    const dataRowCount = rows.length;
    if (opts.summaryMode !== 'none' && rows.length >= 2 && maxCols > 0) {
      const numericCols: boolean[] = new Array(maxCols).fill(false);
      let anyNumericCol = false;
      for (let ci = 0; ci < maxCols; ci++) {
        let numCount = 0;
        let nonEmptyCount = 0;
        for (let ri = 1; ri < rows.length; ri++) {
          const v = (rows[ri][ci] ?? '').trim();
          if (!v) continue;
          nonEmptyCount += 1;
          if (parseSmartNumber(v, opts.stripCurrency) !== null) numCount += 1;
        }
        if (nonEmptyCount > 0 && numCount >= Math.max(2, Math.ceil(nonEmptyCount * 0.6))) {
          numericCols[ci] = true;
          anyNumericCol = true;
        }
      }

      const pushFormulaRow = (fn: 'SUM' | 'AVERAGE' | 'COUNT', label: string) => {
        const r: (string | number | XLSX.CellObject)[] = new Array(maxCols).fill('');
        for (let ci = 0; ci < maxCols; ci++) {
          if (numericCols[ci] || (fn === 'COUNT' && ci > 0)) {
            const colLetter = XLSX.utils.encode_col(ci);
            r[ci] = {
              t: 'n',
              f: `${fn}(${colLetter}2:${colLetter}${dataRowCount})`,
            };
          }
        }
        const labelIdx = r.findIndex((x) => x === '');
        if (labelIdx >= 0) r[labelIdx] = label;
        sheetData.push(r);
      };

      if (anyNumericCol || opts.summaryMode === 'count') {
        if (opts.summaryMode === 'sum' || opts.summaryMode === 'sum_avg') {
          pushFormulaRow('SUM', opts.rtl ? 'الإجمالي' : 'Total');
        }
        if (opts.summaryMode === 'avg' || opts.summaryMode === 'sum_avg') {
          pushFormulaRow('AVERAGE', opts.rtl ? 'المتوسط' : 'Average');
        }
        if (opts.summaryMode === 'count') {
          pushFormulaRow('COUNT', opts.rtl ? 'العدد' : 'Count');
        }
      }
    }

    const ws = XLSX.utils.aoa_to_sheet(sheetData);

    // Auto-fit column widths with generous padding for Arabic characters
    if (opts.autoFitCols && maxCols > 0) {
      const cols: { wch: number }[] = [];
      for (let ci = 0; ci < maxCols; ci++) {
        let maxLen = 8;
        for (const r of rows) {
          const len = Array.from(r[ci] ?? '').length;
          if (len > maxLen) maxLen = len;
        }
        cols.push({ wch: Math.min(54, Math.max(10, Math.round(maxLen * 1.25) + 3)) });
      }
      ws['!cols'] = cols;
    }

    // AutoFilter across header + data rows (excluding summary rows)
    if (opts.autoFilter && rows.length >= 2 && maxCols > 0) {
      ws['!autofilter'] = {
        ref: XLSX.utils.encode_range({
          s: { r: 0, c: 0 },
          e: { r: dataRowCount - 1, c: maxCols - 1 },
        }),
      };
    }

    // Sheet view: RTL and/or freeze top header row
    const view: Record<string, unknown> = {};
    if (opts.rtl) view.rightToLeft = true;
    if (opts.freezeHeader && rows.length >= 2) {
      view.state = 'frozen';
      view.ySplit = 1;
      view.topLeftCell = 'A2';
      view.activePane = 'bottomLeft';
    }
    if (Object.keys(view).length > 0) {
      (ws as unknown as { '!views'?: Record<string, unknown>[] })['!views'] = [view];
    }

    ws['!margins'] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 };
    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(name, 'Sheet'));
    return ws;
  };

  let mergedRows: string[][] = [];
  if (opts.splitSheets) {
    const usedNames = new Set<string>();
    for (const sh of sheets) {
      if (sh.rows.length === 0) continue;
      let sName = sanitizeSheetName(sh.name || `Page ${sh.pageNumber}`, `Page ${sh.pageNumber}`);
      if (usedNames.has(sName)) sName = sanitizeSheetName(`${sName}_${sh.pageNumber}`, `P${sh.pageNumber}`);
      usedNames.add(sName);
      populateSheet(sh.rows, sName);
    }
    mergedRows = normalizeMatrix(sheets.flatMap((s) => s.rows));
  } else {
    const combined: string[][] = [];
    let firstHeaderKey = '';
    for (const sh of sheets) {
      for (let ri = 0; ri < sh.rows.length; ri++) {
        const row = sh.rows[ri];
        const rowKey = row.map((c) => c.trim().toLowerCase()).join('\u0001');
        if (!firstHeaderKey) {
          firstHeaderKey = rowKey;
          combined.push(opts.includePageCol && sheets.length > 1 ? [opts.rtl ? 'الصفحة' : 'Page', ...row] : row);
        } else {
          if (opts.skipRepeatedHeaders && ri === 0 && rowKey === firstHeaderKey) continue;
          combined.push(opts.includePageCol && sheets.length > 1 ? [String(sh.pageNumber), ...row] : row);
        }
      }
    }
    mergedRows = normalizeMatrix(combined);
    if (opts.removeDuplicates && mergedRows.length >= 2) {
      mergedRows = deduplicateRows(mergedRows);
    }
    populateSheet(mergedRows, opts.singleSheetName || 'Data');
  }

  return {
    wb,
    mergedRows,
    numericCells: totalNumeric,
    sheetCount: wb.SheetNames.length,
  };
}

export function PdfToExcelPanel({ onPreview }: { onPreview: PreviewHandler }) {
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

  // Extraction & table structure options
  const [extractMode, setExtractMode] = useState<ExtractMode>('smart');
  const [ocrLang, setOcrLang] = useState<string>(isRtl ? 'ara+eng' : 'eng');
  const [detectMethod, setDetectMethod] = useState<DetectMethod>('aligned');
  const [sensitivity, setSensitivity] = useState<Sensitivity>('medium');
  const [customDelim, setCustomDelim] = useState('');
  const [tableOnlyRows, setTableOnlyRows] = useState(false);
  const [removeEmptyRows, setRemoveEmptyRows] = useState(true);
  const [digitMode, setDigitMode] = useState<DigitMode>('western');

  // Excel output options
  const [splitSheets, setSplitSheets] = useState(false);
  const [includePageCol, setIncludePageCol] = useState(false);
  const [skipRepeatedHeaders, setSkipRepeatedHeaders] = useState(true);
  const [removeDuplicates, setRemoveDuplicates] = useState(false);
  const [sheetName, setSheetName] = useState('البيانات');
  const [exportName, setExportName] = useState('nova-table');
  const [rtlSheet, setRtlSheet] = useState(isRtl);
  const [smartNumbers, setSmartNumbers] = useState(true);
  const [stripCurrency, setStripCurrency] = useState(true);
  const [autoFitCols, setAutoFitCols] = useState(true);
  const [autoFilter, setAutoFilter] = useState(true);
  const [freezeHeader, setFreezeHeader] = useState(true);
  const [summaryMode, setSummaryMode] = useState<SummaryMode>('sum');
  const [autoDownloadXlsx, setAutoDownloadXlsx] = useState(false);

  // Page range
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [rangeMode, setRangeMode] = useState<'all' | 'custom'>('all');
  const [fromPage, setFromPage] = useState(1);
  const [toPage, setToPage] = useState(1);

  // Parsed result + live interactive editor
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [tableSearch, setTableSearch] = useState('');
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [sortState, setSortState] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null);
  const [copiedTsv, setCopiedTsv] = useState(false);
  const [originalSheetsSnapshot, setOriginalSheetsSnapshot] = useState<ParsedSheet[] | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);

  useEffect(() => {
    setRtlSheet(isRtl);
    setSheetName(isRtl ? 'البيانات' : 'Data');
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
    setSheets([]);
    setOriginalSheetsSnapshot(null);
    setActiveSheetIdx(0);
    setTableSearch('');
    const first = files[0];
    setExportName(first ? `${baseName(first.name)}-excel` : 'nova-table');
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

  const activeSheet = sheets[activeSheetIdx] ?? sheets[0] ?? null;

  const stats = useMemo(() => {
    if (sheets.length === 0) return { rows: 0, cols: 0, pages: 0, numeric: 0 };
    const allRows = sheets.flatMap((s) => s.rows);
    const cols = allRows.reduce((m, r) => Math.max(m, r.length), 0);
    let numeric = 0;
    for (let ri = 0; ri < allRows.length; ri++) {
      if (ri === 0) continue;
      for (const cell of allRows[ri]) {
        if (parseSmartNumber(cell, stripCurrency) !== null) numeric += 1;
      }
    }
    return { rows: allRows.length, cols, pages: sheets.length, numeric };
  }, [sheets, stripCurrency]);

  const filteredActiveRows = useMemo(() => {
    if (!activeSheet) return [];
    const q = tableSearch.trim().toLowerCase();
    const mapped = activeSheet.rows.map((row, idx) => ({ row, idx }));
    if (!q) return mapped;
    return mapped.filter((entry, pos) => pos === 0 || entry.row.some((c) => c.toLowerCase().includes(q)));
  }, [activeSheet, tableSearch]);

  const getCleanBaseFilename = () => {
    const raw = exportName.trim();
    if (raw) return raw.replace(/\.(xlsx|csv|json|tsv)$/i, '');
    return files[0] ? `${baseName(files[0].name)}-excel` : 'nova-table';
  };

  const buildOutputOptions = () => ({
    splitSheets,
    singleSheetName: sheetName,
    includePageCol,
    skipRepeatedHeaders,
    removeDuplicates,
    rtl: rtlSheet,
    smartNumbers,
    stripCurrency,
    autoFitCols,
    autoFilter,
    freezeHeader,
    summaryMode,
  });

  const liveColumnSums = useMemo(() => {
    if (!activeSheet || activeSheet.rows.length < 2) return null;
    const maxCols = activeSheet.rows[0]?.length ?? 0;
    const sums: (number | null)[] = new Array(maxCols).fill(null);
    let hasAny = false;
    for (let ci = 0; ci < maxCols; ci++) {
      let sum = 0;
      let numCount = 0;
      let nonEmpty = 0;
      for (let ri = 1; ri < activeSheet.rows.length; ri++) {
        const v = (activeSheet.rows[ri][ci] ?? '').trim();
        if (!v) continue;
        nonEmpty += 1;
        const n = parseSmartNumber(v, stripCurrency);
        if (n !== null) {
          sum += n;
          numCount += 1;
        }
      }
      if (nonEmpty > 0 && numCount >= Math.max(2, Math.ceil(nonEmpty * 0.6))) {
        sums[ci] = sum;
        hasAny = true;
      }
    }
    return hasAny ? sums : null;
  }, [activeSheet, stripCurrency]);

  const cleanRowCells = (cells: string[]): string[] =>
    cells.map((c) => {
      let val = fixArabicText(c, { fixSpaces: true, removeTatweel: true });
      val = normalizeDigits(val, digitMode);
      return val.trim();
    });

  const postProcessPageRows = (rawRows: string[][]): string[][] => {
    let out = rawRows.map(cleanRowCells);
    if (removeEmptyRows) {
      out = out.filter((r) => r.some((c) => c.trim().length > 0));
    }
    if (tableOnlyRows) {
      const multi = out.filter((r) => r.filter((c) => c.trim().length > 0).length >= 2);
      if (multi.length > 0) out = multi;
    }
    return normalizeMatrix(out);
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
    setActiveSheetIdx(0);
    setTableSearch('');
    setShowAllRows(false);
    onPreview(null);

    const finalizeSheets = (parsed: ParsedSheet[], autoOcrTriggered: boolean) => {
      const nonEmpty = parsed.filter((s) => s.rows.length > 0);
      if (nonEmpty.length === 0) {
        setError('لم يتم العثور على بيانات أو جداول داخل الصفحات المحددة.');
        return;
      }
      setSheets(nonEmpty);
      setOriginalSheetsSnapshot(nonEmpty.map((s) => ({ ...s, rows: s.rows.map((r) => [...r]) })));

      const { wb, mergedRows, numericCells, sheetCount } = buildWorkbookFromSheets(
        nonEmpty,
        buildOutputOptions()
      );
      const arr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
      const bytes = new Uint8Array(arr);
      const totalCols = mergedRows[0]?.length ?? 0;
      const filename = `${getCleanBaseFilename()}.xlsx`;

      if (autoDownloadXlsx) {
        downloadBlob(
          new Blob([bytes], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
          filename
        );
      }

      onPreview({
        kind: 'xlsx',
        filename,
        bytes,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        originalSize: files[0].size,
        tableRows: mergedRows,
        summaryNote: `${mergedRows.length} صف · ${totalCols} عمود · ${sheetCount} ورقة · ${numericCells} رقم`,
      });

      if (autoOcrTriggered) {
        setGarbledNotice(
          'تم رصد تلف في ترميز خط الملف أو صفحات مصورة، فتم تشغيل القراءة البصرية الدقيقة (OCR) تلقائياً لاستخراج البيانات بشكل سليم.'
        );
      }
      setSuccess(
        `تم استخراج وتنظيم ${mergedRows.length} صفاً و${totalCols} عموداً بنجاح. يمكنك تعديل الخلايا أو البحث أو التحميل بصيغة XLSX / CSV / JSON.`
      );
    };

    const runOcrExtraction = async (
      buf: ArrayBuffer,
      autoTriggered: boolean,
      targetPages?: number[],
      existingSheets?: ParsedSheet[]
    ) => {
      const pdfDoc = await loadPdfJsDocument(buf);
      const startP = rangeMode === 'custom' ? Math.max(1, Math.min(pdfDoc.numPages, fromPage)) : 1;
      const endP =
        rangeMode === 'custom'
          ? Math.max(startP, Math.min(pdfDoc.numPages, toPage))
          : pdfDoc.numPages;
      const pageList =
        targetPages && targetPages.length > 0
          ? targetPages
          : Array.from({ length: endP - startP + 1 }, (_, k) => startP + k);
      const totalOut = Math.max(1, pageList.length);
      const ocrLangChoice = ocrLang || 'ara+eng';
      setProgressLabel(
        autoTriggered
          ? 'تم اكتشاف تلف في ترميز خط الملف — جاري القراءة البصرية للجداول (OCR)...'
          : 'جاري تهيئة محرك القراءة البصرية (OCR)...'
      );
      const worker = await createWorker(ocrLangChoice, 1, {
        logger: (m: { status?: string; progress?: number }) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            setProgressLabel(`تحليل صفوف وأعمدة الجدول بصرياً (${Math.round(m.progress * 100)}%)`);
          }
        },
      });
      const ocrMap = new Map<number, ParsedSheet>();
      try {
        for (let idx = 0; idx < pageList.length; idx++) {
          const pNum = pageList[idx];
          setProgressLabel(`القراءة البصرية لصفحة ${pNum} (${idx + 1} من ${totalOut})...`);
          const canvas = await renderPageToCanvas(pdfDoc, pNum, getAdaptiveRenderScale(totalOut, 2.5));
          const res = await worker.recognize(canvas);
          releaseCanvas(canvas);
          const rawLines = (res.data.text || '').split('\n');
          const rawRows = rawLines
            .map((ln) => splitByDelimiter(ln, customDelim || undefined))
            .filter((r) => r.length > 0);
          ocrMap.set(pNum, {
            name: `Page ${pNum}`,
            pageNumber: pNum,
            rows: postProcessPageRows(rawRows),
          });
          setProgress(Math.round(((idx + 1) / totalOut) * 100));
          await yieldToMain();
        }
      } finally {
        await worker.terminate();
        await destroyPdfJsDocument(pdfDoc);
      }

      const finalSheets = existingSheets
        ? existingSheets.map((s) => ocrMap.get(s.pageNumber) ?? s)
        : pageList.map((pNum) => ocrMap.get(pNum) ?? { name: `Page ${pNum}`, pageNumber: pNum, rows: [] });
      finalizeSheets(finalSheets, autoTriggered);
    };

    try {
      const buf = await files[0].arrayBuffer();

      if (mode === 'ocr') {
        await runOcrExtraction(buf, false);
        return;
      }

      const pages = await extractPdfPagesText(buf, (p) => setProgress(Math.round(p * 0.55)));
      const startP = rangeMode === 'custom' ? Math.max(1, Math.min(pages.length, fromPage)) : 1;
      const endP = rangeMode === 'custom' ? Math.max(startP, Math.min(pages.length, toPage)) : pages.length;
      const selected = pages.slice(startP - 1, endP);

      const parsedSheets: ParsedSheet[] = selected.map((page) => {
        const pageSample = page.text;
        const pageIsRtl =
          rtlSheet || /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(pageSample);

        const preparedLines: PdfTextLine[] = page.lines.map((ln) => {
          if (mode !== 'reverse-fix') return ln;
          const reverseAr = (s: string) =>
            s.replace(/[\u0621-\u064A\u064B-\u0652]+/g, (tok) =>
              Array.from(tok).reverse().join('')
            );
          return {
            ...ln,
            text: reverseAr(ln.text),
            items: ln.items.map((it) => ({ ...it, text: reverseAr(it.text) })),
          };
        });

        let rawRows: string[][];
        if (detectMethod === 'aligned') {
          rawRows = buildAlignedPageRows(preparedLines, sensitivity, pageIsRtl);
        } else if (detectMethod === 'gap') {
          const { gapPx } = SENSITIVITY_FACTOR[sensitivity];
          rawRows = preparedLines.map((ln) =>
            groupLineSpansIntoCells(ln, gapPx, pageIsRtl).map((c) => c.text)
          );
        } else {
          rawRows = preparedLines.map((ln) => splitByDelimiter(ln.text, customDelim || undefined));
        }

        return {
          name: `Page ${page.pageNumber}`,
          pageNumber: page.pageNumber,
          rows: postProcessPageRows(rawRows),
        };
      });

      const combinedText = parsedSheets
        .flatMap((s) => s.rows.map((r) => r.join(' ')))
        .join('\n');
      const check = detectGarbledPdfText(combinedText);

      if (mode === 'smart') {
        if (check.isGarbled) {
          await runOcrExtraction(buf, true);
          return;
        }
        const brokenPages = parsedSheets
          .filter((s) => detectGarbledPdfText(s.rows.map((r) => r.join(' ')).join('\n')).isGarbled)
          .map((s) => s.pageNumber);
        if (brokenPages.length > 0) {
          await runOcrExtraction(buf, true, brokenPages, parsedSheets);
          return;
        }
      }

      if (check.isGarbled) {
        setGarbledNotice(check.reason);
      }

      setProgress(100);
      finalizeSheets(parsedSheets, false);
    } catch {
      setError('تعذر تحليل وتحويل الملف إلى Excel.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const handleCellEdit = (rowIdx: number, colIdx: number, value: string) => {
    setSheets((prev) =>
      prev.map((sh, sIdx) => {
        if (sIdx !== activeSheetIdx) return sh;
        const nextRows = sh.rows.map((r, rIdx) => {
          if (rIdx !== rowIdx) return r;
          const copy = [...r];
          copy[colIdx] = value;
          return copy;
        });
        return { ...sh, rows: nextRows };
      })
    );
  };

  const handleDeleteRow = (rowIdx: number) => {
    setSheets((prev) =>
      prev.map((sh, sIdx) =>
        sIdx === activeSheetIdx ? { ...sh, rows: sh.rows.filter((_, idx) => idx !== rowIdx) } : sh
      )
    );
  };

  const handleAddRow = () => {
    setSheets((prev) =>
      prev.map((sh, sIdx) => {
        if (sIdx !== activeSheetIdx) return sh;
        const colCount = sh.rows[0]?.length ?? Math.max(1, stats.cols);
        return { ...sh, rows: [...sh.rows, new Array<string>(colCount).fill('')] };
      })
    );
    setShowAllRows(true);
  };

  const handleAddColumn = () => {
    setSheets((prev) =>
      prev.map((sh, sIdx) => {
        if (sIdx !== activeSheetIdx) return sh;
        const colNum = (sh.rows[0]?.length ?? 0) + 1;
        return {
          ...sh,
          rows: sh.rows.map((r, rIdx) => [...r, rIdx === 0 ? `عمود ${colNum}` : '']),
        };
      })
    );
  };

  const handleDeleteColumn = (colIdx: number) => {
    setSheets((prev) =>
      prev.map((sh, sIdx) => {
        if (sIdx !== activeSheetIdx) return sh;
        if ((sh.rows[0]?.length ?? 0) <= 1) return sh;
        return {
          ...sh,
          rows: sh.rows.map((r) => r.filter((_, ci) => ci !== colIdx)),
        };
      })
    );
  };

  const handleSortByColumn = (colIdx: number) => {
    const nextDir: 'asc' | 'desc' =
      sortState && sortState.col === colIdx && sortState.dir === 'asc' ? 'desc' : 'asc';
    setSortState({ col: colIdx, dir: nextDir });
    setSheets((prev) =>
      prev.map((sh, sIdx) => {
        if (sIdx !== activeSheetIdx || sh.rows.length < 3) return sh;
        const [header, ...body] = sh.rows;
        const sorted = [...body].sort((a, b) => {
          const av = (a[colIdx] ?? '').trim();
          const bv = (b[colIdx] ?? '').trim();
          const an = parseSmartNumber(av, stripCurrency);
          const bn = parseSmartNumber(bv, stripCurrency);
          let cmp = 0;
          if (an !== null && bn !== null) cmp = an - bn;
          else cmp = av.localeCompare(bv, 'ar');
          return nextDir === 'asc' ? cmp : -cmp;
        });
        return { ...sh, rows: [header, ...sorted] };
      })
    );
  };

  const handleTransposeSheet = () => {
    setSheets((prev) =>
      prev.map((sh, sIdx) => {
        if (sIdx !== activeSheetIdx || sh.rows.length === 0) return sh;
        const mat = normalizeMatrix(sh.rows);
        const colCount = mat[0]?.length ?? 0;
        const transposed: string[][] = [];
        for (let ci = 0; ci < colCount; ci++) {
          transposed.push(mat.map((r) => r[ci] ?? ''));
        }
        return { ...sh, rows: transposed };
      })
    );
    setSortState(null);
  };

  const handleFindReplaceAll = () => {
    if (!findText) return;
    setSheets((prev) =>
      prev.map((sh, sIdx) =>
        sIdx === activeSheetIdx
          ? {
              ...sh,
              rows: sh.rows.map((r) => r.map((c) => c.split(findText).join(replaceText))),
            }
          : sh
      )
    );
  };

  const handleDedupeActiveSheet = () => {
    setSheets((prev) =>
      prev.map((sh, sIdx) =>
        sIdx === activeSheetIdx ? { ...sh, rows: deduplicateRows(sh.rows) } : sh
      )
    );
    setSuccess('تمت إزالة الصفوف المكررة من الورقة الحالية.');
  };

  const handleResetEdits = () => {
    if (!originalSheetsSnapshot) return;
    setSheets(originalSheetsSnapshot.map((s) => ({ ...s, rows: s.rows.map((r) => [...r]) })));
    setSortState(null);
  };

  const handleDownloadXlsx = () => {
    if (sheets.length === 0) return;
    const { wb, mergedRows, numericCells, sheetCount } = buildWorkbookFromSheets(
      sheets,
      buildOutputOptions()
    );
    const arr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const bytes = new Uint8Array(arr);
    downloadBlob(
      new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${getCleanBaseFilename()}.xlsx`
    );
    onPreview({
      kind: 'xlsx',
      filename: `${getCleanBaseFilename()}.xlsx`,
      bytes,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      originalSize: files[0]?.size,
      tableRows: mergedRows,
      summaryNote: `${mergedRows.length} صف · ${mergedRows[0]?.length ?? 0} عمود · ${sheetCount} ورقة · ${numericCells} رقم`,
    });
    setSuccess('تم تحميل مصنف Excel (.xlsx) بكامل التنسيق والصيغ.');
  };

  const handleDownloadCsv = () => {
    if (sheets.length === 0) return;
    const rows = normalizeMatrix(
      splitSheets && activeSheet ? activeSheet.rows : sheets.flatMap((s) => s.rows)
    );
    const csv = rows.map((r) => r.map((c) => escapeCsvCell(c)).join(',')).join('\r\n');
    downloadText(csv, `${getCleanBaseFilename()}.csv`, 'text/csv;charset=utf-8');
    setSuccess('تم تحميل الملف بصيغة CSV (يدعم العربية في Excel).');
  };

  const handleDownloadJson = () => {
    if (sheets.length === 0) return;
    const rows = normalizeMatrix(
      splitSheets && activeSheet ? activeSheet.rows : sheets.flatMap((s) => s.rows)
    );
    if (rows.length === 0) return;
    const headers = rows[0].map((h, i) => h.trim() || `col_${i + 1}`);
    const data = rows.slice(1).map((r) => {
      const obj: Record<string, string | number> = {};
      headers.forEach((h, i) => {
        const raw = (r[i] ?? '').trim();
        const num = smartNumbers ? parseSmartNumber(raw, stripCurrency) : null;
        obj[h] = num !== null ? num : raw;
      });
      return obj;
    });
    downloadText(
      JSON.stringify(data, null, 2),
      `${getCleanBaseFilename()}.json`,
      'application/json;charset=utf-8'
    );
    setSuccess('تم تحميل البيانات بصيغة JSON منظمة.');
  };

  const handleDownloadHtmlTable = () => {
    if (sheets.length === 0) return;
    const rows = normalizeMatrix(
      splitSheets && activeSheet ? activeSheet.rows : sheets.flatMap((s) => s.rows)
    );
    if (rows.length === 0) return;
    const [head, ...body] = rows;
    const dirAttr = rtlSheet ? 'rtl' : 'ltr';
    const html = `<!doctype html><html lang="${rtlSheet ? 'ar' : 'en'}" dir="${dirAttr}"><head><meta charset="utf-8"/><title>${escapeHtml(getCleanBaseFilename())}</title><style>body{font-family:Cairo,system-ui,sans-serif;padding:24px;background:#f4f8f7;color:#0f1f24}table{width:100%;border-collapse:collapse;background:#fff}th,td{border:1px solid #dce8e5;padding:8px 10px;text-align:start;font-size:13px}thead th{background:#0f766e;color:#fff}tbody tr:nth-child(even){background:#f7fbfa}@media print{body{padding:0;background:#fff}}</style></head><body><table><thead><tr>${head.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${getCleanBaseFilename()}.html`);
    setSuccess('تم تحميل جدول HTML جاهز للطباعة والعرض.');
  };

  const handleCopyTsv = async () => {
    if (sheets.length === 0) return;
    const rows = normalizeMatrix(
      splitSheets && activeSheet ? activeSheet.rows : sheets.flatMap((s) => s.rows)
    );
    const tsv = rows
      .map((r) => r.map((c) => c.replace(/[\t\r\n]+/g, ' ')).join('\t'))
      .join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedTsv(true);
      setTimeout(() => setCopiedTsv(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const visibleRows = showAllRows ? filteredActiveRows : filteredActiveRows.slice(0, 60);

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

      {/* Smart Extraction & Table Structure Controls */}
      <div className="space-y-4 pt-3 border-t border-[#dce8e5] dark:border-[#213136]">
        {/* Extraction Mode */}
        <div>
          <label className="block text-xs font-bold mb-1.5 text-slate-700 dark:text-slate-200">
            وضع استخراج البيانات من PDF
          </label>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'smart', label: 'تلقائي ذكي (يُصلح تلف الخطوط والصور تلقائياً)' },
              { id: 'ocr', label: 'مسح بصري للجداول OCR مباشرة' },
              { id: 'reverse-fix', label: 'تصحيح عكس الأحرف العربية' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setExtractMode(m.id as ExtractMode)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  extractMode === m.id
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-slate-700'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* OCR Language */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            لغة القراءة البصرية:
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
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                ocrLang === lg.id
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {lg.label}
            </button>
          ))}
        </div>

        {/* Column Detection Method & Sensitivity */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-bold mb-1.5 text-slate-700 dark:text-slate-200">
              طريقة تقسيم الأعمدة
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'aligned', label: 'محاذاة الأعمدة الذكية' },
                { id: 'gap', label: 'حسب المسافات' },
                { id: 'delimiter', label: 'حسب الفواصل (| ; Tab)' },
              ].map((dm) => (
                <button
                  key={dm.id}
                  type="button"
                  onClick={() => setDetectMethod(dm.id as DetectMethod)}
                  className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                    detectMethod === dm.id
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {dm.label}
                </button>
              ))}
            </div>
          </div>

          {detectMethod === 'delimiter' ? (
            <div>
              <label className="block text-xs font-bold mb-1.5 text-slate-700 dark:text-slate-200">
                فاصل مخصص (اختياري)
              </label>
              <input
                type="text"
                value={customDelim}
                onChange={(e) => setCustomDelim(e.target.value)}
                placeholder="مثال: , أو | أو ; (اتركه فارغاً للكشف التلقائي)"
                className="nova-input text-xs min-h-[36px]"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold mb-1.5 text-slate-700 dark:text-slate-200">
                حساسية فصل الأعمدة
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'tight', label: 'دقيقة (جداول مزدحمة)' },
                  { id: 'medium', label: 'متوازنة' },
                  { id: 'wide', label: 'واسعة (منع تقطّع النص)' },
                ].map((sv) => (
                  <button
                    key={sv.id}
                    type="button"
                    onClick={() => setSensitivity(sv.id as Sensitivity)}
                    className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                      sensitivity === sv.id
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {sv.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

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

        {/* Excel Formatting & Cleanup Options */}
        <div className="rounded-2xl border border-[#dce8e5] dark:border-[#213136] bg-[#f4f8f7] dark:bg-[#0e1619] p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2.5 text-xs sm:text-sm">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={splitSheets}
                onChange={(e) => setSplitSheets(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{f.excelSplitSheets}</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={rtlSheet}
                onChange={(e) => setRtlSheet(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>اتجاه الورقة عربي (من اليمين لليسار)</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={smartNumbers}
                onChange={(e) => setSmartNumbers(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>تحويل الأرقام لقيم حسابية قابلة للجمع</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={autoFitCols}
                onChange={(e) => setAutoFitCols(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>ضبط عرض الأعمدة تلقائياً</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={autoFilter}
                onChange={(e) => setAutoFilter(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>إضافة فلاتر تصفية على صف العناوين</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={freezeHeader}
                onChange={(e) => setFreezeHeader(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>تجميد صف العناوين الأول أثناء التمرير</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={stripCurrency}
                onChange={(e) => setStripCurrency(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>تنظيف رموز العملات (ر.س / SAR / $) للجمع</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={skipRepeatedHeaders}
                onChange={(e) => setSkipRepeatedHeaders(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>تخطي صف العناوين المكرر بين الصفحات</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={removeDuplicates}
                onChange={(e) => setRemoveDuplicates(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>حذف الصفوف المكررة تلقائياً</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={tableOnlyRows}
                onChange={(e) => setTableOnlyRows(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>تصفية صفوف الجدول فقط (تجاهل النصوص العادية)</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={removeEmptyRows}
                onChange={(e) => setRemoveEmptyRows(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>إزالة الصفوف الفارغة</span>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={autoDownloadXlsx}
                onChange={(e) => setAutoDownloadXlsx(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>تحميل Excel تلقائياً فور الاستخراج</span>
            </label>
            {!splitSheets && pdfTotalPages > 1 && (
              <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePageCol}
                  onChange={(e) => setIncludePageCol(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>إضافة عمود رقم الصفحة عند الدمج</span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#dce8e5] dark:border-[#213136]">
            {!splitSheets && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                  اسم الورقة:
                </label>
                <input
                  type="text"
                  value={sheetName}
                  onChange={(e) => setSheetName(e.target.value)}
                  maxLength={31}
                  className="nova-input py-1.5 min-h-[34px] text-xs flex-1"
                />
              </div>
            )}
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                تنسيق الأرقام:
              </label>
              <select
                value={digitMode}
                onChange={(e) => setDigitMode(e.target.value as DigitMode)}
                className="nova-input py-1.5 min-h-[34px] text-xs flex-1"
              >
                <option value="western">إنجليزية 123 (الأفضل للمعادلات)</option>
                <option value="keep">كما هي في الملف</option>
                <option value="arabic">هندية ١٢٣</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                صف الملخص:
              </label>
              <select
                value={summaryMode}
                onChange={(e) => setSummaryMode(e.target.value as SummaryMode)}
                className="nova-input py-1.5 min-h-[34px] text-xs flex-1"
              >
                <option value="sum">الإجمالي (=SUM)</option>
                <option value="sum_avg">الإجمالي + المتوسط</option>
                <option value="avg">المتوسط (=AVERAGE)</option>
                <option value="count">العدد (=COUNT)</option>
                <option value="none">بدون صف ملخص</option>
              </select>
            </div>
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

      {/* Interactive Table Workspace & Multi-Format Export */}
      {sheets.length > 0 && activeSheet && (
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

          {/* Stats Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: 'الصفوف', val: stats.rows.toLocaleString('en-US') },
              { label: 'الأعمدة', val: stats.cols.toLocaleString('en-US') },
              { label: 'الصفحات', val: stats.pages.toLocaleString('en-US') },
              { label: 'خلايا رقمية', val: stats.numeric.toLocaleString('en-US') },
            ].map((st) => (
              <div
                key={st.label}
                className="rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-[#f4f8f7] dark:bg-[#0e1619] px-3 py-2 text-center"
              >
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {st.label}
                </p>
                <p className="text-sm font-extrabold text-[#0f1f24] dark:text-white tabular-nums">
                  {st.val}
                </p>
              </div>
            ))}
          </div>

          {/* Primary Download & Export Bar */}
          <div className="rounded-2xl border border-[#0f766e]/30 bg-[#f2fbf9] dark:bg-[#112224] p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold text-[#0f1f24] dark:text-white">
                  تحميل وتصدير الجدول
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
                onClick={handleDownloadXlsx}
                className="nova-btn-primary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تحميل Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تحميل CSV</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تحميل JSON</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadHtmlTable}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>جدول HTML للطباعة</span>
              </button>
              <button
                type="button"
                onClick={handleCopyTsv}
                className="nova-btn-secondary text-xs sm:text-sm min-h-[40px] whitespace-nowrap shrink-0"
              >
                {copiedTsv ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copiedTsv ? 'تم نسخ الجدول' : 'نسخ للّصق في Excel'}</span>
              </button>
            </div>
          </div>

          {/* Toolbar: Sheet Tabs, Search, Add Row, Reset */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {sheets.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {sheets.map((sh, idx) => (
                  <button
                    key={`${sh.pageNumber}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveSheetIdx(idx);
                      setShowAllRows(false);
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                      activeSheetIdx === idx
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    صفحة {sh.pageNumber} ({sh.rows.length})
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                يمكنك النقر داخل أي خلية لتعديلها قبل التحميل
              </span>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="بحث داخل الجدول..."
                  className="nova-input ps-8 py-1.5 min-h-[34px] text-xs w-44"
                />
              </div>
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>صف</span>
              </button>
              <button
                type="button"
                onClick={handleAddColumn}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer whitespace-nowrap"
              >
                <Columns3 className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>عمود</span>
              </button>
              <button
                type="button"
                onClick={handleTransposeSheet}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer whitespace-nowrap"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>عكس صفوف/أعمدة</span>
              </button>
              <button
                type="button"
                onClick={handleDedupeActiveSheet}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer whitespace-nowrap"
              >
                <span>إزالة المكرر</span>
              </button>
              <button
                type="button"
                onClick={() => setShowFindReplace((v) => !v)}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer whitespace-nowrap"
              >
                <span>بحث واستبدال</span>
              </button>
              {originalSheetsSnapshot && (
                <button
                  type="button"
                  onClick={handleResetEdits}
                  className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-[#0f766e] cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>استعادة</span>
                </button>
              )}
            </div>
          </div>

          {showFindReplace && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-[#f4f8f7] dark:bg-[#0e1619] p-2.5">
              <input
                type="text"
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                placeholder="النص المطلوب استبداله..."
                className="nova-input py-1.5 min-h-[34px] text-xs"
              />
              <input
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="الاستبدال بـ..."
                className="nova-input py-1.5 min-h-[34px] text-xs"
              />
              <button
                type="button"
                disabled={!findText}
                onClick={handleFindReplaceAll}
                className="nova-btn-primary text-xs min-h-[34px] py-1.5"
              >
                <span>استبدال الكل داخل الورقة</span>
              </button>
            </div>
          )}

          {/* Editable Data Grid */}
          <div className="overflow-x-auto max-h-[460px] rounded-2xl border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#0e1619]">
            <table className="w-full text-xs border-collapse" dir={rtlSheet ? 'rtl' : 'ltr'}>
              <thead className="sticky top-0 z-10 bg-[#eef5f3] dark:bg-[#162326]">
                {activeSheet.rows[0] && (
                  <tr>
                    <th className="px-2 py-2 border-b border-[#dce8e5] dark:border-[#213136] text-slate-400 font-semibold w-10 text-center">
                      #
                    </th>
                    {activeSheet.rows[0].map((cell, ci) => (
                      <th
                        key={ci}
                        className="p-1 border-b border-s border-[#dce8e5] dark:border-[#213136] min-w-[138px]"
                      >
                        <div className="flex items-center gap-0.5">
                          <input
                            type="text"
                            value={cell}
                            onChange={(e) => handleCellEdit(0, ci, e.target.value)}
                            className="w-full bg-transparent px-1.5 py-1 text-xs font-extrabold text-[#0f1f24] dark:text-white focus:bg-white dark:focus:bg-[#131d20] rounded outline-none focus:ring-1 focus:ring-[#0f766e]"
                          />
                          <button
                            type="button"
                            onClick={() => handleSortByColumn(ci)}
                            aria-label="فرز العمود"
                            title="فرز العمود"
                            className={`p-1 rounded cursor-pointer shrink-0 ${
                              sortState?.col === ci
                                ? 'text-[#0f766e] dark:text-[#2dd4bf]'
                                : 'text-slate-400 hover:text-[#0f766e]'
                            }`}
                          >
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                          {(activeSheet.rows[0]?.length ?? 0) > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteColumn(ci)}
                              aria-label="حذف العمود"
                              title="حذف العمود"
                              className="p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </th>
                    ))}
                    <th className="px-2 py-2 border-b border-s border-[#dce8e5] dark:border-[#213136] w-10" />
                  </tr>
                )}
              </thead>
              <tbody>
                {visibleRows
                  .filter((entry) => entry.idx > 0)
                  .map(({ row, idx }) => (
                    <tr
                      key={idx}
                      className="border-b border-[#edf3f1] dark:border-[#1b292e] hover:bg-[#f7fbfa] dark:hover:bg-[#132024]"
                    >
                      <td className="px-2 py-1.5 text-center text-[11px] text-slate-400 tabular-nums">
                        {idx}
                      </td>
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className="p-1 border-s border-[#edf3f1] dark:border-[#1b292e]"
                        >
                          <input
                            type="text"
                            value={cell}
                            onChange={(e) => handleCellEdit(idx, ci, e.target.value)}
                            className="w-full bg-transparent px-2 py-1 text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-[#131d20] rounded outline-none focus:ring-1 focus:ring-[#0f766e] min-w-[100px]"
                          />
                        </td>
                      ))}
                      <td className="px-1.5 py-1 border-s border-[#edf3f1] dark:border-[#1b292e] text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(idx)}
                          aria-label="حذف الصف"
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
              {liveColumnSums && (
                <tfoot className="sticky bottom-0 bg-[#eef8f6] dark:bg-[#132629] border-t-2 border-[#0f766e]/40">
                  <tr>
                    <td className="px-2 py-2 text-center text-[10px] font-extrabold text-[#0f766e] dark:text-[#2dd4bf]">
                      Σ
                    </td>
                    {liveColumnSums.map((sum, ci) => (
                      <td
                        key={ci}
                        className="px-2.5 py-2 border-s border-[#dce8e5] dark:border-[#213136] text-xs font-extrabold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums"
                      >
                        {sum !== null
                          ? sum.toLocaleString('en-US', { maximumFractionDigits: 2 })
                          : ci === 0
                          ? rtlSheet
                            ? 'الإجمالي المباشر'
                            : 'Live Total'
                          : ''}
                      </td>
                    ))}
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {filteredActiveRows.length > 60 && !showAllRows && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => setShowAllRows(true)}
                className="nova-btn-secondary text-xs min-h-[36px]"
              >
                عرض جميع الصفوف ({filteredActiveRows.length})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

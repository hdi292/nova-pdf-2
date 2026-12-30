import { useEffect, useRef, useState } from 'react';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { jsPDF } from 'jspdf';
import { Eye, Loader2 } from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { WordToPdfPanel } from '@/src/components/tools/WordToPdfPanel';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import {
  baseName,
  canvasToBytes,
  ensureArabicFontLoaded,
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
import {
  assertSafeZipArchive,
  escapeHtml,
  sanitizeHtmlFragment,
} from '@/src/lib/sanitizeHtml';
import { convertPptxToPdf } from '@/src/lib/pptxToPdf';
import { computeFittedSliceRect, computeSmartCanvasSlices } from '@/src/lib/smartPdfPagination';

const MAX_OFFICE_FILE_BYTES = 80 * 1024 * 1024;
const MAX_EXCEL_SHEETS = 25;
const MAX_EXCEL_ROWS = 1500;
const MAX_EXCEL_COLS = 80;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

function parseCsvBounded(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const limitChars = Math.min(text.length, 5 * 1024 * 1024);

  for (let i = 0; i < limitChars; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      if (row.length < MAX_EXCEL_COLS) row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (row.length < MAX_EXCEL_COLS) row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= MAX_EXCEL_ROWS) break;
    } else {
      cell += ch;
    }
  }
  if (rows.length < MAX_EXCEL_ROWS && (cell.length > 0 || row.length > 0)) {
    if (row.length < MAX_EXCEL_COLS) row.push(cell);
    rows.push(row);
  }
  return rows;
}

interface ParsedSheetData {
  name: string;
  rows: string[][];
}

async function parseSpreadsheetSafe(file: File): Promise<ParsedSheetData[]> {
  if (file.size > MAX_OFFICE_FILE_BYTES) {
    throw new Error('File exceeds maximum safe office size.');
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv')) {
    const text = await file.text();
    return [{ name: baseName(file.name), rows: parseCsvBounded(text) }];
  }

  const buf = await file.arrayBuffer();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) {
    const zip = await JSZip.loadAsync(buf);
    assertSafeZipArchive(zip, { maxEntries: 2500, maxUncompressedBytes: 160 * 1024 * 1024 });
  }

  const wb = XLSX.read(buf, { type: 'array', cellHTML: false, sheetRows: MAX_EXCEL_ROWS });
  const safeNames = wb.SheetNames.filter((n) => !FORBIDDEN_KEYS.has(n)).slice(0, MAX_EXCEL_SHEETS);
  return safeNames.map((name) => {
    const ws = Object.prototype.hasOwnProperty.call(wb.Sheets, name) ? wb.Sheets[name] : undefined;
    if (!ws) return { name, rows: [] };
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
    });
    const rows = rawRows
      .slice(0, MAX_EXCEL_ROWS)
      .map((r) => (Array.isArray(r) ? r.slice(0, MAX_EXCEL_COLS).map((c) => String(c ?? '')) : []));
    return { name, rows };
  });
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a compact, valid ICC v2.1 sRGB profile (big-endian header + D65/XYZ/TRC tags)
 * for PDF/A OutputIntent DestOutputProfile embedding.
 */
function buildMinimalSrgbIccProfile(): Uint8Array {
  const buf = new ArrayBuffer(384);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  const writeS15Fixed16 = (offset: number, val: number) => {
    view.setInt32(offset, Math.round(val * 65536), false);
  };
  const writeXYZType = (offset: number, x: number, y: number, z: number) => {
    writeAscii(offset, 'XYZ ');
    view.setUint32(offset + 4, 0, false);
    writeS15Fixed16(offset + 8, x);
    writeS15Fixed16(offset + 12, y);
    writeS15Fixed16(offset + 16, z);
  };

  // ICC 128-byte header
  view.setUint32(0, 384, false); // profile size
  writeAscii(12, 'mntr'); // Display device
  writeAscii(16, 'RGB '); // Color space
  writeAscii(20, 'XYZ '); // PCS
  view.setUint16(24, 2026, false);
  view.setUint16(26, 1, false);
  view.setUint16(28, 1, false);
  writeAscii(36, 'acsp'); // signature
  writeAscii(40, 'MSFT');
  view.setUint32(64, 0, false); // Perceptual
  // Illuminant D50
  writeS15Fixed16(68, 0.9642);
  writeS15Fixed16(72, 1.0);
  writeS15Fixed16(76, 0.8249);
  writeAscii(80, 'NOVA');

  // Tag count = 9
  view.setUint32(128, 9, false);
  const tags: [string, number, number][] = [
    ['desc', 240, 44],
    ['cprt', 284, 24],
    ['wtpt', 308, 20],
    ['rXYZ', 328, 20],
    ['gXYZ', 348, 20],
    ['bXYZ', 368, 20],
    ['rTRC', 128 + 4 + 9 * 12, 14], // reused 14-byte curv gamma 2.2
    ['gTRC', 128 + 4 + 9 * 12, 14],
    ['bTRC', 128 + 4 + 9 * 12, 14],
  ];
  const trcOffset = 240 - 16; // 224 -> adjusted cleanly:
  // Re-layout tag data sequentially starting at 244 (128 + 4 + 108 = 240)
  tags[6] = ['rTRC', 240, 14];
  tags[7] = ['gTRC', 240, 14];
  tags[8] = ['bTRC', 240, 14];
  tags[0] = ['desc', 256, 36];
  tags[1] = ['cprt', 292, 12];
  tags[2] = ['wtpt', 304, 20];
  tags[3] = ['rXYZ', 324, 20];
  tags[4] = ['gXYZ', 344, 20];
  tags[5] = ['bXYZ', 364, 20];

  tags.forEach(([sig, off, sz], idx) => {
    const base = 132 + idx * 12;
    writeAscii(base, sig);
    view.setUint32(base + 4, off, false);
    view.setUint32(base + 8, sz, false);
  });

  // curv gamma ~2.2 at offset 240 (14 bytes)
  writeAscii(240, 'curv');
  view.setUint32(244, 0, false);
  view.setUint32(248, 1, false);
  view.setUint16(252, Math.round(2.2 * 256), false);

  // desc at 256
  writeAscii(256, 'desc');
  view.setUint32(260, 0, false);
  view.setUint32(264, 5, false);
  writeAscii(268, 'sRGB\0');

  // text/cprt at 292
  writeAscii(292, 'text');
  view.setUint32(296, 0, false);
  writeAscii(300, 'CC0\0');

  // XYZ primaries
  writeXYZType(304, 0.9505, 1.0, 1.089); // wtpt D65
  writeXYZType(324, 0.4361, 0.2225, 0.0139); // rXYZ
  writeXYZType(344, 0.3851, 0.7169, 0.0971); // gXYZ
  writeXYZType(364, 0.1431, 0.0606, 0.7141); // bXYZ
  void trcOffset;

  return bytes;
}

async function sliceDomToPdf(
  element: HTMLElement,
  paper: 'a4' | 'letter',
  orientation: 'p' | 'l',
  onProgress?: (p: number) => void,
  widthPx?: number
): Promise<Uint8Array> {
  await ensureArabicFontLoaded('Cairo');
  const estHeight = Math.max(1, element.scrollHeight || element.offsetHeight || 1000);
  const safeScale = Math.max(1, Math.min(2.2, 13800 / estHeight));
  const resolvedW = widthPx || Math.max(1, element.scrollWidth || element.offsetWidth || 794);
  const canvas = await safeHtml2Canvas(element, {
    scale: safeScale,
    width: resolvedW,
    windowWidth: resolvedW,
    x: 0,
    y: 0,
    scrollX: 0,
    scrollY: 0,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
  });
  try {
    const pdf = new jsPDF({
      orientation,
      unit: 'mm',
      format: paper,
      compress: true,
    });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const pxPerMm = canvas.width / pageW;
    const maxSlicePx = Math.max(160, Math.floor((pageH - 6) * pxPerMm));
    const slices = computeSmartCanvasSlices(canvas, {
      maxSlicePx,
      bgHex: '#ffffff',
      minFillRatio: 0.35,
      fitSinglePageRatio: 1.28,
    });
    let pageIdx = 0;

    for (const sl of slices) {
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = Math.max(1, sl.height);
      const ctx = pageCanvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      ctx.drawImage(canvas, 0, sl.startY, canvas.width, sl.height, 0, 0, canvas.width, sl.height);
      const jpg = await canvasToBytes(pageCanvas, 'image/jpeg', 0.96);
      releaseCanvas(pageCanvas);

      const rect = computeFittedSliceRect({
        sliceWidthPx: canvas.width,
        sliceHeightPx: sl.height,
        pageWidthMm: pageW,
        pageHeightMm: pageH,
        padXMm: 0,
        padYMm: 3,
      });
      if (pageIdx > 0) pdf.addPage();
      pdf.addImage(jpg, 'JPEG', rect.x, rect.y, rect.w, rect.h, undefined, 'FAST');

      pageIdx += 1;
      if (onProgress) onProgress(Math.round(50 + (pageIdx / Math.max(1, slices.length)) * 45));
      await yieldToMain();
    }
    return new Uint8Array(pdf.output('arraybuffer'));
  } finally {
    releaseCanvas(canvas);
  }
}

export function OfficeAndArchiveTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  if (slug === 'word-to-pdf') {
    return <WordToPdfPanel onPreview={onPreview} />;
  }
  return <OfficeAndArchiveToolsInner slug={slug} onPreview={onPreview} />;
}

function OfficeAndArchiveToolsInner({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  const { lang, x } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFiles] = useState<File[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Office -> PDF shared options
  const [docDir, setDocDir] = useState<'auto' | 'rtl' | 'ltr'>('auto');
  const [paperSize, setPaperSize] = useState<'a4' | 'letter'>('a4');

  // Excel -> PDF
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('__all__');
  const [excelOrient, setExcelOrient] = useState<'p' | 'l'>('l');

  // PDF -> PowerPoint
  const [pptMode, setPptMode] = useState<'visual' | 'editable'>('visual');
  const [pptAspect, setPptAspect] = useState<'16:9' | '4:3'>('16:9');

  // PDF -> PDF/A
  const [pdfaStd, setPdfaStd] = useState<'1b' | '2b'>('2b');
  const [pdfaStripScripts, setPdfaStripScripts] = useState(true);

  // PDF -> Markdown
  const [mdIncludePages, setMdIncludePages] = useState(true);

  // PowerPoint -> PDF faithful renderer options
  const [pptxQuality, setPptxQuality] = useState<'standard' | 'high'>('high');
  const [pptxIncludeMaster, setPptxIncludeMaster] = useState(true);
  const [pptxFitSingleImage, setPptxFitSingleImage] = useState(true);
  const [pptxShowNumber, setPptxShowNumber] = useState(false);

  const fallbackUrlsRef = useRef<string[]>([]);
  const clearFallbackUrls = () => {
    fallbackUrlsRef.current.forEach((u) => {
      if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
    fallbackUrlsRef.current = [];
  };
  useEffect(() => () => clearFallbackUrls(), []);

  const acceptForSlug = (() => {
    if (slug === 'word-to-pdf') return '.docx,.doc,.txt,.html,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (slug === 'excel-to-pdf') return '.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv';
    if (slug === 'powerpoint-to-pdf') return '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation';
    return 'application/pdf,.pdf';
  })();

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(x.handoffReceived.replace('{name}', incoming.name));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    setError('');
    setSuccess('');
    setTotalPages(0);
    setSheetNames([]);
    setSelectedSheet('__all__');
    onPreview(null);
    clearFallbackUrls();
    if (!files[0]) return;

    let cancelled = false;
    (async () => {
      try {
        if (slug === 'excel-to-pdf') {
          const sheets = await parseSpreadsheetSafe(files[0]);
          if (cancelled) return;
          const names = sheets.map((s) => s.name);
          setSheetNames(names);
          setSelectedSheet(names.length > 1 ? '__all__' : names[0] || '__all__');
        } else if (slug.startsWith('pdf-')) {
          const count = await getPdfPageCount(files[0]);
          if (!cancelled) setTotalPages(count);
        }
      } catch {
        if (!cancelled) setError(slug.startsWith('pdf-') ? x.errPdfRead : x.invalidOffice);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, slug]);

  // 1. Word (.docx / .txt / .html) -> PDF
  const runWordToPdf = async () => {
    if (!files[0]) return setError(x.invalidOffice);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(15);
    const container = document.createElement('div');
    try {
      const file = files[0];
      if (file.size > MAX_OFFICE_FILE_BYTES) {
        throw new Error(x.invalidOffice);
      }
      const lower = file.name.toLowerCase();
      let htmlBody = '';
      if (lower.endsWith('.docx')) {
        const buf = await file.arrayBuffer();
        const zip = await JSZip.loadAsync(buf);
        assertSafeZipArchive(zip, { maxEntries: 2500, maxUncompressedBytes: 160 * 1024 * 1024 });
        const mammoth = await import('mammoth');
        const res = await mammoth.convertToHtml({ arrayBuffer: buf });
        htmlBody = sanitizeHtmlFragment(res.value || '');
      } else {
        const txt = await file.text();
        if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          htmlBody = sanitizeHtmlFragment(txt);
        } else {
          htmlBody = txt
            .split(/\n{2,}/)
            .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
            .join('');
        }
      }

      if (!htmlBody.trim()) {
        htmlBody = `<p>${escapeHtml(baseName(file.name))}</p>`;
      }

      const plainText = htmlBody.replace(/<[^>]+>/g, ' ');
      const resolvedDir = docDir === 'auto' ? (RTL_RE.test(plainText) ? 'rtl' : 'ltr') : docDir;
      const widthPx = paperSize === 'a4' ? 794 : 816;

      container.setAttribute('dir', resolvedDir);
      container.style.cssText = `
        position: fixed; left: -99999px; top: 0;
        width: ${widthPx}px; padding: 48px 54px;
        background: #ffffff; color: #0f172a;
        font-family: Amiri, Cairo, "Noto Sans", system-ui, sans-serif;
        font-size: 15px; line-height: 1.75; box-sizing: border-box;
      `;
      container.innerHTML = `
        <style>
          .nova-doc h1 { font-size: 24px; font-weight: 700; margin: 0 0 12px; color: #0f172a; }
          .nova-doc h2 { font-size: 19px; font-weight: 700; margin: 18px 0 8px; color: #0f766e; }
          .nova-doc h3 { font-size: 16px; font-weight: 700; margin: 14px 0 6px; }
          .nova-doc p { margin: 0 0 10px; }
          .nova-doc ul, .nova-doc ol { margin: 8px 0 12px; padding-inline-start: 22px; }
          .nova-doc table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13px; }
          .nova-doc th, .nova-doc td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: start; }
          .nova-doc th { background: #f1f5f9; font-weight: 700; }
          .nova-doc img { max-width: 100%; height: auto; border-radius: 4px; margin: 8px 0; }
        </style>
        <div class="nova-doc">${htmlBody}</div>
      `;
      document.body.appendChild(container);
      setProgress(45);

      const outBytes = await sliceDomToPdf(container, paperSize, 'p', setProgress);
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(file.name)}.pdf`,
        bytes: outBytes,
        mime: 'application/pdf',
        originalSize: file.size,
      });
      setSuccess(x.processSuccess);
    } catch (e) {
      setError(e instanceof Error ? e.message : x.invalidOffice);
    } finally {
      container.remove();
      setLoading(false);
    }
  };

  // 2. Excel (.xlsx / .xls / .csv) -> PDF
  const runExcelToPdf = async () => {
    if (!files[0]) return setError(x.invalidOffice);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(15);
    const container = document.createElement('div');
    try {
      const allSheets = await parseSpreadsheetSafe(files[0]);
      const targetSheets =
        selectedSheet === '__all__'
          ? allSheets
          : allSheets.filter((s) => s.name === selectedSheet);

      let joinedText = '';
      const sectionsHtml = targetSheets
        .map((sheet) => {
          const cleanRows = sheet.rows.filter((r) => r.some((cell) => cell.trim() !== ''));
          if (cleanRows.length === 0) return '';
          joinedText += cleanRows.slice(0, 200).flat().join(' ');
          const maxCols = Math.min(MAX_EXCEL_COLS, Math.max(1, ...cleanRows.map((r) => r.length)));
          const headerRow = cleanRows[0] || [];
          const bodyRows = cleanRows.slice(1);
          return `
            <div style="margin-bottom:24px;">
              <h2 style="font-size:17px;font-weight:700;color:#0f766e;margin:0 0 8px;">${escapeHtml(sheet.name)}</h2>
              <table style="width:100%;border-collapse:collapse;font-size:12px;">
                <thead>
                  <tr>
                    ${Array.from({ length: maxCols }, (_, ci) => `<th style="border:1px solid #cbd5e1;background:#f0fdfa;padding:6px 8px;font-weight:700;text-align:start;">${escapeHtml(String(headerRow[ci] ?? ''))}</th>`).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${bodyRows
                    .map(
                      (row, rIdx) => `
                    <tr style="background:${rIdx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
                      ${Array.from({ length: maxCols }, (_, ci) => `<td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:start;font-variant-numeric:tabular-nums;">${escapeHtml(String(row[ci] ?? ''))}</td>`).join('')}
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `;
        })
        .join('');

      const resolvedDir = docDir === 'auto' ? (RTL_RE.test(joinedText) ? 'rtl' : 'ltr') : docDir;
      const widthPx =
        excelOrient === 'l'
          ? paperSize === 'a4'
            ? 1122
            : 1056
          : paperSize === 'a4'
          ? 794
          : 816;

      container.setAttribute('dir', resolvedDir);
      container.style.cssText = `
        position: fixed; left: -99999px; top: 0;
        width: ${widthPx}px; padding: 36px;
        background: #ffffff; color: #0f172a;
        font-family: Cairo, Amiri, system-ui, sans-serif;
        box-sizing: border-box;
      `;
      container.innerHTML = sectionsHtml || `<p>${escapeHtml(baseName(files[0].name))}</p>`;
      document.body.appendChild(container);
      setProgress(45);

      const outBytes = await sliceDomToPdf(container, paperSize, excelOrient, setProgress, widthPx);
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}.pdf`,
        bytes: outBytes,
        mime: 'application/pdf',
        originalSize: files[0].size,
      });
      setSuccess(x.processSuccess);
    } catch (e) {
      setError(e instanceof Error ? e.message : x.invalidOffice);
    } finally {
      container.remove();
      setLoading(false);
    }
  };

  // 3. PowerPoint (.pptx) -> PDF (faithful OOXML geometry, themes, backgrounds, RTL Arabic & full-bleed images)
  const runPowerPointToPdf = async () => {
    if (!files[0]) return setError(x.invalidOffice);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(8);
    clearFallbackUrls();
    try {
      if (files[0].size > MAX_OFFICE_FILE_BYTES) {
        throw new Error(x.invalidOffice);
      }
      const res = await convertPptxToPdf(files[0], {
        dirOverride: docDir,
        quality: pptxQuality,
        includeMaster: pptxIncludeMaster,
        fitSingleImage: pptxFitSingleImage,
        showSlideNumber: pptxShowNumber,
        onProgress: (p) => setProgress(p),
      });
      fallbackUrlsRef.current = res.fallbackPages;
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}.pdf`,
        bytes: res.bytes,
        mime: 'application/pdf',
        originalSize: files[0].size,
        fallbackPages: res.fallbackPages,
        summaryNote: `${res.slideCount} ${lang === 'ar' ? 'شريحة' : 'slides'} · ${res.aspectLabel}`,
      });
      setSuccess(x.processSuccess);
    } catch (e) {
      setError(e instanceof Error ? e.message : x.invalidOffice);
    } finally {
      setLoading(false);
    }
  };

  // 4. PDF -> PowerPoint (.pptx)
  const runPdfToPowerPoint = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(5);
    try {
      const PptxGenJS = (await import('pptxgenjs')).default;
      const pptx = new PptxGenJS();
      pptx.layout = pptAspect === '16:9' ? 'LAYOUT_WIDE' : 'LAYOUT_4x3';
      const slideW = pptAspect === '16:9' ? 13.333 : 10;
      const slideH = pptAspect === '16:9' ? 7.5 : 7.5;

      const buf = await files[0].arrayBuffer();

      if (pptMode === 'visual') {
        const pdfDoc = await loadPdfJsDocument(buf);
        try {
          const total = pdfDoc.numPages;
          const pptScale = getAdaptiveRenderScale(total, 2.2);
          for (let i = 1; i <= total; i++) {
            const canvas = await renderPageToCanvas(pdfDoc, i, pptScale);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
            const aspect = canvas.width / Math.max(1, canvas.height);
            releaseCanvas(canvas);

            const slide = pptx.addSlide();
            let drawW = slideW;
            let drawH = slideW / aspect;
            if (drawH > slideH) {
              drawH = slideH;
              drawW = slideH * aspect;
            }
            slide.addImage({
              data: dataUrl,
              x: (slideW - drawW) / 2,
              y: (slideH - drawH) / 2,
              w: drawW,
              h: drawH,
            });
            setProgress(Math.round(10 + (i / total) * 80));
            await yieldToMain();
          }
        } finally {
          await destroyPdfJsDocument(pdfDoc);
        }
      } else {
        const pages = await extractPdfPagesText(buf, (p) => setProgress(Math.round(10 + p * 0.75)));
        for (const page of pages) {
          const slide = pptx.addSlide();
          const lines = page.lines.map((l) => l.text).filter(Boolean);
          const rtlSlide = RTL_RE.test(page.text);
          const title = lines[0] || `Page ${page.pageNumber}`;
          const body = lines.slice(1, 20).join('\n') || ' ';

          slide.addText(title, {
            x: 0.6,
            y: 0.4,
            w: slideW - 1.2,
            h: 0.85,
            fontSize: 22,
            bold: true,
            color: '0F172A',
            align: rtlSlide ? 'right' : 'left',
            rtlMode: rtlSlide,
          });
          slide.addText(body, {
            x: 0.6,
            y: 1.4,
            w: slideW - 1.2,
            h: slideH - 1.8,
            fontSize: 14,
            color: '334155',
            valign: 'top',
            align: rtlSlide ? 'right' : 'left',
            rtlMode: rtlSlide,
          });
          if (page.text) {
            slide.addNotes(page.text);
          }
        }
      }

      setProgress(95);
      const rawOut = (await pptx.write({ outputType: 'uint8array' })) as Uint8Array;
      setProgress(100);
      onPreview({
        kind: 'pptx',
        filename: `${baseName(files[0].name)}.pptx`,
        bytes: rawOut,
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        originalSize: files[0].size,
        summaryNote: `${totalPages || 1} slides`,
      });
      setSuccess(x.pptxReady);
    } catch (e) {
      setError(e instanceof Error ? e.message : x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  // 5. PDF -> PDF/A archival
  const runPdfToPdfA = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(20);
    try {
      const doc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });

      if (pdfaStripScripts) {
        try {
          doc.getForm().flatten();
        } catch {
          // ignore if no AcroForm
        }
        try {
          doc.catalog.delete(PDFName.of('OpenAction'));
          doc.catalog.delete(PDFName.of('AA'));
          doc.catalog.delete(PDFName.of('JavaScript'));
          doc.catalog.delete(PDFName.of('AcroForm'));
        } catch {
          // ignore
        }
      }

      const title = doc.getTitle() || baseName(files[0].name);
      const nowIso = new Date().toISOString();
      const part = pdfaStd === '1b' ? '1' : '2';

      doc.setTitle(title);
      doc.setProducer(`Nova PDF (PDF/A-${part}B)`);
      doc.setCreator('Nova PDF');
      doc.setModificationDate(new Date());

      // Embed sRGB ICC OutputIntent
      const iccBytes = buildMinimalSrgbIccProfile();
      const iccStream = doc.context.stream(iccBytes, {
        N: PDFNumber.of(3),
        Alternate: PDFName.of('DeviceRGB'),
      });
      const iccRef = doc.context.register(iccStream);

      const outputIntentDict = doc.context.obj({
        Type: PDFName.of('OutputIntent'),
        S: PDFName.of('GTS_PDFA1'),
        OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'),
        RegistryName: PDFString.of('http://www.color.org'),
        Info: PDFString.of('sRGB IEC61966-2.1'),
        DestOutputProfile: iccRef,
      });
      const intentRef = doc.context.register(outputIntentDict);
      const intentsArray = PDFArray.withContext(doc.context);
      intentsArray.push(intentRef);
      doc.catalog.set(PDFName.of('OutputIntents'), intentsArray);

      // Embed XMP Metadata packet
      const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <pdfaid:part>${part}</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
   <xmp:CreatorTool>Nova PDF</xmp:CreatorTool>
   <xmp:ModifyDate>${nowIso}</xmp:ModifyDate>
   <pdf:Producer>Nova PDF (PDF/A-${part}B)</pdf:Producer>
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(title)}</rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

      const xmpStream = doc.context.stream(new TextEncoder().encode(xmp), {
        Type: PDFName.of('Metadata'),
        Subtype: PDFName.of('XML'),
      });
      const xmpRef = doc.context.register(xmpStream);
      doc.catalog.set(PDFName.of('Metadata'), xmpRef);

      const markDict: PDFDict = doc.context.obj({ Marked: true });
      doc.catalog.set(PDFName.of('MarkInfo'), markDict);

      setProgress(85);
      const outBytes = await doc.save({ useObjectStreams: pdfaStd === '2b' });
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-pdfa-${pdfaStd}.pdf`,
        bytes: outBytes,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `PDF/A-${pdfaStd.toUpperCase()} · sRGB`,
      });
      setSuccess(x.processSuccess);
    } catch (e) {
      setError(e instanceof Error ? e.message : x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  // 6. PDF -> Markdown (.md)
  const runPdfToMarkdown = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    try {
      const buf = await files[0].arrayBuffer();
      const doc = await loadPdfJsDocument(buf);
      const total = doc.numPages;

      interface RichLine {
        text: string;
        fontSize: number;
        items: { x: number; text: string }[];
      }
      const pageLines: { page: number; lines: RichLine[] }[] = [];
      const allSizes: number[] = [];

      try {
        for (let p = 1; p <= total; p++) {
          const page = await doc.getPage(p);
          const tc = await page.getTextContent();
          const rowMap = new Map<number, { x: number; size: number; text: string }[]>();

          for (const raw of tc.items) {
            if (!('str' in raw) || !raw.str || !raw.str.trim()) continue;
            const tx = raw.transform;
            const x = Math.round(tx[4]);
            const y = Math.round(tx[5] / 4) * 4;
            const size = Math.max(6, Math.round(Math.hypot(tx[0], tx[1]) || tx[3] || 11));
            const list = rowMap.get(y) || [];
            list.push({ x, size, text: raw.str });
            rowMap.set(y, list);
          }

          const ys = Array.from(rowMap.keys()).sort((a, b) => b - a);
          const lines: RichLine[] = ys.map((y) => {
            const items = rowMap.get(y) || [];
            const joined = items.map((i) => i.text).join('');
            const isRtlLine = RTL_RE.test(joined);
            const sorted = items.sort((a, b) => (isRtlLine ? b.x - a.x : a.x - b.x));
            const avgSize =
              sorted.reduce((acc, i) => acc + i.size, 0) / Math.max(1, sorted.length);
            allSizes.push(avgSize);
            return {
              text: sorted.map((i) => i.text).join(' ').replace(/\s+/g, ' ').trim(),
              fontSize: avgSize,
              items: sorted.map((i) => ({ x: i.x, text: i.text.trim() })),
            };
          });
          pageLines.push({ page: p, lines });
          setProgress(Math.round(10 + (p / total) * 75));
          await yieldToMain();
        }
      } finally {
        await destroyPdfJsDocument(doc);
      }

      const sortedSizes = [...allSizes].sort((a, b) => a - b);
      const medianSize = sortedSizes[Math.floor(sortedSizes.length / 2)] || 11;

      const mdSections: string[] = [];
      for (const pl of pageLines) {
        const blocks: string[] = [];
        if (mdIncludePages) {
          blocks.push(`<!-- Page ${pl.page} -->\n\n---`);
        }
        let tableBuffer: string[][] = [];
        const flushTable = () => {
          if (tableBuffer.length >= 2) {
            const cols = Math.max(...tableBuffer.map((r) => r.length));
            const padRow = (r: string[]) =>
              `| ${Array.from({ length: cols }, (_, ci) => (r[ci] || '').replace(/\|/g, '\\|')).join(' | ')} |`;
            const header = padRow(tableBuffer[0]);
            const sep = `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`;
            const rows = tableBuffer.slice(1).map(padRow);
            blocks.push([header, sep, ...rows].join('\n'));
          } else if (tableBuffer.length === 1) {
            blocks.push(tableBuffer[0].join(' '));
          }
          tableBuffer = [];
        };

        for (const line of pl.lines) {
          if (!line.text) continue;
          // Check column gap for potential table row
          const orderedByX = [...line.items].sort((a, b) => a.x - b.x);
          const cells: string[] = [];
          let curr = '';
          let prevX = orderedByX[0]?.x ?? 0;
          for (const it of orderedByX) {
            if (Math.abs(it.x - prevX) > 36 && curr) {
              cells.push(curr.trim());
              curr = it.text;
            } else {
              curr = curr ? `${curr} ${it.text}` : it.text;
            }
            prevX = it.x;
          }
          if (curr) cells.push(curr.trim());

          if (cells.length >= 2 && line.fontSize <= medianSize * 1.12) {
            tableBuffer.push(cells);
            continue;
          }
          flushTable();

          if (line.fontSize >= medianSize * 1.5 && line.text.length < 110) {
            blocks.push(`# ${line.text}`);
          } else if (line.fontSize >= medianSize * 1.24 && line.text.length < 120) {
            blocks.push(`## ${line.text}`);
          } else if (line.fontSize >= medianSize * 1.1 && line.text.length < 85) {
            blocks.push(`### ${line.text}`);
          } else if (/^[•●▪◦\-*]\s+/.test(line.text)) {
            blocks.push(`- ${line.text.replace(/^[•●▪◦\-*]\s+/, '')}`);
          } else {
            blocks.push(line.text);
          }
        }
        flushTable();
        mdSections.push(blocks.join('\n\n'));
      }

      const mdOut = `# ${baseName(files[0].name)}\n\n${mdSections.join('\n\n')}\n`;
      const mdBytes = new TextEncoder().encode(mdOut);
      setProgress(100);
      onPreview({
        kind: 'markdown',
        filename: `${baseName(files[0].name)}.md`,
        bytes: mdBytes,
        mime: 'text/markdown;charset=utf-8',
        originalSize: files[0].size,
        textContent: mdOut,
        summaryNote: `${total} pages`,
      });
      setSuccess(x.markdownReady);
    } catch (e) {
      setError(e instanceof Error ? e.message : x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <FileDrop files={files} onFilesChange={setFiles} accept={acceptForSlug} multiple={false} />

      {totalPages > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300 tabular-nums">
          {x.pagesCount}: <span className="font-bold text-[#0f766e] dark:text-[#2dd4bf]">{totalPages}</span>
        </p>
      )}

      {/* Word / Excel / PowerPoint -> PDF options */}
      {(slug === 'word-to-pdf' || slug === 'excel-to-pdf' || slug === 'powerpoint-to-pdf') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
              {f.officeDirectionLabel}
            </label>
            <select
              value={docDir}
              onChange={(e) => setDocDir(e.target.value as typeof docDir)}
              className="nova-input"
            >
              <option value="auto">{f.officeAutoDir}</option>
              <option value="rtl">{f.dirRtl}</option>
              <option value="ltr">{f.dirLtr}</option>
            </select>
          </div>

          {slug !== 'powerpoint-to-pdf' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                {f.paperSizeLabel}
              </label>
              <select
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as typeof paperSize)}
                className="nova-input"
              >
                <option value="a4">A4</option>
                <option value="letter">Letter</option>
              </select>
            </div>
          )}

          {slug === 'excel-to-pdf' && (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  {f.imgOrientLabel}
                </label>
                <select
                  value={excelOrient}
                  onChange={(e) => setExcelOrient(e.target.value as 'p' | 'l')}
                  className="nova-input"
                >
                  <option value="l">{f.orientLandscape}</option>
                  <option value="p">{f.orientPortrait}</option>
                </select>
              </div>
              {sheetNames.length > 0 && (
                <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    {f.excelSheetLabel}
                  </label>
                  <select
                    value={selectedSheet}
                    onChange={(e) => setSelectedSheet(e.target.value)}
                    className="nova-input max-w-sm"
                  >
                    <option value="__all__">{f.excelAllSheets} ({sheetNames.length})</option>
                    {sheetNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}
          {slug === 'powerpoint-to-pdf' && (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  {lang === 'ar' ? 'جودة ودقة الشرائح' : 'Render quality'}
                </label>
                <select
                  value={pptxQuality}
                  onChange={(e) => setPptxQuality(e.target.value as 'standard' | 'high')}
                  className="nova-input"
                >
                  <option value="high">{lang === 'ar' ? 'عالية الدقة (الأفضل للعرض والطباعة)' : 'High resolution (sharpest)'}</option>
                  <option value="standard">{lang === 'ar' ? 'قياسية (أسرع وحجم أصغر)' : 'Standard (faster, smaller)'}</option>
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pptxIncludeMaster}
                    onChange={(e) => setPptxIncludeMaster(e.target.checked)}
                    className="accent-[#0f766e]"
                  />
                  <span>
                    {lang === 'ar'
                      ? 'تضمين الخلفية وتصميم الشريحة الرئيسية (مطابق لـ PowerPoint)'
                      : 'Include master background & theme shapes'}
                  </span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pptxFitSingleImage}
                    onChange={(e) => setPptxFitSingleImage(e.target.checked)}
                    className="accent-[#0f766e]"
                  />
                  <span>
                    {lang === 'ar'
                      ? 'ملء الصفحة تلقائياً للشرائح المكونة من صورة واحدة'
                      : 'Auto-fit single-image slides full-bleed'}
                  </span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pptxShowNumber}
                    onChange={(e) => setPptxShowNumber(e.target.checked)}
                    className="accent-[#0f766e]"
                  />
                  <span>
                    {lang === 'ar' ? 'إضافة رقم الشريحة بالزاوية' : 'Show corner slide number'}
                  </span>
                </label>
              </div>
            </>
          )}
        </div>
      )}

      {/* PDF -> PowerPoint */}
      {slug === 'pdf-to-powerpoint' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
              {f.splitModeLabel}
            </label>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setPptMode('visual')}
                className={`p-3 rounded-xl border text-start text-sm font-semibold cursor-pointer ${
                  pptMode === 'visual'
                    ? 'border-[#0f766e] bg-teal-50/70 dark:bg-teal-950/30 text-[#0f766e] dark:text-[#2dd4bf]'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                {f.pptModeVisual}
              </button>
              <button
                type="button"
                onClick={() => setPptMode('editable')}
                className={`p-3 rounded-xl border text-start text-sm font-semibold cursor-pointer ${
                  pptMode === 'editable'
                    ? 'border-[#0f766e] bg-teal-50/70 dark:bg-teal-950/30 text-[#0f766e] dark:text-[#2dd4bf]'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                {f.pptModeEditable}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
              {f.pptAspectLabel}
            </label>
            <div className="flex gap-2">
              {(['16:9', '4:3'] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setPptAspect(ratio)}
                  className={`flex-1 min-h-[42px] rounded-xl text-sm font-bold cursor-pointer tabular-nums ${
                    pptAspect === ratio
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* PDF -> PDF/A */}
      {slug === 'pdf-to-pdfa' && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
              {f.pdfaStandardLabel}
            </label>
            <div className="flex flex-wrap gap-2">
              {(['2b', '1b'] as const).map((std) => (
                <button
                  key={std}
                  type="button"
                  onClick={() => setPdfaStd(std)}
                  className={`min-h-[40px] px-4 rounded-xl text-sm font-bold cursor-pointer tabular-nums ${
                    pdfaStd === std
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  PDF/A-{std.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={pdfaStripScripts}
              onChange={(e) => setPdfaStripScripts(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>{f.pdfaStripScripts}</span>
          </label>
        </div>
      )}

      {/* PDF -> Markdown */}
      {slug === 'pdf-to-markdown' && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
          <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={mdIncludePages}
              onChange={(e) => setMdIncludePages(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>{f.mdIncludePageDividers}</span>
          </label>
        </div>
      )}

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0}
        onClick={() => {
          if (slug === 'word-to-pdf') return runWordToPdf();
          if (slug === 'excel-to-pdf') return runExcelToPdf();
          if (slug === 'powerpoint-to-pdf') return runPowerPointToPdf();
          if (slug === 'pdf-to-powerpoint') return runPdfToPowerPoint();
          if (slug === 'pdf-to-pdfa') return runPdfToPdfA();
          if (slug === 'pdf-to-markdown') return runPdfToMarkdown();
        }}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        <span>{x.startPreview}</span>
      </button>
    </div>
  );
}

import type { ExtractedPage, PdfTextLine } from '@/src/lib/pdfWorker';
import { fixArabicText } from '@/src/lib/pdf';

export interface SpatialCellSpan {
  x0: number;
  x1: number;
  y: number;
  text: string;
}

export interface ExtractedTableData {
  id: string;
  name: string;
  pageStart: number;
  pageEnd: number;
  isRtl: boolean;
  rows: string[][];
}

export type TableExtractionMode = 'smart' | 'strict' | 'relaxed';

const HAS_RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

export function toWesternDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٬/g, ',')
    .replace(/٫/g, '.');
}

export function parsePageRangeFilter(input: string, maxPages: number): Set<number> | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const result = new Set<number>();
  for (const part of trimmed.split(/[,،\s]+/)) {
    if (!part) continue;
    const rangeMatch = part.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (rangeMatch) {
      const a = Math.max(1, Math.min(maxPages, Number(rangeMatch[1])));
      const b = Math.max(1, Math.min(maxPages, Number(rangeMatch[2])));
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let p = lo; p <= hi; p++) result.add(p);
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= maxPages) result.add(p);
    }
  }
  return result.size > 0 ? result : null;
}

/** Merge tightly adjacent spans on the same horizontal visual line into logical cell tokens */
function lineToCellSpans(line: PdfTextLine, minColGap: number): SpatialCellSpan[] {
  if (!line.items || line.items.length === 0) return [];
  const raw = line.items
    .map((it) => {
      const w = typeof it.w === 'number' && it.w > 0 ? it.w : Math.max(4, it.text.length * 4.5);
      return {
        x0: it.x,
        x1: it.x + w,
        y: line.y,
        text: it.text.trim(),
      };
    })
    .filter((s) => s.text.length > 0);

  if (raw.length === 0) return [];
  const lineIsRtl = HAS_RTL_RE.test(raw.map((s) => s.text).join(' '));

  // Sort left-to-right physically for interval clustering
  const sorted = [...raw].sort((a, b) => a.x0 - b.x0);
  const merged: SpatialCellSpan[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    const gap = curr.x0 - prev.x1;
    if (gap <= minColGap) {
      prev.x1 = Math.max(prev.x1, curr.x1);
      prev.text = lineIsRtl ? `${curr.text} ${prev.text}` : `${prev.text} ${curr.text}`;
    } else {
      merged.push({ ...curr });
    }
  }

  return merged.map((c) => ({
    ...c,
    text: c.text.replace(/\s+/g, ' ').trim(),
  }));
}

interface ColumnCluster {
  minX: number;
  maxX: number;
  center: number;
  hits: number;
}

function clusterColumns(linesSpans: SpatialCellSpan[][], snapTolerance = 22): ColumnCluster[] {
  const allSpans = linesSpans.flat();
  if (allSpans.length === 0) return [];

  // Sort spans by left coordinate and build global column bands
  const sorted = [...allSpans].sort((a, b) => (a.x0 + a.x1) / 2 - (b.x0 + b.x1) / 2);
  const clusters: ColumnCluster[] = [];

  for (const sp of sorted) {
    const center = (sp.x0 + sp.x1) / 2;
    let best: ColumnCluster | null = null;
    let bestDist = Infinity;

    for (const cl of clusters) {
      const overlaps = sp.x0 <= cl.maxX + snapTolerance * 0.45 && sp.x1 >= cl.minX - snapTolerance * 0.45;
      const dist = Math.abs(center - cl.center);
      if ((overlaps || dist <= snapTolerance) && dist < bestDist) {
        best = cl;
        bestDist = dist;
      }
    }

    if (best) {
      best.minX = Math.min(best.minX, sp.x0);
      best.maxX = Math.max(best.maxX, sp.x1);
      best.center = (best.center * best.hits + center) / (best.hits + 1);
      best.hits += 1;
    } else {
      clusters.push({
        minX: sp.x0,
        maxX: sp.x1,
        center,
        hits: 1,
      });
    }
  }

  // Merge neighboring narrow clusters that overlap significantly
  clusters.sort((a, b) => a.center - b.center);
  const consolidated: ColumnCluster[] = [];
  for (const cl of clusters) {
    const prev = consolidated[consolidated.length - 1];
    if (prev && (cl.minX < prev.maxX - 4 || Math.abs(cl.center - prev.center) < snapTolerance * 0.85)) {
      prev.minX = Math.min(prev.minX, cl.minX);
      prev.maxX = Math.max(prev.maxX, cl.maxX);
      prev.center = (prev.center * prev.hits + cl.center * cl.hits) / (prev.hits + cl.hits);
      prev.hits += cl.hits;
    } else {
      consolidated.push({ ...cl });
    }
  }

  // Filter out 1-hit stray outlier bands when multi-hit columns exist
  const strongCols = consolidated.filter((c) => c.hits >= 2);
  return strongCols.length >= 2 ? strongCols : consolidated;
}

function mapSpansBlockToTable(
  block: SpatialCellSpan[][],
  pageNumber: number,
  tableIndex: number,
  minCols: number
): ExtractedTableData | null {
  if (block.length < 2) return null;
  const cols = clusterColumns(block, 24);
  if (cols.length < minCols) return null;

  const isRtl = HAS_RTL_RE.test(block.flat().map((s) => s.text).join(' '));
  const orderedCols = isRtl ? [...cols].sort((a, b) => b.center - a.center) : cols;

  const rows: string[][] = [];
  for (const lineSpans of block) {
    const row = new Array<string>(orderedCols.length).fill('');
    for (const sp of lineSpans) {
      const spCenter = (sp.x0 + sp.x1) / 2;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let c = 0; c < orderedCols.length; c++) {
        const d = Math.abs(spCenter - orderedCols[c].center);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = c;
        }
      }
      row[bestIdx] = row[bestIdx] ? `${row[bestIdx]} ${sp.text}` : sp.text;
    }

    const nonEmptyCount = row.filter((c) => c.trim().length > 0).length;
    if (nonEmptyCount >= 1) {
      rows.push(row.map((c) => c.trim()));
    }
  }

  // Drop columns that ended up 100% empty
  const activeColIndices: number[] = [];
  for (let c = 0; c < orderedCols.length; c++) {
    if (rows.some((r) => (r[c] || '').length > 0)) {
      activeColIndices.push(c);
    }
  }
  if (activeColIndices.length < minCols || rows.length < 2) return null;

  const compactRows = rows.map((r) => activeColIndices.map((ci) => r[ci] || ''));
  return {
    id: `tbl-${pageNumber}-${tableIndex}-${Math.random().toString(36).slice(2, 7)}`,
    name: `جدول ${tableIndex} (ص ${pageNumber})`,
    pageStart: pageNumber,
    pageEnd: pageNumber,
    isRtl,
    rows: compactRows,
  };
}

/** Extract column-aligned tables from extracted PDF pages */
export function extractTablesFromPages(
  pages: ExtractedPage[],
  opts: {
    mode: TableExtractionMode;
    mergeMultiPage: boolean;
    cleanArabic: boolean;
    normalizeDigits: boolean;
  }
): ExtractedTableData[] {
  const minCols = opts.mode === 'strict' ? 3 : 2;
  const colGap = opts.mode === 'relaxed' ? 12 : opts.mode === 'strict' ? 20 : 16;

  const rawTables: ExtractedTableData[] = [];
  let globalIdx = 0;

  for (const page of pages) {
    // Convert each line into horizontal cell spans
    const parsedLines = page.lines.map((line) => ({
      y: line.y,
      spans: lineToCellSpans(line, colGap),
    }));

    // Segment lines into contiguous multi-column blocks (allowing 1-line single-cell continuation)
    const blocks: SpatialCellSpan[][][] = [];
    let currentBlock: SpatialCellSpan[][] = [];
    let prevY: number | null = null;

    for (let i = 0; i < parsedLines.length; i++) {
      const { y, spans } = parsedLines[i];
      const nextSpans = parsedLines[i + 1]?.spans;
      const yGap = prevY !== null ? Math.abs(prevY - y) : 0;

      const isMultiCell = spans.length >= minCols;
      const isShortContinuation =
        currentBlock.length > 0 &&
        spans.length >= 1 &&
        yGap <= 28 &&
        nextSpans &&
        nextSpans.length >= minCols;

      if ((isMultiCell || isShortContinuation) && (prevY === null || yGap <= 42)) {
        currentBlock.push(spans);
        prevY = y;
      } else {
        if (currentBlock.length >= 2) {
          blocks.push(currentBlock);
        }
        currentBlock = isMultiCell ? [spans] : [];
        prevY = isMultiCell ? y : null;
      }
    }
    if (currentBlock.length >= 2) {
      blocks.push(currentBlock);
    }

    for (const blk of blocks) {
      globalIdx++;
      const table = mapSpansBlockToTable(blk, page.pageNumber, globalIdx, minCols);
      if (table) {
        rawTables.push(table);
      }
    }
  }

  // Fallback structured key-value lines if no multi-column block met criteria
  if (rawTables.length === 0) {
    const fallbackRows: string[][] = [];
    for (const p of pages) {
      for (const l of p.lines) {
        const clean = l.text.trim();
        if (!clean) continue;
        // Split cleanly on colon or multiple spaces if present
        const colonMatch = clean.match(/^([^:：]{2,42})[:：]\s+(.+)$/);
        if (colonMatch) {
          fallbackRows.push([String(p.pageNumber), colonMatch[1].trim(), colonMatch[2].trim()]);
        } else {
          fallbackRows.push([String(p.pageNumber), clean, '']);
        }
      }
    }
    if (fallbackRows.length > 0) {
      const hasThird = fallbackRows.some((r) => r[2].length > 0);
      const header = hasThird ? ['الصفحة', 'البند / العمود', 'القيمة / المحتوى'] : ['الصفحة', 'النص'];
      const rows = hasThird
        ? [header, ...fallbackRows]
        : [header, ...fallbackRows.map((r) => [r[0], r[1]])];
      rawTables.push({
        id: 'tbl-fallback-1',
        name: 'جدول مستخرج (كامل المستند)',
        pageStart: pages[0]?.pageNumber ?? 1,
        pageEnd: pages[pages.length - 1]?.pageNumber ?? 1,
        isRtl: HAS_RTL_RE.test(rows.flat().join(' ')),
        rows,
      });
    }
  }

  let finalTables = rawTables;

  // Optionally merge consecutive multi-page tables with matching column count
  if (opts.mergeMultiPage && rawTables.length > 1) {
    const merged: ExtractedTableData[] = [];
    for (const tbl of rawTables) {
      const prev = merged[merged.length - 1];
      const prevCols = prev?.rows[0]?.length ?? 0;
      const currCols = tbl.rows[0]?.length ?? 0;
      if (
        prev &&
        prevCols === currCols &&
        tbl.pageStart <= prev.pageEnd + 1
      ) {
        // Deduplicate repeated header row if first row matches prev's header
        const prevHeader = prev.rows[0]?.join('|') || '';
        const currHeader = tbl.rows[0]?.join('|') || '';
        const rowsToAppend = prevHeader && prevHeader === currHeader ? tbl.rows.slice(1) : tbl.rows;
        prev.rows = [...prev.rows, ...rowsToAppend];
        prev.pageEnd = Math.max(prev.pageEnd, tbl.pageEnd);
        prev.name =
          prev.pageStart === prev.pageEnd
            ? `جدول (ص ${prev.pageStart})`
            : `جدول مدمج (ص ${prev.pageStart}–${prev.pageEnd})`;
      } else {
        merged.push({ ...tbl, rows: tbl.rows.map((r) => [...r]) });
      }
    }
    finalTables = merged;
  }

  // Apply text normalization & digit conversion if requested
  if (opts.cleanArabic || opts.normalizeDigits) {
    finalTables = finalTables.map((tbl) => ({
      ...tbl,
      rows: tbl.rows.map((row) =>
        row.map((cell) => {
          let next = cell;
          if (opts.cleanArabic) {
            next = fixArabicText(next, {
              fixSpaces: true,
              fixPunctuation: true,
              removeTatweel: true,
            });
          }
          if (opts.normalizeDigits) {
            next = toWesternDigits(next);
          }
          return next;
        })
      ),
    }));
  }

  return finalTables.map((tbl, idx) => ({
    ...tbl,
    name:
      tbl.pageStart === tbl.pageEnd
        ? `جدول ${idx + 1} (ص ${tbl.pageStart})`
        : `جدول ${idx + 1} (ص ${tbl.pageStart}–${tbl.pageEnd})`,
  }));
}

export interface NumericColStat {
  colIndex: number;
  header: string;
  count: number;
  sum: number;
  avg: number;
  max: number;
}

export function computeNumericColumnStats(rows: string[][]): NumericColStat[] {
  if (rows.length < 2) return [];
  const headers = rows[0] || [];
  const dataRows = rows.slice(1);
  const stats: NumericColStat[] = [];

  for (let c = 0; c < headers.length; c++) {
    const nums: number[] = [];
    for (const r of dataRows) {
      const raw = toWesternDigits((r[c] || '').trim())
        .replace(/[,،\s]/g, '')
        .replace(/[%٪$€£ر\.س]/g, '');
      if (!raw || !/^-?\d+(\.\d+)?$/.test(raw)) continue;
      const val = Number(raw);
      if (Number.isFinite(val)) nums.push(val);
    }
    if (nums.length >= 2 && nums.length >= Math.floor(dataRows.length * 0.4)) {
      const sum = nums.reduce((a, b) => a + b, 0);
      stats.push({
        colIndex: c,
        header: headers[c] || `عمود ${c + 1}`,
        count: nums.length,
        sum: Number(sum.toFixed(2)),
        avg: Number((sum / nums.length).toFixed(2)),
        max: Math.max(...nums),
      });
    }
  }
  return stats;
}

export function tablesToObjectsJson(rows: string[][]): Record<string, string>[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map((h, i) => h.trim() || `column_${i + 1}`);
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = r[i] ?? '';
    });
    return obj;
  });
}

export function tableToMarkdown(rows: string[][]): string {
  if (rows.length === 0) return '';
  const cols = Math.max(...rows.map((r) => r.length));
  const padRow = (r: string[]) =>
    Array.from({ length: cols }, (_, i) => (r[i] ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' '));
  const header = padRow(rows[0]);
  const sep = Array.from({ length: cols }, () => '---');
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...rows.slice(1).map((r) => `| ${padRow(r).join(' | ')} |`),
  ];
  return lines.join('\n');
}

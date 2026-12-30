import { useEffect, useMemo, useState } from 'react';
import { PDFDocument, degrees } from 'pdf-lib';
import { ArrowDownUp, Eye, Loader2, RotateCcw } from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { getCachedToolFiles, setCachedToolFiles } from '@/src/lib/fileCache';
import { baseName, parsePageSelection, yieldToMain } from '@/src/lib/pdf';
import { getPdfPageCount } from '@/src/lib/pdfWorker';

type ReverseMode =
  | 'full'
  | 'pairs'
  | 'groups'
  | 'odd-only'
  | 'even-only'
  | 'swap-halves'
  | 'interleave-halves'
  | 'range-only';

type KeepFilter = 'all' | 'odd' | 'even';
type RotateAfter = 0 | 90 | 180 | 270;

function computeReversedOrder(
  basePages: number[],
  mode: ReverseMode,
  groupSize: number,
  rangeOnlySpec: string,
  totalDocPages: number
): number[] {
  const n = basePages.length;
  if (n <= 1) return [...basePages];

  switch (mode) {
    case 'full':
      return [...basePages].reverse();

    case 'pairs': {
      const out: number[] = [];
      for (let i = 0; i < n; i += 2) {
        if (i + 1 < n) {
          out.push(basePages[i + 1], basePages[i]);
        } else {
          out.push(basePages[i]);
        }
      }
      return out;
    }

    case 'groups': {
      const size = Math.max(2, Math.min(50, groupSize));
      const out: number[] = [];
      for (let i = 0; i < n; i += size) {
        out.push(...basePages.slice(i, i + size).reverse());
      }
      return out;
    }

    case 'odd-only': {
      const out = [...basePages];
      const oddPositions: number[] = [];
      for (let i = 0; i < n; i++) {
        if ((i + 1) % 2 === 1) oddPositions.push(i);
      }
      const reversedVals = oddPositions.map((idx) => basePages[idx]).reverse();
      oddPositions.forEach((pos, k) => {
        out[pos] = reversedVals[k];
      });
      return out;
    }

    case 'even-only': {
      const out = [...basePages];
      const evenPositions: number[] = [];
      for (let i = 0; i < n; i++) {
        if ((i + 1) % 2 === 0) evenPositions.push(i);
      }
      const reversedVals = evenPositions.map((idx) => basePages[idx]).reverse();
      evenPositions.forEach((pos, k) => {
        out[pos] = reversedVals[k];
      });
      return out;
    }

    case 'swap-halves': {
      const mid = Math.ceil(n / 2);
      return [...basePages.slice(mid), ...basePages.slice(0, mid)];
    }

    case 'interleave-halves': {
      // Combine front half with reversed back half (classic duplex scanner fix)
      const mid = Math.ceil(n / 2);
      const front = basePages.slice(0, mid);
      const back = basePages.slice(mid).reverse();
      const out: number[] = [];
      for (let i = 0; i < Math.max(front.length, back.length); i++) {
        if (i < front.length) out.push(front[i]);
        if (i < back.length) out.push(back[i]);
      }
      return out;
    }

    case 'range-only': {
      const parsed = rangeOnlySpec.trim()
        ? parsePageSelection(totalDocPages, 1, totalDocPages, rangeOnlySpec)
        : [];
      if (parsed.length < 2) return [...basePages];
      const targetSet = new Set(parsed);
      const positions: number[] = [];
      for (let i = 0; i < n; i++) {
        if (targetSet.has(basePages[i])) positions.push(i);
      }
      if (positions.length < 2) return [...basePages];
      const out = [...basePages];
      const reversedVals = positions.map((pos) => basePages[pos]).reverse();
      positions.forEach((pos, k) => {
        out[pos] = reversedVals[k];
      });
      return out;
    }
  }
}

export function ReversePdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFilesState] = useState<File[]>(() => getCachedToolFiles('reverse-pdf'));
  const setFiles = (newFiles: File[]) => {
    setFilesState(newFiles);
    setCachedToolFiles('reverse-pdf', newFiles);
  };

  const [totalPages, setTotalPages] = useState(0);
  const [mode, setMode] = useState<ReverseMode>('full');
  const [groupSize, setGroupSize] = useState(3);
  const [rangeOnlySpec, setRangeOnlySpec] = useState('');
  const [keepFirst, setKeepFirst] = useState(false);
  const [keepLast, setKeepLast] = useState(false);
  const [keepFilter, setKeepFilter] = useState<KeepFilter>('all');
  const [excludeSpec, setExcludeSpec] = useState('');
  const [rotateAfter, setRotateAfter] = useState<RotateAfter>(0);
  const [customFilename, setCustomFilename] = useState('');

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة وجاهز لعكس الترتيب.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setError('');
    setSuccess('');
    setTotalPages(0);
    setRangeOnlySpec('');
    setExcludeSpec('');
    if (!files[0]) return;

    setCustomFilename(`${baseName(files[0].name)}-reversed`);

    let cancelled = false;
    (async () => {
      try {
        const count = await getPdfPageCount(files[0]);
        if (cancelled) return;
        setTotalPages(count);
      } catch {
        if (!cancelled) setError('تعذر قراءة عدد صفحات الملف. تأكد أنه PDF صالح.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files]);

  const finalOrder = useMemo(() => {
    if (totalPages <= 0) return [];
    let pages = Array.from({ length: totalPages }, (_, i) => i + 1);

    if (keepFilter === 'odd') {
      pages = pages.filter((p) => p % 2 === 1);
    } else if (keepFilter === 'even') {
      pages = pages.filter((p) => p % 2 === 0);
    }

    if (excludeSpec.trim()) {
      const excluded = new Set(parsePageSelection(totalPages, 1, totalPages, excludeSpec));
      pages = pages.filter((p) => !excluded.has(p));
    }

    if (pages.length <= 1) return pages;

    const firstPinned = keepFirst && pages.length >= 2 ? pages[0] : null;
    const lastPinned = keepLast && pages.length >= (firstPinned !== null ? 3 : 2) ? pages[pages.length - 1] : null;

    const sliceStart = firstPinned !== null ? 1 : 0;
    const sliceEnd = lastPinned !== null ? pages.length - 1 : pages.length;
    const middle = pages.slice(sliceStart, sliceEnd);

    const transformedMiddle = computeReversedOrder(
      middle,
      mode,
      groupSize,
      rangeOnlySpec,
      totalPages
    );

    const result: number[] = [];
    if (firstPinned !== null) result.push(firstPinned);
    result.push(...transformedMiddle);
    if (lastPinned !== null) result.push(lastPinned);
    return result;
  }, [totalPages, keepFilter, excludeSpec, keepFirst, keepLast, mode, groupSize, rangeOnlySpec]);

  const previewChips = useMemo(() => {
    if (finalOrder.length <= 20) return { head: finalOrder, tail: [] as number[], truncated: false };
    return {
      head: finalOrder.slice(0, 12),
      tail: finalOrder.slice(-6),
      truncated: true,
    };
  }, [finalOrder]);

  const handleReset = () => {
    setMode('full');
    setGroupSize(3);
    setRangeOnlySpec('');
    setKeepFirst(false);
    setKeepLast(false);
    setKeepFilter('all');
    setExcludeSpec('');
    setRotateAfter(0);
  };

  const runReverse = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    if (finalOrder.length === 0) return setError('لا توجد صفحات متبقية بعد تطبيق الفلاتر.');

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(15);

    try {
      const bytes = await files[0].arrayBuffer();
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const indices = finalOrder.map((p) => p - 1).filter((idx) => idx >= 0 && idx < src.getPageCount());
      const copied = await outDoc.copyPages(src, indices);

      for (let i = 0; i < copied.length; i++) {
        const page = copied[i];
        if (rotateAfter !== 0) {
          const current = page.getRotation().angle;
          page.setRotation(degrees((current + rotateAfter) % 360));
        }
        outDoc.addPage(page);
        if (i % 15 === 0) {
          setProgress(Math.round(25 + ((i + 1) / copied.length) * 65));
          await yieldToMain();
        }
      }

      const out = await outDoc.save({ useObjectStreams: true });
      const cleanName =
        customFilename.trim().replace(/\.pdf$/i, '') || `${baseName(files[0].name)}-reversed`;
      const modeLabel = modeOptions.find((m) => m.id === mode)?.label ?? 'عكس الترتيب';

      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${cleanName}.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `${modeLabel} · ${copied.length} صفحة`,
      });
      setSuccess(`تم إعادة ترتيب ${copied.length} صفحة (${modeLabel}). راجع المعاينة بالأسفل قبل التحميل.`);
    } catch (err) {
      console.error('Reverse PDF failed:', err);
      setError('تعذر عكس ترتيب الصفحات. تأكد أن الملف غير تالف وجرّب مرة أخرى.');
    } finally {
      setLoading(false);
    }
  };

  const modeOptions: { id: ReverseMode; label: string; desc: string }[] = [
    { id: 'full', label: 'عكس كامل', desc: 'من الأخيرة للأولى' },
    { id: 'pairs', label: 'عكس كل زوج', desc: '2,1 ← 4,3' },
    { id: 'groups', label: 'داخل كل مجموعة', desc: 'مثال: كل 3 صفحات' },
    { id: 'interleave-halves', label: 'دمج وجه وقفا', desc: 'إصلاح المسح الضوئي' },
    { id: 'swap-halves', label: 'تبديل النصفين', desc: 'النصف الثاني أولاً' },
    { id: 'odd-only', label: 'الفردية فقط', desc: 'الزوجية ثابتة' },
    { id: 'even-only', label: 'الزوجية فقط', desc: 'الفردية ثابتة' },
    { id: 'range-only', label: 'نطاق محدد فقط', desc: 'الباقي ثابت' },
  ];

  return (
    <div className="space-y-5">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        label="اسحب وأفلت ملف PDF لعكس أو إعادة ترتيب صفحاته"
      />

      {totalPages > 0 && (
        <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47]">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0f766e] dark:text-[#2dd4bf]">
              <ArrowDownUp className="w-4 h-4 shrink-0" />
              <span className="tabular-nums">
                الأصل: {totalPages} صفحة · الناتج: {finalOrder.length} صفحة
              </span>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0f766e] cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة الضبط</span>
            </button>
          </div>

          {/* 1. Reversal Mode Grid */}
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">طريقة عكس الترتيب</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {modeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`min-h-[54px] px-2.5 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    mode === opt.id
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0f766e]/60'
                  }`}
                >
                  <div className="text-xs sm:text-sm font-extrabold leading-tight">{opt.label}</div>
                  <div className={`text-[10.5px] mt-0.5 ${mode === opt.id ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'}`}>
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>

            {mode === 'groups' && (
              <label className="block max-w-xs space-y-1 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">حجم المجموعة (2–50 صفحة)</span>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={groupSize}
                  onChange={(e) => setGroupSize(Math.max(2, Math.min(50, Number(e.target.value) || 2)))}
                  className="nova-input text-sm tabular-nums"
                />
              </label>
            )}

            {mode === 'range-only' && (
              <label className="block space-y-1 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  النطاق المطلوب عكسه فقط (الباقي يبقى في مكانه)
                </span>
                <input
                  value={rangeOnlySpec}
                  onChange={(e) => setRangeOnlySpec(e.target.value)}
                  placeholder="مثال: 2-6"
                  className="nova-input text-sm tabular-nums"
                />
              </label>
            )}
          </div>

          {/* 2. Pinning & Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm font-medium">
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={keepFirst}
                onChange={(e) => setKeepFirst(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>تثبيت الصفحة الأولى (الغلاف)</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={keepLast}
                onChange={(e) => setKeepLast(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>تثبيت الصفحة الأخيرة في مكانها</span>
            </label>
          </div>

          {/* 3. Keep Filter, Exclude Pages & Post-Rotation */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">الصفحات المضمنة</span>
              <select
                value={keepFilter}
                onChange={(e) => setKeepFilter(e.target.value as KeepFilter)}
                className="nova-input text-sm font-semibold"
              >
                <option value="all">جميع الصفحات</option>
                <option value="odd">الفردية فقط (1, 3, 5...)</option>
                <option value="even">الزوجية فقط (2, 4, 6...)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">استبعاد صفحات (اختياري)</span>
              <input
                value={excludeSpec}
                onChange={(e) => setExcludeSpec(e.target.value)}
                placeholder="مثال: 3, 7"
                className="nova-input text-sm tabular-nums"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">تدوير بعد العكس</span>
              <select
                value={rotateAfter}
                onChange={(e) => setRotateAfter(Number(e.target.value) as RotateAfter)}
                className="nova-input text-sm font-semibold tabular-nums"
              >
                <option value={0}>بدون تدوير</option>
                <option value={90}>90° يميناً</option>
                <option value={180}>180° (قلب رأسي)</option>
                <option value={270}>270° يساراً</option>
              </select>
            </label>
          </div>

          {/* 4. Live Order Preview */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              معاينة الترتيب الجديد ({finalOrder.length} صفحة)
            </p>
            {finalOrder.length === 0 ? (
              <p className="text-xs text-rose-600 font-semibold">لا توجد صفحات متبقية بعد الاستبعاد.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
                {previewChips.head.map((p, idx) => (
                  <span
                    key={`h-${idx}-${p}`}
                    className="inline-flex items-center justify-center min-w-[28px] h-7 px-1.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 tabular-nums"
                  >
                    {p}
                  </span>
                ))}
                {previewChips.truncated && (
                  <>
                    <span className="text-xs font-bold text-slate-400 px-1">...</span>
                    {previewChips.tail.map((p, idx) => (
                      <span
                        key={`t-${idx}-${p}`}
                        className="inline-flex items-center justify-center min-w-[28px] h-7 px-1.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 tabular-nums"
                      >
                        {p}
                      </span>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>

          {/* 5. Custom Output Filename */}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">اسم الملف الناتج</span>
            <input
              value={customFilename}
              onChange={(e) => setCustomFilename(e.target.value)}
              placeholder="nova-reversed"
              className="nova-input text-sm"
            />
          </label>
        </div>
      )}

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0 || finalOrder.length === 0}
        onClick={runReverse}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        <span>عكس الترتيب ومعاينة PDF</span>
      </button>
    </div>
  );
}

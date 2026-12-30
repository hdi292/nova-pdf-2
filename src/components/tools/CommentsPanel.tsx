import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Loader2,
  MessageSquarePlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { getCachedToolFiles, setCachedToolFiles } from '@/src/lib/fileCache';
import {
  baseName,
  canvasToBlob,
  downloadText,
  releaseCanvas,
  renderArabicTextToPngBytes,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';

type CommentStyle = 'note' | 'badge' | 'plain' | 'highlight';
type CommentFont = 'Cairo, sans-serif' | 'Amiri, serif';

interface RichComment {
  id: string;
  page: number;
  text: string;
  author: string;
  showDate: boolean;
  dateStr: string;
  style: CommentStyle;
  color: string;
  fontSize: number;
  scalePct: number;
  fontFamily: CommentFont;
  xPct: number; // 0..100 (left)
  yPct: number; // 0..100 (top)
}

const COLOR_PRESETS: { bg: string; border: string; text: string; label: string }[] = [
  { bg: '#fef3c7', border: '#f59e0b', text: '#0f172a', label: 'أصفر ملاحظات' },
  { bg: '#dbeafe', border: '#3b82f6', text: '#0f172a', label: 'أزرق هادئ' },
  { bg: '#dcfce7', border: '#22c55e', text: '#064e3b', label: 'أخضر موافقة' },
  { bg: '#fee2e2', border: '#ef4444', text: '#7f1d1d', label: 'أحمر تنبيه' },
  { bg: '#f3e8ff', border: '#a855f7', text: '#3b0764', label: 'بنفسجي' },
  { bg: '#ffedd5', border: '#f97316', text: '#7c2d12', label: 'برتقالي' },
];

const QUICK_NOTES = [
  'للمراجعة',
  'موافق ✓',
  'يرجى التعديل',
  'مهم جداً',
  'تم الاطلاع',
  'مرفوض',
];

function getBorderForColor(bg: string): string {
  const match = COLOR_PRESETS.find((c) => c.bg.toLowerCase() === bg.toLowerCase());
  return match ? match.border : '#0f766e';
}

function getTextColorForBg(bg: string, style: CommentStyle): string {
  if (style === 'plain') return '#0f172a';
  const match = COLOR_PRESETS.find((c) => c.bg.toLowerCase() === bg.toLowerCase());
  if (match) return match.text;
  const clean = bg.replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 150 ? '#0f172a' : '#ffffff';
  }
  return '#0f172a';
}

export function CommentsPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFilesState] = useState<File[]>(() => getCachedToolFiles('comments-pdf'));
  const setFiles = (newFiles: File[]) => {
    setFilesState(newFiles);
    setCachedToolFiles('comments-pdf', newFiles);
  };

  const [numPages, setNumPages] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [pagePreview, setPagePreview] = useState('');
  const [comments, setComments] = useState<RichComment[]>([]);

  // Composer state
  const [commentText, setCommentText] = useState('');
  const [authorName, setAuthorName] = useState('');
  const [showDate, setShowDate] = useState(false);
  const [commentStyle, setCommentStyle] = useState<CommentStyle>('note');
  const [commentColor, setCommentColor] = useState('#fef3c7');
  const [fontSize, setFontSize] = useState(18);
  const [scalePct, setScalePct] = useState(100);
  const [fontFamily, setFontFamily] = useState<CommentFont>('Cairo, sans-serif');
  const [customFilename, setCustomFilename] = useState('');

  // Placement / drag state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewUrlRef = useRef('');

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const setPreviewObjectUrl = (nextUrl: string) => {
    if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = nextUrl;
    setPagePreview(nextUrl);
  };

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة وجاهز للتعليقات.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setError('');
    setSuccess('');
    setComments([]);
    setPreviewObjectUrl('');
    setNumPages(0);
    if (!files[0]) return;

    setCustomFilename(`${baseName(files[0].name)}-commented`);

    let cancelled = false;
    (async () => {
      try {
        const buf = await files[0].arrayBuffer();
        const doc = await loadPdfJsDocument(buf);
        try {
          if (cancelled) return;
          setNumPages(doc.numPages);
          setActivePage(1);
          const canvas = await renderPageToCanvas(doc, 1, 1.5);
          const blob = await canvasToBlob(canvas, 'image/webp', 0.9);
          releaseCanvas(canvas);
          const url = URL.createObjectURL(blob);
          if (!cancelled) setPreviewObjectUrl(url);
          else URL.revokeObjectURL(url);
        } finally {
          await destroyPdfJsDocument(doc);
        }
      } catch {
        if (!cancelled) setError('تعذر قراءة ملف PDF.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files]);

  const switchPage = async (p: number) => {
    if (!files[0]) return;
    setActivePage(p);
    setError('');
    try {
      const buf = await files[0].arrayBuffer();
      const doc = await loadPdfJsDocument(buf);
      try {
        const canvas = await renderPageToCanvas(doc, p, 1.5);
        const blob = await canvasToBlob(canvas, 'image/webp', 0.9);
        releaseCanvas(canvas);
        setPreviewObjectUrl(URL.createObjectURL(blob));
      } finally {
        await destroyPdfJsDocument(doc);
      }
    } catch {
      setError('تعذر تحميل الصفحة المطلوبة.');
    }
  };

  const activeComments = useMemo(
    () => comments.filter((c) => c.page === activePage),
    [comments, activePage]
  );

  const countByPage = useMemo(() => {
    const map = new Map<number, number>();
    for (const c of comments) map.set(c.page, (map.get(c.page) ?? 0) + 1);
    return map;
  }, [comments]);

  const addCommentAt = (textRaw: string, xPct = 50, yPct = 18) => {
    const text = textRaw.trim();
    if (!text) {
      setError('اكتب نص التعليق أو اختر عبارة جاهزة أولاً.');
      return;
    }
    setError('');
    const newItem: RichComment = {
      id: crypto.randomUUID(),
      page: activePage,
      text,
      author: authorName.trim(),
      showDate,
      dateStr: new Date().toISOString().slice(0, 10),
      style: commentStyle,
      color: commentColor,
      fontSize,
      scalePct,
      fontFamily,
      xPct: Math.max(4, Math.min(92, Math.round(xPct))),
      yPct: Math.max(4, Math.min(92, Math.round(yPct))),
    };
    setComments((prev) => [...prev, newItem]);
    setCommentText('');
  };

  const handleApplyPageCommentsToAll = () => {
    if (activeComments.length === 0 || numPages <= 1) return;
    setComments((prev) => {
      const copies: RichComment[] = [];
      for (let p = 1; p <= numPages; p++) {
        if (p === activePage) continue;
        for (const c of activeComments) {
          copies.push({ ...c, id: crypto.randomUUID(), page: p });
        }
      }
      return [...prev, ...copies];
    });
    setSuccess(`تم نسخ ${activeComments.length} تعليق إلى جميع صفحات الملف (${numPages} صفحة).`);
  };

  const handleExportNotesTxt = () => {
    if (comments.length === 0) return;
    const lines = comments
      .slice()
      .sort((a, b) => a.page - b.page)
      .map((c, idx) => {
        const meta = [c.author, c.showDate ? c.dateStr : ''].filter(Boolean).join(' · ');
        return `${idx + 1}. [صفحة ${c.page}]${meta ? ` (${meta})` : ''}: ${c.text}`;
      });
    const out = lines.join('\n');
    const cleanName = customFilename.trim().replace(/\.pdf$/i, '') || 'nova-comments';
    downloadText(out, `${cleanName}-notes.txt`, 'text/plain;charset=utf-8');
    setSuccess('تم تصدير ملخص التعليقات كملف نصي TXT.');
  };

  const formatCommentText = (c: RichComment): string => {
    const headerParts: string[] = [];
    if (c.author) headerParts.push(c.author);
    if (c.showDate) headerParts.push(c.dateStr);
    const meta = headerParts.join(' · ');
    if (c.style === 'note') {
      const body = meta ? `${meta}\n${c.text}` : `ملاحظة: ${c.text}`;
      return body;
    }
    return meta ? `${c.text}\n(${meta})` : c.text;
  };

  const handlePointerMoveOnPage = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingId || !previewRef.current) return;
    const rect = previewRef.current.getBoundingClientRect();
    const xPct = Math.max(4, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(4, Math.min(92, ((e.clientY - rect.top) / rect.height) * 100));
    setComments((prev) =>
      prev.map((c) => (c.id === draggingId ? { ...c, xPct: Math.round(xPct), yPct: Math.round(yPct) } : c))
    );
  };

  const handlePageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (draggingId || !previewRef.current) return;
    if ((e.target as HTMLElement).closest('[data-comment-node]')) return;
    if (!commentText.trim()) return;
    const rect = previewRef.current.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100;
    addCommentAt(commentText, xPct, yPct);
  };

  const runComments = async () => {
    if (!files[0]) return setError('يرجى رفع ملف PDF أولاً.');
    if (comments.length === 0) return setError('أضف تعليقاً واحداً على الأقل قبل الحفظ.');

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(5);

    try {
      const [doc, renderedList] = await Promise.all([
        PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true }),
        Promise.all(
          comments.map((c) => {
            const textColor = getTextColorForBg(c.color, c.style);
            const borderColor = getBorderForColor(c.color);
            const isBadge = c.style === 'badge';
            const isPlain = c.style === 'plain';
            const isHighlight = c.style === 'highlight';

            return renderArabicTextToPngBytes({
              text: formatCommentText(c),
              fontSize: c.fontSize,
              color: textColor,
              fontFamily: c.fontFamily,
              backgroundColor: isPlain ? undefined : c.color,
              borderColor: isPlain || isHighlight ? undefined : borderColor,
              bold: isBadge,
              paddingX: isBadge ? 18 : isHighlight ? 10 : 14,
              paddingY: isBadge ? 8 : isHighlight ? 6 : 10,
              maxWidth: isBadge ? 220 : 340,
              textAlign: isBadge ? 'center' : 'auto',
              scale: 2.3,
            });
          })
        ),
      ]);

      for (let i = 0; i < comments.length; i++) {
        const c = comments[i];
        const rendered = renderedList[i];
        const img = await doc.embedPng(rendered.bytes);
        const p = doc.getPage(Math.min(doc.getPageCount(), Math.max(1, c.page)) - 1);
        const { width, height } = p.getSize();
        const factor = (c.scalePct / 100) * 0.72;
        const drawW = Math.min(width * 0.65, rendered.width * factor);
        const drawH = (rendered.height / rendered.width) * drawW;

        // Position centered on (xPct, yPct) clamped cleanly inside page bounds
        const rawX = (c.xPct / 100) * width - drawW / 2;
        const rawYTop = (c.yPct / 100) * height - drawH / 2;
        const clampedX = Math.max(4, Math.min(width - drawW - 4, rawX));
        const clampedY = Math.max(4, Math.min(height - drawH - 4, height - rawYTop - drawH));

        p.drawImage(img, {
          x: clampedX,
          y: clampedY,
          width: drawW,
          height: drawH,
          opacity: c.style === 'highlight' ? 0.62 : 1,
        });
        setProgress(Math.round(((i + 1) / comments.length) * 100));
        if (i % 5 === 0) await yieldToMain();
      }

      const cleanName =
        customFilename.trim().replace(/\.pdf$/i, '') || `${baseName(files[0].name)}-commented`;
      onPreview({
        kind: 'pdf',
        filename: `${cleanName}.pdf`,
        bytes: await doc.save({ useObjectStreams: true }),
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `${comments.length} تعليق مضاف`,
      });
      setSuccess(`تم إدراج ${comments.length} تعليق على المستند. راجع النتيجة بالأسفل قبل التحميل.`);
    } catch (err) {
      console.error('Comments PDF failed:', err);
      setError('تعذر إضافة التعليقات.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <FileDrop files={files} onFilesChange={setFiles} />

      {pagePreview && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* 1. Comment Composer */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            {/* Style Tabs */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 me-1">النمط:</span>
              {(
                [
                  { id: 'note', label: 'ملاحظة لاصقة' },
                  { id: 'badge', label: 'ختم / شارة' },
                  { id: 'highlight', label: 'تظليل شفاف' },
                  { id: 'plain', label: 'نص مباشر' },
                ] as { id: CommentStyle; label: string }[]
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setCommentStyle(st.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                    commentStyle === st.id
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {/* Text Input + Quick Stamps */}
            <div className="flex flex-col sm:flex-row gap-2">
              <textarea
                rows={2}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="اكتب تعليقك أو ملاحظتك ثم اضغط إضافة أو انقر مباشرة فوق الصفحة..."
                className="nova-input text-sm resize-y flex-1"
              />
              <button
                type="button"
                onClick={() => addCommentAt(commentText, 50, 18 + (activeComments.length % 5) * 14)}
                className="nova-btn-primary shrink-0 sm:self-stretch"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة للصفحة</span>
              </button>
            </div>

            {/* Quick Stamp Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">عبارات سريعة:</span>
              {QUICK_NOTES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setCommentText(preset);
                  }}
                  className="min-h-[28px] px-2.5 rounded-md text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0f766e] hover:text-[#0f766e] cursor-pointer whitespace-nowrap shrink-0"
                >
                  {preset}
                </button>
              ))}
            </div>

            {/* Color, Font, Size, Scale, Author, Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">اللون</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c.bg}
                      type="button"
                      onClick={() => setCommentColor(c.bg)}
                      title={c.label}
                      aria-label={c.label}
                      className={`w-6 h-6 rounded-full cursor-pointer border-2 transition-transform ${
                        commentColor.toLowerCase() === c.bg.toLowerCase()
                          ? 'scale-110 border-[#0f766e]'
                          : 'border-slate-300'
                      }`}
                      style={{ backgroundColor: c.bg }}
                    />
                  ))}
                  <input
                    type="color"
                    value={commentColor}
                    onChange={(e) => setCommentColor(e.target.value)}
                    aria-label="لون مخصص"
                    className="w-6 h-6 rounded cursor-pointer border border-slate-300"
                  />
                </div>
              </div>

              <label className="space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">الخط</span>
                <select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value as CommentFont)}
                  className="nova-input min-h-[36px] py-1 text-xs font-semibold"
                >
                  <option value="Cairo, sans-serif">Cairo (عصري واضح)</option>
                  <option value="Amiri, serif">Amiri (رسمي أنيق)</option>
                </select>
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <span>حجم الخط</span>
                  <span className="tabular-nums text-[#0f766e]">{fontSize}px</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={28}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-[#0f766e]"
                />
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <span>تكبير البطاقة</span>
                  <span className="tabular-nums text-[#0f766e]">{scalePct}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={140}
                  step={5}
                  value={scalePct}
                  onChange={(e) => setScalePct(Number(e.target.value))}
                  className="w-full accent-[#0f766e]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="اسم المُعلِّق (اختياري)"
                className="nova-input min-h-[36px] py-1 text-xs flex-1 min-w-[160px]"
              />
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showDate}
                  onChange={(e) => setShowDate(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>إضافة تاريخ اليوم تلقائياً</span>
              </label>
            </div>
          </div>

          {/* 2. Page Navigation & Bulk Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">الصفحة:</span>
              <button
                type="button"
                disabled={activePage <= 1}
                onClick={() => switchPage(Math.max(1, activePage - 1))}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <select
                className="nova-input min-h-[38px] py-1 w-36 text-xs tabular-nums"
                value={activePage}
                onChange={(e) => switchPage(Number(e.target.value))}
              >
                {Array.from({ length: numPages }, (_, i) => i + 1).map((n) => {
                  const cnt = countByPage.get(n) ?? 0;
                  return (
                    <option key={n} value={n}>
                      {n} من {numPages}{cnt > 0 ? ` (${cnt})` : ''}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={activePage >= numPages}
                onClick={() => switchPage(Math.min(numPages, activePage + 1))}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {numPages > 1 && activeComments.length > 0 && (
                <button
                  type="button"
                  onClick={handleApplyPageCommentsToAll}
                  className="nova-btn-secondary min-h-[36px] px-2.5 text-xs whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ لكل الصفحات</span>
                </button>
              )}
              {comments.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportNotesTxt}
                  className="nova-btn-secondary min-h-[36px] px-2.5 text-xs whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير الملخص TXT</span>
                </button>
              )}
              {comments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setComments([])}
                  className="nova-btn-secondary min-h-[36px] px-2.5 text-xs text-rose-600 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>مسح الكل ({comments.length})</span>
                </button>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            اسحب أي تعليق فوق الصفحة لتحريكه لمكانه الدقيق، أو اكتب تعليقاً وانقر مباشرة على الموضع المطلوب.
          </p>

          {/* 3. Interactive Visual Page Preview */}
          <div
            ref={previewRef}
            onClick={handlePageClick}
            onPointerMove={handlePointerMoveOnPage}
            onPointerUp={() => setDraggingId(null)}
            onPointerCancel={() => setDraggingId(null)}
            className="relative max-w-2xl mx-auto border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden select-none touch-none bg-white cursor-pointer"
          >
            <img src={pagePreview} alt="معاينة الصفحة للتعليقات" className="w-full block pointer-events-none" />
            {activeComments.map((c) => {
              const border = getBorderForColor(c.color);
              const textColor = getTextColorForBg(c.color, c.style);
              const isPlain = c.style === 'plain';
              const isHighlight = c.style === 'highlight';
              const isBadge = c.style === 'badge';

              return (
                <div
                  key={c.id}
                  data-comment-node="true"
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest('button[data-remove-comment]')) return;
                    e.stopPropagation();
                    setDraggingId(c.id);
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  }}
                  style={{
                    left: `${c.xPct}%`,
                    top: `${c.yPct}%`,
                    transform: 'translate(-50%, -50%)',
                    backgroundColor: isPlain ? 'transparent' : c.color,
                    borderColor: isPlain || isHighlight ? 'transparent' : border,
                    color: textColor,
                    opacity: isHighlight ? 0.72 : 1,
                    fontFamily: c.fontFamily,
                    fontSize: `${Math.max(10, Math.round((c.fontSize * c.scalePct) / 170))}px`,
                  }}
                  className={`absolute max-w-[65%] border shadow-sm cursor-grab active:cursor-grabbing ${
                    isBadge ? 'px-2.5 py-1 rounded-full font-extrabold text-center' : 'px-2.5 py-1.5 rounded-lg font-semibold leading-snug'
                  }`}
                >
                  <div className="whitespace-pre-line">{formatCommentText(c)}</div>
                  <button
                    type="button"
                    data-remove-comment="true"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setComments((prev) => prev.filter((item) => item.id !== c.id));
                    }}
                    aria-label="حذف التعليق"
                    className="absolute -top-2 -end-2 w-4.5 h-4.5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* 4. Comments List (quick jump & delete) */}
          {comments.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <MessageSquarePlus className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>قائمة التعليقات ({comments.length})</span>
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5">
                {comments.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700"
                    style={{ backgroundColor: c.style === 'plain' ? '#f8fafc' : c.color }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (c.page !== activePage) switchPage(c.page);
                      }}
                      className="text-start flex-1 min-w-0 cursor-pointer"
                    >
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        <span className="tabular-nums font-bold">ص {c.page}:</span> {c.text}
                      </p>
                      {(c.author || c.showDate) && (
                        <p className="text-[10.5px] text-slate-600">
                          {[c.author, c.showDate ? c.dateStr : ''].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setComments((prev) => prev.filter((item) => item.id !== c.id))}
                      aria-label="حذف التعليق"
                      className="text-rose-700 p-1 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. Output Filename */}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">اسم الملف الناتج</span>
            <input
              value={customFilename}
              onChange={(e) => setCustomFilename(e.target.value)}
              placeholder="nova-commented"
              className="nova-input text-sm"
            />
          </label>
        </div>
      )}

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0 || comments.length === 0}
        onClick={runComments}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        <span>حفظ التعليقات ومعاينة PDF</span>
      </button>
    </div>
  );
}

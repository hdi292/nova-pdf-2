import { useEffect, useRef, useState } from 'react';
import { PDFDocument, degrees, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import { ArrowDownUp, ArrowLeft, ArrowRight, Eye, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { PageSelector } from '@/src/components/PageSelector';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import {
  baseName,
  canvasToBlob,
  parsePageSelection,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  getPdfPageCount,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';
import { getCachedToolFiles, setCachedToolFiles } from '@/src/lib/fileCache';
import { NupPanel } from '@/src/components/tools/NupPanel';
import { ReversePdfPanel } from '@/src/components/tools/ReversePdfPanel';
import { BookletPdfPanel } from '@/src/components/tools/BookletPdfPanel';

export function OrganizeTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  const { lang, isRtl, x } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];
  const { consumeHandoffFile } = useWorkflow();
  const [files, setFilesState] = useState<File[]>(() => getCachedToolFiles(slug));
  const setFiles = (newFiles: File[]) => {
    setFilesState(newFiles);
    setCachedToolFiles(slug, newFiles);
  };
  const [totalPages, setTotalPages] = useState(0);
  const [fromPage, setFromPage] = useState(1);
  const [toPage, setToPage] = useState(1);
  const [specific, setSpecific] = useState('');
  const [mergeNormalizeA4, setMergeNormalizeA4] = useState(false);
  const [mergeSeparator, setMergeSeparator] = useState(false);
  const [splitMode, setSplitMode] = useState<'count' | 'ranges' | 'odd-even'>('count');
  const [splitSize, setSplitSize] = useState(1);
  const [customSplit, setCustomSplit] = useState('');
  const [splitRanges, setSplitRanges] = useState('');
  const [angle, setAngle] = useState(90);
  const [customAngle, setCustomAngle] = useState('');
  const [twoUpRtl, setTwoUpRtl] = useState(isRtl);
  const [twoUpDivider, setTwoUpDivider] = useState(true);
  const [bookletRtl, setBookletRtl] = useState(isRtl);
  const [bookletFoldLine, setBookletFoldLine] = useState(true);
  const [bookletPaper, setBookletPaper] = useState<'a4' | 'letter'>('a4');
  const [thumbs, setThumbs] = useState<{ index: number; url: string }[]>([]);
  const [initialThumbs, setInitialThumbs] = useState<{ index: number; url: string }[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة وجاهز للتعديل.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const thumbUrlsRef = useRef<string[]>([]);

  const clearThumbUrls = () => {
    thumbUrlsRef.current.forEach((u) => {
      if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
    thumbUrlsRef.current = [];
  };

  useEffect(() => {
    return () => clearThumbUrls();
  }, []);

  useEffect(() => {
    setError('');
    clearThumbUrls();
    setThumbs([]);
    setTotalPages(0);
    setSpecific('');
    if (files.length === 0 || slug === 'merge-pdf') return;

    let cancelled = false;
    (async () => {
      try {
        const count = await getPdfPageCount(files[0]);
        if (cancelled) return;
        setTotalPages(count);
        setFromPage(1);
        setToPage(count);

        if (slug === 'reorder-pages') {
          setLoading(true);
          const buf = await files[0].arrayBuffer();
          const pdfDoc = await loadPdfJsDocument(buf);
          try {
            const list: { index: number; url: string }[] = [];
            const limit = Math.min(count, 40);
            for (let i = 1; i <= limit; i++) {
              const canvas = await renderPageToCanvas(pdfDoc, i, 0.35);
              const blob = await canvasToBlob(canvas, 'image/jpeg', 0.72);
              releaseCanvas(canvas);
              const url = URL.createObjectURL(blob);
              if (cancelled) {
                URL.revokeObjectURL(url);
                return;
              }
              thumbUrlsRef.current.push(url);
              list.push({ index: i - 1, url });
              setProgress(Math.round((i / limit) * 100));
              if (i % 4 === 0) await yieldToMain();
            }
            for (let i = limit; i < count; i++) {
              list.push({ index: i, url: '' });
            }
            setThumbs(list);
            setInitialThumbs(list);
          } finally {
            await destroyPdfJsDocument(pdfDoc);
            if (!cancelled) setLoading(false);
          }
        }
      } catch {
        if (!cancelled) {
          setError('تعذر قراءة ملف PDF. تأكد من أن الملف سليم وغير محمي بكلمة مرور.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files, slug]);

  const moveThumb = (pos: number, dir: -1 | 1) => {
    const next = pos + dir;
    if (next < 0 || next >= thumbs.length) return;
    const copy = [...thumbs];
    const [item] = copy.splice(pos, 1);
    copy.splice(next, 0, item);
    setThumbs(copy);
  };

  const applyPagePreset = (mode: 'all' | 'odd' | 'even' | 'first-half' | 'second-half') => {
    if (totalPages <= 0) return;
    if (mode === 'all') {
      setFromPage(1);
      setToPage(totalPages);
      setSpecific('');
      return;
    }
    if (mode === 'first-half') {
      const mid = Math.max(1, Math.ceil(totalPages / 2));
      setFromPage(1);
      setToPage(mid);
      setSpecific('');
      return;
    }
    if (mode === 'second-half') {
      const start = Math.min(totalPages, Math.floor(totalPages / 2) + 1);
      setFromPage(start);
      setToPage(totalPages);
      setSpecific('');
      return;
    }
    const picked: number[] = [];
    for (let p = 1; p <= totalPages; p++) {
      if ((mode === 'odd' && p % 2 === 1) || (mode === 'even' && p % 2 === 0)) {
        picked.push(p);
      }
    }
    setSpecific(picked.join(','));
  };

  const runMerge = async () => {
    if (files.length < 2) {
      setError('يرجى رفع ملفَي PDF على الأقل للدمج.');
      return;
    }
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    try {
      const merged = await PDFDocument.create();
      let origTotalSize = 0;
      const A4W = 595.28;
      const A4H = 841.89;

      for (let i = 0; i < files.length; i++) {
        origTotalSize += files[i].size;
        const buf = await files[i].arrayBuffer();
        const src = await PDFDocument.load(buf, { ignoreEncryption: true });
        if (i > 0 && mergeSeparator) {
          merged.addPage([A4W, A4H]);
        }
        if (mergeNormalizeA4) {
          for (const sp of src.getPages()) {
            const embedded = await merged.embedPage(sp);
            const { width: sw, height: sh } = sp.getSize();
            const isLand = sw > sh;
            const tw = isLand ? A4H : A4W;
            const th = isLand ? A4W : A4H;
            const page = merged.addPage([tw, th]);
            const scale = Math.min(tw / sw, th / sh);
            const dw = sw * scale;
            const dh = sh * scale;
            page.drawPage(embedded, {
              x: (tw - dw) / 2,
              y: (th - dh) / 2,
              width: dw,
              height: dh,
            });
          }
        } else {
          const copied = await merged.copyPages(src, src.getPageIndices());
          copied.forEach((p) => merged.addPage(p));
        }
        setProgress(Math.round(((i + 1) / (files.length + 1)) * 90));
        await yieldToMain();
      }
      setProgress(95);
      const out = await merged.save({ useObjectStreams: true });
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `nova-merged-${files.length}-files.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: origTotalSize,
        summaryNote: `دمج ${files.length} ملفات`,
      });
      setSuccess(`تم دمج ${files.length} ملفات بإجمالي ${merged.getPageCount()} صفحة بنجاح.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حدث خطأ أثناء دمج الملفات. تأكد من سلامة الملفات.');
    } finally {
      setLoading(false);
    }
  };

  const runSplit = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(0);
    try {
      const bytes = await files[0].arrayBuffer();
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const count = src.getPageCount();
      const name = baseName(files[0].name);
      const parts: { name: string; bytes: Uint8Array }[] = [];

      if (splitMode === 'odd-even') {
        const oddIdx: number[] = [];
        const evenIdx: number[] = [];
        for (let i = 0; i < count; i++) {
          if ((i + 1) % 2 === 1) oddIdx.push(i);
          else evenIdx.push(i);
        }
        for (const [label, indices] of [
          ['odd', oddIdx],
          ['even', evenIdx],
        ] as [string, number[]][]) {
          if (indices.length === 0) continue;
          const doc = await PDFDocument.create();
          const copied = await doc.copyPages(src, indices);
          copied.forEach((p) => doc.addPage(p));
          parts.push({
            name: `${name}-${label}.pdf`,
            bytes: await doc.save({ useObjectStreams: true }),
          });
        }
        setProgress(100);
      } else if (splitMode === 'ranges') {
        const rangeTokens = splitRanges
          .split(/[,،]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        if (rangeTokens.length === 0) {
          throw new Error('أدخل نطاقات صالحة مثل: 1-3, 4-7');
        }
        for (let rIdx = 0; rIdx < rangeTokens.length; rIdx++) {
          const token = rangeTokens[rIdx];
          const indices = parsePageSelection(count, 1, count, token).map((p) => p - 1);
          if (indices.length === 0) continue;
          const doc = await PDFDocument.create();
          const copied = await doc.copyPages(src, indices);
          copied.forEach((p) => doc.addPage(p));
          parts.push({
            name: `${name}-part-${rIdx + 1}-${token.replace(/[^0-9-]/g, '_')}.pdf`,
            bytes: await doc.save({ useObjectStreams: true }),
          });
          setProgress(Math.round(((rIdx + 1) / rangeTokens.length) * 100));
          await yieldToMain();
        }
        if (parts.length === 0) {
          throw new Error('لم تطابق النطاقات المدخلة أي صفحات صالحة.');
        }
      } else {
        const chunkSize = customSplit.trim()
          ? Math.max(1, parseInt(customSplit, 10) || 1)
          : splitSize;
        for (let start = 0; start < count; start += chunkSize) {
          const end = Math.min(count, start + chunkSize);
          const doc = await PDFDocument.create();
          const indices = Array.from({ length: end - start }, (_, i) => start + i);
          const copied = await doc.copyPages(src, indices);
          copied.forEach((p) => doc.addPage(p));
          const out = await doc.save({ useObjectStreams: true });
          parts.push({
            name: `${name}-p${start + 1}-${end}.pdf`,
            bytes: out,
          });
          setProgress(Math.round((end / count) * 100));
          await yieldToMain();
        }
      }

      if (parts.length === 1) {
        onPreview({
          kind: 'pdf',
          filename: parts[0].name,
          bytes: parts[0].bytes,
          mime: 'application/pdf',
          originalSize: files[0].size,
        });
      } else {
        const zip = new JSZip();
        parts.forEach((p) => zip.file(p.name, p.bytes));
        const zipBytes = await zip.generateAsync({ type: 'uint8array' });
        onPreview({
          kind: 'zip',
          filename: `${name}-split-${parts.length}-parts.zip`,
          bytes: zipBytes,
          mime: 'application/zip',
          originalSize: files[0].size,
          summaryNote: `${parts.length} ملفات مقسّمة`,
          zipEntries: parts.map((p) => ({ name: p.name, bytes: p.bytes, mime: 'application/pdf' })),
        });
      }
      setSuccess(`تم تقسيم الملف إلى ${parts.length} أجزاء. يمكنك معاينة كل جزء بالأسفل قبل التحميل.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تقسيم الملف. تأكد من صلاحيته.');
    } finally {
      setLoading(false);
    }
  };

  const runRotate = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    const finalAngle = customAngle.trim() ? Number(customAngle) : angle;
    if (Number.isNaN(finalAngle)) return setError('زاوية التدوير غير صالحة.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(15);
    setProgressLabel('');
    try {
      if (files.length === 1) {
        const bytes = await files[0].arrayBuffer();
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const pages = doc.getPages();
        const selected = parsePageSelection(pages.length, fromPage, toPage, specific);
        if (selected.length === 0) throw new Error('لم يتم تحديد أي صفحة صالحة.');
        for (const pNum of selected) {
          const page = pages[pNum - 1];
          const current = page.getRotation().angle;
          const normalized = (((current + finalAngle) % 360) + 360) % 360;
          page.setRotation(degrees(normalized));
        }
        setProgress(100);
        const out = await doc.save();
        onPreview({
          kind: 'pdf',
          filename: `${baseName(files[0].name)}-rotated.pdf`,
          bytes: out,
          mime: 'application/pdf',
          originalSize: files[0].size,
          summaryNote: `تدوير ${selected.length} صفحة (${finalAngle}°)`,
        });
        setSuccess(`تم تدوير ${selected.length} صفحة بزاوية ${finalAngle}°. راجع النتيجة بالأسفل قبل التحميل.`);
        return;
      }

      const zip = new JSZip();
      const entries: { name: string; bytes: Uint8Array; mime: string }[] = [];
      let totalOrigSize = 0;

      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        totalOrigSize += file.size;
        setProgressLabel(
          lang === 'ar'
            ? `تدوير ملف ${idx + 1} من ${files.length}: ${file.name}`
            : `Rotating ${idx + 1} of ${files.length}: ${file.name}`
        );
        const bytes = await file.arrayBuffer();
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const pages = doc.getPages();
        for (const page of pages) {
          const current = page.getRotation().angle;
          const normalized = (((current + finalAngle) % 360) + 360) % 360;
          page.setRotation(degrees(normalized));
        }
        const outName = `${baseName(file.name)}-rotated.pdf`;
        const outBytes = await doc.save();
        zip.file(outName, outBytes);
        entries.push({ name: outName, bytes: outBytes, mime: 'application/pdf' });
        setProgress(Math.round(((idx + 1) / files.length) * 95));
        await yieldToMain();
      }

      const zipBytes = await zip.generateAsync({ type: 'uint8array' });
      setProgress(100);
      onPreview({
        kind: 'zip',
        filename: `nova-rotated-${files.length}-files.zip`,
        bytes: zipBytes,
        mime: 'application/zip',
        originalSize: totalOrigSize,
        summaryNote:
          lang === 'ar'
            ? `تدوير دفعة من ${files.length} ملفات (${finalAngle}°)`
            : `Batch rotated ${files.length} PDFs (${finalAngle}°)`,
        zipEntries: entries,
      });
      setSuccess(
        lang === 'ar'
          ? `تم تدوير جميع صفحات ${files.length} ملفات بزاوية ${finalAngle}° في حزمة ZIP — يمكنك معاينة أي ملف أدناه.`
          : `Rotated all pages across ${files.length} PDFs by ${finalAngle}° into a ZIP archive.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تدوير الملف.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const runExtract = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const bytes = await files[0].arrayBuffer();
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const selected = parsePageSelection(src.getPageCount(), fromPage, toPage, specific);
      if (selected.length === 0) throw new Error('يرجى اختيار صفحة واحدة على الأقل.');
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(src, selected.map((n) => n - 1));
      copied.forEach((p) => outDoc.addPage(p));
      const out = await outDoc.save();
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-extracted.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `استخراج ${selected.length} صفحة`,
      });
      setSuccess(`تم استخراج ${selected.length} صفحة. راجع المعاينة بالأسفل قبل التحميل.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر استخراج الصفحات.');
    } finally {
      setLoading(false);
    }
  };

  const runDelete = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const bytes = await files[0].arrayBuffer();
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const toRemove = new Set(
        parsePageSelection(src.getPageCount(), fromPage, toPage, specific).map((n) => n - 1)
      );
      const keep = src.getPageIndices().filter((idx) => !toRemove.has(idx));
      if (keep.length === 0) throw new Error('لا يمكن حذف جميع صفحات الملف.');
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(src, keep);
      copied.forEach((p) => outDoc.addPage(p));
      const out = await outDoc.save();
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-cleaned.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `حذف ${toRemove.size} صفحة`,
      });
      setSuccess(`تم حذف ${toRemove.size} صفحة والإبقاء على ${keep.length} صفحة. راجع النتيجة بالأسفل.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر حذف الصفحات.');
    } finally {
      setLoading(false);
    }
  };

  const runReorder = async () => {
    if (!files[0] || thumbs.length === 0) return setError('يرجى رفع ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const bytes = await files[0].arrayBuffer();
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(src, thumbs.map((t) => t.index));
      copied.forEach((p) => outDoc.addPage(p));
      const out = await outDoc.save();
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-reordered.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: 'إعادة ترتيب الصفحات',
      });
      setSuccess('تم تجهيز المستند بالترتيب الجديد للمعاينة بالأسفل قبل التحميل.');
    } catch {
      setError('تعذر إعادة ترتيب الصفحات.');
    } finally {
      setLoading(false);
    }
  };

  const runTwoUp = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(0);
    try {
      const bytes = await files[0].arrayBuffer();
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const pageCount = src.getPageCount();
      const A4_LAND_W = 841.89;
      const A4_LAND_H = 595.28;
      const halfW = A4_LAND_W / 2;

      const drawCenteredSlot = (
        sheet: ReturnType<typeof outDoc.addPage>,
        embedded: Awaited<ReturnType<typeof outDoc.embedPage>>,
        slotX: number,
        slotW: number,
        rawAngle: number
      ) => {
        const rot = ((Math.round(rawAngle) % 360) + 360) % 360;
        const swapped = rot === 90 || rot === 270;
        const effW = swapped ? embedded.height : embedded.width;
        const effH = swapped ? embedded.width : embedded.height;
        const scale = Math.min((slotW - 24) / effW, (A4_LAND_H - 24) / effH);
        const w = embedded.width * scale;
        const h = embedded.height * scale;
        // pdf-lib rotates clockwise/CCW inversely to PDF /Rotate metadata: apply -rot to keep upright
        const drawAngle = -rot;
        const rad = (drawAngle * Math.PI) / 180;
        const cx = slotX + slotW / 2;
        const cy = A4_LAND_H / 2;
        const x = cx - ((w / 2) * Math.cos(rad) - (h / 2) * Math.sin(rad));
        const y = cy - ((w / 2) * Math.sin(rad) + (h / 2) * Math.cos(rad));
        sheet.drawPage(embedded, {
          x,
          y,
          width: w,
          height: h,
          rotate: rot === 0 ? undefined : degrees(drawAngle),
        });
      };

      for (let i = 0; i < pageCount; i += 2) {
        const sheet = outDoc.addPage([A4_LAND_W, A4_LAND_H]);
        const srcA = src.getPage(i);
        const embeddedA = await outDoc.embedPage(srcA);
        drawCenteredSlot(sheet, embeddedA, twoUpRtl ? halfW : 0, halfW, srcA.getRotation().angle);

        if (i + 1 < pageCount) {
          const srcB = src.getPage(i + 1);
          const embeddedB = await outDoc.embedPage(srcB);
          drawCenteredSlot(sheet, embeddedB, twoUpRtl ? 0 : halfW, halfW, srcB.getRotation().angle);
        }
        if (twoUpDivider) {
          sheet.drawLine({
            start: { x: halfW, y: 18 },
            end: { x: halfW, y: A4_LAND_H - 18 },
            thickness: 0.7,
            color: rgb(0.8, 0.84, 0.86),
          });
        }
        setProgress(Math.round((Math.min(i + 2, pageCount) / pageCount) * 100));
      }

      const out = await outDoc.save();
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-2up.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `${pageCount} صفحة ← ${outDoc.getPageCount()} ورقة`,
      });
      setSuccess(`تم دمج ${pageCount} صفحة في ${outDoc.getPageCount()} ورقة أفقية. راجع المعاينة بالأسفل.`);
    } catch {
      setError('تعذر دمج الصفحات في ورقة واحدة.');
    } finally {
      setLoading(false);
    }
  };

  const runReverse = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const bytes = await files[0].arrayBuffer();
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const reversed = src.getPageIndices().reverse();
      const copied = await outDoc.copyPages(src, reversed);
      copied.forEach((p) => outDoc.addPage(p));
      const out = await outDoc.save();
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-reversed.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `عكس ${reversed.length} صفحة`,
      });
      setSuccess(`تم عكس ترتيب ${reversed.length} صفحة. راجع النتيجة بالأسفل قبل التحميل.`);
    } catch {
      setError('تعذر عكس ترتيب الصفحات.');
    } finally {
      setLoading(false);
    }
  };

  const runBooklet = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    try {
      const src = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const n = src.getPageCount();
      const paddedTotal = Math.max(4, Math.ceil(n / 4) * 4);
      const outDoc = await PDFDocument.create();
      const sheetW = bookletPaper === 'a4' ? 841.89 : 792;
      const sheetH = bookletPaper === 'a4' ? 595.28 : 612;
      const slotW = sheetW / 2;

      const drawSlot = async (
        sheetPage: ReturnType<PDFDocument['addPage']>,
        oneBasedIdx: number,
        isRightHalf: boolean
      ) => {
        if (oneBasedIdx < 1 || oneBasedIdx > n) return;
        const srcPage = src.getPage(oneBasedIdx - 1);
        const emb = await outDoc.embedPage(srcPage);
        const rot = ((Math.round(srcPage.getRotation().angle) % 360) + 360) % 360;
        const swapped = rot === 90 || rot === 270;
        const effW = swapped ? emb.height : emb.width;
        const effH = swapped ? emb.width : emb.height;
        const pad = 12;
        const scale = Math.min((slotW - pad * 2) / effW, (sheetH - pad * 2) / effH);
        const dw = emb.width * scale;
        const dh = emb.height * scale;
        const drawAngle = -rot;
        const rad = (drawAngle * Math.PI) / 180;
        const cx = (isRightHalf ? slotW : 0) + slotW / 2;
        const cy = sheetH / 2;
        const x = cx - ((dw / 2) * Math.cos(rad) - (dh / 2) * Math.sin(rad));
        const y = cy - ((dw / 2) * Math.sin(rad) + (dh / 2) * Math.cos(rad));
        sheetPage.drawPage(emb, {
          x,
          y,
          width: dw,
          height: dh,
          rotate: rot === 0 ? undefined : degrees(drawAngle),
        });
      };

      const numSheets = paddedTotal / 2;
      for (let s = 0; s < numSheets; s++) {
        const sheet = outDoc.addPage([sheetW, sheetH]);
        // Standard saddle-stitch pair order:
        // Front of leaf k (even s): [paddedTotal - s, s + 1]
        // Back of leaf k (odd s):   [s + 1, paddedTotal - s]
        const pairA = s % 2 === 0 ? paddedTotal - s : s + 1;
        const pairB = s % 2 === 0 ? s + 1 : paddedTotal - s;
        // For LTR: left=pairA, right=pairB. For RTL Arabic book: mirror right & left!
        const leftPage = bookletRtl ? pairB : pairA;
        const rightPage = bookletRtl ? pairA : pairB;

        await drawSlot(sheet, leftPage, false);
        await drawSlot(sheet, rightPage, true);

        if (bookletFoldLine) {
          sheet.drawLine({
            start: { x: slotW, y: 12 },
            end: { x: slotW, y: sheetH - 12 },
            thickness: 0.6,
            dashArray: [4, 4],
            color: rgb(0.65, 0.72, 0.78),
          });
        }
        setProgress(Math.round(10 + ((s + 1) / numSheets) * 85));
        await yieldToMain();
      }

      const out = await outDoc.save({ useObjectStreams: true });
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-booklet.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `${paddedTotal / 4} sheets · ${paddedTotal} slots`,
      });
      setSuccess(x.processSuccess);
    } catch {
      setError(x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  const actionMap: Record<string, { label: string; run: () => void }> = {
    'merge-pdf': { label: 'دمج ومعاينة PDF', run: runMerge },
    'split-pdf': { label: 'تقسيم ومعاينة الملفات', run: runSplit },
    'rotate-pdf': { label: 'تدوير ومعاينة PDF', run: runRotate },
    'extract-pages': { label: 'استخراج ومعاينة PDF', run: runExtract },
    'delete-pages': { label: 'حذف ومعاينة PDF', run: runDelete },
    'reorder-pages': { label: 'معاينة الترتيب الجديد', run: runReorder },
    'two-up': { label: 'تطبيق ومعاينة صفحتين في صفحة', run: runTwoUp },
    'reverse-pdf': { label: 'عكس الترتيب ومعاينة PDF', run: runReverse },
    'booklet-pdf': { label: x.startPreview, run: runBooklet },
  };

  const action = actionMap[slug] || actionMap['merge-pdf'];

  if (slug === 'two-up') {
    return <NupPanel onPreview={onPreview} />;
  }

  if (slug === 'reverse-pdf') {
    return <ReversePdfPanel onPreview={onPreview} />;
  }

  if (slug === 'booklet-pdf') {
    return <BookletPdfPanel onPreview={onPreview} />;
  }

  return (
    <div className="space-y-6">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        multiple={slug === 'merge-pdf' || slug === 'rotate-pdf'}
        allowReorder={slug === 'merge-pdf'}
        label={
          slug === 'merge-pdf'
            ? 'اسحب وأفلت ملفين PDF أو أكثر لدمجهما'
            : slug === 'rotate-pdf'
            ? lang === 'ar'
              ? 'اسحب ملف PDF أو عدة ملفات لتدويرها دفعة واحدة'
              : 'Drop one or multiple PDFs to rotate in batch'
            : 'اسحب وأفلت ملف PDF هنا أو اضغط للاستعراض'
        }
      />

      {slug === 'merge-pdf' && files.length >= 2 && (
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{f.mergeModeLabel}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMergeNormalizeA4(false)}
              className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                !mergeNormalizeA4
                  ? 'bg-[#0f766e] text-white'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.mergeKeepSizes}
            </button>
            <button
              type="button"
              onClick={() => setMergeNormalizeA4(true)}
              className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                mergeNormalizeA4
                  ? 'bg-[#0f766e] text-white'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.mergeNormalizeA4}
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={mergeSeparator}
              onChange={(e) => setMergeSeparator(e.target.checked)}
              className="w-4 h-4 accent-[#0f766e]"
            />
            <span>{f.mergeSeparatorBlank}</span>
          </label>
        </div>
      )}

      {slug === 'split-pdf' && totalPages > 0 && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {f.splitModeLabel} ({totalPages})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {[
                { id: 'count', label: f.splitByCount },
                { id: 'ranges', label: f.splitByRanges },
                { id: 'odd-even', label: f.splitOddEven },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSplitMode(m.id as typeof splitMode)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                    splitMode === m.id
                      ? 'bg-[#0f766e] text-white'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {splitMode === 'count' && (
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setSplitSize(n);
                    setCustomSplit('');
                  }}
                  className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                    !customSplit && splitSize === n
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                  }`}
                >
                  {n === 1 ? 'كل صفحة منفصلة' : `كل ${n} صفحات`}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={totalPages}
                placeholder="مخصص"
                value={customSplit}
                onChange={(e) => setCustomSplit(e.target.value)}
                className="nova-input w-28 tabular-nums"
              />
            </div>
          )}

          {splitMode === 'ranges' && (
            <div className="space-y-1.5">
              <input
                type="text"
                dir="ltr"
                placeholder={f.splitRangesPlaceholder}
                value={splitRanges}
                onChange={(e) => setSplitRanges(e.target.value)}
                className="nova-input"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">{f.splitRangesHint}</p>
            </div>
          )}
        </div>
      )}

      {slug === 'rotate-pdf' && totalPages > 0 && (
        <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">زاوية التدوير</p>
            <div className="flex flex-wrap gap-2">
              {[90, 180, 270].map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => {
                    setAngle(deg);
                    setCustomAngle('');
                  }}
                  className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold tabular-nums cursor-pointer ${
                    !customAngle && angle === deg
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {deg}°
                </button>
              ))}
              <input
                type="number"
                placeholder="زاوية مخصصة"
                value={customAngle}
                onChange={(e) => setCustomAngle(e.target.value)}
                className="nova-input w-36 tabular-nums"
              />
            </div>
          </div>

          {files.length > 1 ? (
            <p className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">
              {lang === 'ar'
                ? `وضع المعالجة بالدفعات: سيتم تدوير جميع صفحات الملفات الـ ${files.length} معاً بزاوية ${customAngle.trim() || angle}° وحفظها في أرشيف ZIP.`
                : `Batch mode: all pages across ${files.length} PDFs will be rotated by ${customAngle.trim() || angle}° into a ZIP archive.`}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', f.pageFilterAll],
                    ['odd', f.pageFilterOdd],
                    ['even', f.pageFilterEven],
                    ['first-half', f.pageFilterFirstHalf],
                    ['second-half', f.pageFilterSecondHalf],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => applyPagePreset(k)}
                    className="min-h-[34px] px-3 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <PageSelector
                totalPages={totalPages}
                fromPage={fromPage}
                toPage={toPage}
                specific={specific}
                onFromChange={setFromPage}
                onToChange={setToPage}
                onSpecificChange={setSpecific}
              />
            </>
          )}
        </div>
      )}

      {(slug === 'extract-pages' || slug === 'delete-pages') && totalPages > 0 && (
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', f.pageFilterAll],
                ['odd', f.pageFilterOdd],
                ['even', f.pageFilterEven],
                ['first-half', f.pageFilterFirstHalf],
                ['second-half', f.pageFilterSecondHalf],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => applyPagePreset(k)}
                className="min-h-[34px] px-3 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                {lbl}
              </button>
            ))}
          </div>
          <PageSelector
            totalPages={totalPages}
            fromPage={fromPage}
            toPage={toPage}
            specific={specific}
            onFromChange={setFromPage}
            onToChange={setToPage}
            onSpecificChange={setSpecific}
            label={slug === 'extract-pages' ? 'الصفحات المطلوب استخراجها' : 'الصفحات المطلوب حذفها'}
          />
        </div>
      )}

      {slug === 'two-up' && totalPages > 0 && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">ترتيب الصفحتين</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTwoUpRtl(true)}
              className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                twoUpRtl
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              من اليمين لليسار (عربي)
            </button>
            <button
              type="button"
              onClick={() => setTwoUpRtl(false)}
              className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                !twoUpRtl
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              من اليسار لليمين (إنجليزي)
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={twoUpDivider}
              onChange={(e) => setTwoUpDivider(e.target.checked)}
              className="w-4 h-4 accent-[#0f766e]"
            />
            <span>{f.twoUpDivider}</span>
          </label>
        </div>
      )}

      {slug === 'booklet-pdf' && totalPages > 0 && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-4">
          <p className="text-xs text-slate-500 tabular-nums">
            {f.bookletSheetsInfo}: <strong className="text-[#0f766e]">{Math.max(1, Math.ceil(totalPages / 4))}</strong>
          </p>
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{f.bookletBindingLabel}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setBookletRtl(true)}
                className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                  bookletRtl ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.bookletRtl}
              </button>
              <button
                type="button"
                onClick={() => setBookletRtl(false)}
                className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                  !bookletRtl ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.bookletLtr}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <select
              value={bookletPaper}
              onChange={(e) => setBookletPaper(e.target.value as 'a4' | 'letter')}
              className="nova-input w-40"
            >
              <option value="a4">A4 Landscape</option>
              <option value="letter">Letter Landscape</option>
            </select>
            <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={bookletFoldLine}
                onChange={(e) => setBookletFoldLine(e.target.checked)}
                className="w-4 h-4 accent-[#0f766e]"
              />
              <span>{f.bookletFoldLine}</span>
            </label>
          </div>
        </div>
      )}

      {slug === 'reorder-pages' && initialThumbs.length > 0 && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums">
              {f.reorderActiveCount}: {thumbs.length} / {initialThumbs.length}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setThumbs((prev) => [...prev].reverse())}
                className="nova-btn-secondary text-xs min-h-[36px] px-3"
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                <span>{f.reorderReverseAll}</span>
              </button>
              {thumbs.length !== initialThumbs.length && (
                <button
                  type="button"
                  onClick={() => setThumbs(initialThumbs)}
                  className="nova-btn-secondary text-xs min-h-[36px] px-3"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{f.reorderRestoreAll}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {thumbs.map((t, pos) => (
              <div
                key={`${t.index}-${pos}`}
                draggable
                onDragStart={() => setDragIdx(pos)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx === null || dragIdx === pos) return;
                  const copy = [...thumbs];
                  const [moved] = copy.splice(dragIdx, 1);
                  copy.splice(pos, 0, moved);
                  setThumbs(copy);
                  setDragIdx(null);
                }}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-2 flex flex-col gap-2 cursor-grab active:cursor-grabbing"
              >
                <div className="relative aspect-[3/4] bg-white rounded-lg overflow-hidden border border-slate-200 flex items-center justify-center">
                  {t.url ? (
                    <img
                      src={t.url}
                      alt={`صفحة ${t.index + 1}`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-contain pointer-events-none"
                    />
                  ) : (
                    <span className="text-xs text-slate-500 tabular-nums">صفحة {t.index + 1}</span>
                  )}
                  {thumbs.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setThumbs((prev) => prev.filter((_, idx) => idx !== pos))}
                      title={f.reorderRemovePage}
                      aria-label={f.reorderRemovePage}
                      className="absolute top-1.5 end-1.5 p-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-700 text-white cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => moveThumb(pos, -1)}
                    disabled={pos === 0}
                    aria-label="تقديم الصفحة"
                    className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <span className="tabular-nums text-slate-700 dark:text-slate-200">
                    ص {t.index + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => moveThumb(pos, 1)}
                    disabled={pos === thumbs.length - 1}
                    aria-label="تأخير الصفحة"
                    className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && <ProgressBar value={progress} label={progressLabel || undefined} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0}
        onClick={action.run}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        <span>{action.label}</span>
      </button>
    </div>
  );
}

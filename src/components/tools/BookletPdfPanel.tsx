import { useEffect, useMemo, useState } from 'react';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFEmbeddedPage } from 'pdf-lib';
import JSZip from 'jszip';
import {
  BookOpen,
  Eye,
  Info,
  Layers,
  Loader2,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { getCachedToolFiles, setCachedToolFiles } from '@/src/lib/fileCache';
import { baseName, parsePageSelection, yieldToMain } from '@/src/lib/pdf';
import { getPdfPageCount } from '@/src/lib/pdfWorker';

type BookletPaper = 'a4' | 'a3' | 'letter' | 'a5';
type BookletMode = 'saddle-stitch' | 'signatures';
type OutputMode = 'both' | 'split-front-back' | 'front-only' | 'back-only';
type BlankPadMode = 'end' | 'before-back' | 'inside-front';
type FoldLineStyle = 'dashed' | 'dotted' | 'solid' | 'none';

interface PaperDef {
  w: number;
  h: number;
  label: string;
  foldedLabel: string;
}

const PAPER_DEFS: Record<BookletPaper, PaperDef> = {
  a4: { w: 841.89, h: 595.28, label: 'A4 أفقي', foldedLabel: 'كتيّب A5' },
  a3: { w: 1190.55, h: 841.89, label: 'A3 أفقي', foldedLabel: 'كتيّب A4' },
  letter: { w: 792, h: 612, label: 'Letter أفقي', foldedLabel: 'نصف Letter' },
  a5: { w: 595.28, h: 419.53, label: 'A5 أفقي', foldedLabel: 'كتيّب A6 جيب' },
};

const SIGNATURE_OPTIONS = [4, 8, 12, 16, 20, 24] as const;

interface BookletSlot {
  /** 1-based original PDF page number, or null if padded blank/notes page */
  page: number | null;
  /** Logical 1-based index inside the booklet (for detecting front/back cover highlights) */
  logicalPos: number;
}

interface BookletSheetSide {
  sigIndex: number; // 1-based
  sigCount: number;
  sheetInSig: number; // 1-based (1 = outermost sheet)
  sheetsInSig: number;
  side: 'front' | 'back';
  left: BookletSlot;
  right: BookletSlot;
  creepPt: number;
}

function padChunk(
  chunk: number[],
  padMode: BlankPadMode,
  isFirstSig: boolean,
  isLastSig: boolean
): (number | null)[] {
  const paddedLen = Math.max(4, Math.ceil(chunk.length / 4) * 4);
  const missing = paddedLen - chunk.length;
  if (missing === 0) return [...chunk];
  const blanks: null[] = Array(missing).fill(null);

  if (padMode === 'before-back' && isLastSig && chunk.length >= 2) {
    return [...chunk.slice(0, -1), ...blanks, chunk[chunk.length - 1]];
  }
  if (padMode === 'inside-front' && isFirstSig && chunk.length >= 2) {
    return [chunk[0], ...blanks, ...chunk.slice(1)];
  }
  return [...chunk, ...blanks];
}

function buildBookletPlan(
  selectedPages: number[],
  mode: BookletMode,
  signatureSize: number,
  isRtlBinding: boolean,
  padMode: BlankPadMode,
  enableCreep: boolean
): {
  sides: BookletSheetSide[];
  paddedTotal: number;
  blankCount: number;
  physicalSheets: number;
  sigCount: number;
  firstLogicalPage: number | null;
  lastLogicalPage: number | null;
} {
  if (selectedPages.length === 0) {
    return {
      sides: [],
      paddedTotal: 0,
      blankCount: 0,
      physicalSheets: 0,
      sigCount: 0,
      firstLogicalPage: null,
      lastLogicalPage: null,
    };
  }

  const chunks: number[][] = [];
  if (mode === 'saddle-stitch') {
    chunks.push(selectedPages);
  } else {
    const size = Math.max(4, signatureSize);
    for (let i = 0; i < selectedPages.length; i += size) {
      chunks.push(selectedPages.slice(i, i + size));
    }
  }

  const sides: BookletSheetSide[] = [];
  let paddedTotal = 0;
  let blankCount = 0;
  let logicalCounter = 0;

  for (let c = 0; c < chunks.length; c++) {
    const isFirstSig = c === 0;
    const isLastSig = c === chunks.length - 1;
    const padded = padChunk(chunks[c], padMode, isFirstSig, isLastSig);
    const sigPaddedLen = padded.length;
    const sheetsInSig = sigPaddedLen / 4;

    const slots: BookletSlot[] = padded.map((page) => {
      logicalCounter += 1;
      if (page === null) blankCount += 1;
      return { page, logicalPos: logicalCounter };
    });

    paddedTotal += sigPaddedLen;

    for (let s = 0; s < sheetsInSig * 2; s++) {
      const sheetInSig = Math.floor(s / 2) + 1;
      const side: 'front' | 'back' = s % 2 === 0 ? 'front' : 'back';
      // Standard saddle-stitch pair indices (0-based within signature)
      const idxA = s % 2 === 0 ? sigPaddedLen - 1 - s : s;
      const idxB = s % 2 === 0 ? s : sigPaddedLen - 1 - s;
      // For RTL Arabic books: Front outer = [1 | N], Back outer = [N-1 | 2]
      // For LTR global books: Front outer = [N | 1], Back outer = [2 | N-1]
      const left = isRtlBinding ? slots[idxB] : slots[idxA];
      const right = isRtlBinding ? slots[idxA] : slots[idxB];
      // Creep shifts innermost sheets slightly closer to spine to offset paper thickness
      const creepPt =
        enableCreep && sheetsInSig > 1
          ? Math.min(8, (sheetInSig - 1) * 0.55)
          : 0;

      sides.push({
        sigIndex: c + 1,
        sigCount: chunks.length,
        sheetInSig,
        sheetsInSig,
        side,
        left,
        right,
        creepPt,
      });
    }
  }

  return {
    sides,
    paddedTotal,
    blankCount,
    physicalSheets: paddedTotal / 4,
    sigCount: chunks.length,
    firstLogicalPage: selectedPages[0] ?? null,
    lastLogicalPage: selectedPages.length > 1 ? selectedPages[selectedPages.length - 1] : null,
  };
}

export function BookletPdfPanel({ onPreview }: { onPreview: PreviewHandler }) {
  const { isRtl } = useLanguage();
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFilesState] = useState<File[]>(() => getCachedToolFiles('booklet-pdf'));
  const setFiles = (newFiles: File[]) => {
    setFilesState(newFiles);
    setCachedToolFiles('booklet-pdf', newFiles);
  };

  const [totalPages, setTotalPages] = useState(0);

  // Core booklet configuration
  const [bindingRtl, setBindingRtl] = useState(isRtl);
  const [bookletMode, setBookletMode] = useState<BookletMode>('saddle-stitch');
  const [signatureSize, setSignatureSize] = useState<number>(16);
  const [outputMode, setOutputMode] = useState<OutputMode>('both');
  const [flipBack180, setFlipBack180] = useState(false);
  const [reverseBackOrder, setReverseBackOrder] = useState(false);

  // Page selection & padding
  const [pageRange, setPageRange] = useState('');
  const [reverseSource, setReverseSource] = useState(false);
  const [blankPadMode, setBlankPadMode] = useState<BlankPadMode>('end');
  const [notesOnBlank, setNotesOnBlank] = useState(false);

  // Paper & spacing
  const [paper, setPaper] = useState<BookletPaper>('a4');
  const [outerMarginPt, setOuterMarginPt] = useState(12);
  const [gutterPt, setGutterPt] = useState(8);
  const [enableCreep, setEnableCreep] = useState(false);

  // Print & fold guides
  const [foldLineStyle, setFoldLineStyle] = useState<FoldLineStyle>('dashed');
  const [showStapleMarks, setShowStapleMarks] = useState(true);
  const [showCropMarks, setShowCropMarks] = useState(false);
  const [showPageFrame, setShowPageFrame] = useState(false);
  const [showSheetLabel, setShowSheetLabel] = useState(false);

  // Preview UI & filename
  const [showAllSheets, setShowAllSheets] = useState(false);
  const [customFilename, setCustomFilename] = useState('');

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`تم استلام الملف "${incoming.name}" من الأداة السابقة وجاهز لتنسيق الكتيّب.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setError('');
    setSuccess('');
    setTotalPages(0);
    setPageRange('');
    setShowAllSheets(false);
    if (!files[0]) return;

    setCustomFilename(`${baseName(files[0].name)}-booklet`);

    let cancelled = false;
    (async () => {
      try {
        const count = await getPdfPageCount(files[0]);
        if (cancelled) return;
        setTotalPages(count);
      } catch {
        if (!cancelled) setError('تعذر قراءة عدد صفحات الملف. تأكد أنه ملف PDF صالح.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files]);

  const selectedPages = useMemo(() => {
    if (totalPages <= 0) return [];
    const base = pageRange.trim()
      ? parsePageSelection(totalPages, 1, totalPages, pageRange)
      : Array.from({ length: totalPages }, (_, i) => i + 1);
    return reverseSource ? [...base].reverse() : base;
  }, [totalPages, pageRange, reverseSource]);

  const plan = useMemo(
    () =>
      buildBookletPlan(
        selectedPages,
        bookletMode,
        signatureSize,
        bindingRtl,
        blankPadMode,
        enableCreep
      ),
    [selectedPages, bookletMode, signatureSize, bindingRtl, blankPadMode, enableCreep]
  );

  // Pair front & back sides per physical sheet for live visual preview
  const sheetPairs = useMemo(() => {
    const pairs: {
      sheetNo: number;
      sigIndex: number;
      sigCount: number;
      sheetInSig: number;
      front: BookletSheetSide;
      back: BookletSheetSide;
    }[] = [];
    for (let i = 0; i < plan.sides.length; i += 2) {
      const front = plan.sides[i];
      const back = plan.sides[i + 1];
      if (front && back) {
        pairs.push({
          sheetNo: i / 2 + 1,
          sigIndex: front.sigIndex,
          sigCount: front.sigCount,
          sheetInSig: front.sheetInSig,
          front,
          back,
        });
      }
    }
    return pairs;
  }, [plan.sides]);

  const visibleSheetPairs = useMemo(() => {
    if (showAllSheets || sheetPairs.length <= 5) return sheetPairs;
    return [...sheetPairs.slice(0, 4), sheetPairs[sheetPairs.length - 1]];
  }, [sheetPairs, showAllSheets]);

  const savingsPct = useMemo(() => {
    if (selectedPages.length <= 0 || plan.physicalSheets <= 0) return 0;
    const saved = Math.round(((selectedPages.length - plan.physicalSheets) / selectedPages.length) * 100);
    return Math.max(0, saved);
  }, [selectedPages.length, plan.physicalSheets]);

  const handleReset = () => {
    setBindingRtl(isRtl);
    setBookletMode('saddle-stitch');
    setSignatureSize(16);
    setOutputMode('both');
    setFlipBack180(false);
    setReverseBackOrder(false);
    setPageRange('');
    setReverseSource(false);
    setBlankPadMode('end');
    setNotesOnBlank(false);
    setPaper('a4');
    setOuterMarginPt(12);
    setGutterPt(8);
    setEnableCreep(false);
    setFoldLineStyle('dashed');
    setShowStapleMarks(true);
    setShowCropMarks(false);
    setShowPageFrame(false);
    setShowSheetLabel(false);
  };

  const renderBookletDoc = async (
    srcDoc: PDFDocument,
    sidesToRender: BookletSheetSide[],
    progressStart: number,
    progressSpan: number
  ): Promise<Uint8Array> => {
    const outDoc = await PDFDocument.create();
    const { w: sheetW, h: sheetH } = PAPER_DEFS[paper];
    const slotW = sheetW / 2;
    const embeddedCache = new Map<number, PDFEmbeddedPage>();
    const font = showSheetLabel ? await outDoc.embedFont(StandardFonts.Helvetica) : null;

    const getEmbedded = async (oneBasedIdx: number) => {
      const cached = embeddedCache.get(oneBasedIdx);
      if (cached) return cached;
      const emb = await outDoc.embedPage(srcDoc.getPage(oneBasedIdx - 1));
      embeddedCache.set(oneBasedIdx, emb);
      return emb;
    };

    const drawRuledNotes = (
      sheetPage: ReturnType<PDFDocument['addPage']>,
      boxX: number,
      boxY: number,
      boxW: number,
      boxH: number
    ) => {
      const lineStep = Math.max(18, boxH / 20);
      const topY = boxY + boxH - 28;
      const bottomY = boxY + 20;
      const padX = Math.min(20, boxW * 0.08);
      for (let y = topY; y >= bottomY; y -= lineStep) {
        sheetPage.drawLine({
          start: { x: boxX + padX, y },
          end: { x: boxX + boxW - padX, y },
          thickness: 0.45,
          color: rgb(0.82, 0.86, 0.9),
        });
      }
      // Subtle top margin rule
      sheetPage.drawLine({
        start: { x: boxX + padX, y: topY + 10 },
        end: { x: boxX + boxW - padX, y: topY + 10 },
        thickness: 0.7,
        color: rgb(0.55, 0.72, 0.71),
      });
    };

    const drawSlot = async (
      sheetPage: ReturnType<PDFDocument['addPage']>,
      slot: BookletSlot,
      isRightHalf: boolean,
      creepPt: number,
      rotate180: boolean
    ) => {
      const halfLeft = isRightHalf ? slotW : 0;
      const innerPad = Math.max(0, gutterPt / 2 - creepPt * 0.5);
      const outerPad = Math.max(0, outerMarginPt + creepPt * 0.5);
      const boxLeft = halfLeft + (isRightHalf ? innerPad : outerPad);
      const boxRight = halfLeft + slotW - (isRightHalf ? outerPad : innerPad);
      const boxBottom = outerMarginPt + (showSheetLabel ? 10 : 0);
      const boxTop = sheetH - outerMarginPt;
      const availW = Math.max(24, boxRight - boxLeft);
      const availH = Math.max(24, boxTop - boxBottom);

      if (showPageFrame) {
        sheetPage.drawRectangle({
          x: boxLeft,
          y: boxBottom,
          width: availW,
          height: availH,
          borderWidth: 0.45,
          borderColor: rgb(0.76, 0.8, 0.85),
        });
      }

      if (slot.page === null) {
        if (notesOnBlank) {
          drawRuledNotes(sheetPage, boxLeft, boxBottom, availW, availH);
        }
        return;
      }

      const srcPage = srcDoc.getPage(slot.page - 1);
      const emb = await getEmbedded(slot.page);
      const srcRot = ((Math.round(srcPage.getRotation().angle) % 360) + 360) % 360;
      const swapped = srcRot === 90 || srcRot === 270;
      const effW = swapped ? emb.height : emb.width;
      const effH = swapped ? emb.width : emb.height;

      const scale = Math.min(availW / effW, availH / effH);
      const dw = emb.width * scale;
      const dh = emb.height * scale;
      const drawAngle = -(srcRot + (rotate180 ? 180 : 0));
      const rad = (drawAngle * Math.PI) / 180;
      const cx = boxLeft + availW / 2;
      const cy = boxBottom + availH / 2;
      const x = cx - ((dw / 2) * Math.cos(rad) - (dh / 2) * Math.sin(rad));
      const y = cy - ((dw / 2) * Math.sin(rad) + (dh / 2) * Math.cos(rad));

      sheetPage.drawPage(emb, {
        x,
        y,
        width: dw,
        height: dh,
        rotate: drawAngle % 360 === 0 ? undefined : degrees(drawAngle),
      });
    };

    const drawGuides = (sheetPage: ReturnType<PDFDocument['addPage']>, sideInfo: BookletSheetSide) => {
      const guideColor = rgb(0.62, 0.69, 0.76);
      const markColor = rgb(0.32, 0.4, 0.48);

      // Center fold line
      if (foldLineStyle !== 'none') {
        const dashArray =
          foldLineStyle === 'dashed'
            ? [5, 4]
            : foldLineStyle === 'dotted'
              ? [1.5, 3]
              : undefined;
        sheetPage.drawLine({
          start: { x: slotW, y: 10 },
          end: { x: slotW, y: sheetH - 10 },
          thickness: foldLineStyle === 'dotted' ? 0.75 : 0.6,
          dashArray,
          color: guideColor,
        });
      }

      // Staple / saddle-stitch ticks along the center fold (25% and 75% height)
      if (showStapleMarks) {
        const tickHalf = 6;
        for (const frac of [0.25, 0.75]) {
          const ty = sheetH * frac;
          sheetPage.drawLine({
            start: { x: slotW - tickHalf, y: ty },
            end: { x: slotW + tickHalf, y: ty },
            thickness: 0.9,
            color: markColor,
          });
        }
      }

      // Corner crop marks
      if (showCropMarks) {
        const len = 10;
        const inset = 6;
        const corners = [
          { x: inset, y: inset, dx: 1, dy: 1 },
          { x: sheetW - inset, y: inset, dx: -1, dy: 1 },
          { x: inset, y: sheetH - inset, dx: 1, dy: -1 },
          { x: sheetW - inset, y: sheetH - inset, dx: -1, dy: -1 },
        ];
        for (const c of corners) {
          sheetPage.drawLine({
            start: { x: c.x, y: c.y },
            end: { x: c.x + c.dx * len, y: c.y },
            thickness: 0.55,
            color: markColor,
          });
          sheetPage.drawLine({
            start: { x: c.x, y: c.y },
            end: { x: c.x, y: c.y + c.dy * len },
            thickness: 0.55,
            color: markColor,
          });
        }
      }

      // Subtle sheet & signature label outside content area
      if (showSheetLabel && font) {
        const sigText = sideInfo.sigCount > 1 ? `Sig ${sideInfo.sigIndex}/${sideInfo.sigCount} · ` : '';
        const sideText = sideInfo.side === 'front' ? 'Front' : 'Back';
        const label = `${sigText}Sheet ${sideInfo.sheetInSig}/${sideInfo.sheetsInSig} · ${sideText}`;
        const labelSize = 7;
        const labelW = font.widthOfTextAtSize(label, labelSize);
        const labelX = sideInfo.side === 'front' ? sheetW - labelW - 14 : 14;
        sheetPage.drawText(label, {
          x: labelX,
          y: 5,
          size: labelSize,
          font,
          color: rgb(0.5, 0.56, 0.63),
        });
      }
    };

    for (let i = 0; i < sidesToRender.length; i++) {
      const info = sidesToRender[i];
      const sheetPage = outDoc.addPage([sheetW, sheetH]);
      const shouldRotate180 = info.side === 'back' && flipBack180;
      const leftSlot = shouldRotate180 ? info.right : info.left;
      const rightSlot = shouldRotate180 ? info.left : info.right;

      await drawSlot(sheetPage, leftSlot, false, info.creepPt, shouldRotate180);
      await drawSlot(sheetPage, rightSlot, true, info.creepPt, shouldRotate180);
      drawGuides(sheetPage, info);

      setProgress(Math.round(progressStart + ((i + 1) / Math.max(1, sidesToRender.length)) * progressSpan));
      await yieldToMain();
    }

    return outDoc.save({ useObjectStreams: true });
  };

  const runBooklet = async () => {
    if (!files[0]) return setError('يرجى اختيار ملف PDF أولاً.');
    if (selectedPages.length === 0) return setError('لا توجد صفحات صالحة في النطاق المحدد.');

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(8);

    try {
      const srcDoc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const cleanName =
        customFilename.trim().replace(/\.pdf$/i, '') || `${baseName(files[0].name)}-booklet`;

      const fronts = plan.sides.filter((s) => s.side === 'front');
      const backsRaw = plan.sides.filter((s) => s.side === 'back');
      const backs = reverseBackOrder ? [...backsRaw].reverse() : backsRaw;

      const summaryBase = `${plan.physicalSheets} ورقة مزدوجة · ${plan.paddedTotal} خانة · ${
        bindingRtl ? 'RTL عربي' : 'LTR عالمي'
      }${plan.sigCount > 1 ? ` · ${plan.sigCount} ملازم` : ''}`;

      if (outputMode === 'split-front-back') {
        const frontBytes = await renderBookletDoc(srcDoc, fronts, 10, 40);
        const backBytes = await renderBookletDoc(srcDoc, backs, 50, 40);
        const zip = new JSZip();
        const frontName = `${cleanName}-1-front.pdf`;
        const backName = `${cleanName}-2-back.pdf`;
        zip.file(frontName, frontBytes);
        zip.file(backName, backBytes);
        const zipBytes = await zip.generateAsync({ type: 'uint8array' });
        setProgress(100);
        onPreview({
          kind: 'zip',
          filename: `${cleanName}-front-back.zip`,
          bytes: zipBytes,
          mime: 'application/zip',
          originalSize: files[0].size,
          summaryNote: `ملفّان منفصلان (الأمام + الخلف) · ${summaryBase}`,
          zipEntries: [
            { name: frontName, bytes: frontBytes, mime: 'application/pdf' },
            { name: backName, bytes: backBytes, mime: 'application/pdf' },
          ],
        });
        setSuccess('تم تجهيز ملفّي الوجه والخلف داخل حزمة ZIP جاهزة للمعاينة والتحميل.');
      } else {
        const sides =
          outputMode === 'front-only'
            ? fronts
            : outputMode === 'back-only'
              ? backs
              : plan.sides;
        const suffix =
          outputMode === 'front-only'
            ? '-front'
            : outputMode === 'back-only'
              ? '-back'
              : '';
        const outBytes = await renderBookletDoc(srcDoc, sides, 10, 86);
        setProgress(100);
        onPreview({
          kind: 'pdf',
          filename: `${cleanName}${suffix}.pdf`,
          bytes: outBytes,
          mime: 'application/pdf',
          originalSize: files[0].size,
          summaryNote: summaryBase,
        });
        setSuccess('تم تنسيق الكتيّب بنجاح. راجع المعاينة بالأسفل قبل التحميل أو الطباعة.');
      }
    } catch (err) {
      console.error('Booklet PDF failed:', err);
      setError('تعذر إنشاء الكتيّب من هذا الملف. تأكد أنه ملف PDF غير تالف وجرّب مرة أخرى.');
    } finally {
      setLoading(false);
    }
  };

  const renderSlotChip = (slot: BookletSlot) => {
    const isBlank = slot.page === null;
    const isFrontCover = !isBlank && slot.page === plan.firstLogicalPage;
    const isBackCover = !isBlank && slot.page === plan.lastLogicalPage;

    if (isBlank) {
      return (
        <div className="flex-1 min-w-0 h-11 rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col items-center justify-center px-1">
          <span className="text-[10px] font-semibold text-slate-400">
            {notesOnBlank ? 'ملاحظات' : 'فارغة'}
          </span>
        </div>
      );
    }

    return (
      <div
        className={`flex-1 min-w-0 h-11 rounded-md border flex flex-col items-center justify-center px-1 ${
          isFrontCover
            ? 'bg-[#0f766e]/12 border-[#0f766e] text-[#0f766e] dark:text-[#2dd4bf]'
            : isBackCover
              ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 dark:border-amber-600 text-amber-800 dark:text-amber-200'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
        }`}
      >
        <span className="text-xs font-extrabold tabular-nums leading-none">{slot.page}</span>
        {isFrontCover && <span className="text-[9px] font-bold mt-0.5 leading-none">غلاف</span>}
        {isBackCover && <span className="text-[9px] font-bold mt-0.5 leading-none">خلفية</span>}
      </div>
    );
  };

  const renderPreviewFace = (side: BookletSheetSide, label: string) => {
    const rotated = side.side === 'back' && flipBack180;
    const left = rotated ? side.right : side.left;
    const right = rotated ? side.left : side.right;

    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
          <span>{label}</span>
          {rotated && <span className="text-[10px] text-[#0f766e] dark:text-[#2dd4bf]">180° مقلوب</span>}
        </div>
        <div
          dir="ltr"
          className="relative flex items-center gap-1 p-1.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
        >
          {renderSlotChip(left)}
          <div className="relative flex items-center justify-center w-2 shrink-0 h-11">
            {foldLineStyle !== 'none' && (
              <div
                className={`h-full ${
                  foldLineStyle === 'dashed'
                    ? 'border-l border-dashed border-slate-400'
                    : foldLineStyle === 'dotted'
                      ? 'border-l-2 border-dotted border-slate-400'
                      : 'border-l border-slate-400'
                }`}
              />
            )}
            {showStapleMarks && (
              <>
                <span className="absolute top-[22%] w-2 h-[1.5px] bg-slate-600 dark:bg-slate-300" />
                <span className="absolute bottom-[22%] w-2 h-[1.5px] bg-slate-600 dark:bg-slate-300" />
              </>
            )}
          </div>
          {renderSlotChip(right)}
        </div>
      </div>
    );
  };

  const paperDef = PAPER_DEFS[paper];

  return (
    <div className="space-y-5">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        label="اسحب وأفلت ملف PDF لتنسيقه ككتيّب جاهز للطباعة والطي"
      />

      {totalPages > 0 && (
        <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47]">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>
                {selectedPages.length} صفحة ← {plan.physicalSheets} ورقة مزدوجة ({paperDef.foldedLabel})
                {plan.blankCount > 0 ? ` · +${plan.blankCount} ${notesOnBlank ? 'ملاحظات' : 'فارغة'}` : ''}
                {savingsPct > 0 ? ` · توفير ${savingsPct}% ورق` : ''}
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

          {/* 1. Binding Direction & Booklet Type */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">اتجاه تجليد الكتيّب</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBindingRtl(true)}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    bindingRtl
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0f766e]/60'
                  }`}
                >
                  <div className="text-xs sm:text-sm font-extrabold">عربي / أردو (RTL)</div>
                  <div className={`text-[10.5px] ${bindingRtl ? 'text-white/85' : 'text-slate-500'}`}>
                    يُفتح من اليمين
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setBindingRtl(false)}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    !bindingRtl
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0f766e]/60'
                  }`}
                >
                  <div className="text-xs sm:text-sm font-extrabold">إنجليزي / عالمي (LTR)</div>
                  <div className={`text-[10.5px] ${!bindingRtl ? 'text-white/85' : 'text-slate-500'}`}>
                    يُفتح من اليسار
                  </div>
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#0f766e]" />
                <span>نظام الطي والتجميع</span>
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBookletMode('saddle-stitch')}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    bookletMode === 'saddle-stitch'
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0f766e]/60'
                  }`}
                >
                  <div className="text-xs sm:text-sm font-extrabold">كتيّب واحد كامل</div>
                  <div className={`text-[10.5px] ${bookletMode === 'saddle-stitch' ? 'text-white/85' : 'text-slate-500'}`}>
                    تدبيس بالمنتصف
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setBookletMode('signatures')}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    bookletMode === 'signatures'
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0f766e]/60'
                  }`}
                >
                  <div className="text-xs sm:text-sm font-extrabold">ملازم منفصلة</div>
                  <div className={`text-[10.5px] ${bookletMode === 'signatures' ? 'text-white/85' : 'text-slate-500'}`}>
                    للكتب السميكة
                  </div>
                </button>
              </div>
            </div>
          </div>

          {bookletMode === 'signatures' && (
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 ml-1">
                عدد الصفحات في كل ملزمة:
              </span>
              {SIGNATURE_OPTIONS.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setSignatureSize(sz)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold tabular-nums cursor-pointer ${
                    signatureSize === sz
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {sz} ({sz / 4} أوراق)
                </button>
              ))}
              {plan.sigCount > 1 && (
                <span className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] mr-auto tabular-nums">
                  إجمالي الملازم: {plan.sigCount}
                </span>
              )}
            </div>
          )}

          {/* 2. Output / Duplex Printer Mode */}
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Printer className="w-4 h-4 text-[#0f766e]" />
              <span>وضع التصدير للطباعة</span>
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'both', label: 'ملف واحد كامل', desc: 'طابعة وجهين تلقائي' },
                  { id: 'split-front-back', label: 'ملفّان (أمام + خلف)', desc: 'ZIP للطباعة اليدوية' },
                  { id: 'front-only', label: 'الأمام فقط', desc: 'الأوجه الفردية' },
                  { id: 'back-only', label: 'الخلف فقط', desc: 'الأوجه الخلفية' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setOutputMode(opt.id)}
                  className={`min-h-[52px] px-2.5 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    outputMode === opt.id
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0f766e]/60'
                  }`}
                >
                  <div className="text-xs font-extrabold leading-tight">{opt.label}</div>
                  <div className={`text-[10.5px] mt-0.5 ${outputMode === opt.id ? 'text-white/85' : 'text-slate-500'}`}>
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>

            {outputMode !== 'front-only' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm font-medium pt-1">
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={flipBack180}
                    onChange={(e) => setFlipBack180(e.target.checked)}
                    className="w-4 h-4 accent-[#0f766e]"
                  />
                  <span className="text-xs sm:text-sm">تدوير الخلف 180° (للقلب على الحافة الطويلة)</span>
                </label>
                {(outputMode === 'split-front-back' || outputMode === 'back-only') && (
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reverseBackOrder}
                      onChange={(e) => setReverseBackOrder(e.target.checked)}
                      className="w-4 h-4 accent-[#0f766e]"
                    />
                    <span className="text-xs sm:text-sm">عكس ترتيب أوراق الخلف (لإعادة التلقيم المباشر)</span>
                  </label>
                )}
              </div>
            )}
          </div>

          {/* 3. Paper, Page Range & Blank Padding */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">مقاس الورق المطبوع</span>
              <select
                value={paper}
                onChange={(e) => setPaper(e.target.value as BookletPaper)}
                className="nova-input text-sm font-semibold"
              >
                {Object.entries(PAPER_DEFS).map(([key, def]) => (
                  <option key={key} value={key}>
                    {def.label} ← {def.foldedLabel}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                نطاق الصفحات (الكل: 1–{totalPages})
              </span>
              <input
                value={pageRange}
                onChange={(e) => setPageRange(e.target.value)}
                placeholder="مثال: 1-12"
                className="nova-input text-sm tabular-nums"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">مكان الصفحات المكمّلة</span>
              <select
                value={blankPadMode}
                onChange={(e) => setBlankPadMode(e.target.value as BlankPadMode)}
                className="nova-input text-sm font-semibold"
              >
                <option value="end">في النهاية (الافتراضي)</option>
                <option value="before-back">قبل الغلاف الخلفي</option>
                <option value="inside-front">بعد الغلاف الأمامي</option>
              </select>
            </label>
          </div>

          {/* 4. Margins, Spine Gutter & Creep Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                <span>هامش الورقة الخارجي</span>
                <span className="tabular-nums text-[#0f766e] dark:text-[#2dd4bf]">{outerMarginPt} pt</span>
              </div>
              <input
                type="range"
                min={0}
                max={36}
                step={2}
                value={outerMarginPt}
                onChange={(e) => setOuterMarginPt(Number(e.target.value))}
                className="w-full accent-[#0f766e] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                <span>فراغ الكعب / التجليد (Gutter)</span>
                <span className="tabular-nums text-[#0f766e] dark:text-[#2dd4bf]">{gutterPt} pt</span>
              </div>
              <input
                type="range"
                min={0}
                max={40}
                step={2}
                value={gutterPt}
                onChange={(e) => setGutterPt(Number(e.target.value))}
                className="w-full accent-[#0f766e] cursor-pointer"
              />
            </label>
          </div>

          {/* 5. Print Guides & Extra Options */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 ml-1">خط طي المنتصف:</span>
              {(
                [
                  { id: 'dashed', label: 'متقطع' },
                  { id: 'dotted', label: 'منقط' },
                  { id: 'solid', label: 'متصل' },
                  { id: 'none', label: 'بدون خط' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setFoldLineStyle(st.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                    foldLineStyle === st.id
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-sm font-medium">
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showStapleMarks}
                  onChange={(e) => setShowStapleMarks(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>علامات الدبّوس في المنتصف</span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCropMarks}
                  onChange={(e) => setShowCropMarks(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>علامات قص في الزوايا</span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPageFrame}
                  onChange={(e) => setShowPageFrame(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>إطار رفيع حول كل صفحة</span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSheetLabel}
                  onChange={(e) => setShowSheetLabel(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>تسمية الورقة والملزمة بالأسفل</span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableCreep}
                  onChange={(e) => setEnableCreep(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>تعويض سماكة الورق (Creep)</span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notesOnBlank}
                  onChange={(e) => setNotesOnBlank(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>تحويل الفراغات لصفحات ملاحظات</span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reverseSource}
                  onChange={(e) => setReverseSource(e.target.checked)}
                  className="w-4 h-4 accent-[#0f766e]"
                />
                <span>عكس ترتيب الملف قبل التكوين</span>
              </label>
            </div>
          </div>

          {/* 6. Live Visual Sheet-by-Sheet Preview */}
          {sheetPairs.length > 0 && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                  مخطط ترتيب الأوراق الفعلي ({sheetPairs.length} {sheetPairs.length === 1 ? 'ورقة' : 'أوراق'})
                </p>
                <span className="text-[11px] font-semibold text-slate-500">
                  {bindingRtl ? 'ترتيب عربي RTL' : 'ترتيب غربي LTR'}
                </span>
              </div>

              <div className="space-y-3">
                {visibleSheetPairs.map((pair, idx) => {
                  const isLastSkippedDivider =
                    !showAllSheets && sheetPairs.length > 5 && idx === visibleSheetPairs.length - 1;
                  return (
                    <div key={`${pair.sigIndex}-${pair.sheetNo}`} className="space-y-2">
                      {isLastSkippedDivider && (
                        <div className="text-center text-[11px] font-bold text-slate-400">
                          ··· {sheetPairs.length - 5} أوراق وسطية أخرى ···
                        </div>
                      )}
                      <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-bold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">
                          <span>
                            الورقة {pair.sheetNo}
                            {pair.sigCount > 1 ? ` (ملزمة ${pair.sigIndex} · ورقة ${pair.sheetInSig})` : ''}
                          </span>
                          <span className="text-slate-400 font-semibold">
                            {pair.sheetInSig === 1 ? 'خارجية' : 'داخلية'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {renderPreviewFace(pair.front, 'الوجه (أمام)')}
                          {renderPreviewFace(pair.back, 'القفا (خلف)')}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {sheetPairs.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllSheets((v) => !v)}
                  className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                >
                  {showAllSheets ? 'إخفاء الأوراق الوسطية' : `عرض جميع الأوراق (${sheetPairs.length})`}
                </button>
              )}

              {/* Quick folding tip */}
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                <Info className="w-4 h-4 text-[#0f766e] shrink-0 mt-0.5" />
                <span>
                  {outputMode === 'split-front-back'
                    ? 'اطبع ملف (الأمام) أولاً، ثم أعد الأوراق إلى الدرج بنفس الاتجاه واطبع ملف (الخلف)، وبعدها اطوِ الحزمة من المنتصف.'
                    : `عند الطباعة اختر اتجاه أفقي (Landscape) وطباعة على الوجهين بقلب على ${
                        flipBack180 ? 'الحافة الطويلة (Long Edge)' : 'الحافة القصيرة (Short Edge)'
                      }، ثم اطوِ الأوراق من خط المنتصف${bookletMode === 'signatures' ? ' لكل ملزمة على حدة' : ''}.`}
                </span>
              </div>
            </div>
          )}

          {/* 7. Custom Output Filename */}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">اسم الملف الناتج</span>
            <input
              value={customFilename}
              onChange={(e) => setCustomFilename(e.target.value)}
              placeholder="nova-booklet"
              className="nova-input text-sm"
            />
          </label>
        </div>
      )}

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0 || selectedPages.length === 0}
        onClick={runBooklet}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        <span>
          {outputMode === 'split-front-back'
            ? 'إنشاء ملفّي الأمام والخلف (ZIP)'
            : 'إنشاء الكتيّب ومعاينة PDF'}
        </span>
      </button>
    </div>
  );
}

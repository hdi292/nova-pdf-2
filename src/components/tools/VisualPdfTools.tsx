import { useCallback, useEffect, useRef, useState } from 'react';
import { PDFDocument, PDFCheckBox, PDFDropdown, PDFName, PDFOptionList, PDFRadioGroup, PDFTextField, rgb } from 'pdf-lib';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Circle,
  Eraser,
  Eye,
  Highlighter,
  ImagePlus,
  Layers3,
  Loader2,
  Minus,
  MousePointer,
  PenTool,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import {
  baseName,
  canvasToBytes,
  getAdaptiveRenderScale,
  releaseCanvas,
  renderArabicTextToPngBytes,
  yieldToMain,
} from '@/src/lib/pdf';
import {
  destroyPdfJsDocument,
  getPdfPageCount,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '@/src/lib/pdfWorker';

type EditorTool =
  | 'select'
  | 'text'
  | 'highlight'
  | 'draw'
  | 'rect'
  | 'circle'
  | 'line'
  | 'whiteout'
  | 'image';

interface BaseAnnotation {
  id: string;
  page: number; // 1-indexed
  type: Exclude<EditorTool, 'select'>;
  color: string;
  strokeWidth: number;
  x1: number; // 0..1 normalized visual X
  y1: number; // 0..1 normalized visual Y (top-down)
  x2: number;
  y2: number;
  points?: { x: number; y: number }[];
  text?: string;
  fontSize?: number;
  bold?: boolean;
  imageUrl?: string;
  imageBytes?: Uint8Array;
  imageMime?: string;
  imageAspect?: number;
}

interface ExistingFormFieldItem {
  name: string;
  kind: 'text' | 'checkbox' | 'dropdown' | 'radio' | 'optionlist';
  value: string;
  checked: boolean;
  options: string[];
}

interface NewFormFieldItem {
  id: string;
  page: number;
  name: string;
  kind: 'text' | 'checkbox';
  xNorm: number;
  yNorm: number;
  wNorm: number;
  hNorm: number;
  defaultValue: string;
  checked: boolean;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  const n = parseInt(clean.padEnd(6, '0').slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function VisualPdfTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  const { lang, x, isRtl } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];
  const { consumeHandoffFile } = useWorkflow();

  const [files, setFiles] = useState<File[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [pageRendering, setPageRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // --- edit-pdf state ---
  const [activeTool, setActiveTool] = useState<EditorTool>('text');
  const [editorColor, setEditorColor] = useState('#0f766e');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [fontSize, setFontSize] = useState(20);
  const [textBold, setTextBold] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [zoom, setZoom] = useState(1.25);
  const [annotations, setAnnotations] = useState<BaseAnnotation[]>([]);
  const [historyPast, setHistoryPast] = useState<BaseAnnotation[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<BaseAnnotation[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stampPreview, setStampPreview] = useState<{
    url: string;
    bytes: Uint8Array;
    mime: string;
    aspect: number;
  } | null>(null);

  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragStateRef = useRef<{
    mode: 'draw' | 'move' | null;
    startX: number;
    startY: number;
    draftAnn?: BaseAnnotation;
    moveOrig?: BaseAnnotation;
  }>({ mode: null, startX: 0, startY: 0 });
  const [draftOverlay, setDraftOverlay] = useState<BaseAnnotation | null>(null);

  // --- pdf-forms state ---
  const [formMode, setFormMode] = useState<'fill' | 'create'>('fill');
  const [existingFields, setExistingFields] = useState<ExistingFormFieldItem[]>([]);
  const [newFields, setNewFields] = useState<NewFormFieldItem[]>([]);
  const [newFieldType, setNewFieldType] = useState<'text' | 'checkbox'>('text');
  const [newFieldName, setNewFieldName] = useState('field_1');
  const [flattenAfterForm, setFlattenAfterForm] = useState(false);
  const formCanvasRef = useRef<HTMLCanvasElement>(null);

  // --- flatten-pdf state ---
  const [flattenMode, setFlattenMode] = useState<'fields' | 'visual'>('fields');

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(x.handoffReceived.replace('{name}', incoming.name));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    return () => {
      if (stampPreview?.url) URL.revokeObjectURL(stampPreview.url);
    };
  }, [stampPreview]);

  useEffect(() => {
    setError('');
    setSuccess('');
    setAnnotations([]);
    setHistoryPast([]);
    setHistoryFuture([]);
    setSelectedId(null);
    setExistingFields([]);
    setNewFields([]);
    setCurrentPage(1);
    onPreview(null);

    if (!files[0]) {
      setTotalPages(0);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const count = await getPdfPageCount(files[0]);
        if (cancelled) return;
        setTotalPages(count);

        if (slug === 'pdf-forms') {
          const buf = await files[0].arrayBuffer();
          const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
          if (cancelled) return;
          try {
            const form = doc.getForm();
            const loaded: ExistingFormFieldItem[] = [];
            for (const fld of form.getFields()) {
              const name = fld.getName();
              if (fld instanceof PDFTextField) {
                loaded.push({
                  name,
                  kind: 'text',
                  value: fld.getText() || '',
                  checked: false,
                  options: [],
                });
              } else if (fld instanceof PDFCheckBox) {
                loaded.push({
                  name,
                  kind: 'checkbox',
                  value: '',
                  checked: fld.isChecked(),
                  options: [],
                });
              } else if (fld instanceof PDFDropdown) {
                loaded.push({
                  name,
                  kind: 'dropdown',
                  value: fld.getSelected()[0] || '',
                  checked: false,
                  options: fld.getOptions(),
                });
              } else if (fld instanceof PDFRadioGroup) {
                loaded.push({
                  name,
                  kind: 'radio',
                  value: fld.getSelected() || '',
                  checked: false,
                  options: fld.getOptions(),
                });
              } else if (fld instanceof PDFOptionList) {
                loaded.push({
                  name,
                  kind: 'optionlist',
                  value: fld.getSelected()[0] || '',
                  checked: false,
                  options: fld.getOptions(),
                });
              }
            }
            setExistingFields(loaded);
            if (loaded.length === 0) setFormMode('create');
          } catch {
            setExistingFields([]);
            setFormMode('create');
          }
        }
      } catch {
        if (!cancelled) setError(x.errPdfRead);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, slug]);

  // Render PDF page canvas for edit-pdf or pdf-forms (create mode)
  useEffect(() => {
    const file = files[0];
    const shouldRenderEdit = slug === 'edit-pdf' && file;
    const shouldRenderForm = slug === 'pdf-forms' && formMode === 'create' && file;
    if (!shouldRenderEdit && !shouldRenderForm) return;

    let cancelled = false;
    setPageRendering(true);
    (async () => {
      try {
        const buf = await file.arrayBuffer();
        const pdfDoc = await loadPdfJsDocument(buf);
        try {
          const safePage = Math.max(1, Math.min(pdfDoc.numPages, currentPage));
          const rendered = await renderPageToCanvas(
            pdfDoc,
            safePage,
            slug === 'edit-pdf' ? zoom : 1.25
          );
          if (cancelled) {
            releaseCanvas(rendered);
            return;
          }
          const targetCanvas = slug === 'edit-pdf' ? bgCanvasRef.current : formCanvasRef.current;
          if (targetCanvas) {
            targetCanvas.width = rendered.width;
            targetCanvas.height = rendered.height;
            const ctx = targetCanvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
              ctx.drawImage(rendered, 0, 0);
            }
          }
          if (slug === 'edit-pdf' && overlayCanvasRef.current) {
            overlayCanvasRef.current.width = rendered.width;
            overlayCanvasRef.current.height = rendered.height;
          }
          releaseCanvas(rendered);
        } finally {
          await destroyPdfJsDocument(pdfDoc);
        }
      } catch {
        if (!cancelled) setError(x.errPdfRead);
      } finally {
        if (!cancelled) setPageRendering(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files, slug, currentPage, zoom, formMode, x.errPdfRead]);

  // Redraw annotations on overlayCanvasRef
  const drawOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const w = canvas.width;
    const h = canvas.height;

    const list = annotations.filter((a) => a.page === currentPage);
    if (draftOverlay && draftOverlay.page === currentPage) {
      list.push(draftOverlay);
    }

    for (const ann of list) {
      ctx.save();
      const px1 = ann.x1 * w;
      const py1 = ann.y1 * h;
      const px2 = ann.x2 * w;
      const py2 = ann.y2 * h;
      const lw = Math.max(1.5, ann.strokeWidth * zoom);

      if (ann.type === 'highlight') {
        ctx.fillStyle = ann.color;
        ctx.globalAlpha = 0.34;
        ctx.fillRect(Math.min(px1, px2), Math.min(py1, py2), Math.abs(px2 - px1), Math.abs(py2 - py1));
      } else if (ann.type === 'whiteout') {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        const rx = Math.min(px1, px2);
        const ry = Math.min(py1, py2);
        const rw = Math.abs(px2 - px1);
        const rh = Math.abs(py2 - py1);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
      } else if (ann.type === 'rect') {
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = lw;
        ctx.strokeRect(Math.min(px1, px2), Math.min(py1, py2), Math.abs(px2 - px1), Math.abs(py2 - py1));
      } else if (ann.type === 'circle') {
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = lw;
        const cx = (px1 + px2) / 2;
        const cy = (py1 + py2) / 2;
        const rx = Math.max(2, Math.abs(px2 - px1) / 2);
        const ry = Math.max(2, Math.abs(py2 - py1) / 2);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ann.type === 'line') {
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px1, py1);
        ctx.lineTo(px2, py2);
        ctx.stroke();
      } else if (ann.type === 'draw' && ann.points && ann.points.length > 1) {
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(ann.points[0].x * w, ann.points[0].y * h);
        for (let i = 1; i < ann.points.length; i++) {
          ctx.lineTo(ann.points[i].x * w, ann.points[i].y * h);
        }
        ctx.stroke();
      } else if (ann.type === 'text' && ann.text) {
        const fs = Math.max(12, (ann.fontSize || 20) * zoom);
        ctx.font = `${ann.bold ? 'bold ' : ''}${fs}px Amiri, Cairo, system-ui, sans-serif`;
        ctx.fillStyle = ann.color;
        ctx.textBaseline = 'top';
        const isRtlText = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(ann.text);
        ctx.direction = isRtlText ? 'rtl' : 'ltr';
        ctx.textAlign = isRtlText ? 'right' : 'left';
        const lines = ann.text.split('\n');
        lines.forEach((line, idx) => {
          ctx.fillText(line, px1, py1 + idx * fs * 1.4);
        });
      } else if (ann.type === 'image' && ann.imageUrl) {
        const boxW = Math.max(24, Math.abs(px2 - px1));
        const boxH = Math.max(24, Math.abs(py2 - py1));
        ctx.strokeStyle = '#0f766e';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px1, py1, boxW, boxH);
        const imgEl = new Image();
        imgEl.src = ann.imageUrl;
        if (imgEl.complete) {
          ctx.drawImage(imgEl, px1, py1, boxW, boxH);
        } else {
          imgEl.onload = () => drawOverlay();
        }
      }

      if (selectedId === ann.id) {
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 2;
        const box = getAnnotationBounds(ann);
        ctx.strokeRect(box.minX * w - 4, box.minY * h - 4, (box.maxX - box.minX) * w + 8, (box.maxY - box.minY) * h + 8);
      }
      ctx.restore();
    }
  }, [annotations, currentPage, draftOverlay, selectedId, zoom]);

  useEffect(() => {
    if (slug === 'edit-pdf') drawOverlay();
  }, [slug, drawOverlay, pageRendering]);

  function getAnnotationBounds(ann: BaseAnnotation) {
    if (ann.type === 'draw' && ann.points && ann.points.length > 0) {
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (const pt of ann.points) {
        minX = Math.min(minX, pt.x);
        minY = Math.min(minY, pt.y);
        maxX = Math.max(maxX, pt.x);
        maxY = Math.max(maxY, pt.y);
      }
      return { minX, minY, maxX, maxY };
    }
    if (ann.type === 'text') {
      return {
        minX: Math.max(0, ann.x1 - 0.14),
        minY: ann.y1,
        maxX: Math.min(1, ann.x1 + 0.18),
        maxY: Math.min(1, ann.y1 + 0.06),
      };
    }
    return {
      minX: Math.min(ann.x1, ann.x2),
      minY: Math.min(ann.y1, ann.y2),
      maxX: Math.max(ann.x1, ann.x2),
      maxY: Math.max(ann.y1, ann.y2),
    };
  }

  const pushAnnotations = (next: BaseAnnotation[]) => {
    setHistoryPast((prev) => [...prev.slice(-24), annotations]);
    setHistoryFuture([]);
    setAnnotations(next);
  };

  const handleUndo = () => {
    if (historyPast.length === 0) return;
    const prev = historyPast[historyPast.length - 1];
    setHistoryFuture((fList) => [annotations, ...fList]);
    setHistoryPast((pList) => pList.slice(0, -1));
    setAnnotations(prev);
    setSelectedId(null);
  };

  const handleRedo = () => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryPast((pList) => [...pList, annotations]);
    setHistoryFuture((fList) => fList.slice(1));
    setAnnotations(next);
    setSelectedId(null);
  };

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormPoint(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (activeTool === 'select') {
      const hit = [...annotations]
        .reverse()
        .find((a) => {
          if (a.page !== currentPage) return false;
          const b = getAnnotationBounds(a);
          return pt.x >= b.minX - 0.02 && pt.x <= b.maxX + 0.02 && pt.y >= b.minY - 0.02 && pt.y <= b.maxY + 0.02;
        });
      if (hit) {
        setSelectedId(hit.id);
        dragStateRef.current = { mode: 'move', startX: pt.x, startY: pt.y, moveOrig: hit };
      } else {
        setSelectedId(null);
        dragStateRef.current = { mode: null, startX: 0, startY: 0 };
      }
      return;
    }

    if (activeTool === 'text') {
      if (!textDraft.trim()) {
        setError(x.errEnterText);
        return;
      }
      setError('');
      const item: BaseAnnotation = {
        id: uid('txt'),
        page: currentPage,
        type: 'text',
        color: editorColor,
        strokeWidth,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        text: textDraft.trim(),
        fontSize,
        bold: textBold,
      };
      pushAnnotations([...annotations, item]);
      setSelectedId(item.id);
      return;
    }

    if (activeTool === 'image') {
      if (!stampPreview) {
        setError(x.errAddImage);
        return;
      }
      setError('');
      const wNorm = 0.22;
      const hNorm = wNorm / Math.max(0.25, stampPreview.aspect);
      const item: BaseAnnotation = {
        id: uid('img'),
        page: currentPage,
        type: 'image',
        color: editorColor,
        strokeWidth,
        x1: Math.min(0.92, Math.max(0, pt.x - wNorm / 2)),
        y1: Math.min(0.92, Math.max(0, pt.y - hNorm / 2)),
        x2: Math.min(1, pt.x + wNorm / 2),
        y2: Math.min(1, pt.y + hNorm / 2),
        imageUrl: stampPreview.url,
        imageBytes: stampPreview.bytes,
        imageMime: stampPreview.mime,
        imageAspect: stampPreview.aspect,
      };
      pushAnnotations([...annotations, item]);
      setSelectedId(item.id);
      return;
    }

    const baseDraft: BaseAnnotation = {
      id: uid(activeTool),
      page: currentPage,
      type: activeTool,
      color: activeTool === 'highlight' && editorColor === '#0f766e' ? '#facc15' : editorColor,
      strokeWidth,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
      points: activeTool === 'draw' ? [{ x: pt.x, y: pt.y }] : undefined,
    };
    dragStateRef.current = { mode: 'draw', startX: pt.x, startY: pt.y, draftAnn: baseDraft };
    setDraftOverlay(baseDraft);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = dragStateRef.current;
    if (!st.mode) return;
    const pt = getNormPoint(e);

    if (st.mode === 'move' && st.moveOrig) {
      const dx = pt.x - st.startX;
      const dy = pt.y - st.startY;
      const orig = st.moveOrig;
      setAnnotations((prev) =>
        prev.map((a) => {
          if (a.id !== orig.id) return a;
          return {
            ...orig,
            x1: orig.x1 + dx,
            y1: orig.y1 + dy,
            x2: orig.x2 + dx,
            y2: orig.y2 + dy,
            points: orig.points?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
          };
        })
      );
      return;
    }

    if (st.mode === 'draw' && st.draftAnn) {
      const updated: BaseAnnotation =
        st.draftAnn.type === 'draw'
          ? {
              ...st.draftAnn,
              points: [...(st.draftAnn.points || []), { x: pt.x, y: pt.y }],
            }
          : { ...st.draftAnn, x2: pt.x, y2: pt.y };
      st.draftAnn = updated;
      setDraftOverlay(updated);
    }
  };

  const handleCanvasPointerUp = () => {
    const st = dragStateRef.current;
    if (st.mode === 'draw' && st.draftAnn) {
      const d = st.draftAnn;
      const movedEnough =
        d.type === 'draw'
          ? (d.points?.length ?? 0) > 2
          : Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.012;
      if (movedEnough) {
        pushAnnotations([...annotations, d]);
        setSelectedId(d.id);
      }
    } else if (st.mode === 'move' && st.moveOrig) {
      setHistoryPast((prev) => [...prev.slice(-24), annotations]);
    }
    dragStateRef.current = { mode: null, startX: 0, startY: 0 };
    setDraftOverlay(null);
  };

  const handleStampUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        setStampPreview({
          url,
          bytes,
          mime: file.type || 'image/png',
          aspect: img.width / Math.max(1, img.height),
        });
        setActiveTool('image');
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setError(x.errAddImage);
      };
      img.src = url;
    } catch {
      setError(x.errAddImage);
    }
  };

  const runSaveEditedPdf = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    try {
      const srcBytes = await files[0].arrayBuffer();
      const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const total = srcDoc.getPageCount();

      for (let i = 0; i < total; i++) {
        const srcPage = srcDoc.getPage(i);
        const pageNum = i + 1;
        const pageAnns = annotations.filter((a) => a.page === pageNum);
        const rot = ((srcPage.getRotation().angle % 360) + 360) % 360;

        let targetPage;
        if (pageAnns.length > 0 && rot !== 0) {
          const { width: rawW, height: rawH } = srcPage.getSize();
          const visW = rot === 90 || rot === 270 ? rawH : rawW;
          const visH = rot === 90 || rot === 270 ? rawW : rawH;
          const embedded = await outDoc.embedPage(srcPage);
          targetPage = outDoc.addPage([visW, visH]);
          targetPage.drawPage(embedded, { x: 0, y: 0, width: visW, height: visH });
        } else {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          targetPage = outDoc.addPage(copied);
        }

        const { width: pw, height: ph } = targetPage.getSize();

        for (const ann of pageAnns) {
          const [r, g, b] = hexToRgbTuple(ann.color);
          const x1 = ann.x1 * pw;
          const y1 = ph - ann.y1 * ph;
          const x2 = ann.x2 * pw;
          const y2 = ph - ann.y2 * ph;
          const sw = Math.max(1, ann.strokeWidth * 0.85);

          if (ann.type === 'highlight') {
            targetPage.drawRectangle({
              x: Math.min(x1, x2),
              y: Math.min(y1, y2),
              width: Math.max(2, Math.abs(x2 - x1)),
              height: Math.max(2, Math.abs(y2 - y1)),
              color: rgb(r, g, b),
              opacity: 0.34,
            });
          } else if (ann.type === 'whiteout') {
            targetPage.drawRectangle({
              x: Math.min(x1, x2),
              y: Math.min(y1, y2),
              width: Math.max(2, Math.abs(x2 - x1)),
              height: Math.max(2, Math.abs(y2 - y1)),
              color: rgb(1, 1, 1),
            });
          } else if (ann.type === 'rect') {
            targetPage.drawRectangle({
              x: Math.min(x1, x2),
              y: Math.min(y1, y2),
              width: Math.max(2, Math.abs(x2 - x1)),
              height: Math.max(2, Math.abs(y2 - y1)),
              borderColor: rgb(r, g, b),
              borderWidth: sw,
            });
          } else if (ann.type === 'circle') {
            targetPage.drawEllipse({
              x: (x1 + x2) / 2,
              y: (y1 + y2) / 2,
              xScale: Math.max(2, Math.abs(x2 - x1) / 2),
              yScale: Math.max(2, Math.abs(y2 - y1) / 2),
              borderColor: rgb(r, g, b),
              borderWidth: sw,
            });
          } else if (ann.type === 'line') {
            targetPage.drawLine({
              start: { x: x1, y: y1 },
              end: { x: x2, y: y2 },
              thickness: sw,
              color: rgb(r, g, b),
            });
          } else if (ann.type === 'draw' && ann.points && ann.points.length > 1) {
            for (let k = 1; k < ann.points.length; k++) {
              const prev = ann.points[k - 1];
              const curr = ann.points[k];
              targetPage.drawLine({
                start: { x: prev.x * pw, y: ph - prev.y * ph },
                end: { x: curr.x * pw, y: ph - curr.y * ph },
                thickness: sw,
                color: rgb(r, g, b),
              });
            }
          } else if (ann.type === 'text' && ann.text) {
            const rendered = await renderArabicTextToPngBytes({
              text: ann.text,
              fontSize: Math.max(14, (ann.fontSize || 20) * 1.35),
              color: ann.color,
              bold: Boolean(ann.bold),
              paddingX: 8,
              paddingY: 6,
            });
            const img = await outDoc.embedPng(rendered.bytes);
            const drawW = Math.min(pw * 0.88, rendered.width * 0.56);
            const drawH = (drawW / rendered.width) * rendered.height;
            const isRtlText = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(ann.text);
            const drawX = isRtlText ? Math.max(8, x1 - drawW) : Math.min(pw - drawW - 8, x1);
            targetPage.drawImage(img, {
              x: Math.max(4, drawX),
              y: Math.max(4, y1 - drawH),
              width: drawW,
              height: drawH,
            });
          } else if (ann.type === 'image' && ann.imageBytes) {
            const embeddedImg = ann.imageMime?.includes('png')
              ? await outDoc.embedPng(ann.imageBytes)
              : await outDoc.embedJpg(ann.imageBytes);
            const rx = Math.min(x1, x2);
            const ry = Math.min(y1, y2);
            const rw = Math.max(12, Math.abs(x2 - x1));
            const rh = Math.max(12, Math.abs(y2 - y1));
            targetPage.drawImage(embeddedImg, { x: rx, y: ry, width: rw, height: rh });
          }
        }
        setProgress(Math.round(10 + ((i + 1) / total) * 85));
        await yieldToMain();
      }

      const outBytes = await outDoc.save({ useObjectStreams: true });
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-edited.pdf`,
        bytes: outBytes,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: `${annotations.length} ${x.pagesCount}: ${total}`,
      });
      setSuccess(x.processSuccess);
    } catch (e) {
      setError(e instanceof Error ? e.message : x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  // --- pdf-forms handlers ---
  const handleFormCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xNorm = Math.max(0.02, Math.min(0.82, (e.clientX - rect.left) / rect.width));
    const yNorm = Math.max(0.02, Math.min(0.92, (e.clientY - rect.top) / rect.height));
    const baseLabel = newFieldName.trim() || `field_${newFields.length + 1}`;
    const uniqueName = newFields.some((n) => n.name === baseLabel)
      ? `${baseLabel}_${newFields.length + 1}`
      : baseLabel;

    setNewFields((prev) => [
      ...prev,
      {
        id: uid('fld'),
        page: currentPage,
        name: uniqueName,
        kind: newFieldType,
        xNorm,
        yNorm,
        wNorm: newFieldType === 'checkbox' ? 0.04 : 0.28,
        hNorm: newFieldType === 'checkbox' ? 0.032 : 0.042,
        defaultValue: '',
        checked: false,
      },
    ]);
    setNewFieldName(`field_${newFields.length + 2}`);
  };

  const runPdfForms = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(25);
    try {
      const doc = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true });
      const form = doc.getForm();

      // Update existing fields
      for (const item of existingFields) {
        try {
          const fld = form.getField(item.name);
          if (fld instanceof PDFTextField) {
            fld.setText(item.value);
          } else if (fld instanceof PDFCheckBox) {
            if (item.checked) fld.check();
            else fld.uncheck();
          } else if (fld instanceof PDFDropdown && item.value) {
            fld.select(item.value);
          } else if (fld instanceof PDFRadioGroup && item.value) {
            fld.select(item.value);
          } else if (fld instanceof PDFOptionList && item.value) {
            fld.select(item.value);
          }
        } catch {
          // ignore individual field write issue
        }
      }

      // Add newly created fields
      for (const nf of newFields) {
        const page = doc.getPage(Math.max(0, Math.min(doc.getPageCount() - 1, nf.page - 1)));
        const { width: pw, height: ph } = page.getSize();
        const fx = nf.xNorm * pw;
        const fw = nf.wNorm * pw;
        const fh = nf.hNorm * ph;
        const fy = Math.max(8, ph - nf.yNorm * ph - fh);
        const safeName = `${nf.name}_${uid('id').slice(-4)}`;

        if (nf.kind === 'checkbox') {
          const cb = form.createCheckBox(safeName);
          cb.addToPage(page, {
            x: fx,
            y: fy,
            width: Math.max(14, fw),
            height: Math.max(14, fh),
            borderWidth: 1.5,
            borderColor: rgb(0.06, 0.46, 0.43),
            backgroundColor: rgb(0.98, 0.99, 0.99),
          });
          if (nf.checked) cb.check();
        } else {
          const tf = form.createTextField(safeName);
          if (nf.defaultValue) tf.setText(nf.defaultValue);
          tf.addToPage(page, {
            x: fx,
            y: fy,
            width: Math.max(60, fw),
            height: Math.max(20, fh),
            borderWidth: 1,
            borderColor: rgb(0.06, 0.46, 0.43),
            backgroundColor: rgb(0.98, 1, 0.99),
          });
        }
      }

      if (flattenAfterForm) {
        try {
          form.flatten();
        } catch {
          // continue saving if PDF uses non-standard widget streams
        }
      }

      setProgress(90);
      const outBytes = await doc.save({ useObjectStreams: true });
      setProgress(100);
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-form.pdf`,
        bytes: outBytes,
        mime: 'application/pdf',
        originalSize: files[0].size,
      });
      setSuccess(x.processSuccess);
    } catch (e) {
      setError(e instanceof Error ? e.message : x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  // --- flatten-pdf handler ---
  const runFlattenPdf = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(10);
    try {
      const origBuf = await files[0].arrayBuffer();

      if (flattenMode === 'fields') {
        const doc = await PDFDocument.load(origBuf, { ignoreEncryption: true });
        try {
          doc.getForm().flatten();
        } catch {
          // document may have no AcroForm
        }
        try {
          doc.catalog.delete(PDFName.of('AcroForm'));
          doc.catalog.delete(PDFName.of('OpenAction'));
        } catch {
          // ignore
        }
        setProgress(90);
        const out = await doc.save({ useObjectStreams: true });
        setProgress(100);
        onPreview({
          kind: 'pdf',
          filename: `${baseName(files[0].name)}-flattened.pdf`,
          bytes: out,
          mime: 'application/pdf',
          originalSize: files[0].size,
        });
        setSuccess(x.processSuccess);
        return;
      }

      // Full visual flatten
      const pdfJsDoc = await loadPdfJsDocument(origBuf);
      try {
        const outDoc = await PDFDocument.create();
        const count = pdfJsDoc.numPages;
        const flatScale = getAdaptiveRenderScale(count, 2.3);
        for (let i = 1; i <= count; i++) {
          const origPage = await pdfJsDoc.getPage(i);
          const vp = origPage.getViewport({ scale: 1 });
          const canvas = await renderPageToCanvas(pdfJsDoc, i, flatScale);
          const jpg = await canvasToBytes(canvas, 'image/jpeg', 0.9);
          releaseCanvas(canvas);
          const img = await outDoc.embedJpg(jpg);
          const page = outDoc.addPage([vp.width, vp.height]);
          page.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
          setProgress(Math.round(15 + (i / count) * 80));
          await yieldToMain();
        }
        const out = await outDoc.save({ useObjectStreams: true });
        setProgress(100);
        onPreview({
          kind: 'pdf',
          filename: `${baseName(files[0].name)}-flattened.pdf`,
          bytes: out,
          mime: 'application/pdf',
          originalSize: files[0].size,
        });
        setSuccess(x.processSuccess);
      } finally {
        await destroyPdfJsDocument(pdfJsDoc);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : x.errPdfRead);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <FileDrop files={files} onFilesChange={setFiles} accept="application/pdf,.pdf" multiple={false} />

      {totalPages > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300 tabular-nums">
          {x.pagesCount}: <span className="font-bold text-[#0f766e] dark:text-[#2dd4bf]">{totalPages}</span>
        </p>
      )}

      {/* === EDIT PDF === */}
      {slug === 'edit-pdf' && files.length > 0 && totalPages > 0 && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
            {[
              { id: 'select' as const, icon: MousePointer, label: f.edToolSelect },
              { id: 'text' as const, icon: Type, label: f.edToolText },
              { id: 'highlight' as const, icon: Highlighter, label: f.edToolHighlight },
              { id: 'draw' as const, icon: PenTool, label: f.edToolDraw },
              { id: 'rect' as const, icon: Square, label: f.edToolRect },
              { id: 'circle' as const, icon: Circle, label: f.edToolCircle },
              { id: 'line' as const, icon: Minus, label: f.edToolLine },
              { id: 'whiteout' as const, icon: Eraser, label: f.edToolWhiteout },
              { id: 'image' as const, icon: ImagePlus, label: f.edToolImage },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTool(item.id)}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Controls row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">{x.colorLabel}</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={editorColor}
                  onChange={(e) => setEditorColor(e.target.value)}
                  className="h-10 w-12 rounded-lg cursor-pointer bg-transparent"
                />
                {['#0f766e', '#0f172a', '#dc2626', '#facc15', '#2563eb'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setEditorColor(c)}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                      editorColor === c ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={c}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                {f.edStrokeWidth}: {strokeWidth}px
              </label>
              <input
                type="range"
                min={1}
                max={14}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                className="w-full accent-[#0f766e]"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                {f.edFontSize}: {fontSize}pt
              </label>
              <input
                type="range"
                min={10}
                max={48}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full accent-[#0f766e]"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                {f.edZoomLabel}: {Math.round(zoom * 100)}%
              </label>
              <select
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="nova-input"
              >
                <option value={0.9}>90%</option>
                <option value={1.25}>125%</option>
                <option value={1.6}>160%</option>
                <option value={2.0}>200%</option>
              </select>
            </div>
          </div>

          {activeTool === 'text' && (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                dir="auto"
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                placeholder={f.edTextPlaceholder}
                className="nova-input flex-1"
              />
              <button
                type="button"
                onClick={() => setTextBold((b) => !b)}
                className={`min-h-[42px] px-4 rounded-xl text-sm font-bold cursor-pointer ${
                  textBold ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                B
              </button>
            </div>
          )}

          {activeTool === 'image' && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="nova-btn-secondary cursor-pointer">
                <ImagePlus className="w-4 h-4" />
                <span>{f.edToolImage}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleStampUpload(e.target.files?.[0])}
                  className="hidden"
                />
              </label>
              {stampPreview && (
                <img src={stampPreview.url} alt="" className="h-10 rounded-lg border border-slate-200 dark:border-slate-700" />
              )}
              <span className="text-xs text-slate-500">{f.edClickToPlaceText}</span>
            </div>
          )}

          {/* Action bar: Page navigation + Undo/Redo/Delete */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                {isRtl ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
              <span className="text-sm font-bold tabular-nums px-2">
                {x.pageLabel} {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                {isRtl ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={historyPast.length === 0}
                onClick={handleUndo}
                className="nova-btn-secondary !min-h-[36px] !px-3 disabled:opacity-40"
              >
                <Undo2 className="w-4 h-4" />
                <span>{f.edUndo}</span>
              </button>
              <button
                type="button"
                disabled={historyFuture.length === 0}
                onClick={handleRedo}
                className="nova-btn-secondary !min-h-[36px] !px-3 disabled:opacity-40"
              >
                <Redo2 className="w-4 h-4" />
                <span>{f.edRedo}</span>
              </button>
              {selectedId && (
                <button
                  type="button"
                  onClick={() => {
                    pushAnnotations(annotations.filter((a) => a.id !== selectedId));
                    setSelectedId(null);
                  }}
                  className="min-h-[36px] px-3 rounded-xl bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  pushAnnotations(annotations.filter((a) => a.page !== currentPage));
                  setSelectedId(null);
                }}
                className="nova-btn-secondary !min-h-[36px] !px-3"
              >
                <span>{f.edClearPage}</span>
              </button>
            </div>
          </div>

          {/* Interactive Editor Canvas Stage */}
          <div className="relative overflow-auto max-h-[680px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-3 flex justify-center">
            <div className="relative inline-block shadow-sm bg-white">
              <canvas ref={bgCanvasRef} className="block max-w-full h-auto" />
              <canvas
                ref={overlayCanvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                className={`absolute inset-0 w-full h-full touch-none ${
                  activeTool === 'select' ? 'cursor-move' : 'cursor-crosshair'
                }`}
              />
              {pageRendering && (
                <div className="absolute inset-0 bg-white/60 dark:bg-slate-900/60 flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0f766e]" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* === PDF FORMS === */}
      {slug === 'pdf-forms' && files.length > 0 && totalPages > 0 && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setFormMode('fill')}
              className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                formMode === 'fill'
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.formModeFill} ({existingFields.length})
            </button>
            <button
              type="button"
              onClick={() => setFormMode('create')}
              className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                formMode === 'create'
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.formModeCreate} ({newFields.length})
            </button>
          </div>

          {formMode === 'fill' && (
            <div className="space-y-3">
              {existingFields.length === 0 ? (
                <p className="text-sm text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl">
                  {f.formNoFieldsFound}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {existingFields.map((fld, idx) => (
                    <div
                      key={`${fld.name}-${idx}`}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1.5"
                    >
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                        {fld.name}
                      </label>
                      {fld.kind === 'checkbox' ? (
                        <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={fld.checked}
                            onChange={(e) =>
                              setExistingFields((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, checked: e.target.checked } : it))
                              )
                            }
                            className="accent-[#0f766e] w-4 h-4"
                          />
                          <span>{fld.checked ? '✓' : '—'}</span>
                        </label>
                      ) : fld.options.length > 0 ? (
                        <select
                          value={fld.value}
                          onChange={(e) =>
                            setExistingFields((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it))
                            )
                          }
                          className="nova-input"
                        >
                          <option value="">—</option>
                          {fld.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          dir="auto"
                          value={fld.value}
                          onChange={(e) =>
                            setExistingFields((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it))
                            )
                          }
                          className="nova-input"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {formMode === 'create' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    {f.formFieldNameLabel}
                  </label>
                  <input
                    type="text"
                    value={newFieldName}
                    onChange={(e) => setNewFieldName(e.target.value)}
                    className="nova-input"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    {f.formModeCreate}
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setNewFieldType('text')}
                      className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        newFieldType === 'text'
                          ? 'bg-[#0f766e] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Type className="w-3.5 h-3.5" />
                      <span>{f.formFieldTypeText}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewFieldType('checkbox')}
                      className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        newFieldType === 'checkbox'
                          ? 'bg-[#0f766e] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>{f.formFieldTypeCheck}</span>
                    </button>
                  </div>
                </div>
                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    {isRtl ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                  </button>
                  <span className="text-sm font-bold tabular-nums pb-2">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    {isRtl ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-500">{f.formClickPageToAdd}</p>

              <div className="relative overflow-auto max-h-[560px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-3 flex justify-center">
                <div className="relative inline-block bg-white shadow-sm">
                  <canvas
                    ref={formCanvasRef}
                    onClick={handleFormCanvasClick}
                    className="block max-w-full h-auto cursor-crosshair"
                  />
                  {newFields
                    .filter((nf) => nf.page === currentPage)
                    .map((nf) => (
                      <div
                        key={nf.id}
                        style={{
                          left: `${nf.xNorm * 100}%`,
                          top: `${nf.yNorm * 100}%`,
                          width: `${nf.wNorm * 100}%`,
                          height: `${nf.hNorm * 100}%`,
                        }}
                        className="absolute border-2 border-[#0f766e] bg-teal-50/75 text-[10px] font-bold text-[#0f766e] flex items-center justify-between px-1 rounded pointer-events-none"
                      >
                        <span className="truncate">{nf.kind === 'checkbox' ? '☑' : nf.name}</span>
                      </div>
                    ))}
                </div>
              </div>

              {newFields.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {newFields.map((nf) => (
                    <div
                      key={nf.id}
                      className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <span className="text-xs font-bold text-[#0f766e] tabular-nums">P{nf.page}</span>
                      <input
                        type="text"
                        value={nf.name}
                        onChange={(e) =>
                          setNewFields((prev) =>
                            prev.map((it) => (it.id === nf.id ? { ...it, name: e.target.value } : it))
                          )
                        }
                        className="nova-input !py-1 !text-xs flex-1"
                      />
                      {nf.kind === 'text' ? (
                        <input
                          type="text"
                          dir="auto"
                          value={nf.defaultValue}
                          placeholder={f.formFieldTypeText}
                          onChange={(e) =>
                            setNewFields((prev) =>
                              prev.map((it) => (it.id === nf.id ? { ...it, defaultValue: e.target.value } : it))
                            )
                          }
                          className="nova-input !py-1 !text-xs flex-1"
                        />
                      ) : (
                        <input
                          type="checkbox"
                          checked={nf.checked}
                          onChange={(e) =>
                            setNewFields((prev) =>
                              prev.map((it) => (it.id === nf.id ? { ...it, checked: e.target.checked } : it))
                            )
                          }
                          className="accent-[#0f766e]"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => setNewFields((prev) => prev.filter((it) => it.id !== nf.id))}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={flattenAfterForm}
              onChange={(e) => setFlattenAfterForm(e.target.checked)}
              className="accent-[#0f766e]"
            />
            <span>{f.formFlattenToggle}</span>
          </label>
        </div>
      )}

      {/* === FLATTEN PDF === */}
      {slug === 'flatten-pdf' && (
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
            {f.flattenModeLabel}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setFlattenMode('fields')}
              className={`p-3.5 rounded-xl border text-start text-sm font-semibold cursor-pointer transition-colors ${
                flattenMode === 'fields'
                  ? 'border-[#0f766e] bg-teal-50/70 dark:bg-teal-950/30 text-[#0f766e] dark:text-[#2dd4bf]'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.flattenFieldsOnly}
            </button>
            <button
              type="button"
              onClick={() => setFlattenMode('visual')}
              className={`p-3.5 rounded-xl border text-start text-sm font-semibold cursor-pointer transition-colors ${
                flattenMode === 'visual'
                  ? 'border-[#0f766e] bg-teal-50/70 dark:bg-teal-950/30 text-[#0f766e] dark:text-[#2dd4bf]'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {f.flattenFullVisual}
            </button>
          </div>
        </div>
      )}

      {loading && <ProgressBar value={progress} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || files.length === 0}
        onClick={() => {
          if (slug === 'edit-pdf') return runSaveEditedPdf();
          if (slug === 'pdf-forms') return runPdfForms();
          if (slug === 'flatten-pdf') return runFlattenPdf();
        }}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : slug === 'flatten-pdf' ? (
          <Layers3 className="w-4 h-4" />
        ) : (
          <Eye className="w-4 h-4" />
        )}
        <span>{slug === 'edit-pdf' ? f.edSavePdf : x.startPreview}</span>
      </button>
    </div>
  );
}

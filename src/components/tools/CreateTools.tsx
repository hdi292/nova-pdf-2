import { useEffect, useRef, useState } from 'react';
import { safeHtml2Canvas } from '@/src/lib/safeHtml2Canvas';
import { jsPDF } from 'jspdf';
import { Eye, Loader2, Plus, Trash2 } from 'lucide-react';
import { StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import { ArabicFixerPanel } from '@/src/components/tools/ArabicFixerPanel';
import {
  canvasToBytes,
  ensureArabicFontLoaded,
  releaseCanvas,
  yieldToMain,
} from '@/src/lib/pdf';

interface CustomSection {
  id: string;
  title: string;
  content: string;
}

export function CreateTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  const { lang, isRtl } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];
  const previewRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [docDir, setDocDir] = useState<'rtl' | 'ltr'>(isRtl ? 'rtl' : 'ltr');

  useEffect(() => {
    setDocDir(isRtl ? 'rtl' : 'ltr');
  }, [isRtl]);

  // Resume Builder state
  const [template, setTemplate] = useState<'modern' | 'classic' | 'sidebar'>('modern');
  const [accent, setAccent] = useState('#0f766e');
  const [fullName, setFullName] = useState('أحمد محمد العلي');
  const [jobTitle, setJobTitle] = useState('مهندس برمجيات متكامل');
  const [email, setEmail] = useState('ahmed@example.com');
  const [phone, setPhone] = useState('+966 50 000 0000');
  const [summary, setSummary] = useState('مطور برمجيات بخبرة تتجاوز 5 سنوات في بناء تطبيقات الويب العربية عالية الأداء وتجارب المستخدم المتجاوبة.');
  const [skills, setSkills] = useState('TypeScript، React، Next.js، Node.js، Tailwind CSS، قواعد البيانات');
  const [experience, setExperience] = useState('مطور واجهات أول — شركة تقنية (2022 - الآن)\nقيادة تطوير منصة خدمات إلكترونية تخدم أكثر من 100 ألف مستخدم شهرياً.');
  const [education, setEducation] = useState('بكالوريوس علوم الحاسب — جامعة الملك سعود (2017 - 2021)');
  const [languages, setLanguages] = useState('العربية (اللغة الأم)، الإنجليزية (متقدم)');
  const [customSections, setCustomSections] = useState<CustomSection[]>([]);
  const [targetPages, setTargetPages] = useState<'1' | '2' | '3' | 'auto'>('1');

  // Smart Report / Ready Templates state
  const [docTemplate, setDocTemplate] = useState<'report' | 'invoice' | 'cover'>('report');
  const [reportTitle, setReportTitle] = useState('التقرير الربع سنوي للأداء');
  const [reportOrg, setReportOrg] = useState('إدارة المشاريع الرقمية');
  const [reportAuthor, setReportAuthor] = useState('فريق الجودة والتخطيط');
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reportSummary, setReportSummary] = useState('يستعرض هذا التقرير أبرز الإنجازات التشغيلية والمؤشرات الرئيسية خلال الفترة الماضية، مع التوصيات للمرحلة المقبلة.');
  const [reportIncludeSig, setReportIncludeSig] = useState(true);
  const [reportRows, setReportRows] = useState<{ item: string; metric: string; status: string }[]>([
    { item: 'معدل إنجاز المهام', metric: '94%', status: 'ممتاز' },
    { item: 'رضا المستفيدين', metric: '4.8 / 5', status: 'مرتفع' },
    { item: 'زمن الاستجابة المتوسط', metric: '1.2 ساعة', status: 'ضمن المستهدف' },
  ]);

  // Invoice template state
  const [invoiceNumber, setInvoiceNumber] = useState('INV-2026-001');
  const [invoiceSeller, setInvoiceSeller] = useState('مؤسسة أفق للحلول الرقمية');
  const [invoiceClient, setInvoiceClient] = useState('شركة الريادة التجارية');
  const [invoiceCurrency, setInvoiceCurrency] = useState('ر.س');
  const [invoiceTaxPct, setInvoiceTaxPct] = useState(15);
  const [invoiceDiscount, setInvoiceDiscount] = useState(0);
  const [invoiceNotes, setInvoiceNotes] = useState('تُدفع الفاتورة خلال 7 أيام عمل من تاريخ الإصدار. شكراً لتعاملكم معنا.');
  const [invoiceItems, setInvoiceItems] = useState<{ desc: string; qty: number; price: number }[]>([
    { desc: 'تصميم وتطوير واجهة مستخدم متجاوبة', qty: 1, price: 2500 },
    { desc: 'تهيئة وتحسين سرعة الأداء', qty: 2, price: 750 },
  ]);

  // Cover page template state
  const [coverBadge, setCoverBadge] = useState('مستند رسمي · الإصدار الأول');
  const [coverOrg, setCoverOrg] = useState('كلية الهندسة وتقنية المعلومات');
  const [coverTitle, setCoverTitle] = useState('دليل التحول الرقمي وحوكمة البيانات');
  const [coverSubtitle, setCoverSubtitle] = useState('دراسة تحليلية وتطبيقية شاملة لمعايير الجودة والابتكار المؤسسي');
  const [coverAuthor, setCoverAuthor] = useState('إعداد: د. سارة خالد المنصور');
  const [coverSupervisor, setCoverSupervisor] = useState('إشراف: أ.د. عبدالله عبدالعزيز');
  const [coverStyle, setCoverStyle] = useState<'framed' | 'ribbon' | 'minimal'>('framed');

  // (arabic-fixer state & effects live inside ArabicFixerPanel)

  const findCleanBreakY = (
    ctx: CanvasRenderingContext2D,
    canvasW: number,
    canvasH: number,
    targetY: number,
    searchUp: number,
    searchDown: number,
    isSidebarTemplate: boolean,
    isRtlLayout: boolean
  ): number => {
    const startY = Math.max(40, Math.floor(targetY - searchUp));
    const endY = Math.min(canvasH - 40, Math.floor(targetY + searchDown));
    if (endY <= startY) return Math.min(Math.max(1, Math.floor(targetY)), canvasH - 1);

    // Sample only the main white content region so colored sidebar panels don't distort blank-row detection
    let sampleX = Math.floor(canvasW * 0.04);
    let sampleW = Math.floor(canvasW * 0.92);
    if (isSidebarTemplate) {
      sampleX = isRtlLayout ? Math.floor(canvasW * 0.03) : Math.floor(canvasW * 0.36);
      sampleW = Math.floor(canvasW * 0.61);
    }

    const img = ctx.getImageData(sampleX, startY, sampleW, endY - startY + 1).data;
    const rowStride = sampleW * 4;
    const stepX = Math.max(1, Math.floor(sampleW / 240));

    let bestY = Math.floor(targetY);
    let bestScore = -1;

    for (let y = startY; y <= endY; y++) {
      const offset = (y - startY) * rowStride;
      let cleanPixels = 0;
      let totalSampled = 0;
      for (let x = 0; x < sampleW; x += stepX) {
        const i = offset + x * 4;
        const r = img[i];
        const g = img[i + 1];
        const b = img[i + 2];
        totalSampled++;
        if (r >= 244 && g >= 244 && b >= 244) cleanPixels++;
      }
      const ratio = totalSampled > 0 ? cleanPixels / totalSampled : 0;
      // Slightly prefer rows closer to targetY when multiple rows are equally blank
      const distPenalty = Math.abs(y - targetY) / Math.max(1, searchUp + searchDown) * 0.04;
      const score = ratio - distPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestY = y;
      }
    }

    return bestY;
  };

  const previewElementPdf = async (filename: string, note: string) => {
    const el = previewRef.current;
    if (!el) return;
    setLoading(true);
    setError('');
    setSuccess('');

    // Render an offscreen clone at true A4 desktop width (794px) so mobile screens
    // produce crisp, balanced print proportions instead of oversized wrapped text.
    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    host.style.width = '794px';
    host.style.backgroundColor = '#ffffff';
    host.style.zIndex = '-1';
    host.style.pointerEvents = 'none';

    try {
      await ensureArabicFontLoaded();
      const clone = el.cloneNode(true) as HTMLElement;
      clone.style.width = '794px';
      clone.style.maxWidth = '794px';
      clone.style.minWidth = '794px';
      clone.style.margin = '0';
      clone.style.borderRadius = '0';
      clone.style.border = 'none';
      clone.style.boxShadow = 'none';
      clone.style.overflow = 'visible';
      clone.style.boxSizing = 'border-box';
      host.appendChild(clone);
      document.body.appendChild(host);

      // Give the browser one frame to settle fonts & layout at 794px
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await yieldToMain();

      const estHeight = Math.max(1, clone.scrollHeight || 1123);
      const safeScale = Math.max(1.5, Math.min(2.2, 11000 / estHeight));
      const canvas = await safeHtml2Canvas(clone, {
        scale: safeScale,
        width: 794,
        windowWidth: 1024,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        onclone: (_clonedDoc, clonedEl) => {
          const parent = clonedEl.parentElement;
          if (parent) {
            parent.style.position = 'static';
            parent.style.left = '0';
            parent.style.top = '0';
            parent.style.zIndex = '0';
          }
        },
      });

      const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
      const pageW = pdf.internal.pageSize.getWidth(); // 210
      const pageH = pdf.internal.pageSize.getHeight(); // 297
      const isSidebar = slug === 'resume-builder' && template === 'sidebar';
      const margin = isSidebar ? 0 : 6;
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;

      const addFittedSlice = async (yStart: number, sliceH: number, isFirstPage: boolean) => {
        const safeH = Math.max(1, Math.min(sliceH, canvas.height - yStart));
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = safeH;
        const pCtx = pageCanvas.getContext('2d')!;
        pCtx.fillStyle = '#ffffff';
        pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pCtx.drawImage(canvas, 0, yStart, canvas.width, safeH, 0, 0, canvas.width, safeH);
        const sliceBytes = await canvasToBytes(pageCanvas, 'image/jpeg', 0.96);
        releaseCanvas(pageCanvas);

        const fitScale = Math.min(availW / canvas.width, availH / safeH);
        const drawW = canvas.width * fitScale;
        const drawH = safeH * fitScale;
        const drawX = (pageW - drawW) / 2;
        const drawY = margin;

        if (!isFirstPage) pdf.addPage();
        pdf.addImage(sliceBytes, 'JPEG', drawX, drawY, drawW, drawH, undefined, 'FAST');
      };

      const fullCtx = canvas.getContext('2d', { willReadFrequently: true });
      let exportedPages = 1;

      if (targetPages === '1') {
        await addFittedSlice(0, canvas.height, true);
        exportedPages = 1;
      } else if (targetPages === '2' || targetPages === '3') {
        const desiredCount = Number(targetPages);
        const breaks: number[] = [0];
        if (fullCtx && canvas.height > desiredCount * 160) {
          for (let k = 1; k < desiredCount; k++) {
            const prevBreak = breaks[breaks.length - 1];
            const rawTarget = Math.floor((canvas.height * k) / desiredCount);
            const band = Math.floor(canvas.height / (desiredCount * 4));
            const cleanY = findCleanBreakY(
              fullCtx,
              canvas.width,
              canvas.height,
              rawTarget,
              Math.min(band, Math.max(40, rawTarget - prevBreak - 80)),
              Math.min(band, Math.max(40, canvas.height - rawTarget - 80)),
              isSidebar,
              docDir === 'rtl'
            );
            breaks.push(Math.max(prevBreak + 40, Math.min(canvas.height - 40, cleanY)));
          }
        } else {
          for (let k = 1; k < desiredCount; k++) {
            breaks.push(Math.floor((canvas.height * k) / desiredCount));
          }
        }
        breaks.push(canvas.height);

        for (let i = 0; i < breaks.length - 1; i++) {
          const y0 = breaks[i];
          const y1 = breaks[i + 1];
          await addFittedSlice(y0, Math.max(1, y1 - y0), i === 0);
          await yieldToMain();
        }
        exportedPages = breaks.length - 1;
      } else {
        // Automatic A4 pagination with smart blank-row break scanning so no line is cut in half
        const pxPerMm = canvas.width / availW;
        const maxSlicePx = Math.max(200, Math.floor(availH * pxPerMm));
        let yOffset = 0;
        let pageIdx = 0;

        while (yOffset < canvas.height) {
          const remaining = canvas.height - yOffset;
          if (remaining <= maxSlicePx) {
            await addFittedSlice(yOffset, remaining, pageIdx === 0);
            pageIdx += 1;
            break;
          }
          const rawBreak = yOffset + maxSlicePx;
          const cleanBreak = fullCtx
            ? findCleanBreakY(
                fullCtx,
                canvas.width,
                canvas.height,
                rawBreak,
                Math.floor(maxSlicePx * 0.22),
                0,
                isSidebar,
                docDir === 'rtl'
              )
            : rawBreak;
          const safeBreak = cleanBreak > yOffset + 80 ? cleanBreak : rawBreak;
          await addFittedSlice(yOffset, safeBreak - yOffset, pageIdx === 0);
          yOffset = safeBreak;
          pageIdx += 1;
          await yieldToMain();
        }
        exportedPages = Math.max(1, pageIdx);
      }

      releaseCanvas(canvas);
      const pageLabel =
        exportedPages === 1
          ? 'صفحة واحدة'
          : exportedPages === 2
          ? 'صفحتين'
          : `${exportedPages} صفحات`;

      onPreview({
        kind: 'pdf',
        filename,
        bytes: new Uint8Array(pdf.output('arraybuffer')),
        mime: 'application/pdf',
        summaryNote: `${note} (${pageLabel})`,
      });
      setSuccess(`تم تجهيز ملف PDF في ${pageLabel} — راجعه بالأسفل قبل التحميل أو غيّر عدد الصفحات وأعد الإنشاء.`);
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      setError(detail ? `تعذر تصدير المستند إلى PDF: ${detail}` : 'تعذر تصدير المستند إلى PDF.');
    } finally {
      if (host.parentNode) host.parentNode.removeChild(host);
      setLoading(false);
    }
  };

  const renderPageCountSelector = () => {
    const options: { value: '1' | '2' | '3' | 'auto'; label: string }[] = [
      { value: '1', label: 'صفحة واحدة' },
      { value: '2', label: 'صفحتان' },
      { value: '3', label: '3 صفحات' },
      { value: 'auto', label: 'تلقائي' },
    ];
    const hint =
      targetPages === '1'
        ? 'يضبط كامل المحتوى في صفحة A4 واحدة واضحة بدون قص أي سطر.'
        : targetPages === 'auto'
        ? 'يقسّم المحتوى تلقائياً بين الفواصل الفارغة بدون قطع السطور.'
        : `يوزّع المحتوى بالتوازن على ${targetPages === '2' ? 'صفحتين' : '3 صفحات'} A4 عند أقرب فاصل فارغ.`;

    return (
      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-200">عدد صفحات PDF</span>
          <div className="flex flex-wrap gap-1.5">
            {options.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTargetPages(opt.value)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  targetPages === opt.value
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">{hint}</p>
      </div>
    );
  };

  if (slug === 'arabic-fixer') {
    return <ArabicFixerPanel onPreview={onPreview} />;
  }

  if (slug === 'smart-report') {
    const isRtlPreview = docDir === 'rtl';
    const isAr = lang === 'ar';
    const invoiceSubtotal = invoiceItems.reduce(
      (sum, row) => sum + Math.max(0, Number(row.qty) || 0) * Math.max(0, Number(row.price) || 0),
      0
    );
    const invoiceAfterDiscount = Math.max(0, invoiceSubtotal - Math.max(0, Number(invoiceDiscount) || 0));
    const invoiceTaxAmount = (invoiceAfterDiscount * Math.max(0, Number(invoiceTaxPct) || 0)) / 100;
    const invoiceGrandTotal = invoiceAfterDiscount + invoiceTaxAmount;

    const exportFileName =
      docTemplate === 'invoice'
        ? `nova-invoice-${invoiceNumber.trim() || '001'}.pdf`
        : docTemplate === 'cover'
        ? 'nova-cover-page.pdf'
        : 'nova-smart-report.pdf';
    const exportNote =
      docTemplate === 'invoice'
        ? 'فاتورة PDF جاهزة'
        : docTemplate === 'cover'
        ? 'صفحة غلاف احترافية'
        : 'تقرير عربي رسمي';

    return (
      <div className="space-y-6">
        {/* Template Switcher */}
        <div className="space-y-2">
          <p className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
            {isAr ? 'اختر القالب الجاهز:' : 'Choose ready template:'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
            {[
              { id: 'report', label: isAr ? 'تقرير تنفيذي رسمي' : 'Executive Report' },
              { id: 'invoice', label: isAr ? 'فاتورة / عرض سعر مبسطة' : 'Simple Invoice / Quote' },
              { id: 'cover', label: isAr ? 'صفحة غلاف احترافية' : 'Professional Cover Page' },
            ].map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setDocTemplate(tpl.id as typeof docTemplate)}
                className={`min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
                  docTemplate === tpl.id
                    ? 'bg-[#0f766e] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setDocDir('rtl')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    docDir === 'rtl' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {f.dirRtl}
                </button>
                <button
                  type="button"
                  onClick={() => setDocDir('ltr')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    docDir === 'ltr' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {f.dirLtr}
                </button>
              </div>
              <div className="flex items-center gap-3">
                {docTemplate === 'report' && (
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input type="checkbox" checked={reportIncludeSig} onChange={(e) => setReportIncludeSig(e.target.checked)} className="accent-[#0f766e]" />
                    <span>{f.reportIncludeSig}</span>
                  </label>
                )}
                <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} aria-label="لون القالب" className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 cursor-pointer" />
              </div>
            </div>

            {docTemplate === 'report' && (
              <>
                <input value={reportTitle} onChange={(e) => setReportTitle(e.target.value)} placeholder="عنوان التقرير" className="nova-input font-bold" />
                <div className="grid grid-cols-2 gap-3">
                  <input value={reportOrg} onChange={(e) => setReportOrg(e.target.value)} placeholder="الجهة" className="nova-input" />
                  <input value={reportAuthor} onChange={(e) => setReportAuthor(e.target.value)} placeholder="المعدّ" className="nova-input" />
                </div>
                <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="nova-input tabular-nums" />
                <textarea rows={4} value={reportSummary} onChange={(e) => setReportSummary(e.target.value)} placeholder="الملخص التنفيذي" className="nova-input resize-y" />

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold">بنود وجدول المؤشرات</p>
                    <button type="button" onClick={() => setReportRows((r) => [...r, { item: 'بند جديد', metric: '—', status: 'قيد المتابعة' }])} className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer">
                      + إضافة صف
                    </button>
                  </div>
                  {reportRows.map((row, i) => (
                    <div key={i} className="grid grid-cols-3 gap-2">
                      <input value={row.item} onChange={(e) => setReportRows((rs) => rs.map((x, idx) => (idx === i ? { ...x, item: e.target.value } : x)))} className="nova-input text-xs" />
                      <input value={row.metric} onChange={(e) => setReportRows((rs) => rs.map((x, idx) => (idx === i ? { ...x, metric: e.target.value } : x)))} className="nova-input text-xs" />
                      <div className="flex gap-1">
                        <input value={row.status} onChange={(e) => setReportRows((rs) => rs.map((x, idx) => (idx === i ? { ...x, status: e.target.value } : x)))} className="nova-input text-xs" />
                        <button type="button" onClick={() => setReportRows((rs) => rs.filter((_, idx) => idx !== i))} className="text-rose-600 px-1 cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {docTemplate === 'invoice' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="رقم الفاتورة" className="nova-input font-bold tabular-nums" />
                  <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="nova-input tabular-nums" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input value={invoiceSeller} onChange={(e) => setInvoiceSeller(e.target.value)} placeholder="اسم المورد / المؤسسة" className="nova-input" />
                  <input value={invoiceClient} onChange={(e) => setInvoiceClient(e.target.value)} placeholder="اسم العميل / المستفيد" className="nova-input" />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">العملة</label>
                    <input value={invoiceCurrency} onChange={(e) => setInvoiceCurrency(e.target.value)} className="nova-input text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">الضريبة %</label>
                    <input type="number" min={0} max={100} value={invoiceTaxPct} onChange={(e) => setInvoiceTaxPct(Number(e.target.value))} className="nova-input text-xs tabular-nums" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">الخصم</label>
                    <input type="number" min={0} value={invoiceDiscount} onChange={(e) => setInvoiceDiscount(Number(e.target.value))} className="nova-input text-xs tabular-nums" />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold">بنود الفاتورة</p>
                    <button
                      type="button"
                      onClick={() => setInvoiceItems((items) => [...items, { desc: 'خدمة جديدة', qty: 1, price: 500 }])}
                      className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer"
                    >
                      + إضافة بند
                    </button>
                  </div>
                  {invoiceItems.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        value={it.desc}
                        onChange={(e) => setInvoiceItems((list) => list.map((row, k) => (k === idx ? { ...row, desc: e.target.value } : row)))}
                        placeholder="الوصف"
                        className="nova-input text-xs col-span-6"
                      />
                      <input
                        type="number"
                        min={1}
                        value={it.qty}
                        onChange={(e) => setInvoiceItems((list) => list.map((row, k) => (k === idx ? { ...row, qty: Number(e.target.value) } : row)))}
                        placeholder="الكمية"
                        className="nova-input text-xs col-span-2 tabular-nums"
                      />
                      <input
                        type="number"
                        min={0}
                        value={it.price}
                        onChange={(e) => setInvoiceItems((list) => list.map((row, k) => (k === idx ? { ...row, price: Number(e.target.value) } : row)))}
                        placeholder="السعر"
                        className="nova-input text-xs col-span-3 tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setInvoiceItems((list) => list.filter((_, k) => k !== idx))}
                        className="text-rose-600 col-span-1 flex justify-center cursor-pointer"
                        aria-label="حذف البند"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
                <textarea rows={2} value={invoiceNotes} onChange={(e) => setInvoiceNotes(e.target.value)} placeholder="ملاحظات وشروط الدفع" className="nova-input resize-y text-xs" />
              </>
            )}

            {docTemplate === 'cover' && (
              <>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'framed', label: 'إطار كلاسيكي' },
                    { id: 'ribbon', label: 'شريط جانبي' },
                    { id: 'minimal', label: 'حديث مبسط' },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setCoverStyle(st.id as typeof coverStyle)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                        coverStyle === st.id
                          ? 'bg-[#0f766e] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
                <input value={coverOrg} onChange={(e) => setCoverOrg(e.target.value)} placeholder="اسم المؤسسة أو الجامعة" className="nova-input" />
                <input value={coverBadge} onChange={(e) => setCoverBadge(e.target.value)} placeholder="تصنيف أو شارة الغلاف" className="nova-input text-xs" />
                <input value={coverTitle} onChange={(e) => setCoverTitle(e.target.value)} placeholder="العنوان الرئيسي للغلاف" className="nova-input font-bold" />
                <textarea rows={2} value={coverSubtitle} onChange={(e) => setCoverSubtitle(e.target.value)} placeholder="العنوان الفرعي" className="nova-input resize-y" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input value={coverAuthor} onChange={(e) => setCoverAuthor(e.target.value)} placeholder="إعداد / المؤلف" className="nova-input" />
                  <input value={coverSupervisor} onChange={(e) => setCoverSupervisor(e.target.value)} placeholder="الإشراف / القسم" className="nova-input" />
                </div>
                <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="nova-input tabular-nums" />
              </>
            )}

            {docTemplate !== 'cover' && renderPageCountSelector()}

            <button
              type="button"
              disabled={loading}
              onClick={() => previewElementPdf(exportFileName, exportNote)}
              className="nova-btn-primary w-full"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
              <span>
                {docTemplate === 'invoice'
                  ? 'إنشاء ومعاينة الفاتورة PDF'
                  : docTemplate === 'cover'
                  ? 'إنشاء ومعاينة صفحة الغلاف PDF'
                  : 'إنشاء ومعاينة التقرير PDF'}
              </span>
            </button>
            <StatusAlert error={error} success={success} />
          </div>

          <div
            ref={previewRef}
            dir={docDir}
            className="bg-white text-slate-900 rounded-xl border border-slate-200 p-8 shadow-sm space-y-6"
            style={{ fontFamily: 'Cairo, Amiri, system-ui, sans-serif' }}
          >
            {docTemplate === 'report' && (
              <>
                <div className="pb-5 border-b-2" style={{ borderColor: accent }}>
                  <p className="text-xs font-semibold text-slate-500">{reportOrg} · {reportDate}</p>
                  <h2 className="text-2xl font-extrabold mt-1 font-amiri leading-[1.55] pb-0.5" style={{ color: accent }}>{reportTitle}</h2>
                  <p className="text-xs text-slate-600 mt-1">{isRtlPreview ? 'إعداد:' : 'Prepared by:'} {reportAuthor}</p>
                </div>
                <div>
                  <h3 className="text-sm font-bold mb-2" style={{ color: accent }}>{isRtlPreview ? 'الملخص التنفيذي' : 'Executive Summary'}</h3>
                  <p className="text-sm leading-7 text-slate-700">{reportSummary}</p>
                </div>
                <table className={`w-full text-sm border-collapse ${isRtlPreview ? 'text-right' : 'text-left'}`}>
                  <thead>
                    <tr className="text-white" style={{ backgroundColor: accent }}>
                      <th className="p-2.5">{isRtlPreview ? 'البند' : 'Item'}</th>
                      <th className="p-2.5">{isRtlPreview ? 'القيمة' : 'Metric'}</th>
                      <th className="p-2.5">{isRtlPreview ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportRows.map((r, i) => (
                      <tr key={i} className="border-b border-slate-200">
                        <td className="p-2.5 font-medium">{r.item}</td>
                        <td className="p-2.5 tabular-nums">{r.metric}</td>
                        <td className="p-2.5">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {reportIncludeSig && (
                  <div className="pt-6 mt-6 border-t border-slate-200 grid grid-cols-2 gap-6 text-xs text-slate-600">
                    <div>
                      <p className="font-bold text-slate-800">{isRtlPreview ? 'المُعدّ:' : 'Author:'} {reportAuthor}</p>
                      <div className="mt-6 border-b border-dashed border-slate-300 w-40" />
                    </div>
                    <div>
                      <p className="font-bold text-slate-800">{isRtlPreview ? 'الاعتماد والتوقيع:' : 'Approved by:'}</p>
                      <div className="mt-6 border-b border-dashed border-slate-300 w-40" />
                    </div>
                  </div>
                )}
              </>
            )}

            {docTemplate === 'invoice' && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b-2" style={{ borderColor: accent }}>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {isRtlPreview ? 'فاتورة / عرض سعر' : 'INVOICE / QUOTE'}
                    </p>
                    <h2 className="text-2xl font-black mt-1" style={{ color: accent }}>{invoiceSeller}</h2>
                  </div>
                  <div className="text-xs space-y-1 text-slate-600">
                    <p className="font-bold text-slate-900 tabular-nums">#{invoiceNumber}</p>
                    <p className="tabular-nums">{isRtlPreview ? 'التاريخ:' : 'Date:'} {reportDate}</p>
                    <p className="font-semibold text-slate-800">
                      {isRtlPreview ? 'العميل:' : 'Bill to:'} {invoiceClient}
                    </p>
                  </div>
                </div>

                <table className={`w-full text-sm border-collapse ${isRtlPreview ? 'text-right' : 'text-left'}`}>
                  <thead>
                    <tr className="text-white" style={{ backgroundColor: accent }}>
                      <th className="p-2.5">{isRtlPreview ? 'البند / الخدمة' : 'Description'}</th>
                      <th className="p-2.5">{isRtlPreview ? 'الكمية' : 'Qty'}</th>
                      <th className="p-2.5">{isRtlPreview ? 'السعر' : 'Unit'}</th>
                      <th className="p-2.5">{isRtlPreview ? 'الإجمالي' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceItems.map((it, idx) => {
                      const lineTotal = (Number(it.qty) || 0) * (Number(it.price) || 0);
                      return (
                        <tr key={idx} className="border-b border-slate-200">
                          <td className="p-2.5 font-medium">{it.desc}</td>
                          <td className="p-2.5 tabular-nums">{it.qty}</td>
                          <td className="p-2.5 tabular-nums">{it.price.toLocaleString()} {invoiceCurrency}</td>
                          <td className="p-2.5 font-bold tabular-nums">{lineTotal.toLocaleString()} {invoiceCurrency}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                <div className="flex justify-end">
                  <div className="w-full sm:w-64 space-y-1.5 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <div className="flex justify-between">
                      <span className="text-slate-600">{isRtlPreview ? 'المجموع الفرعي:' : 'Subtotal:'}</span>
                      <span className="font-bold tabular-nums">{invoiceSubtotal.toLocaleString()} {invoiceCurrency}</span>
                    </div>
                    {invoiceDiscount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">{isRtlPreview ? 'الخصم:' : 'Discount:'}</span>
                        <span className="font-bold tabular-nums">-{invoiceDiscount.toLocaleString()} {invoiceCurrency}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-600">{isRtlPreview ? `الضريبة (${invoiceTaxPct}%):` : `Tax (${invoiceTaxPct}%):`}</span>
                      <span className="font-bold tabular-nums">{invoiceTaxAmount.toLocaleString()} {invoiceCurrency}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-300 text-sm font-black" style={{ color: accent }}>
                      <span>{isRtlPreview ? 'الإجمالي المستحق:' : 'Grand Total:'}</span>
                      <span className="tabular-nums">{invoiceGrandTotal.toLocaleString()} {invoiceCurrency}</span>
                    </div>
                  </div>
                </div>

                {invoiceNotes.trim() && (
                  <p className="text-xs leading-6 text-slate-600 pt-3 border-t border-slate-200">{invoiceNotes}</p>
                )}
              </>
            )}

            {docTemplate === 'cover' && (
              <div
                className={`min-h-[420px] flex flex-col justify-between p-6 ${
                  coverStyle === 'framed'
                    ? 'border-4 rounded-lg'
                    : coverStyle === 'ribbon'
                    ? 'border-s-8'
                    : 'border-t-4'
                }`}
                style={{ borderColor: accent }}
              >
                <div className="space-y-2 text-center">
                  <p className="text-xs font-extrabold tracking-wide text-slate-500">{coverOrg}</p>
                  {coverBadge.trim() && (
                    <span
                      className="inline-block px-3 py-1 rounded-full text-[11px] font-bold text-white"
                      style={{ backgroundColor: accent }}
                    >
                      {coverBadge}
                    </span>
                  )}
                </div>

                <div className="py-10 text-center space-y-3">
                  <h2 className="text-3xl font-black font-amiri leading-[1.45]" style={{ color: accent }}>
                    {coverTitle}
                  </h2>
                  {coverSubtitle.trim() && (
                    <p className="text-sm text-slate-600 leading-relaxed max-w-md mx-auto">
                      {coverSubtitle}
                    </p>
                  )}
                </div>

                <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
                  <div className="space-y-0.5">
                    <p className="font-bold">{coverAuthor}</p>
                    {coverSupervisor.trim() && <p className="text-slate-500">{coverSupervisor}</p>}
                  </div>
                  <p className="font-bold tabular-nums text-slate-500">{reportDate}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const isRtlCv = docDir === 'rtl';
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'modern', label: 'عصري' },
            { id: 'classic', label: 'كلاسيكي' },
            { id: 'sidebar', label: 'عمود جانبي' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTemplate(t.id as typeof template)}
              className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${template === t.id ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}
            >
              قالب {t.label}
            </button>
          ))}
          <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} aria-label="لون الهوية" className="w-10 h-10 rounded-lg cursor-pointer" />
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setDocDir('rtl')}
              className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold cursor-pointer ${
                docDir === 'rtl' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              RTL
            </button>
            <button
              type="button"
              onClick={() => setDocDir('ltr')}
              className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold cursor-pointer ${
                docDir === 'ltr' ? 'bg-[#0f766e] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              LTR
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="الاسم الكامل" className="nova-input font-bold" />
          <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="المسمى الوظيفي" className="nova-input" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="البريد الإلكتروني" className="nova-input" />
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم الهاتف" className="nova-input" />
        </div>
        <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="نبذة مهنية" className="nova-input resize-y" />
        <textarea rows={2} value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="المهارات" className="nova-input resize-y" />
        <textarea rows={3} value={experience} onChange={(e) => setExperience(e.target.value)} placeholder="الخبرات العملية" className="nova-input resize-y" />
        <textarea rows={2} value={education} onChange={(e) => setEducation(e.target.value)} placeholder="التعليم والمؤهلات" className="nova-input resize-y" />
        <input value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="اللغات" className="nova-input" />

        {customSections.map((sec) => (
          <div key={sec.id} className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex gap-2">
              <input value={sec.title} onChange={(e) => setCustomSections((list) => list.map((x) => (x.id === sec.id ? { ...x, title: e.target.value } : x)))} placeholder="عنوان القسم المخصص" className="nova-input font-semibold" />
              <button type="button" onClick={() => setCustomSections((list) => list.filter((x) => x.id !== sec.id))} className="text-rose-600 px-2 cursor-pointer">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <textarea rows={2} value={sec.content} onChange={(e) => setCustomSections((list) => list.map((x) => (x.id === sec.id ? { ...x, content: e.target.value } : x)))} placeholder="محتوى القسم..." className="nova-input resize-y" />
          </div>
        ))}

        {renderPageCountSelector()}

        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => setCustomSections((p) => [...p, { id: crypto.randomUUID(), title: 'الشهادات والدورات', content: '' }])} className="nova-btn-secondary">
            <Plus className="w-4 h-4" />
            <span>إضافة قسم مخصص</span>
          </button>
          <button type="button" disabled={loading} onClick={() => previewElementPdf(`cv-${fullName.trim() || 'nova'}.pdf`, 'سيرة ذاتية PDF')} className="nova-btn-primary">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
            <span>معاينة PDF قبل التحميل</span>
          </button>
        </div>
        <StatusAlert error={error} success={success} />
      </div>

      <div
        ref={previewRef}
        dir={docDir}
        className={`bg-white text-slate-900 rounded-xl border border-slate-200 overflow-hidden shadow-sm ${
          template === 'sidebar' ? 'grid grid-cols-3' : 'p-8 space-y-5'
        }`}
      >
        {template === 'sidebar' ? (
          <>
            <div className="col-span-1 p-5 text-white space-y-4" style={{ backgroundColor: accent }}>
              <div>
                <h2 className="text-xl font-extrabold font-amiri leading-[1.55] pb-1">{fullName}</h2>
                <p className="text-xs opacity-90 mt-1.5 leading-relaxed">{jobTitle}</p>
              </div>
              <div className="text-xs space-y-1 opacity-95">
                <p>{email}</p>
                <p dir="ltr" className={isRtlCv ? 'text-right' : 'text-left'}>{phone}</p>
              </div>
              <div>
                <h3 className="text-xs font-bold border-b border-white/30 pb-1 mb-1.5">{isRtlCv ? 'المهارات' : 'Skills'}</h3>
                <p className="text-xs leading-6">{skills}</p>
              </div>
              <div>
                <h3 className="text-xs font-bold border-b border-white/30 pb-1 mb-1.5">{isRtlCv ? 'اللغات' : 'Languages'}</h3>
                <p className="text-xs leading-6">{languages}</p>
              </div>
            </div>
            <div className="col-span-2 p-6 space-y-4 text-sm">
              <CvSection title={isRtlCv ? 'النبذة المهنية' : 'Profile'} accent={accent} body={summary} />
              <CvSection title={isRtlCv ? 'الخبرات العملية' : 'Experience'} accent={accent} body={experience} />
              <CvSection title={isRtlCv ? 'التعليم' : 'Education'} accent={accent} body={education} />
              {customSections.map((s) => (
                <CvSection key={s.id} title={s.title} accent={accent} body={s.content} />
              ))}
            </div>
          </>
        ) : (
          <>
            <div className={template === 'classic' ? 'text-center pb-4 border-b border-slate-300' : 'pb-4 border-b-2'} style={template === 'modern' ? { borderColor: accent } : undefined}>
              <h2 className="text-2xl font-extrabold font-amiri leading-[1.55] pb-1" style={{ color: accent }}>{fullName}</h2>
              <p className="text-sm font-semibold text-slate-700 mt-1 leading-relaxed">{jobTitle}</p>
              <p className="text-xs text-slate-500 mt-1.5">
                {email} · <span dir="ltr">{phone}</span>
              </p>
            </div>
            <CvSection title={isRtlCv ? 'النبذة المهنية' : 'Profile'} accent={accent} body={summary} />
            <CvSection title={isRtlCv ? 'الخبرات العملية' : 'Experience'} accent={accent} body={experience} />
            <CvSection title={isRtlCv ? 'التعليم والمؤهلات' : 'Education'} accent={accent} body={education} />
            <CvSection title={isRtlCv ? 'المهارات' : 'Skills'} accent={accent} body={skills} />
            <CvSection title={isRtlCv ? 'اللغات' : 'Languages'} accent={accent} body={languages} />
            {customSections.map((s) => (
              <CvSection key={s.id} title={s.title} accent={accent} body={s.content} />
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function CvSection({ title, body, accent }: { title: string; body: string; accent: string }) {
  if (!body.trim()) return null;
  return (
    <section>
      <h3 className="text-sm font-bold mb-1" style={{ color: accent }}>
        {title}
      </h3>
      <p className="text-sm leading-7 text-slate-700 whitespace-pre-line">{body}</p>
    </section>
  );
}

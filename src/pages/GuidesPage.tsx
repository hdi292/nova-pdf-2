import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  Clock,
  FileText,
  Lightbulb,
  Lock,
  Printer,
  ScanText,
  Type,
  Minimize2,
} from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { applyPageSeo } from '@/src/lib/seo';

interface GuideItem {
  id: string;
  category: 'compress' | 'arabic' | 'security' | 'print' | 'ocr' | 'convert';
  readMinutes: number;
  icon: typeof BookOpen;
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
  stepsAr: string[];
  stepsEn: string[];
  tipAr: string;
  tipEn: string;
  tools: { slug: string; labelAr: string; labelEn: string }[];
}

const GUIDES: GuideItem[] = [
  {
    id: 'compress-without-blur',
    category: 'compress',
    readMinutes: 3,
    icon: Minimize2,
    titleAr: 'كيف تضغط ملف PDF لتقليل حجمه دون تشويه النص أو الصور؟',
    titleEn: 'How to Compress a PDF Without Losing Readability',
    summaryAr:
      'تواجه كثير من البوابات الرسمية ومنصات البريد الإلكتروني حداً أقصى لحجم الملف (مثل 2MB أو 5MB). إليك الطريقة العملية للوصول للحجم المطلوب مع إبقاء المستند واضحاً.',
    summaryEn:
      'Email providers and government portals often enforce strict file size limits (2MB or 5MB). Here is how to shrink a PDF while keeping text crisp.',
    stepsAr: [
      'قبل الضغط، احذف الصفحات الفارغة أو غير الضرورية باستخدام أداة حذف الصفحات — هذا يوفر حجماً فورياً دون أي مساس بالجودة.',
      'افتح أداة "ضغط PDF حسب الحجم" واختر الحجم المستهدف بالكيلوبايت أو الميجابايت حسب المطلوب في الموقع الذي ترفع إليه.',
      'إذا كان المستند أبيض وأسود (فواتير أو عقود مطبوعة)، مرّره أولاً عبر أداة تحويل إلى أبيض وأسود لتقليل حجم الصور بأكثر من النصف.',
      'افحص الصفحة الأولى والأخيرة في المعاينة الفورية للتأكد من وضوح الأرقام والتوقيعات قبل التحميل.',
    ],
    stepsEn: [
      'Remove blank or unnecessary pages first using Delete Pages to save size with zero quality loss.',
      'Open Compress PDF by Size and pick the exact target limit required by your email or upload portal.',
      'For text-heavy documents or invoices, convert to Grayscale first to cut embedded image weight drastically.',
      'Inspect key pages inside the built-in preview to verify numbers and signatures remain sharp before downloading.',
    ],
    tipAr: 'نصيحة ذهبية: احتفظ دائماً بالنسخة الأصلية غير المضغوطة للأرشفة أو الطباعة المستقبلية.',
    tipEn: 'Pro tip: Always keep the original uncompressed file for archiving or high-resolution printing.',
    tools: [
      { slug: 'compress-pdf', labelAr: 'ضغط PDF حسب الحجم', labelEn: 'Compress PDF' },
      { slug: 'grayscale-pdf', labelAr: 'أبيض وأسود', labelEn: 'Grayscale PDF' },
      { slug: 'delete-pages', labelAr: 'حذف الصفحات', labelEn: 'Delete Pages' },
    ],
  },
  {
    id: 'fix-arabic-pdf-text',
    category: 'arabic',
    readMinutes: 4,
    icon: Type,
    titleAr: 'حل مشكلة تقطّع أو انعكاس النص العربي عند النسخ أو التصدير من PDF',
    titleEn: 'Fixing Broken or Reversed Arabic Text in PDF Files',
    summaryAr:
      'كثير من برامج إنشاء PDF لا تحفظ ترتيب الحروف العربية المنطقي، فيظهر النص معكوساً أو مقطّعاً عند نسخه إلى Word. تعرّف على السبب وأسرع الحلول.',
    summaryEn:
      'Many PDF generators store Arabic glyphs in visual order instead of logical Unicode order, causing reversed or disconnected text. Here is how to fix it.',
    stepsAr: [
      'إذا كان الملف يحتوي على طبقة نصية لكن الحروف تظهر متفرقة أو مقلوبة، الصق النص في أداة "مصحح النص العربي" لإعادة ترتيبه وربط الحروف تلقائياً.',
      'إذا كان الملف عبارة عن صور ممسوحة أو لا يقبل النسخ إطلاقاً، استخدم أداة "التعرف الضوئي OCR" واختر اللغة العربية.',
      'عند إنشاء مستند جديد أو سيرة ذاتية، فعّل خيار اتجاه RTL لضمان محاذاة الفقرات والأرقام العربية بشكل صحيح.',
      'للترجمة السريعة بين العربية والإنجليزية، يمكنك استخراج النص النظيف أولاً ثم استخدام أداة ترجمة PDF.',
    ],
    stepsEn: [
      'If the PDF has a text layer but copied Arabic appears backwards or separated, paste it into Arabic Text Fixer.',
      'If the PDF consists of scanned images or cannot be copied at all, run Arabic OCR.',
      'When generating new PDFs or resumes, enable the RTL document toggle for proper alignment.',
      'Clean up the extracted text first before translating it for more accurate results.',
    ],
    tipAr: 'عند تصدير تقارير عربية من برامج التصميم، تأكد دائماً من تضمين الخط العربي (Embed Fonts) داخل الملف.',
    tipEn: 'When exporting Arabic reports from design software, always embed Arabic fonts inside the PDF.',
    tools: [
      { slug: 'arabic-fixer', labelAr: 'مصحح النص العربي', labelEn: 'Arabic Fixer' },
      { slug: 'ocr', labelAr: 'التعرف الضوئي OCR', labelEn: 'OCR' },
      { slug: 'text-to-pdf', labelAr: 'نص إلى PDF', labelEn: 'Text to PDF' },
    ],
  },
  {
    id: 'protect-sensitive-docs',
    category: 'security',
    readMinutes: 3,
    icon: Lock,
    titleAr: 'دليل حماية العقود والهويات وإخفاء البيانات الحساسة قبل الإرسال',
    titleEn: 'How to Protect Contracts, IDs, and Redact Sensitive Info',
    summaryAr:
      'إرسال صورة بطاقة الهوية أو كشف حساب بنكي عبر الإنترنت يتطلب خطوات بسيطة تحميك من إساءة الاستخدام أو تسريب البيانات الخاصة.',
    summaryEn:
      'Sharing an ID card, contract, or bank statement requires a few practical safeguards to prevent unauthorized misuse.',
    stepsAr: [
      'استخدم أداة "إخفاء المعلومات الحساسة" لطمس أرقام الحسابات أو البيانات غير المطلوبة بشكل دائم بدلاً من رسم مربع أسود عادي.',
      'أضف علامة مائية شفافة توضح الغرض من النسخة وتاريخها (مثال: "لأغراض التقديم فقط — ديسمبر 2026").',
      'احمِ الملف بكلمة مرور قوية عبر أداة "حماية PDF" قبل إرساله بالبريد الإلكتروني أو تطبيقات المراسلة.',
      'عند إرسال نسخة نهائية من نموذج، استخدم أداة "تسطيح PDF (Flatten)" لمنع تعديل الحقول أو التوقيعات بسهولة.',
    ],
    stepsEn: [
      'Use Hide Sensitive Info (Redaction) to permanently remove private fields instead of placing a visual box over them.',
      'Add a subtle diagonal watermark describing the copy purpose and date (e.g., "For verification only").',
      'Lock the final PDF with a strong password using Protect PDF before emailing or messaging it.',
      'Flatten completed forms so text fields and signatures cannot be casually altered.',
    ],
    tipAr: 'أرسل كلمة المرور عبر قناة مختلفة عن الملف نفسه (مثلاً: الملف عبر جيميل، وكلمة المرور عبر واتساب).',
    tipEn: 'Share the password via a separate channel from the document itself (e.g., file via email, password via WhatsApp).',
    tools: [
      { slug: 'hide-info', labelAr: 'إخفاء المعلومات', labelEn: 'Hide Info' },
      { slug: 'watermark', labelAr: 'علامة مائية', labelEn: 'Watermark' },
      { slug: 'protect-pdf', labelAr: 'حماية PDF', labelEn: 'Protect PDF' },
      { slug: 'flatten-pdf', labelAr: 'تسطيح PDF', labelEn: 'Flatten PDF' },
    ],
  },
  {
    id: 'eco-printing-booklets',
    category: 'print',
    readMinutes: 3,
    icon: Printer,
    titleAr: 'تجهيز المذكرات والكتب للطباعة الاقتصادية وتوفير أكثر من 50% من الورق',
    titleEn: 'Prepare Study Notes & Booklets for Eco-Friendly Printing',
    summaryAr:
      'الطلاب والمعلمون والمكاتب يمكنهم خفض تكلفة الطباعة والورق بشكل ملحوظ باستخدام تخطيط صفحتين أو 4 صفحات في الورقة الواحدة أو وضع الكتيّب.',
    summaryEn:
      'Students, teachers, and offices can cut paper and ink usage dramatically using 2-up, 4-up, and booklet layouts.',
    stepsAr: [
      'قص الهوامش البيضاء الكبيرة أولاً باستخدام أداة "قص PDF" لتكبير حجم النص عند تجميع عدة صفحات معاً.',
      'اختر "صفحتان في ورقة (2-Up)" للمحاضرات النصية، أو "4 صفحات في ورقة (4-Up)" لعروض PowerPoint والشرائح الكبيرة.',
      'إن كنت تطبع كتيّباً يُطوى من المنتصف، استخدم أداة "كتيّب PDF" التي تعيد ترتيب الصفحات للطباعة على الوجهين مباشرة.',
      'فعّل تحويل الملف إلى أبيض وأسود لتوفير الحبر الملون وتسريع الطباعة.',
    ],
    stepsEn: [
      'Trim excess white margins first with Crop PDF so text stays larger when multiple pages share one sheet.',
      'Use Two-Up for reading notes or Four-Up for presentation slides to save up to 75% paper.',
      'For folded handouts, Booklet PDF reorders pages automatically for duplex printing.',
      'Convert slides or drafts to Grayscale to save color toner and print faster.',
    ],
    tipAr: 'توحيد مقاس الصفحات إلى A4 قبل الدمج والطباعة يمنع قص أطراف الجداول أو انحراف الهوامش.',
    tipEn: 'Standardizing all pages to A4 before merging prevents clipped tables and uneven margins.',
    tools: [
      { slug: 'crop-pdf', labelAr: 'قص PDF', labelEn: 'Crop PDF' },
      { slug: 'two-up', labelAr: 'صفحتان في ورقة', labelEn: 'Two-Up' },
      { slug: 'four-up', labelAr: '4 صفحات في ورقة', labelEn: 'Four-Up' },
      { slug: 'booklet-pdf', labelAr: 'كتيّب PDF', labelEn: 'Booklet PDF' },
    ],
  },
  {
    id: 'ocr-best-practices',
    category: 'ocr',
    readMinutes: 3,
    icon: ScanText,
    titleAr: 'أفضل الممارسات لاستخراج النص بدقة عالية من الصور والمستندات الممسوحة',
    titleEn: 'Best Practices for High-Accuracy OCR Text Extraction',
    summaryAr:
      'جودة التعرف الضوئي على الحروف (OCR) تعتمد بنسبة كبيرة على إضاءة الصورة وزاوية التصوير وتباين النص. إليك خطوات بسيطة ترفع الدقة لأقصى حد.',
    summaryEn:
      'OCR accuracy depends heavily on lighting, camera angle, and text contrast. Follow these quick habits for cleaner results.',
    stepsAr: [
      'التقط الصورة من زاوية عمودية مباشرة (بدون ميلان) وتحت إضاءة موزّعة تتجنب الظلال القاسية.',
      'استخدم أداة "المسح إلى PDF" مع فلتر أبيض وأسود واضح لتنظيف الخلفية الرمادية أو الصفراء للورق.',
      'داخل أداة OCR، تأكد من اختيار اللغة المطابقة للمستند (مثل العربية أو الإنجليزية) قبل بدء الاستخراج.',
      'راجع الأرقام والتواريخ والأسماء الرسمية بعد التحويل للتأكد من خلوّها من أي خطأ قراءة بسيط.',
    ],
    stepsEn: [
      'Capture the page flat from directly above in even lighting with minimal shadows.',
      'Run the photo through Scan to PDF with the crisp B&W filter to remove yellowed paper backgrounds.',
      'Select the exact document language inside the OCR tool before starting recognition.',
      'Double-check numbers, dates, and proper names after extraction before official submission.',
    ],
    tipAr: 'عند تصوير بطاقة هوية من الوجهين، أداة "بطاقة هوية إلى PDF" تجمع الوجهين تلقائياً في ورقة A4 مرتبة وجاهزة للطباعة.',
    tipEn: 'When scanning front and back of an ID card, ID Card to PDF places both neatly onto a single printable A4 sheet.',
    tools: [
      { slug: 'scan-to-pdf', labelAr: 'مسح إلى PDF', labelEn: 'Scan to PDF' },
      { slug: 'ocr', labelAr: 'التعرف الضوئي OCR', labelEn: 'OCR' },
      { slug: 'id-card-to-pdf', labelAr: 'بطاقة هوية إلى PDF', labelEn: 'ID Card to PDF' },
    ],
  },
  {
    id: 'pdfa-vs-word',
    category: 'convert',
    readMinutes: 3,
    icon: FileText,
    titleAr: 'متى تحوّل ملفك إلى PDF/A للأرشفة ومتى تحوّله إلى Word أو Markdown؟',
    titleEn: 'When to Convert to PDF/A vs Word, Excel, or Markdown',
    summaryAr:
      'اختيار صيغة التصدير الصحيحة يوفر عليك ساعات من إعادة التنسيق سواء كنت تؤرشف عقداً لسنوات أو تعيد تحرير تقرير بحثي.',
    summaryEn:
      'Choosing the right export format saves hours of reformatting whether you are archiving records or editing reports.',
    stepsAr: [
      'اختر PDF/A عند الأرشفة طويلة الأمد أو التسليم للجهات الرسمية والجامعات لضمان ثبات المظهر وتوافق القياس.',
      'اختر PDF إلى Word عندما تحتاج تعديل الفقرات وإعادة تنسيقها مع إضافة تعليقات أو مراجعة التغييرات.',
      'اختر PDF إلى Excel أو "استخراج الجداول" عندما يحتوي المستند على ميزانيات أو قوائم بيانات رقمية تحتاج فرزها وحسابها.',
      'اختر PDF إلى Markdown عند نقل النصوص إلى تطبيقات الملاحظات مثل Notion أو Obsidian أو مواقع التوثيق.',
    ],
    stepsEn: [
      'Choose PDF/A for long-term archiving, legal records, or university submissions where layout fidelity matters.',
      'Choose PDF to Word when rewriting paragraphs, adding comments, or collaborating in track-changes.',
      'Choose PDF to Excel or Extract Tables for financial sheets and structured numeric lists.',
      'Choose PDF to Markdown when migrating notes into Notion, Obsidian, or technical documentation.',
    ],
    tipAr: 'تذكّر أن ملفات Markdown والنص الخام خفيفة جداً ويسهل البحث فيها مقارنة بالملفات الثقيلة المليئة بالصور.',
    tipEn: 'Markdown and plain text exports are tiny, fast to search, and ideal for personal knowledge bases.',
    tools: [
      { slug: 'pdf-to-pdfa', labelAr: 'PDF إلى PDF/A', labelEn: 'PDF to PDF/A' },
      { slug: 'pdf-to-word', labelAr: 'PDF إلى Word', labelEn: 'PDF to Word' },
      { slug: 'pdf-to-excel', labelAr: 'PDF إلى Excel', labelEn: 'PDF to Excel' },
      { slug: 'pdf-to-markdown', labelAr: 'PDF إلى Markdown', labelEn: 'PDF to Markdown' },
    ],
  },
];

const CATEGORIES = [
  { id: 'all', ar: 'جميع الأدلة', en: 'All Guides' },
  { id: 'compress', ar: 'الضغط', en: 'Compression' },
  { id: 'arabic', ar: 'العربية وRTL', en: 'Arabic & RTL' },
  { id: 'security', ar: 'الحماية والأمان', en: 'Security' },
  { id: 'print', ar: 'الطباعة الاقتصادية', en: 'Eco Printing' },
  { id: 'ocr', ar: 'OCR والمسح', en: 'OCR & Scan' },
  { id: 'convert', ar: 'التحويل والأرشفة', en: 'Convert & Archive' },
] as const;

export function GuidesPage() {
  const { lang, isRtl } = useLanguage();
  const isAr = lang === 'ar';
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const GoIcon = isRtl ? ArrowLeft : ArrowRight;

  const [activeCat, setActiveCat] = useState<string>('all');
  const [openId, setOpenId] = useState<string>(GUIDES[0].id);

  useEffect(() => {
    applyPageSeo({
      title: isAr ? 'الأدلة والشروحات العملية — Nova PDF' : 'PDF Guides & Tutorials — Nova PDF',
      description: isAr
        ? 'شروحات عملية ومبسّطة لضغط ملفات PDF، إصلاح النص العربي، حماية المستندات، الطباعة الاقتصادية، OCR، والأرشفة باستخدام أدوات مجانية داخل المتصفح.'
        : 'Practical guides on compressing PDFs, fixing Arabic RTL text, redacting sensitive files, eco-friendly printing, OCR accuracy, and PDF/A archiving.',
      lang,
      path: '/guides',
    });
    window.scrollTo({ top: 0 });
  }, [isAr, lang]);

  const filtered = useMemo(
    () => (activeCat === 'all' ? GUIDES : GUIDES.filter((g) => g.category === activeCat)),
    [activeCat]
  );

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]"
      >
        <BackIcon className="w-4 h-4" />
        <span>{isAr ? 'العودة إلى الرئيسية' : 'Back to Home'}</span>
      </Link>

      <header className="space-y-3 text-center max-w-2xl mx-auto">
        <div className="inline-flex items-center gap-2 text-[#0f766e] dark:text-[#2dd4bf] text-xs font-extrabold">
          <BookOpen className="w-4 h-4" />
          <span>{isAr ? 'مركز المعرفة والشروحات' : 'Knowledge Hub'}</span>
        </div>
        <h1 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight">
          {isAr ? 'أدلة عملية لإتقان ملفات PDF' : 'Practical Guides for Mastering PDFs'}
        </h1>
        <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400 leading-relaxed">
          {isAr
            ? 'نصائح وخطوات مجرّبة تساعدك على ضغط المستندات، إصلاح النصوص العربية، حماية بياناتك، وتوفير الورق والحبر عند الطباعة.'
            : 'Actionable steps to compress documents, fix Arabic text, safeguard private data, and save paper and ink when printing.'}
        </p>
      </header>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {CATEGORIES.map((c) => {
          const active = activeCat === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveCat(c.id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#0f292e] dark:bg-[#2dd4bf] text-white dark:text-[#081518]'
                  : 'bg-white dark:bg-[#131d20] text-[#354c51] dark:text-slate-200 border border-[#d6e2e0] dark:border-[#24363c] hover:border-[#0f766e]/60'
              }`}
            >
              {isAr ? c.ar : c.en}
            </button>
          );
        })}
      </div>

      {/* Expandable In-Depth Articles */}
      <section className="space-y-4">
        {filtered.map((guide) => {
          const Icon = guide.icon;
          const isOpen = openId === guide.id;
          return (
            <article
              key={guide.id}
              className="nova-surface rounded-2xl overflow-hidden transition-shadow"
            >
              <button
                type="button"
                onClick={() => setOpenId(isOpen ? '' : guide.id)}
                aria-expanded={isOpen}
                className="w-full p-5 sm:p-6 flex items-start justify-between gap-4 text-start hover:bg-[#f8fbfa] dark:hover:bg-[#172428] transition-colors cursor-pointer"
              >
                <div className="flex items-start gap-4 min-w-0">
                  <span className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#0f766e] dark:text-[#2dd4bf] inline-flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-5 h-5" />
                  </span>
                  <div className="space-y-1.5 min-w-0">
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                      {isAr ? guide.titleAr : guide.titleEn}
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {isAr ? guide.summaryAr : guide.summaryEn}
                    </p>
                    <p className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400">
                      <Clock className="w-3.5 h-3.5" />
                      <span>
                        {isAr ? `${guide.readMinutes} دقائق قراءة` : `${guide.readMinutes} min read`}
                      </span>
                    </p>
                  </div>
                </div>
                <ChevronDown
                  className={`w-5 h-5 text-[#0f766e] dark:text-[#2dd4bf] shrink-0 mt-1 transition-transform ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isOpen && (
                <div className="px-5 sm:px-6 pb-6 pt-2 border-t border-[#e7efed] dark:border-[#213136] space-y-5">
                  <ol className="space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300 list-decimal list-inside">
                    {(isAr ? guide.stepsAr : guide.stepsEn).map((step, i) => (
                      <li key={i} className="marker:font-extrabold marker:text-[#0f766e] dark:marker:text-[#2dd4bf]">
                        {step}
                      </li>
                    ))}
                  </ol>

                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 p-4 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                    <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>{isAr ? guide.tipAr : guide.tipEn}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400 me-1">
                      {isAr ? 'أدوات مرتبطة:' : 'Related tools:'}
                    </span>
                    {guide.tools.map((tool) => (
                      <Link
                        key={tool.slug}
                        to={`/${tool.slug}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f766e] hover:bg-[#115e59] text-white text-xs font-bold transition-colors"
                      >
                        <span>{isAr ? tool.labelAr : tool.labelEn}</span>
                        <GoIcon className="w-3.5 h-3.5" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </main>
  );
}

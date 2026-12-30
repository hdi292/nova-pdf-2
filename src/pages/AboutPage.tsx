import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Globe,
  Layers,
  Mail,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  WifiOff,
  Zap,
} from 'lucide-react';
import { NovaLogoMark } from '@/src/components/ToolIcon';
import { TOP_LANGUAGES, useLanguage } from '@/src/contexts/LanguageContext';
import { applyPageSeo } from '@/src/lib/seo';
import { CATEGORIES, TOOLS } from '@/src/lib/toolsRegistry';

const CONTACT_WHATSAPP_URL = 'https://wa.me/967770862978';
const CONTACT_EMAIL = 'jgd854fjj@gmail.com';
const CONTACT_GMAIL_URL = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
  CONTACT_EMAIL
)}`;

export function AboutPage() {
  const { lang, isRtl, categoryLabel } = useLanguage();
  const isAr = lang === 'ar';
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const GoIcon = isRtl ? ArrowLeft : ArrowRight;

  useEffect(() => {
    applyPageSeo({
      title: isAr ? 'من نحن — Nova PDF' : 'About Us — Nova PDF',
      description: isAr
        ? 'تعرّف على Nova PDF: منصة عربية وعالمية مجانية تضم 55 أداة لمعالجة ملفات PDF محلياً داخل المتصفح بخصوصية تامة ودون رفع ملفاتك لأي خادم.'
        : 'Learn about Nova PDF: a free browser-based suite of 55 PDF tools built with local-first privacy, full Arabic RTL support, and offline PWA capability.',
      lang,
      path: '/about',
    });
    window.scrollTo({ top: 0 });
  }, [isAr, lang]);

  const pillars = isAr
    ? [
        {
          icon: ShieldCheck,
          title: 'خصوصية حقيقية بمعالجة محلية',
          desc: 'تعمل أدواتنا مباشرة داخل متصفح جهازك باستخدام تقنيات الويب الحديثة (PDF.js و pdf-lib و WebAssembly)، ما يعني أن ملفاتك الشخصية والرسمية لا تُرفع إلى أي خادم خارجي. الاستثناء الوحيد هو أداة ترجمة PDF التي ترسل النص المستخرج فقط لخدمة الترجمة عند ضغطك على زر الترجمة.',
        },
        {
          icon: Layers,
          title: `${TOOLS.length} أداة شاملة في مكان واحد`,
          desc: 'من الدمج والتقسيم والضغط والتوقيع والتحويل بين PDF و Word و Excel و PowerPoint، إلى استخراج النصوص بـ OCR، إصلاح تقطع النص العربي، إنشاء السيرة الذاتية، وبناء النماذج القابلة للتعبئة.',
        },
        {
          icon: Globe,
          title: `دعم العربية وRTL و${TOP_LANGUAGES.length} لغات عالمية`,
          desc: 'تم تصميم الواجهة ومحركات التصدير بعناية خاصة للغة العربية واتجاه الكتابة من اليمين إلى اليسار (RTL)، مع دعم كامل لعشر لغات عالمية لتسهيل الاستخدام على الجميع.',
        },
        {
          icon: WifiOff,
          title: 'تطبيق ويب سريع يعمل دون إنترنت',
          desc: 'يمكنك تثبيت Nova PDF على الهاتف أو الكمبيوتر كتطبيق ويب تقدمي (PWA) والاستفادة من التخزين المؤقت للملفات الثابتة، مع تحرير تلقائي للذاكرة للحفاظ على سلاسة الجوال.',
        },
      ]
    : [
        {
          icon: ShieldCheck,
          title: 'Real Local-First Privacy',
          desc: 'Our tools execute right inside your browser using PDF.js, pdf-lib, and WebAssembly so your private documents never leave your device. The only external text request is the optional Translate PDF tool, which sends extracted text only when you click translate.',
        },
        {
          icon: Layers,
          title: `${TOOLS.length} Complete PDF Tools`,
          desc: 'Merge, split, compress, sign, protect, redact, OCR, convert between PDF and Office formats, repair Arabic text, build resumes, and edit interactive PDF forms from one fast workspace.',
        },
        {
          icon: Globe,
          title: `Arabic RTL & ${TOP_LANGUAGES.length} Global Languages`,
          desc: 'Thoughtfully engineered for Arabic and right-to-left typography alongside 10 global interface languages so workflows feel natural everywhere.',
        },
        {
          icon: WifiOff,
          title: 'Installable Offline-Ready PWA',
          desc: 'Install Nova PDF directly on mobile or desktop as a Progressive Web App with static-asset caching and automatic memory cleanup for smooth mobile performance.',
        },
      ];

  const categoryCounts = CATEGORIES.map((cat) => ({
    cat,
    count: TOOLS.filter((t) => t.category === cat).length,
  }));

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]"
      >
        <BackIcon className="w-4 h-4" />
        <span>{isAr ? 'العودة إلى الرئيسية' : 'Back to Home'}</span>
      </Link>

      <article className="space-y-10 leading-8 text-slate-700 dark:text-slate-300">
        <header className="flex flex-col sm:flex-row sm:items-center gap-5 pb-8 border-b border-[#dce8e5] dark:border-[#213136]">
          <NovaLogoMark className="w-16 h-16 rounded-2xl shadow-sm shrink-0" />
          <div className="space-y-2">
            <p className="inline-flex items-center gap-1.5 text-[#0f766e] dark:text-[#2dd4bf] text-xs font-extrabold">
              <ShieldCheck className="w-4 h-4" />
              <span>{isAr ? 'تعرّف على المنصة' : 'About the Platform'}</span>
            </p>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              {isAr ? 'من نحن — Nova PDF' : 'About Nova PDF'}
            </h1>
            <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400 leading-relaxed">
              {isAr
                ? 'منصة مجانية وسريعة تساعد الطلاب، الموظفين، والشركات على إنجاز كافة مهام PDF بأمان تام داخل المتصفح.'
                : 'A fast, free platform helping students, professionals, and teams complete every PDF task safely inside the browser.'}
            </p>
          </div>
        </header>

        <section className="space-y-3">
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
            {isAr ? 'رؤيتنا وهدفنا' : 'Our Mission'}
          </h2>
          <p>
            {isAr
              ? 'أُنشئت منصة Nova PDF لحل مشكلة شائعة يواجهها المستخدمون يومياً: الاضطرار لرفع العقود والهويات والمذكرات الجامعية إلى مواقع خارجية غير معروفة لمجرد دمج ملفين أو تقليل حجم مستند. هدفنا هو توفير بيئة احترافية ومجانية تعمل بسرعة على الهاتف والكمبيوتر مع الحفاظ الكامل على خصوصية المستخدم ودعم ممتاز للغة العربية.'
              : 'Nova PDF was built to solve a daily frustration: having to upload contracts, IDs, and study notes to unknown third-party servers just to merge two files or reduce a PDF size. Our goal is to provide a fast, free, mobile-friendly workspace that respects user privacy and excels at Arabic and multilingual document handling.'}
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pillars.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-[#dce8e5] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619] p-5 space-y-2.5"
              >
                <div className="w-10 h-10 rounded-xl bg-teal-100 dark:bg-teal-950/70 text-[#0f766e] dark:text-[#2dd4bf] inline-flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
            {isAr ? 'أقسام الأدوات المتوفرة' : 'Available Tool Categories'}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {categoryCounts.map(({ cat, count }) => (
              <Link
                key={cat}
                to={`/?cat=${encodeURIComponent(cat)}`}
                className="rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] p-4 flex items-center justify-between hover:border-[#0f766e]/60 transition-colors"
              >
                <span className="font-bold text-sm text-slate-900 dark:text-white">
                  {categoryLabel(cat)}
                </span>
                <span className="text-xs font-extrabold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">
                  {count}
                </span>
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-[#f3f8f7] dark:bg-[#0e1619] border border-[#dce8e5] dark:border-[#213136] p-5 sm:p-6 space-y-3">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Zap className="w-5 h-5 text-[#0f766e] dark:text-[#2dd4bf]" />
            <span>{isAr ? 'الشفافية واستمرارية الخدمة' : 'Transparency & Sustainability'}</span>
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {isAr
              ? 'جميع الأدوات متاحة مجاناً بدون علامات مائية إجبارية أو اشتراكات مخفية. لتطوير المنصة وتغطية تكاليف الاستضافة وتوفير المزيد من الشروحات والأدوات مستقبلاً، قد نعرض إعلانات غير مزعجة وفق سياسات Google AdSense وبما يحترم خصوصيتك. لمزيد من التفاصيل راجع صفحة سياسة الخصوصية.'
              : 'All tools are free with zero forced watermarks or hidden paywalls. To support hosting, maintenance, and ongoing development of new guides and tools, we may display non-intrusive ads compliant with Google AdSense policies in the future. Read our Privacy Policy for full details.'}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              to="/privacy"
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
            >
              <span>{isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}</span>
              <GoIcon className="w-4 h-4" />
            </Link>
            <Link
              to="/guides"
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
            >
              <BookOpen className="w-4 h-4" />
              <span>{isAr ? 'الأدلة والشروحات العملية' : 'Practical Guides'}</span>
            </Link>
          </div>
        </section>

        <section className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
            <Smartphone className="w-5 h-5 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
            <span>
              {isAr
                ? 'لديك اقتراح أو واجهت مشكلة؟ يسعدنا تواصلك المباشر.'
                : 'Have a suggestion or issue? Feel free to reach out directly.'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={CONTACT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-bold transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span dir="ltr">770862978</span>
            </a>
            <a
              href={CONTACT_GMAIL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#ea4335] hover:bg-[#dc2626] text-white text-xs font-bold transition-colors"
            >
              <Mail className="w-4 h-4" />
              <span>{isAr ? 'مراسلة عبر جيميل' : 'Email via Gmail'}</span>
            </a>
            <Link
              to="/contact"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#dce8e5] dark:border-[#2c3f45] text-xs font-bold text-slate-800 dark:text-white hover:border-[#0f766e] transition-colors"
            >
              <span>{isAr ? 'صفحة التواصل' : 'Contact Page'}</span>
            </Link>
          </div>
        </section>
      </article>
    </main>
  );
}

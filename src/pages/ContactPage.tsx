import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Copy,
  HelpCircle,
  Mail,
  MessageCircle,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { applyPageSeo } from '@/src/lib/seo';

const CONTACT_PHONE = '770862978';
const CONTACT_EMAIL = 'jgd854fjj@gmail.com';

export function ContactPage() {
  const { lang, isRtl } = useLanguage();
  const isAr = lang === 'ar';
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const [subject, setSubject] = useState('general');
  const [senderName, setSenderName] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState<'none' | 'phone' | 'email'>('none');

  useEffect(() => {
    applyPageSeo({
      title: isAr ? 'تواصل معنا — Nova PDF' : 'Contact Us — Nova PDF',
      description: isAr
        ? 'تواصل مباشرة مع فريق Nova PDF عبر واتساب أو جيميل للاستفسارات، اقتراح الأدوات، الإبلاغ عن الأعطال، أو الشراكات.'
        : 'Contact the Nova PDF team directly via WhatsApp or Gmail for support, tool suggestions, bug reports, or partnerships.',
      lang,
      path: '/contact',
    });
    window.scrollTo({ top: 0 });
  }, [isAr, lang]);

  const subjectLabels: Record<string, { ar: string; en: string }> = {
    general: { ar: 'استفسار عام', en: 'General Inquiry' },
    bug: { ar: 'الإبلاغ عن مشكلة في أداة', en: 'Report a Tool Issue' },
    feature: { ar: 'اقتراح أداة أو ميزة جديدة', en: 'Suggest a Feature or Tool' },
    ads: { ar: 'إعلانات أو شراكات تجارية', en: 'Advertising or Partnership' },
  };

  const composedSubject = `[Nova PDF] ${
    isAr ? subjectLabels[subject].ar : subjectLabels[subject].en
  }`;
  const composedBody = [
    senderName.trim()
      ? isAr
        ? `الاسم: ${senderName.trim()}`
        : `Name: ${senderName.trim()}`
      : '',
    isAr
      ? `الموضوع: ${subjectLabels[subject].ar}`
      : `Topic: ${subjectLabels[subject].en}`,
    '',
    message.trim() ||
      (isAr
        ? 'مرحباً، لدي استفسار بخصوص موقع Nova PDF.'
        : 'Hello, I have a question regarding Nova PDF.'),
  ]
    .filter((line, idx) => line !== '' || idx === 2)
    .join('\n');

  const whatsappHref = `https://wa.me/967${CONTACT_PHONE}?text=${encodeURIComponent(
    `${composedSubject}\n${composedBody}`
  )}`;
  const gmailHref = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    CONTACT_EMAIL
  )}&su=${encodeURIComponent(composedSubject)}&body=${encodeURIComponent(composedBody)}`;

  const handleCopy = async (kind: 'phone' | 'email', val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopied(kind);
      setTimeout(() => setCopied('none'), 2200);
    } catch {
      // clipboard blocked
    }
  };

  const tips = isAr
    ? [
        {
          q: 'أداة بطيئة أو توقفت على ملف كبير؟',
          a: 'جرّب استخدام أداة "ضغط PDF حسب الحجم" أو تقسيم الملف إلى أجزاء أصغر عند العمل من الهاتف، فالمعالجة تتم على ذاكرة جهازك.',
        },
        {
          q: 'النص العربي يظهر متقطعاً في ملف مستورد؟',
          a: 'استخدم أداة "مصحح النص العربي" أو "التعرف الضوئي OCR" باللغة العربية للحصول على نص متصل قابل للنسخ.',
        },
        {
          q: 'كيف أحصل على أسرع رد؟',
          a: 'أرسل اسم الأداة التي تستخدمها ونوع الجهاز (أندرويد / iPhone / كمبيوتر) مع وصف مختصر عبر واتساب.',
        },
      ]
    : [
        {
          q: 'Tool feels slow on a large PDF?',
          a: 'Because processing runs on your device memory, try compressing or splitting large PDFs into smaller parts first on mobile.',
        },
        {
          q: 'Arabic text looks disconnected when copied?',
          a: 'Run the document through the Arabic Text Fixer or Arabic OCR tool for clean, connected text.',
        },
        {
          q: 'How to get the fastest help?',
          a: 'Mention the tool name and your device type (Android, iPhone, or desktop) when messaging us on WhatsApp.',
        },
      ];

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]"
      >
        <BackIcon className="w-4 h-4" />
        <span>{isAr ? 'العودة إلى الرئيسية' : 'Back to Home'}</span>
      </Link>

      <div className="space-y-8">
        <header className="space-y-2 pb-6 border-b border-[#dce8e5] dark:border-[#213136]">
          <div className="inline-flex items-center gap-2 text-[#0f766e] dark:text-[#2dd4bf] text-xs font-extrabold">
            <MessageCircle className="w-4 h-4" />
            <span>{isAr ? 'الدعم والاستفسارات' : 'Support & Inquiries'}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
            {isAr ? 'تواصل معنا' : 'Contact Us'}
          </h1>
          <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {isAr
              ? 'نسعد باستقبال استفساراتك ومقترحاتك لتحسين Nova PDF. اختر وسيلة التواصل المناسبة لك مباشرة دون وسطاء.'
              : 'We welcome your questions, bug reports, and ideas to improve Nova PDF. Reach out directly via WhatsApp or Gmail.'}
          </p>
        </header>

        {/* Direct Action Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-xl bg-[#16a34a] text-white inline-flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    {isAr ? 'واتساب مباشر' : 'Direct WhatsApp'}
                  </p>
                  <p dir="ltr" className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                    {CONTACT_PHONE}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('phone', CONTACT_PHONE)}
                aria-label={isAr ? 'نسخ رقم واتساب' : 'Copy WhatsApp number'}
                className="p-2 rounded-lg border border-emerald-300/70 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 cursor-pointer"
              >
                {copied === 'phone' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <a
              href={`https://wa.me/967${CONTACT_PHONE}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] rounded-xl bg-[#16a34a] hover:bg-[#15803d] text-white text-sm font-bold transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{isAr ? 'افتح محادثة واتساب' : 'Open WhatsApp Chat'}</span>
            </a>
          </div>

          <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-11 h-11 rounded-xl bg-[#ea4335] text-white inline-flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-rose-800 dark:text-rose-300">
                    {isAr ? 'مراسلة عبر جيميل' : 'Gmail Support'}
                  </p>
                  <p dir="ltr" className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                    {CONTACT_EMAIL}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('email', CONTACT_EMAIL)}
                aria-label={isAr ? 'نسخ البريد الإلكتروني' : 'Copy email address'}
                className="p-2 rounded-lg border border-rose-300/70 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 cursor-pointer shrink-0"
              >
                {copied === 'email' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <a
              href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                CONTACT_EMAIL
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] rounded-xl bg-[#ea4335] hover:bg-[#dc2626] text-white text-sm font-bold transition-colors"
            >
              <Mail className="w-4 h-4" />
              <span>{isAr ? 'مراسلة عبر تطبيق جيميل' : 'Compose in Gmail'}</span>
            </a>
          </div>
        </section>

        {/* Client-side Message Composer (no fake server submit!) */}
        <section className="rounded-2xl border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] p-5 sm:p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Send className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
              <span>{isAr ? 'جهّز رسالتك وأرسلها فوراً' : 'Prepare & Send Your Message'}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'لا نرسل بياناتك إلى خادم وسط؛ اضغط على الزر لفتح رسالتك جاهزة داخل واتساب أو جيميل.'
                : 'No intermediary server is used; clicking below opens your prefilled message directly in WhatsApp or Gmail.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-bold text-slate-700 dark:text-slate-300">
              <span>{isAr ? 'الاسم (اختياري)' : 'Name (optional)'}</span>
              <input
                type="text"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder={isAr ? 'مثال: أحمد' : 'e.g., Alex'}
                className="nova-input w-full"
              />
            </label>
            <label className="space-y-1 text-xs font-bold text-slate-700 dark:text-slate-300">
              <span>{isAr ? 'نوع الرسالة' : 'Topic'}</span>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="nova-input w-full"
              >
                {Object.entries(subjectLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {isAr ? label.ar : label.en}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs font-bold text-slate-700 dark:text-slate-300">
            <span>{isAr ? 'نص الرسالة' : 'Message'}</span>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={
                isAr
                  ? 'اكتب استفسارك أو اسم الأداة والتفاصيل هنا...'
                  : 'Write your inquiry, tool name, or feedback here...'
              }
              className="nova-input w-full py-2.5 resize-y"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#16a34a] hover:bg-[#15803d] text-white text-sm font-bold transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{isAr ? 'إرسال عبر واتساب' : 'Send via WhatsApp'}</span>
            </a>
            <a
              href={gmailHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-bold transition-colors"
            >
              <Mail className="w-4 h-4" />
              <span>{isAr ? 'إرسال عبر جيميل' : 'Send via Gmail'}</span>
            </a>
          </div>
        </section>

        {/* Quick Troubleshooting */}
        <section className="space-y-4">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-[#0f766e] dark:text-[#2dd4bf]" />
            <span>{isAr ? 'إجابات سريعة قبل المراسلة' : 'Quick Answers'}</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {tips.map((tip) => (
              <div
                key={tip.q}
                className="rounded-2xl border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] p-4 space-y-1.5"
              >
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{tip.q}</h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {tip.a}
                </p>
              </div>
            ))}
          </div>
        </section>

        <footer className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
            {isAr
              ? 'نرد عادةً خلال 24 إلى 48 ساعة حسب حجم الرسائل.'
              : 'We typically respond within 24–48 hours.'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            {isAr
              ? 'يُرجى عدم إرسال مستندات سرية جداً عبر الرسائل.'
              : 'Please do not send sensitive documents via messages.'}
          </span>
        </footer>
      </div>
    </main>
  );
}

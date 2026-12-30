import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Minus,
  Share2,
} from 'lucide-react';
import { TOP_LANGUAGES, useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { GROWTH_STRINGS } from '@/src/i18n/growthStrings';
import { TOOLS } from '@/src/lib/toolsRegistry';

export function GrowthSections() {
  const { lang, isRtl, x } = useLanguage();
  const g = GROWTH_STRINGS[lang];
  const { history, favorites } = useWorkflow();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [copied, setCopied] = useState(false);

  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  const totalPagesHandled = useMemo(
    () => history.reduce((sum, item) => sum + (item.pageCount || 0), 0),
    [history]
  );

  const shareUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const shareMessage = x.shareText;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // clipboard blocked
    }
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Nova PDF', text: shareMessage, url: shareUrl });
        return;
      } catch {
        // cancelled
      }
    }
    await handleCopyLink();
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`${shareMessage} ${shareUrl}`)}`;
  const xHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMessage)}&url=${encodeURIComponent(shareUrl)}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareMessage)}`;

  return (
    <div className="space-y-16 py-12">
      {/* Real Workspace Stats Strip (zero fake metrics) */}
      <section className="max-w-[1400px] mx-auto px-4 sm:px-6">
        <div className="rounded-2xl bg-[#0c171a] dark:bg-[#0b1316] text-white p-6 sm:p-8 border border-[#1d3238]">
          <p className="text-xs font-extrabold tracking-wide text-[#2dd4bf] mb-5 text-center sm:text-start">
            {g.statsTitle}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
            {[
              { value: String(TOOLS.length), label: g.statsTools },
              { value: String(TOP_LANGUAGES.length), label: g.statsLanguages },
              { value: g.statsPrivacyValue, label: g.statsPrivacyLabel },
              { value: String(history.length), label: g.statsProcessed },
              { value: String(totalPagesHandled), label: g.statsPages },
              { value: String(favorites.length), label: g.statsFavorites },
            ].map((stat) => (
              <div key={stat.label} className="text-center sm:text-start">
                <p className="text-2xl sm:text-3xl font-black text-white tabular-nums">
                  {stat.value}
                </p>
                <p className="text-xs text-slate-300 mt-1">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Ready-Made Workflow Recipes */}
      <section className="max-w-[1400px] mx-auto px-4 sm:px-6 space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-black text-[#0f1f24] dark:text-white tracking-tight">
            {g.recipesTitle}
          </h2>
          <p className="text-sm sm:text-base text-[#4e6368] dark:text-slate-400">
            {g.recipesSub}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {g.recipes.map((recipe) => (
            <Link
              key={recipe.id}
              to={`/${recipe.targetSlug}`}
              className="group rounded-2xl bg-white dark:bg-[#131d20] border border-[#e0e9e7] dark:border-[#213136] p-5 flex flex-col gap-3 hover:border-[#0f766e]/60 hover:shadow-[0_12px_28px_rgba(15,41,46,0.08)] transition-all"
            >
              <h3 className="text-base font-extrabold text-[#0f1f24] dark:text-white group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] transition-colors">
                {recipe.title}
              </h3>
              <p className="text-xs sm:text-[13px] text-[#556a6f] dark:text-slate-400 leading-relaxed flex-1">
                {recipe.desc}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[#0f766e] dark:text-[#2dd4bf]">
                {recipe.steps.map((step, idx) => (
                  <span key={step} className="inline-flex items-center gap-1.5">
                    <span>{step}</span>
                    {idx < recipe.steps.length - 1 && (
                      <ArrowIcon className="w-3 h-3 text-slate-400 shrink-0" />
                    )}
                  </span>
                ))}
              </div>
              <span className="pt-2 inline-flex items-center gap-1.5 text-xs font-extrabold text-[#162a2f] dark:text-slate-200 group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf]">
                <span>{g.recipesStart}</span>
                <ArrowIcon className="w-3.5 h-3.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Practical Guides & Tutorials Preview — separated cleanly with hairline divider & whitespace */}
      <section className="max-w-[1400px] mx-auto px-4 sm:px-6 pt-4 border-t border-[#dce8e5] dark:border-[#213136]">
        <div className="pt-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1.5 max-w-2xl">
              <p className="text-xs font-extrabold text-[#0f766e] dark:text-[#2dd4bf]">
                {lang === 'ar' ? 'مركز المعرفة والشروحات' : 'PDF Knowledge Hub'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-black text-[#0f1f24] dark:text-white tracking-tight">
                {lang === 'ar'
                  ? 'أدلة عملية لاستخدام ملفات PDF باحترافية'
                  : 'Practical Guides to Master Your PDFs'}
              </h2>
            </div>
            <Link
              to="/guides"
              className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#0f766e] dark:text-[#2dd4bf] hover:underline shrink-0 whitespace-nowrap"
            >
              <span>{lang === 'ar' ? 'تصفّح جميع الأدلة' : 'Explore all guides'}</span>
              <ArrowIcon className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(lang === 'ar'
              ? [
                  {
                    t: 'ضغط PDF دون فقدان الوضوح',
                    d: 'خطوات الوصول للحجم المطلوب للبريد الإلكتروني والبوابات الرسمية مع الحفاظ على دقة النص.',
                  },
                  {
                    t: 'حل تقطّع وعكس النص العربي',
                    d: 'متى تستخدم مصحح النص العربي ومتى تلجأ إلى OCR لاستخراج نص سليم وقابل للنسخ.',
                  },
                  {
                    t: 'الطباعة الاقتصادية وحماية البيانات',
                    d: 'كيف تطبع 4 صفحات في ورقة أو كتيّب، وكيف تخفي المعلومات الحساسة قبل الإرسال.',
                  },
                ]
              : [
                  {
                    t: 'Compress PDFs Without Blur',
                    d: 'Meet strict email and portal size caps while keeping numbers and signatures sharp.',
                  },
                  {
                    t: 'Fix Broken Arabic PDF Text',
                    d: 'Know when to use Arabic Text Fixer vs OCR for clean, connected, copyable text.',
                  },
                  {
                    t: 'Eco Printing & Redaction',
                    d: 'Save paper with 2-up/4-up booklets and permanently redact private fields before sharing.',
                  },
                ]
            ).map((card) => (
              <Link
                key={card.t}
                to="/guides"
                className="rounded-2xl bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#213136] p-5 space-y-2 hover:border-[#0f766e]/60 transition-colors"
              >
                <h3 className="text-sm sm:text-base font-extrabold text-[#0f1f24] dark:text-white">
                  {card.t}
                </h3>
                <p className="text-xs sm:text-[13px] text-[#556a6f] dark:text-slate-400 leading-relaxed">
                  {card.d}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Why Nova PDF Comparison Table */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-black text-[#0f1f24] dark:text-white tracking-tight">
            {g.compareTitle}
          </h2>
          <p className="text-sm sm:text-base text-[#4e6368] dark:text-slate-400">
            {g.compareSub}
          </p>
        </div>

        <div className="rounded-2xl overflow-hidden border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="bg-[#f3f8f7] dark:bg-[#0e1619] border-b border-[#dce8e5] dark:border-[#213136]">
                  <th className="py-3.5 px-4 sm:px-6 text-start text-xs font-extrabold text-slate-600 dark:text-slate-300">
                    {g.compareColFeature}
                  </th>
                  <th className="py-3.5 px-4 sm:px-6 text-start text-xs font-extrabold text-[#0f766e] dark:text-[#2dd4bf]">
                    {g.compareColNova}
                  </th>
                  <th className="py-3.5 px-4 sm:px-6 text-start text-xs font-extrabold text-slate-500 dark:text-slate-400">
                    {g.compareColOthers}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eaf1ef] dark:divide-[#1c2a2f] text-xs sm:text-sm">
                {g.compareRows.map((row) => (
                  <tr key={row.feature} className="hover:bg-[#f7fbfa] dark:hover:bg-[#162226] transition-colors">
                    <td className="py-3.5 px-4 sm:px-6 font-bold text-[#0f1f24] dark:text-slate-100">
                      {row.feature}
                    </td>
                    <td className="py-3.5 px-4 sm:px-6 font-bold text-emerald-700 dark:text-emerald-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Check className="w-4 h-4 shrink-0" />
                        <span>{row.nova}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 sm:px-6 text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Minus className="w-4 h-4 shrink-0 text-slate-400" />
                        <span>{row.others}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Interactive FAQ Accordion (matches FAQPage JSON-LD) */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-black text-[#0f1f24] dark:text-white tracking-tight">
            {g.faqTitle}
          </h2>
          <p className="text-sm sm:text-base text-[#4e6368] dark:text-slate-400">{g.faqSub}</p>
        </div>

        <div className="space-y-2.5">
          {g.faqs.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={item.q}
                className="rounded-xl border border-[#dce8e5] dark:border-[#213136] bg-white dark:bg-[#131d20] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-4 px-5 py-4 text-start font-extrabold text-sm sm:text-[15px] text-[#0f1f24] dark:text-white hover:bg-[#f7fbfa] dark:hover:bg-[#172428] cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-sm leading-relaxed text-[#4b6065] dark:text-slate-300 border-t border-[#eef4f3] dark:border-[#1f2f34] pt-3">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Share & Invite Banner */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="rounded-2xl bg-gradient-to-br from-[#0f766e] to-[#0f292e] text-white p-6 sm:p-10 flex flex-col lg:flex-row items-center justify-between gap-6">
          <div className="text-center lg:text-start space-y-2 max-w-xl">
            <h2 className="text-xl sm:text-2xl font-black">{g.shareBannerTitle}</h2>
            <p className="text-sm text-teal-50/90 leading-relaxed">{g.shareBannerDesc}</p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-white text-[#0f292e] font-bold text-xs sm:text-sm hover:bg-teal-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? g.linkCopiedBtn : g.copyLinkBtn}</span>
            </button>

            <button
              type="button"
              onClick={handleNativeShare}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs sm:text-sm border border-white/25 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Share2 className="w-4 h-4" />
              <span>{g.nativeShareBtn}</span>
            </button>

            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/20 whitespace-nowrap shrink-0"
            >
              {g.shareWhatsapp}
            </a>

            <a
              href={xHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/20 whitespace-nowrap shrink-0"
            >
              {g.shareX}
            </a>

            <a
              href={telegramHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/20 whitespace-nowrap shrink-0"
            >
              {g.shareTelegram}
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}

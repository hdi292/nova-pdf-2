import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronUp, Copy, Download, Globe, Mail, MessageCircle, Share2 } from 'lucide-react';
import { NovaLogoMark } from '@/src/components/ToolIcon';
import { TOP_LANGUAGES, useLanguage } from '@/src/contexts/LanguageContext';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';

export function Footer() {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const { lang, option: langOption, setLang, t, x, categoryLabel, toolDisplayName } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [copiedContact, setCopiedContact] = useState<'none' | 'phone' | 'email'>('none');
  const [langOpen, setLangOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  const CONTACT_PHONE_DISPLAY = '770862978';
  const CONTACT_WHATSAPP_URL = `https://wa.me/967770862978?text=${encodeURIComponent(
    lang === 'ar' ? 'مرحباً، لدي استفسار بخصوص موقع Nova PDF' : 'Hello, I have a question about Nova PDF'
  )}`;
  const CONTACT_EMAIL = 'jgd854fjj@gmail.com';
  const CONTACT_GMAIL_URL = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    CONTACT_EMAIL
  )}&su=${encodeURIComponent(lang === 'ar' ? 'استفسار - Nova PDF' : 'Inquiry - Nova PDF')}`;

  const handleCopyContact = async (type: 'phone' | 'email', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedContact(type);
      setTimeout(() => setCopiedContact('none'), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Nova PDF',
          text: x.shareText,
          url: window.location.origin,
        });
        return;
      }
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <footer className="bg-[#0c171a] text-slate-300 no-print">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 pt-14 pb-10">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-8 text-sm">
          {/* Col 1 */}
          <div className="space-y-3">
            <h3 className="font-extrabold text-white text-[13px] tracking-wide">{t.productCol}</h3>
            <ul className="space-y-2.5 text-slate-400">
              <li>
                <Link to="/" className="hover:text-white transition-colors">
                  {t.home}
                </Link>
              </li>
              <li>
                <Link to="/merge-pdf" className="hover:text-white transition-colors">
                  {t.mergePdf}
                </Link>
              </li>
              <li>
                <Link to="/split-pdf" className="hover:text-white transition-colors">
                  {t.splitPdf}
                </Link>
              </li>
              <li>
                <Link to="/compress-pdf" className="hover:text-white transition-colors">
                  {t.compressPdf}
                </Link>
              </li>
              <li>
                <Link to="/sign-pdf" className="hover:text-white transition-colors">
                  {toolDisplayName('sign-pdf', 'توقيع PDF')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 2 */}
          <div className="space-y-3">
            <h3 className="font-extrabold text-white text-[13px] tracking-wide">{t.convertCol}</h3>
            <ul className="space-y-2.5 text-slate-400">
              <li>
                <Link to="/pdf-to-word" className="hover:text-white transition-colors">
                  {toolDisplayName('pdf-to-word', 'PDF إلى Word')}
                </Link>
              </li>
              <li>
                <Link to="/pdf-to-excel" className="hover:text-white transition-colors">
                  {toolDisplayName('pdf-to-excel', 'PDF إلى Excel')}
                </Link>
              </li>
              <li>
                <Link to="/pdf-to-images" className="hover:text-white transition-colors">
                  {toolDisplayName('pdf-to-images', 'PDF إلى صور')}
                </Link>
              </li>
              <li>
                <Link to="/images-to-pdf" className="hover:text-white transition-colors">
                  {toolDisplayName('images-to-pdf', 'صور إلى PDF')}
                </Link>
              </li>
              <li>
                <Link to="/ocr" className="hover:text-white transition-colors">
                  {toolDisplayName('ocr', 'التعرف الضوئي OCR')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 3 */}
          <div className="space-y-3">
            <h3 className="font-extrabold text-white text-[13px] tracking-wide">{t.sectionsCol}</h3>
            <ul className="space-y-2.5 text-slate-400">
              <li>
                <Link to="/?cat=تنظيم" className="hover:text-white transition-colors">
                  {categoryLabel('تنظيم')}
                </Link>
              </li>
              <li>
                <Link to="/?cat=تحرير" className="hover:text-white transition-colors">
                  {categoryLabel('تحرير')}
                </Link>
              </li>
              <li>
                <Link to="/?cat=أمان" className="hover:text-white transition-colors">
                  {categoryLabel('أمان')}
                </Link>
              </li>
              <li>
                <Link to="/?cat=إنشاء" className="hover:text-white transition-colors">
                  {categoryLabel('إنشاء')}
                </Link>
              </li>
              <li>
                <Link to="/?cat=ذكاء%20اصطناعي" className="hover:text-white transition-colors">
                  {categoryLabel('ذكاء اصطناعي')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 4 */}
          <div className="space-y-3">
            <h3 className="font-extrabold text-white text-[13px] tracking-wide">{t.legalCol}</h3>
            <ul className="space-y-2.5 text-slate-400">
              <li>
                <Link to="/about" className="hover:text-white transition-colors">
                  {lang === 'ar' ? 'من نحن' : 'About Us'}
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-white transition-colors">
                  {lang === 'ar' ? 'تواصل معنا' : 'Contact Us'}
                </Link>
              </li>
              <li>
                <Link to="/guides" className="hover:text-white transition-colors">
                  {lang === 'ar' ? 'الأدلة والشروحات' : 'PDF Guides'}
                </Link>
              </li>
              <li>
                <Link to="/privacy" className="hover:text-white transition-colors">
                  {t.privacy}
                </Link>
              </li>
              <li>
                <Link to="/terms" className="hover:text-white transition-colors">
                  {t.terms}
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 5 */}
          <div className="space-y-3">
            <h3 className="font-extrabold text-white text-[13px] tracking-wide">{t.accountCol}</h3>
            <ul className="space-y-2.5 text-slate-400">
              <li>
                <Link to="/login" className="hover:text-white transition-colors">
                  {t.login}
                </Link>
              </li>
              <li>
                <Link to="/?cat=المفضلة" className="hover:text-white transition-colors">
                  {t.favorites}
                </Link>
              </li>
              <li>
                <Link to="/arabic-fixer" className="hover:text-white transition-colors">
                  {toolDisplayName('arabic-fixer', 'مصحح النص العربي')}
                </Link>
              </li>
              <li>
                <Link to="/resume-builder" className="hover:text-white transition-colors">
                  {toolDisplayName('resume-builder', 'منشئ السيرة الذاتية')}
                </Link>
              </li>
            </ul>
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="mt-2 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-600 text-xs font-bold text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#2dd4bf]" />
                <span>{t.install}</span>
              </button>
            )}
          </div>
        </div>

        {/* Contact & Support Section (Direct WhatsApp + Gmail) */}
        <div className="mt-10 pt-8 border-t border-white/10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-extrabold text-white">
                {lang === 'ar' ? 'للتواصل والاستفسار المباشر' : 'Contact & Support'}
              </h3>
              <p className="text-xs text-slate-400">
                {lang === 'ar'
                  ? 'اضغط على الرقم للمراسلة الفورية عبر واتساب، أو على البريد الإلكتروني للمراسلة عبر تطبيق جيميل.'
                  : 'Tap the number to message directly on WhatsApp, or the email to compose directly in Gmail.'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              {/* WhatsApp */}
              <div className="flex items-center rounded-xl bg-white/5 border border-emerald-500/30 hover:border-emerald-400/70 transition-colors overflow-hidden">
                <a
                  href={CONTACT_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-emerald-500/15 transition-colors"
                >
                  <span className="w-7 h-7 rounded-lg bg-[#16a34a] text-white inline-flex items-center justify-center shrink-0">
                    <MessageCircle className="w-4 h-4" />
                  </span>
                  <span className="flex flex-col leading-tight">
                    <span className="text-[10px] font-semibold text-emerald-300">
                      {lang === 'ar' ? 'واتساب مباشر' : 'WhatsApp'}
                    </span>
                    <span dir="ltr" className="tabular-nums tracking-wide">
                      {CONTACT_PHONE_DISPLAY}
                    </span>
                  </span>
                </a>
                <button
                  type="button"
                  onClick={() => handleCopyContact('phone', CONTACT_PHONE_DISPLAY)}
                  aria-label={lang === 'ar' ? 'نسخ الرقم' : 'Copy phone'}
                  title={lang === 'ar' ? 'نسخ الرقم' : 'Copy phone'}
                  className="px-2.5 py-2.5 border-s border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {copiedContact === 'phone' ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* Gmail */}
              <div className="flex items-center rounded-xl bg-white/5 border border-rose-500/30 hover:border-rose-400/70 transition-colors overflow-hidden">
                <a
                  href={CONTACT_GMAIL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-rose-500/15 transition-colors"
                >
                  <span className="w-7 h-7 rounded-lg bg-[#ea4335] text-white inline-flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" />
                  </span>
                  <span className="flex flex-col leading-tight min-w-0">
                    <span className="text-[10px] font-semibold text-rose-300">
                      {lang === 'ar' ? 'مراسلة عبر جيميل' : 'Gmail'}
                    </span>
                    <span dir="ltr" className="truncate max-w-[200px]">
                      {CONTACT_EMAIL}
                    </span>
                  </span>
                </a>
                <button
                  type="button"
                  onClick={() => handleCopyContact('email', CONTACT_EMAIL)}
                  aria-label={lang === 'ar' ? 'نسخ البريد الإلكتروني' : 'Copy email'}
                  title={lang === 'ar' ? 'نسخ البريد الإلكتروني' : 'Copy email'}
                  className="px-2.5 py-2.5 border-s border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {copiedContact === 'email' ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom bar with interactive 10-language picker */}
        <div className="mt-6 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="relative" ref={pickerRef}>
              <button
                type="button"
                onClick={() => setLangOpen((v) => !v)}
                aria-expanded={langOpen}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-white/20 text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-[#2dd4bf]" />
                <span>{langOption.nativeName}</span>
                <ChevronUp className={`w-3.5 h-3.5 transition-transform ${langOpen ? '' : 'rotate-180'}`} />
              </button>

              {langOpen && (
                <div className="absolute bottom-full start-0 mb-2 w-60 rounded-xl bg-[#132226] border border-white/15 shadow-2xl p-1.5 z-50 max-h-72 overflow-y-auto">
                  <p className="px-2.5 py-1.5 text-[10px] font-bold text-slate-400">
                    {t.chooseLanguage}
                  </p>
                  {TOP_LANGUAGES.map((item) => {
                    const active = item.code === lang;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => {
                          setLang(item.code);
                          setLangOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          active ? 'bg-[#0f766e] text-white' : 'text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-6 h-5 rounded bg-white/10 text-[10px] font-black inline-flex items-center justify-center shrink-0">
                            {item.badge}
                          </span>
                          <span className="truncate">{item.nativeName}</span>
                        </span>
                        {active ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <span className="text-[10px] text-slate-400">{item.englishName}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/20 text-xs font-semibold text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{copied ? t.copied : t.share}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-white">
              <NovaLogoMark className="w-5 h-5 rounded-md" />
              <span>Nova PDF</span>
            </span>
            <span>·</span>
            <span>
              © {new Date().getFullYear()} — {t.rightsReserved}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

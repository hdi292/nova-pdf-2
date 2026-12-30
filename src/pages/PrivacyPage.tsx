import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { applyPageSeo } from '@/src/lib/seo';

export function PrivacyPage() {
  const { lang, isRtl, t, x } = useLanguage();
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  useEffect(() => {
    applyPageSeo({
      title: x.pageTitlePrivacy,
      description: x.privacySubtitle,
      lang,
      path: '/privacy',
    });
    window.scrollTo({ top: 0 });
  }, [x.pageTitlePrivacy, x.privacySubtitle, lang]);

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]"
      >
        <BackIcon className="w-4 h-4" />
        <span>{x.backHome}</span>
      </Link>

      <article className="nova-surface rounded-3xl p-6 sm:p-10 space-y-6 leading-8 text-slate-700 dark:text-slate-300">
        <header className="space-y-2 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-sm font-bold">
            <ShieldCheck className="w-5 h-5" />
            <span>{x.privacySubtitle}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            {t.privacy}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{x.lastUpdated}</p>
        </header>

        {x.privacySections.map((sec) => (
          <section key={sec.h} className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{sec.h}</h2>
            <p>{sec.p}</p>
          </section>
        ))}

        <section className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'ar'
              ? '5. استثناء معالجة النصوص الاختيارية (الترجمة، التلخيص الذكي، وترميم العربية)'
              : '5. Optional Text-Only Processing (Translation, AI Summary & Arabic Repair)'}
          </h2>
          <p>
            {lang === 'ar'
              ? 'لا تُرفع ملفات PDF نفسها أو أي مستندات أصلية إلى أي خادم في أي أداة على الموقع. الاستثناء الوحيد هو إرسال مقتطفات النص المستخرج فقط (دون الملف الأصلي ودون تخزين) عند استخدام أداة ترجمة PDF، أو تفعيل التلخيص/توليد الأسئلة بالذكاء الاصطناعي، أو الترميم الذكي للنص العربي التالف في ملفات Word/PDF، مع بقاء المعالجة المحلية داخل المتصفح متاحة دائماً.'
              : 'Original PDF files are never uploaded to any server by any tool. The sole exception is sending extracted plain-text snippets (never your document file and without storage) when you use PDF translation, optional AI synthesis/quiz generation, or smart Arabic text repair for corrupted PDF fonts, while local in-browser processing remains always available.'}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'ar'
              ? '6. ملفات تعريف الارتباط والإعلانات (Google AdSense)'
              : '6. Cookies & Third-Party Advertising (Google AdSense)'}
          </h2>
          <p>
            {lang === 'ar'
              ? 'في حال تفعيل إعلانات Google AdSense مستقبلاً لدعم استمرارية المنصة المجانية، قد يستخدم مزودو الطرف الثالث (بما في ذلك Google) ملفات تعريف الارتباط لعرض إعلانات ملائمة بناءً على زياراتك السابقة لهذا الموقع أو مواقع أخرى. يمكنك دائماً إيقاف الإعلانات المخصصة من خلال إعدادات إعلانات Google أو تعطيل ملفات تعريف الارتباط من متصفحك.'
              : 'If Google AdSense is enabled in the future to keep the platform free, third-party vendors including Google may use cookies to serve ads based on your prior visits to this site or other websites. You can opt out of personalized advertising anytime via Google Ad Settings or your browser cookie controls.'}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? '7. التواصل بخصوص الخصوصية' : '7. Privacy Inquiries'}
          </h2>
          <p>
            {lang === 'ar' ? (
              <>
                إذا كان لديك أي استفسار حول الخصوصية أو البيانات، يمكنك التواصل معنا مباشرة عبر{' '}
                <Link to="/contact" className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline">
                  صفحة تواصل معنا
                </Link>{' '}
                أو عبر البريد الإلكتروني{' '}
                <a
                  href="https://mail.google.com/mail/?view=cm&fs=1&to=jgd854fjj@gmail.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
                >
                  jgd854fjj@gmail.com
                </a>{' '}
                أو واتساب{' '}
                <a
                  href="https://wa.me/967770862978"
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
                >
                  770862978
                </a>
                .
              </>
            ) : (
              <>
                For any privacy-related question, reach out via our{' '}
                <Link to="/contact" className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline">
                  Contact Page
                </Link>
                , email{' '}
                <a
                  href="https://mail.google.com/mail/?view=cm&fs=1&to=jgd854fjj@gmail.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
                >
                  jgd854fjj@gmail.com
                </a>
                , or WhatsApp{' '}
                <a
                  href="https://wa.me/967770862978"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
                >
                  770862978
                </a>
                .
              </>
            )}
          </p>
        </section>
      </article>
    </main>
  );
}

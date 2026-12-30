import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, FileCheck2 } from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { applyPageSeo } from '@/src/lib/seo';

export function TermsPage() {
  const { lang, isRtl, t, x } = useLanguage();
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  useEffect(() => {
    applyPageSeo({
      title: x.pageTitleTerms,
      description: x.termsSubtitle,
      lang,
      path: '/terms',
    });
    window.scrollTo({ top: 0 });
  }, [x.pageTitleTerms, x.termsSubtitle, lang]);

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
          <div className="inline-flex items-center gap-2 text-[#0f766e] dark:text-[#2dd4bf] text-sm font-bold">
            <FileCheck2 className="w-5 h-5" />
            <span>{x.termsSubtitle}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            {t.terms}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{x.lastUpdated}</p>
        </header>

        {x.termsSections.map((sec) => (
          <section key={sec.h} className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{sec.h}</h2>
            <p>{sec.p}</p>
          </section>
        ))}
      </article>
    </main>
  );
}

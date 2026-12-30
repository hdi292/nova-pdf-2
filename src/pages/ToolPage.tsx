import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Search,
  Share2,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { AdSlot } from '@/src/components/AdSlot';
import { ToolBadge } from '@/src/components/ToolIcon';
import { ToolRunner } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { GROWTH_STRINGS } from '@/src/i18n/growthStrings';
import { EXTRA_FONT_TOOL_SLUGS, ensureExtraFontsLoaded } from '@/src/lib/lazyFonts';
import { isToolStrictlyLocal } from '@/src/lib/privacyGuard';
import { applyPageSeo } from '@/src/lib/seo';
import { getToolRichContent } from '@/src/lib/toolContent';
import { getToolBySlug, TOOLS } from '@/src/lib/toolsRegistry';

export function ToolPage() {
  const { tool: slug } = useParams<{ tool: string }>();
  const tool = slug ? getToolBySlug(slug) : undefined;
  const { isFavorite, toggleFavorite, recordToolVisit, setQuickSearchOpen } = useWorkflow();
  const { lang, isRtl, x, categoryLabel, toolDisplayName, toolDisplayDesc } = useLanguage();
  const g = GROWTH_STRINGS[lang];
  const [sharedCopied, setSharedCopied] = useState(false);

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (slug) {
      if (EXTRA_FONT_TOOL_SLUGS.has(slug)) {
        ensureExtraFontsLoaded();
      }
      recordToolVisit(slug);
      try {
        sessionStorage.setItem('nova-last-tool-slug', slug);
      } catch {
        // ignore storage errors
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    if (tool) {
      const displayName = toolDisplayName(tool.slug, tool.name);
      const displayDesc = toolDisplayDesc(tool.slug, tool.description);
      const title = lang === 'ar' ? tool.seoTitle : `${displayName} | Nova PDF`;
      const rich = getToolRichContent(tool, lang);
      applyPageSeo({
        title,
        description: displayDesc,
        lang,
        path: `/${tool.slug}`,
        toolSchema: {
          name: displayName,
          description: displayDesc,
          category: categoryLabel(tool.category),
          steps: lang === 'ar' ? tool.steps : [x.dropDefault, displayDesc, x.stepFinal],
        },
        faqs: rich.faqs,
      });
    } else {
      applyPageSeo({
        title: `${x.toolNotFound} — Nova PDF`,
        description: x.toolNotFoundDesc,
        lang,
        robots: 'noindex, nofollow',
      });
    }
  }, [tool, lang, toolDisplayName, toolDisplayDesc, categoryLabel, x.dropDefault, x.stepFinal, x.toolNotFound, x.toolNotFoundDesc]);

  const handleShareTool = async () => {
    if (!tool) return;
    const url = `${window.location.origin}/${tool.slug}`;
    const name = toolDisplayName(tool.slug, tool.name);
    const desc = toolDisplayDesc(tool.slug, tool.description);
    if (navigator.share) {
      try {
        await navigator.share({ title: `${name} — Nova PDF`, text: desc, url });
        return;
      } catch {
        // cancelled
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setSharedCopied(true);
      setTimeout(() => setSharedCopied(false), 2200);
    } catch {
      // clipboard blocked
    }
  };

  if (!tool) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center space-y-5">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          {x.toolNotFound}
        </h1>
        <p className="text-slate-600 dark:text-slate-300">
          {x.toolNotFoundDesc}
        </p>
        <Link to="/" className="nova-btn-primary">
          <BackIcon className="w-4 h-4" />
          <span>{x.backHome}</span>
        </Link>
      </main>
    );
  }

  const fav = isFavorite(tool.slug);
  const displayName = toolDisplayName(tool.slug, tool.name);
  const displayDesc = toolDisplayDesc(tool.slug, tool.description);
  const displayCat = categoryLabel(tool.category);
  const richContent = getToolRichContent(tool, lang);
  const currentIdx = TOOLS.findIndex((t) => t.slug === tool.slug);
  const prevTool = currentIdx >= 0 ? TOOLS[(currentIdx - 1 + TOOLS.length) % TOOLS.length] : null;
  const nextTool = currentIdx >= 0 ? TOOLS[(currentIdx + 1) % TOOLS.length] : null;
  const related = TOOLS.filter((t) => t.category === tool.category && t.slug !== tool.slug).slice(0, 3);

  return (
    <main className="max-w-5xl mx-auto px-3.5 sm:px-6 py-6 sm:py-8 space-y-8 min-w-0 overflow-x-clip">
      {/* Breadcrumb / Back */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-[#354c51] dark:text-slate-300 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]"
        >
          <BackIcon className="w-4 h-4" />
          <span>{x.allToolsLink}</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickSearchOpen(true)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#131d20] border border-[#dce6e4] dark:border-[#24363c] text-xs font-bold text-[#354c51] dark:text-slate-300 hover:border-[#0f766e] cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{x.anotherTool}</span>
          </button>

          <button
            type="button"
            onClick={handleShareTool}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#131d20] border border-[#dce6e4] dark:border-[#24363c] text-xs font-bold text-[#354c51] dark:text-slate-300 hover:border-[#0f766e] cursor-pointer"
          >
            {sharedCopied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Share2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {sharedCopied ? g.linkCopiedBtn : g.shareToolBtn}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleFavorite(tool.slug)}
            aria-label={fav ? x.removeFavAria : x.addFavAria}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              fav
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                : 'bg-white dark:bg-[#131d20] border-[#dce8e5] dark:border-[#213136] text-slate-600 dark:text-slate-300 hover:border-amber-400'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${fav ? 'fill-amber-500 text-amber-500' : ''}`} />
            <span>{fav ? x.inFavorites : x.favoriteShort}</span>
          </button>
        </div>
      </div>

      {/* Tool Header + Runner Card (single focal card) */}
      <section className="nova-surface rounded-2xl p-4 sm:p-8 space-y-6 min-w-0 overflow-x-clip">
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-[#e5efed] dark:border-[#213136]">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4 min-w-0">
            <ToolBadge slug={tool.slug} category={tool.category} iconName={tool.iconName} size="lg" />
            <div className="space-y-1">
              <p className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] tabular-nums">
                {displayCat} · {x.toolLabel} #{tool.id}
              </p>
              <h1 className="text-2xl sm:text-3xl font-black text-[#0f1f24] dark:text-white">
                {displayName}
              </h1>
              <p className="text-sm sm:text-base text-[#4e6368] dark:text-slate-300 leading-relaxed max-w-2xl">
                {displayDesc}
              </p>
            </div>
          </div>

          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5 shrink-0">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>
              {isToolStrictlyLocal(tool.slug)
                ? x.localProcessing
                : tool.slug === 'ai-summarize'
                ? lang === 'ar'
                  ? 'الملف محلي · يُرسل النص المستخرج فقط عند اختيار وضع AI'
                  : 'File stays local · extracted text sent only in AI mode'
                : lang === 'ar'
                ? 'الملف محلي · يُرسل النص المستخرج فقط للترجمة'
                : 'File stays local · text only sent to translate'}
            </span>
          </span>
        </header>

        <ToolRunner key={tool.slug} tool={tool} />
      </section>

      <AdSlot placement="topBanner" />

      {/* How-to-use section */}
      <section className="pt-6 border-t border-[#dce8e5] dark:border-[#213136] space-y-4">
        <h2 className="text-lg font-extrabold text-[#0f1f24] dark:text-white">
          {x.howToUse} {displayName}
        </h2>
        <ol className="space-y-2.5 text-sm sm:text-base text-slate-700 dark:text-slate-300 list-decimal list-inside leading-relaxed">
          {lang === 'ar' ? (
            tool.steps.map((step, i) => <li key={i}>{step}</li>)
          ) : (
            <>
              <li>{x.dropDefault}.</li>
              <li>{displayDesc}</li>
            </>
          )}
          <li>{x.stepFinal}</li>
        </ol>
      </section>

      {/* Practical Use Cases */}
      <section className="pt-6 border-t border-[#dce8e5] dark:border-[#213136] space-y-4">
        <h2 className="text-lg font-extrabold text-[#0f1f24] dark:text-white">
          {lang === 'ar' ? `حالات استخدام عملية لـ ${displayName}` : `Practical use cases for ${displayName}`}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {richContent.useCases.map((useCase, idx) => (
            <div
              key={idx}
              className="nova-surface rounded-xl p-4 flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0 mt-0.5" />
              <span>{useCase}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Tool FAQ */}
      <section className="pt-6 border-t border-[#dce8e5] dark:border-[#213136] space-y-3">
        <h2 className="text-lg font-extrabold text-[#0f1f24] dark:text-white">
          {lang === 'ar' ? 'الأسئلة الشائعة حول هذه الأداة' : 'Frequently asked questions'}
        </h2>
        <div className="space-y-2.5">
          {richContent.faqs.map((faq, idx) => (
            <details
              key={idx}
              className="group nova-surface rounded-xl px-4 py-3 text-sm"
            >
              <summary className="flex items-center justify-between gap-3 font-extrabold text-[#0f1f24] dark:text-white cursor-pointer list-none">
                <span>{faq.q}</span>
                <ChevronDown className="w-4 h-4 text-slate-500 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <p className="mt-2.5 pt-2.5 border-t border-[#e5efed] dark:border-[#213136] text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {faq.a}
              </p>
            </details>
          ))}
        </div>
      </section>

      {/* Related tools */}
      {related.length > 0 && (
        <section className="pt-6 border-t border-[#dce8e5] dark:border-[#213136] space-y-4">
          <h2 className="text-lg font-extrabold text-[#0f1f24] dark:text-white">
            {x.similarToolsIn} {displayCat}
          </h2>
          <div className="grid grid-cols-3 gap-2 sm:gap-3.5">
            {related.map((r) => (
              <Link
                key={r.slug}
                to={`/${r.slug}`}
                className="nova-surface rounded-xl p-2.5 sm:p-4 hover:border-[#8bb3ac] dark:hover:border-[#345058] hover:shadow-sm transition-all flex flex-col gap-1.5 sm:gap-2 min-w-0"
              >
                <ToolBadge slug={r.slug} category={r.category} iconName={r.iconName} size="sm" />
                <p className="text-[12px] sm:text-sm font-extrabold text-[#0f1f24] dark:text-white leading-snug line-clamp-2 break-words">
                  {toolDisplayName(r.slug, r.name)}
                </p>
                <p className="text-[10.5px] sm:text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                  {toolDisplayDesc(r.slug, r.description)}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <AdSlot placement="bottomContent" />

      {/* Previous / Next tool navigation */}
      {prevTool && nextTool && (
        <nav
          aria-label={lang === 'ar' ? 'التنقل بين الأدوات' : 'Tool navigation'}
          className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2"
        >
          <Link
            to={`/${prevTool.slug}`}
            className="nova-surface rounded-xl p-4 hover:border-[#0f766e]/60 transition-colors flex items-center gap-3 min-w-0"
          >
            <BackIcon className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-slate-400">
                {lang === 'ar' ? 'الأداة السابقة' : 'Previous tool'} #{prevTool.id}
              </p>
              <p className="text-sm font-extrabold text-[#0f1f24] dark:text-white truncate">
                {toolDisplayName(prevTool.slug, prevTool.name)}
              </p>
            </div>
          </Link>

          <Link
            to={`/${nextTool.slug}`}
            className="nova-surface rounded-xl p-4 hover:border-[#0f766e]/60 transition-colors flex items-center justify-end gap-3 text-end min-w-0"
          >
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-slate-400">
                {lang === 'ar' ? 'الأداة التالية' : 'Next tool'} #{nextTool.id}
              </p>
              <p className="text-sm font-extrabold text-[#0f1f24] dark:text-white truncate">
                {toolDisplayName(nextTool.slug, nextTool.name)}
              </p>
            </div>
            {isRtl ? (
              <ArrowLeft className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
            ) : (
              <ArrowRight className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
            )}
          </Link>
        </nav>
      )}
    </main>
  );
}

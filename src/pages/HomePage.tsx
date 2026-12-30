import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUp,
  ArrowUpLeft,
  Camera,
  Clock,
  FileCheck2,
  Lock,
  Search,
  ShieldCheck,
  Smartphone,
  Star,
  WifiOff,
  X,
} from 'lucide-react';
import { AdSlot } from '@/src/components/AdSlot';
import { GrowthSections } from '@/src/components/GrowthSections';
import { QuickDropBar } from '@/src/components/QuickDropBar';
import { NovaLogoMark, ToolBadge } from '@/src/components/ToolIcon';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';
import { applyPageSeo } from '@/src/lib/seo';
import { CATEGORIES, getToolBySlug, TOOLS, type ToolCategory } from '@/src/lib/toolsRegistry';

export function HomePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { lang, t, x, categoryLabel, toolDisplayName, toolDisplayDesc } = useLanguage();
  const { favorites, recentTools, removeRecentTool, setQuickSearchOpen } = useWorkflow();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<ToolCategory | 'الكل' | 'المفضلة'>('الكل');
  const [sortBy, setSortBy] = useState<'default' | 'alpha' | 'favs'>('default');
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [returnHighlightSlug, setReturnHighlightSlug] = useState<string | null>(null);

  useEffect(() => {
    applyPageSeo({
      title: x.pageTitleHome,
      description: t.heroSubtitle,
      lang,
      path: '/',
    });
  }, [x.pageTitleHome, t.heroSubtitle, lang]);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 650);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const lastSlug = sessionStorage.getItem('nova-last-tool-slug');
    const savedYRaw = sessionStorage.getItem('nova-home-scroll-y');
    if (!lastSlug && !savedYRaw) return;

    const timer = window.setTimeout(() => {
      const cardEl = lastSlug ? document.getElementById(`tool-card-${lastSlug}`) : null;
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'auto', block: 'center' });
        setReturnHighlightSlug(lastSlug);
        window.setTimeout(() => setReturnHighlightSlug(null), 1600);
      } else if (savedYRaw) {
        const y = Number(savedYRaw);
        if (Number.isFinite(y) && y > 0) {
          window.scrollTo({ top: y, behavior: 'auto' });
        }
      }
      sessionStorage.removeItem('nova-last-tool-slug');
      sessionStorage.removeItem('nova-home-scroll-y');
    }, 60);

    return () => window.clearTimeout(timer);
  }, []);

  const rememberToolExitPosition = (slug: string) => {
    try {
      sessionStorage.setItem('nova-last-tool-slug', slug);
      sessionStorage.setItem('nova-home-scroll-y', String(window.scrollY));
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    const catParam = searchParams.get('cat');
    if (catParam === 'المفضلة' || CATEGORIES.includes(catParam as ToolCategory)) {
      setActiveCategory(catParam as ToolCategory | 'المفضلة');
    } else if (!catParam) {
      setActiveCategory('الكل');
    }
    const qParam = searchParams.get('q');
    if (qParam !== null) {
      setQuery(qParam);
    }
  }, [searchParams]);

  const handleSelectCategory = (cat: ToolCategory | 'الكل' | 'المفضلة') => {
    setActiveCategory(cat);
    if (cat === 'الكل') {
      searchParams.delete('cat');
      setSearchParams(searchParams, { replace: true });
    } else {
      setSearchParams({ cat }, { replace: true });
    }
  };

  const recentToolDefs = useMemo(
    () =>
      recentTools
        .map((slug) => getToolBySlug(slug))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
        .slice(0, 5),
    [recentTools]
  );

  const favoriteToolDefs = useMemo(
    () =>
      favorites
        .map((slug) => getToolBySlug(slug))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
        .slice(0, 5),
    [favorites]
  );

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = TOOLS.filter((tool) => {
      if (activeCategory === 'المفضلة' && !favorites.includes(tool.slug)) return false;
      if (
        activeCategory !== 'الكل' &&
        activeCategory !== 'المفضلة' &&
        tool.category !== activeCategory
      ) {
        return false;
      }
      if (!q) return true;
      const locName = toolDisplayName(tool.slug, tool.name).toLowerCase();
      const locDesc = toolDisplayDesc(tool.slug, tool.description).toLowerCase();
      const locCat = categoryLabel(tool.category).toLowerCase();
      return (
        locName.includes(q) ||
        locDesc.includes(q) ||
        locCat.includes(q) ||
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q) ||
        tool.slug.toLowerCase().includes(q)
      );
    });
    if (sortBy === 'alpha') {
      return [...list].sort((a, b) =>
        toolDisplayName(a.slug, a.name).localeCompare(toolDisplayName(b.slug, b.name), lang)
      );
    }
    if (sortBy === 'favs') {
      return [...list].sort((a, b) => {
        const fa = favorites.includes(a.slug) ? 0 : 1;
        const fb = favorites.includes(b.slug) ? 0 : 1;
        return fa - fb || a.id - b.id;
      });
    }
    return list;
  }, [query, activeCategory, favorites, sortBy, lang, toolDisplayName, toolDisplayDesc, categoryLabel]);

  return (
    <main>
      {/* Top hero + category tabs + 5-column tools grid */}
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-12 space-y-8">
        {/* Hero */}
        <section className="text-center max-w-3xl mx-auto space-y-4">
          <h1 className="text-[28px] sm:text-[42px] font-black tracking-tight text-[#0f1f24] dark:text-white leading-[1.3] [text-wrap:balance]">
            {t.heroTitleA}{' '}
            <span className="text-[#0f766e] dark:text-[#2dd4bf]">{t.heroTitleAccent}</span>
            {t.heroTitleB ? ` ${t.heroTitleB}` : ''}
          </h1>

          <p className="text-base sm:text-[18px] text-[#4b6065] dark:text-slate-300 leading-relaxed max-w-2xl mx-auto">
            {t.heroSubtitle}
          </p>

          {/* Compact search input — logical start/end spacing for both RTL & LTR */}
          <div className="max-w-lg mx-auto pt-2 relative">
            <Search className="w-[18px] h-[18px] text-[#6a8186] absolute start-4 top-1/2 -translate-y-1/2 mt-1 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              className="w-full h-12 ps-11 pe-4 sm:pe-20 rounded-xl bg-white dark:bg-[#131d20] border border-[#d2dfdc] dark:border-[#24363c] text-[#0f1f24] dark:text-slate-100 shadow-[0_2px_8px_rgba(15,31,36,0.03)] focus:outline-none focus:border-[#0f766e] focus:ring-3 focus:ring-[#0f766e]/14 text-sm"
            />
            <button
              type="button"
              onClick={() => setQuickSearchOpen(true)}
              aria-label={x.quickSearchAria}
              className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md border border-[#d6e2e0] dark:border-[#2c4047] bg-[#f6faf9] dark:bg-[#182529] text-[11px] font-mono text-[#4b6065] dark:text-slate-300 hover:border-[#0f766e] absolute end-2.5 top-1/2 -translate-y-1/2 mt-1 cursor-pointer"
            >
              Ctrl+K
            </button>
          </div>
        </section>

        {/* Smart Quick Drop file router */}
        <QuickDropBar />

        {/* Reserved top banner slot (renders nothing unless VITE_ADSENSE_ENABLED=true) */}
        <AdSlot placement="topBanner" />

        {/* Interactive Category Filter Controls */}
        <section
          aria-label={x.categoriesAria}
          className="flex flex-wrap items-center justify-center gap-2"
        >
          {(['الكل', 'المفضلة', ...CATEGORIES] as const).map((cat) => {
            const active = activeCategory === cat;
            const count =
              cat === 'الكل'
                ? TOOLS.length
                : cat === 'المفضلة'
                ? favorites.length
                : TOOLS.filter((t) => t.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleSelectCategory(cat)}
                className={`min-h-[40px] px-3.5 rounded-xl text-[13px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#0f292e] dark:bg-[#2dd4bf] text-white dark:text-[#081518]'
                    : 'bg-white dark:bg-[#131d20] text-[#354c51] dark:text-slate-200 border border-[#d6e2e0] dark:border-[#24363c] hover:border-[#0f766e]/50 dark:hover:border-[#2dd4bf]/50'
                }`}
              >
                {cat === 'المفضلة' && (
                  <Star
                    className={`w-3.5 h-3.5 ${
                      active
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-amber-500 fill-amber-500'
                    }`}
                  />
                )}
                <span>
                  {cat === 'الكل'
                    ? t.allCat
                    : cat === 'المفضلة'
                    ? t.favCat
                    : categoryLabel(cat)}
                </span>
                <span
                  className={`text-[11px] tabular-nums ${
                    active ? 'text-white/75 dark:text-[#081518]/70' : 'text-slate-400'
                  }`}
                >
                  · {count}
                </span>
              </button>
            );
          })}
        </section>

        {/* Quick Access: Recently used & Favorites stored locally */}
        {(recentToolDefs.length > 0 || favoriteToolDefs.length > 0) &&
          !query &&
          activeCategory === 'الكل' && (
            <div className="space-y-4">
              {favoriteToolDefs.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-xs font-extrabold text-[#4b6065] dark:text-slate-400 flex items-center gap-1.5">
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      <span>
                        {lang === 'ar' ? 'أدواتك المفضلة' : 'Pinned Favorites'}
                      </span>
                    </h2>
                    {favorites.length > 5 && (
                      <button
                        type="button"
                        onClick={() => handleSelectCategory('المفضلة')}
                        className="text-[11px] font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                      >
                        {lang === 'ar' ? `عرض الكل (${favorites.length})` : `View all (${favorites.length})`}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
                    {favoriteToolDefs.map((tool) => (
                      <Link
                        key={`fav-${tool.slug}`}
                        to={`/${tool.slug}`}
                        onClick={() => rememberToolExitPosition(tool.slug)}
                        className="bg-amber-50/50 dark:bg-[#161c14] border border-amber-200/80 dark:border-amber-900/50 rounded-xl px-2 py-2 sm:px-3 sm:py-2.5 flex items-center gap-1.5 sm:gap-2.5 min-w-0 hover:border-amber-400 transition-colors"
                      >
                        <ToolBadge
                          slug={tool.slug}
                          category={tool.category}
                          iconName={tool.iconName}
                          size="xs"
                        />
                        <span className="text-[11px] sm:text-[13px] font-bold text-[#0f1f24] dark:text-white truncate">
                          {toolDisplayName(tool.slug, tool.name)}
                        </span>
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              {recentToolDefs.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="text-xs font-extrabold text-[#4b6065] dark:text-slate-400 flex items-center gap-1.5 px-1">
                    <Clock className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                    <span>{t.recentlyUsed}</span>
                  </h2>
                  <div className="grid grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 pt-1">
                    {recentToolDefs.map((tool) => (
                      <div key={tool.slug} className="relative min-w-0">
                        <Link
                          to={`/${tool.slug}`}
                          onClick={() => rememberToolExitPosition(tool.slug)}
                          className="bg-white dark:bg-[#131d20] border border-[#e0e9e7] dark:border-[#213136] rounded-xl px-2 py-2 sm:px-3 sm:py-2.5 flex items-center gap-1.5 sm:gap-2.5 min-w-0 hover:border-[#0f766e]/60 transition-colors"
                        >
                          <ToolBadge
                            slug={tool.slug}
                            category={tool.category}
                            iconName={tool.iconName}
                            size="xs"
                          />
                          <span className="text-[11px] sm:text-[13px] font-bold text-[#0f1f24] dark:text-white truncate">
                            {toolDisplayName(tool.slug, tool.name)}
                          </span>
                        </Link>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            removeRecentTool(tool.slug);
                          }}
                          aria-label={
                            lang === 'ar'
                              ? `حذف ${toolDisplayName(tool.slug, tool.name)} من الأخيرة`
                              : `Remove ${toolDisplayName(tool.slug, tool.name)} from recent`
                          }
                          title={lang === 'ar' ? 'حذف من الأخيرة' : 'Remove from recent'}
                          className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-white dark:bg-[#1a282d] border border-[#d6e2e0] dark:border-[#344b52] text-slate-500 dark:text-slate-300 hover:text-rose-600 hover:border-rose-300 dark:hover:text-rose-400 shadow-xs flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

        {/* Results count & sort toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
          <p className="font-bold text-[#4b6065] dark:text-slate-400 tabular-nums">
            {lang === 'ar'
              ? `عرض ${filteredTools.length} من ${TOOLS.length} أداة`
              : `Showing ${filteredTools.length} of ${TOOLS.length} tools`}
            {query.trim() && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="ms-2 text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
              >
                {lang === 'ar' ? 'مسح البحث' : 'Clear search'}
              </button>
            )}
          </p>
          <div className="flex items-center gap-2">
            <label htmlFor="nova-sort" className="text-slate-500 dark:text-slate-400 font-semibold">
              {lang === 'ar' ? 'الترتيب:' : 'Sort:'}
            </label>
            <select
              id="nova-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'default' | 'alpha' | 'favs')}
              className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#131d20] border border-[#d6e2e0] dark:border-[#24363c] text-xs font-bold text-[#162a2f] dark:text-slate-200 cursor-pointer"
            >
              <option value="default">{lang === 'ar' ? 'الافتراضي' : 'Default'}</option>
              <option value="favs">{lang === 'ar' ? 'المفضلة أولاً' : 'Favorites first'}</option>
              <option value="alpha">{lang === 'ar' ? 'أبجدياً' : 'Alphabetical'}</option>
            </select>
          </div>
        </div>

        {/* Responsive Tools Grid: compact 3-col on mobile, clean 5-col on wide desktop */}
        {filteredTools.length === 0 ? (
          <div className="nova-surface rounded-2xl p-12 text-center space-y-4">
            <p className="text-base font-bold text-[#0f1f24] dark:text-slate-100">
              {activeCategory === 'المفضلة' ? t.noFavs : t.noResults}
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                handleSelectCategory('الكل');
              }}
              className="nova-btn-secondary"
            >
              {t.showAllTools} ({TOOLS.length})
            </button>
          </div>
        ) : (
          <section className="grid grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3.5">
            {filteredTools.map((tool) => (
              <Link
                key={tool.slug}
                id={`tool-card-${tool.slug}`}
                to={`/${tool.slug}`}
                onClick={() => rememberToolExitPosition(tool.slug)}
                className={`group relative bg-white dark:bg-[#131d20] border rounded-xl p-2.5 sm:p-4 flex flex-col gap-2 sm:gap-3 hover:border-[#8bb3ac] dark:hover:border-[#345058] hover:shadow-[0_10px_24px_rgba(15,41,46,0.07)] dark:hover:shadow-[0_12px_28px_rgba(0,0,0,0.4)] hover:-translate-y-0.5 transition-[transform,box-shadow,border-color] duration-200 min-h-[114px] sm:min-h-[156px] min-w-0 ${
                  returnHighlightSlug === tool.slug
                    ? 'border-[#0f766e] dark:border-[#2dd4bf] ring-2 ring-[#0f766e]/40 dark:ring-[#2dd4bf]/40 shadow-md'
                    : 'border-[#dce8e5] dark:border-[#213136]'
                }`}
              >
                <div className="flex items-start justify-between gap-1 sm:gap-2">
                  <ToolBadge
                    slug={tool.slug}
                    category={tool.category}
                    iconName={tool.iconName}
                    size="card"
                  />
                </div>

                <div className="flex-1 flex flex-col gap-1 sm:gap-1.5 min-w-0">
                  <h2 className="text-[12px] sm:text-[15px] font-extrabold text-[#0f1f24] dark:text-white leading-[1.3] sm:leading-snug line-clamp-2 break-words group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] transition-colors">
                    {toolDisplayName(tool.slug, tool.name)}
                  </h2>
                  <p className="text-[10.5px] sm:text-[12.5px] leading-[1.35] sm:leading-[1.55] text-[#556a6f] dark:text-slate-400 line-clamp-2 sm:line-clamp-3">
                    {toolDisplayDesc(tool.slug, tool.description)}
                  </p>
                </div>
              </Link>
            ))}
          </section>
        )}
      </div>

      {/* 3-Column Feature Showcase Cards (cool sage, ocean, slate tints) */}
      <section className="max-w-[1400px] mx-auto px-4 sm:px-6 pb-16 pt-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Card 1: Offline Desktop/PWA */}
          <div className="group rounded-2xl overflow-hidden bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#213136] flex flex-col hover:shadow-[0_12px_28px_rgba(15,41,46,0.07)] transition-shadow">
            <div className="h-44 bg-[#e9f4f2] dark:bg-[#112225] px-6 pt-6 flex items-end justify-center overflow-hidden">
              <div className="w-full max-w-[270px] rounded-t-xl bg-white dark:bg-[#0e1619] border border-b-0 border-[#d5e5e2] dark:border-[#24363c] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-[#eaf1ef] dark:border-[#1c2b30]">
                  <div className="flex items-center gap-1.5">
                    <NovaLogoMark className="w-4 h-4 rounded-sm" />
                    <span className="text-[10px] font-bold text-[#0f1f24] dark:text-slate-200">Nova PDF</span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0f766e] dark:text-[#2dd4bf]">
                    <WifiOff className="w-3 h-3" />
                    <span>{x.localBadge}</span>
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-1 space-y-1.5">
                    <div className="h-2.5 rounded bg-teal-100 dark:bg-teal-950/60 w-full" />
                    <div className="h-2.5 rounded bg-slate-100 dark:bg-slate-800 w-4/5" />
                    <div className="h-2.5 rounded bg-slate-100 dark:bg-slate-800 w-3/4" />
                  </div>
                  <div className="col-span-2 rounded-lg bg-[#f4f8f7] dark:bg-[#132024] border border-[#e3eeec] dark:border-[#213136] p-2.5 space-y-1.5">
                    <div className="h-2 rounded bg-teal-200/80 dark:bg-teal-900/60 w-4/5" />
                    <div className="h-1.5 rounded bg-slate-200 dark:bg-slate-700 w-full" />
                    <div className="h-1.5 rounded bg-slate-200 dark:bg-slate-700 w-2/3" />
                  </div>
                </div>
              </div>
            </div>
            <div className="p-6 flex flex-col flex-1 gap-2">
              <h3 className="text-lg font-extrabold text-[#0f1f24] dark:text-white">
                {t.feat1Title}
              </h3>
              <p className="text-sm text-[#4e6368] dark:text-slate-400 leading-relaxed flex-1">
                {t.feat1Desc}
              </p>
              <div className="pt-3 flex items-center justify-between">
                {!isInstalled && isInstallable ? (
                  <button
                    type="button"
                    onClick={install}
                    className="text-sm font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                  >
                    {t.installApp}
                  </button>
                ) : (
                  <Link
                    to="/compress-pdf"
                    className="text-sm font-bold text-[#162a2f] dark:text-slate-200 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]"
                  >
                    {t.feat1Cta}
                  </Link>
                )}
                <ArrowUpLeft className="w-5 h-5 text-[#162a2f] dark:text-slate-300 group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </div>
            </div>
          </div>

          {/* Card 2: Mobile Ready / Camera Scanner */}
          <div className="group rounded-2xl overflow-hidden bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#213136] flex flex-col hover:shadow-[0_12px_28px_rgba(15,41,46,0.07)] transition-shadow">
            <div className="h-44 bg-[#eaf2f8] dark:bg-[#13202b] px-6 pt-5 flex items-end justify-center overflow-hidden">
              <div className="w-[148px] rounded-t-2xl bg-white dark:bg-[#0e1619] border-[2px] border-b-0 border-[#cfe0ec] dark:border-[#24363c] p-3 space-y-2">
                <div className="w-10 h-1 rounded-full bg-slate-200 dark:bg-slate-700 mx-auto" />
                <div className="rounded-lg bg-sky-50 dark:bg-sky-950/40 p-2 flex items-center justify-center gap-1.5 border border-sky-100 dark:border-sky-900/50">
                  <Smartphone className="w-4 h-4 text-[#0284c7]" />
                  <Camera className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                </div>
                <div className="space-y-1.5 pt-1">
                  <div className="h-2 rounded bg-slate-200 dark:bg-slate-700 w-full" />
                  <div className="h-2 rounded bg-slate-200 dark:bg-slate-700 w-4/5" />
                  <div className="h-5 rounded bg-[#0f766e] w-full mt-2 flex items-center justify-center text-[9px] font-bold text-white">
                    {x.convertToPdfBadge}
                  </div>
                </div>
              </div>
            </div>
            <div className="p-6 flex flex-col flex-1 gap-2">
              <h3 className="text-lg font-extrabold text-[#0f1f24] dark:text-white">
                {t.feat2Title}
              </h3>
              <p className="text-sm text-[#4e6368] dark:text-slate-400 leading-relaxed flex-1">
                {t.feat2Desc}
              </p>
              <div className="pt-3 flex items-center justify-between">
                <Link
                  to="/scan-to-pdf"
                  className="text-sm font-bold text-[#162a2f] dark:text-slate-200 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]"
                >
                  {t.feat2Cta}
                </Link>
                <ArrowUpLeft className="w-5 h-5 text-[#162a2f] dark:text-slate-300 group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </div>
            </div>
          </div>

          {/* Card 3: Preview + Chaining Workflow */}
          <div className="group rounded-2xl overflow-hidden bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#213136] flex flex-col hover:shadow-[0_12px_28px_rgba(15,41,46,0.07)] transition-shadow">
            <div className="h-44 bg-[#edf2f5] dark:bg-[#151e24] px-6 pt-6 flex items-end justify-center overflow-hidden">
              <div className="w-full max-w-[270px] flex items-end gap-2">
                <div className="flex-1 rounded-t-xl bg-white dark:bg-[#0e1619] border border-b-0 border-[#d5dfe4] dark:border-[#24363c] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-[#4e6368] dark:text-slate-400">{x.previewTitle}</span>
                    <NovaLogoMark className="w-4 h-4 rounded-sm" />
                  </div>
                  <div className="h-12 rounded-md border border-dashed border-[#b6cbc8] dark:border-[#2d454c] flex items-center justify-center">
                    <span className="font-amiri text-base text-[#1c383e] dark:text-slate-300">
                      {x.previewSignBadge}
                    </span>
                  </div>
                  <div className="h-2 rounded bg-slate-200 dark:bg-slate-700 w-3/4" />
                </div>
                <div className="w-28 rounded-t-xl bg-[#0c171a] dark:bg-[#081012] p-2.5 text-[10px] font-semibold text-slate-200 space-y-1.5 border border-b-0 border-[#21353c]">
                  <p className="text-[#2dd4bf] tabular-nums">1. {t.mergePdf}</p>
                  <p className="tabular-nums">2. {t.compressPdf}</p>
                  <p className="tabular-nums text-amber-300">3. {toolDisplayName('sign-pdf', 'توقيع PDF')}</p>
                </div>
              </div>
            </div>
            <div className="p-6 flex flex-col flex-1 gap-2">
              <h3 className="text-lg font-extrabold text-[#0f1f24] dark:text-white">
                {t.feat3Title}
              </h3>
              <p className="text-sm text-[#4e6368] dark:text-slate-400 leading-relaxed flex-1">
                {t.feat3Desc}
              </p>
              <div className="pt-3 flex items-center justify-between">
                <Link
                  to="/sign-pdf"
                  className="text-sm font-bold text-[#162a2f] dark:text-slate-200 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]"
                >
                  {t.feat3Cta}
                </Link>
                <ArrowUpLeft className="w-5 h-5 text-[#162a2f] dark:text-slate-300 group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Trust Headline + Technical Guarantees Strip */}
      <section className="bg-white dark:bg-[#10181b] border-t border-[#dce8e5] dark:border-[#213136] py-14 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto text-center space-y-5">
          <h2 className="text-2xl sm:text-[32px] font-black text-[#0f1f24] dark:text-white tracking-tight">
            {t.trustTitle}
          </h2>
          <p className="text-sm sm:text-base text-[#4e6368] dark:text-slate-400 max-w-2xl mx-auto leading-relaxed">
            {t.trustDesc}
          </p>

          <div className="pt-6 flex flex-wrap items-center justify-center gap-x-12 gap-y-6 text-[#274147] dark:text-slate-300">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 stroke-[1.75] text-[#0f766e] dark:text-[#2dd4bf]" />
              <div className="text-start leading-tight">
                <p className="text-sm font-black tabular-nums text-[#0f1f24] dark:text-white">100%</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t.localLabel}</p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <Lock className="w-6 h-6 stroke-[1.75] text-[#0f766e] dark:text-[#2dd4bf]" />
              <div className="text-start leading-tight">
                <p className="text-sm font-black tabular-nums text-[#0f1f24] dark:text-white">AES-256</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t.aesLabel}</p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <FileCheck2 className="w-6 h-6 stroke-[1.75] text-[#0f766e] dark:text-[#2dd4bf]" />
              <div className="text-start leading-tight">
                <p className="text-sm font-black text-[#0f1f24] dark:text-white">PDF / PDF-A</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t.standardLabel}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Growth sections: real stats, workflow recipes, comparison, FAQ, share banner */}
      <GrowthSections />

      {/* Bottom content reserved AdSense slot */}
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 pb-10">
        <AdSlot placement="bottomContent" />
      </div>

      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Scroll to top"
          className="fixed bottom-5 end-5 z-30 w-11 h-11 rounded-full bg-[#0f766e] hover:bg-[#115e59] text-white shadow-lg flex items-center justify-center transition-transform hover:-translate-y-0.5 cursor-pointer"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      )}
    </main>
  );
}

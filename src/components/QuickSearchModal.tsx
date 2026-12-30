import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Search, X } from 'lucide-react';
import { ToolBadge } from '@/src/components/ToolIcon';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { TOOLS } from '@/src/lib/toolsRegistry';

export function QuickSearchModal() {
  const navigate = useNavigate();
  const { quickSearchOpen, setQuickSearchOpen } = useWorkflow();
  const { isRtl, x, categoryLabel, toolDisplayName, toolDisplayDesc } = useLanguage();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const GoIcon = isRtl ? ArrowLeft : ArrowRight;

  useEffect(() => {
    if (quickSearchOpen) {
      document.body.style.overflow = 'hidden';
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [quickSearchOpen]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TOOLS.slice(0, 12);
    return TOOLS.filter((t) => {
      const locName = toolDisplayName(t.slug, t.name).toLowerCase();
      const locDesc = toolDisplayDesc(t.slug, t.description).toLowerCase();
      const locCat = categoryLabel(t.category).toLowerCase();
      return (
        locName.includes(q) ||
        locDesc.includes(q) ||
        locCat.includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q)
      );
    }).slice(0, 15);
  }, [query, toolDisplayName, toolDisplayDesc, categoryLabel]);

  if (!quickSearchOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-slate-950/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={x.quickSearchTitle}
      onClick={() => setQuickSearchOpen(false)}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#131d20] border border-[#dce8e5] dark:border-[#213136] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 border-b border-[#e5efed] dark:border-[#213136]">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={x.quickSearchPlaceholder}
            className="w-full h-13 bg-transparent text-[#0f1f24] dark:text-white text-sm sm:text-base focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setQuickSearchOpen(false)}
            aria-label={x.closeSearch}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-[#eef4f2] dark:divide-[#1f2e33]">
          {matches.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">{x.noMatches}</p>
          ) : (
            matches.map((tool) => (
              <button
                key={tool.slug}
                type="button"
                onClick={() => {
                  setQuickSearchOpen(false);
                  navigate(`/${tool.slug}`);
                }}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-start hover:bg-[#f4f8f7] dark:hover:bg-[#182529] transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ToolBadge
                    slug={tool.slug}
                    category={tool.category}
                    iconName={tool.iconName}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0f1f24] dark:text-white group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] truncate">
                      {toolDisplayName(tool.slug, tool.name)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {categoryLabel(tool.category)} · {toolDisplayDesc(tool.slug, tool.description)}
                    </p>
                  </div>
                </div>
                <GoIcon className="w-4 h-4 text-slate-300 group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] shrink-0" />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

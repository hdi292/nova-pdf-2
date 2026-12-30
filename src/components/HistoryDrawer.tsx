import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Trash2, X } from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { formatBytes } from '@/src/lib/pdf';

export function HistoryDrawer() {
  const { history, clearHistory, historyOpen, setHistoryOpen } = useWorkflow();
  const { lang, x, toolDisplayName } = useLanguage();

  useEffect(() => {
    if (historyOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [historyOpen]);

  if (!historyOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end no-print"
      role="dialog"
      aria-modal="true"
      aria-label={x.historyTitle}
    >
      <div
        className="fixed inset-0 bg-slate-950/55"
        onClick={() => setHistoryOpen(false)}
      />
      <aside className="relative z-10 w-[340px] max-w-[90vw] bg-white dark:bg-[#131d20] h-[100dvh] max-h-full shadow-2xl border-s border-[#dfe8e6] dark:border-[#213136] flex flex-col">
        <div className="p-4 border-b border-[#dfe8e6] dark:border-[#213136] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#0f766e] dark:text-[#2dd4bf]" />
            <h2 className="font-bold text-[#0f1f24] dark:text-white">{x.historyTitle}</h2>
          </div>
          <button
            type="button"
            onClick={() => setHistoryOpen(false)}
            aria-label={x.closeHistory}
            className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
          {x.historyPrivacyNote}
        </p>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {history.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {x.historyEmpty}
            </p>
          ) : (
            history.map((item) => (
              <Link
                key={item.id}
                to={`/${item.toolSlug}`}
                onClick={() => setHistoryOpen(false)}
                className="block p-4 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#0f766e] dark:text-[#2dd4bf]">
                    {toolDisplayName(item.toolSlug, item.toolName)}
                  </span>
                  <span className="text-slate-400 tabular-nums">
                    {new Date(item.createdAt).toLocaleTimeString(lang, {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p dir="auto" className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {item.fileName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatBytes(item.sizeBytes)}
                  {item.pageCount ? ` · ${item.pageCount} ${x.pagesWord}` : ''}
                </p>
              </Link>
            ))
          )}
        </div>

        {history.length > 0 && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={clearHistory}
              className="w-full nova-btn-secondary text-rose-600 dark:text-rose-400"
            >
              <Trash2 className="w-4 h-4" />
              <span>{x.clearHistory}</span>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

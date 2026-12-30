import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Info, Keyboard, Mail, X } from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const { lang } = useLanguage();
  const isAr = lang === 'ar';

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const items = isAr
    ? [
        { keys: ['Ctrl', 'K'], label: 'فتح البحث السريع في الأدوات الـ 55' },
        { keys: ['?'], label: 'إظهار أو إخفاء قائمة الاختصارات' },
        { keys: ['←', '→'], label: 'التنقل بين صفحات PDF داخل المعاينة' },
        { keys: ['Esc'], label: 'إغلاق القوائم والنوافذ المنبثقة' },
      ]
    : [
        { keys: ['Ctrl', 'K'], label: 'Open quick search across all 55 tools' },
        { keys: ['?'], label: 'Toggle this shortcuts guide' },
        { keys: ['←', '→'], label: 'Navigate pages inside PDF preview' },
        { keys: ['Esc'], label: 'Close open menus or dialogs' },
      ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'اختصارات لوحة المفاتيح' : 'Keyboard Shortcuts'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131d20] border border-[#dfe8e6] dark:border-[#24363c] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#e5efed] dark:border-[#213136] flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-extrabold text-base">
            <Keyboard className="w-5 h-5 text-[#0f766e] dark:text-[#2dd4bf]" />
            <span>{isAr ? 'اختصارات لوحة المفاتيح' : 'Keyboard Shortcuts'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-2.5">
          {items.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 rounded-xl bg-[#f8fbfa] dark:bg-[#0e1619] border border-[#e5efed] dark:border-[#213136] px-3.5 py-2.5"
            >
              <span className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
                {row.label}
              </span>
              <span dir="ltr" className="inline-flex items-center gap-1 shrink-0">
                {row.keys.map((k) => (
                  <kbd
                    key={k}
                    className="min-w-[26px] px-2 py-0.5 rounded-md bg-white dark:bg-[#1a282d] border border-[#cfdcd9] dark:border-[#324950] text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200 text-center shadow-2xs"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>

        <div className="px-5 py-3.5 bg-[#f4f7f6] dark:bg-[#0e1619] border-t border-[#e5efed] dark:border-[#213136] flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
          <Link
            to="/guides"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{isAr ? 'الأدلة والشروحات' : 'Guides'}</span>
          </Link>
          <Link
            to="/about"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:underline"
          >
            <Info className="w-3.5 h-3.5" />
            <span>{isAr ? 'من نحن' : 'About'}</span>
          </Link>
          <Link
            to="/contact"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:underline"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>{isAr ? 'تواصل معنا' : 'Contact'}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

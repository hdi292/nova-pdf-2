import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error('App ErrorBoundary caught:', error.name, info.componentStack ? '[boundary]' : '');
    }
  }

  render() {
    if (this.state.hasError) {
      const dir =
        typeof document !== 'undefined' && document.documentElement.dir === 'ltr' ? 'ltr' : 'rtl';
      const isAr = dir === 'rtl';
      return (
        <div
          dir={dir}
          className="min-h-screen flex items-center justify-center bg-[#f4f7f6] dark:bg-[#0b1214] px-6 py-12"
        >
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#131d20] border border-[#dfe8e6] dark:border-[#213136] p-8 text-center shadow-sm space-y-4">
            <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-extrabold text-[#0f1f24] dark:text-white">
              {isAr ? 'حدث خطأ غير متوقع' : 'An unexpected error occurred'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {isAr
                ? 'لا تقلق، ملفاتك المحلية لم تتأثر. يمكنك إعادة تحميل الصفحة والمتابعة فوراً.'
                : 'Your local files were not affected. Reload the page to continue safely.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="nova-btn-primary inline-flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{isAr ? 'إعادة تحميل الصفحة' : 'Reload Page'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

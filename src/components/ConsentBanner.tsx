import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';

const CONSENT_KEY = 'nova-cookie-notice-v1';

export function ConsentBanner() {
  const { lang } = useLanguage();
  const isAr = lang === 'ar';
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CONSENT_KEY);
      if (!saved) {
        setVisible(true);
      }
    } catch {
      // storage blocked
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(CONSENT_KEY, 'accepted');
    } catch {
      // ignore
    }
    setVisible(false);
  };

  return (
    <div
      className="fixed bottom-3 inset-x-3 sm:inset-x-auto sm:start-4 sm:max-w-md z-40 rounded-2xl bg-[#0c171a]/95 backdrop-blur-md text-white border border-white/15 shadow-2xl p-4 no-print"
      role="region"
      aria-label={isAr ? 'إشعار الخصوصية والتخزين المحلي' : 'Privacy and local storage notice'}
    >
      <div className="flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#2dd4bf] shrink-0 mt-0.5" />
        <div className="space-y-2.5 text-xs leading-relaxed text-slate-200">
          <p>
            {isAr
              ? 'ملفاتك تُعالج محلياً داخل متصفحك. نستخدم التخزين المحلي لحفظ إعداداتك (اللغة، الوضع الليلي، المفضلة)، وقد نستخدم ملفات تعريف الارتباط مستقبلاً عند تفعيل الإعلانات.'
              : 'Your files are processed locally inside your browser. We use local storage for preferences (language, dark mode, favorites) and may use standard cookies if ads are enabled in the future.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={dismiss}
              className="px-3.5 py-1.5 rounded-lg bg-[#0f766e] hover:bg-[#115e59] text-white font-bold text-xs transition-colors cursor-pointer"
            >
              {isAr ? 'حسناً، فهمت' : 'Got it'}
            </button>
            <Link
              to="/privacy"
              onClick={dismiss}
              className="px-3 py-1.5 rounded-lg border border-white/20 hover:bg-white/10 text-slate-100 font-semibold text-xs transition-colors"
            >
              {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

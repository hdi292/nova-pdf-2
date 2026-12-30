import { Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ConsentBanner } from '@/src/components/ConsentBanner';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { Footer } from '@/src/components/Footer';
import { Header } from '@/src/components/Header';
import { HistoryDrawer } from '@/src/components/HistoryDrawer';
import { QuickSearchModal } from '@/src/components/QuickSearchModal';
import { ShortcutsModal } from '@/src/components/ShortcutsModal';
import { AuthProvider } from '@/src/contexts/AuthContext';
import { LanguageProvider } from '@/src/contexts/LanguageContext';
import { WorkflowProvider } from '@/src/contexts/WorkflowContext';
import { HomePage } from '@/src/pages/HomePage';
import { ToolPage } from '@/src/pages/ToolPage';
import { hasAnyCachedFiles } from '@/src/lib/fileCache';
import { lazyWithRetry } from '@/src/lib/lazyWithRetry';

const AboutPage = lazyWithRetry(() =>
  import('@/src/pages/AboutPage').then((m) => ({ default: m.AboutPage }))
);
const ContactPage = lazyWithRetry(() =>
  import('@/src/pages/ContactPage').then((m) => ({ default: m.ContactPage }))
);
const GuidesPage = lazyWithRetry(() =>
  import('@/src/pages/GuidesPage').then((m) => ({ default: m.GuidesPage }))
);
const LoginPage = lazyWithRetry(() =>
  import('@/src/pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const PrivacyPage = lazyWithRetry(() =>
  import('@/src/pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage }))
);
const TermsPage = lazyWithRetry(() =>
  import('@/src/pages/TermsPage').then((m) => ({ default: m.TermsPage }))
);

function RouteFallback() {
  return (
    <div className="min-h-[55vh] flex items-center justify-center">
      <Loader2 className="w-7 h-7 animate-spin text-[#0f766e] dark:text-[#2dd4bf]" />
    </div>
  );
}

export default function App() {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasAnyCachedFiles()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const handleShortcutsKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      setShortcutsOpen((v) => !v);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('keydown', handleShortcutsKey);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('keydown', handleShortcutsKey);
    };
  }, []);
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthProvider>
          <WorkflowProvider>
            <BrowserRouter>
              <div className="min-h-screen flex flex-col overflow-x-clip">
                <Header />
                <div className="flex-1 min-w-0">
                  <Suspense fallback={<RouteFallback />}>
                    <Routes>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/about" element={<AboutPage />} />
                      <Route path="/contact" element={<ContactPage />} />
                      <Route path="/guides" element={<GuidesPage />} />
                      <Route path="/privacy" element={<PrivacyPage />} />
                      <Route path="/terms" element={<TermsPage />} />
                      <Route path="/:tool" element={<ToolPage />} />
                      <Route path="*" element={<ToolPage />} />
                    </Routes>
                  </Suspense>
                </div>
                <Footer />
              </div>
              <QuickSearchModal />
              <HistoryDrawer />
              <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
              <ConsentBanner />
            </BrowserRouter>
          </WorkflowProvider>
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}

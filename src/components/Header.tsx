import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Download,
  FileCheck2,
  Globe,
  Home,
  Info,
  LayoutGrid,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Moon,
  Printer,
  Search,
  Share2,
  ShieldCheck,
  Star,
  Sun,
  X,
} from 'lucide-react';
import { NovaLogoMark, ToolBadge } from '@/src/components/ToolIcon';
import { useAuth } from '@/src/contexts/AuthContext';
import { TOP_LANGUAGES, useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { useOnlineStatus, usePWAInstall } from '@/src/hooks/usePWAInstall';
import { TOOLS, type ToolDef } from '@/src/lib/toolsRegistry';

interface MegaColumn {
  titleKey: 'colOrganize' | 'colEdit' | 'colConvertTo' | 'colConvertFrom' | 'colSecurity' | 'colCreateAi';
  tools: ToolDef[];
}

const bySlugs = (slugs: string[]) =>
  slugs
    .map((slug) => TOOLS.find((t) => t.slug === slug))
    .filter((t): t is ToolDef => Boolean(t));

const MEGA_COLUMNS: MegaColumn[] = [
  {
    titleKey: 'colOrganize',
    tools: bySlugs([
      'merge-pdf',
      'split-pdf',
      'delete-pages',
      'extract-pages',
      'reorder-pages',
      'rotate-pdf',
      'resize-pdf',
      'two-up',
      'four-up',
      'booklet-pdf',
      'reverse-pdf',
    ]),
  },
  {
    titleKey: 'colEdit',
    tools: bySlugs([
      'edit-pdf',
      'pdf-forms',
      'compress-pdf',
      'repair-pdf',
      'grayscale-pdf',
      'crop-pdf',
      'page-numbers',
      'header-footer',
      'watermark',
      'add-text',
      'add-image',
      'add-qr-pdf',
      'comments-pdf',
      'flatten-pdf',
    ]),
  },
  {
    titleKey: 'colConvertTo',
    tools: bySlugs([
      'images-to-pdf',
      'word-to-pdf',
      'excel-to-pdf',
      'powerpoint-to-pdf',
      'html-to-pdf',
      'id-card-to-pdf',
      'scan-to-pdf',
    ]),
  },
  {
    titleKey: 'colConvertFrom',
    tools: bySlugs([
      'pdf-to-images',
      'pdf-to-word',
      'pdf-to-excel',
      'pdf-to-powerpoint',
      'pdf-to-pdfa',
      'pdf-to-markdown',
      'pdf-to-html',
      'pdf-to-text',
      'ocr',
    ]),
  },
  {
    titleKey: 'colSecurity',
    tools: bySlugs(['protect-pdf', 'unlock-pdf', 'sign-pdf', 'hide-info', 'compare-pdf']),
  },
  {
    titleKey: 'colCreateAi',
    tools: bySlugs([
      'translate-pdf',
      'text-to-pdf',
      'resume-builder',
      'smart-report',
      'arabic-fixer',
      'ai-summarize',
      'pdf-stats',
      'extract-tables',
      'generate-questions',
    ]),
  },
];

const CONVERT_TO_TOOLS = bySlugs([
  'images-to-pdf',
  'word-to-pdf',
  'excel-to-pdf',
  'powerpoint-to-pdf',
  'html-to-pdf',
  'id-card-to-pdf',
  'scan-to-pdf',
]);
const CONVERT_FROM_TOOLS = bySlugs([
  'pdf-to-images',
  'pdf-to-word',
  'pdf-to-excel',
  'pdf-to-powerpoint',
  'pdf-to-pdfa',
  'pdf-to-markdown',
  'pdf-to-html',
  'pdf-to-text',
  'ocr',
]);

export function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const headerRef = useRef<HTMLElement>(null);
  const {
    setQuickSearchOpen,
    setHistoryOpen,
    history,
    favorites,
    autoDownload,
    setAutoDownload,
    notifyOnComplete,
    setNotifyOnComplete,
    notificationPermission,
    enableCompletionNotifications,
  } = useWorkflow();

  const { user, logout } = useAuth();
  const { lang, option: langOption, isRtl, setLang, t, x, toolDisplayName } = useLanguage();

  const handleToggleNotify = async () => {
    if (notificationPermission === 'default') {
      await enableCompletionNotifications();
      return;
    }
    if (notificationPermission === 'denied') {
      setNotifyOnComplete(false);
      return;
    }
    setNotifyOnComplete(!notifyOnComplete);
  };

  const notifyActive =
    notifyOnComplete && (notificationPermission === 'granted' || notificationPermission === 'unsupported');
  const notifyStatusLabel =
    notificationPermission === 'denied'
      ? 'مرفوض من المتصفح'
      : notifyActive
      ? t.on
      : t.off;
  const [menuOpen, setMenuOpen] = useState(false);
  const [openPanel, setOpenPanel] = useState<'none' | 'convert' | 'all' | 'apps'>('none');
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [ecoPrint, setEcoPrint] = useState(false);
  const [shareMsg, setShareMsg] = useState('');
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();

  const userDisplay = user?.displayName || user?.email?.split('@')[0] || (user ? t.account : null);

  useEffect(() => {
    const savedEco = localStorage.getItem('nova-eco') === 'true';
    const savedDark = !savedEco && localStorage.getItem('nova-dark') === 'true';
    setDarkMode(savedDark);
    setEcoPrint(savedEco);
    document.documentElement.classList.toggle('dark', savedDark);
    document.documentElement.classList.toggle('print-eco', savedEco);
  }, []);

  useEffect(() => {
    setOpenPanel('none');
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (menuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenPanel('none');
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPanel('none');
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const toggleDark = () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('nova-dark', String(next));
    if (next && ecoPrint) {
      setEcoPrint(false);
      document.documentElement.classList.remove('print-eco');
      localStorage.setItem('nova-eco', 'false');
    }
  };

  const toggleEcoPrint = () => {
    const next = !ecoPrint;
    setEcoPrint(next);
    document.documentElement.classList.toggle('print-eco', next);
    localStorage.setItem('nova-eco', String(next));
    if (next && darkMode) {
      setDarkMode(false);
      document.documentElement.classList.remove('dark');
      localStorage.setItem('nova-dark', 'false');
    }
  };

  const handleShare = async () => {
    const url = window.location.origin;
    const text = x.shareText;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Nova PDF', text, url });
        return;
      } catch {
        // cancelled
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareMsg(x.linkCopied);
      setTimeout(() => setShareMsg(''), 2500);
    } catch {
      setShareMsg(x.copyManually);
      setTimeout(() => setShareMsg(''), 2500);
    }
  };

  const handleLogout = async () => {
    await logout();
    setMenuOpen(false);
    setOpenPanel('none');
    navigate('/');
  };

  const triggerInstall = () => {
    setOpenPanel('none');
    setMenuOpen(false);
    if (isInstallable) {
      install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const navLinkClass = (active: boolean) =>
    `px-2.5 xl:px-3 py-2 text-[13px] xl:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer inline-flex items-center gap-1 ${
      active
        ? 'text-[#0f766e] dark:text-[#2dd4bf] underline decoration-2 underline-offset-8'
        : 'text-[#162a2f] dark:text-slate-100 hover:text-[#0f766e] dark:hover:text-[#2dd4bf]'
    }`;

  return (
    <>
      <header
        ref={headerRef}
        className="sticky top-0 z-40 bg-white dark:bg-[#131d20] border-b border-[#dfe8e6] dark:border-[#213136] shadow-[0_1px_4px_rgba(15,31,36,0.04)]"
      >
        {/* Amiri Bismillah strip shown for Arabic & Urdu UI */}
        {isRtl && (
          <div className="bg-[#0c171a] dark:bg-[#081012] text-[#e6f3f1] text-center py-1 px-3 leading-normal">
            <span className="font-amiri text-[12.5px] sm:text-[13.5px] tracking-wide">
              بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
            </span>
          </div>
        )}

        {/* Quick 1-tap exit strip when Eco Print mode is active */}
        {ecoPrint && (
          <div className="no-print bg-neutral-900 text-white px-3 py-1.5 flex items-center justify-center gap-3 text-xs font-bold">
            <span className="inline-flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5" />
              <span>{t.ecoPrint}</span>
            </span>
            <button
              type="button"
              onClick={toggleEcoPrint}
              className="px-2.5 py-0.5 rounded-md bg-white text-neutral-900 hover:bg-neutral-200 transition-colors cursor-pointer"
            >
              {lang === 'ar' ? 'إيقاف' : t.off}
            </button>
          </div>
        )}

        {/* Main single-row bar — spacious on both mobile (320px+) and desktop */}
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Right zone (RTL start): hamburger (mobile) + brand logo + desktop nav */}
          <div className="flex items-center gap-2.5 lg:gap-6 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label={x.openMenu}
              className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#162a2f] dark:text-slate-200 hover:bg-teal-50/70 dark:hover:bg-[#1c2b30] transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <Link
              to="/"
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 select-none"
              aria-label={x.homeAria}
            >
              <NovaLogoMark className="w-8 h-8 rounded-lg shadow-xs" />
              <span className="text-[18px] sm:text-[21px] font-black tracking-tight text-[#0f1f24] dark:text-white leading-none">
                Nova <span className="text-[#0f766e] dark:text-[#2dd4bf]">PDF</span>
              </span>
            </Link>

            <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1" aria-label={t.allTools}>
              <Link
                to="/merge-pdf"
                className={navLinkClass(location.pathname === '/merge-pdf')}
              >
                {t.mergePdf}
              </Link>
              <Link
                to="/split-pdf"
                className={navLinkClass(location.pathname === '/split-pdf')}
              >
                {t.splitPdf}
              </Link>
              <Link
                to="/compress-pdf"
                className={navLinkClass(location.pathname === '/compress-pdf')}
              >
                {t.compressPdf}
              </Link>

              <button
                type="button"
                onClick={() => setOpenPanel((p) => (p === 'convert' ? 'none' : 'convert'))}
                aria-expanded={openPanel === 'convert'}
                className={navLinkClass(openPanel === 'convert')}
              >
                <span>{t.convertPdf}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    openPanel === 'convert' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => setOpenPanel((p) => (p === 'all' ? 'none' : 'all'))}
                aria-expanded={openPanel === 'all'}
                className={navLinkClass(openPanel === 'all')}
              >
                <span>{t.allTools}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    openPanel === 'all' ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </nav>
          </div>

          {/* Left zone (RTL end): clean spacing — on mobile only Search + Login so logo never collides */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setQuickSearchOpen(true)}
              aria-label={x.quickSearchAria}
              title={`${x.quickSearchAria} (Ctrl+K)`}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#364d52] dark:text-slate-300 hover:bg-teal-50/80 dark:hover:bg-[#1c2b30] transition-colors cursor-pointer shrink-0"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              aria-label={x.historyAria}
              title={x.historyAria}
              className="hidden sm:inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#364d52] dark:text-slate-300 hover:bg-teal-50/80 dark:hover:bg-[#1c2b30] transition-colors cursor-pointer shrink-0 relative"
            >
              <Clock className="w-[18px] h-[18px]" />
              {history.length > 0 && (
                <span className="absolute top-1 right-1 text-[9px] font-bold bg-[#0f766e] text-white rounded-full min-w-[14px] h-[14px] flex items-center justify-center px-0.5 tabular-nums">
                  {history.length > 9 ? '9+' : history.length}
                </span>
              )}
            </button>

            {user ? (
              <Link
                to="/login"
                title={user.email || userDisplay || t.account}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-2 sm:px-3 rounded-lg bg-[#0f292e] dark:bg-[#0f766e] text-white text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={userDisplay || t.account}
                    referrerPolicy="no-referrer"
                    className="w-5.5 h-5.5 rounded-full object-cover border border-white/30"
                  />
                ) : (
                  <span className="w-5.5 h-5.5 rounded-full bg-white/20 text-[11px] font-black inline-flex items-center justify-center">
                    {(userDisplay || 'N').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="max-w-[96px] truncate hidden sm:inline">{userDisplay}</span>
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="hidden sm:inline-flex items-center px-2.5 min-h-[38px] text-[13px] sm:text-sm font-bold text-[#162a2f] dark:text-slate-100 hover:text-[#0f766e] dark:hover:text-[#2dd4bf] transition-colors whitespace-nowrap shrink-0"
                >
                  {t.login}
                </Link>
                <Link
                  to="/login"
                  className="inline-flex items-center justify-center min-h-[36px] sm:min-h-[38px] px-3 sm:px-4 rounded-lg bg-[#0f766e] hover:bg-[#115e59] text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
                >
                  <span className="hidden sm:inline">{t.signupFull}</span>
                  <span className="sm:hidden">{t.signupShort}</span>
                </Link>
              </>
            )}

            {/* 9-dot App Switcher button (tablet/desktop; mobile drawer holds all settings) */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setOpenPanel((p) => (p === 'apps' ? 'none' : 'apps'))}
                aria-label={x.moreSettingsAria}
                aria-expanded={openPanel === 'apps'}
                className={`min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer shrink-0 ${
                  openPanel === 'apps'
                    ? 'bg-teal-50 dark:bg-[#1c2b30] text-[#0f766e] dark:text-[#2dd4bf]'
                    : 'text-[#364d52] dark:text-slate-200 hover:bg-teal-50/80 dark:hover:bg-[#1c2b30]'
                }`}
              >
                <LayoutGrid className="w-5 h-5" />
              </button>

              {openPanel === 'apps' && (
                <div className="absolute end-0 top-full mt-2.5 w-[330px] max-h-[82vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#131d20] border border-[#dfe8e6] dark:border-[#24363c] shadow-[0_20px_50px_rgba(15,31,36,0.14)] z-50">
                  <div className="p-4 space-y-1.5 border-b border-slate-100 dark:border-[#213136]">
                    <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 px-2 pb-1">
                      {t.workspaceSettings}
                    </p>
                    <button
                      type="button"
                      onClick={toggleDark}
                      className="w-full flex items-center justify-between px-2.5 py-2.5 rounded-xl hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        {darkMode ? (
                          <Sun className="w-4 h-4 text-amber-500" />
                        ) : (
                          <Moon className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                        )}
                        <span>{t.darkMode}</span>
                      </span>
                      <span
                        className={`text-[11px] font-bold ${
                          darkMode
                            ? 'text-[#0f766e] dark:text-[#2dd4bf]'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {darkMode ? t.on : t.off}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleEcoPrint}
                      className="w-full flex items-center justify-between px-2.5 py-2.5 rounded-xl hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <Printer className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                        <span>{t.ecoPrint}</span>
                      </span>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        {ecoPrint ? t.on : t.off}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAutoDownload(!autoDownload)}
                      className="w-full flex items-center justify-between px-2.5 py-2.5 rounded-xl hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <Download className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                        <span>{t.saveBehavior}</span>
                      </span>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        {autoDownload ? t.autoDlLabel : t.previewFirst}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleNotify()}
                      className="w-full flex items-center justify-between px-2.5 py-2.5 rounded-xl hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        {notifyActive ? (
                          <Bell className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                        ) : (
                          <BellOff className="w-4 h-4 text-slate-400" />
                        )}
                        <span>إشعار اكتمال العملية</span>
                      </span>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        {notifyStatusLabel}
                      </span>
                    </button>

                    {/* Language Switcher (Top 10 Languages) */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setLangPickerOpen((v) => !v)}
                        aria-expanded={langPickerOpen}
                        className="w-full flex items-center justify-between px-2.5 py-2.5 rounded-xl hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <Globe className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                          <span>{t.language}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0f766e] dark:text-[#2dd4bf]">
                          <span>{langOption.nativeName}</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform ${
                              langPickerOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </span>
                      </button>

                      {langPickerOpen && (
                        <div className="mt-1.5 rounded-xl border border-[#dfe8e6] dark:border-[#24363c] bg-[#f8fbfa] dark:bg-[#0e1619] p-1.5 grid grid-cols-1 gap-0.5 max-h-[240px] overflow-y-auto">
                          {TOP_LANGUAGES.map((item) => {
                            const active = item.code === lang;
                            return (
                              <button
                                key={item.code}
                                type="button"
                                onClick={() => {
                                  setLang(item.code);
                                  setLangPickerOpen(false);
                                }}
                                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#0f766e] text-white'
                                    : 'text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-[#162226]'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-6 h-5 rounded text-[10px] font-black inline-flex items-center justify-center shrink-0 ${
                                      active
                                        ? 'bg-white/20 text-white'
                                        : 'bg-teal-50 dark:bg-teal-950/60 text-[#0f766e] dark:text-[#2dd4bf]'
                                    }`}
                                  >
                                    {item.badge}
                                  </span>
                                  <span className="truncate">{item.nativeName}</span>
                                </span>
                                {active ? (
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <span className="text-[10px] text-slate-400 shrink-0">
                                    {item.englishName}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-3 grid grid-cols-2 gap-1.5 bg-[#f4f7f6] dark:bg-[#0e1619]">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPanel('none');
                        setHistoryOpen(true);
                      }}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#162226] border border-[#dfe8e6] dark:border-[#24363c] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e] cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                      <span>
                        {t.history} ({history.length})
                      </span>
                    </button>

                    <Link
                      to="/?cat=المفضلة"
                      onClick={() => setOpenPanel('none')}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#162226] border border-[#dfe8e6] dark:border-[#24363c] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e]"
                    >
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      <span>
                        {t.favorites} ({favorites.length})
                      </span>
                    </Link>

                    <Link
                      to="/guides"
                      onClick={() => setOpenPanel('none')}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#162226] border border-[#dfe8e6] dark:border-[#24363c] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e]"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                      <span>{lang === 'ar' ? 'الأدلة' : 'Guides'}</span>
                    </Link>

                    <Link
                      to="/about"
                      onClick={() => setOpenPanel('none')}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#162226] border border-[#dfe8e6] dark:border-[#24363c] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e]"
                    >
                      <Info className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                      <span>{lang === 'ar' ? 'من نحن' : 'About'}</span>
                    </Link>

                    <Link
                      to="/contact"
                      onClick={() => setOpenPanel('none')}
                      className="col-span-2 flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#162226] border border-[#dfe8e6] dark:border-[#24363c] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e]"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                      <span>{lang === 'ar' ? 'تواصل معنا (واتساب / جيميل)' : 'Contact Us'}</span>
                    </Link>

                    <Link
                      to="/privacy"
                      onClick={() => setOpenPanel('none')}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#162226] border border-[#dfe8e6] dark:border-[#24363c] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e]"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{t.privacy}</span>
                    </Link>

                    <Link
                      to="/terms"
                      onClick={() => setOpenPanel('none')}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#162226] border border-[#dfe8e6] dark:border-[#24363c] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0f766e]"
                    >
                      <FileCheck2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>{t.terms}</span>
                    </Link>
                  </div>

                  <div className="p-3 border-t border-slate-100 dark:border-[#213136] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleShare}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>{shareMsg || t.share}</span>
                    </button>
                    {!isInstalled && (isInstallable || isIOS) && (
                      <button
                        type="button"
                        onClick={triggerInstall}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[#0f766e] text-white text-xs font-bold hover:bg-[#115e59] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t.install}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Convert PDF dropdown */}
        {openPanel === 'convert' && (
          <div className="hidden lg:block absolute inset-x-0 top-full bg-white dark:bg-[#131d20] border-b border-[#dfe8e6] dark:border-[#213136] shadow-[0_24px_50px_rgba(15,31,36,0.12)] z-40">
            <div className="max-w-3xl mx-auto px-6 py-7 grid grid-cols-2 gap-10">
              <div>
                <p className="text-xs font-extrabold text-slate-400 dark:text-slate-500 mb-3 tracking-wide">
                  {t.convertToPdf}
                </p>
                <div className="space-y-1.5">
                  {CONVERT_TO_TOOLS.map((tool) => (
                    <Link
                      key={tool.slug}
                      to={`/${tool.slug}`}
                      onClick={() => setOpenPanel('none')}
                      className="flex items-center gap-3 px-2.5 py-2 rounded-lg hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] transition-colors"
                    >
                      <ToolBadge slug={tool.slug} category={tool.category} iconName={tool.iconName} size="xs" />
                      <span className="text-sm font-bold text-[#0f1f24] dark:text-slate-100">
                        {toolDisplayName(tool.slug, tool.name)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-extrabold text-slate-400 dark:text-slate-500 mb-3 tracking-wide">
                  {t.convertFromPdf}
                </p>
                <div className="space-y-1.5">
                  {CONVERT_FROM_TOOLS.map((tool) => (
                    <Link
                      key={tool.slug}
                      to={`/${tool.slug}`}
                      onClick={() => setOpenPanel('none')}
                      className="flex items-center gap-3 px-2.5 py-2 rounded-lg hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] transition-colors"
                    >
                      <ToolBadge slug={tool.slug} category={tool.category} iconName={tool.iconName} size="xs" />
                      <span className="text-sm font-bold text-[#0f1f24] dark:text-slate-100">
                        {toolDisplayName(tool.slug, tool.name)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Full-width Mega Menu */}
        {openPanel === 'all' && (
          <div className="hidden lg:block absolute inset-x-0 top-full bg-white dark:bg-[#131d20] border-b border-[#dfe8e6] dark:border-[#213136] shadow-[0_28px_60px_rgba(15,31,36,0.14)] z-40">
            <div className="max-w-[1400px] mx-auto px-6 py-8">
              <div className="grid grid-cols-6 gap-5">
                {MEGA_COLUMNS.map((col) => (
                  <div key={col.titleKey} className="min-w-0">
                    <h3 className="text-[12px] font-extrabold text-[#0f766e] dark:text-[#2dd4bf] mb-3 pb-1.5 border-b border-[#e5efed] dark:border-[#213136]">
                      {x[col.titleKey]}
                    </h3>
                    <ul className="space-y-1">
                      {col.tools.map((tool) => (
                        <li key={tool.slug}>
                          <Link
                            to={`/${tool.slug}`}
                            onClick={() => setOpenPanel('none')}
                            className="flex items-center gap-2.5 px-1.5 py-1.5 rounded-lg hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] transition-colors group"
                          >
                            <ToolBadge
                              slug={tool.slug}
                              category={tool.category}
                              iconName={tool.iconName}
                              size="xs"
                            />
                            <span className="text-[13px] font-semibold text-[#162a2f] dark:text-slate-100 group-hover:text-[#0f766e] dark:group-hover:text-[#2dd4bf] truncate">
                              {toolDisplayName(tool.slug, tool.name)}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="mt-6 pt-4 border-t border-[#e5efed] dark:border-[#213136] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                  {t.all37LocalBanner}
                </span>
                <Link
                  to="/"
                  onClick={() => setOpenPanel('none')}
                  className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
                >
                  {t.viewAllHome}
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Slide-over Mobile Navigation Drawer (portaled to body so it can never be trapped by layout/overflow/filters) */}
      {menuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex no-print"
            role="dialog"
            aria-modal="true"
            aria-label={t.allTools}
          >
            <div
              className="fixed inset-0 bg-[#081012]/60"
              onClick={() => setMenuOpen(false)}
            />
            <aside className="relative z-10 w-[300px] max-w-[85vw] bg-white dark:bg-[#131d20] h-[100dvh] max-h-full shadow-2xl flex flex-col border-e border-[#dfe8e6] dark:border-[#213136]">
            <div className="p-4 border-b border-[#dfe8e6] dark:border-[#213136] flex items-center justify-between">
              <div>
                <p className="font-black text-lg text-[#0f1f24] dark:text-white flex items-center gap-2">
                  <NovaLogoMark className="w-7 h-7 rounded-md shadow-xs" />
                  <span>
                    Nova <span className="text-[#0f766e] dark:text-[#2dd4bf]">PDF</span>
                  </span>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                  <span>{t.devicePrivate}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              <Link
                to="/login"
                onClick={() => setMenuOpen(false)}
                className={
                  user
                    ? 'mb-2 flex items-center gap-3 min-h-[46px] px-3.5 rounded-xl text-sm font-extrabold bg-teal-50 dark:bg-teal-950/60 border border-[#0f766e]/30 text-[#0f766e] dark:text-[#2dd4bf] hover:bg-teal-100/70 dark:hover:bg-teal-950 transition-colors'
                    : 'mb-2 flex items-center justify-center gap-2.5 min-h-[46px] px-3.5 rounded-xl text-sm font-extrabold bg-[#0f766e] hover:bg-[#115e59] text-white shadow-xs transition-colors'
                }
              >
                <LogIn className="w-4.5 h-4.5 shrink-0" />
                <span className="truncate">{user ? `${t.account} (${userDisplay})` : t.login}</span>
              </Link>

              <Link
                to="/"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-3 min-h-[44px] px-3 rounded-xl text-sm font-bold text-[#0f1f24] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d]"
              >
                <Home className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                <span>{t.homeAllTools}</span>
              </Link>

              <p className="px-3 pt-3 pb-1 text-[11px] font-bold text-slate-400">{t.mostUsed}</p>
              {bySlugs(['merge-pdf', 'split-pdf', 'compress-pdf', 'pdf-to-word', 'sign-pdf']).map(
                (tool) => (
                  <Link
                    key={tool.slug}
                    to={`/${tool.slug}`}
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 min-h-[42px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-200 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d]"
                  >
                    <ToolBadge
                      slug={tool.slug}
                      category={tool.category}
                      iconName={tool.iconName}
                      size="xs"
                    />
                    <span>{toolDisplayName(tool.slug, tool.name)}</span>
                  </Link>
                )
              )}

              <div className="my-2 border-t border-[#e5efed] dark:border-[#213136]" />

              {/* Mobile Language Selector (Top 10 Most Spoken Languages) */}
              <div>
                <button
                  type="button"
                  onClick={() => setLangPickerOpen((v) => !v)}
                  aria-expanded={langPickerOpen}
                  className="w-full flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-bold text-[#162a2f] dark:text-slate-100 bg-teal-50/70 dark:bg-teal-950/30 hover:bg-teal-100/70 dark:hover:bg-teal-950/50 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <Globe className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                    <span>{t.language}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf]">
                    <span>{langOption.nativeName}</span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform ${
                        langPickerOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </span>
                </button>

                {langPickerOpen && (
                  <div className="mt-1.5 rounded-xl border border-[#dfe8e6] dark:border-[#24363c] bg-[#f8fbfa] dark:bg-[#0e1619] p-1.5 space-y-0.5">
                    <p className="px-2 py-1 text-[10px] font-bold text-slate-400">
                      {t.chooseLanguage}
                    </p>
                    {TOP_LANGUAGES.map((item) => {
                      const active = item.code === lang;
                      return (
                        <button
                          key={item.code}
                          type="button"
                          onClick={() => {
                            setLang(item.code);
                            setLangPickerOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0f766e] text-white'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-[#162226]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-7 h-5 rounded text-[10px] font-black inline-flex items-center justify-center shrink-0 ${
                                active
                                  ? 'bg-white/20 text-white'
                                  : 'bg-teal-50 dark:bg-teal-950/60 text-[#0f766e] dark:text-[#2dd4bf]'
                              }`}
                            >
                              {item.badge}
                            </span>
                            <span className="truncate">{item.nativeName}</span>
                          </span>
                          {active ? (
                            <Check className="w-4 h-4 shrink-0" />
                          ) : (
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {item.englishName}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setQuickSearchOpen(true);
                }}
                className="w-full flex items-center gap-3 min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] cursor-pointer"
              >
                <Search className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                <span>{t.quickSearch}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setHistoryOpen(true);
                }}
                className="w-full flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <Clock className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                  <span>{t.history}</span>
                </span>
                <span className="text-xs text-slate-400 tabular-nums">{history.length}</span>
              </button>

              <Link
                to="/?cat=المفضلة"
                onClick={() => setMenuOpen(false)}
                className="flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d]"
              >
                <span className="flex items-center gap-3">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  <span>{t.favorites}</span>
                </span>
                <span className="text-xs text-slate-400 tabular-nums">{favorites.length}</span>
              </Link>

              <Link
                to="/guides"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-3 min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d]"
              >
                <BookOpen className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                <span>{lang === 'ar' ? 'الأدلة والشروحات' : 'PDF Guides'}</span>
              </Link>

              <Link
                to="/about"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-3 min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d]"
              >
                <Info className="w-4 h-4 text-slate-500" />
                <span>{lang === 'ar' ? 'من نحن' : 'About Us'}</span>
              </Link>

              <Link
                to="/contact"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-3 min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d]"
              >
                <Mail className="w-4 h-4 text-slate-500" />
                <span>{lang === 'ar' ? 'تواصل معنا' : 'Contact Us'}</span>
              </Link>

              <Link
                to="/privacy"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-3 min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d]"
              >
                <ShieldCheck className="w-4 h-4 text-slate-500" />
                <span>{t.privacy}</span>
              </Link>

              <Link
                to="/terms"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-3 min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d]"
              >
                <FileCheck2 className="w-4 h-4 text-slate-500" />
                <span>{t.terms}</span>
              </Link>

              <div className="my-2 border-t border-[#e5efed] dark:border-[#213136]" />

              <button
                type="button"
                onClick={toggleDark}
                className="w-full flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  {darkMode ? (
                    <Sun className="w-4 h-4 text-amber-500" />
                  ) : (
                    <Moon className="w-4 h-4 text-slate-500" />
                  )}
                  <span>{t.darkMode}</span>
                </span>
                <span className="text-xs text-slate-400">{darkMode ? t.on : t.off}</span>
              </button>

              <button
                type="button"
                onClick={toggleEcoPrint}
                className="w-full flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <Printer className="w-4 h-4 text-slate-500" />
                  <span>{t.ecoPrint}</span>
                </span>
                <span className="text-xs text-slate-400">{ecoPrint ? t.on : t.off}</span>
              </button>

              <button
                type="button"
                onClick={() => setAutoDownload(!autoDownload)}
                className="w-full flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <Download className="w-4 h-4 text-slate-500" />
                  <span>{t.autoDownload}</span>
                </span>
                <span className="text-xs text-slate-400">
                  {autoDownload ? t.on : t.previewFirst}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleToggleNotify()}
                className="w-full flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  {notifyActive ? (
                    <Bell className="w-4 h-4 text-[#0f766e] dark:text-[#2dd4bf]" />
                  ) : (
                    <BellOff className="w-4 h-4 text-slate-500" />
                  )}
                  <span>إشعار اكتمال العملية</span>
                </span>
                <span className="text-xs text-slate-400">{notifyStatusLabel}</span>
              </button>

              <button
                type="button"
                onClick={handleShare}
                className="w-full flex items-center gap-3 min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#162a2f] dark:text-slate-100 hover:bg-[#f4f7f6] dark:hover:bg-[#1a282d] cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-slate-500" />
                <span>{shareMsg || t.share}</span>
              </button>

              {!isInstalled && (isInstallable || isIOS) && (
                <button
                  type="button"
                  onClick={triggerInstall}
                  className="w-full flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-xl text-sm font-bold text-white bg-[#0f766e] hover:bg-[#115e59] mt-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{t.installApp}</span>
                </button>
              )}
            </nav>

            {user && (
              <div className="p-3 border-t border-[#dfe8e6] dark:border-[#213136]">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full nova-btn-secondary text-rose-600 dark:text-rose-400"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t.logout}</span>
                </button>
              </div>
            )}
          </aside>
        </div>,
        document.body
      )}

      {/* iOS PWA guide */}
      {showIOSGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#081012]/60 p-4 no-print">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#131d20] p-6 shadow-xl border border-[#dfe8e6] dark:border-[#213136]">
              <h3 className="text-lg font-bold text-[#0f1f24] dark:text-white">
                {x.iosInstallTitle}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {x.iosInstallStep1}
                <br />
                {x.iosInstallStep2}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full nova-btn-primary"
              >
                {x.gotIt}
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* Offline notification */}
      {!isOnline && (
        <div className="fixed bottom-4 start-4 z-50 rounded-xl bg-amber-600 text-white px-4 py-2 text-xs font-semibold shadow-lg">
          {x.offlineToast}
        </div>
      )}
    </>
  );
}

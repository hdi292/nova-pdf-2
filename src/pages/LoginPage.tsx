import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Star,
  User as UserIcon,
} from 'lucide-react';
import { StatusAlert } from '@/src/components/ProgressBar';
import { NovaLogoMark, ToolBadge } from '@/src/components/ToolIcon';
import { useAuth } from '@/src/contexts/AuthContext';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import {
  FIREBASE_AUTH_HANDLER_URL,
  FIREBASE_AUTH_PROVIDERS_URL,
  FIREBASE_PROJECT_ID,
  mapAuthError,
} from '@/src/lib/firebase';
import { applyPageSeo } from '@/src/lib/seo';
import { TOOLS } from '@/src/lib/toolsRegistry';

function computeStrength(pwd: string): { score: number; key: 'strengthWeak' | 'strengthMedium' | 'strengthGood' | 'strengthStrong' | ''; color: string } {
  if (!pwd) return { score: 0, key: '', color: 'bg-slate-200' };
  let score = 0;
  if (pwd.length >= 6) score++;
  if (pwd.length >= 10) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/\d/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;

  if (score <= 1) return { score: 25, key: 'strengthWeak', color: 'bg-rose-500' };
  if (score <= 2) return { score: 50, key: 'strengthMedium', color: 'bg-amber-500' };
  if (score <= 3) return { score: 75, key: 'strengthGood', color: 'bg-sky-500' };
  return { score: 100, key: 'strengthStrong', color: 'bg-emerald-500' };
}

function providerLabel(p: string, fallback: string): string {
  if (p === 'google.com') return 'Google';
  if (p === 'password') return 'Email';
  return fallback;
}

export function LoginPage() {
  const navigate = useNavigate();
  const {
    user,
    authReady,
    provider,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resetPassword,
    resendVerification,
    refreshUser,
    logout,
  } = useAuth();
  const { favorites, history } = useWorkflow();
  const { lang, t, x, toolDisplayName } = useLanguage();

  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPwd, setShowPwd] = useState(false);
  const [showToolsList, setShowToolsList] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);

  const [busyAction, setBusyAction] = useState<'none' | 'email' | 'google' | 'verify' | 'logout'>('none');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    applyPageSeo({
      title: user ? x.pageTitleAccount : x.pageTitleLogin,
      description: t.workspaceDesc,
      lang,
      path: '/login',
      robots: 'noindex, follow',
    });
  }, [user, x.pageTitleAccount, x.pageTitleLogin, t.workspaceDesc, lang]);

  useEffect(() => {
    const savedEmail = localStorage.getItem('nova-remember-email');
    if (savedEmail) setEmail(savedEmail);
  }, []);

  const strength = useMemo(() => computeStrength(password), [password]);
  const previewTools = useMemo(() => TOOLS.slice(0, 6), []);

  const handleCopyUri = async () => {
    try {
      await navigator.clipboard.writeText(FIREBASE_AUTH_HANDLER_URL);
      setCopiedUri(true);
      setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!email.trim()) return setError(x.loginErrEnterEmail);
    if (mode !== 'forgot' && password.length < 6) {
      return setError(x.loginErrMinPwd);
    }

    if (remember) {
      localStorage.setItem('nova-remember-email', email.trim());
    } else {
      localStorage.removeItem('nova-remember-email');
    }

    setBusyAction('email');
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
        navigate('/');
      } else if (mode === 'signup') {
        await signUpWithEmail(fullName, email, password);
        setSuccess(x.loginVerifySent);
      } else {
        await resetPassword(email);
        setSuccess(x.loginResetSent);
      }
    } catch (err) {
      const mapped = mapAuthError(err, lang);
      setError(mapped.message);
      if (mapped.code === 'auth/operation-not-allowed') {
        setShowSetupGuide(true);
      }
    } finally {
      setBusyAction('none');
    }
  };

  const handleGoogle = async () => {
    setError('');
    setSuccess('');
    setBusyAction('google');
    try {
      await signInWithGoogle();
      navigate('/');
    } catch (err) {
      const mapped = mapAuthError(err, lang);
      setError(mapped.message);
      if (mapped.code === 'auth/operation-not-allowed' || mapped.code === 'auth/unauthorized-domain') {
        setShowSetupGuide(true);
      }
    } finally {
      setBusyAction('none');
    }
  };

  const handleResendVerification = async () => {
    setError('');
    setSuccess('');
    setBusyAction('verify');
    try {
      await resendVerification();
      setSuccess(x.loginVerifySent);
    } catch (err) {
      setError(mapAuthError(err, lang).message);
    } finally {
      setBusyAction('none');
    }
  };

  const handleRefreshVerification = async () => {
    setError('');
    setSuccess('');
    setBusyAction('verify');
    try {
      await refreshUser();
      setSuccess(x.loginVerifiedDone);
    } catch (err) {
      setError(mapAuthError(err, lang).message);
    } finally {
      setBusyAction('none');
    }
  };

  const handleLogout = async () => {
    setBusyAction('logout');
    try {
      await logout();
      setSuccess('');
      setError('');
    } finally {
      setBusyAction('none');
    }
  };

  const isBusy = busyAction !== 'none';

  return (
    <main className="grid grid-cols-1 lg:grid-cols-12 min-h-[calc(100vh-88px)]">
      {/* Primary Auth Form Side (Right in RTL) */}
      <section className="lg:col-span-7 bg-white dark:bg-[#10181b] flex flex-col items-center justify-center px-6 sm:px-10 py-12 sm:py-14">
        <div className="w-full max-w-[430px] space-y-6">
          {/* Brand Logo */}
          <div className="text-center space-y-3">
            <Link to="/" className="inline-flex items-center gap-2 select-none">
              <NovaLogoMark className="w-10 h-10 rounded-xl shadow-xs" />
              <span className="text-[28px] font-black tracking-tight text-[#0f1f24] dark:text-white leading-none">
                Nova <span className="text-[#0f766e] dark:text-[#2dd4bf]">PDF</span>
              </span>
            </Link>

            {!user && (
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#162a2f] dark:text-white">
                {mode === 'login'
                  ? t.loginTitle
                  : mode === 'signup'
                  ? t.signupTitle
                  : t.forgotTitle}
              </h1>
            )}
          </div>

          {!authReady ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#0f766e]" />
              <span className="text-sm font-semibold">{x.checkingSession}</span>
            </div>
          ) : user ? (
            /* Signed-in Account View */
            <div className="rounded-2xl border border-[#dce6e4] dark:border-[#24363c] bg-[#f8fbfa] dark:bg-[#131d20] p-6 space-y-5">
              <div className="flex items-center gap-4">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || t.account}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-full object-cover border-2 border-[#0f766e]/30 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-[#0f766e] text-white text-2xl font-black flex items-center justify-center shrink-0">
                    {(user.displayName || user.email || 'N').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <h1 className="text-lg font-black text-[#0f1f24] dark:text-white truncate">
                    {user.displayName || 'Nova PDF'}
                  </h1>
                  {user.email && (
                    <p dir="ltr" className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate text-start">
                      {user.email}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-[#0f766e] dark:text-[#2dd4bf] text-[11px] font-bold">
                      {providerLabel(provider, 'Nova PDF')}
                    </span>
                    {user.emailVerified ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {x.verifiedSync}
                      </span>
                    ) : (
                      <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                        {x.pendingVerify}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Link
                  to="/?cat=المفضلة"
                  className="rounded-xl bg-white dark:bg-[#0e1619] border border-[#dce6e4] dark:border-[#24363c] p-3.5 hover:border-[#0f766e] transition-colors"
                >
                  <div className="flex items-center gap-1.5 text-amber-500 text-xs font-bold mb-1">
                    <Star className="w-3.5 h-3.5 fill-amber-500" />
                    <span>{x.favoriteToolsCount}</span>
                  </div>
                  <p className="text-2xl font-black text-[#0f1f24] dark:text-white tabular-nums">
                    {favorites.length}
                  </p>
                </Link>
                <div className="rounded-xl bg-white dark:bg-[#0e1619] border border-[#dce6e4] dark:border-[#24363c] p-3.5">
                  <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {x.localOpsCount}
                  </div>
                  <p className="text-2xl font-black text-[#0f1f24] dark:text-white tabular-nums">
                    {history.length}
                  </p>
                </div>
              </div>

              {!user.emailVerified && user.email && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 p-3.5 space-y-2.5">
                  <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    {x.verifyHint}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleResendVerification}
                      className="text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-600 text-white hover:bg-amber-700 cursor-pointer disabled:opacity-60"
                    >
                      {x.resendVerify}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleRefreshVerification}
                      className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg bg-white dark:bg-[#131d20] border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'verify' ? 'animate-spin' : ''}`} />
                      <span>{x.refreshStatus}</span>
                    </button>
                  </div>
                </div>
              )}

              <StatusAlert error={error} success={success} />

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <Link to="/" className="nova-btn-primary flex-1 text-center">
                  {x.goAllTools}
                </Link>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleLogout}
                  className="nova-btn-secondary text-rose-600 dark:text-rose-400 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busyAction === 'logout' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogOut className="w-4 h-4" />
                  )}
                  <span>{t.logout}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Sign-in / Sign-up / Forgot View */
            <>
              {mode !== 'forgot' && (
                <div className="space-y-2.5">
                  {/* Google OAuth button (Popup — works inside preview iframe without 403) */}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleGoogle}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-white dark:bg-[#162226] border border-[#d4e0de] dark:border-[#2a3f46] hover:border-[#0f766e] dark:hover:border-[#2dd4bf] text-sm font-bold text-[#162a2f] dark:text-slate-100 inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {busyAction === 'google' ? (
                      <Loader2 className="w-4.5 h-4.5 animate-spin text-[#0f766e]" />
                    ) : (
                      <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                        />
                        <path
                          fill="#34A853"
                          d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                        />
                      </svg>
                    )}
                    <span>{t.continueGoogle}</span>
                  </button>

                  <div className="relative py-2 flex items-center justify-center">
                    <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t border-[#e2ebe9] dark:border-[#213136]" />
                    <span className="relative px-3 bg-white dark:bg-[#10181b] text-xs font-semibold text-slate-400">
                      {t.orEmail}
                    </span>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'signup' && (
                  <div className="relative">
                    <UserIcon className="w-4.5 h-4.5 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoComplete="name"
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t.fullNamePlaceholder}
                      aria-label={t.fullNamePlaceholder}
                      className="nova-input ps-10 pe-3"
                    />
                  </div>
                )}

                {/* Email input */}
                <div className="relative">
                  <Mail className="w-4.5 h-4.5 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    dir="ltr"
                    required
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t.emailPlaceholder}
                    aria-label={t.emailPlaceholder}
                    className="nova-input ps-10 pe-3 text-start placeholder:text-start"
                  />
                </div>

                {/* Password input */}
                {mode !== 'forgot' && (
                  <div className="space-y-2">
                    <div className="relative">
                      <Lock className="w-4.5 h-4.5 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type={showPwd ? 'text' : 'password'}
                        dir="ltr"
                        required
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t.passwordPlaceholder}
                        aria-label={t.passwordPlaceholder}
                        className="nova-input ps-10 pe-10 text-start placeholder:text-start"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        aria-label="Toggle password"
                        className="absolute end-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {password && mode === 'signup' && (
                      <div className="space-y-1 pt-0.5">
                        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${strength.color}`}
                            style={{ width: `${strength.score}%` }}
                          />
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {x.pwdStrengthLabel}{' '}
                          <span className="font-bold text-slate-700 dark:text-slate-200">
                            {strength.key ? x[strength.key] : ''}
                          </span>
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {mode === 'login' && (
                  <div className="flex items-center justify-between text-xs sm:text-[13px] pt-0.5">
                    <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={remember}
                        onChange={(e) => setRemember(e.target.checked)}
                        className="accent-[#0f766e]"
                      />
                      <span>{t.rememberMe}</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError('');
                        setSuccess('');
                      }}
                      className="font-semibold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                    >
                      {t.forgotLink}
                    </button>
                  </div>
                )}

                {mode === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                      setSuccess('');
                    }}
                    className="text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                  >
                    {t.backToLogin}
                  </button>
                )}

                <StatusAlert error={error} success={success} />

                <div className="pt-1 text-center">
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="nova-btn-primary w-full sm:w-auto sm:min-w-[190px]"
                  >
                    {busyAction === 'email' && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {mode === 'login'
                        ? t.loginBtn
                        : mode === 'signup'
                        ? t.signupBtn
                        : t.resetBtn}
                    </span>
                  </button>
                </div>
              </form>

              <p className="text-center text-sm text-slate-600 dark:text-slate-400">
                {mode === 'login' ? (
                  <>
                    {t.noAccount}{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signup');
                        setError('');
                        setSuccess('');
                      }}
                      className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                    >
                      {t.createAccount}
                    </button>
                  </>
                ) : (
                  <>
                    {t.haveAccount}{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError('');
                        setSuccess('');
                      }}
                      className="font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                    >
                      {t.loginBtn}
                    </button>
                  </>
                )}
              </p>

              {/* Collapsible Provider Setup Info (only shown expanded on setup error) */}
              {showSetupGuide && (
                <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/70 dark:bg-teal-950/25 p-4 text-xs text-slate-700 dark:text-slate-300 space-y-2 leading-relaxed">
                  <p className="font-extrabold text-[#0f766e] dark:text-[#2dd4bf]">
                    {x.fbSetupTitle} (<code dir="ltr" className="font-mono">{FIREBASE_PROJECT_ID}</code>)
                  </p>
                  <p>1. {x.fbSetupStep1}</p>
                  <p>2. {x.fbSetupStep2}</p>
                  <p>3. {x.fbSetupStep3}</p>
                  <p>4. {x.fbSetupStep4}</p>
                  <p>
                    <a
                      href={FIREBASE_AUTH_PROVIDERS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-[#0f766e] dark:text-[#2dd4bf] underline"
                    >
                      Firebase Authentication → Sign-in method
                    </a>
                  </p>
                  <div className="flex items-center gap-2 bg-white dark:bg-[#0e1619] border border-teal-200 dark:border-teal-900 rounded-lg px-2.5 py-2">
                    <code dir="ltr" className="flex-1 text-[11px] truncate text-slate-800 dark:text-slate-200">
                      {FIREBASE_AUTH_HANDLER_URL}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyUri}
                      className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedUri ? t.copied : x.copyText}</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          <p className="text-center text-xs text-slate-400 leading-relaxed pt-2">
            {t.termsPrefix}{' '}
            <Link to="/terms" className="text-slate-600 dark:text-slate-300 underline">
              {x.termsText}
            </Link>{' '}
            {x.andConnector}{' '}
            <Link to="/privacy" className="text-slate-600 dark:text-slate-300 underline">
              {x.privacyText}
            </Link>
            .
          </p>
        </div>
      </section>

      {/* Secondary Workspace Showcase Side (Left in RTL) */}
      <aside className="lg:col-span-5 bg-[#eef4f3] dark:bg-[#131d20] border-t lg:border-t-0 lg:border-r border-[#d9e5e3] dark:border-[#213136] flex flex-col items-center justify-center px-8 py-14">
        <div className="w-full max-w-[380px] space-y-8 text-center lg:text-right">
          {/* Minimalist Workspace UI Illustration */}
          <div className="relative mx-auto w-full max-w-[320px] h-[200px] flex items-center justify-center">
            <div className="w-full h-[160px] rounded-xl bg-white dark:bg-[#0e1619] border border-[#d6e3e1] dark:border-[#24363c] shadow-sm p-3.5 flex gap-3">
              <div className="w-16 space-y-2 border-l border-slate-100 dark:border-slate-800 pl-2">
                <div className="h-2.5 rounded bg-teal-100 dark:bg-teal-950/60 w-full" />
                <div className="h-2 rounded bg-slate-100 dark:bg-slate-800 w-4/5" />
                <div className="h-2 rounded bg-slate-100 dark:bg-slate-800 w-full" />
                <div className="h-2 rounded bg-slate-100 dark:bg-slate-800 w-3/4" />
              </div>
              <div className="flex-1 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="h-2.5 w-20 rounded bg-slate-200 dark:bg-slate-700" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0f766e]" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="h-14 rounded-lg bg-[#f4f7f6] dark:bg-slate-900 border border-slate-100 dark:border-slate-800" />
                  <div className="h-14 rounded-lg bg-[#f4f7f6] dark:bg-slate-900 border border-slate-100 dark:border-slate-800" />
                </div>
                <div className="h-3 rounded bg-slate-100 dark:bg-slate-800 w-2/3" />
              </div>
            </div>

            <div className="absolute -bottom-1 -right-2 shadow-md rounded-lg">
              <ToolBadge slug="merge-pdf" iconName="Layers" size="sm" />
            </div>
            <div className="absolute bottom-6 -left-2 shadow-md rounded-lg">
              <ToolBadge slug="compress-pdf" iconName="Minimize2" size="sm" />
            </div>
            <div className="absolute -top-0 right-10 shadow-md rounded-lg">
              <ToolBadge slug="pdf-to-word" iconName="FileType2" size="xs" />
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-xl sm:text-[23px] font-black text-[#0f1f24] dark:text-white leading-snug">
              {t.workspaceTitle}
            </h2>
            <p className="text-sm text-[#4e6469] dark:text-slate-400 leading-relaxed">
              {t.workspaceDesc}
            </p>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] pt-1">
              <ShieldCheck className="w-4 h-4" />
              <span>{t.devicePrivate}</span>
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowToolsList((v) => !v)}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#162a2f] dark:text-slate-200 hover:text-[#0f766e] dark:hover:text-[#2dd4bf] cursor-pointer"
            >
              <span>{t.showAllToolsBtn}</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${showToolsList ? 'rotate-180' : ''}`}
              />
            </button>

            {showToolsList && (
              <div className="mt-4 grid grid-cols-2 gap-2 text-start">
                {previewTools.map((tool) => (
                  <Link
                    key={tool.slug}
                    to={`/${tool.slug}`}
                    className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-[#0e1619] border border-[#dce6e4] dark:border-[#213136] hover:border-[#0f766e] text-xs font-bold text-[#0f1f24] dark:text-slate-100"
                  >
                    <ToolBadge
                      slug={tool.slug}
                      category={tool.category}
                      iconName={tool.iconName}
                      size="xs"
                    />
                    <span className="truncate">{toolDisplayName(tool.slug, tool.name)}</span>
                  </Link>
                ))}
                <Link
                  to="/"
                  className="col-span-2 text-center py-2 text-xs font-bold text-[#0f766e] dark:text-[#2dd4bf] hover:underline"
                >
                  {t.showAllTools} ({TOOLS.length})
                </Link>
              </div>
            )}
          </div>
        </div>
      </aside>
    </main>
  );
}

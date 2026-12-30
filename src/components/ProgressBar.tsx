import { AlertCircle, CheckCircle2, Clock, X, Zap } from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';

export interface ProgressBarProps {
  value: number;
  label?: string;
  currentStep?: number;
  totalSteps?: number;
  elapsedSeconds?: number;
  estimatedSecondsRemaining?: number;
  speedText?: string;
  onCancel?: () => void;
}

export function formatTimeRemaining(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return 'قريباً...';
  if (sec < 5) return 'أقل من 5 ثوانٍ';
  if (sec < 60) return `حوالي ${Math.round(sec)} ثانية`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m} دقيقة ${s > 0 ? `و ${s} ثانية` : ''}`;
}

export function ProgressBar({
  value,
  label,
  currentStep,
  totalSteps,
  elapsedSeconds,
  estimatedSecondsRemaining,
  speedText,
  onCancel,
}: ProgressBarProps) {
  const { x } = useLanguage();
  const clamped = Math.max(0, Math.min(100, Math.round(value)));

  return (
    <div className="space-y-2.5 p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
      <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
        <span className="truncate">{label || x.processingBrowser}</span>
        <div className="flex items-center gap-2 shrink-0">
          {currentStep !== undefined && totalSteps !== undefined && totalSteps > 0 && (
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              صفحة {currentStep} من {totalSteps}
            </span>
          )}
          <span className="text-[#0f766e] dark:text-[#2dd4bf] tabular-nums font-extrabold">{clamped}%</span>
        </div>
      </div>

      <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-[#0f766e] dark:bg-[#2dd4bf] transition-all duration-200 rounded-full"
          style={{ width: `${clamped}%` }}
        />
      </div>

      {(estimatedSecondsRemaining !== undefined || speedText || onCancel) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            {estimatedSecondsRemaining !== undefined && estimatedSecondsRemaining >= 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf]" />
                <span>الوقت المتبقي التقريبي: {formatTimeRemaining(estimatedSecondsRemaining)}</span>
              </span>
            )}
            {speedText && (
              <span className="inline-flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-amber-500" />
                <span>السرعة: {speedText}</span>
              </span>
            )}
            {elapsedSeconds !== undefined && elapsedSeconds > 0 && (
              <span>(المنقضي: {Math.round(elapsedSeconds)}ث)</span>
            )}
          </div>

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>إلغاء العملية</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function StatusAlert({
  error,
  success,
}: {
  error?: string;
  success?: string;
}) {
  if (!error && !success) return null;
  if (error) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm font-medium text-rose-700 dark:text-rose-300">
        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
        <span>{error}</span>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-sm font-medium text-emerald-700 dark:text-emerald-300">
      <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
      <span>{success}</span>
    </div>
  );
}

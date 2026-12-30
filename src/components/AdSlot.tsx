import { useEffect, useRef } from 'react';
import { useLanguage } from '@/src/contexts/LanguageContext';
import {
  AD_CONFIG,
  AD_PLACEMENTS,
  hasRealAdCredentials,
  type AdPlacement,
} from '@/src/lib/adConfig';

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

/**
 * CLS-safe reserved AdSense container.
 * - Renders nothing (`null`) unless `VITE_ADSENSE_ENABLED=true`.
 * - Reserves fixed vertical min-height to eliminate Cumulative Layout Shift (CLS).
 * - Only mounts `<ins class="adsbygoogle">` when valid Publisher + Slot IDs are configured.
 */
export function AdSlot({
  placement,
  className = '',
}: {
  placement: AdPlacement;
  className?: string;
}) {
  const { lang } = useLanguage();
  const isAr = lang === 'ar';
  const pushedRef = useRef(false);

  const spec = AD_PLACEMENTS[placement];
  const isLiveAd = AD_CONFIG.enabled && hasRealAdCredentials(placement);

  useEffect(() => {
    if (!isLiveAd || pushedRef.current) return;
    try {
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {
      // AdSense script not injected yet
    }
  }, [isLiveAd, placement]);

  if (!AD_CONFIG.enabled) {
    return null;
  }

  return (
    <aside
      aria-label={isAr ? 'مساحة إعلانية' : 'Advertisement'}
      data-ad-placement={placement}
      className={`mx-auto w-full ${spec.maxWidthClass} rounded-2xl border border-[#dce8e5] dark:border-[#213136] bg-[#f8fbfa] dark:bg-[#0e1619] px-3 py-2 flex flex-col items-center justify-center overflow-hidden no-print ${className}`}
      style={{ minHeight: `${spec.minHeightPx}px` }}
    >
      <span className="text-[10px] font-bold tracking-wide text-slate-400 dark:text-slate-500 mb-1 select-none">
        {isAr ? 'إعلان' : 'Advertisement'}
      </span>

      {isLiveAd ? (
        <ins
          className="adsbygoogle block w-full"
          style={{ display: 'block', minHeight: `${Math.max(60, spec.minHeightPx - 28)}px` }}
          data-ad-client={AD_CONFIG.clientId}
          data-ad-slot={spec.slotId}
          data-ad-format={spec.format}
          data-full-width-responsive="true"
        />
      ) : (
        <div
          className="w-full flex items-center justify-center text-[11px] font-semibold text-slate-400 dark:text-slate-500 text-center"
          style={{ minHeight: `${Math.max(60, spec.minHeightPx - 28)}px` }}
        >
          {isAr
            ? `مساحة إعلانية محجوزة (${spec.minHeightPx}px) — أضف معرّفات AdSense الحقيقية في البيئة للتفعيل`
            : `Reserved ad slot (${spec.minHeightPx}px CLS-safe) — configure live AdSense IDs to activate`}
        </div>
      )}
    </aside>
  );
}

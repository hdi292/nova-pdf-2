export type AdPlacement = 'topBanner' | 'beforeDownload' | 'bottomContent';

export interface AdSlotSpec {
  placement: AdPlacement;
  slotId: string;
  minHeightPx: number;
  maxWidthClass: string;
  format: 'horizontal' | 'rectangle' | 'auto';
}

const env = import.meta.env;

export const AD_CONFIG = {
  /**
   * Toggle via VITE_ADSENSE_ENABLED="true" in .env when ready to display reserved AdSense slots.
   * Keep false prior to domain verification so visitors never see empty boxes or fake ad scripts.
   */
  enabled: env.VITE_ADSENSE_ENABLED === 'true',
  clientId: (env.VITE_ADSENSE_CLIENT_ID || '').trim(),
  slots: {
    topBanner: (env.VITE_ADSENSE_SLOT_TOP || '').trim(),
    beforeDownload: (env.VITE_ADSENSE_SLOT_RESULT || '').trim(),
    bottomContent: (env.VITE_ADSENSE_SLOT_BOTTOM || '').trim(),
  },
} as const;

export const AD_PLACEMENTS: Record<AdPlacement, AdSlotSpec> = {
  topBanner: {
    placement: 'topBanner',
    slotId: AD_CONFIG.slots.topBanner,
    minHeightPx: 90,
    maxWidthClass: 'max-w-[970px]',
    format: 'horizontal',
  },
  beforeDownload: {
    placement: 'beforeDownload',
    slotId: AD_CONFIG.slots.beforeDownload,
    minHeightPx: 100,
    maxWidthClass: 'max-w-[728px]',
    format: 'auto',
  },
  bottomContent: {
    placement: 'bottomContent',
    slotId: AD_CONFIG.slots.bottomContent,
    minHeightPx: 120,
    maxWidthClass: 'max-w-[970px]',
    format: 'auto',
  },
};

export function hasRealAdCredentials(placement: AdPlacement): boolean {
  const slotId = AD_PLACEMENTS[placement].slotId;
  return Boolean(
    AD_CONFIG.enabled &&
      /^ca-pub-\d{10,20}$/.test(AD_CONFIG.clientId) &&
      /^\d{6,16}$/.test(slotId)
  );
}

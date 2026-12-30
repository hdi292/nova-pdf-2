let extraFontsLoaded = false;

const EXTRA_GOOGLE_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Allura&family=Almarai:wght@400;700;800&family=Aref+Ruqaa:wght@400;700&family=Changa:wght@400;600;700&family=Dancing+Script:wght@600;700&family=Great+Vibes&family=Gulzar&family=Herr+Von+Muellerhoff&family=Katibeh&family=Lalezar&family=Lateef:wght@400;600;700&family=Marhey:wght@500;700&family=Markazi+Text:wght@400;700&family=Mrs+Saint+Delafield&family=Noto+Kufi+Arabic:wght@400;700&family=Reem+Kufi:wght@400;700&family=Scheherazade+New:wght@400;700&display=swap';

export const EXTRA_FONT_TOOL_SLUGS = new Set([
  'sign-pdf',
  'edit-pdf',
  'add-text',
  'text-to-pdf',
  'resume-builder',
  'watermark',
  'smart-report',
  'header-footer',
  'word-to-pdf',
  'powerpoint-to-pdf',
  'pdf-to-html',
]);

/**
 * Loads decorative Arabic/English signature & calligraphy fonts on demand
 * so the homepage and everyday PDF tools load dramatically faster on mobile.
 */
export function ensureExtraFontsLoaded(): void {
  if (extraFontsLoaded || typeof document === 'undefined') return;
  extraFontsLoaded = true;
  if (document.getElementById('nova-extra-fonts')) return;
  const link = document.createElement('link');
  link.id = 'nova-extra-fonts';
  link.rel = 'stylesheet';
  link.href = EXTRA_GOOGLE_FONTS_URL;
  document.head.appendChild(link);
}

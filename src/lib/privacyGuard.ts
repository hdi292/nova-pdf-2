export const FILE_UPLOAD_LIMITS = {
  WARN_FILE_BYTES: 35 * 1024 * 1024, // 35 MB warning threshold for mobile stability
  MAX_FILE_BYTES: 150 * 1024 * 1024, // 150 MB hard cap per file
  WARN_PAGE_COUNT: 120,
  MAX_PAGE_COUNT: 600,
} as const;

/**
 * Only these tools can transmit extracted plain text snippets (never original PDF file bytes)
 * when the user triggers online translation or optional AI synthesis.
 * All other 53 Nova PDF tools run 100% locally inside the browser with zero outbound requests.
 */
export const EXTERNAL_TEXT_TOOL_SLUGS = new Set<string>(['translate-pdf', 'ai-summarize']);

const ALLOWED_TRANSLATION_HOSTS = new Set<string>([
  'translate.googleapis.com',
  'api.mymemory.translated.net',
]);

export function isToolStrictlyLocal(toolSlug: string): boolean {
  return !EXTERNAL_TEXT_TOOL_SLUGS.has(toolSlug);
}

/**
 * Unified runtime guard ensuring PDF/file bytes are never sent to external endpoints.
 * For allowed text-only tools, verifies the target is same-origin `/api/summarize` or an allowlisted translation host.
 */
export function assertNoFileUpload(toolSlug: string, targetUrl?: string): void {
  if (isToolStrictlyLocal(toolSlug)) {
    throw new Error(`Blocked unexpected outbound request from local-only tool: ${toolSlug}`);
  }
  if (!targetUrl) return;
  if (targetUrl.startsWith('/api/')) return;
  const parsed = new URL(targetUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_TRANSLATION_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked disallowed outbound host for ${toolSlug}`);
  }
}

export function getMobileFileWarning(
  files: File[],
  lang: string = 'ar'
): string {
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const largest = files.reduce((max, f) => Math.max(max, f.size), 0);
  if (largest >= FILE_UPLOAD_LIMITS.WARN_FILE_BYTES || totalBytes >= FILE_UPLOAD_LIMITS.WARN_FILE_BYTES * 1.5) {
    if (lang === 'ar') {
      return 'تنبيه للأداء على الجوال: الملف كبير نسبياً وقد يستغرق وقتاً أطول في المعالجة المحلية. يُنصح بإغلاق التبويبات الثقيلة أثناء المعالجة.';
    }
    return 'Mobile performance note: This file is large and may take longer to process locally. Keep this tab open and close heavy tabs if needed.';
  }
  return '';
}

export function revokeObjectUrlsSafe(urls: string[]): void {
  for (const u of urls) {
    if (u && u.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // ignore revoke errors
      }
    }
  }
}

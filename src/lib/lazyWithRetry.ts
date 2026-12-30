import { lazy, type ComponentType } from 'react';

const RELOAD_KEY = 'nova-chunk-reload-ts';
const RELOAD_COOLDOWN_MS = 15_000;

export function isDynamicImportError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message || '';
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('Loading chunk') ||
    error.name === 'ChunkLoadError'
  );
}

/**
 * Wraps React.lazy with automatic retry + a single cooldown-guarded page reload
 * so transient mobile network drops or stale dev/deploy chunks self-heal cleanly.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err) || attempt === retries) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }

    if (isDynamicImportError(lastError) && typeof window !== 'undefined') {
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || '0');
        const now = Date.now();
        if (!Number.isFinite(last) || now - last > RELOAD_COOLDOWN_MS) {
          sessionStorage.setItem(RELOAD_KEY, String(now));
          window.location.reload();
          // Keep Suspense pending while browser reloads
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // ignore storage errors and rethrow
      }
    }

    throw lastError;
  });
}

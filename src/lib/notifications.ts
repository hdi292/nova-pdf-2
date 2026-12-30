export type AppNotificationPermission = NotificationPermission | 'unsupported';

const NOTIFY_ENABLED_KEY = 'nova-notify-enabled-v1';
const NOTIFY_BANNER_DISMISSED_KEY = 'nova-notify-banner-dismissed-v1';

let originalTitle: string | null = null;
let titleListenerAttached = false;

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): AppNotificationPermission {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function readNotifyEnabled(): boolean {
  try {
    const raw = localStorage.getItem(NOTIFY_ENABLED_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function writeNotifyEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIFY_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function isNotifyBannerDismissed(): boolean {
  try {
    return localStorage.getItem(NOTIFY_BANNER_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function dismissNotifyBanner(): void {
  try {
    localStorage.setItem(NOTIFY_BANNER_DISMISSED_KEY, 'true');
  } catch {
    // ignore storage errors
  }
}

export function isUserAwayFromPage(): boolean {
  if (typeof document === 'undefined') return false;
  return document.hidden || document.visibilityState === 'hidden' || !document.hasFocus();
}

export async function requestNotificationPermission(): Promise<AppNotificationPermission> {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      writeNotifyEnabled(true);
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

/** Play a subtle, soft two-tone completion chime using Web Audio (zero external asset) */
function playCompletionChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.close().catch(() => undefined);
      return;
    }
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 gentle pleasant chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.3);
    });
    window.setTimeout(() => ctx.close().catch(() => undefined), 650);
  } catch {
    // ignore audio restrictions
  }
}

/** Restore the browser tab title automatically when the user returns to the site */
function attachTitleRestoreListener(): void {
  if (titleListenerAttached || typeof window === 'undefined') return;
  titleListenerAttached = true;

  const restore = () => {
    if (!document.hidden && originalTitle !== null) {
      document.title = originalTitle;
      originalTitle = null;
    }
  };
  document.addEventListener('visibilitychange', restore);
  window.addEventListener('focus', restore);
}

function updateBackgroundTabTitle(label: string): void {
  if (typeof document === 'undefined') return;
  attachTitleRestoreListener();
  if (originalTitle === null) {
    originalTitle = document.title;
  }
  document.title = `✅ ${label} — Nova PDF`;
}

/** Show a system notification via Service Worker (Android/PWA safe) with Window fallback */
async function dispatchSystemNotification(
  title: string,
  options: NotificationOptions & { vibrate?: number[] }
): Promise<boolean> {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  // Prefer Service Worker registration (required on Android Chrome & installed PWAs)
  if ('serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    } catch {
      // fall through to Window Notification
    }
  }

  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export interface NotifyTaskCompleteArgs {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  /** When true, sends immediately even if the page is currently focused (e.g. confirmation test) */
  force?: boolean;
}

/**
 * Notifies the user when a PDF processing or download task finishes while they left/minimized
 * the site. Combines Service Worker / OS notifications with tab-title badge and gentle chime.
 */
export async function notifyTaskComplete({
  title,
  body,
  tag = 'nova-pdf-done',
  url,
  force = false,
}: NotifyTaskCompleteArgs): Promise<boolean> {
  if (!readNotifyEnabled() && !force) return false;

  const away = isUserAwayFromPage();
  if (!away && !force) return false;

  if (away) {
    updateBackgroundTabTitle(title);
    playCompletionChime();
  }

  const targetUrl =
    url || (typeof window !== 'undefined' ? window.location.pathname || '/' : '/');

  return dispatchSystemNotification(title, {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    dir: 'rtl',
    lang: 'ar',
    tag,
    renotify: true,
    vibrate: [140, 60, 140],
    data: { url: targetUrl },
  } as NotificationOptions & { vibrate?: number[] });
}

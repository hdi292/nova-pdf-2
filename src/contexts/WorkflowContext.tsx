import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth, type CloudPreferences } from '@/src/contexts/AuthContext';
import {
  getNotificationPermission,
  notifyTaskComplete,
  readNotifyEnabled,
  requestNotificationPermission,
  writeNotifyEnabled,
  type AppNotificationPermission,
} from '@/src/lib/notifications';

export interface HistoryItem {
  id: string;
  toolSlug: string;
  toolName: string;
  fileName: string;
  sizeBytes: number;
  pageCount?: number;
  createdAt: string;
}

interface WorkflowContextValue {
  // Cross-tool file handoff
  handoffFile: File | null;
  setHandoffFile: (file: File | null) => void;
  consumeHandoffFile: () => File | null;

  // Favorites
  favorites: string[];
  toggleFavorite: (slug: string) => void;
  isFavorite: (slug: string) => boolean;

  // Recently used tools
  recentTools: string[];
  recordToolVisit: (slug: string) => void;
  removeRecentTool: (slug: string) => void;

  // Local metadata-only operation history
  history: HistoryItem[];
  addHistory: (item: Omit<HistoryItem, 'id' | 'createdAt'>) => void;
  clearHistory: () => void;

  // Auto-download preference (OFF by default so user always previews first)
  autoDownload: boolean;
  setAutoDownload: (v: boolean) => void;

  // Background completion notifications
  notifyOnComplete: boolean;
  setNotifyOnComplete: (v: boolean) => void;
  notificationPermission: AppNotificationPermission;
  enableCompletionNotifications: () => Promise<AppNotificationPermission>;

  // Quick search modal
  quickSearchOpen: boolean;
  setQuickSearchOpen: (v: boolean) => void;

  // History drawer
  historyOpen: boolean;
  setHistoryOpen: (v: boolean) => void;
}

const WorkflowContext = createContext<WorkflowContextValue | null>(null);

const FAV_KEY = 'nova-favorites-v1';
const RECENT_KEY = 'nova-recent-v1';
const HISTORY_KEY = 'nova-history-v1';
const AUTODL_KEY = 'nova-auto-download-v1';
const AUTODL_RESET_KEY = 'nova-autodl-reset-v2';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function WorkflowProvider({ children }: { children: ReactNode }) {
  const { cloudPrefs, syncPreferences } = useAuth();
  const [handoffFile, setHandoffFile] = useState<File | null>(null);
  const [favorites, setFavorites] = useState<string[]>(() => readJson(FAV_KEY, []));
  const [recentTools, setRecentTools] = useState<string[]>(() => readJson(RECENT_KEY, []));
  const [history, setHistory] = useState<HistoryItem[]>(() => readJson(HISTORY_KEY, []));
  const resetAutoDlRef = useRef<boolean>(false);
  const [autoDownload, setAutoDownloadState] = useState<boolean>(() => {
    try {
      if (localStorage.getItem(AUTODL_RESET_KEY) !== '1') {
        localStorage.setItem(AUTODL_RESET_KEY, '1');
        localStorage.setItem(AUTODL_KEY, 'false');
        resetAutoDlRef.current = true;
        return false;
      }
    } catch {
      return false;
    }
    return readJson(AUTODL_KEY, false);
  });
  const [notifyOnComplete, setNotifyOnCompleteState] = useState<boolean>(() => readNotifyEnabled());
  const [notificationPermission, setNotificationPermission] = useState<AppNotificationPermission>(() =>
    getNotificationPermission()
  );
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const syncTimerRef = useRef<number | null>(null);
  const pendingSyncRef = useRef<Partial<CloudPreferences>>({});
  const lastSyncedRef = useRef<CloudPreferences | null>(null);

  const sameList = (a: string[], b: string[]) =>
    a.length === b.length && a.every((item, i) => item === b[i]);

  const flushPendingSync = useCallback(() => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    const pending = pendingSyncRef.current;
    pendingSyncRef.current = {};

    const payload: Partial<CloudPreferences> = {};
    const last = lastSyncedRef.current;
    if (pending.favorites !== undefined && (!last || !sameList(pending.favorites, last.favorites))) {
      payload.favorites = pending.favorites;
    }
    if (
      pending.recentTools !== undefined &&
      (!last || !sameList(pending.recentTools, last.recentTools))
    ) {
      payload.recentTools = pending.recentTools;
    }
    if (pending.autoDownload !== undefined && (!last || pending.autoDownload !== last.autoDownload)) {
      payload.autoDownload = pending.autoDownload;
    }

    if (Object.keys(payload).length === 0) return;

    if (lastSyncedRef.current) {
      lastSyncedRef.current = { ...lastSyncedRef.current, ...payload };
    }
    void syncPreferences(payload);
  }, [syncPreferences]);

  const queueBatchedSync = useCallback(
    (partial: Partial<CloudPreferences>) => {
      pendingSyncRef.current = { ...pendingSyncRef.current, ...partial };
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = window.setTimeout(() => {
        flushPendingSync();
      }, 1000);
    },
    [flushPendingSync]
  );

  // Hydrate workspace preferences when signed-in user's profile loads from Firestore
  useEffect(() => {
    if (!cloudPrefs) {
      lastSyncedRef.current = null;
      return;
    }
    const effectiveAutoDl = resetAutoDlRef.current ? false : cloudPrefs.autoDownload;
    lastSyncedRef.current = {
      favorites: [...cloudPrefs.favorites],
      recentTools: [...cloudPrefs.recentTools],
      autoDownload: cloudPrefs.autoDownload,
    };
    setFavorites(cloudPrefs.favorites);
    localStorage.setItem(FAV_KEY, JSON.stringify(cloudPrefs.favorites));
    setRecentTools(cloudPrefs.recentTools);
    localStorage.setItem(RECENT_KEY, JSON.stringify(cloudPrefs.recentTools));
    setAutoDownloadState(effectiveAutoDl);
    localStorage.setItem(AUTODL_KEY, JSON.stringify(effectiveAutoDl));
    if (resetAutoDlRef.current) {
      resetAutoDlRef.current = false;
      if (cloudPrefs.autoDownload) {
        queueBatchedSync({ autoDownload: false });
      }
    }
  }, [cloudPrefs, queueBatchedSync]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      flushPendingSync();
    };
  }, [flushPendingSync]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setQuickSearchOpen(false);
        setHistoryOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const consumeHandoffFile = useCallback(() => {
    const file = handoffFile;
    if (file) {
      setHandoffFile(null);
    }
    return file;
  }, [handoffFile]);

  const toggleFavorite = useCallback(
    (slug: string) => {
      setFavorites((prev) => {
        const next = prev.includes(slug) ? prev.filter((s) => s !== slug) : [slug, ...prev];
        localStorage.setItem(FAV_KEY, JSON.stringify(next));
        queueBatchedSync({ favorites: next });
        return next;
      });
    },
    [queueBatchedSync]
  );

  const isFavorite = useCallback((slug: string) => favorites.includes(slug), [favorites]);

  const recordToolVisit = useCallback(
    (slug: string) => {
      setRecentTools((prev) => {
        if (prev[0] === slug) return prev;
        const next = [slug, ...prev.filter((s) => s !== slug)].slice(0, 8);
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        queueBatchedSync({ recentTools: next });
        return next;
      });
    },
    [queueBatchedSync]
  );

  const removeRecentTool = useCallback(
    (slug: string) => {
      setRecentTools((prev) => {
        const next = prev.filter((s) => s !== slug);
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        queueBatchedSync({ recentTools: next });
        return next;
      });
    },
    [queueBatchedSync]
  );

  const addHistory = useCallback((item: Omit<HistoryItem, 'id' | 'createdAt'>) => {
    setHistory((prev) => {
      const entry: HistoryItem = {
        ...item,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      };
      const next = [entry, ...prev].slice(0, 40);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    localStorage.removeItem(HISTORY_KEY);
  }, []);

  const setAutoDownload = useCallback(
    (v: boolean) => {
      setAutoDownloadState((prev) => {
        if (prev === v) return prev;
        localStorage.setItem(AUTODL_KEY, JSON.stringify(v));
        queueBatchedSync({ autoDownload: v });
        return v;
      });
    },
    [queueBatchedSync]
  );

  const setNotifyOnComplete = useCallback((v: boolean) => {
    setNotifyOnCompleteState(v);
    writeNotifyEnabled(v);
  }, []);

  const enableCompletionNotifications = useCallback(async (): Promise<AppNotificationPermission> => {
    const perm = await requestNotificationPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      setNotifyOnCompleteState(true);
      writeNotifyEnabled(true);
      void notifyTaskComplete({
        title: 'تم تفعيل الإشعارات',
        body: 'سننبهك هنا فور اكتمال أي عملية أو تحميل إذا غادرت الموقع.',
        tag: 'nova-notify-enabled',
        force: true,
      });
    }
    return perm;
  }, []);

  return (
    <WorkflowContext.Provider
      value={{
        handoffFile,
        setHandoffFile,
        consumeHandoffFile,
        favorites,
        toggleFavorite,
        isFavorite,
        recentTools,
        recordToolVisit,
        removeRecentTool,
        history,
        addHistory,
        clearHistory,
        autoDownload,
        setAutoDownload,
        notifyOnComplete,
        setNotifyOnComplete,
        notificationPermission,
        enableCompletionNotifications,
        quickSearchOpen,
        setQuickSearchOpen,
        historyOpen,
        setHistoryOpen,
      }}
    >
      {children}
    </WorkflowContext.Provider>
  );
}

export function useWorkflow() {
  const ctx = useContext(WorkflowContext);
  if (!ctx) throw new Error('useWorkflow must be used inside WorkflowProvider');
  return ctx;
}

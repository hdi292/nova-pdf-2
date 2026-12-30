import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  normalizeProvider,
  OperationType,
  PROFILE_LIMITS,
  sanitizePhotoUrl,
  sanitizeSlugList,
  sanitizeString,
  type AllowedProvider,
} from '@/src/lib/firebase';

export interface CloudPreferences {
  favorites: string[];
  recentTools: string[];
  autoDownload: boolean;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  provider: AllowedProvider;
  cloudPrefs: CloudPreferences | null;
  signInWithGoogle: () => Promise<User>;
  signInWithEmail: (email: string, password: string) => Promise<User>;
  signUpWithEmail: (displayName: string, email: string, password: string) => Promise<User>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  syncPreferences: (partial: Partial<CloudPreferences>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function detectProvider(u: User | null): AllowedProvider {
  if (!u || !u.providerData?.length) return 'unknown';
  return normalizeProvider(u.providerData[0]?.providerId);
}

function readLocalSlugList(key: string, maxItems: number): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? sanitizeSlugList(parsed, maxItems) : [];
  } catch {
    return [];
  }
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [, setUserVersion] = useState(0);
  const [authReady, setAuthReady] = useState(false);
  const [cloudPrefs, setCloudPrefs] = useState<CloudPreferences | null>(null);
  const loadedUidRef = useRef<string | null>(null);
  const inFlightUidRef = useRef<string | null>(null);
  const profileReadyRef = useRef(false);
  const pendingPrefsRef = useRef<Partial<CloudPreferences>>({});

  const flushPendingPrefs = useCallback(async (uid: string) => {
    const pending = pendingPrefsRef.current;
    if (Object.keys(pending).length === 0) return;
    pendingPrefsRef.current = {};

    const path = `users/${uid}`;
    const ref = doc(db, 'users', uid);
    const updatePayload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (pending.favorites !== undefined) {
      updatePayload.favorites = sanitizeSlugList(pending.favorites, PROFILE_LIMITS.FAVORITES_MAX);
    }
    if (pending.recentTools !== undefined) {
      updatePayload.recentTools = sanitizeSlugList(
        pending.recentTools,
        PROFILE_LIMITS.RECENT_TOOLS_MAX
      );
    }
    if (pending.autoDownload !== undefined) {
      updatePayload.autoDownload = Boolean(pending.autoDownload);
    }
    try {
      await updateDoc(ref, updatePayload);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, path);
      } catch {
        // Keep local preferences responsive
      }
    }
  }, []);

  const ensureUserProfile = useCallback(async (currentUser: User, force = false) => {
    // Only sync with Firestore once email is verified (matches firestore.rules)
    if (!currentUser.emailVerified) return;

    // Avoid redundant reads on token refreshes for an already-loaded profile
    if (!force && (loadedUidRef.current === currentUser.uid || inFlightUidRef.current === currentUser.uid)) {
      return;
    }

    inFlightUidRef.current = currentUser.uid;
    const path = `users/${currentUser.uid}`;
    const ref = doc(db, 'users', currentUser.uid);
    let currentOp: OperationType = OperationType.GET;

    try {
      const snap = await getDoc(ref);
      const localFavs = readLocalSlugList('nova-favorites-v1', PROFILE_LIMITS.FAVORITES_MAX);
      const localRecent = readLocalSlugList('nova-recent-v1', PROFILE_LIMITS.RECENT_TOOLS_MAX);
      const localAutoDl = localStorage.getItem('nova-auto-download-v1') === 'true';

      const displayName = sanitizeString(currentUser.displayName, PROFILE_LIMITS.DISPLAY_NAME_MAX);
      const email = sanitizeString(currentUser.email, PROFILE_LIMITS.EMAIL_MAX);
      const photoURL = sanitizePhotoUrl(currentUser.photoURL);
      const provider = detectProvider(currentUser);

      if (!snap.exists()) {
        currentOp = OperationType.CREATE;
        const payload = {
          uid: currentUser.uid,
          displayName,
          email,
          ...(photoURL ? { photoURL } : {}),
          provider,
          favorites: localFavs,
          recentTools: localRecent,
          autoDownload: localAutoDl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(ref, payload);
        profileReadyRef.current = true;
        loadedUidRef.current = currentUser.uid;
        setCloudPrefs({
          favorites: localFavs,
          recentTools: localRecent,
          autoDownload: localAutoDl,
        });
      } else {
        const data = snap.data();
        const remoteFavs = Array.isArray(data.favorites)
          ? sanitizeSlugList(data.favorites, PROFILE_LIMITS.FAVORITES_MAX)
          : [];
        const remoteRecent = Array.isArray(data.recentTools)
          ? sanitizeSlugList(data.recentTools, PROFILE_LIMITS.RECENT_TOOLS_MAX)
          : [];
        const remoteAutoDl = typeof data.autoDownload === 'boolean' ? data.autoDownload : false;
        const remotePhotoURL = typeof data.photoURL === 'string' ? data.photoURL : '';

        // Merge local and remote lists smoothly (preserving remote autoDownload preference)
        const mergedFavs = sanitizeSlugList(
          [...localFavs, ...remoteFavs],
          PROFILE_LIMITS.FAVORITES_MAX
        );
        const mergedRecent = sanitizeSlugList(
          [...localRecent, ...remoteRecent],
          PROFILE_LIMITS.RECENT_TOOLS_MAX
        );

        profileReadyRef.current = true;
        loadedUidRef.current = currentUser.uid;
        setCloudPrefs({
          favorites: mergedFavs,
          recentTools: mergedRecent,
          autoDownload: remoteAutoDl,
        });

        // Build minimal targeted update containing only fields that actually changed
        const diff: Record<string, unknown> = {};
        if (data.displayName !== displayName) diff.displayName = displayName;
        if (data.email !== email) diff.email = email;
        if (data.provider !== provider) diff.provider = provider;
        if (remotePhotoURL !== photoURL) {
          diff.photoURL = photoURL ? photoURL : deleteField();
        }
        if (!sameStringArray(mergedFavs, remoteFavs)) diff.favorites = mergedFavs;
        if (!sameStringArray(mergedRecent, remoteRecent)) diff.recentTools = mergedRecent;

        if (Object.keys(diff).length > 0) {
          currentOp = OperationType.UPDATE;
          diff.updatedAt = serverTimestamp();
          await updateDoc(ref, diff);
        }
      }

      // Flush any preference updates queued while initial profile load was in flight
      if (profileReadyRef.current) {
        await flushPendingPrefs(currentUser.uid);
      }
    } catch (error) {
      // Log structured context with accurate operation type without breaking the auth session
      try {
        handleFirestoreError(error, currentOp, path);
      } catch {
        // Keep user signed in and local storage functional
      }
    } finally {
      if (inFlightUidRef.current === currentUser.uid) {
        inFlightUidRef.current = null;
      }
    }
  }, [flushPendingPrefs]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        if (loadedUidRef.current !== firebaseUser.uid) {
          profileReadyRef.current = false;
        }
        void ensureUserProfile(firebaseUser);
      } else {
        loadedUidRef.current = null;
        inFlightUidRef.current = null;
        profileReadyRef.current = false;
        pendingPrefsRef.current = {};
        setCloudPrefs(null);
      }
    });
    return unsubscribe;
  }, [ensureUserProfile]);

  const signInWithGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    return cred.user;
  }, []);

  const signUpWithEmail = useCallback(
    async (displayName: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const cleanName = sanitizeString(displayName, PROFILE_LIMITS.DISPLAY_NAME_MAX);
      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName });
      }
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Allow signup to finish even if email verification rate-limited
      }
      return cred.user;
    },
    []
  );

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    const refreshed = auth.currentUser;
    if (refreshed) {
      setUser(refreshed);
      setUserVersion((v) => v + 1);
      await ensureUserProfile(refreshed, true);
    }
  }, [ensureUserProfile]);

  const logout = useCallback(async () => {
    await signOut(auth);
    loadedUidRef.current = null;
    inFlightUidRef.current = null;
    profileReadyRef.current = false;
    pendingPrefsRef.current = {};
    setUser(null);
    setCloudPrefs(null);
  }, []);

  const syncPreferences = useCallback(
    async (partial: Partial<CloudPreferences>) => {
      const current = auth.currentUser;
      if (!current || !current.emailVerified) return;
      if (Object.keys(partial).length === 0) return;

      // Queue updates if the profile document is still being initialized
      if (!profileReadyRef.current || loadedUidRef.current !== current.uid) {
        pendingPrefsRef.current = { ...pendingPrefsRef.current, ...partial };
        return;
      }

      const path = `users/${current.uid}`;
      const ref = doc(db, 'users', current.uid);
      const updatePayload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };

      if (partial.favorites !== undefined) {
        updatePayload.favorites = sanitizeSlugList(partial.favorites, PROFILE_LIMITS.FAVORITES_MAX);
      }
      if (partial.recentTools !== undefined) {
        updatePayload.recentTools = sanitizeSlugList(
          partial.recentTools,
          PROFILE_LIMITS.RECENT_TOOLS_MAX
        );
      }
      if (partial.autoDownload !== undefined) {
        updatePayload.autoDownload = Boolean(partial.autoDownload);
      }

      try {
        await updateDoc(ref, updatePayload);
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, path);
        } catch {
          // Keep local preferences responsive
        }
      }
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        provider: detectProvider(user),
        cloudPrefs,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        resendVerification,
        refreshUser,
        logout,
        syncPreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

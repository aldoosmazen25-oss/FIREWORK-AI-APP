import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  clearWorkspaceAccessToken,
  connectGoogleWorkspaceForCurrentUser,
  getWorkspaceAccessToken,
  initializeAuthSession,
  signInWithGoogle,
  signOutAccount,
  subscribeAuthState,
} from '../lib/firebase';
import {
  extractFirebaseErrorCode,
  logAuthDiagnostic,
  parseFirebaseAuthError,
} from '../lib/auth-diagnostics';
import {
  evaluateAuthAttemptGuard,
  evictProfileForUid,
  getCachedProfileForUid,
  isStaleAuthOperation,
  resolveInitialPageFromSearch,
  upsertProfileForUid,
  type ProfileCacheByUid,
} from '../lib/auth-state';
import { apiRequest } from '../lib/api';
import { translations, type Language, type TranslationSet } from '../i18n/translations';
import type { CategoryRecord, NotificationRecord, PageId, UserProfile } from '../types/app';
import type { PricingTransferPayload } from '../types/intelligence';
import type { AppMode } from '../utils/domain';

export type ThemeSetting = 'system' | 'light' | 'dark';

export interface ToastNotice {
  id: string;
  tone: 'neutral' | 'success' | 'warning' | 'error';
  message: string;
}

interface AuthTabBroadcastMessage {
  type: 'SIGN_OUT' | 'ACCOUNT_SWITCHED';
  uid: string | null;
  ts: number;
}

const AUTH_CHANNEL_NAME = 'firework_auth_sync_v1';
const AUTH_STORAGE_SIGNAL_KEY = 'fw_auth_sync_signal';

interface AppContextValue {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  authBusy: boolean;
  profile: UserProfile | null;
  profileSyncError: string | null;
  hasWorkspaceToken: boolean;
  categories: CategoryRecord[];
  notifications: NotificationRecord[];
  unreadNotifications: number;
  activePage: PageId;
  setActivePage: (page: PageId) => void;
  theme: ThemeSetting;
  resolvedTheme: 'light' | 'dark';
  setTheme: (next: ThemeSetting) => void;
  language: Language;
  setLanguage: (lang: Language) => void;
  t: TranslationSet;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  lensDrawerOpen: boolean;
  setLensDrawerOpen: (open: boolean) => void;
  lensPrefillPrompt: string | null;
  askLensWithPrompt: (prompt: string, openFullPage?: boolean) => void;
  clearLensPrefill: () => void;
  refreshTrigger: number;
  triggerDataRefresh: () => void;
  refreshProfile: () => Promise<UserProfile | null>;
  syncCurrentUserProfile: (overrideFields?: {
    fullName?: string;
    email?: string;
    photoUrl?: string | null;
  }) => Promise<UserProfile | null>;
  refreshNotifications: () => Promise<void>;
  switchMode: (mode: AppMode) => Promise<void>;
  handleGoogleSignIn: () => Promise<boolean>;
  handleSwitchGoogleAccount: () => Promise<boolean>;
  handleConnectWorkspace: () => Promise<boolean>;
  handleSignOut: () => Promise<void>;
  pushToast: (message: string, tone?: ToastNotice['tone']) => void;
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
  selectedMessageTargetUid: string | null;
  openDirectMessageWith: (uid: string) => void;
  clearMessageTarget: () => void;
  pricingTransfer: PricingTransferPayload | null;
  openSmartPricingWithTransfer: (payload: PricingTransferPayload) => void;
  clearPricingTransfer: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function getStoredUiPref<T extends string>(key: string, fallback: T): T {
  try {
    const val = window.localStorage.getItem(key);
    return (val as T) || fallback;
  } catch {
    return fallback;
  }
}

function stripLoginViewQueryParam() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('view') === 'login') {
      url.searchParams.delete('view');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // Ignore history API restrictions
  }
}

function syncPageQueryParam(page: PageId) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (page === 'home') {
      url.searchParams.delete('page');
    } else {
      url.searchParams.set('page', page);
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignore history API restrictions
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [profileCache, setProfileCache] = useState<ProfileCacheByUid>({});
  const [profileSyncError, setProfileSyncError] = useState<string | null>(null);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [activePage, setActivePageState] = useState<PageId>(() =>
    typeof window !== 'undefined' ? resolveInitialPageFromSearch(window.location.search) : 'home',
  );
  const [theme, setThemeState] = useState<ThemeSetting>(() =>
    getStoredUiPref<ThemeSetting>('fw_theme_v2', 'dark'),
  );
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true,
  );
  const [language, setLanguageState] = useState<Language>(() =>
    getStoredUiPref<Language>('fw_lang', 'en'),
  );
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(() =>
    getStoredUiPref<string>('fw_sidebar', 'open') === 'collapsed',
  );
  const [commandOpen, setCommandOpen] = useState(false);
  const [authModalOpenState, setAuthModalOpenState] = useState<boolean>(false);
  const [lensDrawerOpen, setLensDrawerOpen] = useState(false);
  const [lensPrefillPrompt, setLensPrefillPrompt] = useState<string | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [selectedMessageTargetUid, setSelectedMessageTargetUid] = useState<string | null>(null);
  const [pricingTransfer, setPricingTransfer] = useState<PricingTransferPayload | null>(null);

  // Refs for race-condition elimination and deduplication
  const authSyncSeqRef = useRef(0);
  const activeUidRef = useRef<string | null>(null);
  const onboardingCheckedUidRef = useRef<string | null>(null);
  const inFlightSyncByUidRef = useRef<Map<string, Promise<UserProfile | null>>>(new Map());
  const authBusyRef = useRef(false);
  const pendingInitialLoginParamRef = useRef<boolean>(
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('view') === 'login'
      : false,
  );

  // Derive active user profile strictly from UID-keyed cache
  const profile = useMemo(
    () => getCachedProfileForUid(profileCache, firebaseUser?.uid),
    [profileCache, firebaseUser?.uid],
  );

  // Authoritative DB-backed onboarding check: redirect incomplete profiles once per session UID
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    if (onboardingCheckedUidRef.current === firebaseUser.uid) return;
    onboardingCheckedUidRef.current = firebaseUser.uid;
    if (!profile.onboardingCompleted) {
      setActivePageState('professional-profile');
      syncPageQueryParam('professional-profile');
    }
  }, [authReady, firebaseUser, profile]);

  const pushToast = useCallback((message: string, tone: ToastNotice['tone'] = 'neutral') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const broadcastAuthEvent = useCallback((type: AuthTabBroadcastMessage['type'], uid: string | null) => {
    const payload: AuthTabBroadcastMessage = { type, uid, ts: Date.now() };
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
        ch.postMessage(payload);
        ch.close();
      }
    } catch {
      // Ignore BroadcastChannel unavailability
    }
    try {
      window.localStorage.setItem(AUTH_STORAGE_SIGNAL_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota / iframe restrictions
    }
  }, []);

  const setActivePage = useCallback((page: PageId) => {
    setActivePageState(page);
    syncPageQueryParam(page);
    logAuthDiagnostic({
      operation: 'workspace_switch',
      stage: 'success',
      firebaseErrorCode: null,
      firebaseErrorMessage: null,
      authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
      uid: auth.currentUser?.uid ?? null,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
      route: page,
      detail: `navigated to ${page} (auth identity untouched)`,
    });
  }, []);

  // Guard opening AuthModal when a session already exists
  const setAuthModalOpen = useCallback(
    (open: boolean) => {
      if (open && auth.currentUser) {
        logAuthDiagnostic({
          operation: 'email_signin',
          stage: 'skipped',
          firebaseErrorCode: null,
          firebaseErrorMessage: null,
          authState: 'authenticated',
          uid: auth.currentUser.uid,
          profileRetrieved: null,
          profileCreatedOrSynced: null,
          detail: 'Blocked opening AuthModal because a Firebase session is already active',
        });
        setAuthModalOpenState(false);
        return;
      }
      setAuthModalOpenState(open);
    },
    [],
  );

  const resolvedTheme: 'light' | 'dark' =
    theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
  }, [resolvedTheme]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = language;
    root.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);

  const setTheme = useCallback(
    (next: ThemeSetting) => {
      setThemeState(next);
      try {
        window.localStorage.setItem('fw_theme_v2', next);
      } catch {
        // Ignore storage error
      }
      if (profile && auth.currentUser?.uid === profile.uid) {
        apiRequest('/api/profile', {
          method: 'PUT',
          body: JSON.stringify({ preferences: { theme: next } }),
        }).catch(() => {});
      }
    },
    [profile],
  );

  const setLanguage = useCallback(
    (lang: Language) => {
      setLanguageState(lang);
      try {
        window.localStorage.setItem('fw_lang', lang);
      } catch {
        // Ignore storage error
      }
      if (profile && auth.currentUser?.uid === profile.uid) {
        apiRequest('/api/profile', {
          method: 'PUT',
          body: JSON.stringify({ preferredLanguage: lang }),
        }).catch(() => {});
      }
    },
    [profile],
  );

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    try {
      window.localStorage.setItem('fw_sidebar', collapsed ? 'collapsed' : 'open');
    } catch {
      // Ignore storage error
    }
  }, []);

  const triggerDataRefresh = useCallback(() => {
    setRefreshTrigger((n) => n + 1);
  }, []);

  // Load platform categories
  useEffect(() => {
    apiRequest<{ categories: CategoryRecord[] }>('/api/categories')
      .then((res) => setCategories(res.categories ?? []))
      .catch(() => {});
  }, []);

  const refreshNotifications = useCallback(async () => {
    const currentUid = auth.currentUser?.uid ?? null;
    if (!currentUid) {
      setNotifications([]);
      return;
    }
    try {
      const res = await apiRequest<{ notifications: NotificationRecord[] }>('/api/notifications');
      if (auth.currentUser?.uid === currentUid) {
        setNotifications(res.notifications ?? []);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  /**
   * Race-safe, UID-verified profile synchronization against Cloud Firestore.
   * Deduplicates concurrent `/api/auth/sync` calls for the same UID so `onAuthStateChanged`
   * and login/register flows never collide or overwrite another user's profile.
   */
  const syncCurrentUserProfile = useCallback(
    async (overrideFields?: {
      fullName?: string;
      email?: string;
      photoUrl?: string | null;
    }): Promise<UserProfile | null> => {
      const user = auth.currentUser;
      if (!user) {
        setProfileSyncError(null);
        return null;
      }

      const targetUid = user.uid;
      if (!overrideFields && inFlightSyncByUidRef.current.has(targetUid)) {
        return inFlightSyncByUidRef.current.get(targetUid)!;
      }

      const mySeq = ++authSyncSeqRef.current;

      const work = (async (): Promise<UserProfile | null> => {
        logAuthDiagnostic({
          operation: 'profile_sync',
          stage: 'start',
          firebaseErrorCode: null,
          firebaseErrorMessage: null,
          authState: 'authenticated',
          uid: targetUid,
          profileRetrieved: null,
          profileCreatedOrSynced: null,
        });

        try {
          const synced = await apiRequest<{ user: UserProfile }>('/api/auth/sync', {
            method: 'POST',
            body: JSON.stringify({
              email: overrideFields?.email || user.email,
              fullName: overrideFields?.fullName || user.displayName,
              photoUrl: overrideFields?.photoUrl ?? user.photoURL,
            }),
          });

          if (
            isStaleAuthOperation({
              expectedUid: targetUid,
              currentUid: auth.currentUser?.uid ?? null,
              operationSeq: mySeq,
              latestSeq: authSyncSeqRef.current,
            })
          ) {
            logAuthDiagnostic({
              operation: 'profile_sync',
              stage: 'stale_ignored',
              firebaseErrorCode: null,
              firebaseErrorMessage: null,
              authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
              uid: targetUid,
              profileRetrieved: true,
              profileCreatedOrSynced: true,
              detail: `Ignored stale profile sync for ${targetUid}`,
            });
            return null;
          }

          if (synced.user.uid !== targetUid) {
            throw new Error(`Profile ownership mismatch: expected ${targetUid}, got ${synced.user.uid}`);
          }

          setProfileCache((prev) => upsertProfileForUid(prev, targetUid, synced.user));
          setProfileSyncError(null);

          if (synced.user.preferredLanguage === 'ar' || synced.user.preferredLanguage === 'en') {
            setLanguageState(synced.user.preferredLanguage);
          }
          if (synced.user.preferences?.theme) {
            setThemeState(synced.user.preferences.theme);
          }

          logAuthDiagnostic({
            operation: 'profile_sync',
            stage: 'success',
            firebaseErrorCode: null,
            firebaseErrorMessage: null,
            authState: 'authenticated',
            uid: targetUid,
            profileRetrieved: true,
            profileCreatedOrSynced: true,
          });
          return synced.user;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to synchronize user profile.';
          if (auth.currentUser?.uid === targetUid) {
            setProfileSyncError(msg);
          }
          logAuthDiagnostic({
            operation: 'profile_sync',
            stage: 'error',
            firebaseErrorCode: extractFirebaseErrorCode(err),
            firebaseErrorMessage: msg,
            authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
            uid: targetUid,
            profileRetrieved: false,
            profileCreatedOrSynced: false,
          });
          return null;
        } finally {
          inFlightSyncByUidRef.current.delete(targetUid);
        }
      })();

      if (!overrideFields) {
        inFlightSyncByUidRef.current.set(targetUid, work);
      }
      return work;
    },
    [],
  );

  /**
   * Reads live `auth.currentUser` directly (avoiding stale React closures right after login/register).
   */
  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    const user = auth.currentUser;
    if (!user) {
      return null;
    }
    const targetUid = user.uid;
    const mySeq = ++authSyncSeqRef.current;

    logAuthDiagnostic({
      operation: 'profile_fetch',
      stage: 'start',
      firebaseErrorCode: null,
      firebaseErrorMessage: null,
      authState: 'authenticated',
      uid: targetUid,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
    });

    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/profile');
      if (
        isStaleAuthOperation({
          expectedUid: targetUid,
          currentUid: auth.currentUser?.uid ?? null,
          operationSeq: mySeq,
          latestSeq: authSyncSeqRef.current,
        })
      ) {
        logAuthDiagnostic({
          operation: 'profile_fetch',
          stage: 'stale_ignored',
          firebaseErrorCode: null,
          firebaseErrorMessage: null,
          authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
          uid: targetUid,
          profileRetrieved: true,
          profileCreatedOrSynced: null,
        });
        return null;
      }

      if (res.user.uid !== targetUid) {
        throw new Error(`Profile ownership mismatch: expected ${targetUid}, got ${res.user.uid}`);
      }

      setProfileCache((prev) => upsertProfileForUid(prev, targetUid, res.user));
      setProfileSyncError(null);
      if (res.user.preferredLanguage === 'ar' || res.user.preferredLanguage === 'en') {
        setLanguageState(res.user.preferredLanguage);
      }
      if (res.user.preferences?.theme) {
        setThemeState(res.user.preferences.theme);
      }

      logAuthDiagnostic({
        operation: 'profile_fetch',
        stage: 'success',
        firebaseErrorCode: null,
        firebaseErrorMessage: null,
        authState: 'authenticated',
        uid: targetUid,
        profileRetrieved: true,
        profileCreatedOrSynced: null,
      });
      return res.user;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load user profile.';
      if (auth.currentUser?.uid === targetUid) {
        setProfileSyncError(msg);
      }
      logAuthDiagnostic({
        operation: 'profile_fetch',
        stage: 'error',
        firebaseErrorCode: extractFirebaseErrorCode(err),
        firebaseErrorMessage: msg,
        authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
        uid: targetUid,
        profileRetrieved: false,
        profileCreatedOrSynced: null,
      });
      return null;
    }
  }, []);

  // Centralized Firebase Auth listener (single source of truth)
  useEffect(() => {
    let mounted = true;
    void initializeAuthSession();

    const unsubscribe = subscribeAuthState(async (user) => {
      if (!mounted) return;
      const prevUid = activeUidRef.current;
      const nextUid = user?.uid ?? null;
      activeUidRef.current = nextUid;

      // Invalidate any in-flight sync from previous account immediately
      if (prevUid !== nextUid) {
        authSyncSeqRef.current += 1;
        setNotifications([]);
        setSelectedMessageTargetUid(null);
        setLensPrefillPrompt(null);
        setProfileSyncError(null);
        if (prevUid) {
          setProfileCache((prev) => evictProfileForUid(prev, prevUid));
        }
      }

      setFirebaseUser(user);
      setHasWorkspaceToken(Boolean(getWorkspaceAccessToken(nextUid)));

      logAuthDiagnostic({
        operation: 'auth_state_changed',
        stage: 'success',
        firebaseErrorCode: null,
        firebaseErrorMessage: null,
        authState: nextUid ? 'authenticated' : 'unauthenticated',
        uid: nextUid,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
        detail: prevUid && nextUid && prevUid !== nextUid ? `account switched ${prevUid} -> ${nextUid}` : undefined,
      });

      if (user) {
        // Close login modal & clean ?view=login immediately whenever authenticated
        setAuthModalOpenState(false);
        stripLoginViewQueryParam();
        pendingInitialLoginParamRef.current = false;
        await syncCurrentUserProfile();
      } else {
        setProfileCache({});
        setNotifications([]);
        setHasWorkspaceToken(false);
        // Only honor ?view=login once auth initialization confirms user is signed out
        if (pendingInitialLoginParamRef.current) {
          pendingInitialLoginParamRef.current = false;
          setAuthModalOpenState(true);
        }
      }

      if (mounted) {
        setAuthReady(true);
        if (prevUid !== nextUid) {
          setRefreshTrigger((n) => n + 1);
        }
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [syncCurrentUserProfile]);

  // Cross-tab authentication synchronization (logout & account switch across browser tabs)
  useEffect(() => {
    const handleRemoteSignal = (payload: AuthTabBroadcastMessage | null) => {
      if (!payload) return;
      logAuthDiagnostic({
        operation: 'tab_sync',
        stage: 'success',
        firebaseErrorCode: null,
        firebaseErrorMessage: null,
        authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
        uid: auth.currentUser?.uid ?? null,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
        detail: `remoteEvent=${payload.type}`,
      });

      if (payload.type === 'SIGN_OUT') {
        clearWorkspaceAccessToken();
        setProfileCache({});
        setNotifications([]);
        setHasWorkspaceToken(false);
        setSelectedMessageTargetUid(null);
        setLensDrawerOpen(false);
        setCommandOpen(false);
        if (auth.currentUser) {
          void signOutAccount().catch(() => {});
        }
      } else if (payload.type === 'ACCOUNT_SWITCHED') {
        clearWorkspaceAccessToken();
        setHasWorkspaceToken(false);
        setProfileCache({});
        setNotifications([]);
        setRefreshTrigger((n) => n + 1);
      }
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
        channel.onmessage = (event) => {
          handleRemoteSignal(event.data as AuthTabBroadcastMessage);
        };
      }
    } catch {
      channel = null;
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key !== AUTH_STORAGE_SIGNAL_KEY || !e.newValue) return;
      try {
        handleRemoteSignal(JSON.parse(e.newValue) as AuthTabBroadcastMessage);
      } catch {
        // Ignore malformed payload
      }
    };

    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      if (channel) channel.close();
    };
  }, []);

  useEffect(() => {
    if (authReady && firebaseUser) {
      void refreshNotifications();
    }
  }, [authReady, firebaseUser, refreshNotifications, refreshTrigger]);

  // Global Cmd+K / Ctrl+K listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const switchMode = useCallback(
    async (mode: AppMode) => {
      if (!auth.currentUser) {
        setAuthModalOpen(true);
        pushToast('Sign in to persist Work Mode and Sleep Mode.', 'warning');
        return;
      }
      const targetUid = auth.currentUser.uid;
      try {
        const res = await apiRequest<{ user: UserProfile }>('/api/mode', {
          method: 'PUT',
          body: JSON.stringify({ mode }),
        });
        if (auth.currentUser?.uid === targetUid && res.user.uid === targetUid) {
          setProfileCache((prev) => upsertProfileForUid(prev, targetUid, res.user));
        }
        triggerDataRefresh();
        pushToast(
          mode === 'sleep'
            ? translations[language].modes.sleepDesc
            : translations[language].modes.workDesc,
          'success',
        );
      } catch (error) {
        pushToast(
          error instanceof Error ? error.message : 'Unable to switch operating mode.',
          'error',
        );
      }
    },
    [language, pushToast, setAuthModalOpen, triggerDataRefresh],
  );

  const handleGoogleSignIn = useCallback(async () => {
    const guard = evaluateAuthAttemptGuard({
      authReady,
      currentUid: auth.currentUser?.uid ?? null,
      inFlight: authBusyRef.current,
      allowWhenAuthenticated: false,
    });
    if (!guard.allowed) {
      if (guard.reason === 'already_authenticated') {
        setAuthModalOpenState(false);
        pushToast(
          language === 'ar'
            ? 'أنت مسجل الدخول بالفعل. استخدم تبديل الحساب من الإعدادات للتبديل إلى حساب آخر.'
            : 'You are already signed in. Use Switch Account in Settings to change accounts.',
          'neutral',
        );
      }
      return false;
    }

    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      const result = await signInWithGoogle({ allowAccountSwitch: false });
      const synced = await syncCurrentUserProfile({
        email: result.user.email || undefined,
        fullName: result.user.displayName || undefined,
        photoUrl: result.user.photoURL,
      });
      setAuthModalOpenState(false);
      stripLoginViewQueryParam();
      triggerDataRefresh();
      const displayName = synced?.fullName || result.user.displayName || result.user.email || 'Member';
      pushToast(
        language === 'ar' ? `تم تسجيل الدخول باسم ${displayName}` : `Signed in as ${displayName}`,
        'success',
      );
      return true;
    } catch (error) {
      const parsed = parseFirebaseAuthError(error, language);
      pushToast(parsed.userMessage, 'error');
      return false;
    } finally {
      authBusyRef.current = false;
      setAuthBusy(false);
    }
  }, [authReady, language, pushToast, syncCurrentUserProfile, triggerDataRefresh]);

  const handleSwitchGoogleAccount = useCallback(async () => {
    if (authBusyRef.current) return false;
    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      const prevUid = auth.currentUser?.uid ?? null;
      const result = await signInWithGoogle({ allowAccountSwitch: true });
      if (prevUid && prevUid !== result.user.uid) {
        setProfileCache((prev) => evictProfileForUid(prev, prevUid));
        broadcastAuthEvent('ACCOUNT_SWITCHED', result.user.uid);
      }
      const synced = await syncCurrentUserProfile({
        email: result.user.email || undefined,
        fullName: result.user.displayName || undefined,
        photoUrl: result.user.photoURL,
      });
      triggerDataRefresh();
      const displayName = synced?.fullName || result.user.displayName || result.user.email || 'Member';
      pushToast(
        language === 'ar' ? `تم التبديل إلى الحساب ${displayName}` : `Switched account to ${displayName}`,
        'success',
      );
      return true;
    } catch (error) {
      const parsed = parseFirebaseAuthError(error, language);
      pushToast(parsed.userMessage, 'error');
      return false;
    } finally {
      authBusyRef.current = false;
      setAuthBusy(false);
    }
  }, [broadcastAuthEvent, language, pushToast, syncCurrentUserProfile, triggerDataRefresh]);

  const handleConnectWorkspace = useCallback(async () => {
    if (authBusyRef.current) return false;
    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      const result = await connectGoogleWorkspaceForCurrentUser();
      setHasWorkspaceToken(Boolean(result.workspaceToken));
      if (result.user && !profile) {
        await syncCurrentUserProfile({
          email: result.user.email || undefined,
          fullName: result.user.displayName || undefined,
          photoUrl: result.user.photoURL,
        });
      }
      triggerDataRefresh();
      pushToast(
        result.workspaceToken
          ? language === 'ar'
            ? 'تم ربط Google Workspace بحسابك الحالي.'
            : 'Google Workspace connected to your current account.'
          : language === 'ar'
            ? 'تم التحقق من الحساب ولكن لم تُمنح صلاحيات Workspace.'
            : 'Account verified, but Google Workspace scopes were not granted.',
        result.workspaceToken ? 'success' : 'warning',
      );
      return Boolean(result.workspaceToken);
    } catch (error) {
      const parsed = parseFirebaseAuthError(error, language);
      pushToast(parsed.userMessage, 'error');
      return false;
    } finally {
      authBusyRef.current = false;
      setAuthBusy(false);
    }
  }, [language, profile, pushToast, syncCurrentUserProfile, triggerDataRefresh]);

  const handleSignOut = useCallback(async () => {
    const prevUid = auth.currentUser?.uid ?? null;
    authSyncSeqRef.current += 1;
    inFlightSyncByUidRef.current.clear();
    await signOutAccount();
    setProfileCache({});
    setProfileSyncError(null);
    setHasWorkspaceToken(false);
    setNotifications([]);
    setSelectedMessageTargetUid(null);
    setPricingTransfer(null);
    onboardingCheckedUidRef.current = null;
    setLensPrefillPrompt(null);
    setLensDrawerOpen(false);
    setCommandOpen(false);
    setActivePage('home');
    broadcastAuthEvent('SIGN_OUT', prevUid);
    triggerDataRefresh();
    pushToast(language === 'ar' ? 'تم تسجيل الخروج بنجاح.' : 'Signed out cleanly.', 'neutral');
  }, [broadcastAuthEvent, language, pushToast, setActivePage, triggerDataRefresh]);

  const askLensWithPrompt = useCallback(
    (prompt: string, openFullPage = false) => {
      setLensPrefillPrompt(prompt);
      if (openFullPage) {
        setActivePage('lens');
        setLensDrawerOpen(false);
      } else {
        setLensDrawerOpen(true);
      }
    },
    [setActivePage],
  );

  const clearLensPrefill = useCallback(() => setLensPrefillPrompt(null), []);

  const openDirectMessageWith = useCallback(
    (uid: string) => {
      setSelectedMessageTargetUid(uid);
      setActivePage('messages');
    },
    [setActivePage],
  );

  const clearMessageTarget = useCallback(() => setSelectedMessageTargetUid(null), []);

  const openSmartPricingWithTransfer = useCallback(
    (payload: PricingTransferPayload) => {
      setPricingTransfer(payload);
      setActivePage('smart-pricing');
    },
    [setActivePage],
  );

  const clearPricingTransfer = useCallback(() => setPricingTransfer(null), []);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const value: AppContextValue = {
    firebaseUser,
    authReady,
    authBusy,
    profile,
    profileSyncError,
    hasWorkspaceToken,
    categories,
    notifications,
    unreadNotifications,
    activePage,
    setActivePage,
    theme,
    resolvedTheme,
    setTheme,
    language,
    setLanguage,
    t: translations[language],
    sidebarCollapsed,
    setSidebarCollapsed,
    commandOpen,
    setCommandOpen,
    authModalOpen: authModalOpenState,
    setAuthModalOpen,
    lensDrawerOpen,
    setLensDrawerOpen,
    lensPrefillPrompt,
    askLensWithPrompt,
    clearLensPrefill,
    refreshTrigger,
    triggerDataRefresh,
    refreshProfile,
    syncCurrentUserProfile,
    refreshNotifications,
    switchMode,
    handleGoogleSignIn,
    handleSwitchGoogleAccount,
    handleConnectWorkspace,
    handleSignOut,
    pushToast,
    toasts,
    dismissToast,
    selectedMessageTargetUid,
    openDirectMessageWith,
    clearMessageTarget,
    pricingTransfer,
    openSmartPricingWithTransfer,
    clearPricingTransfer,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

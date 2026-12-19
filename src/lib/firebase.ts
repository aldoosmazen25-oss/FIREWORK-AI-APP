import { initializeApp, getApps } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  inMemoryPersistence,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Persistence,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  extractFirebaseErrorCode,
  logAuthDiagnostic,
} from './auth-diagnostics';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/meetings.space.readonly',
] as const;

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionProbeStarted = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionProbeStarted) return;
  connectionProbeStarted = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: the client is offline.');
    }
    // Expected permission-denied on protected probe path confirms backend reachability.
  }
}

/**
 * Standard Google Sign-In provider: requests ONLY basic identity scopes.
 * Separating basic Google authentication from sensitive Google Workspace scopes
 * prevents Google OAuth consent rejections from breaking ordinary sign-in.
 */
function createBasicGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

/**
 * Incremental Google Workspace OAuth provider: used ONLY when connecting
 * Gmail / Docs / Tasks / Forms / Meet for the currently authenticated account.
 */
function createWorkspaceGoogleProvider(loginHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = {
    prompt: loginHint ? 'consent' : 'select_account consent',
  };
  if (loginHint) {
    params.login_hint = loginHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

export const googleAuthProvider = createBasicGoogleProvider();

// Strict in-memory token cache keyed by Firebase UID (never written to localStorage/sessionStorage)
let workspaceTokenRecord: { uid: string; token: string } | null = null;
let persistencePromise: Promise<string> | null = null;
let redirectCheckPromise: Promise<void> | null = null;
let inFlightPopupPromise: Promise<unknown> | null = null;
let activeAuthListenerCount = 0;

export function getWorkspaceAccessToken(expectedUid?: string | null): string | null {
  const activeUid = expectedUid ?? auth.currentUser?.uid ?? null;
  if (!activeUid || !workspaceTokenRecord) return null;
  if (workspaceTokenRecord.uid !== activeUid) {
    // Strictly prevent cross-account token bleed
    workspaceTokenRecord = null;
    return null;
  }
  return workspaceTokenRecord.token;
}

export function clearWorkspaceAccessToken() {
  workspaceTokenRecord = null;
}

function setWorkspaceAccessTokenForUid(uid: string, token: string | null) {
  if (!uid || !token) {
    workspaceTokenRecord = null;
    return;
  }
  workspaceTokenRecord = { uid, token };
}

/**
 * Configures Firebase Auth persistence with safe fallback for restricted iframe storage.
 */
export async function ensureAuthPersistence(rememberMe = true): Promise<string> {
  const candidates: Array<{ name: string; persistence: Persistence }> = rememberMe
    ? [
        { name: 'local', persistence: browserLocalPersistence },
        { name: 'session', persistence: browserSessionPersistence },
        { name: 'memory', persistence: inMemoryPersistence },
      ]
    : [
        { name: 'session', persistence: browserSessionPersistence },
        { name: 'memory', persistence: inMemoryPersistence },
      ];

  for (const candidate of candidates) {
    try {
      await setPersistence(auth, candidate.persistence);
      logAuthDiagnostic({
        operation: 'init_persistence',
        stage: 'success',
        firebaseErrorCode: null,
        firebaseErrorMessage: null,
        authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
        uid: auth.currentUser?.uid ?? null,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
        detail: `persistence=${candidate.name}`,
      });
      return candidate.name;
    } catch (error) {
      logAuthDiagnostic({
        operation: 'init_persistence',
        stage: 'error',
        firebaseErrorCode: extractFirebaseErrorCode(error),
        firebaseErrorMessage: error instanceof Error ? error.message : String(error),
        authState: 'initializing',
        uid: auth.currentUser?.uid ?? null,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
        detail: `fallback from persistence=${candidate.name}`,
      });
    }
  }
  return 'memory';
}

/**
 * Initializes default persistence and processes any pending OAuth redirect result once on boot.
 */
export function initializeAuthSession(): Promise<void> {
  if (!persistencePromise) {
    persistencePromise = ensureAuthPersistence(true);
  }
  if (!redirectCheckPromise) {
    redirectCheckPromise = (async () => {
      await persistencePromise;
      try {
        const result = await getRedirectResult(auth);
        if (result?.user) {
          const credential = GoogleAuthProvider.credentialFromResult(result);
          if (credential?.accessToken) {
            setWorkspaceAccessTokenForUid(result.user.uid, credential.accessToken);
          }
          logAuthDiagnostic({
            operation: 'redirect_result',
            stage: 'success',
            firebaseErrorCode: null,
            firebaseErrorMessage: null,
            authState: 'authenticated',
            uid: result.user.uid,
            profileRetrieved: null,
            profileCreatedOrSynced: null,
          });
        }
      } catch (error) {
        logAuthDiagnostic({
          operation: 'redirect_result',
          stage: 'error',
          firebaseErrorCode: extractFirebaseErrorCode(error),
          firebaseErrorMessage: error instanceof Error ? error.message : String(error),
          authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
          uid: auth.currentUser?.uid ?? null,
          profileRetrieved: null,
          profileCreatedOrSynced: null,
        });
      }
    })();
  }
  return redirectCheckPromise;
}

export function subscribeAuthState(callback: (user: User | null) => void) {
  activeAuthListenerCount += 1;
  if (activeAuthListenerCount > 1) {
    logAuthDiagnostic({
      operation: 'auth_state_changed',
      stage: 'skipped',
      firebaseErrorCode: null,
      firebaseErrorMessage: null,
      authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
      uid: auth.currentUser?.uid ?? null,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
      detail: `warning: activeAuthListenerCount=${activeAuthListenerCount}`,
    });
  }

  let lastUid: string | null = null;
  const unsub = onAuthStateChanged(auth, (user) => {
    const nextUid = user?.uid ?? null;
    // Purge Workspace token whenever signed out OR UID changed directly to another account
    if (!nextUid || (workspaceTokenRecord && workspaceTokenRecord.uid !== nextUid)) {
      workspaceTokenRecord = null;
    }
    if (lastUid && nextUid && lastUid !== nextUid) {
      workspaceTokenRecord = null;
    }
    lastUid = nextUid;
    callback(user);
  });

  return () => {
    activeAuthListenerCount = Math.max(0, activeAuthListenerCount - 1);
    unsub();
  };
}

function runExclusivePopup<T>(work: () => Promise<T>): Promise<T> {
  if (inFlightPopupPromise) {
    const err = new Error(
      'Another Google sign-in popup is already open. Complete or close it first. (auth/cancelled-popup-request)',
    ) as Error & { code?: string };
    err.code = 'auth/cancelled-popup-request';
    return Promise.reject(err);
  }
  const promise = work().finally(() => {
    inFlightPopupPromise = null;
  });
  inFlightPopupPromise = promise;
  return promise;
}

/**
 * Standard Google Sign-In (basic identity only — never requests restricted Workspace scopes).
 * Use `allowAccountSwitch: true` only when intentionally switching away from an active account.
 */
export async function signInWithGoogle(options?: {
  allowAccountSwitch?: boolean;
}): Promise<{
  user: User;
  idToken: string;
}> {
  const allowAccountSwitch = Boolean(options?.allowAccountSwitch);
  const existingUid = auth.currentUser?.uid ?? null;
  const op = allowAccountSwitch ? 'google_account_switch' : 'google_signin';

  if (existingUid && !allowAccountSwitch) {
    logAuthDiagnostic({
      operation: op,
      stage: 'skipped',
      firebaseErrorCode: null,
      firebaseErrorMessage: null,
      authState: 'authenticated',
      uid: existingUid,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
      detail: 'Blocked duplicate Google sign-in while session already exists',
    });
    const current = auth.currentUser!;
    const idToken = await current.getIdToken();
    return { user: current, idToken };
  }

  logAuthDiagnostic({
    operation: op,
    stage: 'start',
    firebaseErrorCode: null,
    firebaseErrorMessage: null,
    authState: existingUid ? 'switching' : 'unauthenticated',
    uid: existingUid,
    profileRetrieved: null,
    profileCreatedOrSynced: null,
  });

  await ensureAuthPersistence(true);

  return runExclusivePopup(async () => {
    try {
      const provider = createBasicGoogleProvider();
      const result = await signInWithPopup(auth, provider);
      // Clear any previous UID's Workspace token on account switch
      if (existingUid && existingUid !== result.user.uid) {
        clearWorkspaceAccessToken();
      }
      const idToken = await result.user.getIdToken(true);
      logAuthDiagnostic({
        operation: op,
        stage: 'success',
        firebaseErrorCode: null,
        firebaseErrorMessage: null,
        authState: 'authenticated',
        uid: result.user.uid,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
      });
      return { user: result.user, idToken };
    } catch (error) {
      logAuthDiagnostic({
        operation: op,
        stage: 'error',
        firebaseErrorCode: extractFirebaseErrorCode(error),
        firebaseErrorMessage: error instanceof Error ? error.message : String(error),
        authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
        uid: auth.currentUser?.uid ?? null,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
      });
      throw error;
    }
  });
}

/**
 * Authorizes Google Workspace OAuth scopes STRICTLY for the currently authenticated user.
 * NEVER switches or restores a previously signed-in Firebase account.
 */
export async function connectGoogleWorkspaceForCurrentUser(): Promise<{
  user: User;
  workspaceToken: string | null;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    // If not signed in yet, sign in with Workspace scopes directly
    await ensureAuthPersistence(true);
    return runExclusivePopup(async () => {
      logAuthDiagnostic({
        operation: 'google_workspace_connect',
        stage: 'start',
        firebaseErrorCode: null,
        firebaseErrorMessage: null,
        authState: 'unauthenticated',
        uid: null,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
        detail: 'Unauthenticated initial Google Workspace sign-in',
      });
      try {
        const provider = createWorkspaceGoogleProvider(null);
        const result = await signInWithPopup(auth, provider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const token = credential?.accessToken ?? null;
        setWorkspaceAccessTokenForUid(result.user.uid, token);
        logAuthDiagnostic({
          operation: 'google_workspace_connect',
          stage: 'success',
          firebaseErrorCode: null,
          firebaseErrorMessage: null,
          authState: 'authenticated',
          uid: result.user.uid,
          profileRetrieved: null,
          profileCreatedOrSynced: null,
          detail: `workspaceTokenGranted=${Boolean(token)}`,
        });
        return { user: result.user, workspaceToken: token };
      } catch (error) {
        logAuthDiagnostic({
          operation: 'google_workspace_connect',
          stage: 'error',
          firebaseErrorCode: extractFirebaseErrorCode(error),
          firebaseErrorMessage: error instanceof Error ? error.message : String(error),
          authState: 'unauthenticated',
          uid: null,
          profileRetrieved: null,
          profileCreatedOrSynced: null,
        });
        throw error;
      }
    });
  }

  const expectedUid = currentUser.uid;
  const hasGoogleProvider = currentUser.providerData.some((p) => p.providerId === 'google.com');

  logAuthDiagnostic({
    operation: 'google_workspace_connect',
    stage: 'start',
    firebaseErrorCode: null,
    firebaseErrorMessage: null,
    authState: 'authenticated',
    uid: expectedUid,
    profileRetrieved: null,
    profileCreatedOrSynced: null,
    detail: hasGoogleProvider ? 'reauthenticateWithPopup (same UID)' : 'linkWithPopup (same UID)',
  });

  return runExclusivePopup(async () => {
    try {
      const provider = createWorkspaceGoogleProvider(currentUser.email);
      // Reauthenticate or link strictly preserves `expectedUid` and refuses account swaps
      const result = hasGoogleProvider
        ? await reauthenticateWithPopup(currentUser, provider)
        : await linkWithPopup(currentUser, provider);

      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      setWorkspaceAccessTokenForUid(expectedUid, token);

      logAuthDiagnostic({
        operation: 'google_workspace_connect',
        stage: 'success',
        firebaseErrorCode: null,
        firebaseErrorMessage: null,
        authState: 'authenticated',
        uid: result.user.uid,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
        detail: `uidPreserved=${result.user.uid === expectedUid}, tokenGranted=${Boolean(token)}`,
      });
      return { user: result.user, workspaceToken: token };
    } catch (error) {
      logAuthDiagnostic({
        operation: 'google_workspace_connect',
        stage: 'error',
        firebaseErrorCode: extractFirebaseErrorCode(error),
        firebaseErrorMessage: error instanceof Error ? error.message : String(error),
        authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
        uid: auth.currentUser?.uid ?? null,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
      });
      throw error;
    }
  });
}

// Backwards-compatible alias kept for callers expecting signInWithGoogleWorkspace
export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  idToken: string;
  workspaceToken: string | null;
}> {
  const { user, idToken } = await signInWithGoogle();
  return {
    user,
    idToken,
    workspaceToken: getWorkspaceAccessToken(user.uid),
  };
}

export async function signInWithEmail(email: string, password: string, rememberMe = true) {
  if (auth.currentUser) {
    logAuthDiagnostic({
      operation: 'email_signin',
      stage: 'skipped',
      firebaseErrorCode: null,
      firebaseErrorMessage: null,
      authState: 'authenticated',
      uid: auth.currentUser.uid,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
      detail: 'Blocked duplicate email sign-in while session already exists',
    });
    const idToken = await auth.currentUser.getIdToken();
    return { user: auth.currentUser, idToken };
  }

  logAuthDiagnostic({
    operation: 'email_signin',
    stage: 'start',
    firebaseErrorCode: null,
    firebaseErrorMessage: null,
    authState: 'unauthenticated',
    uid: null,
    profileRetrieved: null,
    profileCreatedOrSynced: null,
    detail: `rememberMe=${rememberMe}`,
  });

  await ensureAuthPersistence(rememberMe);
  try {
    const result = await signInWithEmailAndPassword(auth, email, password);
    clearWorkspaceAccessToken();
    const idToken = await result.user.getIdToken(true);
    logAuthDiagnostic({
      operation: 'email_signin',
      stage: 'success',
      firebaseErrorCode: null,
      firebaseErrorMessage: null,
      authState: 'authenticated',
      uid: result.user.uid,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
    });
    return { user: result.user, idToken };
  } catch (error) {
    logAuthDiagnostic({
      operation: 'email_signin',
      stage: 'error',
      firebaseErrorCode: extractFirebaseErrorCode(error),
      firebaseErrorMessage: error instanceof Error ? error.message : String(error),
      authState: 'unauthenticated',
      uid: null,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
    });
    throw error;
  }
}

export async function registerWithEmail(fullName: string, email: string, password: string) {
  if (auth.currentUser) {
    const err = new Error('An active session already exists. Sign out before creating a new account.') as Error & {
      code?: string;
    };
    err.code = 'auth/session-already-active';
    throw err;
  }

  logAuthDiagnostic({
    operation: 'email_register',
    stage: 'start',
    firebaseErrorCode: null,
    firebaseErrorMessage: null,
    authState: 'unauthenticated',
    uid: null,
    profileRetrieved: null,
    profileCreatedOrSynced: null,
  });

  await ensureAuthPersistence(true);
  try {
    const result = await createUserWithEmailAndPassword(auth, email, password);
    clearWorkspaceAccessToken();

    if (fullName.trim()) {
      await updateProfile(result.user, { displayName: fullName.trim() });
      await result.user.reload();
    }

    // Force token refresh so backend verifyIdToken immediately sees the updated `name` claim
    const idToken = await result.user.getIdToken(true);

    // Non-blocking verification email (never fails registration if email template/quota isn't set)
    sendEmailVerification(result.user).catch((verifyErr) => {
      logAuthDiagnostic({
        operation: 'email_register',
        stage: 'skipped',
        firebaseErrorCode: extractFirebaseErrorCode(verifyErr),
        firebaseErrorMessage: verifyErr instanceof Error ? verifyErr.message : String(verifyErr),
        authState: 'authenticated',
        uid: result.user.uid,
        profileRetrieved: null,
        profileCreatedOrSynced: null,
        detail: 'sendEmailVerification non-fatal skip',
      });
    });

    logAuthDiagnostic({
      operation: 'email_register',
      stage: 'success',
      firebaseErrorCode: null,
      firebaseErrorMessage: null,
      authState: 'authenticated',
      uid: result.user.uid,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
    });

    return { user: result.user, idToken };
  } catch (error) {
    const activeUser = auth.currentUser as User | null;
    logAuthDiagnostic({
      operation: 'email_register',
      stage: 'error',
      firebaseErrorCode: extractFirebaseErrorCode(error),
      firebaseErrorMessage: error instanceof Error ? error.message : String(error),
      authState: activeUser ? 'authenticated' : 'unauthenticated',
      uid: activeUser?.uid ?? null,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
    });
    throw error;
  }
}

export async function requestPasswordReset(email: string) {
  logAuthDiagnostic({
    operation: 'password_reset',
    stage: 'start',
    firebaseErrorCode: null,
    firebaseErrorMessage: null,
    authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
    uid: auth.currentUser?.uid ?? null,
    profileRetrieved: null,
    profileCreatedOrSynced: null,
  });
  try {
    await sendPasswordResetEmail(auth, email);
    logAuthDiagnostic({
      operation: 'password_reset',
      stage: 'success',
      firebaseErrorCode: null,
      firebaseErrorMessage: null,
      authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
      uid: auth.currentUser?.uid ?? null,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
    });
  } catch (error) {
    logAuthDiagnostic({
      operation: 'password_reset',
      stage: 'error',
      firebaseErrorCode: extractFirebaseErrorCode(error),
      firebaseErrorMessage: error instanceof Error ? error.message : String(error),
      authState: auth.currentUser ? 'authenticated' : 'unauthenticated',
      uid: auth.currentUser?.uid ?? null,
      profileRetrieved: null,
      profileCreatedOrSynced: null,
    });
    throw error;
  }
}

export async function signOutAccount() {
  const prevUid = auth.currentUser?.uid ?? null;
  logAuthDiagnostic({
    operation: 'sign_out',
    stage: 'start',
    firebaseErrorCode: null,
    firebaseErrorMessage: null,
    authState: prevUid ? 'authenticated' : 'unauthenticated',
    uid: prevUid,
    profileRetrieved: null,
    profileCreatedOrSynced: null,
  });
  clearWorkspaceAccessToken();
  await signOut(auth);
  logAuthDiagnostic({
    operation: 'sign_out',
    stage: 'success',
    firebaseErrorCode: null,
    firebaseErrorMessage: null,
    authState: 'unauthenticated',
    uid: null,
    profileRetrieved: null,
    profileCreatedOrSynced: null,
  });
}

export async function getFreshIdToken(forceRefresh = false): Promise<string | null> {
  const current = auth.currentUser;
  if (!current) return null;
  return await current.getIdToken(forceRefresh);
}

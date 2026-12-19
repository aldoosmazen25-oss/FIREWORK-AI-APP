/**
 * Safe development-only forensic diagnostic logger and Firebase error parser.
 *
 * SECURITY INVARIANTS:
 * - Never logs passwords, ID tokens, access tokens, refresh tokens, or OAuth credentials.
 * - Never suppresses or replaces real Firebase error codes with generic messages.
 * - Console output is strictly development-only (`import.meta.env?.DEV`).
 */

export type AuthOperation =
  | 'init_persistence'
  | 'redirect_result'
  | 'auth_state_changed'
  | 'email_signin'
  | 'email_register'
  | 'password_reset'
  | 'google_signin'
  | 'google_account_switch'
  | 'google_workspace_connect'
  | 'profile_sync'
  | 'profile_fetch'
  | 'profile_update'
  | 'sign_out'
  | 'workspace_switch'
  | 'tab_sync';

export type AuthDiagnosticStage = 'start' | 'success' | 'error' | 'skipped' | 'stale_ignored';

export type AuthLifecycleState = 'initializing' | 'authenticated' | 'unauthenticated' | 'switching';

export interface AuthDiagnosticEntry {
  ts: string;
  operation: AuthOperation;
  stage: AuthDiagnosticStage;
  firebaseErrorCode: string | null;
  firebaseErrorMessage: string | null;
  authState: AuthLifecycleState;
  uid: string | null;
  profileRetrieved: boolean | null;
  profileCreatedOrSynced: boolean | null;
  route: string;
  detail?: string;
}

export interface ParsedFirebaseAuthError {
  code: string;
  rawMessage: string;
  userMessage: string;
  isPopupCancelled: boolean;
  isConfigError: boolean;
}

const MAX_DIAGNOSTIC_ENTRIES = 100;
const diagnosticBuffer: AuthDiagnosticEntry[] = [];

function isDevEnvironment(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      return Boolean(import.meta.env.DEV);
    }
  } catch {
    // Fallback for Node test runner
  }
  return typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
}

function getCurrentRouteSafe(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    return `${window.location.pathname}${window.location.search}`;
  } catch {
    return 'unknown';
  }
}

/**
 * Strips accidental bearer tokens or long credential strings if they ever appear in error text.
 */
export function sanitizeDiagnosticMessage(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  const raw = typeof input === 'string' ? input : input instanceof Error ? input.message : String(input);
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/ya29\.[0-9A-Za-z_-]+/g, '[REDACTED_TOKEN]')
    .slice(0, 320);
}

export function extractFirebaseErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = (error as { code?: unknown }).code;
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return candidate.trim();
  }
  const msg = error instanceof Error ? error.message : '';
  const match = msg.match(/\((auth\/[a-z0-9-]+)\)/i);
  return match ? match[1].toLowerCase() : null;
}

export function logAuthDiagnostic(
  input: Omit<AuthDiagnosticEntry, 'ts' | 'route'> & { route?: string },
): AuthDiagnosticEntry {
  const entry: AuthDiagnosticEntry = {
    ts: new Date().toISOString(),
    operation: input.operation,
    stage: input.stage,
    firebaseErrorCode: input.firebaseErrorCode ?? null,
    firebaseErrorMessage: sanitizeDiagnosticMessage(input.firebaseErrorMessage),
    authState: input.authState,
    uid: input.uid ?? null,
    profileRetrieved: input.profileRetrieved ?? null,
    profileCreatedOrSynced: input.profileCreatedOrSynced ?? null,
    route: input.route || getCurrentRouteSafe(),
    ...(input.detail ? { detail: sanitizeDiagnosticMessage(input.detail) ?? undefined } : {}),
  };

  diagnosticBuffer.push(entry);
  if (diagnosticBuffer.length > MAX_DIAGNOSTIC_ENTRIES) {
    diagnosticBuffer.shift();
  }

  if (isDevEnvironment()) {
    const prefix = `[FireworkAuth:${entry.operation}:${entry.stage}]`;
    if (entry.stage === 'error') {
      console.error(prefix, entry);
    } else if (entry.stage === 'stale_ignored' || entry.stage === 'skipped') {
      console.warn(prefix, entry);
    } else {
      console.info(prefix, entry);
    }
  }

  return entry;
}

export function getAuthDiagnosticLog(): readonly AuthDiagnosticEntry[] {
  return [...diagnosticBuffer];
}

export function clearAuthDiagnosticLog(): void {
  diagnosticBuffer.length = 0;
}

/**
 * Parses Firebase Auth errors while ALWAYS preserving the real Firebase error code.
 * Never replaces real errors with opaque generic messages.
 */
export function parseFirebaseAuthError(
  error: unknown,
  language: 'en' | 'ar' = 'en',
): ParsedFirebaseAuthError {
  const code = extractFirebaseErrorCode(error) || 'auth/unknown';
  const rawMessage =
    sanitizeDiagnosticMessage(error instanceof Error ? error.message : String(error ?? '')) ||
    'Authentication error';
  const isAr = language === 'ar';

  const withCode = (msg: string) => `${msg} (${code})`;

  switch (code) {
    case 'auth/email-already-in-use':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'هذا البريد الإلكتروني مسجل مسبقاً. قم بتسجيل الدخول بدلاً من ذلك.'
            : 'This email address is already registered. Sign in instead or reset your password.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/invalid-email':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr ? 'صيغة البريد الإلكتروني غير صالحة.' : 'The email address format is invalid.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/weak-password':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'كلمة المرور ضعيفة جداً. يجب أن تكون 6 أحرف على الأقل.'
            : 'Password is too weak. Use at least 6 characters.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
            : 'Incorrect email address or password.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'مزود تسجيل الدخول هذا غير مفعّل في إعدادات Firebase Console.'
            : 'This sign-in provider is disabled in Firebase Console Authentication settings.',
        ),
        isPopupCancelled: false,
        isConfigError: true,
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'هذا النطاق غير مضاف في Authorized Domains داخل Firebase Console.'
            : 'This domain is not authorized in Firebase Console > Authentication > Settings > Authorized domains.',
        ),
        isPopupCancelled: false,
        isConfigError: true,
      };
    case 'auth/popup-blocked':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'قام المتصفح بحظر نافذة Google المنبثقة. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.'
            : 'Your browser blocked the Google sign-in popup. Allow popups for this site and retry.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'تم إغلاق نافذة تسجيل الدخول عبر Google قبل إكمال العملية.'
            : 'The Google sign-in popup was closed before completing authentication.',
        ),
        isPopupCancelled: true,
        isConfigError: false,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'تم إلغاء الطلب بسبب فتح نافذة تسجيل دخول أخرى في نفس الوقت.'
            : 'Another sign-in popup was already in progress. Complete the active popup or try again.',
        ),
        isPopupCancelled: true,
        isConfigError: false,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'يوجد حساب بهذا البريد الإلكتروني باستخدام طريقة تسجيل دخول مختلفة.'
            : 'An account already exists with this email using a different sign-in method.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/credential-already-in-use':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'حساب Google المختار مرتبط بالفعل بحساب Firework AI آخر. استخدم تبديل الحساب لتسجيل الدخول به.'
            : 'That Google account is already linked to a different Firework AI user. Use Switch Account instead of linking.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/user-mismatch':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'يجب اختيار نفس حساب Google المسجل به حالياً لربط Google Workspace.'
            : 'Select the same Google account you are currently signed in with to authorize Google Workspace.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/too-many-requests':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'تم تنفيذ محاولات كثيرة جداً. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.'
            : 'Too many authentication attempts. Wait a moment before retrying.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/network-request-failed':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr
            ? 'تعذر الاتصال بخوادم Firebase Authentication. تحقق من الاتصال بالإنترنت.'
            : 'Network error reaching Firebase Authentication. Check your connection and retry.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    case 'auth/user-disabled':
      return {
        code,
        rawMessage,
        userMessage: withCode(
          isAr ? 'تم تعطيل هذا الحساب في Firebase.' : 'This account has been disabled.',
        ),
        isPopupCancelled: false,
        isConfigError: false,
      };
    default:
      return {
        code,
        rawMessage,
        userMessage: rawMessage.includes(code) ? rawMessage : withCode(rawMessage),
        isPopupCancelled: false,
        isConfigError: code === 'auth/configuration-not-found' || code === 'auth/invalid-api-key',
      };
  }
}

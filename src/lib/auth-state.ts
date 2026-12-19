/**
 * Pure, deterministic authentication state, UID-keyed profile cache,
 * protected-route guards, and input validation helpers.
 * Safe to unit-test in Node.js without Firebase or DOM globals.
 */

import type { PageId, UserProfile } from '../types/app';

export type ProfileCacheByUid = Record<string, UserProfile>;

export const PROTECTED_PAGES: ReadonlySet<PageId> = new Set<PageId>([
  'workspace',
  'my-projects',
  'messages',
  'tasks',
  'calendar',
  'saved',
  'notifications',
  'professional-profile',
  'admin',
]);

export const VALID_PAGES: ReadonlySet<PageId> = new Set<PageId>([
  'home',
  'workspace',
  'discover-projects',
  'find-freelancers',
  'my-projects',
  'messages',
  'tasks',
  'calendar',
  'saved',
  'lens',
  'integrations',
  'notifications',
  'billing',
  'privacy',
  'settings',
  'professional-profile',
  'project-intelligence',
  'smart-pricing',
  'admin',
]);

export function isProtectedPage(page: PageId): boolean {
  return PROTECTED_PAGES.has(page);
}

export function resolveInitialPageFromSearch(search: string): PageId {
  try {
    const params = new URLSearchParams(search);
    const page = params.get('page') as PageId | null;
    if (page && VALID_PAGES.has(page)) {
      return page;
    }
  } catch {
    // Ignore malformed query string
  }
  return 'home';
}

/**
 * Strictly reads a cached profile ONLY if the active UID matches the record's UID.
 * Guarantees Account A's profile can never render under Account B's session.
 */
export function getCachedProfileForUid(
  cache: ProfileCacheByUid,
  activeUid: string | null | undefined,
): UserProfile | null {
  if (!activeUid) return null;
  const entry = cache[activeUid];
  if (!entry || entry.uid !== activeUid) return null;
  return entry;
}

/**
 * Stores a profile strictly keyed under its verified UID.
 * Rejects mismatched UID payloads so stale responses cannot overwrite another user.
 */
export function upsertProfileForUid(
  cache: ProfileCacheByUid,
  expectedUid: string,
  profile: UserProfile,
): ProfileCacheByUid {
  if (!expectedUid || profile.uid !== expectedUid) {
    return cache;
  }
  return {
    ...cache,
    [expectedUid]: profile,
  };
}

/**
 * Removes a user's cached profile (used on sign-out or account switch).
 */
export function evictProfileForUid(
  cache: ProfileCacheByUid,
  uid: string | null | undefined,
): ProfileCacheByUid {
  if (!uid || !(uid in cache)) return cache;
  const next = { ...cache };
  delete next[uid];
  return next;
}

/**
 * Detects stale async auth/profile completions to prevent race conditions
 * where an older user's profile fetch resolves after logout or account switch.
 */
export function isStaleAuthOperation(params: {
  expectedUid: string;
  currentUid: string | null;
  operationSeq: number;
  latestSeq: number;
}): boolean {
  if (!params.currentUid) return true;
  if (params.currentUid !== params.expectedUid) return true;
  if (params.operationSeq !== params.latestSeq) return true;
  return false;
}

/**
 * Prevents repeated login attempts when auth is still initializing,
 * an auth request is already in flight, or an active session already exists
 * (unless the caller explicitly invokes account switching).
 */
export function evaluateAuthAttemptGuard(params: {
  authReady: boolean;
  currentUid: string | null;
  inFlight: boolean;
  allowWhenAuthenticated?: boolean;
}): { allowed: boolean; reason?: 'initializing' | 'already_in_flight' | 'already_authenticated' } {
  if (params.inFlight) {
    return { allowed: false, reason: 'already_in_flight' };
  }
  if (!params.authReady) {
    return { allowed: false, reason: 'initializing' };
  }
  if (params.currentUid && !params.allowWhenAuthenticated) {
    return { allowed: false, reason: 'already_authenticated' };
  }
  return { allowed: true };
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmailSignInFields(
  email: string,
  password: string,
  language: 'en' | 'ar' = 'en',
): string | null {
  const isAr = language === 'ar';
  const trimmedEmail = email.trim();
  if (!trimmedEmail) {
    return isAr ? 'أدخل عنوان بريدك الإلكتروني.' : 'Enter your email address.';
  }
  if (!BASIC_EMAIL_REGEX.test(trimmedEmail)) {
    return isAr ? 'صيغة البريد الإلكتروني غير صالحة.' : 'Enter a valid email address.';
  }
  if (!password) {
    return isAr ? 'أدخل كلمة المرور.' : 'Enter your password.';
  }
  return null;
}

export function validateRegistrationFields(
  params: { fullName: string; email: string; password: string },
  language: 'en' | 'ar' = 'en',
): string | null {
  const isAr = language === 'ar';
  const trimmedName = params.fullName.trim();
  const trimmedEmail = params.email.trim();

  if (trimmedName.length < 2) {
    return isAr ? 'أدخل اسمك الكامل (حرفين على الأقل).' : 'Enter your full name (at least 2 characters).';
  }
  if (!trimmedEmail || !BASIC_EMAIL_REGEX.test(trimmedEmail)) {
    return isAr ? 'أدخل عنوان بريد إلكتروني صالح.' : 'Enter a valid email address.';
  }
  if (params.password.length < 6) {
    return isAr
      ? 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.'
      : 'Password must be at least 6 characters.';
  }
  return null;
}

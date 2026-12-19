/**
 * Pure, unit-testable cookie consent, registration consent, and transparent fee utilities
 * for Firework AI.
 */

export const COOKIE_CONSENT_STORAGE_KEY = 'fw_cookie_consent_v1';
export const COOKIE_CONSENT_EVENT = 'fw:open-cookie-settings';
export const LEGAL_TAB_EVENT = 'fw:open-legal-tab';

export type LegalTabId = 'privacy' | 'terms' | 'cookies' | 'support';

export interface CookieConsentPreferences {
  version: 1;
  essential: true;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
}

export function createCookieConsent(
  partial: Partial<Pick<CookieConsentPreferences, 'functional' | 'analytics' | 'marketing'>>,
): CookieConsentPreferences {
  return {
    version: 1,
    essential: true,
    functional: Boolean(partial.functional),
    analytics: Boolean(partial.analytics),
    marketing: Boolean(partial.marketing),
    updatedAt: new Date().toISOString(),
  };
}

export function parseStoredCookieConsent(raw: string | null): CookieConsentPreferences | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CookieConsentPreferences>;
    if (!parsed || parsed.version !== 1 || parsed.essential !== true) {
      return null;
    }
    return {
      version: 1,
      essential: true,
      functional: Boolean(parsed.functional),
      analytics: Boolean(parsed.analytics),
      marketing: Boolean(parsed.marketing),
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt.length > 0
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function getCookieConsent(): CookieConsentPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseStoredCookieConsent(window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveCookieConsent(prefs: CookieConsentPreferences): CookieConsentPreferences {
  const normalized = createCookieConsent({
    functional: prefs.functional,
    analytics: prefs.analytics,
    marketing: prefs.marketing,
  });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(normalized));
      // Enforce preference: if functional storage is declined, clear optional remembered email
      if (!normalized.functional) {
        window.localStorage.removeItem('fw_remembered_email');
      }
    } catch {
      // Ignore storage access errors in private browsing
    }
  }
  return normalized;
}

export function isFunctionalStorageAllowed(): boolean {
  const consent = getCookieConsent();
  return Boolean(consent?.functional);
}

export function openCookiePreferencesDialog() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT));
  }
}

export function validateRegistrationConsent(
  acceptedPolicies: boolean,
  language: 'en' | 'ar',
): string | null {
  if (!acceptedPolicies) {
    return language === 'ar'
      ? 'يجب الموافقة على شروط الاستخدام وسياسة الخصوصية لإنشاء الحساب.'
      : 'You must agree to the Terms of Use and Privacy Policy to create an account.';
  }
  return null;
}

/**
 * Transparent freelance proposal breakdown: Firework AI charges 0% hidden commission on proposals.
 */
export function computeProposalFeeBreakdown(proposedBudget: number): {
  grossBudget: number;
  platformCommissionRate: number;
  platformFeeAmount: number;
  estimatedFreelancerNet: number;
} {
  const safeBudget = Number.isFinite(proposedBudget) && proposedBudget > 0 ? Math.round(proposedBudget * 100) / 100 : 0;
  const platformCommissionRate = 0;
  const platformFeeAmount = 0;
  return {
    grossBudget: safeBudget,
    platformCommissionRate,
    platformFeeAmount,
    estimatedFreelancerNet: safeBudget - platformFeeAmount,
  };
}

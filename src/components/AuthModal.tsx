import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Eye, EyeOff, Globe, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { FireworkLogo, GoogleSignInButton } from './BrandIcons';
import { HlsVideoBackground } from './HlsVideoBackground';
import {
  registerWithEmail,
  requestPasswordReset,
  signInWithEmail,
} from '../lib/firebase';
import {
  extractFirebaseErrorCode,
  logAuthDiagnostic,
  parseFirebaseAuthError,
} from '../lib/auth-diagnostics';
import {
  validateEmailSignInFields,
  validateRegistrationFields,
} from '../lib/auth-state';
import { apiRequest } from '../lib/api';
import { sanitizeCsvSkills } from '../utils/domain';
import {
  isFunctionalStorageAllowed,
  LEGAL_TAB_EVENT,
  openCookiePreferencesDialog,
  validateRegistrationConsent,
  type LegalTabId,
} from '../lib/consent';

const LOGIN_FALLBACK_BACKDROP = '/src/assets/images/login_cinematic_backdrop_1795419860059.jpg';
const REMEMBERED_EMAIL_KEY = 'fw_remembered_email';

const LOGIN_HLS_STREAM_URL =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_LOGIN_VIDEO_HLS_URL
    ? String(import.meta.env.VITE_LOGIN_VIDEO_HLS_URL)
    : undefined;

export function AuthModal() {
  const {
    firebaseUser,
    authReady,
    authBusy,
    authModalOpen,
    setAuthModalOpen,
    handleGoogleSignIn,
    syncCurrentUserProfile,
    refreshProfile,
    pushToast,
    language,
    setLanguage,
    setActivePage,
  } = useApp();

  const [mode, setMode] = useState<'signin' | 'register' | 'reset'>('signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [email, setEmail] = useState(() => {
    try {
      return isFunctionalStorageAllowed()
        ? window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || ''
        : '';
    } catch {
      return '';
    }
  });
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return isFunctionalStorageAllowed()
        ? Boolean(window.localStorage.getItem(REMEMBERED_EMAIL_KEY))
        : false;
    } catch {
      return false;
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [accountType, setAccountType] = useState<'freelancer' | 'client'>('freelancer');
  const [country, setCountry] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [bio, setBio] = useState('');
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);

  const isAr = language === 'ar';

  useEffect(() => {
    if (!authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, setAuthModalOpen]);

  // Never render login/register modal while auth is initializing or a session already exists
  if (!authModalOpen || !authReady || firebaseUser) return null;

  const isSubmitting = busy || authBusy;

  const persistEmailPreference = (addr: string) => {
    try {
      if (rememberMe && isFunctionalStorageAllowed() && addr.trim()) {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, addr.trim());
      } else {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const onGoogle = async () => {
    if (isSubmitting) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    await handleGoogleSignIn();
    setBusy(false);
  };

  const onEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setInfo(null);

    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();

    if (mode === 'reset') {
      if (!trimmedEmail) {
        setError(isAr ? 'أدخل عنوان بريدك الإلكتروني.' : 'Enter your email address.');
        return;
      }
    } else if (mode === 'signin') {
      const validationErr = validateEmailSignInFields(trimmedEmail, password, language);
      if (validationErr) {
        setError(validationErr);
        return;
      }
    } else {
      const validationErr = validateRegistrationFields(
        { fullName: trimmedName, email: trimmedEmail, password },
        language,
      );
      if (validationErr) {
        setError(validationErr);
        return;
      }
      const consentErr = validateRegistrationConsent(acceptedPolicies, language);
      if (consentErr) {
        setError(consentErr);
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        await requestPasswordReset(trimmedEmail);
        setInfo(
          isAr
            ? 'تم إرسال رابط استعادة كلمة المرور إذا كان هناك حساب مرتبط بهذا البريد.'
            : 'Password recovery email sent if an account exists for this address.',
        );
      } else if (mode === 'signin') {
        persistEmailPreference(trimmedEmail);
        const { user } = await signInWithEmail(trimmedEmail, password, rememberMe);
        const synced = await syncCurrentUserProfile({
          email: user.email || trimmedEmail,
          fullName: user.displayName || undefined,
          photoUrl: user.photoURL,
        });
        setPassword('');
        setAuthModalOpen(false);
        pushToast(
          synced
            ? isAr
              ? `تم تسجيل الدخول باسم ${synced.fullName}.`
              : `Signed in as ${synced.fullName}.`
            : isAr
              ? 'تم تسجيل الدخول عبر Firebase، لكن تعذّر مزامنة ملف قاعدة البيانات حالياً.'
              : 'Signed in via Firebase, though database profile sync is currently unavailable.',
          synced ? 'success' : 'warning',
        );
      } else {
        // Step 1: Create Firebase Auth account
        persistEmailPreference(trimmedEmail);
        const { user } = await registerWithEmail(trimmedName, trimmedEmail, password);

        // Step 2: Synchronize profile in backend database (isolated so Firebase success is never lost)
        let profileSaved = false;
        try {
          const synced = await syncCurrentUserProfile({
            email: user.email || trimmedEmail,
            fullName: trimmedName,
          });
          if (synced) {
            await apiRequest('/api/profile', {
              method: 'PUT',
              body: JSON.stringify({
                fullName: trimmedName,
                accountType,
                country: country.trim(),
                skills: sanitizeCsvSkills(skillsText),
                bio: bio.trim(),
                preferredLanguage: language,
                onboardingCompleted: false,
                preferences: {
                  marketingEmails: marketingOptIn,
                  termsAcceptedAt: new Date().toISOString(),
                },
              }),
            });
            await refreshProfile();
            profileSaved = true;
          }
        } catch (profileErr) {
          logAuthDiagnostic({
            operation: 'profile_update',
            stage: 'error',
            firebaseErrorCode: extractFirebaseErrorCode(profileErr),
            firebaseErrorMessage:
              profileErr instanceof Error ? profileErr.message : String(profileErr),
            authState: 'authenticated',
            uid: user.uid,
            profileRetrieved: false,
            profileCreatedOrSynced: false,
            detail: 'Firebase account created, but backend profile update failed',
          });
        }

        setPassword('');
        setAuthModalOpen(false);
        pushToast(
          profileSaved
            ? isAr
              ? 'تم إنشاء الحساب وحفظ الملف الشخصي.'
              : 'Account created and profile saved.'
            : isAr
              ? 'تم إنشاء حساب Firebase وتسجيل الدخول، ولكن تعذّر حفظ تفاصيل الملف الشخصي في قاعدة البيانات حالياً.'
              : 'Firebase account created and signed in, but saving extended profile details failed. You can update them in Settings once the database reconnects.',
          profileSaved ? 'success' : 'warning',
        );
      }
    } catch (err: unknown) {
      const parsed = parseFirebaseAuthError(err, language);
      setError(parsed.userMessage);
    } finally {
      setBusy(false);
    }
  };

  const closeAndNavigate = (
    page: 'home' | 'discover-projects' | 'find-freelancers' | 'privacy',
    legalTab?: LegalTabId,
  ) => {
    setActivePage(page);
    setAuthModalOpen(false);
    if (page === 'privacy' && legalTab) {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent<LegalTabId>(LEGAL_TAB_EVENT, { detail: legalTab }));
      }, 60);
    }
  };

  return (
    <div
      className="dark fixed inset-0 z-50 flex flex-col bg-canvas text-ink overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-heading"
    >
      {/* Full-Screen HLS Video Background (.m3u8 + Midnight Navy backdrop scrim) */}
      <HlsVideoBackground src={LOGIN_HLS_STREAM_URL} fallbackImage={LOGIN_FALLBACK_BACKDROP} />

      {/* Solid Navigation Header */}
      <motion.header
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-20 mx-auto mt-4 w-full max-w-[1360px] px-4 sm:px-6 lg:px-8"
      >
        <div className="fw-glass-chrome flex h-14 items-center justify-between gap-4 rounded-lg border border-line-strong px-4 sm:px-5">
          <button
            type="button"
            onClick={() => closeAndNavigate('home')}
            className="flex items-center gap-2.5 text-start transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <FireworkLogo className="h-7 w-7 shrink-0" />
            <span className="font-display text-sm font-semibold tracking-tight text-ink">
              {isAr ? 'فايروورك AI' : 'Firework AI'}
            </span>
          </button>

          <nav
            aria-label={isAr ? 'روابط سريعة' : 'Authentication navigation'}
            className="hidden md:flex items-center gap-7 text-xs font-medium text-ink-secondary"
          >
            <button
              type="button"
              onClick={() => closeAndNavigate('home')}
              className="transition-colors hover:text-ink whitespace-nowrap shrink-0"
            >
              {isAr ? 'مساحة العمل' : 'Workspace'}
            </button>
            <button
              type="button"
              onClick={() => closeAndNavigate('discover-projects')}
              className="transition-colors hover:text-ink whitespace-nowrap shrink-0"
            >
              {isAr ? 'المشاريع' : 'Projects'}
            </button>
            <button
              type="button"
              onClick={() => closeAndNavigate('find-freelancers')}
              className="transition-colors hover:text-ink whitespace-nowrap shrink-0"
            >
              {isAr ? 'المستقلون' : 'Talent'}
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLanguage(isAr ? 'en' : 'ar')}
              aria-label={isAr ? 'Switch to English' : 'التبديل إلى العربية'}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink whitespace-nowrap"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isAr ? 'EN' : 'AR'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              aria-label={isAr ? 'إغلاق شاشة تسجيل الدخول' : 'Close sign in view'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line bg-surface text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </motion.header>

      {/* Main Stage: Brand Statement + Midnight Navy Auth Card */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1360px] flex-1 flex-col justify-center px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-16 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
          className="hidden lg:flex lg:max-w-md flex-col justify-end space-y-5 self-end pb-10"
        >
          <p className="text-xs font-semibold tracking-wide">
            <span className="text-fire">{isAr ? 'فايروورك AI' : 'Firework AI'}</span>
            <span className="mx-1.5 text-ink-muted" aria-hidden="true">·</span>
            <span className="text-brand">{isAr ? 'لينز AI' : 'Lens AI'}</span>
          </p>
          <h1 className="font-display text-4xl font-semibold leading-[1.12] tracking-tight text-ink text-balance">
            {isAr
              ? 'مساحة عمل ذكية تجمع الفرق والمستقلين بدقة فائقة.'
              : 'Precision workspace intelligence for modern teams.'}
          </h1>
          <p className="max-w-sm text-sm leading-relaxed text-ink-secondary">
            {isAr
              ? 'إدارة مشاريع متكاملة، وتواصل مباشر، ووكيل لينز AI المتصل بقاعدة بياناتك في بيئة واحدة.'
              : 'Unified project orchestration, direct collaboration, and autonomous Lens AI execution in one composed environment.'}
          </p>
        </motion.div>

        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto w-full max-w-[440px] md:max-w-[420px] lg:mx-0 lg:me-4 xl:me-10"
        >
          <div className="rounded-lg border border-line-strong bg-panel p-6 sm:p-8 shadow-[0_20px_48px_-16px_rgba(0,0,0,0.6)]">
            <div className="space-y-1.5">
              {mode !== 'signin' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setInfo(null);
                  }}
                  className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary transition-colors hover:text-ink"
                >
                  <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                  <span>{isAr ? 'العودة لتسجيل الدخول' : 'Back to sign in'}</span>
                </button>
              )}

              <h2
                id="auth-modal-heading"
                className="font-display text-2xl font-semibold tracking-tight text-ink"
              >
                {mode === 'signin'
                  ? isAr
                    ? 'مرحباً بعودتك'
                    : 'Welcome back'
                  : mode === 'register'
                    ? isAr
                      ? 'إنشاء حساب جديد'
                      : 'Create an account'
                    : isAr
                      ? 'استعادة كلمة المرور'
                      : 'Reset password'}
              </h2>
              <p className="text-sm text-ink-secondary">
                {mode === 'signin'
                  ? isAr
                    ? 'سجّل الدخول للمتابعة إلى فايروورك AI.'
                    : 'Sign in to continue to Firework AI.'
                  : mode === 'register'
                    ? isAr
                      ? 'أنشئ ملفك الشخصي للبدء في إدارة المشاريع والتعاون.'
                      : 'Set up your Firework AI profile to collaborate and ship work.'
                    : isAr
                      ? 'أدخل بريدك الإلكتروني لإرسال رابط استعادة كلمة المرور.'
                      : 'Enter your email address and we will send a recovery link.'}
              </p>
            </div>

            <form onSubmit={onEmailSubmit} className="mt-6 space-y-4" noValidate>
              {mode === 'register' && (
                <>
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="mb-1.5 block text-xs font-medium text-ink-secondary"
                    >
                      {isAr ? 'الاسم الكامل' : 'Full name'}
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={isAr ? 'ليلى منصور' : 'Layla Mansour'}
                      className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs font-medium text-ink-secondary">
                      {isAr ? 'نوع الحساب' : 'Account type'}
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setAccountType('freelancer')}
                        className={`rounded-md border px-3 py-2.5 text-xs font-medium transition-colors ${
                          accountType === 'freelancer'
                            ? 'border-brand-border bg-brand-soft text-ink'
                            : 'border-line bg-input text-ink-secondary hover:border-line-strong hover:text-ink'
                        }`}
                      >
                        {isAr ? 'مستقل' : 'Freelancer'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAccountType('client')}
                        className={`rounded-md border px-3 py-2.5 text-xs font-medium transition-colors ${
                          accountType === 'client'
                            ? 'border-brand-border bg-brand-soft text-ink'
                            : 'border-line bg-input text-ink-secondary hover:border-line-strong hover:text-ink'
                        }`}
                      >
                        {isAr ? 'عميل / صاحب عمل' : 'Client / Business'}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-xs font-medium text-ink-secondary"
                >
                  {isAr ? 'البريد الإلكتروني' : 'Email address'}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none"
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="mb-1.5 block text-xs font-medium text-ink-secondary"
                  >
                    {isAr ? 'كلمة المرور' : 'Password'}
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-md border border-line bg-input py-2.5 ps-3.5 pe-11 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? isAr
                            ? 'إخفاء كلمة المرور'
                            : 'Hide password'
                          : isAr
                            ? 'إظهار كلمة المرور'
                            : 'Show password'
                      }
                      className="absolute inset-y-0 end-0 flex items-center px-3.5 text-ink-muted transition-colors hover:text-ink focus:outline-none"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'signin' && (
                <div className="flex items-center justify-between gap-3 pt-0.5 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-ink-secondary select-none">
                    <span className="relative flex h-4 w-4 items-center justify-center">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="peer sr-only"
                      />
                      <span className="h-4 w-4 rounded border border-line-strong bg-input transition-colors peer-checked:border-brand peer-checked:bg-brand" />
                      {rememberMe && (
                        <Check className="pointer-events-none absolute h-3 w-3 text-brand-contrast stroke-[2.75]" />
                      )}
                    </span>
                    <span>{isAr ? 'تذكرني' : 'Remember me'}</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                      setInfo(null);
                    }}
                    className="font-medium text-ink-secondary transition-colors hover:text-brand"
                  >
                    {isAr ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                  </button>
                </div>
              )}

              {mode === 'register' && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="auth-country"
                        className="mb-1.5 block text-xs font-medium text-ink-secondary"
                      >
                        {isAr ? 'الدولة' : 'Country'}
                      </label>
                      <input
                        id="auth-country"
                        type="text"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        placeholder={isAr ? 'الإمارات العربية المتحدة' : 'United Arab Emirates'}
                        className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-skills"
                        className="mb-1.5 block text-xs font-medium text-ink-secondary"
                      >
                        {isAr ? 'المهارات (مفصولة بفاصلة)' : 'Skills (comma-separated)'}
                      </label>
                      <input
                        id="auth-skills"
                        type="text"
                        value={skillsText}
                        onChange={(e) => setSkillsText(e.target.value)}
                        placeholder="React, Design, SQL"
                        className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="auth-bio"
                      className="mb-1.5 block text-xs font-medium text-ink-secondary"
                    >
                      {isAr ? 'نبذة مختصرة' : 'Short biography'}
                    </label>
                    <textarea
                      id="auth-bio"
                      rows={2}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder={
                        isAr ? 'اكتب نبذة مختصرة عن تخصصك...' : 'Describe your professional focus...'
                      }
                      className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none"
                    />
                  </div>

                  {/* Transparent Data Usage Notice & Registration Consents */}
                  <div className="rounded-md border border-line bg-input/70 p-3 space-y-2.5 text-xs">
                    <p className="leading-relaxed text-ink-secondary">
                      <strong className="font-medium text-ink">
                        {isAr ? 'كيف نستخدم بياناتك: ' : 'How we use your data: '}
                      </strong>
                      {isAr
                        ? 'تُستخدم بياناتك فقط لتشغيل ملفك المهني ومطابقة المشاريع ومساعد لينز AI وتأمين الحساب. لا نبيع بياناتك الشخصية أبداً ويمكنك طلب حذفها في أي وقت.'
                        : 'Your data is used strictly to run your professional profile, match projects, power Lens AI, and secure your account. We never sell personal data, and you may request deletion anytime.'}
                    </p>

                    <label className="flex items-start gap-2.5 cursor-pointer text-ink-secondary">
                      <input
                        id="auth-accept-policies"
                        type="checkbox"
                        checked={acceptedPolicies}
                        onChange={(e) => setAcceptedPolicies(e.target.checked)}
                        required
                        className="mt-0.5 h-4 w-4 shrink-0 accent-brand rounded"
                      />
                      <span className="leading-relaxed">
                        {isAr ? 'أوافق على ' : 'I agree to the '}
                        <button
                          type="button"
                          onClick={() => closeAndNavigate('privacy', 'terms')}
                          className="font-medium text-brand underline-offset-4 hover:underline"
                        >
                          {isAr ? 'شروط الاستخدام' : 'Terms of Use'}
                        </button>
                        {isAr ? ' و' : ' and '}
                        <button
                          type="button"
                          onClick={() => closeAndNavigate('privacy', 'privacy')}
                          className="font-medium text-brand underline-offset-4 hover:underline"
                        >
                          {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
                        </button>
                        {isAr ? ' (إلزامي).' : ' (required).'}
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer text-ink-muted">
                      <input
                        id="auth-marketing-optin"
                        type="checkbox"
                        checked={marketingOptIn}
                        onChange={(e) => setMarketingOptIn(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-brand rounded"
                      />
                      <span className="leading-relaxed">
                        {isAr
                          ? 'أرغب في استلام تحديثات اختيارية حول ميزات المنصة (يمكن إلغاء الاشتراك في أي وقت).'
                          : 'Send me optional product updates and tips (unsubscribe anytime).'}
                      </span>
                    </label>
                  </div>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-md border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs leading-relaxed text-danger"
                >
                  {error}
                </div>
              )}
              {info && (
                <div
                  role="status"
                  className="rounded-md border border-success/30 bg-success-soft px-3.5 py-2.5 text-xs leading-relaxed text-success"
                >
                  {info}
                </div>
              )}

              {/* Primary Strategic Fire Orange Submit Button */}
              <button
                type="submit"
                disabled={busy}
                className="mt-1 flex h-11 w-full items-center justify-center rounded-md bg-fire px-4 text-sm font-semibold text-fire-contrast transition-colors duration-150 hover:bg-fire-hover active:bg-fire-active disabled:opacity-50"
              >
                {busy
                  ? isAr
                    ? 'جاري المعالجة...'
                    : 'Processing...'
                  : mode === 'signin'
                    ? isAr
                      ? 'تسجيل الدخول'
                      : 'Sign In'
                    : mode === 'register'
                      ? isAr
                        ? 'إنشاء الحساب'
                        : 'Create Account'
                      : isAr
                        ? 'إرسال رابط الاستعادة'
                        : 'Send Recovery Link'}
              </button>
            </form>

            {mode !== 'reset' && (
              <>
                <div className="my-5 flex items-center gap-3 text-[11px] text-ink-muted">
                  <div className="h-px flex-1 bg-line" />
                  <span>{isAr ? 'أو المتابعة عبر' : 'or continue with'}</span>
                  <div className="h-px flex-1 bg-line" />
                </div>

                <GoogleSignInButton
                  onClick={onGoogle}
                  disabled={busy}
                  className="w-full !h-11 !rounded-md"
                  label={isAr ? 'المتابعة باستخدام Google' : 'Continue with Google'}
                />
                <p className="mt-2.5 text-center text-[11px] leading-relaxed text-ink-muted">
                  {isAr
                    ? 'بالمتابعة عبر Google، فإنك تقرّ باطلاعك على '
                    : 'By continuing with Google, you acknowledge our '}
                  <button
                    type="button"
                    onClick={() => closeAndNavigate('privacy', 'terms')}
                    className="text-ink-secondary underline-offset-4 hover:text-ink hover:underline"
                  >
                    {isAr ? 'شروط الاستخدام' : 'Terms of Use'}
                  </button>
                  {isAr ? ' و' : ' & '}
                  <button
                    type="button"
                    onClick={() => closeAndNavigate('privacy', 'privacy')}
                    className="text-ink-secondary underline-offset-4 hover:text-ink hover:underline"
                  >
                    {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
                  </button>
                  .
                </p>
              </>
            )}

            <div className="mt-6 border-t border-line pt-5 text-center text-xs text-ink-secondary">
              {mode === 'signin' ? (
                <span>
                  {isAr ? 'جديد في فايروورك AI؟ ' : 'New to Firework AI? '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                      setInfo(null);
                    }}
                    className="font-medium text-brand underline-offset-4 transition-colors hover:underline"
                  >
                    {isAr ? 'إنشاء حساب' : 'Create an account'}
                  </button>
                </span>
              ) : (
                <span>
                  {isAr ? 'لديك حساب بالفعل؟ ' : 'Already have an account? '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError(null);
                      setInfo(null);
                    }}
                    className="font-medium text-brand underline-offset-4 transition-colors hover:underline"
                  >
                    {isAr ? 'تسجيل الدخول' : 'Sign in'}
                  </button>
                </span>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[11px] text-ink-muted">
                <button
                  type="button"
                  onClick={() => closeAndNavigate('privacy', 'privacy')}
                  className="underline-offset-4 transition-colors hover:text-ink hover:underline"
                >
                  {isAr ? 'الخصوصية' : 'Privacy'}
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => closeAndNavigate('privacy', 'terms')}
                  className="underline-offset-4 transition-colors hover:text-ink hover:underline"
                >
                  {isAr ? 'الشروط' : 'Terms'}
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => openCookiePreferencesDialog()}
                  className="underline-offset-4 transition-colors hover:text-ink hover:underline"
                >
                  {isAr ? 'تفضيلات الكوكيز' : 'Cookie Preferences'}
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => closeAndNavigate('privacy', 'support')}
                  className="underline-offset-4 transition-colors hover:text-ink hover:underline"
                >
                  {isAr ? 'الدعم الفني' : 'Support'}
                </button>
              </div>
            </div>
          </div>
        </motion.section>
      </main>
    </div>
  );
}

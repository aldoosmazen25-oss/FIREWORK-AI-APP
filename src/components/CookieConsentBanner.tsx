import React, { useEffect, useState } from 'react';
import { Cookie, SlidersHorizontal, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  COOKIE_CONSENT_EVENT,
  createCookieConsent,
  getCookieConsent,
  LEGAL_TAB_EVENT,
  saveCookieConsent,
  type CookieConsentPreferences,
} from '../lib/consent';
import { FrostedBackdrop } from './FrostedBackdrop';

export function CookieConsentBanner() {
  const { language, setActivePage, pushToast } = useApp();
  const isAr = language === 'ar';

  const [stored, setStored] = useState<CookieConsentPreferences | null>(() => getCookieConsent());
  const [bannerVisible, setBannerVisible] = useState<boolean>(() => !getCookieConsent());
  const [prefsOpen, setPrefsOpen] = useState(false);

  const [functional, setFunctional] = useState<boolean>(() => stored?.functional ?? false);
  const [analytics, setAnalytics] = useState<boolean>(() => stored?.analytics ?? false);
  const [marketing, setMarketing] = useState<boolean>(() => stored?.marketing ?? false);

  useEffect(() => {
    const onOpenSettings = () => {
      const current = getCookieConsent();
      setStored(current);
      setFunctional(current?.functional ?? false);
      setAnalytics(current?.analytics ?? false);
      setMarketing(current?.marketing ?? false);
      setPrefsOpen(true);
      setBannerVisible(true);
    };
    window.addEventListener(COOKIE_CONSENT_EVENT, onOpenSettings);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, onOpenSettings);
  }, []);

  useEffect(() => {
    if (!prefsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPrefsOpen(false);
        if (stored) setBannerVisible(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [prefsOpen, stored]);

  if (!bannerVisible && !prefsOpen) return null;

  const commitPreferences = (next: { functional: boolean; analytics: boolean; marketing: boolean }, toastMsg: string) => {
    const saved = saveCookieConsent(createCookieConsent(next));
    setStored(saved);
    setFunctional(saved.functional);
    setAnalytics(saved.analytics);
    setMarketing(saved.marketing);
    setPrefsOpen(false);
    setBannerVisible(false);
    pushToast(toastMsg, 'success');
  };

  const openCookiePolicy = () => {
    setActivePage('privacy');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent(LEGAL_TAB_EVENT, { detail: 'cookies' }));
    }, 30);
    setPrefsOpen(false);
  };

  return (
    <>
      {/* Detailed Preferences Modal */}
      <FrostedBackdrop
        open={prefsOpen}
        variant="modal"
        intensity="standard"
        onDismiss={() => {
          setPrefsOpen(false);
          if (stored) setBannerVisible(false);
        }}
        ariaLabelledBy="cookie-prefs-title"
      >
        <div className="glass-popover w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-lg p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-md border border-brand-border bg-brand-soft text-brand shrink-0">
                  <Cookie className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="cookie-prefs-title" className="text-base font-semibold text-ink">
                    {isAr ? 'إدارة تفضيلات ملفات تعريف الارتباط' : 'Manage Cookie Preferences'}
                  </h2>
                  <p className="text-xs text-ink-secondary">
                    {isAr
                      ? 'تحكم بدقة في التخزين المحلي وملفات تعريف الارتباط غير الضرورية.'
                      : 'Choose which optional storage categories Firework AI may use.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPrefsOpen(false);
                  if (stored) setBannerVisible(false);
                }}
                aria-label={isAr ? 'إغلاق تفضيلات الكوكيز' : 'Close cookie preferences'}
                className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-hover hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="divide-y divide-line text-xs">
              <div className="flex items-start justify-between gap-4 py-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-ink">
                    {isAr ? 'ضرورية لتشغيل المنصة' : 'Strictly Necessary'}
                  </p>
                  <p className="text-ink-secondary leading-relaxed">
                    {isAr
                      ? 'مطلوبة لجلسة تسجيل الدخول عبر Firebase، وأمان الطلبات، واللغة، والمظهر، وحفظ اختيارك هذا.'
                      : 'Required for Firebase authentication sessions, security protections, language/theme accessibility, and saving your consent choice.'}
                  </p>
                </div>
                <span className="shrink-0 rounded-md border border-line bg-panel px-2.5 py-1 font-medium text-ink-secondary">
                  {isAr ? 'مفعّلة دائماً' : 'Always On'}
                </span>
              </div>

              <label className="flex cursor-pointer items-start justify-between gap-4 py-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-ink">
                    {isAr ? 'وظيفية وتخصيص مساحة العمل' : 'Functional Preferences'}
                  </p>
                  <p className="text-ink-secondary leading-relaxed">
                    {isAr
                      ? 'تحفظ تفضيلات اختيارية مثل تذكر بريد الدخول وطيّ القائمة الجانبية.'
                      : 'Remembers optional convenience preferences such as remembered sign-in email and sidebar layout.'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={functional}
                  onChange={(e) => setFunctional(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-brand"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-4 py-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-ink">
                    {isAr ? 'تحليلات الأداء الداخلية' : 'Internal Performance Diagnostics'}
                  </p>
                  <p className="text-ink-secondary leading-relaxed">
                    {isAr
                      ? 'تساعدنا في تحسين استقرار المنصة دون أي أدوات تتبع إعلانية خارجية.'
                      : 'Optional internal diagnostics to improve platform reliability. Firework AI does not load third-party ad trackers.'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={analytics}
                  onChange={(e) => setAnalytics(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-brand"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-4 py-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-ink">
                    {isAr ? 'التحديثات والتواصل الاختياري' : 'Optional Product Updates'}
                  </p>
                  <p className="text-ink-secondary leading-relaxed">
                    {isAr
                      ? 'اختيارية تماماً؛ معطّلة افتراضياً ولا تُستخدم لمشاركة بياناتك مع أي طرف ثالث.'
                      : 'Strictly optional and disabled by default. Your data is never sold or shared with ad networks.'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={marketing}
                  onChange={(e) => setMarketing(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-brand"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={openCookiePolicy}
                className="text-xs font-medium text-brand underline-offset-4 hover:underline"
              >
                {isAr ? 'قراءة سياسة الكوكيز الكاملة' : 'Read full Cookie Policy'}
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    commitPreferences(
                      { functional: false, analytics: false, marketing: false },
                      isAr ? 'تم رفض الكوكيز غير الضرورية.' : 'Non-essential cookies rejected.',
                    )
                  }
                  className="rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-hover"
                >
                  {isAr ? 'رفض غير الضرورية' : 'Reject Non-Essential'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitPreferences(
                      { functional, analytics, marketing },
                      isAr ? 'تم حفظ تفضيلات ملفات تعريف الارتباط.' : 'Cookie preferences saved.',
                    )
                  }
                  className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover"
                >
                  {isAr ? 'حفظ التفضيلات' : 'Save Preferences'}
                </button>
              </div>
            </div>
        </div>
      </FrostedBackdrop>

      {/* Non-intrusive First-Visit Consent Bar */}
      {bannerVisible && !prefsOpen && (
        <aside
          aria-label={isAr ? 'موافقة ملفات تعريف الارتباط' : 'Cookie consent'}
          className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-4xl"
        >
          <div className="glass-popover flex flex-col gap-3 rounded-lg p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-start gap-3 min-w-0">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-brand-border bg-brand-soft text-brand">
                <Cookie className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-ink">
                  {isAr ? 'ملفات تعريف الارتباط والخصوصية' : 'Cookies & Privacy Controls'}
                </p>
                <p className="leading-relaxed text-ink-secondary">
                  {isAr
                    ? 'يستخدم فايروورك AI التخزين الضروري لتأمين الجلسة واللغة والمظهر، وتخزيناً اختيارياً لتحسين تجربتك دون أي إعلانات أو تتبع خارجي.'
                    : 'Firework AI uses essential storage for sign-in security, language, and theme, plus optional storage for workspace convenience — with zero third-party ad trackers.'}{' '}
                  <button
                    type="button"
                    onClick={openCookiePolicy}
                    className="font-medium text-brand underline underline-offset-2 hover:opacity-90"
                  >
                    {isAr ? 'سياسة الكوكيز' : 'Cookie Policy'}
                  </button>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPrefsOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-hover"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isAr ? 'إدارة التفضيلات' : 'Preferences'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  commitPreferences(
                    { functional: false, analytics: false, marketing: false },
                    isAr ? 'تم الاكتفاء بالكوكيز الضرورية فقط.' : 'Essential-only cookies selected.',
                  )
                }
                className="rounded-md border border-line bg-panel px-3 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-hover"
              >
                {isAr ? 'رفض غير الضرورية' : 'Reject Optional'}
              </button>
              <button
                type="button"
                onClick={() =>
                  commitPreferences(
                    { functional: true, analytics: true, marketing: true },
                    isAr ? 'تم قبول تفضيلات ملفات تعريف الارتباط.' : 'All cookie preferences accepted.',
                  )
                }
                className="rounded-md bg-brand px-3.5 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover"
              >
                {isAr ? 'قبول الكل' : 'Accept All'}
              </button>
            </div>
          </div>
        </aside>
      )}
    </>
  );
}

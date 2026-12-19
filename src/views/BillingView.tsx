import React, { useEffect, useState } from 'react';
import { Check, CreditCard, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';

interface BillingPlanDto {
  id: 'starter' | 'pro' | 'enterprise';
  nameEn: string;
  nameAr: string;
  priceMonthlyUsd: number;
  currency: string;
  featuresEn: string[];
  featuresAr: string[];
}

export function BillingView() {
  const { language, firebaseUser, setAuthModalOpen, pushToast } = useApp();
  const isAr = language === 'ar';

  const [plans, setPlans] = useState<BillingPlanDto[]>([]);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [checkoutPlan, setCheckoutPlan] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/billing/plans')
      .then((res) => res.json())
      .then((data: { plans?: BillingPlanDto[]; stripeConfigured?: boolean }) => {
        if (!active) return;
        setPlans(data.plans ?? []);
        setStripeConfigured(Boolean(data.stripeConfigured));
      })
      .catch(() => {
        if (!active) return;
        pushToast(
          isAr ? 'تعذّر تحميل خطط الاشتراك.' : 'Unable to load billing plans.',
          'error',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAr, pushToast]);

  const handleCheckout = async (planId: BillingPlanDto['id']) => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    if (planId === 'starter') {
      pushToast(
        isAr ? 'خطة البداية المجانية مفعّلة تلقائياً على حسابك.' : 'Starter plan is active on your account.',
        'neutral',
      );
      return;
    }

    setCheckoutPlan(planId);
    try {
      const res = await apiRequest<{ checkoutUrl: string }>('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ planId }),
      });
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذّر بدء جلسة الدفع عبر Stripe.'
            : 'Unable to start Stripe checkout session.',
        'error',
      );
    } finally {
      setCheckoutPlan(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <header className="fw-glass-card rounded-lg p-4 sm:p-6 lg:p-8 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-fire">
            {isAr ? 'الشفافية والخطط الاختيارية' : 'Transparent Plans & Pricing'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-ink">
            {isAr ? 'خطط فايروورك AI بدون رسوم خفية' : 'Firework AI Plans — Zero Hidden Fees'}
          </h1>
          <p className="max-w-2xl text-sm text-ink-secondary">
            {isAr
              ? 'خطة البداية ($0 شهرياً) مجانية بالكامل وتتيح إنشاء المشاريع وتقديم العروض بعمولة منصة 0%. الخطط المدفوعة اختيارية تماماً ولا تُفرض أي بطاقة ائتمان أو رسوم مفاجئة.'
              : 'The Starter plan ($0/month) is completely free and covers project posting and proposals with 0% hidden platform commission. Paid tiers are strictly optional with no credit card required.'}
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-md border border-line bg-panel px-3.5 py-2 text-xs">
          <ShieldCheck
            aria-hidden="true"
            className={`h-4 w-4 ${stripeConfigured ? 'text-success' : 'text-ink-muted'}`}
          />
          <span className="text-ink">
            {stripeConfigured
              ? isAr
                ? 'الدفع الاختياري مفعّل عبر Stripe'
                : 'Optional Stripe Checkout Active'
              : isAr
                ? 'الاشتراكات المدفوعة غير مفعّلة حالياً (وضع مجاني بالكامل)'
                : 'Paid subscriptions inactive (Free-tier mode active)'}
          </span>
        </div>
      </header>

      <div className="rounded-md border border-line bg-panel/60 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
        <strong className="font-semibold text-ink">
          {isAr ? 'إفصاح واضح قبل أي ترقية: ' : 'Clear Disclosure Before Any Upgrade: '}
        </strong>
        {isAr
          ? 'تُعرض جميع الأسعار النهائية بالدولار الأمريكي قبل الانتقال لأي صفحة دفع. لا توجد رسوم تأسيس أو خصومات تلقائية مخفية، ويمكنك إلغاء أي خطة مستقبلية قبل موعد التجديد الشهري.'
          : 'All final prices are displayed clearly in USD before any checkout step. There are no setup fees or hidden deductions, and any future optional subscription can be cancelled before its monthly renewal.'}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 rounded-lg border border-line bg-surface animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {plans.map((plan) => {
            const isFree = plan.priceMonthlyUsd === 0;
            const highlighted = plan.id === 'pro';
            const features = isAr ? plan.featuresAr : plan.featuresEn;
            const paidDisabled = !isFree && !stripeConfigured;
            return (
              <section
                key={plan.id}
                className={`fw-glass-card flex flex-col justify-between rounded-lg p-4 sm:p-6 ${
                  highlighted ? 'border-fire-border bg-surface-subtle' : ''
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold text-ink">
                      {isAr ? plan.nameAr : plan.nameEn}
                    </h2>
                    {isFree && (
                      <span className="text-[11px] font-semibold text-brand">
                        {isAr ? 'مجانية ومفعّلة' : 'Free & Active'}
                      </span>
                    )}
                    {highlighted && (
                      <span className="text-[11px] font-semibold text-fire">
                        {isAr ? 'خيار الفرق' : 'Optional Tier'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline gap-1">
                    <span className="font-mono text-3xl font-semibold text-ink">
                      ${plan.priceMonthlyUsd}
                    </span>
                    <span className="text-xs text-ink-muted">/{isAr ? 'شهرياً' : 'month'}</span>
                  </div>

                  <ul className="space-y-2.5 pt-2 text-xs text-ink-secondary">
                    {features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={checkoutPlan === plan.id || paidDisabled}
                  onClick={() => handleCheckout(plan.id)}
                  className={`mt-6 inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    highlighted && !paidDisabled
                      ? 'bg-fire text-fire-contrast hover:bg-fire-hover active:bg-fire-active'
                      : 'border border-line-strong bg-surface-subtle text-ink hover:bg-surface-hover'
                  }`}
                >
                  <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {checkoutPlan === plan.id
                      ? isAr
                        ? 'جاري تجهيز الدفع...'
                        : 'Preparing Checkout...'
                      : isFree
                        ? isAr
                          ? 'الخطة المجانية المفعّلة'
                          : 'Included Free Plan'
                        : paidDisabled
                          ? isAr
                            ? 'بوابة الدفع غير مفعّلة'
                            : 'Paid Checkout Disabled'
                          : isAr
                            ? 'الترقية الاختيارية عبر Stripe'
                            : 'Optional Upgrade via Stripe'}
                  </span>
                </button>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

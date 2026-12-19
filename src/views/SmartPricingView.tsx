import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  History,
  Info,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import {
  deletePricingCalculation,
  listPricingCalculations,
  loadProfessionalProfile,
  savePricingCalculation,
} from '../lib/intelligence-store';
import type {
  ExperienceTier,
  ProfessionalProfileRecord,
  SavedPricingCalculationRecord,
  SmartPricingInputs,
  SupportedCurrency,
} from '../types/intelligence';
import {
  calculateSmartPricing,
  formatCurrencyAmount,
  SUPPORTED_CURRENCIES,
} from '../utils/intelligence';

export function SmartPricingView() {
  const {
    firebaseUser,
    profile: userProfile,
    language,
    pricingTransfer,
    clearPricingTransfer,
    setAuthModalOpen,
    pushToast,
  } = useApp();

  const isAr = language === 'ar';

  const [proProfile, setProProfile] = useState<ProfessionalProfileRecord | null>(null);
  const [history, setHistory] = useState<SavedPricingCalculationRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  const [ratesMap, setRatesMap] = useState<Record<string, number>>({ USD: 1 });
  const [fxStatus, setFxStatus] = useState<{
    available: boolean;
    source: string;
    updatedAt?: string;
    error?: string;
  } | null>(null);

  const [inputs, setInputs] = useState<SmartPricingInputs>({
    sourceType: 'manual',
    linkedAnalysisId: null,
    linkedServiceId: null,
    title: '',
    serviceCategory: 'Web Development',
    scopeSummary: '',
    deliverables: [],
    estimatedHours: 24,
    complexity: 'medium',
    experienceLevel: 'intermediate',
    skills: [],
    deadlineUrgency: 'standard',
    additionalExpensesUsd: 0,
    pricingModel: 'fixed',
    targetMarket: 'Global / Remote',
    platformFeePercent: 0,
    platformFeeSource: 'none',
    minimumAcceptableHourlyUsd: 20,
    currency: 'USD',
    exchangeRateToUsd: 1,
  });

  const [aiExplanation, setAiExplanation] = useState<SavedPricingCalculationRecord['aiExplanation']>(null);
  const [explaining, setExplaining] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const fx = await apiRequest<{
        available: boolean;
        source: string;
        updatedAt?: string;
        rates?: Record<string, number>;
        error?: string;
      }>('/api/intelligence/exchange-rates');
      setFxStatus(fx);
      if (fx.available && fx.rates) {
        setRatesMap(fx.rates);
      }
    } catch {
      setFxStatus({
        available: false,
        source: 'unavailable',
        error: 'Live exchange rates unreachable. Continuing in USD or enter a manual rate.',
      });
    }

    if (!firebaseUser) return;
    try {
      const [pp, hist] = await Promise.all([
        loadProfessionalProfile(firebaseUser.uid, {
          fullName: userProfile?.fullName || firebaseUser.displayName || '',
          legacySkills: userProfile?.skills || [],
        }),
        listPricingCalculations(firebaseUser.uid),
      ]);
      setProProfile(pp);
      setHistory(hist);
      setInputs((prev) => ({
        ...prev,
        experienceLevel: pp.experience.level || prev.experienceLevel,
      }));
    } catch {
      // Non-fatal
    }
  }, [firebaseUser, userProfile]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Apply transferred payload from AI Project Intelligence seamlessly
  useEffect(() => {
    if (!pricingTransfer) return;
    setInputs((prev) => ({
      ...prev,
      sourceType: 'analyzed_project',
      linkedAnalysisId: pricingTransfer.linkedAnalysisId ?? null,
      linkedServiceId: pricingTransfer.linkedServiceId ?? null,
      title: pricingTransfer.title || prev.title,
      serviceCategory: pricingTransfer.serviceCategory || prev.serviceCategory,
      scopeSummary: pricingTransfer.scopeSummary || prev.scopeSummary,
      deliverables: pricingTransfer.deliverables || [],
      estimatedHours: Math.max(1, pricingTransfer.estimatedHours || prev.estimatedHours),
      complexity: pricingTransfer.complexity || prev.complexity,
      skills: pricingTransfer.skills || [],
      pricingModel: pricingTransfer.pricingModel || prev.pricingModel,
    }));
    setAiExplanation(null);
    pushToast(
      isAr
        ? 'تم نقل بيانات المشروع وتقدير الساعات إلى حاسبة التسعير الذكي!'
        : 'Project details and workload estimate transferred into Smart Pricing!',
      'success',
    );
    clearPricingTransfer();
  }, [pricingTransfer, clearPricingTransfer, pushToast, isAr]);

  const effectiveRate =
    inputs.currency === 'USD'
      ? 1
      : ratesMap[inputs.currency] ?? inputs.exchangeRateToUsd ?? null;

  const output = useMemo(() => calculateSmartPricing(inputs), [inputs]);

  const selectProfileService = (serviceId: string) => {
    const svc = proProfile?.services.find((s) => s.id === serviceId);
    if (!svc) return;
    setInputs((prev) => ({
      ...prev,
      sourceType: 'profile_service',
      linkedServiceId: svc.id,
      linkedAnalysisId: null,
      title: svc.name,
      serviceCategory: svc.typicalProjectType || prev.serviceCategory,
      scopeSummary: svc.description,
      skills: svc.associatedSkills,
      pricingModel: svc.pricingPreference === 'hourly' ? 'hourly' : 'fixed',
    }));
    setAiExplanation(null);
  };

  const handleExplainWithAi = async () => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    setExplaining(true);
    try {
      const res = await apiRequest<{
        explanation: NonNullable<SavedPricingCalculationRecord['aiExplanation']>;
      }>('/api/intelligence/pricing-recommend', {
        method: 'POST',
        body: JSON.stringify({ inputs, output, language }),
      });
      setAiExplanation(res.explanation);
      pushToast(isAr ? 'تم توليد شرح التسعير بالذكاء الاصطناعي.' : 'AI pricing explanation ready.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to generate explanation.', 'error');
    } finally {
      setExplaining(false);
    }
  };

  const handleSave = async () => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    setSaving(true);
    try {
      const saved = await savePricingCalculation({
        userUid: firebaseUser.uid,
        linkedAnalysisId: inputs.linkedAnalysisId ?? null,
        linkedServiceId: inputs.linkedServiceId ?? null,
        inputs: { ...inputs, exchangeRateToUsd: effectiveRate },
        output,
        aiExplanation,
      });
      setHistory((prev) => [saved, ...prev]);
      pushToast(isAr ? 'تم حفظ حساب التسعير.' : 'Pricing calculation saved.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save calculation.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deletePricingCalculation(id);
      setHistory((prev) => prev.filter((item) => item.id !== id));
      pushToast(isAr ? 'تم حذف الحساب.' : 'Calculation deleted.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to delete.', 'error');
    }
  };

  const fmt = (usd: number) => formatCurrencyAmount(usd, inputs.currency, effectiveRate);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            {isAr ? 'حاسبة التسعير الذكي' : 'Smart Pricing Calculator'}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {isAr
              ? 'احسب سعراً عادلاً ومربحاً عبر 3 استراتيجيات شفافة مع احتساب المصاريف ورسوم المنصات وصافي الربح.'
              : 'Estimate fair, profitable pricing across Competitive, Market-Based, and Premium strategies with transparent formulas.'}
          </p>
        </div>
        {firebaseUser && (
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong"
          >
            <History className="h-3.5 w-3.5" />
            <span>{isAr ? `السجل (${history.length})` : `History (${history.length})`}</span>
          </button>
        )}
      </header>

      {showHistory && (
        <section className="rounded-lg border border-line bg-panel p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink">
            {isAr ? 'حسابات التسعير المحفوظة' : 'Saved Pricing Calculations'}
          </h2>
          {history.length === 0 ? (
            <p className="text-xs text-ink-muted">
              {isAr ? 'لا توجد حسابات محفوظة بعد.' : 'No saved calculations yet.'}
            </p>
          ) : (
            <div className="divide-y divide-line rounded-md border border-line">
              {history.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setInputs(item.inputs);
                      setAiExplanation(item.aiExplanation);
                      setShowHistory(false);
                    }}
                    className="text-start hover:text-brand"
                  >
                    <p className="font-semibold text-ink">{item.inputs.title || item.inputs.serviceCategory}</p>
                    <p className="text-ink-muted">
                      {item.inputs.estimatedHours}h · Market: $
                      {item.output.strategies.find((s) => s.key === 'market')?.totalProjectPriceUsd ?? 0} ·{' '}
                      {new Date(item.createdAt).toLocaleDateString()}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    className="text-ink-muted hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Inputs Panel */}
      <section className="rounded-lg border border-line bg-panel p-4 sm:p-6 space-y-5">
        {inputs.sourceType === 'analyzed_project' && (
          <div className="flex items-center gap-2 rounded-md border border-brand-border bg-brand-soft/30 px-4 py-2.5 text-xs text-brand">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {isAr
                ? 'تم استيراد البيانات من تحليل المشروع. يمكنك تعديل أي قيمة بحرية وإعادة الحساب فوراً.'
                : 'Loaded from AI Project Intelligence. You can freely adjust any estimate below.'}
            </span>
          </div>
        )}

        {proProfile && proProfile.services.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-ink-secondary">{isAr ? 'اختر خدمة من ملفك:' : 'Load a profile service:'}</span>
            {proProfile.services.map((svc) => (
              <button
                key={svc.id}
                type="button"
                onClick={() => selectProfileService(svc.id)}
                className="rounded-md border border-line bg-surface px-2.5 py-1 text-ink hover:border-brand hover:text-brand"
              >
                {svc.name}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">{isAr ? 'اسم الخدمة / المشروع' : 'Project or Service Title'}</span>
            <input
              type="text"
              value={inputs.title}
              onChange={(e) => setInputs((p) => ({ ...p, title: e.target.value }))}
              placeholder={isAr ? 'مثلاً تطوير متجر إلكتروني' : 'e.g., E-commerce Redesign'}
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">{isAr ? 'الساعات التقديرية' : 'Estimated Working Hours'}</span>
            <input
              type="number"
              min="1"
              max="5000"
              value={inputs.estimatedHours}
              onChange={(e) => setInputs((p) => ({ ...p, estimatedHours: Math.max(1, Number(e.target.value) || 1) }))}
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm font-mono text-ink focus:border-brand focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">{isAr ? 'مستوى التعقيد' : 'Complexity'}</span>
            <select
              value={inputs.complexity}
              onChange={(e) =>
                setInputs((p) => ({ ...p, complexity: e.target.value as SmartPricingInputs['complexity'] }))
              }
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
            >
              <option value="low">{isAr ? 'منخفض' : 'Low'}</option>
              <option value="medium">{isAr ? 'متوسط' : 'Medium'}</option>
              <option value="high">{isAr ? 'مرتفع' : 'High'}</option>
              <option value="very_high">{isAr ? 'مرتفع جداً' : 'Very High'}</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">{isAr ? 'مستوى الخبرة' : 'Experience Tier'}</span>
            <select
              value={inputs.experienceLevel}
              onChange={(e) =>
                setInputs((p) => ({ ...p, experienceLevel: e.target.value as ExperienceTier }))
              }
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
            >
              <option value="no_experience">{isAr ? 'مبتدئ بدون خبرة' : 'No Experience'}</option>
              <option value="entry">{isAr ? 'مبتدئ (<1 سنة)' : 'Entry (<1 yr)'}</option>
              <option value="intermediate">{isAr ? 'متوسط (1–3 سنوات)' : 'Intermediate (1–3 yrs)'}</option>
              <option value="experienced">{isAr ? 'ذو خبرة (3–5 سنوات)' : 'Experienced (3–5 yrs)'}</option>
              <option value="senior">{isAr ? 'خبير أول (5–8 سنوات)' : 'Senior (5–8 yrs)'}</option>
              <option value="expert">{isAr ? 'خبير متقدم (+8 سنوات)' : 'Expert (8+ yrs)'}</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">{isAr ? 'استعجال التسليم' : 'Deadline Urgency'}</span>
            <select
              value={inputs.deadlineUrgency}
              onChange={(e) =>
                setInputs((p) => ({
                  ...p,
                  deadlineUrgency: e.target.value as SmartPricingInputs['deadlineUrgency'],
                }))
              }
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
            >
              <option value="flexible">{isAr ? 'مرن' : 'Flexible (-5%)'}</option>
              <option value="standard">{isAr ? 'قياسي' : 'Standard'}</option>
              <option value="urgent">{isAr ? 'عاجل (+25%)' : 'Urgent (+25%)'}</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">{isAr ? 'المصاريف الإضافية (USD)' : 'Additional Expenses (USD)'}</span>
            <input
              type="number"
              min="0"
              value={inputs.additionalExpensesUsd}
              onChange={(e) =>
                setInputs((p) => ({
                  ...p,
                  additionalExpensesUsd: Math.max(0, Number(e.target.value) || 0),
                }))
              }
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm font-mono text-ink focus:border-brand focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">{isAr ? 'الحد الأدنى المقبول للساعة (USD)' : 'Min. Acceptable Hourly Floor (USD)'}</span>
            <input
              type="number"
              min="1"
              value={inputs.minimumAcceptableHourlyUsd}
              onChange={(e) =>
                setInputs((p) => ({
                  ...p,
                  minimumAcceptableHourlyUsd: Math.max(1, Number(e.target.value) || 1),
                }))
              }
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm font-mono text-ink focus:border-brand focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">
              {isAr ? 'نسبة رسوم المنصة (%) — أدخلها بنفسك' : 'Platform Fee % (optional, never assumed)'}
            </span>
            <input
              type="number"
              min="0"
              max="60"
              value={inputs.platformFeePercent}
              onChange={(e) => {
                const v = Math.max(0, Math.min(60, Number(e.target.value) || 0));
                setInputs((p) => ({
                  ...p,
                  platformFeePercent: v,
                  platformFeeSource: v > 0 ? 'user_entered' : 'none',
                }));
              }}
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm font-mono text-ink focus:border-brand focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">{isAr ? 'عملة العرض' : 'Display Currency'}</span>
            <select
              value={inputs.currency}
              onChange={(e) => setInputs((p) => ({ ...p, currency: e.target.value as SupportedCurrency }))}
              className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {inputs.currency !== 'USD' && (
          <div className="text-[11px] text-ink-muted flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 shrink-0" />
            {fxStatus?.available && ratesMap[inputs.currency] ? (
              <span>
                1 USD = {ratesMap[inputs.currency]} {inputs.currency} ({fxStatus.source})
              </span>
            ) : (
              <span>
                {fxStatus?.error || 'Live rate unavailable—displaying USD until a live exchange rate is retrieved.'}
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
          <button
            type="button"
            onClick={() => void handleExplainWithAi()}
            disabled={explaining}
            className="inline-flex items-center gap-1.5 rounded-md border border-brand-border bg-brand-soft px-4 py-2 text-xs font-semibold text-brand hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${explaining ? 'animate-spin' : ''}`} />
            <span>
              {explaining
                ? isAr
                  ? 'جاري التحليل...'
                  : 'Generating Advice...'
                : isAr
                  ? 'شرح الاستراتيجيات بالذكاء الاصطناعي'
                  : 'Generate AI Pricing Advice'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-fire px-4 py-2 text-xs font-semibold text-fire-contrast hover:bg-fire-hover disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ الحساب' : 'Save Calculation'}</span>
          </button>
        </div>
      </section>

      {/* Three Distinct Pricing Strategies */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {output.strategies.map((strat) => {
          const isMarket = strat.key === 'market';
          const isPremium = strat.key === 'premium';
          return (
            <section
              key={strat.key}
              className={`rounded-lg border p-5 space-y-4 ${
                isMarket
                  ? 'border-brand-border bg-panel'
                  : 'border-line bg-panel'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">{strat.label}</h2>
                  <p className="text-[11px] text-ink-muted">
                    {strat.marketDataStatus === 'ai_estimate'
                      ? isAr
                        ? 'تقدير محسوب (وليس متوسط سوق موثقاً)'
                        : 'Calculated estimate (not verified market avg)'
                      : 'Verified user input'}
                  </p>
                </div>
                {isMarket && (
                  <span className="font-mono text-[10px] font-semibold text-brand uppercase">
                    {isAr ? 'متوازن' : 'Baseline'}
                  </span>
                )}
              </div>

              <div>
                <p className={`font-mono text-3xl font-bold tabular-nums ${isMarket ? 'text-brand' : 'text-ink'}`}>
                  {fmt(strat.totalProjectPriceUsd)}
                </p>
                <p className="mt-0.5 font-mono text-xs text-ink-muted">
                  {fmt(strat.suggestedHourlyUsd)}/hr × {inputs.estimatedHours}h
                </p>
              </div>

              <div className="space-y-1 border-y border-line py-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-ink-secondary">{isAr ? 'تكلفة العمل' : 'Labor Cost'}</span>
                  <span className="font-mono text-ink">{fmt(strat.laborCostUsd)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-secondary">{isAr ? 'المصاريف الإضافية' : 'Expenses'}</span>
                  <span className="font-mono text-ink">{fmt(output.expensesUsd)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-secondary">
                    {isAr ? `رسوم المنصة (${output.platformFeePercent}%)` : `Platform Fee (${output.platformFeePercent}%)`}
                  </span>
                  <span className="font-mono text-fire">-{fmt(strat.platformFeeUsd)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-line font-semibold">
                  <span className="text-ink">{isAr ? 'صافي الربح التقديري' : 'Est. Net Earnings'}</span>
                  <span className="font-mono text-brand">{fmt(strat.netEarningsUsd)}</span>
                </div>
              </div>

              {strat.belowCostRecoveryWarning && (
                <div className="flex items-start gap-2 rounded border border-fire-border bg-fire-soft/40 p-2.5 text-[11px] text-fire">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    {isAr
                      ? 'تحذير: صافي الربح أقل من الحد الأدنى لتغطية التكلفة الذي حددته.'
                      : 'Warning: Net hourly return falls below your minimum acceptable cost-recovery floor.'}
                  </span>
                </div>
              )}

              {isPremium && !strat.supportedByQualifications && (
                <div className="rounded border border-warning/40 bg-warning-soft p-2.5 text-[11px] text-warning">
                  {strat.qualificationNote}
                </div>
              )}

              <p className="text-xs text-ink-secondary">{strat.rationale}</p>

              <div className="space-y-1 text-[11px]">
                <p className="font-semibold text-brand">{isAr ? 'المزايا:' : 'Advantages:'}</p>
                <ul className="list-disc ps-4 text-ink-secondary">
                  {strat.advantages.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
                <p className="pt-1 font-semibold text-ink">{isAr ? 'المقايضات:' : 'Trade-offs:'}</p>
                <ul className="list-disc ps-4 text-ink-muted">
                  {strat.disadvantages.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            </section>
          );
        })}
      </div>

      {/* Formulas & Minimum Price Floor */}
      <section className="rounded-lg border border-line bg-panel p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Calculator className="h-4 w-4 text-brand" />
            <span>{isAr ? 'المعادلات المستخدمة والحد الأدنى المقبول' : 'Transparent Formulas & Minimum Floor'}</span>
          </h3>
          <span className="font-mono text-xs text-fire">
            {isAr ? 'الحد الأدنى لتغطية التكلفة: ' : 'Minimum Acceptable Price: '}
            {fmt(output.minimumAcceptablePriceUsd)}
          </span>
        </div>
        <ul className="list-disc ps-4 space-y-1 font-mono text-[11px] text-ink-secondary">
          {output.formulasUsed.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="text-ink-muted">{output.disclaimer}</p>
      </section>

      {/* AI Strategy Explanation */}
      {aiExplanation && (
        <section className="rounded-lg border border-brand-border bg-panel p-5 space-y-3 text-xs">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-brand">
            <Sparkles className="h-4 w-4" />
            <span>{isAr ? 'توصيات التسعير بالذكاء الاصطناعي' : 'AI Pricing Strategy Explanation'}</span>
          </h3>
          <p className="text-ink-secondary leading-relaxed">{aiExplanation.marketContextNote}</p>
          <ul className="list-disc ps-4 space-y-1 text-ink">
            {aiExplanation.factorBreakdown.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="rounded border border-line bg-surface p-3 text-ink">{aiExplanation.strategyAdvice}</p>
        </section>
      )}
    </div>
  );
}

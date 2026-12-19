import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  Edit3,
  FolderOpen,
  Layers,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
  Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { loadProfessionalProfile, saveProfessionalProfile } from '../lib/intelligence-store';
import type {
  AiProfileAssessment,
  CertificateItem,
  ExperienceEntry,
  ExperienceTier,
  OfferedServiceItem,
  PortfolioLinkItem,
  PricingModelPreference,
  ProfessionalProfileRecord,
  ProfessionalSkillItem,
  SkillProficiency,
} from '../types/intelligence';
import {
  createEmptyProfessionalProfile,
  SPECIALIZATION_CATALOG,
  validateOnboardingStep,
} from '../utils/intelligence';

const STEP_META = [
  { step: 1, en: 'Personal Info', ar: 'المعلومات الشخصية', icon: User },
  { step: 2, en: 'Specializations', ar: 'التخصصات المهنية', icon: Layers },
  { step: 3, en: 'Skills & Tools', ar: 'المهارات والأدوات', icon: Wrench },
  { step: 4, en: 'Experience', ar: 'الخبرة والأعمال', icon: Briefcase },
  { step: 5, en: 'Services Offered', ar: 'الخدمات المقدّمة', icon: Award },
  { step: 6, en: 'Work Preferences', ar: 'تفضيلات العمل', icon: SlidersHorizontal },
  { step: 7, en: 'Review & Confirm', ar: 'المراجعة والتأكيد', icon: CheckCircle2 },
] as const;

const EXPERIENCE_TIERS: ReadonlyArray<{ value: ExperienceTier; en: string; ar: string }> = [
  { value: 'no_experience', en: 'No experience yet (Beginner)', ar: 'بدون خبرة مهنية (مبتدئ)' },
  { value: 'entry', en: 'Entry level (< 1 year)', ar: 'مستوى مبتدئ (أقل من سنة)' },
  { value: 'intermediate', en: 'Intermediate (1–3 years)', ar: 'متوسط (1–3 سنوات)' },
  { value: 'experienced', en: 'Experienced (3–5 years)', ar: 'ذو خبرة (3–5 سنوات)' },
  { value: 'senior', en: 'Senior (5–8 years)', ar: 'خبير أول (5–8 سنوات)' },
  { value: 'expert', en: 'Expert / Principal (8+ years)', ar: 'خبير متقدم (+8 سنوات)' },
];

const EXPERIENCE_KINDS: ReadonlyArray<{ value: ExperienceEntry['kind']; en: string; ar: string }> = [
  { value: 'employment', en: 'Employment', ar: 'عمل وظيفي' },
  { value: 'freelance', en: 'Freelance Client Work', ar: 'عمل حر لعملاء' },
  { value: 'personal', en: 'Personal Project', ar: 'مشروع شخصي' },
  { value: 'educational', en: 'Educational Project', ar: 'مشروع تعليمي' },
  { value: 'practice', en: 'Practice Project', ar: 'مشروع تدريبي' },
  { value: 'open_source', en: 'Open-Source Contribution', ar: 'مساهمة مفتوحة المصدر' },
  { value: 'self_directed', en: 'Self-Directed Work', ar: 'عمل ذاتي' },
];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const p = new URL(raw);
    return p.protocol === 'https:' || p.protocol === 'http:';
  } catch {
    return false;
  }
}

export function ProfessionalProfileView() {
  const {
    firebaseUser,
    profile: userProfile,
    language,
    setLanguage,
    setActivePage,
    refreshProfile,
    setAuthModalOpen,
    pushToast,
  } = useApp();

  const isAr = language === 'ar';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [editingWizard, setEditingWizard] = useState(false);
  const [draft, setDraft] = useState<ProfessionalProfileRecord | null>(null);

  // Local entry composers
  const [customSpecInput, setCustomSpecInput] = useState('');
  const [newSkill, setNewSkill] = useState<{
    name: string;
    proficiency: SkillProficiency;
    years: string;
    tools: string;
  }>({ name: '', proficiency: 'beginner', years: '', tools: '' });
  const [learnSkillInput, setLearnSkillInput] = useState('');
  const [newExp, setNewExp] = useState<{
    kind: ExperienceEntry['kind'];
    title: string;
    organization: string;
    period: string;
    summary: string;
  }>({ kind: 'personal', title: '', organization: '', period: '', summary: '' });
  const [clientInput, setClientInput] = useState('');
  const [newPortfolio, setNewPortfolio] = useState({
    title: '',
    url: '',
    description: '',
    category: '',
    year: String(new Date().getFullYear()),
  });
  const [newCert, setNewCert] = useState({
    name: '',
    issuer: '',
    year: String(new Date().getFullYear()),
    url: '',
  });
  const [newService, setNewService] = useState<{
    name: string;
    description: string;
    associatedSkills: string;
    tools: string;
    typicalProjectType: string;
    estimatedDeliveryTime: string;
    pricingPreference: PricingModelPreference;
    startingRate: string;
  }>({
    name: '',
    description: '',
    associatedSkills: '',
    tools: '',
    typicalProjectType: '',
    estimatedDeliveryTime: '',
    pricingPreference: 'both',
    startingRate: '',
  });
  const [workingLangInput, setWorkingLangInput] = useState('');
  const [clientTypeInput, setClientTypeInput] = useState('');

  const loadData = useCallback(async () => {
    if (!firebaseUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await loadProfessionalProfile(firebaseUser.uid, {
        fullName: userProfile?.fullName || firebaseUser.displayName || '',
        photoUrl: userProfile?.photoUrl || firebaseUser.photoURL || null,
        country: userProfile?.country || '',
        preferredLanguage: userProfile?.preferredLanguage || language,
        headline: userProfile?.title || '',
        bio: userProfile?.bio || '',
        legacySkills: userProfile?.skills || [],
        preferredCategories: userProfile?.preferredCategories || [],
        availability: userProfile?.availability || 'available',
      });
      setDraft(loaded);
      setEditingWizard(!loaded.onboardingCompleted);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load professional profile.');
      if (firebaseUser) {
        setDraft(
          createEmptyProfessionalProfile({
            uid: firebaseUser.uid,
            fullName: firebaseUser.displayName || '',
          }),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, userProfile, language]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!firebaseUser) {
    return (
      <div className="mx-auto max-w-2xl rounded-lg border border-line bg-panel p-5 sm:p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-brand-border bg-brand-soft text-brand">
          <User className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-semibold text-ink">
          {isAr ? 'الملف المهني والإعداد الأولي' : 'Professional Profile & Onboarding'}
        </h1>
        <p className="text-sm text-ink-secondary">
          {isAr
            ? 'سجّل الدخول لإعداد ملفك المهني، تحديد مهاراتك وخدماتك، والحصول على تقييم ذكي بالذكاء الاصطناعي.'
            : 'Sign in to configure your professional profile, skills, and services, and generate an AI profile assessment.'}
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="rounded-md bg-fire px-5 py-2.5 text-sm font-semibold text-fire-contrast hover:bg-fire-hover transition-colors"
        >
          {isAr ? 'تسجيل الدخول / إنشاء حساب' : 'Sign In / Create Account'}
        </button>
      </div>
    );
  }

  if (loading || !draft) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-24 rounded-lg border border-line bg-surface animate-pulse" />
        <div className="h-80 rounded-lg border border-line bg-surface animate-pulse" />
      </div>
    );
  }

  const updateDraft = (updater: (prev: ProfessionalProfileRecord) => ProfessionalProfileRecord) => {
    setDraft((prev) => (prev ? updater(prev) : prev));
    setStepError(null);
  };

  const persistDraft = async (nextDraft: ProfessionalProfileRecord, notify = false) => {
    setSaving(true);
    try {
      const saved = await saveProfessionalProfile(nextDraft);
      setDraft(saved);
      if (notify) {
        pushToast(isAr ? 'تم حفظ التقدم بنجاح.' : 'Progress saved to your profile.', 'success');
      }
      return saved;
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : isAr ? 'تعذّر حفظ البيانات.' : 'Unable to save draft.',
        'error',
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const runProfileAnalysis = async (targetProfile: ProfessionalProfileRecord) => {
    setAnalyzing(true);
    try {
      const res = await apiRequest<{ assessment: AiProfileAssessment }>(
        '/api/intelligence/profile-analyze',
        {
          method: 'POST',
          body: JSON.stringify({ profile: targetProfile, language }),
        },
      );
      const updated = await saveProfessionalProfile(targetProfile, {
        aiAssessment: res.assessment,
      });
      setDraft(updated);
      pushToast(
        isAr ? 'تم تحديث التقييم المهني بالذكاء الاصطناعي.' : 'AI professional profile assessment updated.',
        'success',
      );
      return res.assessment;
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذّر تشغيل التحليل الذكي حالياً.'
            : 'Unable to run AI profile analysis right now.',
        'warning',
      );
      return null;
    } finally {
      setAnalyzing(false);
    }
  };

  const handleNext = async () => {
    const err = validateOnboardingStep(draft.onboardingStep, draft, language);
    if (err) {
      setStepError(err);
      return;
    }
    const nextStep = Math.min(7, draft.onboardingStep + 1);
    const updated = { ...draft, onboardingStep: nextStep };
    setDraft(updated);
    await persistDraft(updated, false);
  };

  const handleBack = async () => {
    const prevStep = Math.max(1, draft.onboardingStep - 1);
    const updated = { ...draft, onboardingStep: prevStep };
    setDraft(updated);
    setStepError(null);
    await persistDraft(updated, false);
  };

  const handleCompleteOnboarding = async () => {
    for (let s = 1; s <= 6; s += 1) {
      const err = validateOnboardingStep(s, draft, language);
      if (err) {
        updateDraft((prev) => ({ ...prev, onboardingStep: s }));
        setStepError(err);
        return;
      }
    }

    setSaving(true);
    try {
      const saved = await saveProfessionalProfile(
        { ...draft, onboardingStep: 7 },
        { markOnboardingComplete: true },
      );
      setDraft(saved);
      if (saved.personalInfo.preferredLanguage !== language) {
        setLanguage(saved.personalInfo.preferredLanguage);
      }
      await refreshProfile();
      pushToast(
        isAr
          ? 'تم حفظ ملفك المهني واكتمل الإعداد! جاري إعداد التحليل الذكي.'
          : 'Professional profile saved! Initializing your AI assessment.',
        'success',
      );
      setEditingWizard(false);
      void runProfileAnalysis(saved);
      // Only navigate to dashboard if this was initial onboarding completion
      if (!userProfile?.onboardingCompleted) {
        setActivePage('home');
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : isAr
            ? 'فشل حفظ الملف المهني. لم يُعلّم الإعداد كمكتمل.'
            : 'Saving failed—onboarding was NOT marked complete. Please retry.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleSpec = (specName: string) => {
    updateDraft((prev) => {
      const exists = prev.specializations.includes(specName);
      return {
        ...prev,
        specializations: exists
          ? prev.specializations.filter((s) => s !== specName)
          : [...prev.specializations, specName],
      };
    });
  };

  const addCustomSpec = () => {
    const val = customSpecInput.trim();
    if (!val) return;
    updateDraft((prev) => ({
      ...prev,
      customSpecializations: prev.customSpecializations.includes(val)
        ? prev.customSpecializations
        : [...prev.customSpecializations, val],
    }));
    setCustomSpecInput('');
  };

  const addSkill = () => {
    const name = newSkill.name.trim();
    if (!name) return;
    const item: ProfessionalSkillItem = {
      id: makeId('sk'),
      name,
      proficiency: newSkill.proficiency,
      yearsOfExperience: newSkill.years ? Math.max(0, Number(newSkill.years) || 0) : null,
      relatedTools: newSkill.tools
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    };
    updateDraft((prev) => ({
      ...prev,
      skills: [...prev.skills.filter((s) => s.name.toLowerCase() !== name.toLowerCase()), item],
    }));
    setNewSkill({ name: '', proficiency: 'beginner', years: '', tools: '' });
  };

  const addLearnSkill = () => {
    const val = learnSkillInput.trim();
    if (!val) return;
    updateDraft((prev) => ({
      ...prev,
      skillsToLearn: prev.skillsToLearn.includes(val) ? prev.skillsToLearn : [...prev.skillsToLearn, val],
    }));
    setLearnSkillInput('');
  };

  const addExperience = () => {
    if (!newExp.title.trim()) return;
    const entry: ExperienceEntry = {
      id: makeId('exp'),
      kind: newExp.kind,
      title: newExp.title.trim(),
      organization: newExp.organization.trim(),
      period: newExp.period.trim(),
      summary: newExp.summary.trim(),
    };
    updateDraft((prev) => ({
      ...prev,
      experience: { ...prev.experience, entries: [...prev.experience.entries, entry] },
    }));
    setNewExp({ kind: 'personal', title: '', organization: '', period: '', summary: '' });
  };

  const addPortfolio = () => {
    if (!newPortfolio.title.trim()) return;
    const item: PortfolioLinkItem = {
      id: makeId('pf'),
      title: newPortfolio.title.trim(),
      url: newPortfolio.url.trim(),
      description: newPortfolio.description.trim(),
      category: newPortfolio.category.trim(),
      year: newPortfolio.year.trim() || String(new Date().getFullYear()),
    };
    updateDraft((prev) => ({
      ...prev,
      experience: {
        ...prev.experience,
        portfolioLinks: [...prev.experience.portfolioLinks, item],
      },
    }));
    setNewPortfolio({
      title: '',
      url: '',
      description: '',
      category: '',
      year: String(new Date().getFullYear()),
    });
  };

  const addCertificate = () => {
    if (!newCert.name.trim()) return;
    const item: CertificateItem = {
      id: makeId('cert'),
      name: newCert.name.trim(),
      issuer: newCert.issuer.trim(),
      year: newCert.year.trim() || String(new Date().getFullYear()),
      url: newCert.url.trim() || undefined,
    };
    updateDraft((prev) => ({
      ...prev,
      experience: { ...prev.experience, certificates: [...prev.experience.certificates, item] },
    }));
    setNewCert({ name: '', issuer: '', year: String(new Date().getFullYear()), url: '' });
  };

  const addService = () => {
    if (!newService.name.trim() || newService.description.trim().length < 10) {
      setStepError(
        isAr
          ? 'أدخل اسم الخدمة ووصفاً لا يقل عن 10 أحرف.'
          : 'Enter a service name and a description of at least 10 characters.',
      );
      return;
    }
    const item: OfferedServiceItem = {
      id: makeId('svc'),
      name: newService.name.trim(),
      description: newService.description.trim(),
      associatedSkills: newService.associatedSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      tools: newService.tools
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      typicalProjectType: newService.typicalProjectType.trim() || 'Custom Project',
      estimatedDeliveryTime: newService.estimatedDeliveryTime.trim() || '1–2 weeks',
      pricingPreference: newService.pricingPreference,
      startingRate: newService.startingRate ? Math.max(0, Number(newService.startingRate) || 0) : null,
    };
    updateDraft((prev) => ({ ...prev, services: [...prev.services, item] }));
    setNewService({
      name: '',
      description: '',
      associatedSkills: '',
      tools: '',
      typicalProjectType: '',
      estimatedDeliveryTime: '',
      pricingPreference: 'both',
      startingRate: '',
    });
  };

  const currentStep = draft.onboardingStep;
  const progressPct = Math.round((currentStep / 7) * 100);

  /* ---------------------------------------------------------------------- */
  /* COMPLETED PROFILE OVERVIEW + AI ASSESSMENT VIEW                        */
  /* ---------------------------------------------------------------------- */
  if (!editingWizard && draft.onboardingCompleted) {
    const assessment = draft.aiAssessment;
    return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-line bg-panel p-4 sm:p-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-brand">
              <CheckCircle2 className="h-4 w-4" />
              <span>{isAr ? 'ملف مهني مكتمل وموثّق في قاعدة البيانات' : 'Professional Profile Complete'}</span>
            </div>
            <h1 className="font-display text-2xl font-semibold text-ink">
              {draft.personalInfo.displayName || draft.personalInfo.fullName}
            </h1>
            <p className="text-sm text-ink-secondary">
              {draft.personalInfo.headline ||
                [...draft.specializations, ...draft.customSpecializations].join(' · ') ||
                (isAr ? 'مستقل محترف' : 'Independent Professional')}
            </p>
            <p className="text-xs text-ink-muted">
              {draft.personalInfo.country} ·{' '}
              {EXPERIENCE_TIERS.find((t) => t.value === draft.experience.level)?.[isAr ? 'ar' : 'en']} ·{' '}
              {draft.skills.length} {isAr ? 'مهارات' : 'skills'} · {draft.services.length}{' '}
              {isAr ? 'خدمات' : 'services'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingWizard(true);
                updateDraft((p) => ({ ...p, onboardingStep: 1 }));
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong transition-colors"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{isAr ? 'تعديل الملف المهني' : 'Edit Profile'}</span>
            </button>
            <button
              type="button"
              onClick={() => void runProfileAnalysis(draft)}
              disabled={analyzing}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3.5 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${analyzing ? 'animate-spin' : ''}`} />
              <span>
                {analyzing
                  ? isAr
                    ? 'جاري التحليل...'
                    : 'Analyzing...'
                  : isAr
                    ? 'تحديث التحليل الذكي'
                    : 'Refresh AI Assessment'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('project-intelligence')}
              className="inline-flex items-center gap-1.5 rounded-md bg-fire px-3.5 py-2 text-xs font-semibold text-fire-contrast hover:bg-fire-hover transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{isAr ? 'تحليل مشروع جديد' : 'Analyze a Project'}</span>
            </button>
          </div>
        </header>

        {/* AI Assessment Section */}
        <section className="rounded-lg border border-line bg-panel p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
            <div>
              <h2 className="text-base font-semibold text-ink">
                {isAr ? 'تقييم الملف المهني بالذكاء الاصطناعي' : 'AI Professional Profile Assessment'}
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                {assessment?.disclaimer ||
                  (isAr
                    ? 'يُنشئ النظام تقييماً منظماً يفصل بين الحقائق التي أدخلتها والاستنتاجات التحليلية.'
                    : 'Generates a structured assessment separating verified user inputs from AI inferences.')}
              </p>
            </div>
            {assessment && (
              <span className="font-mono text-[11px] text-ink-muted">
                {assessment.model} · {new Date(assessment.generatedAt).toLocaleDateString()}
              </span>
            )}
          </div>

          {!assessment ? (
            <div className="rounded-md border border-line bg-surface p-6 text-center space-y-3">
              <p className="text-sm text-ink-secondary">
                {isAr
                  ? 'لم يتم إنشاء تقييم ذكي لهذا الملف بعد.'
                  : 'No AI assessment has been generated for this profile yet.'}
              </p>
              <button
                type="button"
                onClick={() => void runProfileAnalysis(draft)}
                disabled={analyzing}
                className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isAr ? 'تشغيل التحليل الآن' : 'Generate AI Assessment'}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-md border border-line bg-surface p-4 space-y-2">
                <h3 className="text-xs font-semibold text-brand">
                  {isAr ? 'التخصص الرئيسي والفرعي' : 'Main & Secondary Specializations'}
                </h3>
                <p className="text-sm font-medium text-ink">{assessment.mainSpecialization}</p>
                {assessment.secondarySpecializations.length > 0 && (
                  <p className="text-xs text-ink-secondary">
                    {assessment.secondarySpecializations.join(' · ')}
                  </p>
                )}
              </div>

              <div className="rounded-md border border-line bg-surface p-4 space-y-2">
                <h3 className="text-xs font-semibold text-ink">
                  {isAr ? 'أقوى المهارات والمهارات الداعمة' : 'Strongest & Supporting Skills'}
                </h3>
                <p className="text-xs text-brand">
                  <strong className="font-medium text-ink">{isAr ? 'الأساسية: ' : 'Core: '}</strong>
                  {assessment.strongestSkills.join(', ') || '—'}
                </p>
                <p className="text-xs text-ink-secondary">
                  <strong className="font-medium text-ink">{isAr ? 'الداعمة: ' : 'Supporting: '}</strong>
                  {assessment.supportingSkills.join(', ') || '—'}
                </p>
              </div>

              <div className="rounded-md border border-line bg-surface p-4 space-y-2">
                <h3 className="text-xs font-semibold text-ink">
                  {isAr ? 'الخدمات والفئات المناسبة' : 'Services & Suitable Categories'}
                </h3>
                <ul className="list-disc ps-4 text-xs text-ink-secondary space-y-1">
                  {assessment.reasonableServices.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-md border border-line bg-surface p-4 space-y-2">
                <h3 className="text-xs font-semibold text-fire">
                  {isAr ? 'فجوات المهارات وتوصيات التطوير' : 'Skill Gaps & Growth Direction'}
                </h3>
                <ul className="list-disc ps-4 text-xs text-ink-secondary space-y-1">
                  {assessment.potentialSkillGaps.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
                {assessment.developmentDirection && (
                  <p className="pt-1 text-xs text-ink">{assessment.developmentDirection}</p>
                )}
              </div>

              <div className="rounded-md border border-brand-border bg-brand-soft/40 p-4 space-y-1.5">
                <h3 className="text-xs font-semibold text-brand">
                  {isAr ? 'حقائق موثّقة من بياناتك' : 'Verified Facts (User-Provided)'}
                </h3>
                <ul className="list-disc ps-4 text-xs text-ink-secondary space-y-1">
                  {assessment.verifiedFactsSummary.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-md border border-line bg-surface p-4 space-y-1.5">
                <h3 className="text-xs font-semibold text-ink">
                  {isAr ? 'استنتاجات وتوصيات الذكاء الاصطناعي' : 'AI Analytical Inferences'}
                </h3>
                <ul className="list-disc ps-4 text-xs text-ink-secondary space-y-1">
                  {assessment.aiInferencesSummary.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>

        {/* Skills vs Services vs Skills to Learn */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-lg border border-line bg-panel p-5 space-y-4">
            <h2 className="text-sm font-semibold text-ink">
              {isAr ? 'المهارات الفعلية مقابل مهارات التعلّم' : 'Declared Skills vs Skills to Learn'}
            </h2>
            <div className="divide-y divide-line rounded-md border border-line">
              {draft.skills.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                  <div>
                    <p className="font-medium text-ink">{s.name}</p>
                    {s.relatedTools.length > 0 && (
                      <p className="text-ink-muted">{s.relatedTools.join(', ')}</p>
                    )}
                  </div>
                  <span className="font-mono text-[11px] uppercase text-brand">{s.proficiency}</span>
                </div>
              ))}
            </div>
            {draft.skillsToLearn.length > 0 && (
              <div className="text-xs text-ink-secondary">
                <span className="font-semibold text-ink">
                  {isAr ? 'مهارات للتعلّم لاحقاً: ' : 'Want to learn: '}
                </span>
                {draft.skillsToLearn.join(', ')}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-line bg-panel p-5 space-y-4">
            <h2 className="text-sm font-semibold text-ink">
              {isAr ? 'الخدمات التي تقدّمها حالياً' : 'Services Currently Offered'}
            </h2>
            <div className="space-y-3">
              {draft.services.map((svc) => (
                <div key={svc.id} className="rounded-md border border-line bg-surface p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink">{svc.name}</p>
                    <span className="font-mono text-[11px] text-ink-muted">
                      {svc.estimatedDeliveryTime}
                    </span>
                  </div>
                  <p className="text-xs text-ink-secondary">{svc.description}</p>
                  {svc.associatedSkills.length > 0 && (
                    <p className="text-[11px] text-ink-muted">
                      {isAr ? 'المهارات: ' : 'Skills: '}
                      {svc.associatedSkills.join(', ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------------------- */
  /* 7-STEP ONBOARDING & PROFILE EDITOR WIZARD                              */
  /* ---------------------------------------------------------------------- */
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="rounded-lg border border-line bg-panel p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-ink">
              {draft.onboardingCompleted
                ? isAr
                  ? 'تحديث الملف المهني'
                  : 'Update Professional Profile'
                : isAr
                  ? 'مرحباً بك في فايروورك AI — لنُعدّ ملفك المهني'
                  : 'Welcome to Firework AI — Let’s Build Your Professional Profile'}
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              {isAr
                ? 'نحتاج هذه المعلومات الحقيقية لمطابقة المشاريع بدقة وحساب التسعير الذكي دون أي تخمين.'
                : 'Your real skills, experience, and services power accurate AI project matching and smart pricing recommendations.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void persistDraft(draft, true)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ المسودة' : 'Save Draft'}</span>
          </button>
        </div>

        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>
              {isAr ? `الخطوة ${currentStep} من 7` : `Step ${currentStep} of 7`} —{' '}
              <strong className="text-ink">
                {STEP_META[currentStep - 1][isAr ? 'ar' : 'en']}
              </strong>
            </span>
            <span className="font-mono text-brand">{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
            <div
              className="h-full bg-brand transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="grid grid-cols-7 gap-1 pt-1">
            {STEP_META.map((m) => {
              const isCurrent = m.step === currentStep;
              const isDone = m.step < currentStep;
              return (
                <button
                  key={m.step}
                  type="button"
                  onClick={() => updateDraft((p) => ({ ...p, onboardingStep: m.step }))}
                  className={`min-h-[36px] sm:min-h-0 truncate rounded border px-1.5 py-1 text-[11px] font-medium transition-colors ${
                    isCurrent
                      ? 'border-brand-border bg-brand-soft text-brand'
                      : isDone
                        ? 'border-line bg-surface text-ink'
                        : 'border-transparent text-ink-muted hover:text-ink'
                  }`}
                >
                  {m.step}. <span className="hidden sm:inline">{m[isAr ? 'ar' : 'en']}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {loadError && (
        <div className="flex items-center gap-2 rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      <main className="rounded-lg border border-line bg-panel p-4 sm:p-6 space-y-5">
        {/* STEP 1: PERSONAL INFORMATION */}
        {currentStep === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                  {isAr ? 'الاسم الكامل *' : 'Full Name *'}
                </label>
                <input
                  type="text"
                  value={draft.personalInfo.fullName}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      personalInfo: { ...p.personalInfo, fullName: e.target.value },
                    }))
                  }
                  className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                  {isAr ? 'الاسم المهني للعرض (اختياري)' : 'Professional Display Name (optional)'}
                </label>
                <input
                  type="text"
                  value={draft.personalInfo.displayName}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      personalInfo: { ...p.personalInfo, displayName: e.target.value },
                    }))
                  }
                  className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                  {isAr ? 'الدولة *' : 'Country *'}
                </label>
                <input
                  type="text"
                  value={draft.personalInfo.country}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      personalInfo: { ...p.personalInfo, country: e.target.value },
                    }))
                  }
                  placeholder={isAr ? 'المملكة العربية السعودية' : 'Saudi Arabia / United States'}
                  className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                  {isAr ? 'اللغة المفضلة' : 'Preferred Language'}
                </label>
                <select
                  value={draft.personalInfo.preferredLanguage}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      personalInfo: {
                        ...p.personalInfo,
                        preferredLanguage: e.target.value === 'ar' ? 'ar' : 'en',
                      },
                    }))
                  }
                  className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  <option value="en">English (LTR)</option>
                  <option value="ar">العربية (RTL)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'رابط الصورة الشخصية (اختياري)' : 'Profile Picture URL (optional)'}
              </label>
              <input
                type="url"
                value={draft.personalInfo.photoUrl || ''}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    personalInfo: { ...p.personalInfo, photoUrl: e.target.value || null },
                  }))
                }
                placeholder="https://..."
                className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'المسمّى المهني المختصر (اختياري)' : 'Professional Headline (optional)'}
              </label>
              <input
                type="text"
                value={draft.personalInfo.headline}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    personalInfo: { ...p.personalInfo, headline: e.target.value },
                  }))
                }
                placeholder={isAr ? 'مطور واجهات أمامية React و TypeScript' : 'Full-Stack TypeScript & React Developer'}
                className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'نبذة تعريفية قصيرة (اختياري)' : 'Short Bio (optional)'}
              </label>
              <textarea
                rows={3}
                value={draft.personalInfo.bio}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    personalInfo: { ...p.personalInfo, bio: e.target.value },
                  }))
                }
                className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* STEP 2: PROFESSIONAL SPECIALIZATION */}
        {currentStep === 2 && (
          <div className="space-y-4">
            <p className="text-xs text-ink-secondary">
              {isAr
                ? 'اختر تخصصاً واحداً أو أكثر من المجالات التالية، أو أضف تخصصك المخصص.'
                : 'Select one or more professional fields below, or add custom specializations.'}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {SPECIALIZATION_CATALOG.map((spec) => {
                const selected = draft.specializations.includes(spec.en);
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => toggleSpec(spec.en)}
                    className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-start text-xs font-medium transition-colors ${
                      selected
                        ? 'border-brand-border bg-brand-soft text-brand'
                        : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <span className="truncate">{isAr ? spec.ar : spec.en}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2 pt-2">
              <input
                type="text"
                value={customSpecInput}
                onChange={(e) => setCustomSpecInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomSpec();
                  }
                }}
                placeholder={isAr ? 'أضف تخصصاً مخصصاً...' : 'Add custom specialization...'}
                className="flex-1 rounded-md border border-line bg-input px-3.5 py-2 text-sm text-ink focus:border-brand focus:outline-none"
              />
              <button
                type="button"
                onClick={addCustomSpec}
                className="inline-flex items-center gap-1 rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isAr ? 'إضافة' : 'Add'}</span>
              </button>
            </div>
            {draft.customSpecializations.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {draft.customSpecializations.map((cs) => (
                  <span
                    key={cs}
                    className="inline-flex items-center gap-1.5 rounded-md border border-brand-border bg-brand-soft px-2.5 py-1 text-xs text-brand"
                  >
                    {cs}
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          customSpecializations: p.customSpecializations.filter((x) => x !== cs),
                        }))
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STEP 3: SKILLS & TOOLS */}
        {currentStep === 3 && (
          <div className="space-y-5">
            <div className="rounded-md border border-line bg-surface p-4 space-y-3">
              <h2 className="text-xs font-semibold text-ink">
                {isAr ? 'إضافة مهارة فعلية' : 'Add an Actual Skill'}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={newSkill.name}
                  onChange={(e) => setNewSkill((s) => ({ ...s, name: e.target.value }))}
                  placeholder={isAr ? 'اسم المهارة (مثلاً React أو SEO)' : 'Skill name (e.g., React, Figma, SEO)'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <select
                  value={newSkill.proficiency}
                  onChange={(e) =>
                    setNewSkill((s) => ({ ...s, proficiency: e.target.value as SkillProficiency }))
                  }
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  <option value="beginner">{isAr ? 'مبتدئ (Beginner)' : 'Beginner'}</option>
                  <option value="intermediate">{isAr ? 'متوسط (Intermediate)' : 'Intermediate'}</option>
                  <option value="advanced">{isAr ? 'متقدم (Advanced)' : 'Advanced'}</option>
                  <option value="expert">{isAr ? 'خبير (Expert)' : 'Expert'}</option>
                </select>
                <input
                  type="number"
                  min="0"
                  max="60"
                  value={newSkill.years}
                  onChange={(e) => setNewSkill((s) => ({ ...s, years: e.target.value }))}
                  placeholder={isAr ? 'سنوات الخبرة (اختياري)' : 'Years of experience (optional)'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <input
                  type="text"
                  value={newSkill.tools}
                  onChange={(e) => setNewSkill((s) => ({ ...s, tools: e.target.value }))}
                  placeholder={isAr ? 'أدوات مرتبطة (مفصولة بفاصلة)' : 'Related tools (comma-separated)'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={addSkill}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isAr ? 'إضافة المهارة' : 'Add Skill'}</span>
              </button>
            </div>

            {draft.skills.length > 0 && (
              <div className="divide-y divide-line rounded-md border border-line">
                {draft.skills.map((skill) => (
                  <div key={skill.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-ink">
                        {skill.name}{' '}
                        <span className="font-mono text-[11px] font-normal text-brand">
                          ({skill.proficiency})
                        </span>
                      </p>
                      <p className="text-ink-muted">
                        {skill.yearsOfExperience !== null && skill.yearsOfExperience !== undefined
                          ? `${skill.yearsOfExperience}y`
                          : ''}
                        {skill.relatedTools.length > 0 ? ` · ${skill.relatedTools.join(', ')}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          skills: p.skills.filter((s) => s.id !== skill.id),
                        }))
                      }
                      className="text-ink-muted hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 border-t border-line pt-4">
              <h3 className="text-xs font-semibold text-ink">
                {isAr ? 'مهارات ترغب في تعلّمها (منفصلة عن مهاراتك الحالية)' : 'Skills You Want to Learn (optional, kept separate)'}
              </h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={learnSkillInput}
                  onChange={(e) => setLearnSkillInput(e.target.value)}
                  placeholder={isAr ? 'مثلاً Rust أو After Effects' : 'e.g., Rust, WebGL, Financial Modeling'}
                  className="flex-1 rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addLearnSkill}
                  className="rounded-md border border-line bg-surface px-4 py-2 text-xs font-medium text-ink hover:border-line-strong"
                >
                  {isAr ? 'إضافة' : 'Add'}
                </button>
              </div>
              {draft.skillsToLearn.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {draft.skillsToLearn.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-ink-secondary"
                    >
                      {item}
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((p) => ({
                            ...p,
                            skillsToLearn: p.skillsToLearn.filter((x) => x !== item),
                          }))
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 4: PROFESSIONAL EXPERIENCE */}
        {currentStep === 4 && (
          <div className="space-y-5">
            <div className="rounded-md border border-brand-border bg-brand-soft/30 px-4 py-3 text-xs text-ink-secondary">
              {isAr
                ? 'لا توجد خبرة مهنية رسمية بعد؟ لا مشكلة إطلاقاً! يمكنك المتابعة وإضافة مشاريع شخصية أو تعليمية أو تدريبية أو مفتوحة المصدر.'
                : 'No formal work experience yet? No problem—beginners can proceed freely and optionally add personal, educational, practice, open-source, or self-directed projects.'}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                  {isAr ? 'مستوى الخبرة العام' : 'Overall Experience Level'}
                </label>
                <select
                  value={draft.experience.level}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      experience: { ...p.experience, level: e.target.value as ExperienceTier },
                    }))
                  }
                  className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  {EXPERIENCE_TIERS.map((tier) => (
                    <option key={tier.value} value={tier.value}>
                      {isAr ? tier.ar : tier.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                  {isAr ? 'سنوات الخبرة' : 'Years of Experience'}
                </label>
                <input
                  type="number"
                  min="0"
                  max="60"
                  value={draft.experience.yearsOfExperience}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      experience: {
                        ...p.experience,
                        yearsOfExperience: Math.max(0, Number(e.target.value) || 0),
                      },
                    }))
                  }
                  className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
            </div>

            {/* Experience / Projects Entries */}
            <div className="rounded-md border border-line bg-surface p-4 space-y-3">
              <h2 className="text-xs font-semibold text-ink">
                {isAr ? 'إضافة خبرة أو مشروع (اختياري)' : 'Add Experience or Project (optional)'}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select
                  value={newExp.kind}
                  onChange={(e) =>
                    setNewExp((v) => ({ ...v, kind: e.target.value as ExperienceEntry['kind'] }))
                  }
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  {EXPERIENCE_KINDS.map((k) => (
                    <option key={k.value} value={k.value}>
                      {isAr ? k.ar : k.en}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newExp.title}
                  onChange={(e) => setNewExp((v) => ({ ...v, title: e.target.value }))}
                  placeholder={isAr ? 'العنوان أو الدور' : 'Title or Role'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <input
                  type="text"
                  value={newExp.organization}
                  onChange={(e) => setNewExp((v) => ({ ...v, organization: e.target.value }))}
                  placeholder={isAr ? 'الجهة / العميل (اختياري)' : 'Organization / Client (optional)'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <input
                  type="text"
                  value={newExp.period}
                  onChange={(e) => setNewExp((v) => ({ ...v, period: e.target.value }))}
                  placeholder={isAr ? 'الفترة (مثلاً 2024–2025)' : 'Period (e.g., 2024–2025)'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <textarea
                rows={2}
                value={newExp.summary}
                onChange={(e) => setNewExp((v) => ({ ...v, summary: e.target.value }))}
                placeholder={isAr ? 'وصف موجز لما أنجزته...' : 'Brief summary of what you built or delivered...'}
                className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
              />
              <button
                type="button"
                onClick={addExperience}
                className="rounded-md border border-line bg-panel px-4 py-2 text-xs font-medium text-ink hover:border-line-strong"
              >
                {isAr ? '+ إضافة السجل' : '+ Add Entry'}
              </button>
              {draft.experience.entries.length > 0 && (
                <div className="divide-y divide-line rounded-md border border-line bg-panel">
                  {draft.experience.entries.map((e) => (
                    <div key={e.id} className="flex items-start justify-between gap-2 p-3 text-xs">
                      <div>
                        <p className="font-semibold text-ink">
                          {e.title}{' '}
                          <span className="font-mono text-[10px] text-brand">[{e.kind}]</span>
                        </p>
                        <p className="text-ink-muted">
                          {[e.organization, e.period].filter(Boolean).join(' · ')}
                        </p>
                        {e.summary && <p className="mt-0.5 text-ink-secondary">{e.summary}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((p) => ({
                            ...p,
                            experience: {
                              ...p.experience,
                              entries: p.experience.entries.filter((x) => x.id !== e.id),
                            },
                          }))
                        }
                        className="text-ink-muted hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Portfolio Links */}
            <div className="rounded-md border border-line bg-surface p-4 space-y-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <FolderOpen className="h-3.5 w-3.5 text-brand" />
                <span>{isAr ? 'روابط معرض الأعمال (اختياري)' : 'Portfolio Links (optional)'}</span>
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={newPortfolio.title}
                  onChange={(e) => setNewPortfolio((v) => ({ ...v, title: e.target.value }))}
                  placeholder={isAr ? 'عنوان المشروع' : 'Project title'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <input
                  type="url"
                  value={newPortfolio.url}
                  onChange={(e) => setNewPortfolio((v) => ({ ...v, url: e.target.value }))}
                  placeholder="https://github.com/..."
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={addPortfolio}
                className="rounded-md border border-line bg-panel px-4 py-2 text-xs font-medium text-ink hover:border-line-strong"
              >
                {isAr ? '+ إضافة عمل' : '+ Add Portfolio Link'}
              </button>
              {draft.experience.portfolioLinks.map((pf) => (
                <div key={pf.id} className="flex items-center justify-between gap-2 rounded border border-line bg-panel px-3 py-2 text-xs">
                  <span className="truncate text-ink">
                    {pf.title}{' '}
                    {isSafeHttpUrl(pf.url) && (
                      <a href={pf.url} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">
                        ({pf.url})
                      </a>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        experience: {
                          ...p.experience,
                          portfolioLinks: p.experience.portfolioLinks.filter((x) => x.id !== pf.id),
                        },
                      }))
                    }
                    className="text-ink-muted hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Clients & Certificates */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-ink-secondary">
                  {isAr ? 'عملاء أو مؤسسات سابقة (اختياري)' : 'Previous Clients / Orgs (optional)'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={clientInput}
                    onChange={(e) => setClientInput(e.target.value)}
                    className="flex-1 rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = clientInput.trim();
                      if (!val) return;
                      updateDraft((p) => ({
                        ...p,
                        experience: {
                          ...p.experience,
                          previousClients: [...p.experience.previousClients, val],
                        },
                      }));
                      setClientInput('');
                    }}
                    className="rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink"
                  >
                    +
                  </button>
                </div>
                <p className="text-xs text-ink-muted">{draft.experience.previousClients.join(', ')}</p>
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-ink-secondary">
                  {isAr ? 'شهادات مهنية (اختياري)' : 'Certificates (optional)'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCert.name}
                    onChange={(e) => setNewCert((v) => ({ ...v, name: e.target.value }))}
                    placeholder={isAr ? 'اسم الشهادة' : 'Certificate name'}
                    className="flex-1 rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={addCertificate}
                    className="rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink"
                  >
                    +
                  </button>
                </div>
                <p className="text-xs text-ink-muted">
                  {draft.experience.certificates.map((c) => c.name).join(', ')}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: SERVICES OFFERED */}
        {currentStep === 5 && (
          <div className="space-y-5">
            <p className="text-xs text-ink-secondary">
              {isAr
                ? 'أضف الخدمات التي تستطيع تنفيذها وتسليمها فعلياً (تختلف عن مجرد معرفة أداة أو مهارة).'
                : 'Add services you can genuinely deliver today. Firework AI distinguishes skills you know from services you actively deliver.'}
            </p>
            <div className="rounded-md border border-line bg-surface p-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={newService.name}
                  onChange={(e) => setNewService((v) => ({ ...v, name: e.target.value }))}
                  placeholder={isAr ? 'اسم الخدمة *' : 'Service name *'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <input
                  type="text"
                  value={newService.estimatedDeliveryTime}
                  onChange={(e) => setNewService((v) => ({ ...v, estimatedDeliveryTime: e.target.value }))}
                  placeholder={isAr ? 'مدة التسليم التقديرية (مثلاً 1-2 أسبوع)' : 'Est. delivery time (e.g., 1–2 weeks)'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <textarea
                rows={2}
                value={newService.description}
                onChange={(e) => setNewService((v) => ({ ...v, description: e.target.value }))}
                placeholder={isAr ? 'وصف تفصيلي للخدمة وما سيتسلمه العميل *' : 'Detailed service description & deliverables *'}
                className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  value={newService.associatedSkills}
                  onChange={(e) => setNewService((v) => ({ ...v, associatedSkills: e.target.value }))}
                  placeholder={isAr ? 'المهارات المرتبطة (بفاصلة)' : 'Associated skills (CSV)'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <input
                  type="text"
                  value={newService.tools}
                  onChange={(e) => setNewService((v) => ({ ...v, tools: e.target.value }))}
                  placeholder={isAr ? 'الأدوات المستخدمة (بفاصلة)' : 'Tools used (CSV)'}
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <select
                  value={newService.pricingPreference}
                  onChange={(e) =>
                    setNewService((v) => ({
                      ...v,
                      pricingPreference: e.target.value as PricingModelPreference,
                    }))
                  }
                  className="rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  <option value="both">{isAr ? 'ثابت أو بالساعة' : 'Fixed or Hourly'}</option>
                  <option value="fixed">{isAr ? 'سعر ثابت' : 'Fixed Price'}</option>
                  <option value="hourly">{isAr ? 'بالساعة' : 'Hourly Rate'}</option>
                </select>
              </div>
              <button
                type="button"
                onClick={addService}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isAr ? 'إضافة الخدمة' : 'Add Service'}</span>
              </button>
            </div>

            {draft.services.length > 0 && (
              <div className="space-y-2">
                {draft.services.map((svc) => (
                  <div key={svc.id} className="flex items-start justify-between gap-3 rounded-md border border-line bg-surface p-3.5 text-xs">
                    <div>
                      <p className="font-semibold text-ink">{svc.name}</p>
                      <p className="mt-0.5 text-ink-secondary">{svc.description}</p>
                      <p className="mt-1 text-ink-muted">
                        {svc.estimatedDeliveryTime} · {svc.pricingPreference}
                        {svc.associatedSkills.length > 0 ? ` · ${svc.associatedSkills.join(', ')}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          services: p.services.filter((s) => s.id !== svc.id),
                        }))
                      }
                      className="text-ink-muted hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STEP 6: WORK PREFERENCES */}
        {currentStep === 6 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'حجم المشاريع المفضل' : 'Preferred Project Size'}
              </label>
              <select
                value={draft.workPreferences.preferredProjectSize}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    workPreferences: {
                      ...p.workPreferences,
                      preferredProjectSize: e.target.value as ProfessionalProfileRecord['workPreferences']['preferredProjectSize'],
                    },
                  }))
                }
                className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              >
                <option value="any">{isAr ? 'جميع الأحجام' : 'Any size'}</option>
                <option value="small">{isAr ? 'مشاريع صغيرة' : 'Small'}</option>
                <option value="medium">{isAr ? 'مشاريع متوسطة' : 'Medium'}</option>
                <option value="large">{isAr ? 'مشاريع كبيرة' : 'Large'}</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'مدة الارتباط المفضلة' : 'Engagement Length'}
              </label>
              <select
                value={draft.workPreferences.engagementLength}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    workPreferences: {
                      ...p.workPreferences,
                      engagementLength: e.target.value as ProfessionalProfileRecord['workPreferences']['engagementLength'],
                    },
                  }))
                }
                className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              >
                <option value="both">{isAr ? 'قصير أو طويل المدى' : 'Both Short & Long-Term'}</option>
                <option value="short_term">{isAr ? 'قصير المدى' : 'Short-Term'}</option>
                <option value="long_term">{isAr ? 'طويل المدى' : 'Long-Term'}</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'نموذج التسعير المفضل' : 'Pricing Model Preference'}
              </label>
              <select
                value={draft.workPreferences.pricingModel}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    workPreferences: {
                      ...p.workPreferences,
                      pricingModel: e.target.value as PricingModelPreference,
                    },
                  }))
                }
                className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              >
                <option value="both">{isAr ? 'بالساعة أو ثابت' : 'Both Hourly & Fixed'}</option>
                <option value="hourly">{isAr ? 'بالساعة' : 'Hourly'}</option>
                <option value="fixed">{isAr ? 'سعر ثابت' : 'Fixed-Price'}</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'التوفر الحالي' : 'Availability'}
              </label>
              <select
                value={draft.workPreferences.availability}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    workPreferences: {
                      ...p.workPreferences,
                      availability: e.target.value as 'available' | 'busy' | 'offline',
                    },
                  }))
                }
                className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              >
                <option value="available">{isAr ? 'متاح للعمل' : 'Available'}</option>
                <option value="busy">{isAr ? 'مشغول حالياً' : 'Busy / Limited'}</option>
                <option value="offline">{isAr ? 'غير متاح مؤقتاً' : 'Unavailable'}</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'الحد الأدنى لميزانية المشروع بالدولار (اختياري)' : 'Minimum Acceptable Budget USD (optional)'}
              </label>
              <input
                type="number"
                min="0"
                value={draft.workPreferences.minimumBudgetUsd ?? ''}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    workPreferences: {
                      ...p.workPreferences,
                      minimumBudgetUsd: e.target.value ? Math.max(0, Number(e.target.value) || 0) : null,
                    },
                  }))
                }
                placeholder="e.g., 250"
                className="w-full rounded-md border border-line bg-input px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'لغات العمل (اختياري)' : 'Working Languages'}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={workingLangInput}
                  onChange={(e) => setWorkingLangInput(e.target.value)}
                  placeholder="Arabic, English"
                  className="flex-1 rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = workingLangInput.trim();
                    if (!v) return;
                    updateDraft((p) => ({
                      ...p,
                      workPreferences: {
                        ...p.workPreferences,
                        workingLanguages: [...new Set([...p.workPreferences.workingLanguages, v])],
                      },
                    }));
                    setWorkingLangInput('');
                  }}
                  className="rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink"
                >
                  +
                </button>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                {draft.workPreferences.workingLanguages.join(', ')}
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
                {isAr ? 'أنواع العملاء المفضلة (اختياري)' : 'Preferred Client Types (optional)'}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={clientTypeInput}
                  onChange={(e) => setClientTypeInput(e.target.value)}
                  placeholder={isAr ? 'مثلاً شركات ناشئة، متاجر إلكترونية' : 'e.g., Startups, SaaS Teams, Agencies'}
                  className="flex-1 rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = clientTypeInput.trim();
                    if (!v) return;
                    updateDraft((p) => ({
                      ...p,
                      workPreferences: {
                        ...p.workPreferences,
                        preferredClientTypes: [...new Set([...p.workPreferences.preferredClientTypes, v])],
                      },
                    }));
                    setClientTypeInput('');
                  }}
                  className="rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink"
                >
                  +
                </button>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                {draft.workPreferences.preferredClientTypes.join(', ')}
              </p>
            </div>
          </div>
        )}

        {/* STEP 7: REVIEW & CONFIRMATION */}
        {currentStep === 7 && (
          <div className="space-y-4">
            <p className="text-xs text-ink-secondary">
              {isAr
                ? 'راجع جميع أقسام ملفك المهني قبل التأكيد. عند الحفظ سيتم تفعيل التحليل الذكي تلقائياً.'
                : 'Review every section before confirming. Saving will persist your profile to Firestore, mark onboarding complete, and launch your AI profile assessment.'}
            </p>
            {[
              {
                step: 1,
                title: isAr ? 'المعلومات الشخصية' : 'Personal Info',
                body: `${draft.personalInfo.fullName} · ${draft.personalInfo.country} · ${draft.personalInfo.preferredLanguage.toUpperCase()}`,
              },
              {
                step: 2,
                title: isAr ? 'التخصصات المهنية' : 'Specializations',
                body: [...draft.specializations, ...draft.customSpecializations].join(', ') || '—',
              },
              {
                step: 3,
                title: isAr ? 'المهارات والأدوات' : 'Skills & Tools',
                body:
                  draft.skills.map((s) => `${s.name} (${s.proficiency})`).join(', ') || '—',
              },
              {
                step: 4,
                title: isAr ? 'الخبرة والأعمال' : 'Experience & Portfolio',
                body: `${EXPERIENCE_TIERS.find((t) => t.value === draft.experience.level)?.[isAr ? 'ar' : 'en']} · ${draft.experience.yearsOfExperience}y · ${draft.experience.entries.length} entries · ${draft.experience.portfolioLinks.length} portfolio links`,
              },
              {
                step: 5,
                title: isAr ? 'الخدمات المقدّمة' : 'Services Offered',
                body: draft.services.map((s) => s.name).join(', ') || '—',
              },
              {
                step: 6,
                title: isAr ? 'تفضيلات العمل' : 'Work Preferences',
                body: `${draft.workPreferences.availability} · ${draft.workPreferences.pricingModel} · ${draft.workPreferences.engagementLength}${draft.workPreferences.minimumBudgetUsd ? ` · Min $${draft.workPreferences.minimumBudgetUsd}` : ''}`,
              },
            ].map((section) => (
              <div
                key={section.step}
                className="flex items-start justify-between gap-3 rounded-md border border-line bg-surface p-3.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-ink">{section.title}</p>
                  <p className="mt-1 text-ink-secondary">{section.body}</p>
                </div>
                <button
                  type="button"
                  onClick={() => updateDraft((p) => ({ ...p, onboardingStep: section.step }))}
                  className="shrink-0 font-medium text-brand hover:underline"
                >
                  {isAr ? 'تعديل' : 'Edit'}
                </button>
              </div>
            ))}
          </div>
        )}

        {stepError && (
          <div role="alert" className="flex items-center gap-2 rounded-md border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{stepError}</span>
          </div>
        )}

        <footer className="flex items-center justify-between gap-3 border-t border-line pt-4">
          <button
            type="button"
            onClick={() => void handleBack()}
            disabled={currentStep === 1 || saving}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-4 py-2 text-xs font-medium text-ink hover:border-line-strong disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{isAr ? 'السابق' : 'Previous'}</span>
          </button>

          {currentStep < 7 ? (
            <button
              type="button"
              onClick={() => void handleNext()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-5 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
            >
              <span>{isAr ? 'حفظ والمتابعة' : 'Save & Continue'}</span>
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleCompleteOnboarding()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-fire px-5 py-2.5 text-xs font-semibold text-fire-contrast hover:bg-fire-hover disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {saving
                  ? isAr
                    ? 'جاري الحفظ...'
                    : 'Saving Profile...'
                  : isAr
                    ? 'تأكيد وإكمال الملف المهني'
                    : 'Confirm & Complete Profile'}
              </span>
            </button>
          )}
        </footer>
      </main>
    </div>
  );
}

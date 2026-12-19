import type {
  DimensionScoreItem,
  ExperienceTier,
  PricingCalculationOutput,
  PricingStrategyResult,
  ProfessionalProfileRecord,
  ScoringDimensionWeights,
  SmartPricingInputs,
  SuitabilityTier,
  SupportedCurrency,
} from '../types/intelligence';

export const SPECIALIZATION_CATALOG: ReadonlyArray<{ id: string; en: string; ar: string }> = [
  { id: 'web-development', en: 'Web Development', ar: 'تطوير الويب' },
  { id: 'software-development', en: 'Software Development', ar: 'تطوير البرمجيات' },
  { id: 'mobile-app-development', en: 'Mobile App Development', ar: 'تطوير تطبيقات الجوال' },
  { id: 'ui-ux-design', en: 'UI/UX Design', ar: 'تصميم واجهات وتجربة المستخدم' },
  { id: 'graphic-design', en: 'Graphic Design', ar: 'التصميم الجرافيكي' },
  { id: 'video-editing', en: 'Video Editing', ar: 'مونتاج الفيديو' },
  { id: 'digital-marketing', en: 'Digital Marketing', ar: 'التسويق الرقمي' },
  { id: 'social-media-management', en: 'Social Media Management', ar: 'إدارة شبكات التواصل' },
  { id: 'content-writing', en: 'Content Writing', ar: 'كتابة المحتوى' },
  { id: 'copywriting', en: 'Copywriting', ar: 'الكتابة الإعلانية' },
  { id: 'translation', en: 'Translation', ar: 'الترجمة' },
  { id: 'data-analysis', en: 'Data Analysis', ar: 'تحليل البيانات' },
  { id: 'artificial-intelligence', en: 'Artificial Intelligence', ar: 'الذكاء الاصطناعي' },
  { id: 'automation', en: 'Automation', ar: 'الأتمتة' },
  { id: 'virtual-assistance', en: 'Virtual Assistance', ar: 'المساعدة الافتراضية' },
  { id: 'customer-support', en: 'Customer Support', ar: 'دعم العملاء' },
  { id: 'business-consulting', en: 'Business Consulting', ar: 'الاستشارات الإدارية' },
  { id: 'other', en: 'Other', ar: 'تخصص آخر' },
];

export const DEFAULT_SCORING_WEIGHTS: ScoringDimensionWeights = {
  skills: 30,
  experience: 15,
  technicalReadiness: 20,
  serviceCompatibility: 15,
  timelineFeasibility: 10,
  budgetSuitability: 10,
};

export const SUPPORTED_CURRENCIES: ReadonlyArray<{ code: SupportedCurrency; symbol: string; name: string }> = [
  { code: 'USD', symbol: '$', name: 'US Dollar' },
  { code: 'EUR', symbol: '€', name: 'Euro' },
  { code: 'GBP', symbol: '£', name: 'British Pound' },
  { code: 'SAR', symbol: 'SAR ', name: 'Saudi Riyal' },
  { code: 'AED', symbol: 'AED ', name: 'UAE Dirham' },
  { code: 'EGP', symbol: 'EGP ', name: 'Egyptian Pound' },
  { code: 'JOD', symbol: 'JOD ', name: 'Jordanian Dinar' },
];

export function createEmptyProfessionalProfile(params: {
  uid: string;
  fullName?: string;
  photoUrl?: string | null;
  country?: string;
  preferredLanguage?: 'en' | 'ar';
  headline?: string;
  bio?: string;
  legacySkills?: string[];
  preferredCategories?: string[];
  availability?: 'available' | 'busy' | 'offline';
}): ProfessionalProfileRecord {
  const now = new Date().toISOString();
  return {
    uid: params.uid,
    personalInfo: {
      fullName: params.fullName?.trim() || '',
      displayName: params.fullName?.trim() || '',
      photoUrl: params.photoUrl ?? null,
      country: params.country?.trim() || '',
      preferredLanguage: params.preferredLanguage === 'ar' ? 'ar' : 'en',
      headline: params.headline?.trim() || '',
      bio: params.bio?.trim() || '',
    },
    specializations: [],
    customSpecializations: [],
    skills: (params.legacySkills ?? []).map((name, idx) => ({
      id: `skill_legacy_${idx}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      name,
      proficiency: 'beginner',
      yearsOfExperience: null,
      relatedTools: [],
    })),
    skillsToLearn: [],
    experience: {
      level: 'no_experience',
      yearsOfExperience: 0,
      entries: [],
      previousClients: [],
      portfolioLinks: [],
      certificates: [],
    },
    services: [],
    workPreferences: {
      preferredCategories: params.preferredCategories ?? [],
      preferredProjectSize: 'any',
      engagementLength: 'both',
      pricingModel: 'both',
      workingLanguages: params.preferredLanguage === 'ar' ? ['Arabic', 'English'] : ['English'],
      availability: params.availability ?? 'available',
      preferredClientTypes: [],
      minimumBudgetUsd: null,
    },
    onboardingStep: 1,
    onboardingCompleted: false,
    aiAssessment: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function validateOnboardingStep(
  step: number,
  profile: ProfessionalProfileRecord,
  language: 'en' | 'ar' = 'en',
): string | null {
  const isAr = language === 'ar';
  if (step === 1) {
    if (profile.personalInfo.fullName.trim().length < 2) {
      return isAr ? 'أدخل الاسم الكامل (حرفين على الأقل).' : 'Enter your full name (at least 2 characters).';
    }
    if (profile.personalInfo.country.trim().length < 2) {
      return isAr ? 'أدخل بلد الإقامة.' : 'Enter your country.';
    }
    return null;
  }
  if (step === 2) {
    const total = profile.specializations.length + profile.customSpecializations.length;
    if (total === 0) {
      return isAr
        ? 'اختر تخصصاً مهنياً واحداً على الأقل أو أضف تخصصاً مخصصاً.'
        : 'Select at least one professional specialization or add a custom one.';
    }
    return null;
  }
  if (step === 3) {
    if (profile.skills.length === 0) {
      return isAr
        ? 'أضف مهارة واحدة على الأقل مع تحديد مستواك الفعلي.'
        : 'Add at least one skill with your actual proficiency level.';
    }
    return null;
  }
  if (step === 4) {
    // Beginners with zero experience are explicitly allowed to proceed
    if (profile.experience.yearsOfExperience < 0 || !Number.isFinite(profile.experience.yearsOfExperience)) {
      return isAr ? 'عدد سنوات الخبرة يجب أن يكون 0 أو أكثر.' : 'Years of experience must be 0 or greater.';
    }
    return null;
  }
  if (step === 5) {
    if (profile.services.length === 0) {
      return isAr
        ? 'أضف خدمة واحدة على الأقل تستطيع تقديمها فعلياً.'
        : 'Add at least one service you are currently capable of delivering.';
    }
    const invalidService = profile.services.find((s) => !s.name.trim() || s.description.trim().length < 10);
    if (invalidService) {
      return isAr
        ? 'تأكد من كتابة اسم كل خدمة ووصف لا يقل عن 10 أحرف.'
        : 'Each service needs a name and a description of at least 10 characters.';
    }
    return null;
  }
  if (step === 6) {
    if (
      profile.workPreferences.minimumBudgetUsd !== null &&
      profile.workPreferences.minimumBudgetUsd !== undefined &&
      profile.workPreferences.minimumBudgetUsd < 0
    ) {
      return isAr ? 'الحد الأدنى للميزانية لا يمكن أن يكون سالباً.' : 'Minimum budget cannot be negative.';
    }
    return null;
  }
  return null;
}

export function classifySuitabilityScore(score: number): SuitabilityTier {
  if (score >= 82) return 'Highly Suitable';
  if (score >= 66) return 'Suitable';
  if (score >= 48) return 'Suitable With Preparation';
  if (score >= 30) return 'Low Compatibility';
  return 'Not Recommended';
}

export function computeWeightedSuitabilityScore(
  scores: Record<keyof ScoringDimensionWeights, { score: number; rationale: string }>,
  weights: ScoringDimensionWeights = DEFAULT_SCORING_WEIGHTS,
): { overallScore: number; suitabilityTier: SuitabilityTier; dimensions: DimensionScoreItem[] } {
  const labels: Record<keyof ScoringDimensionWeights, string> = {
    skills: 'Skill Compatibility',
    experience: 'Experience Compatibility',
    technicalReadiness: 'Technical Readiness',
    serviceCompatibility: 'Service Compatibility',
    timelineFeasibility: 'Timeline Feasibility',
    budgetSuitability: 'Budget Suitability',
  };

  const totalWeight = Object.values(weights).reduce((acc, w) => acc + Math.max(0, w), 0) || 100;
  let weightedSum = 0;

  const dimensions: DimensionScoreItem[] = (Object.keys(weights) as Array<keyof ScoringDimensionWeights>).map(
    (key) => {
      const clampedScore = Math.max(0, Math.min(100, Math.round(Number(scores[key]?.score ?? 0))));
      const normalizedWeight = Math.round((Math.max(0, weights[key]) / totalWeight) * 100);
      const contribution = Number(((clampedScore * normalizedWeight) / 100).toFixed(1));
      weightedSum += contribution;
      return {
        key,
        label: labels[key],
        score: clampedScore,
        weight: normalizedWeight,
        weightedContribution: contribution,
        rationale: scores[key]?.rationale || 'Estimated from available profile and project details.',
      };
    },
  );

  const overallScore = Math.max(0, Math.min(100, Math.round(weightedSum)));
  return {
    overallScore,
    suitabilityTier: classifySuitabilityScore(overallScore),
    dimensions,
  };
}

export function mapExperienceTierToLegacy(tier: ExperienceTier): 'entry' | 'mid' | 'senior' | 'principal' {
  switch (tier) {
    case 'no_experience':
    case 'entry':
      return 'entry';
    case 'intermediate':
    case 'experienced':
      return 'mid';
    case 'senior':
      return 'senior';
    case 'expert':
      return 'principal';
  }
}

const EXPERIENCE_BASE_RATE_USD: Record<ExperienceTier, number> = {
  no_experience: 15,
  entry: 22,
  intermediate: 38,
  experienced: 55,
  senior: 78,
  expert: 110,
};

const COMPLEXITY_MULTIPLIER: Record<SmartPricingInputs['complexity'], number> = {
  low: 0.9,
  medium: 1.0,
  high: 1.25,
  very_high: 1.5,
};

const URGENCY_MULTIPLIER: Record<SmartPricingInputs['deadlineUrgency'], number> = {
  flexible: 0.95,
  standard: 1.0,
  urgent: 1.25,
};

export function calculateSmartPricing(inputs: SmartPricingInputs): PricingCalculationOutput {
  const safeHours = Math.max(1, Number.isFinite(inputs.estimatedHours) ? inputs.estimatedHours : 1);
  const safeExpenses = Math.max(0, Number.isFinite(inputs.additionalExpensesUsd) ? inputs.additionalExpensesUsd : 0);
  const safeFeePct =
    inputs.platformFeeSource === 'user_entered'
      ? Math.max(0, Math.min(60, Number.isFinite(inputs.platformFeePercent) ? inputs.platformFeePercent : 0))
      : 0;
  const minHourlyFloor = Math.max(
    1,
    Number.isFinite(inputs.minimumAcceptableHourlyUsd) && inputs.minimumAcceptableHourlyUsd > 0
      ? inputs.minimumAcceptableHourlyUsd
      : 10,
  );

  const baseRate = EXPERIENCE_BASE_RATE_USD[inputs.experienceLevel] ?? 30;
  const complexityMult = COMPLEXITY_MULTIPLIER[inputs.complexity] ?? 1.0;
  const urgencyMult = URGENCY_MULTIPLIER[inputs.deadlineUrgency] ?? 1.0;

  // Market-aligned anchor (explicitly labelled as AI estimate unless benchmarked)
  const marketHourly = Number((baseRate * complexityMult * urgencyMult).toFixed(2));
  const competitiveHourly = Number((marketHourly * 0.82).toFixed(2));
  const premiumHourly = Number((marketHourly * 1.32).toFixed(2));

  const qualifiedForPremium =
    inputs.experienceLevel === 'experienced' ||
    inputs.experienceLevel === 'senior' ||
    inputs.experienceLevel === 'expert' ||
    inputs.complexity === 'high' ||
    inputs.complexity === 'very_high';

  const minimumAcceptablePriceUsd = Number(
    (safeHours * minHourlyFloor + safeExpenses) / (safeFeePct < 99 ? 1 - safeFeePct / 100 : 1),
  );

  const buildStrategy = (
    key: PricingStrategyResult['key'],
    label: string,
    hourly: number,
    advantages: string[],
    disadvantages: string[],
    rationale: string,
  ): PricingStrategyResult => {
    const laborCostUsd = Number((safeHours * hourly).toFixed(2));
    const totalProjectPriceUsd = Number((laborCostUsd + safeExpenses).toFixed(2));
    const platformFeeUsd = Number(((totalProjectPriceUsd * safeFeePct) / 100).toFixed(2));
    const netEarningsUsd = Number((totalProjectPriceUsd - platformFeeUsd - safeExpenses).toFixed(2));
    const effectiveNetHourly = netEarningsUsd / safeHours;
    const belowCostRecoveryWarning = effectiveNetHourly < minHourlyFloor || netEarningsUsd <= 0;

    return {
      key,
      label,
      suggestedHourlyUsd: hourly,
      laborCostUsd,
      totalProjectPriceUsd,
      platformFeeUsd,
      netEarningsUsd,
      belowCostRecoveryWarning,
      supportedByQualifications: key !== 'premium' ? true : qualifiedForPremium,
      qualificationNote:
        key === 'premium' && !qualifiedForPremium
          ? 'Premium pricing is not strongly supported by your current experience tier or project complexity. Consider demonstrating strong ROI or portfolio proof first.'
          : key === 'premium'
            ? 'Supported by your experience level and/or elevated project complexity.'
            : 'Aligned with your declared experience tier and scope.',
      marketDataStatus: 'ai_estimate',
      advantages,
      disadvantages,
      rationale,
    };
  };

  const strategies: PricingStrategyResult[] = [
    buildStrategy(
      'competitive',
      'Competitive Pricing',
      competitiveHourly,
      ['Stronger win appeal on crowded marketplaces', 'Reduces initial buyer friction'],
      ['Lower profit margin per hour', 'Risk of attracting price-sensitive scope creep'],
      `Set 18% below the estimated market baseline ($${marketHourly}/hr) to stay attractive while accounting for ${safeHours}h of estimated effort.`,
    ),
    buildStrategy(
      'market',
      'Market-Based Pricing',
      marketHourly,
      ['Balances fair compensation with buyer expectations', 'Sustainable across repeat engagements'],
      ['Requires clear deliverable framing to stand out against low-bid offers'],
      `Anchored on experience tier (${inputs.experienceLevel.replace('_', ' ')}), complexity (${inputs.complexity.replace('_', ' ')}), and urgency (${inputs.deadlineUrgency}).`,
    ),
    buildStrategy(
      'premium',
      'Premium Pricing',
      premiumHourly,
      ['Rewards specialized delivery quality and business value', 'Creates buffer for revisions and strategic support'],
      ['Fewer inquiries if portfolio proof or business case is unclear'],
      `Adds a 32% value premium above the baseline estimate. Only advisable when supported by demonstrable outcomes or specialized expertise.`,
    ),
  ];

  return {
    minimumAcceptablePriceUsd: Number(minimumAcceptablePriceUsd.toFixed(2)),
    expensesUsd: safeExpenses,
    platformFeePercent: safeFeePct,
    strategies,
    formulasUsed: [
      'Estimated Labor Cost = Estimated Working Hours × Hourly Rate',
      'Total Project Price = Estimated Labor Cost + Additional Expenses',
      safeFeePct > 0
        ? `Platform Fee (${safeFeePct}%) = Total Project Price × ${safeFeePct / 100}`
        : 'Platform Fee = $0 (no fee percentage entered)',
      'Net Earnings = Client Payment − Applicable Platform Fees − Project Expenses',
    ],
    disclaimer:
      'Pricing figures are transparent calculation estimates based on your inputs and general tier baselines—not guaranteed market averages.',
  };
}

export function formatCurrencyAmount(
  amountUsd: number,
  currency: SupportedCurrency,
  exchangeRateToUsd: number | null,
): string {
  const effectiveCurrency: SupportedCurrency =
    currency === 'USD' || (exchangeRateToUsd && exchangeRateToUsd > 0) ? currency : 'USD';
  const rate = effectiveCurrency === 'USD' ? 1 : exchangeRateToUsd!;
  const converted = amountUsd * rate;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: effectiveCurrency,
      maximumFractionDigits: 0,
    }).format(converted);
  } catch {
    return `${effectiveCurrency} ${Math.round(converted).toLocaleString('en-US')}`;
  }
}

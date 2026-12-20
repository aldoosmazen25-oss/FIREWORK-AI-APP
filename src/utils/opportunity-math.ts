import type { ProfessionalProfileRecord } from '../types/intelligence.ts';
import {
  FREELANCE_OPPORTUNITY_CATEGORIES,
  type ExtractedOpportunityProject,
  type ImageClassificationCategory,
  type OpportunityDecisionReport,
  type OpportunityFinancialAnalysis,
  type OpportunityRecommendationTier,
  type OpportunityRiskAssessment,
  type OpportunityRiskItem,
  type OpportunityScoreCard,
  type OpportunityWorkloadContext,
  type ProfileStatus,
  type RiskCategoryKey,
  type RiskLevel,
} from '../types/opportunity.ts';

export const NOT_SPECIFIED_EN = 'Not specified';
export const NOT_SPECIFIED_AR = 'غير محدد';

export function notSpecified(language: 'en' | 'ar'): string {
  return language === 'ar' ? NOT_SPECIFIED_AR : NOT_SPECIFIED_EN;
}

export function isOpportunityCategory(category: ImageClassificationCategory): boolean {
  return FREELANCE_OPPORTUNITY_CATEGORIES.has(category);
}

/**
 * Classifies whether a real Firebase professional profile is complete, incomplete, or missing.
 * Never fabricates default skills or experience.
 */
export function evaluateProfileStatus(
  profile: ProfessionalProfileRecord | null | undefined,
  isAuthenticated: boolean,
): ProfileStatus {
  if (!isAuthenticated) return 'unauthenticated';
  if (!profile) return 'missing';

  const hasSkills = Array.isArray(profile.skills) && profile.skills.length > 0;
  const hasSpecs =
    (Array.isArray(profile.specializations) && profile.specializations.length > 0) ||
    (Array.isArray(profile.customSpecializations) && profile.customSpecializations.length > 0);
  const hasServices = Array.isArray(profile.services) && profile.services.length > 0;
  const hasBioOrHeadline = Boolean(
    profile.personalInfo?.headline?.trim() || profile.personalInfo?.bio?.trim(),
  );
  const hasExperienceEntries =
    Array.isArray(profile.experience?.entries) && profile.experience.entries.length > 0;

  if (!hasSkills && !hasSpecs && !hasServices && !hasBioOrHeadline && !hasExperienceEntries) {
    return 'missing';
  }
  if (!hasSkills || (!profile.onboardingCompleted && !hasSpecs && !hasServices)) {
    return 'incomplete';
  }
  return 'complete';
}

export function estimatePlatformFeePct(platformName: string): {
  pct: number;
  noteEn: string;
  noteAr: string;
} {
  const lower = (platformName || '').toLowerCase();
  if (lower.includes('fiverr') || lower.includes('فايفر')) {
    return {
      pct: 20,
      noteEn: 'Estimated 20% standard Fiverr commission (verify exact rate in your account).',
      noteAr: 'عمولة تقديرية 20% لمنصة فايفر (تحقق من النسبة الفعلية في حسابك).',
    };
  }
  if (lower.includes('khamsat') || lower.includes('خمسات')) {
    return {
      pct: 20,
      noteEn: 'Estimated 20% standard Khamsat platform fee (verify exact rate in your account).',
      noteAr: 'عمولة تقديرية 20% لمنصة خمسات (تحقق من النسبة الفعلية في حسابك).',
    };
  }
  if (lower.includes('mostaql') || lower.includes('مستقل')) {
    return {
      pct: 15,
      noteEn: 'Estimated ~15% Mostaql commission tier (actual rate varies between 15%–20%).',
      noteAr: 'عمولة تقديرية ~15% لمنصة مستقل (النسبة الفعلية تتراوح عادة بين 15% و20%).',
    };
  }
  if (lower.includes('upwork') || lower.includes('أبوورك') || lower.includes('ابوورك')) {
    return {
      pct: 10,
      noteEn: 'Estimated 10% standard Upwork freelancer service fee (verify contract fee).',
      noteAr: 'عمولة تقديرية 10% لمنصة Upwork (تحقق من رسوم العقد الفعلية).',
    };
  }
  if (lower.includes('freelancer')) {
    return {
      pct: 10,
      noteEn: 'Estimated 10% Freelancer.com project fee (minimum fees may apply).',
      noteAr: 'عمولة تقديرية 10% لمنصة Freelancer.com (قد تُطبق رسوم حد أدنى).',
    };
  }
  return {
    pct: 0,
    noteEn: 'Platform fee not assumed because the platform was not confirmed (verify payment/platform fees manually).',
    noteAr: 'لم تُفترض عمولة منصة لعدم تأكيد اسم المنصة (تحقق من رسوم المنصة أو الدفع يدوياً).',
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Deterministic financial calculator.
 * CRITICAL RULE: If budgetMinUsd AND budgetMaxUsd are both missing, NEVER invent a revenue or profit margin!
 */
export function calculateOpportunityFinancials(params: {
  extracted: ExtractedOpportunityProject;
  estimatedHoursMin: number;
  estimatedHoursMax: number;
  language: 'en' | 'ar';
  profile?: ProfessionalProfileRecord | null;
  additionalExpensesUsd?: number;
  toolOverheadRateUsdPerHour?: number;
}): OpportunityFinancialAnalysis {
  const isAr = params.language === 'ar';
  const minHours = Math.max(1, Math.round(Number.isFinite(params.estimatedHoursMin) ? params.estimatedHoursMin : 4));
  const maxHours = Math.max(minHours, Math.round(Number.isFinite(params.estimatedHoursMax) ? params.estimatedHoursMax : minHours + 4));

  const feeInfo = estimatePlatformFeePct(params.extracted.platformName);
  const feeRatio = feeInfo.pct / 100;

  const rawMin = params.extracted.budgetMinUsd;
  const rawMax = params.extracted.budgetMaxUsd;
  const hasBudget =
    (typeof rawMin === 'number' && Number.isFinite(rawMin) && rawMin > 0) ||
    (typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0);

  if (!hasBudget) {
    return {
      hasSufficientBudgetData: false,
      currency: params.extracted.budgetCurrency || 'USD',
      platformFeeRatePct: feeInfo.pct,
      platformFeeSourceNote: isAr ? feeInfo.noteAr : feeInfo.noteEn,
      projectRevenueMinUsd: null,
      projectRevenueMaxUsd: null,
      estimatedExecutionCostsMinUsd: null,
      estimatedExecutionCostsMaxUsd: null,
      estimatedAdditionalExpensesUsd: null,
      estimatedWorkingHoursMin: minHours,
      estimatedWorkingHoursMax: maxHours,
      estimatedNetProfitMinUsd: null,
      estimatedNetProfitMaxUsd: null,
      effectiveHourlyMinUsd: null,
      effectiveHourlyMaxUsd: null,
      conservativeScenario: null,
      bestCaseScenario: null,
      financialRisks: [
        isAr
          ? 'الميزانية غير ظاهرة في الصورة — لا يمكن تأكيد الجدوى المالية أو صافي الربح قبل معرفة عرض العميل.'
          : 'Budget is not specified in the screenshot — financial viability and net profit cannot be calculated until the client shares a budget or rate.',
      ],
      missingDataExplanation: isAr
        ? 'يلزم توفير الميزانية المعلنة (ثابتة أو بالساعة)، العملة، وأي مصاريف خارجية متوقعة (مثل الاستضافة، API، أو التراخيص) لحساب صافي الربح والسعر الفعلي للساعة.'
        : 'To calculate revenue, costs, net profit, and effective hourly earnings, we need: (1) stated budget or hourly rate, (2) currency, (3) any expected third-party expenses (hosting, APIs, assets, licenses), and (4) payment terms.',
      disclaimer: isAr
        ? 'تقديرات الساعات مبدئية فقط، ولم يتم اختلاق أي أرقام مالية لغياب الميزانية.'
        : 'Hour ranges are preliminary estimates only. No financial figures were invented because the budget is missing.',
    };
  }

  const baseMin = typeof rawMin === 'number' && rawMin > 0 ? rawMin : (rawMax as number);
  const baseMax = typeof rawMax === 'number' && rawMax > 0 ? Math.max(baseMin, rawMax) : baseMin;

  // If hourly rate, multiply by estimated hour range to calculate total project revenue
  const isHourly = params.extracted.paymentStructure === 'hourly';
  const revenueMin = round2(isHourly ? baseMin * minHours : baseMin);
  const revenueMax = round2(isHourly ? baseMax * maxHours : baseMax);

  // Conservative direct execution cost assumptions (explicitly disclosed, zero hidden numbers)
  const toolOverhead = Math.max(0, params.toolOverheadRateUsdPerHour ?? 0);
  const explicitExpenses = Math.max(0, params.additionalExpensesUsd ?? 0);
  const execCostMin = round2(minHours * toolOverhead);
  const execCostMax = round2(maxHours * toolOverhead);

  const conservativeFee = round2(revenueMin * feeRatio);
  const bestFee = round2(revenueMax * feeRatio);

  // Conservative: lowest revenue, highest hours, fee + overhead + explicit expenses
  const conservativeNet = round2(revenueMin - conservativeFee - execCostMax - explicitExpenses);
  const conservativeHourly = round2(conservativeNet / maxHours);

  // Best-case: highest revenue, lowest hours, fee + minimal overhead + explicit expenses
  const bestNet = round2(revenueMax - bestFee - execCostMin - explicitExpenses);
  const bestHourly = round2(bestNet / minHours);

  const financialRisks: string[] = [];
  if (conservativeNet <= 0) {
    financialRisks.push(
      isAr
        ? 'في السيناريو المتحفظ قد تكون العوائد الصافية صفرية أو سلبية بعد الرسوم والمصاريف.'
        : 'Under the conservative scenario, net earnings may reach zero or become negative after platform fees and expenses.',
    );
  }
  const minPref = params.profile?.workPreferences?.minimumBudgetUsd;
  if (typeof minPref === 'number' && minPref > 0 && revenueMax < minPref) {
    financialRisks.push(
      isAr
        ? `الميزانية الظاهرة ($${revenueMax.toLocaleString()}) أقل من الحد الأدنى المفضل في ملفك ($${minPref.toLocaleString()}).`
        : `Visible project revenue ($${revenueMax.toLocaleString()}) is below your stated minimum budget preference ($${minPref.toLocaleString()}).`,
    );
  }
  if (conservativeHourly > 0 && conservativeHourly < 10) {
    financialRisks.push(
      isAr
        ? `معدل العائد الفعلي المتحفظ ($${conservativeHourly}/ساعة) منخفض نسبياً مقارنة بساعات التنفيذ المتوقعة.`
        : `Conservative effective hourly rate ($${conservativeHourly}/hr) is relatively low for the estimated effort.`,
    );
  }
  if (feeInfo.pct > 0) {
    financialRisks.push(
      isAr
        ? `عمولة المنصة التقديرية (${feeInfo.pct}%) تخصم جزءاً ملحوظاً من إجمالي الإيراد.`
        : `Estimated platform fee (${feeInfo.pct}%) materially reduces gross project revenue.`,
    );
  }
  if (isHourly) {
    financialRisks.push(
      isAr
        ? 'المشاريع بالساعة تعتمد على الساعات الفعلية المعتمدة من العميل؛ الإجمالي تقديري بناءً على نطاق الساعات.'
        : 'Hourly engagements depend on client-approved billed hours; total revenue reflects the estimated hour range.',
    );
  }

  return {
    hasSufficientBudgetData: true,
    currency: params.extracted.budgetCurrency || 'USD',
    platformFeeRatePct: feeInfo.pct,
    platformFeeSourceNote: isAr ? feeInfo.noteAr : feeInfo.noteEn,
    projectRevenueMinUsd: revenueMin,
    projectRevenueMaxUsd: revenueMax,
    estimatedExecutionCostsMinUsd: execCostMin,
    estimatedExecutionCostsMaxUsd: execCostMax,
    estimatedAdditionalExpensesUsd: explicitExpenses,
    estimatedWorkingHoursMin: minHours,
    estimatedWorkingHoursMax: maxHours,
    estimatedNetProfitMinUsd: conservativeNet,
    estimatedNetProfitMaxUsd: bestNet,
    effectiveHourlyMinUsd: conservativeHourly,
    effectiveHourlyMaxUsd: bestHourly,
    conservativeScenario: {
      label: isAr ? 'السيناريو المتحفظ' : 'Conservative Scenario',
      revenueUsd: revenueMin,
      platformFeeUsd: conservativeFee,
      executionCostsUsd: execCostMax,
      additionalExpensesUsd: explicitExpenses,
      estimatedHours: maxHours,
      netProfitUsd: conservativeNet,
      effectiveHourlyUsd: conservativeHourly,
    },
    bestCaseScenario: {
      label: isAr ? 'أفضل سيناريو متوقع' : 'Best-Case Scenario',
      revenueUsd: revenueMax,
      platformFeeUsd: bestFee,
      executionCostsUsd: execCostMin,
      additionalExpensesUsd: explicitExpenses,
      estimatedHours: minHours,
      netProfitUsd: bestNet,
      effectiveHourlyUsd: bestHourly,
    },
    financialRisks,
    missingDataExplanation: null,
    disclaimer: isAr
      ? 'جميع الأرباح والرسوم تقديرية وليست مضمونة، ولا تشمل الضرائب الشخصية أو تكاليف الأدوات غير المُدخلة أو التعديلات غير المتوقعة.'
      : 'All profit, fee, and hourly estimates are non-guaranteed projections and exclude personal taxes, unentered software/API costs, or unbilled scope changes.',
  };
}

export function classifyRiskLevel(score: number): RiskLevel {
  if (score >= 75) return 'critical';
  if (score >= 55) return 'high';
  if (score >= 30) return 'moderate';
  return 'low';
}

const RISK_LABELS: Record<RiskCategoryKey, { en: string; ar: string }> = {
  technical_complexity: { en: 'Technical Complexity', ar: 'التعقيد التقني' },
  deadline_feasibility: { en: 'Deadline Feasibility', ar: 'واقعية الموعد النهائي' },
  skill_mismatch: { en: 'Skill Mismatch', ar: 'فجوة المهارات' },
  budget_adequacy: { en: 'Budget Adequacy', ar: 'كفاية الميزانية' },
  unclear_requirements: { en: 'Unclear Requirements', ar: 'غموض المتطلبات' },
  scope_expansion_risk: { en: 'Scope Expansion Risk', ar: 'خطر توسّع النطاق' },
  client_communication_risks: { en: 'Client Communication Risks', ar: 'مخاطر التواصل مع العميل' },
  payment_and_platform_risks: { en: 'Payment & Platform Risks', ar: 'مخاطر الدفع والمنصة' },
};

const RISK_ORDER: RiskCategoryKey[] = [
  'technical_complexity',
  'deadline_feasibility',
  'skill_mismatch',
  'budget_adequacy',
  'unclear_requirements',
  'scope_expansion_risk',
  'client_communication_risks',
  'payment_and_platform_risks',
];

export function buildRiskAssessment(params: {
  rawRisks: Array<{ category: string; score: number; reason: string }>;
  language: 'en' | 'ar';
  hasBudget: boolean;
  missingInfoCount: number;
}): OpportunityRiskAssessment {
  const isAr = params.language === 'ar';
  const lookup = new Map<string, { score: number; reason: string }>();
  for (const r of params.rawRisks) {
    if (r && typeof r.category === 'string') {
      lookup.set(r.category, {
        score: Math.max(0, Math.min(100, Math.round(Number.isFinite(r.score) ? r.score : 45))),
        reason: (r.reason || '').trim(),
      });
    }
  }

  const items: OpportunityRiskItem[] = RISK_ORDER.map((category) => {
    const entry = lookup.get(category);
    let score = entry ? entry.score : 45;
    let reason = entry?.reason || (isAr ? 'معلومات محدودة لتقييم هذا الخطر بدقة.' : 'Limited visible evidence to assess this risk precisely.');

    if (category === 'budget_adequacy' && !params.hasBudget && !entry?.reason) {
      score = 65;
      reason = isAr
        ? 'الميزانية غير محددة في اللقطة، مما يرفع مخاطر عدم توافق العائد مع الجهد.'
        : 'Budget is missing from the screenshot, increasing mismatch risk until clarified.';
    }
    if (category === 'unclear_requirements' && params.missingInfoCount >= 3 && score < 55) {
      score = Math.min(100, Math.max(score, 55));
    }

    return {
      category,
      label: RISK_LABELS[category][isAr ? 'ar' : 'en'],
      score,
      level: classifyRiskLevel(score),
      reason,
    };
  });

  const avg = Math.round(items.reduce((sum, item) => sum + item.score, 0) / items.length);
  return {
    overallRiskScore: avg,
    overallRiskLevel: classifyRiskLevel(avg),
    items,
    methodologyNote: isAr
      ? 'درجة الخطر من 0 إلى 100 — كلما ارتفع الرقم زادت شدة الخطر وعدم اليقين.'
      : 'Risk scores run from 0 to 100 — higher scores indicate greater risk or uncertainty.',
  };
}

export function localizeRecommendation(
  tier: OpportunityRecommendationTier,
  language: 'en' | 'ar',
): string {
  if (language !== 'ar') return tier;
  switch (tier) {
    case 'Highly Recommended':
      return 'موصى به بشدة';
    case 'Recommended':
      return 'موصى به';
    case 'Recommended With Conditions':
      return 'موصى به بشروط';
    case 'Not Recommended':
      return 'غير موصى به';
    case 'Profile Required':
      return 'يرجى استكمال الملف المهني أولاً';
  }
}

export function computeOpportunityScoreCard(params: {
  profileStatus: ProfileStatus;
  hasSufficientBudgetData: boolean;
  skillCompatibility: number | null;
  experienceCompatibility: number | null;
  professionalCompatibility: number | null;
  financialAttractiveness: number | null;
  timeFeasibility: number;
  overallRiskScore: number;
  workload?: OpportunityWorkloadContext | null;
  language: 'en' | 'ar';
}): OpportunityScoreCard {
  const isAr = params.language === 'ar';
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

  const hasProfile = params.profileStatus === 'complete' || params.profileStatus === 'incomplete';
  const profScore = hasProfile && params.professionalCompatibility !== null ? clamp(params.professionalCompatibility) : null;
  const skillScore = hasProfile && params.skillCompatibility !== null ? clamp(params.skillCompatibility) : null;
  const expScore = hasProfile && params.experienceCompatibility !== null ? clamp(params.experienceCompatibility) : null;
  const finScore =
    params.hasSufficientBudgetData && params.financialAttractiveness !== null
      ? clamp(params.financialAttractiveness)
      : null;

  let timeScore = clamp(params.timeFeasibility);
  if (params.workload?.activeEngagementsCount && params.workload.activeEngagementsCount >= 4) {
    timeScore = clamp(timeScore - 15);
  }

  let overall: number | null = null;
  if (hasProfile) {
    const weightedParts: Array<{ val: number; weight: number }> = [];
    if (profScore !== null) weightedParts.push({ val: profScore, weight: 25 });
    if (skillScore !== null) weightedParts.push({ val: skillScore, weight: 25 });
    if (expScore !== null) weightedParts.push({ val: expScore, weight: 15 });
    if (finScore !== null) weightedParts.push({ val: finScore, weight: 20 });
    weightedParts.push({ val: timeScore, weight: 15 });

    const totalWeight = weightedParts.reduce((s, p) => s + p.weight, 0);
    if (totalWeight > 0) {
      const baseWeighted = weightedParts.reduce((s, p) => s + p.val * p.weight, 0) / totalWeight;
      // Modest risk adjustment so high-risk projects don't look artificially rosy
      const riskPenalty = params.overallRiskScore >= 70 ? 12 : params.overallRiskScore >= 55 ? 6 : 0;
      overall = clamp(baseWeighted - riskPenalty);
    }
  }

  let recommendation: OpportunityRecommendationTier;
  if (!hasProfile) {
    recommendation = 'Profile Required';
  } else if (overall !== null && overall >= 78 && params.overallRiskScore <= 42 && finScore !== 0) {
    recommendation = 'Highly Recommended';
  } else if (overall !== null && overall >= 62 && params.overallRiskScore <= 60) {
    recommendation = 'Recommended';
  } else if (overall !== null && overall >= 45 && params.overallRiskScore <= 76) {
    recommendation = 'Recommended With Conditions';
  } else {
    recommendation = 'Not Recommended';
  }

  return {
    professionalCompatibility: profScore,
    skillCompatibility: skillScore,
    experienceCompatibility: expScore,
    financialAttractiveness: finScore,
    timeFeasibility: timeScore,
    overallOpportunityQuality: overall,
    recommendation,
    recommendationLocalized: localizeRecommendation(recommendation, params.language),
    winningProbabilityNote: isAr
      ? 'ملاحظة: لا تُحسب نسبة الفوز بالمشروع لعدم توفر بيانات تاريخية موثوقة حول عدد المتقدمين وسلوك العميل. درجات التوافق أعلاه لا تعني احتمالية الفوز.'
      : 'Note: Winning probability is NOT calculated because reliable historical bid/client data is unavailable. Compatibility scores must not be interpreted as odds of winning.',
    scoreDisclaimer: isAr
      ? 'تقدير تحليلي مبني فقط على البيانات الظاهرة في الصورة وملفك المهني الفعلي في Firebase.'
      : 'Analytical estimate derived strictly from visible screenshot data and your actual Firebase professional profile.',
  };
}

/**
 * Formats the complete 11-section Final Decision Report into clean Markdown
 * for Copy, Markdown Export, and Lens AI multi-turn conversation memory.
 */
export function formatOpportunityReportMarkdown(
  report: OpportunityDecisionReport,
  language: 'en' | 'ar',
): string {
  const isAr = language === 'ar';
  const ns = notSpecified(language);
  const { classification, extractedProject, profileCompatibility, financialAnalysis, riskAssessment, scoring } = report;

  const listOrNone = (items: string[]) =>
    items.length > 0 ? items.map((i) => `- ${i}`).join('\n') : `- ${ns}`;

  const money = (v: number | null) =>
    v === null ? ns : `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

  const scoreStr = (v: number | null) =>
    v === null ? (isAr ? 'غير متاح' : 'N/A') : `${v}/100`;

  const lines: string[] = [];

  lines.push(
    isAr
      ? `## 1. نظرة عامة على المشروع\n- **تصنيف الصورة:** ${classification.category.replace(/_/g, ' ')} (${Math.round(classification.confidence * 100)}%)\n- **المنصة:** ${extractedProject.platformName || ns}\n- **عنوان المشروع:** ${extractedProject.title || ns}\n- **جودة قراءة الصورة:** ${classification.readability}\n- **ملخص:** ${extractedProject.description || classification.summary}`
      : `## 1. Project Overview\n- **Image Classification:** ${classification.category.replace(/_/g, ' ')} (${Math.round(classification.confidence * 100)}%)\n- **Platform:** ${extractedProject.platformName || ns}\n- **Project Title:** ${extractedProject.title || ns}\n- **Readability:** ${classification.readability}\n- **Summary:** ${extractedProject.description || classification.summary}`,
  );

  lines.push(
    isAr
      ? `## 2. المتطلبات المستخرجة من الصورة\n- **المتطلبات الأساسية:**\n${listOrNone(extractedProject.clientRequirements)}\n- **المهارات التقنية المطلوبة:** ${extractedProject.requiredTechnicalSkills.length ? extractedProject.requiredTechnicalSkills.join('، ') : ns}\n- **الخبرة المطلوبة:** ${extractedProject.requiredExperience || ns}\n- **الميزانية ونوع الدفع:** ${extractedProject.budgetDisplay || ns} (${extractedProject.paymentStructure})\n- **الموعد النهائي:** ${extractedProject.estimatedDeadline || ns}\n- **التسليمات المتوقعة:**\n${listOrNone(extractedProject.expectedDeliverables)}\n- **توقعات العميل:**\n${listOrNone(extractedProject.clientExpectations)}\n- **شروط إضافية:**\n${listOrNone(extractedProject.additionalConditions)}\n- **معلومات مفقودة أو غير واضحة:**\n${listOrNone(extractedProject.missingInformation)}`
      : `## 2. Extracted Project Requirements\n- **Client Requirements:**\n${listOrNone(extractedProject.clientRequirements)}\n- **Required Technical Skills:** ${extractedProject.requiredTechnicalSkills.length ? extractedProject.requiredTechnicalSkills.join(', ') : ns}\n- **Required Experience:** ${extractedProject.requiredExperience || ns}\n- **Budget & Payment Structure:** ${extractedProject.budgetDisplay || ns} (${extractedProject.paymentStructure})\n- **Estimated Deadline:** ${extractedProject.estimatedDeadline || ns}\n- **Expected Deliverables:**\n${listOrNone(extractedProject.expectedDeliverables)}\n- **Client Expectations:**\n${listOrNone(extractedProject.clientExpectations)}\n- **Additional Conditions:**\n${listOrNone(extractedProject.additionalConditions)}\n- **Missing Information:**\n${listOrNone(extractedProject.missingInformation)}`,
  );

  lines.push(
    isAr
      ? `## 3. التوافق مع ملفك المهني\n- **حالة الملف:** ${profileCompatibility.profileStatus}${profileCompatibility.profileNotice ? `\n- **تنبيه:** ${profileCompatibility.profileNotice}` : ''}\n- **التوافق المهني:** ${scoreStr(scoring.professionalCompatibility)}\n- **توافق المهارات:** ${scoreStr(scoring.skillCompatibility)}\n- **توافق الخبرة:** ${scoreStr(scoring.experienceCompatibility)}\n- **المهارات المطابقة:**\n${listOrNone(profileCompatibility.matchingSkills)}\n- **متطلبات يمكنك تنفيذها بواقعية:**\n${listOrNone(profileCompatibility.realisticallyFulfillable)}`
      : `## 3. Personal Profile Compatibility\n- **Profile Status:** ${profileCompatibility.profileStatus}${profileCompatibility.profileNotice ? `\n- **Notice:** ${profileCompatibility.profileNotice}` : ''}\n- **Professional Compatibility:** ${scoreStr(scoring.professionalCompatibility)}\n- **Skill Compatibility:** ${scoreStr(scoring.skillCompatibility)}\n- **Experience Compatibility:** ${scoreStr(scoring.experienceCompatibility)}\n- **Matching Skills:**\n${listOrNone(profileCompatibility.matchingSkills)}\n- **Realistically Fulfillable Requirements:**\n${listOrNone(profileCompatibility.realisticallyFulfillable)}`,
  );

  lines.push(
    isAr
      ? `## 4. المهارات المفقودة وفجوات الخبرة\n- **المهارات المفقودة:**\n${listOrNone(profileCompatibility.missingSkills)}\n- **فجوات الخبرة:**\n${listOrNone(profileCompatibility.experienceGaps)}\n- **متطلبات قد تتجاوز قدراتك الحالية:**\n${listOrNone(profileCompatibility.mayExceedCapabilities)}`
      : `## 4. Missing Skills and Experience Gaps\n- **Missing Skills:**\n${listOrNone(profileCompatibility.missingSkills)}\n- **Experience Gaps:**\n${listOrNone(profileCompatibility.experienceGaps)}\n- **Requirements That May Exceed Current Capabilities:**\n${listOrNone(profileCompatibility.mayExceedCapabilities)}`,
  );

  lines.push(
    isAr
      ? `## 5. الجدوى المالية\n- **الجاذبية المالية:** ${scoreStr(scoring.financialAttractiveness)}\n- **البيانات الكافية متوفرة؟** ${financialAnalysis.hasSufficientBudgetData ? 'نعم' : 'لا'}\n${financialAnalysis.missingDataExplanation ? `- **المعلومات المطلوبة:** ${financialAnalysis.missingDataExplanation}\n` : ''}- **ملاحظة عمولة المنصة:** ${financialAnalysis.platformFeeSourceNote}\n- **المخاطر المالية:**\n${listOrNone(financialAnalysis.financialRisks)}`
      : `## 5. Financial Feasibility\n- **Financial Attractiveness:** ${scoreStr(scoring.financialAttractiveness)}\n- **Sufficient Budget Data:** ${financialAnalysis.hasSufficientBudgetData ? 'Yes' : 'No'}\n${financialAnalysis.missingDataExplanation ? `- **Needed Information:** ${financialAnalysis.missingDataExplanation}\n` : ''}- **Platform Fee Note:** ${financialAnalysis.platformFeeSourceNote}\n- **Financial Risks:**\n${listOrNone(financialAnalysis.financialRisks)}`,
  );

  if (financialAnalysis.hasSufficientBudgetData && financialAnalysis.conservativeScenario && financialAnalysis.bestCaseScenario) {
    lines.push(
      isAr
        ? `## 6. الأرباح والتكاليف التقديرية\n| البند | ${financialAnalysis.conservativeScenario.label} | ${financialAnalysis.bestCaseScenario.label} |\n| --- | --- | --- |\n| الإيراد الإجمالي | ${money(financialAnalysis.conservativeScenario.revenueUsd)} | ${money(financialAnalysis.bestCaseScenario.revenueUsd)} |\n| عمولة المنصة التقديرية (${financialAnalysis.platformFeeRatePct}%) | ${money(financialAnalysis.conservativeScenario.platformFeeUsd)} | ${money(financialAnalysis.bestCaseScenario.platformFeeUsd)} |\n| تكاليف التنفيذ والمصاريف | ${money(financialAnalysis.conservativeScenario.executionCostsUsd + financialAnalysis.conservativeScenario.additionalExpensesUsd)} | ${money(financialAnalysis.bestCaseScenario.executionCostsUsd + financialAnalysis.bestCaseScenario.additionalExpensesUsd)} |\n| ساعات العمل التقديرية | ${financialAnalysis.conservativeScenario.estimatedHours}h | ${financialAnalysis.bestCaseScenario.estimatedHours}h |\n| صافي الربح التقديري | ${money(financialAnalysis.conservativeScenario.netProfitUsd)} | ${money(financialAnalysis.bestCaseScenario.netProfitUsd)} |\n| العائد الفعلي للساعة | ${money(financialAnalysis.conservativeScenario.effectiveHourlyUsd)}/hr | ${money(financialAnalysis.bestCaseScenario.effectiveHourlyUsd)}/hr |\n\n*${financialAnalysis.disclaimer}*`
        : `## 6. Estimated Profit and Costs\n| Metric | ${financialAnalysis.conservativeScenario.label} | ${financialAnalysis.bestCaseScenario.label} |\n| --- | --- | --- |\n| Gross Revenue | ${money(financialAnalysis.conservativeScenario.revenueUsd)} | ${money(financialAnalysis.bestCaseScenario.revenueUsd)} |\n| Est. Platform Fee (${financialAnalysis.platformFeeRatePct}%) | ${money(financialAnalysis.conservativeScenario.platformFeeUsd)} | ${money(financialAnalysis.bestCaseScenario.platformFeeUsd)} |\n| Execution & Additional Costs | ${money(financialAnalysis.conservativeScenario.executionCostsUsd + financialAnalysis.conservativeScenario.additionalExpensesUsd)} | ${money(financialAnalysis.bestCaseScenario.executionCostsUsd + financialAnalysis.bestCaseScenario.additionalExpensesUsd)} |\n| Estimated Working Hours | ${financialAnalysis.conservativeScenario.estimatedHours}h | ${financialAnalysis.bestCaseScenario.estimatedHours}h |\n| Estimated Net Profit | ${money(financialAnalysis.conservativeScenario.netProfitUsd)} | ${money(financialAnalysis.bestCaseScenario.netProfitUsd)} |\n| Effective Hourly Rate | ${money(financialAnalysis.conservativeScenario.effectiveHourlyUsd)}/hr | ${money(financialAnalysis.bestCaseScenario.effectiveHourlyUsd)}/hr |\n\n*${financialAnalysis.disclaimer}*`,
    );
  } else {
    lines.push(
      isAr
        ? `## 6. الأرباح والتكاليف التقديرية\nلم يتم حساب إيراد أو صافي ربح لأن الميزانية غير متوفرة في الصورة. ${financialAnalysis.missingDataExplanation || ''}`
        : `## 6. Estimated Profit and Costs\nRevenue and net profit were not calculated because the project budget is missing. ${financialAnalysis.missingDataExplanation || ''}`,
    );
  }

  const riskRows = riskAssessment.items
    .map((r) => `| ${r.label} | ${r.score}/100 | ${r.level} | ${r.reason} |`)
    .join('\n');

  lines.push(
    isAr
      ? `## 7. تقييم المخاطر (الإجمالي: ${riskAssessment.overallRiskScore}/100 — ${riskAssessment.overallRiskLevel})\n*${riskAssessment.methodologyNote}*\n\n| فئة الخطر | الدرجة | المستوى | السبب |\n| --- | --- | --- | --- |\n${riskRows}`
      : `## 7. Risk Assessment (Overall: ${riskAssessment.overallRiskScore}/100 — ${riskAssessment.overallRiskLevel})\n*${riskAssessment.methodologyNote}*\n\n| Category | Score | Level | Reason |\n| --- | --- | --- | --- |\n${riskRows}`,
  );

  lines.push(
    isAr
      ? `## 8. تقييم الوقت وحجم العمل\n- **واقعية الوقت:** ${scoreStr(scoring.timeFeasibility)}\n- **الساعات المتوقعة:** ${financialAnalysis.estimatedWorkingHoursMin}–${financialAnalysis.estimatedWorkingHoursMax} ساعة\n- **ملاحظات العبء والتفرغ:** ${profileCompatibility.timeAndWorkloadNotes}`
      : `## 8. Time and Workload Assessment\n- **Time Feasibility Score:** ${scoreStr(scoring.timeFeasibility)}\n- **Estimated Hours:** ${financialAnalysis.estimatedWorkingHoursMin}–${financialAnalysis.estimatedWorkingHoursMax} hours\n- **Workload Notes:** ${profileCompatibility.timeAndWorkloadNotes}`,
  );

  lines.push(
    isAr
      ? `## 9. المزايا التنافسية ونقاط الضعف\n- **مزايا مدعومة ببيانات ملفك:**\n${listOrNone(profileCompatibility.competitiveAdvantages)}\n- **نقاط ضعف أو تحديات:**\n${listOrNone(profileCompatibility.competitiveWeaknesses)}`
      : `## 9. Competitive Advantages and Weaknesses\n- **Supported Competitive Advantages:**\n${listOrNone(profileCompatibility.competitiveAdvantages)}\n- **Weaknesses & Constraints:**\n${listOrNone(profileCompatibility.competitiveWeaknesses)}`,
  );

  lines.push(
    isAr
      ? `## 10. التوصية النهائية: ${scoring.recommendationLocalized}\n- **جودة الفرصة الإجمالية:** ${scoreStr(scoring.overallOpportunityQuality)}\n- **الملخص التنفيذي:** ${report.finalRecommendationSummary}\n- *${scoring.winningProbabilityNote}*`
      : `## 10. Final Recommendation: ${scoring.recommendation}\n- **Overall Opportunity Quality:** ${scoreStr(scoring.overallOpportunityQuality)}\n- **Decision Summary:** ${report.finalRecommendationSummary}\n- *${scoring.winningProbabilityNote}*`,
  );

  lines.push(
    isAr
      ? `## 11. الخطوات العملية المقترحة\n${listOrNone(report.recommendedNextSteps)}`
      : `## 11. Recommended Next Steps\n${listOrNone(report.recommendedNextSteps)}`,
  );

  return lines.join('\n\n');
}

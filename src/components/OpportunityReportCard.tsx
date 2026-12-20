import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  DollarSign,
  Eye,
  Info,
  ShieldAlert,
  Target,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type {
  OpportunityDecisionReport,
  OpportunityRecommendationTier,
  RiskLevel,
} from '../types/opportunity';

interface OpportunityReportCardProps {
  report: OpportunityDecisionReport;
  isAr: boolean;
  onCompleteProfile: (mode: 'profile' | 'auth') => void;
}

function getRecommendationTheme(tier: OpportunityRecommendationTier) {
  switch (tier) {
    case 'Highly Recommended':
      return {
        border: 'border-brand/50',
        bg: 'bg-brand-soft',
        text: 'text-brand',
        Icon: CheckCircle2,
      };
    case 'Recommended':
      return {
        border: 'border-brand/35',
        bg: 'bg-brand-soft/70',
        text: 'text-brand',
        Icon: CheckCircle2,
      };
    case 'Recommended With Conditions':
      return {
        border: 'border-warning/40',
        bg: 'bg-warning/10',
        text: 'text-warning',
        Icon: AlertTriangle,
      };
    case 'Not Recommended':
      return {
        border: 'border-fire/45',
        bg: 'bg-fire/10',
        text: 'text-fire',
        Icon: XCircle,
      };
    case 'Profile Required':
    default:
      return {
        border: 'border-warning/40',
        bg: 'bg-warning/10',
        text: 'text-warning',
        Icon: UserCheck,
      };
  }
}

function getRiskColor(level: RiskLevel): { text: string; fill: string; bg: string } {
  switch (level) {
    case 'low':
      return { text: 'text-brand', fill: 'fill-brand', bg: 'bg-brand-soft' };
    case 'moderate':
      return { text: 'text-warning', fill: 'fill-warning', bg: 'bg-warning/15' };
    case 'high':
    case 'critical':
      return { text: 'text-fire', fill: 'fill-fire', bg: 'bg-fire/15' };
  }
}

function formatMoney(val: number | null, notSpecified: string): string {
  if (val === null || !Number.isFinite(val)) return notSpecified;
  return `$${val.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function formatCategoryLabel(category: string, isAr: boolean): string {
  const map: Record<string, { en: string; ar: string }> = {
    freelance_project_listing: { en: 'Freelance Project', ar: 'مشروع عمل حر' },
    job_opportunity: { en: 'Job Opportunity', ar: 'فرصة عمل' },
    client_proposal_offer: { en: 'Client Proposal / Offer', ar: 'عرض عميل' },
    client_conversation: { en: 'Client Conversation', ar: 'محادثة عميل' },
    project_requirements_document: { en: 'Requirements Doc', ar: 'وثيقة متطلبات' },
    pricing_budget_screenshot: { en: 'Budget / Pricing', ar: 'ميزانية وتسعير' },
    portfolio_work_sample: { en: 'Portfolio Sample', ar: 'عينة أعمال' },
    generic_image: { en: 'General Image', ar: 'صورة عامة' },
    unrecognized_or_incomplete: { en: 'Needs Clarification', ar: 'غير واضح / ناقص' },
  };
  return map[category]?.[isAr ? 'ar' : 'en'] ?? category.replace(/_/g, ' ');
}

function formatReadability(status: string, isAr: boolean): string {
  if (status === 'clear') return isAr ? 'واضحة' : 'Clear';
  if (status === 'partial') return isAr ? 'جزئية' : 'Partial';
  return isAr ? 'غير واضحة' : 'Unreadable';
}

function ScoreTile({
  label,
  value,
  naLabel,
  accent,
}: {
  label: string;
  value: number | null;
  naLabel: string;
  accent?: 'brand' | 'fire' | 'warning';
}) {
  const tone =
    value === null
      ? 'text-ink-muted'
      : accent === 'fire'
        ? 'text-fire'
        : accent === 'warning'
          ? 'text-warning'
          : value >= 70
            ? 'text-brand'
            : value >= 50
              ? 'text-warning'
              : 'text-fire';

  return (
    <div className="rounded-lg border border-line bg-input px-2.5 py-2">
      <div className="text-[10px] leading-tight text-ink-muted">{label}</div>
      <div className={`mt-1 font-mono text-sm font-semibold ${tone}`}>
        {value === null ? naLabel : `${value}/100`}
      </div>
    </div>
  );
}

function BulletList({
  items,
  emptyLabel,
  bulletClass = 'bg-brand',
}: {
  items: string[];
  emptyLabel: string;
  bulletClass?: string;
}) {
  if (!items || items.length === 0) {
    return <p className="text-xs text-ink-muted">{emptyLabel}</p>;
  }
  return (
    <ul className="space-y-1 text-xs text-ink-secondary">
      {items.map((item, i) => (
        <li key={`${i}-${item.slice(0, 24)}`} className="flex items-start gap-2">
          <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${bulletClass}`} />
          <span className="min-w-0 flex-1 break-words">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function RiskBar({ score, fillClass }: { score: number; fillClass: string }) {
  const safeScore = Math.max(0, Math.min(100, Math.round(score)));
  return (
    <svg
      viewBox="0 0 100 6"
      preserveAspectRatio="none"
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface"
      aria-hidden="true"
    >
      <rect x="0" y="0" width={safeScore} height="6" rx="3" className={fillClass} />
    </svg>
  );
}

export function OpportunityReportCard({
  report,
  isAr,
  onCompleteProfile,
}: OpportunityReportCardProps) {
  const [expanded, setExpanded] = useState(!report.needsClarification);
  const {
    classification,
    extractedProject,
    profileCompatibility,
    financialAnalysis,
    riskAssessment,
    scoring,
  } = report;

  const ns = isAr ? 'غير محدد' : 'Not specified';
  const na = isAr ? 'غير متاح' : 'N/A';
  const recTheme = getRecommendationTheme(scoring.recommendation);
  const RecIcon = recTheme.Icon;
  const overallRiskColor = getRiskColor(riskAssessment.overallRiskLevel);

  const profileStatus = profileCompatibility.profileStatus;
  const showProfileBanner = profileStatus !== 'complete';

  return (
    <div className="space-y-3 text-start">
      {/* 1. Classification Strip */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1 rounded-md border border-brand/35 bg-brand-soft px-2 py-0.5 font-medium text-brand">
          <Eye className="h-3 w-3 shrink-0" />
          <span>{formatCategoryLabel(classification.category, isAr)}</span>
        </span>
        {extractedProject.platformName && extractedProject.platformName !== ns && (
          <span className="inline-flex items-center gap-1 rounded-md border border-line bg-input px-2 py-0.5 text-ink">
            <Briefcase className="h-3 w-3 text-ink-muted shrink-0" />
            <span>{extractedProject.platformName}</span>
          </span>
        )}
        <span
          className={`rounded-md border px-2 py-0.5 ${
            classification.readability === 'clear'
              ? 'border-line bg-input text-ink-secondary'
              : classification.readability === 'partial'
                ? 'border-warning/40 bg-warning/10 text-warning'
                : 'border-fire/40 bg-fire/10 text-fire'
          }`}
        >
          {isAr ? 'الوضوح:' : 'Readability:'} {formatReadability(classification.readability, isAr)}
        </span>
        <span className="font-mono text-[10px] text-ink-muted">
          {Math.round(classification.confidence * 100)}%
        </span>
      </div>

      {/* 2. Clarification Request Banner */}
      {report.needsClarification && (
        <div className="rounded-lg border border-fire/40 bg-fire/10 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-fire" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs font-semibold text-ink">
                {isAr
                  ? 'الصورة غير واضحة أو ناقصة — يلزم توضيح قبل التقييم'
                  : 'Screenshot unreadable or incomplete — clarification required'}
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                {classification.summary || report.finalRecommendationSummary}
              </p>
            </div>
          </div>
          {report.clarificationQuestions.length > 0 && (
            <div className="border-t border-fire/25 pt-2">
              <div className="mb-1 text-[11px] font-medium text-ink">
                {isAr ? 'يرجى تزويدنا بالتالي:' : 'Please clarify or re-upload:'}
              </div>
              <BulletList
                items={report.clarificationQuestions}
                emptyLabel={ns}
                bulletClass="bg-fire"
              />
            </div>
          )}
        </div>
      )}

      {/* 3. Profile Missing / Incomplete / Unauthenticated Banner */}
      {showProfileBanner && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3">
          <div className="flex items-start gap-2 min-w-0">
            <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-semibold text-ink">
                {profileStatus === 'unauthenticated'
                  ? isAr
                    ? 'سجّل الدخول لربط التقييم بملفك المهني الحقيقي'
                    : 'Sign in to personalize evaluation with your real profile'
                  : profileStatus === 'missing'
                    ? isAr
                      ? 'لم يتم العثور على ملف مهني في Firebase'
                      : 'No professional profile found in Firebase'
                    : isAr
                      ? 'ملفك المهني غير مكتمل — النتائج مبدئية'
                      : 'Your professional profile is incomplete'}
              </div>
              <p className="text-[11px] text-ink-secondary leading-relaxed">
                {profileCompatibility.profileNotice ||
                  (isAr
                    ? 'لم يتم اختلاق أي مهارات أو خبرة افتراضية. أكمل ملفك المهني للحصول على تقييم توافق مخصص.'
                    : 'No default skills or experience were invented. Complete your profile for personalized compatibility scoring.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onCompleteProfile(profileStatus === 'unauthenticated' ? 'auth' : 'profile')
            }
            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-brand-contrast hover:bg-brand-hover transition-colors"
          >
            <span>
              {profileStatus === 'unauthenticated'
                ? isAr
                  ? 'تسجيل الدخول'
                  : 'Sign In'
                : isAr
                  ? 'استكمال الملف'
                  : 'Complete Profile'}
            </span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 4. Final Recommendation Header */}
      {!report.needsClarification && (
        <div className={`rounded-lg border ${recTheme.border} ${recTheme.bg} p-3 space-y-2`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <RecIcon className={`h-4 w-4 shrink-0 ${recTheme.text}`} />
              <div className="min-w-0">
                <div className="text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                  {isAr ? 'التوصية النهائية' : 'Final Recommendation'}
                </div>
                <div className={`text-sm font-bold ${recTheme.text}`}>
                  {isAr ? scoring.recommendationLocalized : scoring.recommendation}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="text-end">
                <div className="text-[10px] text-ink-muted">
                  {isAr ? 'جودة الفرصة' : 'Overall Quality'}
                </div>
                <div className="font-mono text-sm font-bold text-ink">
                  {scoring.overallOpportunityQuality === null
                    ? na
                    : `${scoring.overallOpportunityQuality}/100`}
                </div>
              </div>
              <div className="h-7 w-px bg-line" aria-hidden="true" />
              <div className="text-end">
                <div className="text-[10px] text-ink-muted">
                  {isAr ? 'مستوى المخاطر' : 'Risk Score'}
                </div>
                <div className={`font-mono text-sm font-bold ${overallRiskColor.text}`}>
                  {riskAssessment.overallRiskScore}/100
                </div>
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-ink">{report.finalRecommendationSummary}</p>

          <div className="flex items-start gap-1.5 rounded-md bg-input/70 px-2.5 py-1.5 text-[10px] leading-snug text-ink-muted">
            <Info className="mt-0.5 h-3 w-3 shrink-0 text-ink-muted" />
            <span>{scoring.winningProbabilityNote}</span>
          </div>
        </div>
      )}

      {/* 5. Separate Score Card Grid */}
      {!report.needsClarification && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <ScoreTile
            label={isAr ? 'التوافق المهني' : 'Profile Compatibility'}
            value={scoring.professionalCompatibility}
            naLabel={na}
          />
          <ScoreTile
            label={isAr ? 'توافق المهارات' : 'Skill Compatibility'}
            value={scoring.skillCompatibility}
            naLabel={na}
          />
          <ScoreTile
            label={isAr ? 'توافق الخبرة' : 'Experience Match'}
            value={scoring.experienceCompatibility}
            naLabel={na}
          />
          <ScoreTile
            label={isAr ? 'الجاذبية المالية' : 'Financial Attractiveness'}
            value={scoring.financialAttractiveness}
            naLabel={na}
          />
          <ScoreTile
            label={isAr ? 'واقعية الوقت' : 'Time Feasibility'}
            value={scoring.timeFeasibility}
            naLabel={na}
          />
          <ScoreTile
            label={isAr ? 'إجمالي المخاطر ↑' : 'Overall Risk ↑'}
            value={riskAssessment.overallRiskScore}
            naLabel={na}
            accent={
              riskAssessment.overallRiskLevel === 'low'
                ? 'brand'
                : riskAssessment.overallRiskLevel === 'moderate'
                  ? 'warning'
                  : 'fire'
            }
          />
        </div>
      )}

      {/* Toggle Full 11-Section Report */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-brand/40 transition-colors"
      >
        <span>
          {expanded
            ? isAr
              ? 'إخفاء تفاصيل التقرير الكامل (11 قسماً)'
              : 'Hide full 11-section decision report'
            : isAr
              ? 'عرض تفاصيل التقرير الكامل (11 قسماً)'
              : 'Show full 11-section decision report'}
        </span>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-ink-muted shrink-0" />
        ) : (
          <ChevronDown className="h-4 w-4 text-ink-muted shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="space-y-3">
          {/* Extracted Project Overview & Requirements */}
          <section className="rounded-lg border border-line bg-surface p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Target className="h-3.5 w-3.5 text-brand shrink-0" />
              <span>
                {isAr ? 'المشروع والمتطلبات المستخرجة' : 'Extracted Project & Requirements'}
              </span>
            </div>

            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-ink break-words">
                {extractedProject.title || ns}
              </h4>
              <p className="text-xs text-ink-secondary leading-relaxed break-words">
                {extractedProject.description || classification.summary || ns}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-md border border-line bg-input p-2.5 text-xs">
              <div>
                <div className="text-[10px] text-ink-muted">{isAr ? 'الميزانية' : 'Budget'}</div>
                <div className="font-medium text-ink break-words">
                  {extractedProject.budgetDisplay || ns}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-ink-muted">
                  {isAr ? 'نوع الدفع' : 'Payment Structure'}
                </div>
                <div className="font-medium text-ink capitalize">
                  {extractedProject.paymentStructure.replace(/_/g, ' ')}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-ink-muted">
                  {isAr ? 'الموعد النهائي' : 'Deadline'}
                </div>
                <div className="font-medium text-ink break-words">
                  {extractedProject.estimatedDeadline || ns}
                </div>
              </div>
            </div>

            {extractedProject.requiredTechnicalSkills.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-ink">
                  {isAr ? 'المهارات المطلوبة' : 'Required Skills'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {extractedProject.requiredTechnicalSkills.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-md border border-line bg-input px-2 py-0.5 text-[11px] text-ink-secondary"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-ink">
                  {isAr ? 'متطلبات العميل' : 'Client Requirements'}
                </div>
                <BulletList items={extractedProject.clientRequirements} emptyLabel={ns} />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-ink">
                  {isAr ? 'التسليمات المتوقعة' : 'Expected Deliverables'}
                </div>
                <BulletList items={extractedProject.expectedDeliverables} emptyLabel={ns} />
              </div>
            </div>

            {extractedProject.missingInformation.length > 0 && (
              <div className="rounded-md border border-warning/30 bg-warning/5 p-2.5 space-y-1">
                <div className="text-[11px] font-medium text-warning">
                  {isAr ? 'معلومات مفقودة أو غير ظاهرة' : 'Missing / Unspecified Information'}
                </div>
                <BulletList
                  items={extractedProject.missingInformation}
                  emptyLabel={ns}
                  bulletClass="bg-warning"
                />
              </div>
            )}
          </section>

          {/* Profile Compatibility, Gaps & Advantages */}
          <section className="rounded-lg border border-line bg-surface p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <UserCheck className="h-3.5 w-3.5 text-brand shrink-0" />
              <span>
                {isAr
                  ? 'المهارات المطابقة، الفجوات والمزايا التنافسية'
                  : 'Skill Match, Gaps & Competitive Edge'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-brand">
                  {isAr ? 'مهارات مطابقة' : 'Matching Skills'}
                </div>
                <BulletList
                  items={profileCompatibility.matchingSkills}
                  emptyLabel={ns}
                  bulletClass="bg-brand"
                />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-fire">
                  {isAr ? 'مهارات مفقودة' : 'Missing Skills'}
                </div>
                <BulletList
                  items={profileCompatibility.missingSkills}
                  emptyLabel={isAr ? 'لا توجد فجوات محددة' : 'None identified'}
                  bulletClass="bg-fire"
                />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-ink">
                  {isAr ? 'فجوات الخبرة' : 'Experience Gaps'}
                </div>
                <BulletList
                  items={profileCompatibility.experienceGaps}
                  emptyLabel={isAr ? 'لا توجد فجوات خبرة واضحة' : 'None identified'}
                  bulletClass="bg-warning"
                />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-ink">
                  {isAr ? 'متطلبات قد تتجاوز القدرات' : 'May Exceed Current Capabilities'}
                </div>
                <BulletList
                  items={profileCompatibility.mayExceedCapabilities}
                  emptyLabel={isAr ? 'غير مرصود' : 'None flagged'}
                  bulletClass="bg-fire"
                />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-brand">
                  {isAr ? 'مزاياك التنافسية' : 'Competitive Advantages'}
                </div>
                <BulletList
                  items={profileCompatibility.competitiveAdvantages}
                  emptyLabel={ns}
                  bulletClass="bg-brand"
                />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-ink">
                  {isAr ? 'نقاط الضعف والتحديات' : 'Weaknesses & Constraints'}
                </div>
                <BulletList
                  items={profileCompatibility.competitiveWeaknesses}
                  emptyLabel={ns}
                  bulletClass="bg-warning"
                />
              </div>
            </div>
          </section>

          {/* Financial Feasibility & Scenarios */}
          <section className="rounded-lg border border-line bg-surface p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <DollarSign className="h-3.5 w-3.5 text-brand shrink-0" />
              <span>
                {isAr
                  ? 'الجدوى المالية وتقديرات الربح والتكاليف'
                  : 'Financial Feasibility & Profit Scenarios'}
              </span>
            </div>

            {!financialAnalysis.hasSufficientBudgetData ? (
              <div className="rounded-md border border-warning/35 bg-warning/10 p-2.5 space-y-1 text-xs">
                <div className="font-semibold text-warning">
                  {isAr
                    ? 'لم تُحسب أرقام مالية — الميزانية غير متوفرة'
                    : 'No financial numbers generated — budget is missing'}
                </div>
                <p className="text-ink-secondary leading-relaxed">
                  {financialAnalysis.missingDataExplanation}
                </p>
              </div>
            ) : (
              financialAnalysis.conservativeScenario &&
              financialAnalysis.bestCaseScenario && (
                <div className="overflow-x-auto rounded-md border border-line bg-input">
                  <table className="w-full min-w-[340px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line bg-surface">
                        <th className="px-2.5 py-2 text-start font-semibold text-ink">
                          {isAr ? 'البند' : 'Metric'}
                        </th>
                        <th className="px-2.5 py-2 text-start font-semibold text-warning">
                          {financialAnalysis.conservativeScenario.label}
                        </th>
                        <th className="px-2.5 py-2 text-start font-semibold text-brand">
                          {financialAnalysis.bestCaseScenario.label}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line font-mono text-[11px]">
                      <tr>
                        <td className="px-2.5 py-1.5 font-sans text-ink-secondary">
                          {isAr ? 'الإيراد الإجمالي' : 'Gross Revenue'}
                        </td>
                        <td className="px-2.5 py-1.5 text-ink">
                          {formatMoney(financialAnalysis.conservativeScenario.revenueUsd, ns)}
                        </td>
                        <td className="px-2.5 py-1.5 text-ink">
                          {formatMoney(financialAnalysis.bestCaseScenario.revenueUsd, ns)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2.5 py-1.5 font-sans text-ink-secondary">
                          {isAr
                            ? `عمولة المنصة (${financialAnalysis.platformFeeRatePct}%)`
                            : `Platform Fee (${financialAnalysis.platformFeeRatePct}%)`}
                        </td>
                        <td className="px-2.5 py-1.5 text-fire">
                          -{formatMoney(financialAnalysis.conservativeScenario.platformFeeUsd, ns)}
                        </td>
                        <td className="px-2.5 py-1.5 text-fire">
                          -{formatMoney(financialAnalysis.bestCaseScenario.platformFeeUsd, ns)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2.5 py-1.5 font-sans text-ink-secondary">
                          {isAr ? 'تكاليف التنفيذ والمصاريف' : 'Execution & Expenses'}
                        </td>
                        <td className="px-2.5 py-1.5 text-ink-secondary">
                          -
                          {formatMoney(
                            financialAnalysis.conservativeScenario.executionCostsUsd +
                              financialAnalysis.conservativeScenario.additionalExpensesUsd,
                            ns,
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 text-ink-secondary">
                          -
                          {formatMoney(
                            financialAnalysis.bestCaseScenario.executionCostsUsd +
                              financialAnalysis.bestCaseScenario.additionalExpensesUsd,
                            ns,
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2.5 py-1.5 font-sans text-ink-secondary">
                          {isAr ? 'ساعات العمل' : 'Estimated Hours'}
                        </td>
                        <td className="px-2.5 py-1.5 text-ink">
                          {financialAnalysis.conservativeScenario.estimatedHours}h
                        </td>
                        <td className="px-2.5 py-1.5 text-ink">
                          {financialAnalysis.bestCaseScenario.estimatedHours}h
                        </td>
                      </tr>
                      <tr className="bg-surface/60">
                        <td className="px-2.5 py-2 font-sans font-semibold text-ink">
                          {isAr ? 'صافي الربح التقديري' : 'Est. Net Profit'}
                        </td>
                        <td
                          className={`px-2.5 py-2 font-semibold ${
                            financialAnalysis.conservativeScenario.netProfitUsd <= 0
                              ? 'text-fire'
                              : 'text-ink'
                          }`}
                        >
                          {formatMoney(financialAnalysis.conservativeScenario.netProfitUsd, ns)}
                        </td>
                        <td
                          className={`px-2.5 py-2 font-semibold ${
                            financialAnalysis.bestCaseScenario.netProfitUsd <= 0
                              ? 'text-fire'
                              : 'text-brand'
                          }`}
                        >
                          {formatMoney(financialAnalysis.bestCaseScenario.netProfitUsd, ns)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2.5 py-1.5 font-sans text-ink-secondary">
                          {isAr ? 'العائد الفعلي للساعة' : 'Effective Hourly'}
                        </td>
                        <td className="px-2.5 py-1.5 text-ink">
                          {formatMoney(
                            financialAnalysis.conservativeScenario.effectiveHourlyUsd,
                            ns,
                          )}
                          /hr
                        </td>
                        <td className="px-2.5 py-1.5 text-brand">
                          {formatMoney(financialAnalysis.bestCaseScenario.effectiveHourlyUsd, ns)}
                          /hr
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )
            )}

            <p className="text-[11px] text-ink-muted leading-snug">
              {financialAnalysis.platformFeeSourceNote}
            </p>
            {financialAnalysis.financialRisks.length > 0 && (
              <BulletList
                items={financialAnalysis.financialRisks}
                emptyLabel={ns}
                bulletClass="bg-warning"
              />
            )}
            <p className="text-[10px] text-ink-muted italic">{financialAnalysis.disclaimer}</p>
          </section>

          {/* 8-Category Risk Assessment Engine */}
          <section className="rounded-lg border border-line bg-surface p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <ShieldAlert className="h-3.5 w-3.5 text-fire shrink-0" />
                <span>
                  {isAr ? 'تقييم المخاطر (8 فئات)' : 'Risk Assessment (8 Categories)'}
                </span>
              </div>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${overallRiskColor.bg} ${overallRiskColor.text}`}
              >
                {riskAssessment.overallRiskScore}/100 · {riskAssessment.overallRiskLevel}
              </span>
            </div>
            <p className="text-[10px] text-ink-muted">{riskAssessment.methodologyNote}</p>

            <div className="space-y-2.5">
              {riskAssessment.items.map((item) => {
                const tone = getRiskColor(item.level);
                return (
                  <div key={item.category} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-ink">{item.label}</span>
                      <span className={`font-mono font-semibold ${tone.text}`}>
                        {item.score}/100
                      </span>
                    </div>
                    <RiskBar score={item.score} fillClass={tone.fill} />
                    <p className="text-[11px] text-ink-secondary leading-snug">{item.reason}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Time, Workload & Recommended Next Steps */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <section className="rounded-lg border border-line bg-surface p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Clock className="h-3.5 w-3.5 text-brand shrink-0" />
                <span>{isAr ? 'الوقت وحجم العمل' : 'Time & Workload'}</span>
              </div>
              <div className="font-mono text-xs text-ink">
                {financialAnalysis.estimatedWorkingHoursMin}–
                {financialAnalysis.estimatedWorkingHoursMax} {isAr ? 'ساعة' : 'hours'}
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                {profileCompatibility.timeAndWorkloadNotes}
              </p>
            </section>

            <section className="rounded-lg border border-line bg-surface p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <CheckCircle2 className="h-3.5 w-3.5 text-brand shrink-0" />
                <span>{isAr ? 'الخطوات العملية المقترحة' : 'Recommended Next Steps'}</span>
              </div>
              <BulletList
                items={report.recommendedNextSteps}
                emptyLabel={ns}
                bulletClass="bg-brand"
              />
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

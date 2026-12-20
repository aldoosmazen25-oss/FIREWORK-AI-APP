import type { ProfessionalProfileRecord } from './intelligence';

/**
 * Mandatory image classification categories executed BEFORE generating analysis.
 */
export type ImageClassificationCategory =
  | 'freelance_project_listing'
  | 'job_opportunity'
  | 'client_proposal_offer'
  | 'client_conversation'
  | 'project_requirements_document'
  | 'pricing_budget_screenshot'
  | 'portfolio_work_sample'
  | 'generic_image'
  | 'unrecognized_or_incomplete';

export const FREELANCE_OPPORTUNITY_CATEGORIES: ReadonlySet<ImageClassificationCategory> = new Set([
  'freelance_project_listing',
  'job_opportunity',
  'client_proposal_offer',
  'client_conversation',
  'project_requirements_document',
  'pricing_budget_screenshot',
]);

export type ReadabilityStatus = 'clear' | 'partial' | 'unreadable';

export interface ImageClassificationResult {
  category: ImageClassificationCategory;
  confidence: number; // 0..1
  platformDetected: string; // e.g., "Upwork", "Khamsat", "Mostaql", "Fiverr", or "Not specified"
  readability: ReadabilityStatus;
  summary: string;
  unreadableOrMissingNotes: string[];
  activateOpportunityWorkflow: boolean;
}

export interface ExtractedOpportunityProject {
  title: string;
  description: string;
  platformName: string;
  clientRequirements: string[];
  requiredTechnicalSkills: string[];
  requiredExperience: string;
  budgetDisplay: string;
  budgetMinUsd: number | null;
  budgetMaxUsd: number | null;
  budgetCurrency: string;
  paymentStructure: 'fixed' | 'hourly' | 'milestone' | 'not_specified';
  estimatedDeadline: string;
  expectedDeliverables: string[];
  clientExpectations: string[];
  additionalConditions: string[];
  missingInformation: string[];
  dataQualityNotes: string[];
}

export type ProfileStatus = 'complete' | 'incomplete' | 'missing' | 'unauthenticated';

export interface OpportunityWorkloadContext {
  activeEngagementsCount?: number;
  openTasksCount?: number;
}

export interface ProfileCompatibilityAssessment {
  profileStatus: ProfileStatus;
  profileNotice: string | null;
  matchingSkills: string[];
  missingSkills: string[];
  experienceGaps: string[];
  realisticallyFulfillable: string[];
  mayExceedCapabilities: string[];
  competitiveAdvantages: string[];
  competitiveWeaknesses: string[];
  timeAndWorkloadNotes: string;
}

export interface FinancialScenario {
  label: string;
  revenueUsd: number;
  platformFeeUsd: number;
  executionCostsUsd: number;
  additionalExpensesUsd: number;
  estimatedHours: number;
  netProfitUsd: number;
  effectiveHourlyUsd: number;
}

export interface OpportunityFinancialAnalysis {
  hasSufficientBudgetData: boolean;
  currency: string;
  platformFeeRatePct: number;
  platformFeeSourceNote: string;
  projectRevenueMinUsd: number | null;
  projectRevenueMaxUsd: number | null;
  estimatedExecutionCostsMinUsd: number | null;
  estimatedExecutionCostsMaxUsd: number | null;
  estimatedAdditionalExpensesUsd: number | null;
  estimatedWorkingHoursMin: number;
  estimatedWorkingHoursMax: number;
  estimatedNetProfitMinUsd: number | null;
  estimatedNetProfitMaxUsd: number | null;
  effectiveHourlyMinUsd: number | null;
  effectiveHourlyMaxUsd: number | null;
  conservativeScenario: FinancialScenario | null;
  bestCaseScenario: FinancialScenario | null;
  financialRisks: string[];
  missingDataExplanation: string | null;
  disclaimer: string;
}

export type RiskCategoryKey =
  | 'technical_complexity'
  | 'deadline_feasibility'
  | 'skill_mismatch'
  | 'budget_adequacy'
  | 'unclear_requirements'
  | 'scope_expansion_risk'
  | 'client_communication_risks'
  | 'payment_and_platform_risks';

export type RiskLevel = 'low' | 'moderate' | 'high' | 'critical';

export interface OpportunityRiskItem {
  category: RiskCategoryKey;
  label: string;
  score: number; // 0..100 (HIGHER = GREATER RISK)
  level: RiskLevel;
  reason: string;
}

export interface OpportunityRiskAssessment {
  overallRiskScore: number; // 0..100
  overallRiskLevel: RiskLevel;
  items: OpportunityRiskItem[];
  methodologyNote: string;
}

export type OpportunityRecommendationTier =
  | 'Highly Recommended'
  | 'Recommended'
  | 'Recommended With Conditions'
  | 'Not Recommended'
  | 'Profile Required';

export interface OpportunityScoreCard {
  professionalCompatibility: number | null; // null when profile missing/unauthenticated
  skillCompatibility: number | null;
  experienceCompatibility: number | null;
  financialAttractiveness: number | null; // null when budget missing
  timeFeasibility: number;
  overallOpportunityQuality: number | null;
  recommendation: OpportunityRecommendationTier;
  recommendationLocalized: string;
  winningProbabilityNote: string;
  scoreDisclaimer: string;
}

export interface OpportunityDecisionReport {
  classification: ImageClassificationResult;
  extractedProject: ExtractedOpportunityProject;
  profileCompatibility: ProfileCompatibilityAssessment;
  financialAnalysis: OpportunityFinancialAnalysis;
  riskAssessment: OpportunityRiskAssessment;
  scoring: OpportunityScoreCard;
  finalRecommendationSummary: string;
  recommendedNextSteps: string[];
  needsClarification: boolean;
  clarificationQuestions: string[];
  generatedAt: string;
  model: string;
  profileSnapshotUsed: {
    hasProfile: boolean;
    onboardingCompleted: boolean;
    skillsCount: number;
    experienceYears: number | null;
    portfolioCount: number;
    availability: string | null;
  };
}

export interface ProfileLoadStatus {
  exists: boolean;
  hasMeaningfulData: boolean;
  profile: ProfessionalProfileRecord | null;
}

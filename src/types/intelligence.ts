export type SkillProficiency = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export type ExperienceTier =
  | 'no_experience'
  | 'entry'
  | 'intermediate'
  | 'experienced'
  | 'senior'
  | 'expert';

export type ProjectSizePreference = 'small' | 'medium' | 'large' | 'any';
export type EngagementLengthPreference = 'short_term' | 'long_term' | 'both';
export type PricingModelPreference = 'hourly' | 'fixed' | 'both';

export interface ProfessionalSkillItem {
  id: string;
  name: string;
  proficiency: SkillProficiency;
  yearsOfExperience?: number | null;
  relatedTools: string[];
}

export interface ExperienceEntry {
  id: string;
  kind:
    | 'employment'
    | 'freelance'
    | 'personal'
    | 'educational'
    | 'practice'
    | 'open_source'
    | 'self_directed';
  title: string;
  organization: string;
  period: string;
  summary: string;
}

export interface CertificateItem {
  id: string;
  name: string;
  issuer: string;
  year: string;
  url?: string;
}

export interface PortfolioLinkItem {
  id: string;
  title: string;
  url: string;
  description: string;
  category: string;
  year: string;
}

export interface OfferedServiceItem {
  id: string;
  name: string;
  description: string;
  associatedSkills: string[];
  tools: string[];
  typicalProjectType: string;
  estimatedDeliveryTime: string;
  pricingPreference: PricingModelPreference;
  startingRate?: number | null;
}

export interface WorkPreferencesData {
  preferredCategories: string[];
  preferredProjectSize: ProjectSizePreference;
  engagementLength: EngagementLengthPreference;
  pricingModel: PricingModelPreference;
  workingLanguages: string[];
  availability: 'available' | 'busy' | 'offline';
  preferredClientTypes: string[];
  minimumBudgetUsd?: number | null;
}

export interface PersonalInfoData {
  fullName: string;
  displayName: string;
  photoUrl: string | null;
  country: string;
  preferredLanguage: 'en' | 'ar';
  headline: string;
  bio: string;
}

export interface ExperienceData {
  level: ExperienceTier;
  yearsOfExperience: number;
  entries: ExperienceEntry[];
  previousClients: string[];
  portfolioLinks: PortfolioLinkItem[];
  certificates: CertificateItem[];
}

export interface AiProfileAssessment {
  generatedAt: string;
  model: string;
  disclaimer: string;
  mainSpecialization: string;
  secondarySpecializations: string[];
  strongestSkills: string[];
  supportingSkills: string[];
  currentExperienceLevel: string;
  reasonableServices: string[];
  potentialSkillGaps: string[];
  suitableProjectCategories: string[];
  recommendedSkillsToDevelop: string[];
  developmentDirection: string;
  verifiedFactsSummary: string[];
  aiInferencesSummary: string[];
}

export interface ProfessionalProfileRecord {
  uid: string;
  personalInfo: PersonalInfoData;
  specializations: string[];
  customSpecializations: string[];
  skills: ProfessionalSkillItem[];
  skillsToLearn: string[];
  experience: ExperienceData;
  services: OfferedServiceItem[];
  workPreferences: WorkPreferencesData;
  onboardingStep: number;
  onboardingCompleted: boolean;
  aiAssessment: AiProfileAssessment | null;
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* AI PROJECT INTELLIGENCE                                                    */
/* -------------------------------------------------------------------------- */

export type ProjectInputMethod = 'screenshot' | 'url' | 'manual';

export interface ExtractedProjectData {
  title: string;
  category: string;
  description: string;
  requiredTechnicalSkills: string[];
  requiredProfessionalSkills: string[];
  requiredTools: string[];
  experienceRequirements: string;
  complexity: 'low' | 'medium' | 'high' | 'very_high';
  estimatedWorkloadHint: string;
  deliveryTime: string;
  budgetDisplay: string;
  budgetMinUsd: number | null;
  budgetMaxUsd: number | null;
  paymentStructure: 'fixed' | 'hourly' | 'milestone' | 'unspecified';
  clientExpectations: string[];
  requiredDeliverables: string[];
  communicationRequirements: string[];
  restrictions: string[];
  missingInformation: string[];
  statedFacts: string[];
  aiInferredItems: string[];
  sourcePlatform: string;
  retrievalStatus: 'extracted' | 'partial' | 'blocked' | 'manual';
  retrievalNote?: string;
}

export interface ScoringDimensionWeights {
  skills: number;
  experience: number;
  technicalReadiness: number;
  serviceCompatibility: number;
  timelineFeasibility: number;
  budgetSuitability: number;
}

export interface DimensionScoreItem {
  key: keyof ScoringDimensionWeights;
  label: string;
  score: number; // 0-100
  weight: number; // 0-100 sum 100
  weightedContribution: number;
  rationale: string;
}

export type SuitabilityTier =
  | 'Highly Suitable'
  | 'Suitable'
  | 'Suitable With Preparation'
  | 'Low Compatibility'
  | 'Not Recommended';

export interface ProjectRiskItem {
  title: string;
  severity: 'low' | 'medium' | 'high';
  basis: 'confirmed' | 'potential';
  explanation: string;
  mitigation: string;
}

export interface WorkloadStage {
  stage: string;
  minHours: number;
  maxHours: number;
  tasks: string[];
}

export interface WorkloadEstimate {
  minTotalHours: number;
  maxTotalHours: number;
  preparationMinHours: number;
  preparationMaxHours: number;
  estimatedDurationRange: string;
  complexityLevel: 'low' | 'medium' | 'high' | 'very_high';
  potentialDelays: string[];
  assumptions: string[];
  stages: WorkloadStage[];
}

export interface ProjectMatchingDetails {
  matchingSkills: string[];
  partiallyMatchingSkills: string[];
  missingSkills: string[];
  experienceGaps: string[];
  technicalLimitations: string[];
  preparationRequirements: string[];
  compatibleServices: string[];
}

export interface ProjectEvaluationResult {
  overallScore: number;
  suitabilityTier: SuitabilityTier;
  scoreDisclaimer: string;
  dimensions: DimensionScoreItem[];
  scoreReasons: string[];
  matching: ProjectMatchingDetails;
  strengths: string[];
  weaknesses: string[];
  risks: ProjectRiskItem[];
  workload: WorkloadEstimate;
  budgetAssessment: {
    status: 'underfunded' | 'fair' | 'strong' | 'unspecified';
    summary: string;
    impliedHourlyMinUsd: number | null;
    impliedHourlyMaxUsd: number | null;
  };
  suggestedPricingStrategy: 'competitive' | 'market' | 'premium';
  recommendedAction: 'apply' | 'prepare' | 'negotiate' | 'avoid';
  finalRecommendationSummary: string;
  nextSteps: string[];
  model: string;
  evaluatedAt: string;
}

export interface SavedProjectAnalysisRecord {
  id: string;
  userUid: string;
  inputMethod: ProjectInputMethod;
  sourceUrls: string[];
  sourceFileNames: string[];
  extracted: ExtractedProjectData;
  evaluation: ProjectEvaluationResult;
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* SMART PRICING CALCULATOR                                                   */
/* -------------------------------------------------------------------------- */

export type SupportedCurrency = 'USD' | 'EUR' | 'GBP' | 'SAR' | 'AED' | 'EGP' | 'JOD';

export type PricingStrategyKey = 'competitive' | 'market' | 'premium';

export interface SmartPricingInputs {
  sourceType: 'manual' | 'profile_service' | 'analyzed_project';
  linkedAnalysisId?: string | null;
  linkedServiceId?: string | null;
  title: string;
  serviceCategory: string;
  scopeSummary: string;
  deliverables: string[];
  estimatedHours: number;
  complexity: 'low' | 'medium' | 'high' | 'very_high';
  experienceLevel: ExperienceTier;
  skills: string[];
  deadlineUrgency: 'flexible' | 'standard' | 'urgent';
  additionalExpensesUsd: number;
  pricingModel: 'fixed' | 'hourly';
  targetMarket: string;
  platformFeePercent: number;
  platformFeeSource: 'user_entered' | 'none';
  minimumAcceptableHourlyUsd: number;
  currency: SupportedCurrency;
  exchangeRateToUsd: number | null; // 1 USD = X currency
}

export interface PricingStrategyResult {
  key: PricingStrategyKey;
  label: string;
  suggestedHourlyUsd: number;
  laborCostUsd: number;
  totalProjectPriceUsd: number;
  platformFeeUsd: number;
  netEarningsUsd: number;
  belowCostRecoveryWarning: boolean;
  supportedByQualifications: boolean;
  qualificationNote: string;
  marketDataStatus: 'ai_estimate' | 'verified_user_input';
  advantages: string[];
  disadvantages: string[];
  rationale: string;
}

export interface PricingCalculationOutput {
  minimumAcceptablePriceUsd: number;
  expensesUsd: number;
  platformFeePercent: number;
  strategies: PricingStrategyResult[];
  formulasUsed: string[];
  disclaimer: string;
}

export interface SavedPricingCalculationRecord {
  id: string;
  userUid: string;
  linkedAnalysisId: string | null;
  linkedServiceId: string | null;
  inputs: SmartPricingInputs;
  output: PricingCalculationOutput;
  aiExplanation: {
    marketContextNote: string;
    factorBreakdown: string[];
    strategyAdvice: string;
    model: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface PricingTransferPayload {
  linkedAnalysisId?: string | null;
  linkedServiceId?: string | null;
  title: string;
  serviceCategory: string;
  scopeSummary: string;
  deliverables: string[];
  estimatedHours: number;
  complexity: 'low' | 'medium' | 'high' | 'very_high';
  skills: string[];
  suggestedStrategy?: PricingStrategyKey;
  pricingModel?: 'fixed' | 'hourly';
}

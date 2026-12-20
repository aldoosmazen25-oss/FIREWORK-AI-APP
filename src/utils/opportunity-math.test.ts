import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProfessionalProfileRecord } from '../types/intelligence.ts';
import type { ExtractedOpportunityProject, OpportunityDecisionReport } from '../types/opportunity.ts';
import {
  buildRiskAssessment,
  calculateOpportunityFinancials,
  computeOpportunityScoreCard,
  estimatePlatformFeePct,
  evaluateProfileStatus,
  formatOpportunityReportMarkdown,
  isOpportunityCategory,
} from './opportunity-math.ts';

function makeExtractedProject(overrides: Partial<ExtractedOpportunityProject> = {}): ExtractedOpportunityProject {
  return {
    title: 'React & Firebase SaaS Dashboard',
    description: 'Build an analytics dashboard with auth and real-time charts.',
    platformName: 'Upwork',
    clientRequirements: ['Responsive UI', 'Firebase Auth', 'Firestore CRUD'],
    requiredTechnicalSkills: ['React', 'TypeScript', 'Firebase'],
    requiredExperience: '3+ years full-stack web',
    budgetDisplay: '$1,000 - $1,500',
    budgetMinUsd: 1000,
    budgetMaxUsd: 1500,
    budgetCurrency: 'USD',
    paymentStructure: 'fixed',
    estimatedDeadline: '2 weeks',
    expectedDeliverables: ['Source code', 'Deployment guide'],
    clientExpectations: ['Daily updates'],
    additionalConditions: [],
    missingInformation: [],
    dataQualityNotes: [],
    ...overrides,
  };
}

function makeCompleteProfile(): ProfessionalProfileRecord {
  const now = new Date().toISOString();
  return {
    uid: 'user-real-123',
    personalInfo: {
      fullName: 'Sara Mansour',
      displayName: 'Sara M.',
      photoUrl: null,
      country: 'Jordan',
      preferredLanguage: 'en',
      headline: 'Senior React & TypeScript Engineer',
      bio: 'Specialized in Firebase SaaS apps and dashboards.',
    },
    specializations: ['web_development'],
    customSpecializations: [],
    skills: [
      { id: 's1', name: 'React', proficiency: 'expert', yearsOfExperience: 5, relatedTools: ['Vite'] },
      { id: 's2', name: 'TypeScript', proficiency: 'expert', yearsOfExperience: 4, relatedTools: ['Node.js'] },
      { id: 's3', name: 'Firebase', proficiency: 'advanced', yearsOfExperience: 3, relatedTools: ['Firestore'] },
    ],
    skillsToLearn: [],
    experience: {
      level: 'senior',
      yearsOfExperience: 5,
      entries: [
        {
          id: 'e1',
          kind: 'employment',
          title: 'Senior Frontend Developer',
          organization: 'Acme Studio',
          period: '2022 - Present',
          summary: 'Shipped 8 Firebase SaaS dashboards.',
        },
      ],
      previousClients: ['Acme Studio'],
      portfolioLinks: [
        {
          id: 'p1',
          title: 'SaaS Portal',
          url: 'https://example.com/portal',
          description: 'Analytics dashboard built with React and Firebase.',
          category: 'web_development',
          year: '2025',
        },
      ],
      certificates: [],
    },
    services: [
      {
        id: 'sv1',
        name: 'Dashboard Build',
        description: 'Custom analytics dashboard delivery.',
        associatedSkills: ['React', 'TypeScript', 'Firebase'],
        tools: ['Vite', 'Tailwind CSS'],
        typicalProjectType: 'SaaS Dashboard',
        estimatedDeliveryTime: '10 days',
        pricingPreference: 'fixed',
        startingRate: 800,
      },
    ],
    workPreferences: {
      preferredCategories: ['web_development'],
      preferredProjectSize: 'medium',
      engagementLength: 'both',
      pricingModel: 'both',
      workingLanguages: ['en', 'ar'],
      availability: 'available',
      preferredClientTypes: ['startups'],
      minimumBudgetUsd: 500,
    },
    onboardingStep: 7,
    onboardingCompleted: true,
    aiAssessment: null,
    createdAt: now,
    updatedAt: now,
  };
}

test('Acceptance C: mandatory classification routes only freelance opportunity categories', () => {
  const positive = [
    'freelance_project_listing',
    'job_opportunity',
    'client_proposal_offer',
    'client_conversation',
    'project_requirements_document',
    'pricing_budget_screenshot',
  ] as const;
  for (const cat of positive) {
    assert.equal(isOpportunityCategory(cat), true, `Expected ${cat} to trigger opportunity workflow`);
  }

  const negative = ['portfolio_work_sample', 'generic_image', 'unrecognized_or_incomplete'] as const;
  for (const cat of negative) {
    assert.equal(isOpportunityCategory(cat), false, `Expected ${cat} NOT to trigger opportunity workflow`);
  }
});

test('Acceptance A & B: deterministic platform fees for Upwork, Mostaql, Khamsat, Fiverr, and unknown', () => {
  assert.equal(estimatePlatformFeePct('Upwork').pct, 10);
  assert.equal(estimatePlatformFeePct('أبوورك').pct, 10);
  assert.equal(estimatePlatformFeePct('Mostaql').pct, 15);
  assert.equal(estimatePlatformFeePct('مستقل').pct, 15);
  assert.equal(estimatePlatformFeePct('Khamsat').pct, 20);
  assert.equal(estimatePlatformFeePct('خمسات').pct, 20);
  assert.equal(estimatePlatformFeePct('Fiverr').pct, 20);
  assert.equal(estimatePlatformFeePct('Not specified').pct, 0);
});

test('Acceptance A: Upwork fixed project calculates conservative and best-case profit scenarios', () => {
  const extracted = makeExtractedProject({ platformName: 'Upwork', budgetMinUsd: 1000, budgetMaxUsd: 1500 });
  const fin = calculateOpportunityFinancials({
    extracted,
    estimatedHoursMin: 20,
    estimatedHoursMax: 30,
    language: 'en',
    profile: makeCompleteProfile(),
  });

  assert.equal(fin.hasSufficientBudgetData, true);
  assert.equal(fin.platformFeeRatePct, 10);
  assert.equal(fin.conservativeScenario?.revenueUsd, 1000);
  assert.equal(fin.conservativeScenario?.platformFeeUsd, 100);
  assert.equal(fin.conservativeScenario?.netProfitUsd, 900);
  assert.equal(fin.conservativeScenario?.effectiveHourlyUsd, 30);

  assert.equal(fin.bestCaseScenario?.revenueUsd, 1500);
  assert.equal(fin.bestCaseScenario?.platformFeeUsd, 150);
  assert.equal(fin.bestCaseScenario?.netProfitUsd, 1350);
  assert.equal(fin.bestCaseScenario?.effectiveHourlyUsd, 67.5);
});

test('Acceptance B: Khamsat hourly project applies 20% fee and multiplies rate by hour bounds', () => {
  const extracted = makeExtractedProject({
    platformName: 'خمسات',
    paymentStructure: 'hourly',
    budgetMinUsd: 25,
    budgetMaxUsd: 40,
  });
  const fin = calculateOpportunityFinancials({
    extracted,
    estimatedHoursMin: 10,
    estimatedHoursMax: 20,
    language: 'ar',
  });

  assert.equal(fin.platformFeeRatePct, 20);
  assert.equal(fin.conservativeScenario?.revenueUsd, 250);
  assert.equal(fin.conservativeScenario?.platformFeeUsd, 50);
  assert.equal(fin.conservativeScenario?.netProfitUsd, 200);
  assert.equal(fin.bestCaseScenario?.revenueUsd, 800);
  assert.equal(fin.bestCaseScenario?.platformFeeUsd, 160);
  assert.equal(fin.bestCaseScenario?.netProfitUsd, 640);
});

test('Acceptance D: missing budget strictly prevents fabricated revenue, costs, or profit', () => {
  const extracted = makeExtractedProject({
    budgetDisplay: 'Not specified',
    budgetMinUsd: null,
    budgetMaxUsd: null,
    paymentStructure: 'not_specified',
  });
  const fin = calculateOpportunityFinancials({
    extracted,
    estimatedHoursMin: 12,
    estimatedHoursMax: 20,
    language: 'en',
  });

  assert.equal(fin.hasSufficientBudgetData, false);
  assert.equal(fin.projectRevenueMinUsd, null);
  assert.equal(fin.projectRevenueMaxUsd, null);
  assert.equal(fin.estimatedExecutionCostsMinUsd, null);
  assert.equal(fin.estimatedNetProfitMinUsd, null);
  assert.equal(fin.effectiveHourlyMinUsd, null);
  assert.equal(fin.conservativeScenario, null);
  assert.equal(fin.bestCaseScenario, null);
  assert.ok(fin.missingDataExplanation && fin.missingDataExplanation.length > 10);

  const score = computeOpportunityScoreCard({
    profileStatus: 'complete',
    hasSufficientBudgetData: false,
    skillCompatibility: 85,
    experienceCompatibility: 80,
    professionalCompatibility: 82,
    financialAttractiveness: 95, // must be nulled out when budget missing!
    timeFeasibility: 80,
    overallRiskScore: 30,
    language: 'en',
  });
  assert.equal(score.financialAttractiveness, null);
});

test('Acceptance E & F: profile status detection and Profile Required enforcement', () => {
  assert.equal(evaluateProfileStatus(null, false), 'unauthenticated');
  assert.equal(evaluateProfileStatus(null, true), 'missing');

  const complete = makeCompleteProfile();
  assert.equal(evaluateProfileStatus(complete, true), 'complete');

  const emptyProfile: ProfessionalProfileRecord = {
    ...complete,
    personalInfo: { ...complete.personalInfo, headline: '', bio: '' },
    specializations: [],
    customSpecializations: [],
    skills: [],
    services: [],
    experience: { ...complete.experience, entries: [] },
    onboardingCompleted: false,
  };
  assert.equal(evaluateProfileStatus(emptyProfile, true), 'missing');

  const headlineOnly: ProfessionalProfileRecord = {
    ...emptyProfile,
    personalInfo: { ...emptyProfile.personalInfo, headline: 'Freelancer' },
  };
  assert.equal(evaluateProfileStatus(headlineOnly, true), 'incomplete');

  const noProfileScore = computeOpportunityScoreCard({
    profileStatus: 'missing',
    hasSufficientBudgetData: true,
    skillCompatibility: 90,
    experienceCompatibility: 90,
    professionalCompatibility: 90,
    financialAttractiveness: 85,
    timeFeasibility: 75,
    overallRiskScore: 35,
    language: 'en',
  });
  assert.equal(noProfileScore.recommendation, 'Profile Required');
  assert.equal(noProfileScore.professionalCompatibility, null);
  assert.equal(noProfileScore.skillCompatibility, null);
  assert.equal(noProfileScore.experienceCompatibility, null);
  assert.equal(noProfileScore.overallOpportunityQuality, null);

  const goodScore = computeOpportunityScoreCard({
    profileStatus: 'complete',
    hasSufficientBudgetData: true,
    skillCompatibility: 92,
    experienceCompatibility: 88,
    professionalCompatibility: 90,
    financialAttractiveness: 82,
    timeFeasibility: 85,
    overallRiskScore: 28,
    language: 'en',
  });
  assert.equal(goodScore.recommendation, 'Highly Recommended');
  assert.ok(typeof goodScore.overallOpportunityQuality === 'number' && goodScore.overallOpportunityQuality >= 78);
});

test('Acceptance G: 8-category risk engine clamps 0-100 and flags missing budget & unclear specs', () => {
  const assessment = buildRiskAssessment({
    rawRisks: [
      { category: 'technical_complexity', score: 150, reason: 'Extreme scale' },
      { category: 'skill_mismatch', score: -20, reason: 'Direct match' },
    ],
    language: 'en',
    hasBudget: false,
    missingInfoCount: 4,
  });

  assert.equal(assessment.items.length, 8);
  const byKey = Object.fromEntries(assessment.items.map((i) => [i.category, i]));
  assert.equal(byKey.technical_complexity.score, 100);
  assert.equal(byKey.technical_complexity.level, 'critical');
  assert.equal(byKey.skill_mismatch.score, 0);
  assert.equal(byKey.skill_mismatch.level, 'low');
  assert.equal(byKey.budget_adequacy.score, 65);
  assert.ok(byKey.unclear_requirements.score >= 55);
  assert.ok(assessment.overallRiskScore >= 0 && assessment.overallRiskScore <= 100);
});

test('Acceptance H: Markdown report contains all 11 sections and winning-probability disclaimer', () => {
  const extracted = makeExtractedProject();
  const fin = calculateOpportunityFinancials({
    extracted,
    estimatedHoursMin: 20,
    estimatedHoursMax: 30,
    language: 'en',
  });
  const risk = buildRiskAssessment({
    rawRisks: [],
    language: 'en',
    hasBudget: true,
    missingInfoCount: 0,
  });
  const scoring = computeOpportunityScoreCard({
    profileStatus: 'complete',
    hasSufficientBudgetData: true,
    skillCompatibility: 85,
    experienceCompatibility: 80,
    professionalCompatibility: 84,
    financialAttractiveness: 78,
    timeFeasibility: 80,
    overallRiskScore: risk.overallRiskScore,
    language: 'en',
  });

  const report: OpportunityDecisionReport = {
    classification: {
      category: 'freelance_project_listing',
      confidence: 0.96,
      platformDetected: 'Upwork',
      readability: 'clear',
      summary: 'Upwork React/Firebase project.',
      unreadableOrMissingNotes: [],
      activateOpportunityWorkflow: true,
    },
    extractedProject: extracted,
    profileCompatibility: {
      profileStatus: 'complete',
      profileNotice: null,
      matchingSkills: ['React', 'TypeScript', 'Firebase'],
      missingSkills: [],
      experienceGaps: [],
      realisticallyFulfillable: ['Responsive UI', 'Firebase Auth'],
      mayExceedCapabilities: [],
      competitiveAdvantages: ['5 years React experience'],
      competitiveWeaknesses: [],
      timeAndWorkloadNotes: 'Manageable within 2 weeks.',
    },
    financialAnalysis: fin,
    riskAssessment: risk,
    scoring,
    finalRecommendationSummary: 'Strong match with clear scope.',
    recommendedNextSteps: ['Send tailored proposal highlighting SaaS dashboards.'],
    needsClarification: false,
    clarificationQuestions: [],
    generatedAt: new Date().toISOString(),
    model: 'gemini-helium',
    profileSnapshotUsed: {
      hasProfile: true,
      onboardingCompleted: true,
      skillsCount: 3,
      experienceYears: 5,
      portfolioCount: 1,
      availability: 'available',
    },
  };

  const mdEn = formatOpportunityReportMarkdown(report, 'en');
  for (let i = 1; i <= 11; i += 1) {
    assert.ok(mdEn.includes(`## ${i}. `), `English report missing section ${i}`);
  }
  assert.match(mdEn, /Winning probability is NOT calculated/i);

  const scoringAr = computeOpportunityScoreCard({
    profileStatus: 'complete',
    hasSufficientBudgetData: true,
    skillCompatibility: 85,
    experienceCompatibility: 80,
    professionalCompatibility: 84,
    financialAttractiveness: 78,
    timeFeasibility: 80,
    overallRiskScore: risk.overallRiskScore,
    language: 'ar',
  });
  const mdAr = formatOpportunityReportMarkdown({ ...report, scoring: scoringAr }, 'ar');
  for (let i = 1; i <= 11; i += 1) {
    assert.ok(mdAr.includes(`## ${i}. `), `Arabic report missing section ${i}`);
  }
  assert.match(mdAr, /لا تُحسب نسبة الفوز/);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  calculateSmartPricing,
  classifySuitabilityScore,
  computeWeightedSuitabilityScore,
  createEmptyProfessionalProfile,
  DEFAULT_SCORING_WEIGHTS,
  formatCurrencyAmount,
  mapExperienceTierToLegacy,
  validateOnboardingStep,
} from './intelligence';
import type { SmartPricingInputs } from '../types/intelligence';

test('validateOnboardingStep validates steps 1 through 6 and permits beginners with 0 years', () => {
  const profile = createEmptyProfessionalProfile({ uid: 'user_1' });

  // Step 1: fullName + country required
  assert.ok(validateOnboardingStep(1, profile, 'en'));
  profile.personalInfo.fullName = 'Mazen Al-Doos';
  assert.ok(validateOnboardingStep(1, profile, 'en'));
  profile.personalInfo.country = 'Jordan';
  assert.equal(validateOnboardingStep(1, profile, 'en'), null);

  // Step 2: specialization or custom specialization required
  assert.ok(validateOnboardingStep(2, profile, 'en'));
  profile.specializations = ['web-development'];
  assert.equal(validateOnboardingStep(2, profile, 'en'), null);

  // Step 3: at least one skill required
  assert.ok(validateOnboardingStep(3, profile, 'en'));
  profile.skills = [
    { id: 's1', name: 'TypeScript', proficiency: 'intermediate', yearsOfExperience: 2, relatedTools: ['Vite'] },
  ];
  assert.equal(validateOnboardingStep(3, profile, 'en'), null);

  // Step 4: beginner with 0 years is allowed; negative rejected
  profile.experience.level = 'no_experience';
  profile.experience.yearsOfExperience = 0;
  assert.equal(validateOnboardingStep(4, profile, 'en'), null);
  profile.experience.yearsOfExperience = -1;
  assert.ok(validateOnboardingStep(4, profile, 'en'));
  profile.experience.yearsOfExperience = 0;

  // Step 5: at least one service with >=10 char description
  assert.ok(validateOnboardingStep(5, profile, 'en'));
  profile.services = [
    {
      id: 'srv1',
      name: 'Landing Page',
      description: 'Short',
      associatedSkills: ['React'],
      tools: ['Vite'],
      typicalProjectType: 'Marketing Site',
      estimatedDeliveryTime: '5 days',
      pricingPreference: 'fixed',
      startingRate: 300,
    },
  ];
  assert.ok(validateOnboardingStep(5, profile, 'en'));
  profile.services[0].description = 'Design and build a fast responsive React landing page.';
  assert.equal(validateOnboardingStep(5, profile, 'en'), null);

  // Step 6: negative minimum budget rejected
  profile.workPreferences.minimumBudgetUsd = -50;
  assert.ok(validateOnboardingStep(6, profile, 'en'));
  profile.workPreferences.minimumBudgetUsd = 200;
  assert.equal(validateOnboardingStep(6, profile, 'en'), null);

  // Arabic error message support
  const emptyAr = createEmptyProfessionalProfile({ uid: 'user_ar', preferredLanguage: 'ar' });
  const errAr = validateOnboardingStep(1, emptyAr, 'ar');
  assert.ok(errAr && /[\u0600-\u06FF]/.test(errAr));
});

test('classifySuitabilityScore covers all five tiers', () => {
  assert.equal(classifySuitabilityScore(95), 'Highly Suitable');
  assert.equal(classifySuitabilityScore(82), 'Highly Suitable');
  assert.equal(classifySuitabilityScore(70), 'Suitable');
  assert.equal(classifySuitabilityScore(55), 'Suitable With Preparation');
  assert.equal(classifySuitabilityScore(35), 'Low Compatibility');
  assert.equal(classifySuitabilityScore(15), 'Not Recommended');
});

test('computeWeightedSuitabilityScore clamps scores and respects custom weights', () => {
  const result = computeWeightedSuitabilityScore(
    {
      skills: { score: 120, rationale: 'Strong match' },
      experience: { score: 80, rationale: 'Good experience' },
      technicalReadiness: { score: 75, rationale: 'Ready' },
      serviceCompatibility: { score: 90, rationale: 'Aligned' },
      timelineFeasibility: { score: 60, rationale: 'Tight' },
      budgetSuitability: { score: -10, rationale: 'Too low' },
    },
    DEFAULT_SCORING_WEIGHTS,
  );

  assert.equal(result.dimensions.find((d) => d.key === 'skills')?.score, 100);
  assert.equal(result.dimensions.find((d) => d.key === 'budgetSuitability')?.score, 0);
  // 100*0.3 + 80*0.15 + 75*0.2 + 90*0.15 + 60*0.1 + 0*0.1 = 30 + 12 + 15 + 13.5 + 6 + 0 = 76.5 -> 77
  assert.equal(result.overallScore, 77);
  assert.equal(result.suitabilityTier, 'Suitable');

  const skillHeavy = computeWeightedSuitabilityScore(
    {
      skills: { score: 100, rationale: 'Perfect' },
      experience: { score: 0, rationale: 'None' },
      technicalReadiness: { score: 0, rationale: 'None' },
      serviceCompatibility: { score: 0, rationale: 'None' },
      timelineFeasibility: { score: 0, rationale: 'None' },
      budgetSuitability: { score: 0, rationale: 'None' },
    },
    {
      skills: 100,
      experience: 0,
      technicalReadiness: 0,
      serviceCompatibility: 0,
      timelineFeasibility: 0,
      budgetSuitability: 0,
    },
  );
  assert.equal(skillHeavy.overallScore, 100);
  assert.equal(skillHeavy.suitabilityTier, 'Highly Suitable');
});

test('calculateSmartPricing computes exact formulas, fee opt-in, cost-recovery warnings, and qualification gating', () => {
  const baseInputs: SmartPricingInputs = {
    sourceType: 'manual',
    title: 'Web App MVP',
    serviceCategory: 'Web Development',
    scopeSummary: 'Build a React and TypeScript web application MVP.',
    deliverables: ['Responsive frontend', 'API integration'],
    estimatedHours: 20,
    complexity: 'low',
    experienceLevel: 'no_experience',
    skills: ['React', 'TypeScript'],
    deadlineUrgency: 'standard',
    additionalExpensesUsd: 100,
    pricingModel: 'fixed',
    targetMarket: 'Startups',
    platformFeePercent: 10,
    platformFeeSource: 'none',
    minimumAcceptableHourlyUsd: 20,
    currency: 'USD',
    exchangeRateToUsd: null,
  };

  // When platformFeeSource is 'none', fee must NOT be silently applied
  const noFeeOut = calculateSmartPricing(baseInputs);
  assert.equal(noFeeOut.platformFeePercent, 0);
  const [comp, market, premium] = noFeeOut.strategies;
  assert.ok(comp.suggestedHourlyUsd < market.suggestedHourlyUsd);
  assert.ok(market.suggestedHourlyUsd < premium.suggestedHourlyUsd);
  assert.equal(market.platformFeeUsd, 0);
  assert.equal(market.laborCostUsd, Number((20 * market.suggestedHourlyUsd).toFixed(2)));
  assert.equal(market.totalProjectPriceUsd, Number((market.laborCostUsd + 100).toFixed(2)));
  assert.equal(market.netEarningsUsd, market.laborCostUsd);
  // no_experience (15) * low (0.9) = 13.5/hr < 20/hr floor -> warning MUST trigger
  assert.equal(market.belowCostRecoveryWarning, true);
  // no_experience + low complexity -> premium NOT supported by qualifications
  assert.equal(premium.supportedByQualifications, false);

  // With explicit user_entered 10% platform fee and senior experience
  const seniorOut = calculateSmartPricing({
    ...baseInputs,
    experienceLevel: 'senior',
    complexity: 'high',
    platformFeePercent: 10,
    platformFeeSource: 'user_entered',
  });
  assert.equal(seniorOut.platformFeePercent, 10);
  const seniorMarket = seniorOut.strategies[1];
  const seniorPremium = seniorOut.strategies[2];
  assert.equal(
    seniorMarket.platformFeeUsd,
    Number(((seniorMarket.totalProjectPriceUsd * 10) / 100).toFixed(2)),
  );
  assert.equal(
    seniorMarket.netEarningsUsd,
    Number((seniorMarket.totalProjectPriceUsd - seniorMarket.platformFeeUsd - 100).toFixed(2)),
  );
  assert.equal(seniorMarket.belowCostRecoveryWarning, false);
  assert.equal(seniorPremium.supportedByQualifications, true);
});

test('formatCurrencyAmount converts with explicit FX rate and safely falls back to USD when unavailable', () => {
  assert.equal(formatCurrencyAmount(100, 'USD', null), '$100');
  assert.equal(formatCurrencyAmount(100, 'EUR', null), '$100');
  assert.equal(formatCurrencyAmount(100, 'EUR', 0.9), '€90');
  assert.equal(formatCurrencyAmount(100, 'SAR', 3.75), 'SAR 375');
});

test('mapExperienceTierToLegacy maps all tiers accurately', () => {
  assert.equal(mapExperienceTierToLegacy('no_experience'), 'entry');
  assert.equal(mapExperienceTierToLegacy('entry'), 'entry');
  assert.equal(mapExperienceTierToLegacy('intermediate'), 'mid');
  assert.equal(mapExperienceTierToLegacy('experienced'), 'mid');
  assert.equal(mapExperienceTierToLegacy('senior'), 'senior');
  assert.equal(mapExperienceTierToLegacy('expert'), 'principal');
});

test('firestore rules protect all three intelligence collections and AuthModal sets onboardingCompleted: false', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /match \/professional_profiles\/\{userId\}/);
  assert.match(rules, /match \/project_analyses\/\{analysisId\}/);
  assert.match(rules, /match \/pricing_calculations\/\{calcId\}/);

  const authModalPath = path.resolve(process.cwd(), 'src/components/AuthModal.tsx');
  const authModal = fs.readFileSync(authModalPath, 'utf8');
  assert.match(authModal, /onboardingCompleted:\s*false/);

  const storePath = path.resolve(process.cwd(), 'src/lib/intelligence-store.ts');
  const storeSource = fs.readFileSync(storePath, 'utf8');
  assert.match(storeSource, /Object\.getPrototypeOf\(input\)/);
  assert.match(storeSource, /proto !== Object\.prototype && proto !== null/);
});

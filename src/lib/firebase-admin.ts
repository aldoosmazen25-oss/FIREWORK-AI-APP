import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ProfessionalProfileRecord } from '../types/intelligence.ts';

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

export const adminAuth = getAuth(adminApp);

const dbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
const adminFirestore = dbId ? getFirestore(adminApp, dbId) : getFirestore(adminApp);

/**
 * Attempts to read the authenticated user's actual `professional_profiles/{uid}` document
 * directly via Firebase Admin SDK. Returns null gracefully if ADC credentials are unavailable
 * in the current runtime environment so the caller can fall back to the verified client snapshot.
 */
export async function tryLoadProfessionalProfileFromAdmin(
  uid: string,
): Promise<{ attempted: boolean; found: boolean; profile: ProfessionalProfileRecord | null }> {
  try {
    const snap = await adminFirestore.collection('professional_profiles').doc(uid).get();
    if (!snap.exists) {
      return { attempted: true, found: false, profile: null };
    }
    const data = snap.data() ?? {};
    const profile: ProfessionalProfileRecord = {
      uid,
      personalInfo: {
        fullName: '',
        displayName: '',
        photoUrl: null,
        country: '',
        preferredLanguage: 'en',
        headline: '',
        bio: '',
        ...(data.personalInfo ?? {}),
      },
      specializations: Array.isArray(data.specializations) ? data.specializations : [],
      customSpecializations: Array.isArray(data.customSpecializations) ? data.customSpecializations : [],
      skills: Array.isArray(data.skills) ? data.skills : [],
      skillsToLearn: Array.isArray(data.skillsToLearn) ? data.skillsToLearn : [],
      experience: {
        level: 'no_experience',
        yearsOfExperience: 0,
        entries: [],
        previousClients: [],
        portfolioLinks: [],
        certificates: [],
        ...(data.experience ?? {}),
      },
      services: Array.isArray(data.services) ? data.services : [],
      workPreferences: {
        preferredCategories: [],
        preferredProjectSize: 'any',
        engagementLength: 'both',
        pricingModel: 'both',
        workingLanguages: ['English'],
        availability: 'available',
        preferredClientTypes: [],
        minimumBudgetUsd: null,
        ...(data.workPreferences ?? {}),
      },
      onboardingStep: Number.isInteger(data.onboardingStep) ? data.onboardingStep : 1,
      onboardingCompleted: Boolean(data.onboardingCompleted),
      aiAssessment: data.aiAssessment ?? null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return { attempted: true, found: true, profile };
  } catch {
    return { attempted: false, found: false, profile: null };
  }
}

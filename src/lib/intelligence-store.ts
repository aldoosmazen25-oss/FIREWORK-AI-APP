import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  AiProfileAssessment,
  ProfessionalProfileRecord,
  SavedPricingCalculationRecord,
  SavedProjectAnalysisRecord,
} from '../types/intelligence';
import { createEmptyProfessionalProfile, mapExperienceTierToLegacy } from '../utils/intelligence';

function tsToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function sanitizeSafeUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString().slice(0, 1000) : null;
  } catch {
    return null;
  }
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Strips `undefined` values deeply from plain objects/arrays only,
 * preserving Firestore FieldValue sentinels (e.g. serverTimestamp()),
 * Timestamp, Date, and other class instances intact.
 */
function stripUndefined<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const proto = Object.getPrototypeOf(input);
    if (proto !== Object.prototype && proto !== null) {
      return input;
    }
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = stripUndefined(val);
      }
    }
    return out as T;
  }
  return input;
}

function mapDocToProfessionalProfile(uid: string, data: DocumentData): ProfessionalProfileRecord {
  const empty = createEmptyProfessionalProfile({ uid });
  return {
    uid,
    personalInfo: {
      ...empty.personalInfo,
      ...(data.personalInfo ?? {}),
    },
    specializations: Array.isArray(data.specializations) ? data.specializations : [],
    customSpecializations: Array.isArray(data.customSpecializations) ? data.customSpecializations : [],
    skills: Array.isArray(data.skills) ? data.skills : [],
    skillsToLearn: Array.isArray(data.skillsToLearn) ? data.skillsToLearn : [],
    experience: {
      ...empty.experience,
      ...(data.experience ?? {}),
      entries: Array.isArray(data.experience?.entries) ? data.experience.entries : [],
      previousClients: Array.isArray(data.experience?.previousClients) ? data.experience.previousClients : [],
      portfolioLinks: Array.isArray(data.experience?.portfolioLinks) ? data.experience.portfolioLinks : [],
      certificates: Array.isArray(data.experience?.certificates) ? data.experience.certificates : [],
    },
    services: Array.isArray(data.services) ? data.services : [],
    workPreferences: {
      ...empty.workPreferences,
      ...(data.workPreferences ?? {}),
    },
    onboardingStep: Number.isInteger(data.onboardingStep) ? Math.min(7, Math.max(1, data.onboardingStep)) : 1,
    onboardingCompleted: Boolean(data.onboardingCompleted),
    aiAssessment: data.aiAssessment ?? null,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function loadProfessionalProfile(
  uid: string,
  fallbackDefaults?: {
    fullName?: string;
    photoUrl?: string | null;
    country?: string;
    preferredLanguage?: 'en' | 'ar';
    headline?: string;
    bio?: string;
    legacySkills?: string[];
    preferredCategories?: string[];
    availability?: 'available' | 'busy' | 'offline';
  },
): Promise<ProfessionalProfileRecord> {
  const ref = doc(db, 'professional_profiles', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapDocToProfessionalProfile(uid, snap.data());
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `professional_profiles/${uid}`);
  }
  return createEmptyProfessionalProfile({ uid, ...fallbackDefaults });
}

/**
 * Loads the actual professional_profiles/{uid} document without inventing a fake empty default.
 * Used by Lens AI opportunity evaluation to enforce strict profile honesty.
 */
export async function loadProfessionalProfileStatus(uid: string): Promise<{
  exists: boolean;
  hasMeaningfulData: boolean;
  profile: ProfessionalProfileRecord | null;
}> {
  const ref = doc(db, 'professional_profiles', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return { exists: false, hasMeaningfulData: false, profile: null };
    }
    const mapped = mapDocToProfessionalProfile(uid, snap.data());
    const hasMeaningfulData =
      mapped.skills.length > 0 ||
      mapped.specializations.length > 0 ||
      mapped.customSpecializations.length > 0 ||
      mapped.services.length > 0 ||
      mapped.experience.entries.length > 0 ||
      Boolean(mapped.personalInfo.headline?.trim() || mapped.personalInfo.bio?.trim());
    return {
      exists: true,
      hasMeaningfulData,
      profile: mapped,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `professional_profiles/${uid}`);
  }
}

/**
 * Persists onboarding progress (draft) OR final completed profile.
 * ONLY updates `users/{uid}.onboardingCompleted = true` AFTER `professional_profiles/{uid}` succeeds!
 */
export async function saveProfessionalProfile(
  profile: ProfessionalProfileRecord,
  options: { markOnboardingComplete?: boolean; aiAssessment?: AiProfileAssessment | null } = {},
): Promise<ProfessionalProfileRecord> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== profile.uid) {
    throw new Error('Authentication session mismatch. Sign in again to save your profile.');
  }

  const ref = doc(db, 'professional_profiles', profile.uid);
  const existingSnap = await getDoc(ref).catch(() => null);
  const existingCreatedAt = existingSnap?.exists() ? existingSnap.data().createdAt : null;

  const finalCompleted = options.markOnboardingComplete === true ? true : Boolean(profile.onboardingCompleted);

  const sanitizedPortfolio = profile.experience.portfolioLinks
    .slice(0, 30)
    .map((p) => ({
      ...p,
      url: sanitizeSafeUrl(p.url) || '',
    }));

  const sanitizedCertificates = profile.experience.certificates
    .slice(0, 30)
    .map((c) => ({
      ...c,
      url: c.url ? sanitizeSafeUrl(c.url) || undefined : undefined,
    }));

  const cleanPayload = stripUndefined({
    uid: profile.uid,
    personalInfo: {
      ...profile.personalInfo,
      fullName: profile.personalInfo.fullName.trim().slice(0, 160),
      displayName: profile.personalInfo.displayName.trim().slice(0, 160),
      photoUrl: sanitizeSafeUrl(profile.personalInfo.photoUrl),
      country: profile.personalInfo.country.trim().slice(0, 100),
      headline: profile.personalInfo.headline.trim().slice(0, 180),
      bio: profile.personalInfo.bio.trim().slice(0, 3000),
    },
    specializations: profile.specializations.slice(0, 25),
    customSpecializations: profile.customSpecializations.slice(0, 20),
    skills: profile.skills.slice(0, 60),
    skillsToLearn: profile.skillsToLearn.slice(0, 40),
    experience: {
      ...profile.experience,
      yearsOfExperience: Math.max(0, Math.min(80, Number(profile.experience.yearsOfExperience) || 0)),
      entries: profile.experience.entries.slice(0, 40),
      previousClients: profile.experience.previousClients.slice(0, 40),
      portfolioLinks: sanitizedPortfolio,
      certificates: sanitizedCertificates,
    },
    services: profile.services.slice(0, 30),
    workPreferences: profile.workPreferences,
    onboardingStep: Math.min(7, Math.max(1, Math.round(profile.onboardingStep || 1))),
    onboardingCompleted: finalCompleted,
    aiAssessment: options.aiAssessment !== undefined ? options.aiAssessment : profile.aiAssessment,
    createdAt: existingCreatedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(ref, cleanPayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `professional_profiles/${profile.uid}`);
  }

  // Keep existing users/{uid} and public_profiles/{uid} synchronized once profile is saved
  const userRef = doc(db, 'users', profile.uid);
  const userSnap = await getDoc(userRef).catch(() => null);
  if (userSnap?.exists()) {
    const syncPatch = stripUndefined({
      fullName: cleanPayload.personalInfo.fullName || userSnap.data().fullName,
      photoUrl: cleanPayload.personalInfo.photoUrl ?? userSnap.data().photoUrl ?? null,
      title: (
        cleanPayload.personalInfo.headline ||
        cleanPayload.specializations[0] ||
        cleanPayload.customSpecializations[0] ||
        userSnap.data().title ||
        ''
      ).slice(0, 160),
      bio: cleanPayload.personalInfo.bio || userSnap.data().bio || '',
      country: cleanPayload.personalInfo.country || userSnap.data().country || '',
      preferredLanguage: cleanPayload.personalInfo.preferredLanguage || userSnap.data().preferredLanguage || 'en',
      availability: cleanPayload.workPreferences.availability || userSnap.data().availability || 'available',
      experienceLevel: mapExperienceTierToLegacy(cleanPayload.experience.level),
      skills: cleanPayload.skills.map((s) => s.name).filter(Boolean).slice(0, 40),
      preferredCategories: [
        ...cleanPayload.workPreferences.preferredCategories,
        ...cleanPayload.specializations,
        ...cleanPayload.customSpecializations,
      ]
        .filter(Boolean)
        .slice(0, 20),
      portfolio: sanitizedPortfolio.map((p) => ({
        id: p.id,
        title: p.title,
        description: p.description,
        url: p.url,
        category: p.category || 'general',
        year: p.year || String(new Date().getFullYear()),
      })),
      onboardingCompleted: finalCompleted,
      updatedAt: serverTimestamp(),
    });

    await updateDoc(userRef, syncPatch).catch((err) => {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    });

    const pubRef = doc(db, 'public_profiles', profile.uid);
    const pubSnap = await getDoc(pubRef).catch(() => null);
    if (pubSnap?.exists()) {
      await updateDoc(
        pubRef,
        stripUndefined({
          fullName: syncPatch.fullName,
          photoUrl: syncPatch.photoUrl,
          title: syncPatch.title,
          bio: syncPatch.bio,
          country: syncPatch.country,
          availability: syncPatch.availability,
          experienceLevel: syncPatch.experienceLevel,
          skills: syncPatch.skills,
          preferredCategories: syncPatch.preferredCategories,
          portfolio: syncPatch.portfolio,
          updatedAt: serverTimestamp(),
        }),
      ).catch(() => {});
    }
  }

  return {
    ...profile,
    ...cleanPayload,
    createdAt: existingCreatedAt ? tsToIso(existingCreatedAt) : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as ProfessionalProfileRecord;
}

/* -------------------------------------------------------------------------- */
/* SAVED AI PROJECT ANALYSES                                                  */
/* -------------------------------------------------------------------------- */

export async function listProjectAnalyses(userUid: string): Promise<SavedProjectAnalysisRecord[]> {
  try {
    const q = query(
      collection(db, 'project_analyses'),
      where('userUid', '==', userUid),
      orderBy('createdAt', 'desc'),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        userUid: String(data.userUid),
        inputMethod: data.inputMethod,
        sourceUrls: Array.isArray(data.sourceUrls) ? data.sourceUrls : [],
        sourceFileNames: Array.isArray(data.sourceFileNames) ? data.sourceFileNames : [],
        extracted: data.extracted,
        evaluation: data.evaluation,
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      } as SavedProjectAnalysisRecord;
    });
  } catch (err) {
    // Fallback without orderBy if composite index isn't ready yet
    try {
      const qFallback = query(collection(db, 'project_analyses'), where('userUid', '==', userUid));
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            userUid: String(data.userUid),
            inputMethod: data.inputMethod,
            sourceUrls: Array.isArray(data.sourceUrls) ? data.sourceUrls : [],
            sourceFileNames: Array.isArray(data.sourceFileNames) ? data.sourceFileNames : [],
            extracted: data.extracted,
            evaluation: data.evaluation,
            createdAt: tsToIso(data.createdAt),
            updatedAt: tsToIso(data.updatedAt),
          } as SavedProjectAnalysisRecord;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch {
      handleFirestoreError(err, OperationType.LIST, 'project_analyses');
      return [];
    }
  }
}

export async function saveProjectAnalysis(
  record: Omit<SavedProjectAnalysisRecord, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<SavedProjectAnalysisRecord> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== record.userUid) {
    throw new Error('Authentication required to save project analyses.');
  }
  const id = makeDocId('pa');
  const payload = stripUndefined({
    id,
    userUid: currentUid,
    inputMethod: record.inputMethod,
    sourceUrls: record.sourceUrls.slice(0, 10),
    sourceFileNames: record.sourceFileNames.slice(0, 10),
    extracted: record.extracted,
    evaluation: record.evaluation,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'project_analyses', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `project_analyses/${id}`);
  }
  const now = new Date().toISOString();
  return { ...record, id, createdAt: now, updatedAt: now };
}

export async function deleteProjectAnalysis(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'project_analyses', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `project_analyses/${id}`);
  }
}

/* -------------------------------------------------------------------------- */
/* SAVED SMART PRICING CALCULATIONS                                           */
/* -------------------------------------------------------------------------- */

export async function listPricingCalculations(userUid: string): Promise<SavedPricingCalculationRecord[]> {
  try {
    const q = query(
      collection(db, 'pricing_calculations'),
      where('userUid', '==', userUid),
      orderBy('createdAt', 'desc'),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        userUid: String(data.userUid),
        linkedAnalysisId: data.linkedAnalysisId ?? null,
        linkedServiceId: data.linkedServiceId ?? null,
        inputs: data.inputs,
        output: data.output,
        aiExplanation: data.aiExplanation ?? null,
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      } as SavedPricingCalculationRecord;
    });
  } catch {
    try {
      const qFallback = query(collection(db, 'pricing_calculations'), where('userUid', '==', userUid));
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            userUid: String(data.userUid),
            linkedAnalysisId: data.linkedAnalysisId ?? null,
            linkedServiceId: data.linkedServiceId ?? null,
            inputs: data.inputs,
            output: data.output,
            aiExplanation: data.aiExplanation ?? null,
            createdAt: tsToIso(data.createdAt),
            updatedAt: tsToIso(data.updatedAt),
          } as SavedPricingCalculationRecord;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'pricing_calculations');
      return [];
    }
  }
}

export async function savePricingCalculation(
  record: Omit<SavedPricingCalculationRecord, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<SavedPricingCalculationRecord> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== record.userUid) {
    throw new Error('Authentication required to save pricing calculations.');
  }
  const id = makeDocId('pc');
  const payload = stripUndefined({
    id,
    userUid: currentUid,
    linkedAnalysisId: record.linkedAnalysisId ?? null,
    linkedServiceId: record.linkedServiceId ?? null,
    inputs: record.inputs,
    output: record.output,
    aiExplanation: record.aiExplanation ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'pricing_calculations', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `pricing_calculations/${id}`);
  }
  const now = new Date().toISOString();
  return { ...record, id, createdAt: now, updatedAt: now };
}

export async function deletePricingCalculation(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pricing_calculations', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `pricing_calculations/${id}`);
  }
}
